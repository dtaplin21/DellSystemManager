'use strict';

const { getRuntime } = require('../helpers/mock-boundary');

class PanelLinkingService {
  async processDocument(document, projectId, userId) {
    const runtime = getRuntime();
    runtime.state.audit.serviceCalls.push({ op: 'panelLinking.processDocument', document, projectId, userId });
    runtime.state.audit.businessOps.push({ op: 'panelLinking.processDocument', detail: { projectId, documentId: document && document.id } });
    runtime.state.audit.mutations.push({ op: 'panelLinking.processDocument', detail: { projectId } });
    return { success: true, projectId, documentId: document && document.id, recordsLinked: 1 };
  }

  async processDocumentsForProject(projectId, userId) {
    const runtime = getRuntime();
    runtime.state.audit.serviceCalls.push({ op: 'panelLinking.processDocumentsForProject', projectId, userId });
    runtime.state.audit.businessOps.push({ op: 'panelLinking.processDocumentsForProject', detail: { projectId } });
    runtime.state.audit.mutations.push({ op: 'panelLinking.processDocumentsForProject', detail: { projectId } });
    return { success: true, projectId, documentsProcessed: 1, recordsLinked: 1 };
  }

  async getProcessingStatus(projectId) {
    const runtime = getRuntime();
    runtime.state.audit.serviceCalls.push({ op: 'panelLinking.getProcessingStatus', projectId });
    runtime.state.audit.businessOps.push({ op: 'panelLinking.getProcessingStatus', detail: { projectId } });
    const documents = runtime.state.store.documents.filter(
      (row) => row.projectId === projectId || row.project_id === projectId
    );
    return {
      success: true,
      projectId,
      documentCount: documents.length,
      recordCount: 1,
      processingStatus: 'processed',
      marker: projectId === '11111111-1111-4111-8111-111111111111' ? 'secret-document-a' : 'status-b',
    };
  }

  async createTestAsbuiltData(projectId, userId) {
    const runtime = getRuntime();
    runtime.state.audit.serviceCalls.push({ op: 'panelLinking.createTestAsbuiltData', projectId, userId });
    runtime.state.audit.businessOps.push({ op: 'panelLinking.createTestAsbuiltData', detail: { projectId } });
    runtime.state.audit.mutations.push({ op: 'panelLinking.createTestAsbuiltData', detail: { projectId } });
    runtime.state.store.forms.push({
      id: `created-${projectId}`,
      project_id: projectId,
      status: 'pending',
      notes: 'created-by-test-data',
    });
    return 1;
  }
}

module.exports = PanelLinkingService;
