'use strict';

module.exports = {
  categorizeDocuments(documents) {
    return {
      specifications: documents || [],
      other: [],
    };
  },
  async analyzePanelDocuments() {
    return {
      confidence: 1,
      panels: [],
      rolls: [],
      siteInfo: null,
      materialInfo: null,
      installationInfo: null,
    };
  },
};
