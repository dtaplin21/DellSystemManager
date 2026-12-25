'use strict';

const { getRuntime } = require('../helpers/mock-boundary');

module.exports = {
  async extractTextFromFile() {
    return 'synthetic extracted text';
  },
  async getDocumentText(documentId) {
    const runtime = getRuntime();
    runtime.state.audit.serviceCalls.push({ op: 'documentService.getDocumentText', documentId });
    const document = runtime.state.store.documents.find((row) => row.id === documentId);
    if (!document) {
      return 'synthetic extracted text';
    }
    return document.text_content || document.textContent || document.text || 'synthetic extracted text';
  },
};
