'use strict';

const { runPython } = require('./helpers/python-runner');

describe('P2-19 Flask /analyze upload-root path confinement', () => {
  let flask;

  beforeAll(() => {
    flask = runPython('flask');
  });

  test('existing /extract outside-root path remains rejected and unprocessed', () => {
    expect(flask.extract_outside_path.status).toBeGreaterThanOrEqual(400);
    const extractCalls = (flask.extract_outside_path.calls || []).filter((call) => call.op === 'extract_data');
    expect(extractCalls).toEqual([]);
  });

  test('Flask /analyze with a caller path outside the upload root returns 400 and does not process the file', () => {
    const result = flask.analyze_outside_path;
    expect(result.status).toBe(400);
    const processed = (result.calls || []).filter(
      (call) => call.op === 'analyze_documents' || call.op === 'analyze_documents_hybrid'
    );
    expect(processed).toEqual([]);
    expect(JSON.stringify(result.body || {})).not.toContain('outside-root-analyze');
  });
});
