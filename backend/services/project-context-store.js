const { db } = require('../db/index');
const { projects, documents, panelLayouts, qcData } = require('../db/schema');
const { eq, and } = require('drizzle-orm');
const { withLockedLayout } = require('./layoutLock');
const { v4: uuidv4 } = require('uuid');
const { confineDocumentPath } = require('../utils/projectUploadPath');

function authUserRequiredError() {
  const error = new Error('Authenticated user ID is required');
  error.code = 'AUTH_USER_REQUIRED';
  error.status = 401;
  return error;
}

function projectNotFoundError() {
  const error = new Error('Project not found');
  error.code = 'PROJECT_NOT_FOUND';
  error.status = 404;
  return error;
}

function documentPathRejectedError() {
  const error = new Error('Document path is not allowed');
  error.code = 'DOCUMENT_PATH_REJECTED';
  error.status = 400;
  return error;
}

function requireConfinedDocumentPath(projectId, filePath) {
  const confinedPath = confineDocumentPath(projectId, filePath);
  if (!confinedPath) {
    throw documentPathRejectedError();
  }
  return confinedPath;
}

class ProjectContextStore {
  constructor() {
    this.contextCache = new Map(); // In-memory cache for active projects
    this.asbuiltService = null;
  }

  _getAsbuiltService() {
    if (!this.asbuiltService) {
      const AsbuiltService = require('./asbuiltService');
      this.asbuiltService = new AsbuiltService();
    }
    return this.asbuiltService;
  }

  _requireUserId(userId) {
    if (typeof userId !== 'string' || userId.trim() === '') {
      throw authUserRequiredError();
    }
    return userId.trim();
  }

  /**
   * Privileged DB access bypasses RLS, so every read or write must prove
   * projects.id + projects.user_id for the authenticated caller first.
   */
  async _assertOwnedProject(projectId, userId) {
    const callerId = this._requireUserId(userId);
    if (!projectId) {
      throw projectNotFoundError();
    }

    const [project] = await db
      .select()
      .from(projects)
      .where(and(
        eq(projects.id, projectId),
        eq(projects.userId, callerId)
      ));

    if (!project) {
      throw projectNotFoundError();
    }

    return { callerId, project };
  }

  _cacheKey(projectId, userId) {
    return `${projectId}::${userId}`;
  }

  _invalidateProjectCache(projectId) {
    const prefix = `${projectId}::`;
    for (const key of Array.from(this.contextCache.keys())) {
      if (key === projectId || String(key).startsWith(prefix)) {
        this.contextCache.delete(key);
      }
    }
  }

  /**
   * Get comprehensive project context for AI workflows
   */
  async getProjectContext(projectId, userId) {
    try {
      const callerId = this._requireUserId(userId);
      const cacheKey = this._cacheKey(projectId, callerId);

      // Check cache first
      if (this.contextCache.has(cacheKey)) {
        return this.contextCache.get(cacheKey);
      }

      // Fetch the project only when the caller owns it
      const [project] = await db
        .select()
        .from(projects)
        .where(and(
          eq(projects.id, projectId),
          eq(projects.userId, callerId)
        ));

      if (!project) {
        throw projectNotFoundError();
      }

      // Fetch related documents
      const projectDocuments = await db
        .select()
        .from(documents)
        .where(eq(documents.projectId, projectId));

      // Fetch panel layout
      const [panelLayout] = await db
        .select()
        .from(panelLayouts)
        .where(eq(panelLayouts.projectId, projectId));

      // Fetch QC data
      const qcRecords = await db
        .select()
        .from(qcData)
        .where(eq(qcData.projectId, projectId));

      // Fetch forms (as-built records) - PRIMARY SOURCE OF TRUTH
      let formsData = [];
      try {
        // Get all forms with pagination
        let offset = 0;
        const limit = 100;
        let hasMore = true;
        
        while (hasMore) {
          const batch = await this._getAsbuiltService().getProjectRecords(projectId, callerId, limit, offset);
          formsData = formsData.concat(batch);
          offset += limit;
          hasMore = batch.length === limit;
        }
      } catch (error) {
        console.error('Error fetching forms data:', error);
        // Continue without forms if there's an error
      }

      // Build comprehensive context
      const context = {
        project: {
          id: project.id,
          name: project.name,
          description: project.description,
          siteDimensions: project.siteDimensions,
          materialSpecs: project.materialSpecs,
          constraints: project.constraints,
          createdAt: project.createdAt,
          updatedAt: project.updatedAt
        },
        documents: projectDocuments.map(doc => ({
          id: doc.id,
          name: doc.name,
          type: doc.type,
          content: doc.text,
          extractedData: doc.extractedData,
          analysis: doc.analysis,
          uploadedAt: doc.uploadedAt
        })),
        panelLayout: panelLayout ? {
          id: panelLayout.id,
          panels: panelLayout.panels || [], // JSONB is already parsed
          width: panelLayout.width,
          height: panelLayout.height,
          optimizationHistory: panelLayout.optimizationHistory || [],
          lastOptimized: panelLayout.lastOptimized
        } : null,
        qcData: qcRecords.map(qc => ({
          id: qc.id,
          panelId: qc.panelId,
          testType: qc.testType,
          testValue: qc.testValue,
          result: qc.result,
          date: qc.testDate,
          operator: qc.operator,
          notes: qc.notes
        })),
        forms: formsData.map(form => ({
          id: form.id,
          domain: form.domain,
          panelId: form.panel_id,
          rawData: typeof form.raw_data === 'string' ? JSON.parse(form.raw_data) : form.raw_data,
          mappedData: typeof form.mapped_data === 'string' ? JSON.parse(form.mapped_data) : form.mapped_data,
          aiConfidence: form.ai_confidence,
          requiresReview: form.requires_review,
          createdAt: form.created_at,
          createdBy: form.created_by
        })),
        aiInsights: {
          documentAnalysis: [],
          panelRecommendations: [],
          qcPatterns: [],
          projectRecommendations: []
        },
        lastUpdated: new Date().toISOString()
      };

      // Cache the context for this caller only
      this.contextCache.set(cacheKey, context);
      
      return context;
    } catch (error) {
      console.error('Error getting project context:', error);
      throw error;
    }
  }

  /**
   * Update project context when data changes
   */
  async updateProjectContext(projectId, componentType, data, action, userId) {
    try {
      const { callerId } = await this._assertOwnedProject(projectId, userId);
      // Invalidate cache only after ownership is confirmed
      this._invalidateProjectCache(projectId);
      
      // Update specific sections based on component type
      switch (componentType) {
        case 'documents':
          await this.updateDocuments(projectId, data, action, callerId);
          break;
        case 'panel_layout':
          await this.updatePanelLayout(projectId, data, action, callerId);
          break;
        case 'qc_data':
          await this.updateQCData(projectId, data, action, callerId);
          break;
        case 'project':
          await this.updateProject(projectId, data, action, callerId);
          break;
        default:
          console.warn(`Unknown component type: ${componentType}`);
      }
      
      // Refresh context
      return await this.getProjectContext(projectId, callerId);
    } catch (error) {
      console.error('Error updating project context:', error);
      throw error;
    }
  }

  /**
   * Update documents for a project
   */
  async updateDocuments(projectId, data, action, userId) {
    try {
      await this._assertOwnedProject(projectId, userId);
      console.log('🔄 ProjectContextStore: Updating documents for project:', projectId);
      console.log('🔄 Action:', action);
      console.log('🔄 Data:', data);
      
      switch (action) {
        case 'add':
          console.log('➕ Adding new document to database...');
          // Add new document with UUID
          const newDocument = {
            id: uuidv4(),
            projectId,
            name: data.name,
            type: data.type,
            size: data.size,
            path: requireConfinedDocumentPath(projectId, data && data.path),
            uploadedAt: new Date(),
            uploadedBy: data.uploadedBy
          };
          console.log('📝 Document to insert:', newDocument);
          
          const [insertedDocument] = await db.insert(documents).values(newDocument).returning();
          console.log('✅ Document inserted successfully:', insertedDocument);
          break;
          
        case 'update':
          console.log('✏️ Updating existing document...');
          // Update existing document only when it belongs to the owned project
          await db.update(documents)
            .set({
              name: data.name,
              type: data.type,
              size: data.size,
              path: requireConfinedDocumentPath(projectId, data && data.path)
            })
            .where(and(
              eq(documents.id, data.id),
              eq(documents.projectId, projectId)
            ));
          console.log('✅ Document updated successfully');
          break;
          
        case 'delete':
          console.log('🗑️ Deleting document...');
          // Delete document only when it belongs to the owned project
          await db.delete(documents)
            .where(and(
              eq(documents.id, data.id),
              eq(documents.projectId, projectId)
            ));
          console.log('✅ Document deleted successfully');
          break;
          
        default:
          console.warn(`⚠️ Unknown action for documents: ${action}`);
      }
      
      // Invalidate cache after any document operation
      this._invalidateProjectCache(projectId);
      console.log('🗂️ Cache invalidated for project:', projectId);
      
    } catch (error) {
      console.error('❌ Error updating documents:', error);
      console.error('Error stack:', error.stack);
      console.error('Error details:', {
        name: error.name,
        message: error.message,
        code: error.code,
        constraint: error.constraint,
        table: error.table
      });
      throw error;
    }
  }

  /**
   * Update panel layout for a project
   */
  async updatePanelLayout(projectId, data, action, userId) {
    try {
      await this._assertOwnedProject(projectId, userId);
      switch (action) {
        case 'create':
        case 'update':
          await withLockedLayout(projectId, async (tx, layout) => {
            if (!layout) {
              await tx.insert(panelLayouts).values({
                id: uuidv4(),
                projectId,
                panels: data.panels,
                width: data.width,
                height: data.height,
                scale: data.scale || 1,
                lastUpdated: new Date()
              });
              return;
            }
            await tx.update(panelLayouts).set({
              panels: data.panels,
              width: data.width,
              height: data.height,
              scale: data.scale || 1,
              lastUpdated: new Date()
            }).where(eq(panelLayouts.projectId, projectId));
          });
          break;
        case 'delete':
          await withLockedLayout(projectId, async (tx) => {
            await tx.delete(panelLayouts)
              .where(eq(panelLayouts.projectId, projectId));
          });
          break;
        default:
          console.warn(`Unknown action for panel layout: ${action}`);
      }
    } catch (error) {
      console.error('Error updating panel layout:', error);
      throw error;
    }
  }

  /**
   * Update QC data for a project
   */
  async updateQCData(projectId, data, action, userId) {
    try {
      await this._assertOwnedProject(projectId, userId);
      switch (action) {
        case 'add':
          // Add new QC record
          await db.insert(qcData).values({
            projectId,
            type: data.type,
            panelId: data.panelId,
            date: data.date,
            result: data.result,
            technician: data.technician,
            temperature: data.temperature,
            pressure: data.pressure,
            speed: data.speed,
            notes: data.notes,
            createdAt: new Date(),
            createdBy: data.createdBy
          });
          break;
        case 'update':
          // Update existing QC record only when it belongs to the owned project
          await db.update(qcData)
            .set({
              type: data.type,
              panelId: data.panelId,
              date: data.date,
              result: data.result,
              technician: data.technician,
              temperature: data.temperature,
              pressure: data.pressure,
              speed: data.speed,
              notes: data.notes
            })
            .where(and(
              eq(qcData.id, data.id),
              eq(qcData.projectId, projectId)
            ));
          break;
        case 'delete':
          // Delete QC record only when it belongs to the owned project
          await db.delete(qcData)
            .where(and(
              eq(qcData.id, data.id),
              eq(qcData.projectId, projectId)
            ));
          break;
        default:
          console.warn(`Unknown action for QC data: ${action}`);
      }
    } catch (error) {
      console.error('Error updating QC data:', error);
      throw error;
    }
  }

  /**
   * Update project information
   */
  async updateProject(projectId, data, action, userId) {
    try {
      const { callerId } = await this._assertOwnedProject(projectId, userId);
      switch (action) {
        case 'update':
          // Update project details only for the authenticated owner
          await db.update(projects)
            .set({
              name: data.name,
              description: data.description,
              location: data.location,
              status: data.status,
              startDate: data.startDate,
              endDate: data.endDate,
              area: data.area,
              progress: data.progress,
              scale: data.scale,
              layoutWidth: data.layoutWidth,
              layoutHeight: data.layoutHeight,
              updatedAt: new Date()
            })
            .where(and(
              eq(projects.id, projectId),
              eq(projects.userId, callerId)
            ));
          break;
        default:
          console.warn(`Unknown action for project: ${action}`);
      }
    } catch (error) {
      console.error('Error updating project:', error);
      throw error;
    }
  }

  /**
   * Add AI insights to project context
   */
  async addAIInsight(projectId, insightType, insight, userId) {
    try {
      const callerId = this._requireUserId(userId);
      const context = await this.getProjectContext(projectId, callerId);
      
      if (!context.aiInsights[insightType]) {
        context.aiInsights[insightType] = [];
      }
      
      context.aiInsights[insightType].push({
        ...insight,
        timestamp: new Date().toISOString(),
        id: Date.now().toString()
      });
      
      // Store AI insights in memory cache (since they're not persisted to DB yet)
      this.contextCache.set(this._cacheKey(projectId, callerId), context);
      
      return context;
    } catch (error) {
      console.error('Error adding AI insight:', error);
      throw error;
    }
  }

  /**
   * Get AI insights for a project
   */
  async getAIInsights(projectId, userId) {
    try {
      const context = await this.getProjectContext(projectId, userId);
      return context.aiInsights;
    } catch (error) {
      console.error('Error getting AI insights:', error);
      throw error;
    }
  }

  /**
   * Get specific AI insight type
   */
  async getAIInsight(projectId, insightType, userId) {
    try {
      const context = await this.getProjectContext(projectId, userId);
      return context.aiInsights[insightType] || [];
    } catch (error) {
      console.error('Error getting AI insight:', error);
      throw error;
    }
  }

  /**
   * Get cross-component insights
   */
  async getCrossComponentInsights(projectId, userId) {
    try {
      const context = await this.getProjectContext(projectId, userId);
      
      const insights = {
        documentToPanel: this.analyzeDocumentPanelRelationships(context),
        qcToPanel: this.analyzeQCPanelRelationships(context),
        optimizationOpportunities: this.identifyOptimizationOpportunities(context),
        dataGaps: this.identifyDataGaps(context),
        recommendations: this.generateCrossComponentRecommendations(context)
      };
      
      return insights;
    } catch (error) {
      console.error('Error getting cross-component insights:', error);
      throw error;
    }
  }

  /**
   * Analyze relationships between documents and panel layout
   */
  analyzeDocumentPanelRelationships(context) {
    const insights = [];
    
    // Check if documents contain panel specifications
    const panelSpecs = context.documents.filter(doc => 
      doc.content?.toLowerCase().includes('panel') || 
      doc.extractedData?.panels
    );
    
    if (panelSpecs.length > 0 && context.panelLayout) {
      insights.push({
        type: 'document_panel_alignment',
        message: `${panelSpecs.length} documents contain panel specifications that can inform layout optimization`,
        documents: panelSpecs.map(doc => doc.id),
        panels: context.panelLayout.panels.length
      });
    }
    
    return insights;
  }

  /**
   * Analyze relationships between QC data and panel layout
   */
  analyzeQCPanelRelationships(context) {
    const insights = [];
    
    if (context.qcData.length > 0 && context.panelLayout) {
      // Find panels with QC issues
      const panelsWithIssues = context.qcData
        .filter(qc => qc.result === 'FAIL')
        .map(qc => qc.panelId);
      
      if (panelsWithIssues.length > 0) {
        insights.push({
          type: 'qc_panel_issues',
          message: `${panelsWithIssues.length} panels have QC failures that may require layout adjustments`,
          affectedPanels: panelsWithIssues,
          recommendations: ['Review panel placement', 'Consider material changes', 'Adjust installation sequence']
        });
      }
    }
    
    return insights;
  }

  /**
   * Identify optimization opportunities across components
   */
  identifyOptimizationOpportunities(context) {
    const opportunities = [];
    
    // Check if we have enough data for optimization
    if (context.documents.length > 0 && context.panelLayout) {
      opportunities.push({
        type: 'layout_optimization',
        priority: 'high',
        message: 'Sufficient data available for AI-powered panel layout optimization',
        dataPoints: {
          documents: context.documents.length,
          panels: context.panelLayout.panels.length,
          qcRecords: context.qcData.length
        }
      });
    }
    
    // Check for document analysis opportunities
    if (context.documents.length > 0 && context.aiInsights.documentAnalysis.length === 0) {
      opportunities.push({
        type: 'document_analysis',
        priority: 'medium',
        message: 'Documents available for AI analysis to extract specifications and requirements'
      });
    }
    
    return opportunities;
  }

  /**
   * Identify data gaps that could improve AI insights
   */
  identifyDataGaps(context) {
    const gaps = [];
    
    if (!context.panelLayout) {
      gaps.push({
        type: 'missing_panel_layout',
        message: 'No panel layout data available for optimization',
        impact: 'Cannot perform layout optimization or QC analysis'
      });
    }
    
    if (context.qcData.length === 0) {
      gaps.push({
        type: 'missing_qc_data',
        message: 'No QC data available for quality analysis',
        impact: 'Cannot identify patterns or issues in quality control'
      });
    }
    
    return gaps;
  }

  /**
   * Generate cross-component recommendations
   */
  generateCrossComponentRecommendations(context) {
    const recommendations = [];
    
    // If we have documents but no analysis
    if (context.documents.length > 0 && context.aiInsights.documentAnalysis.length === 0) {
      recommendations.push({
        type: 'analyze_documents',
        priority: 'high',
        message: 'Run AI document analysis to extract specifications and requirements',
        action: 'document_analysis',
        data: { documentIds: context.documents.map(d => d.id) }
      });
    }
    
    // If we have panel layout but no optimization
    if (context.panelLayout && context.aiInsights.panelRecommendations.length === 0) {
      recommendations.push({
        type: 'optimize_layout',
        priority: 'medium',
        message: 'Run AI panel layout optimization for better efficiency',
        action: 'panel_optimization',
        data: { panelLayout: context.panelLayout }
      });
    }
    
    // If we have QC data but no pattern analysis
    if (context.qcData.length > 0 && context.aiInsights.qcPatterns.length === 0) {
      recommendations.push({
        type: 'analyze_qc_patterns',
        priority: 'medium',
        message: 'Run AI QC analysis to identify patterns and issues',
        action: 'qc_analysis',
        data: { qcData: context.qcData }
      });
    }
    
    return recommendations;
  }

  /**
   * Clear cache for a project
   */
  clearProjectCache(projectId, userId) {
    if (typeof userId === 'string' && userId.trim() !== '') {
      this.contextCache.delete(this._cacheKey(projectId, userId.trim()));
      return;
    }
    this._invalidateProjectCache(projectId);
  }

  /**
   * Clear all cache
   */
  clearAllCache() {
    this.contextCache.clear();
  }
}

module.exports = new ProjectContextStore(); 