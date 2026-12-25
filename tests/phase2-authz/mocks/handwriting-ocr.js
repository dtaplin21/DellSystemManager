'use strict';

class HandwritingOCRService {
  async extractTextFromFile() {
    return 'synthetic qc text';
  }

  async parseQCData() {
    return {
      projectInfo: { name: 'Synthetic', location: 'Lab', date: '2026-01-01', inspector: 'A', weather: 'clear' },
      panels: [],
      tests: [],
      notes: [],
      confidence: 0.9,
    };
  }

  validateQCData() {
    return { valid: true, isValid: true, errors: [], issues: [] };
  }

  async generateExcelReport(qcData, outputPath) {
    const fs = require('fs').promises;
    await fs.writeFile(outputPath, Buffer.from('secret-report-a'));
    return outputPath;
  }
}

module.exports = HandwritingOCRService;
