'use strict';

const { runPython } = require('./helpers/python-runner');

const PROCESSING_OPS = [
  'optimize_panel_layout',
  'chat_message_hybrid',
  'detect_defects_in_image',
  'analyze_image',
  'extract_asbuilt_form_fields',
  'create_panels_from_forms',
];

function processedCalls(result) {
  return (result.calls || []).filter((call) => PROCESSING_OPS.includes(call.op));
}

function assertFailClosed(result) {
  expect(result.status).toBeGreaterThanOrEqual(400);
  expect([400, 403, 404]).toContain(result.status);
  expect(processedCalls(result)).toEqual([]);
  const serialized = JSON.stringify(result);
  expect(serialized).not.toContain('synthetic-flask-chat');
  expect(serialized).not.toContain('secret-layout-a');
}

describe('P2-35 Flask project-scoped routes fail closed when project_id is omitted', () => {
  let flask;

  beforeAll(() => {
    flask = runPython('flask');
  });

  test('/optimize-panels fails closed when project_id is omitted', () => {
    assertFailClosed(flask.optimize_panels_omitted_project);
  });

  test('/optimize-panels denies a foreign project_id', () => {
    assertFailClosed(flask.optimize_panels_foreign_project);
  });

  test('/api/ai/chat fails closed when project_id is omitted', () => {
    assertFailClosed(flask.chat_omitted_project);
  });

  test('/hybrid/chat fails closed when project_id is omitted', () => {
    assertFailClosed(flask.hybrid_chat_omitted_project);
  });

  test('/hybrid/chat denies a foreign project_id', () => {
    assertFailClosed(flask.hybrid_chat_foreign_project);
  });

  test('/api/ai/detect-defects fails closed when project_id is omitted', () => {
    assertFailClosed(flask.detect_defects_omitted_project);
  });

  test('/api/ai/detect-defects denies a foreign project_id', () => {
    assertFailClosed(flask.detect_defects_foreign_project);
  });

  test('/api/ai/analyze-image fails closed when project_id is omitted', () => {
    assertFailClosed(flask.analyze_image_omitted_project);
  });

  test('/api/ai/extract-asbuilt-fields fails closed when project_id is omitted', () => {
    assertFailClosed(flask.extract_asbuilt_omitted_project);
  });

  test('/api/ai/extract-asbuilt-fields denies a foreign project_id', () => {
    assertFailClosed(flask.extract_asbuilt_foreign_project);
  });

  test('/api/ai/create-panels-from-forms fails closed when project_id is omitted', () => {
    assertFailClosed(flask.create_panels_omitted_project);
  });

  test('/api/ai/create-panels-from-forms denies a foreign project_id', () => {
    assertFailClosed(flask.create_panels_foreign_project);
  });
});
