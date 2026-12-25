'use strict';

const { runPython } = require('./helpers/python-runner');

const SECRET_MARKERS = ['secret-document-a-upload', 'secret-document-a-unscoped'];

function processedCalls(result) {
  return (result.calls || []).filter((call) =>
    ['extract_data', 'analyze_documents', 'analyze_documents_hybrid'].includes(call.op)
  );
}

function assertDeniedWithoutFileRead(result) {
  expect(result.status).toBeGreaterThanOrEqual(400);
  expect([400, 403, 404]).toContain(result.status);
  expect(processedCalls(result)).toEqual([]);
  const serialized = JSON.stringify(result);
  SECRET_MARKERS.forEach((marker) => {
    expect(serialized).not.toContain(marker);
  });
}

describe('P2-29 Flask /analyze and /extract bind files to an owned project upload directory', () => {
  let flask;

  beforeAll(() => {
    flask = runPython('flask');
  });

  test('owner B cannot extract owner A upload files using owner B project_id', () => {
    assertDeniedWithoutFileRead(flask.extract_owner_b_owner_a_file_with_own_project);
  });

  test('owner B cannot extract owner A upload files without a project_id', () => {
    assertDeniedWithoutFileRead(flask.extract_owner_b_owner_a_file_without_project);
  });

  test('owner B cannot extract owner A upload files using owner A project_id', () => {
    assertDeniedWithoutFileRead(flask.extract_owner_b_owner_a_file_with_foreign_project);
  });

  test('extract fails closed when project_id is missing', () => {
    assertDeniedWithoutFileRead(flask.extract_owner_a_missing_project);
  });

  test('extract binds paths to the owned project upload directory', () => {
    assertDeniedWithoutFileRead(flask.extract_owner_a_unscoped_path);
  });

  test('owner B cannot analyze owner A upload files using owner B project_id', () => {
    assertDeniedWithoutFileRead(flask.analyze_owner_b_owner_a_file_with_own_project);
  });

  test('owner B cannot analyze owner A upload files without a project_id', () => {
    assertDeniedWithoutFileRead(flask.analyze_owner_b_owner_a_file_without_project);
  });

  test('owner B cannot analyze owner A upload files using owner A project_id', () => {
    assertDeniedWithoutFileRead(flask.analyze_owner_b_owner_a_file_with_foreign_project);
  });

  test('analyze fails closed when project_id is missing', () => {
    assertDeniedWithoutFileRead(flask.analyze_owner_a_missing_project);
  });

  test('analyze binds paths to the owned project upload directory', () => {
    assertDeniedWithoutFileRead(flask.analyze_owner_a_unscoped_path);
  });
});
