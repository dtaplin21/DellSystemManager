'use strict';

describe('P4-06 DocumentToPanelLinker constructs without ReferenceError', () => {
  test('P4-06 new DocumentToPanelLinker() constructs successfully', () => {
    const DocumentToPanelLinker = require('../../backend/services/documentToPanelLinker');
    let instance;
    expect(() => {
      instance = new DocumentToPanelLinker();
    }).not.toThrow();
    expect(instance).toBeDefined();
    expect(instance.asbuiltService).toBeDefined();
    expect(instance.asbuiltImportAI).toBeDefined();
  });
});
