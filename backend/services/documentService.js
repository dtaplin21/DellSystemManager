const fs = require('fs').promises;
const path = require('path');
const { findOwnedProject } = require('../middlewares/recordAccess');
const { confineDocumentPath } = require('../utils/projectUploadPath');

function callerAccessToken(access = {}) {
  const raw = access.accessToken || access.token || access.userAccessToken || access.access_token;
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed || null;
}

function getDocumentsTableClient(access = {}) {
  const token = callerAccessToken(access);
  if (token) {
    const { createUserScopedSupabaseClient } = require('../db');
    return createUserScopedSupabaseClient(token);
  }

  // Phase 1/2 and ownership-lock harnesses mock the anon supabase-server client.
  // Live user requests should pass the caller JWT so table I/O is user-scoped.
  const { supabase } = require('../lib/supabase-server');
  return supabase;
}

class DocumentService {
  /**
   * Get document text content by document ID
   */
  async getDocumentText(documentId, access = {}) {
    try {
      console.log(`[DOCUMENT SERVICE] Fetching text for document: ${documentId}`);

      const callerProjectId = access && (access.projectId || access.project_id);
      const callerUserId = access && (access.userId || access.user_id);

      if (!callerUserId) {
        console.warn(`[DOCUMENT SERVICE] Refusing document text load without caller ownership for ${documentId}`);
        return null;
      }

      const supabase = getDocumentsTableClient(access);
      
      // First try to get from database
      const { data: document, error } = await supabase
        .from('documents')
        .select('text_content, path, name, project_id, projectId')
        .eq('id', documentId)
        .single();
      
      if (error) {
        console.warn(`[DOCUMENT SERVICE] Database error for document ${documentId}:`, error.message);
        return null;
      }
      
      if (!document) {
        console.warn(`[DOCUMENT SERVICE] Document not found: ${documentId}`);
        return null;
      }

      const documentProjectId = document.project_id || document.projectId;
      if (callerProjectId && documentProjectId !== callerProjectId) {
        console.warn(`[DOCUMENT SERVICE] Document ${documentId} is not in the authorized project`);
        return null;
      }

      const ownedProject = await findOwnedProject(documentProjectId, callerUserId);
      if (!ownedProject) {
        console.warn(`[DOCUMENT SERVICE] Caller is not authorized for document ${documentId}`);
        return null;
      }
      
      // If text content is already stored in database, return it
      if (document.text_content) {
        console.log(`[DOCUMENT SERVICE] Found text content in database for: ${document.name}`);
        return document.text_content;
      }
      
      // If no text content in database, try to extract from a confined project file
      if (document.path) {
        const confinedPath = confineDocumentPath(documentProjectId, document.path);
        if (!confinedPath) {
          console.warn(`[DOCUMENT SERVICE] Refusing unconfined document path for ${documentId}`);
          return null;
        }
        console.log(`[DOCUMENT SERVICE] Extracting text from file: ${confinedPath}`);
        const extractedText = await this.extractTextFromFile(confinedPath);
        
        if (extractedText) {
          // Update database with extracted text
          await this.updateDocumentText(documentId, extractedText, access);
          return extractedText;
        }
      }
      
      console.warn(`[DOCUMENT SERVICE] No text content available for document: ${documentId}`);
      return null;
      
    } catch (error) {
      console.error(`[DOCUMENT SERVICE] Error getting document text for ${documentId}:`, error);
      return null;
    }
  }
  
  /**
   * Extract text from file based on file type
   */
  async extractTextFromFile(filePath) {
    try {
      const fileExtension = path.extname(filePath).toLowerCase();
      
      switch (fileExtension) {
        case '.txt':
          return await this.extractTextFromTxt(filePath);
        case '.pdf':
          return await this.extractTextFromPdf(filePath);
        case '.docx':
          return await this.extractTextFromDocx(filePath);
        case '.xlsx':
        case '.xls':
          return await this.extractTextFromExcel(filePath);
        default:
          console.warn(`[DOCUMENT SERVICE] Unsupported file type: ${fileExtension}`);
          return null;
      }
    } catch (error) {
      console.error(`[DOCUMENT SERVICE] Error extracting text from file ${filePath}:`, error);
      return null;
    }
  }
  
  /**
   * Extract text from TXT file
   */
  async extractTextFromTxt(filePath) {
    try {
      const content = await fs.readFile(filePath, 'utf8');
      return content;
    } catch (error) {
      console.error(`[DOCUMENT SERVICE] Error reading TXT file ${filePath}:`, error);
      return null;
    }
  }
  
  /**
   * Extract text from PDF file
   */
  async extractTextFromPdf(filePath) {
    try {
      // Use pdf-parse library if available, otherwise return placeholder
      const pdfParse = require('pdf-parse');
      const dataBuffer = await fs.readFile(filePath);
      const data = await pdfParse(dataBuffer);
      return data.text;
    } catch (error) {
      console.warn(`[DOCUMENT SERVICE] PDF parsing not available for ${filePath}:`, error.message);
      return '[PDF content - text extraction not available]';
    }
  }
  
  /**
   * Extract text from DOCX file
   */
  async extractTextFromDocx(filePath) {
    try {
      // Use mammoth library if available, otherwise return placeholder
      const mammoth = require('mammoth');
      const result = await mammoth.extractRawText({ path: filePath });
      return result.value;
    } catch (error) {
      console.warn(`[DOCUMENT SERVICE] DOCX parsing not available for ${filePath}:`, error.message);
      return '[DOCX content - text extraction not available]';
    }
  }

  /**
   * Extract text from Excel file
   */
  async extractTextFromExcel(filePath) {
    try {
      // Use xlsx library if available, otherwise return placeholder
      const xlsx = require('xlsx');
      const workbook = xlsx.readFile(filePath);
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      
      // Convert to JSON for structured data
      const jsonData = xlsx.utils.sheet_to_json(worksheet);
      
      // Get cell range for raw text extraction
      const range = xlsx.utils.decode_range(worksheet['!ref'] || 'A1');
      let rawText = '';
      
      // Extract text from each cell with better formatting
      for (let row = range.s.r; row <= range.e.r; row++) {
        for (let col = range.s.c; col <= range.e.c; col++) {
          const cellAddress = xlsx.utils.encode_cell({ r: row, c: col });
          const cell = worksheet[cellAddress];
          if (cell && cell.v !== undefined) {
            rawText += cell.v.toString() + '\t';
          } else {
            rawText += '\t';
          }
        }
        rawText += '\n';
      }
      
      // Enhanced Excel content for better AI analysis
      let extractedText = `=== EXCEL FILE ANALYSIS ===\n\n`;
      extractedText += `File: ${path.basename(filePath)}\n`;
      extractedText += `Sheet: ${sheetName}\n`;
      extractedText += `Total Rows: ${jsonData.length}\n`;
      extractedText += `Total Columns: ${range.e.c - range.s.c + 1}\n`;
      extractedText += `Range: ${worksheet['!ref'] || 'A1'}\n`;
      extractedText += `Available Sheets: ${workbook.SheetNames.join(', ')}\n\n`;
      
      // Add column headers if available
      if (jsonData.length > 0) {
        const headers = Object.keys(jsonData[0]);
        extractedText += `Column Headers: ${headers.join(', ')}\n\n`;
      }
      
      // Add structured data with better formatting
      extractedText += `=== STRUCTURED DATA ===\n`;
      extractedText += JSON.stringify(jsonData, null, 2);
      extractedText += `\n\n=== RAW TEXT CONTENT ===\n`;
      extractedText += rawText || 'No raw text content available';
      
      // Add data summary for AI analysis
      extractedText += `\n\n=== DATA SUMMARY ===\n`;
      extractedText += `- Total data rows: ${jsonData.length}\n`;
      extractedText += `- Data types present: ${this.analyzeDataTypes(jsonData)}\n`;
      extractedText += `- Numeric values: ${this.countNumericValues(jsonData)}\n`;
      extractedText += `- Text values: ${this.countTextValues(jsonData)}\n`;
      
      return extractedText;
    } catch (error) {
      console.warn(`[DOCUMENT SERVICE] Excel parsing not available for ${filePath}:`, error.message);
      return '[Excel content - text extraction not available]';
    }
  }

  // Helper methods for Excel analysis
  analyzeDataTypes(jsonData) {
    if (!jsonData || jsonData.length === 0) return 'No data';
    
    const types = new Set();
    jsonData.forEach(row => {
      Object.values(row).forEach(value => {
        if (typeof value === 'number') types.add('numeric');
        else if (typeof value === 'string') types.add('text');
        else if (typeof value === 'boolean') types.add('boolean');
        else if (value === null || value === undefined) types.add('empty');
      });
    });
    
    return Array.from(types).join(', ');
  }

  countNumericValues(jsonData) {
    if (!jsonData || jsonData.length === 0) return 0;
    
    let count = 0;
    jsonData.forEach(row => {
      Object.values(row).forEach(value => {
        if (typeof value === 'number') count++;
      });
    });
    
    return count;
  }

  countTextValues(jsonData) {
    if (!jsonData || jsonData.length === 0) return 0;
    
    let count = 0;
    jsonData.forEach(row => {
      Object.values(row).forEach(value => {
        if (typeof value === 'string') count++;
      });
    });
    
    return count;
  }
  
  /**
   * Update document text content in database
   */
  async updateDocumentText(documentId, textContent, access = {}) {
    try {
      const supabase = getDocumentsTableClient(access);
      const { error } = await supabase
        .from('documents')
        .update({ text_content: textContent })
        .eq('id', documentId);
      
      if (error) {
        console.error(`[DOCUMENT SERVICE] Error updating document text for ${documentId}:`, error);
      } else {
        console.log(`[DOCUMENT SERVICE] Updated text content for document: ${documentId}`);
      }
    } catch (error) {
      console.error(`[DOCUMENT SERVICE] Error updating document text:`, error);
    }
  }
  
  /**
   * Get documents for a project with text content
   */
  async getProjectDocuments(projectId, access = {}) {
    try {
      const callerUserId = access && (access.userId || access.user_id);
      if (!projectId || !callerUserId) {
        console.warn(`[DOCUMENT SERVICE] Refusing project document load without caller ownership for ${projectId}`);
        return [];
      }

      const ownedProject = await findOwnedProject(projectId, callerUserId);
      if (!ownedProject) {
        console.warn(`[DOCUMENT SERVICE] Caller is not authorized for project documents ${projectId}`);
        return [];
      }

      const supabase = getDocumentsTableClient(access);
      const { data: documents, error } = await supabase
        .from('documents')
        .select('id, name, text_content, path, uploaded_at')
        .eq('project_id', projectId)
        .order('uploaded_at', { ascending: false });
      
      if (error) {
        console.error(`[DOCUMENT SERVICE] Error fetching project documents:`, error);
        return [];
      }
      
      // Enhance documents with text content if missing
      const enhancedDocuments = await Promise.all(
        documents.map(async (doc) => {
          if (!doc.text_content && doc.id) {
            const textContent = await this.getDocumentText(doc.id, {
              projectId,
              userId: callerUserId,
              accessToken: callerAccessToken(access),
              token: callerAccessToken(access),
            });
            return {
              ...doc,
              text: textContent
            };
          }
          return {
            ...doc,
            text: doc.text_content
          };
        })
      );
      
      return enhancedDocuments;
    } catch (error) {
      console.error(`[DOCUMENT SERVICE] Error getting project documents:`, error);
      return [];
    }
  }
}

module.exports = new DocumentService(); 