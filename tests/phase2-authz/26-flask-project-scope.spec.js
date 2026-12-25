'use strict';

const { runPython } = require('./helpers/python-runner');

function denied(result) {
  expect([403, 404]).toContain(result.status);
  const serialized = JSON.stringify(result);
  expect(serialized).not.toContain('secret-document-a');
  expect(serialized).not.toContain('secret-layout-a');
  expect(serialized).not.toContain('synthetic-flask-chat');
}

describe('P2-26 Flask project-scoped routes deny foreign project_id', () => {
  let flask;

  beforeAll(() => {
    flask = runPython('flask');
  });

  test('owner B token cannot chat against owner A project_id', () => {
    denied(flask.chat_owner_b_project_a);
    const hybridCalls = (flask.chat_owner_b_project_a.calls || []).filter(
      (call) => call.op === 'chat_message_hybrid'
    );
    expect(hybridCalls).toEqual([]);
  });

  test('owner B token cannot extract plan geometry for owner A project_id', () => {
    denied(flask.extract_geometry_owner_b_project_a);
    expect(flask.extract_geometry_owner_b_project_a.status).not.toBe(200);
  });

  test('owner B token cannot analyze image for owner A project_id', () => {
    denied(flask.analyze_image_owner_b_project_a);
    const analyzeCalls = (flask.analyze_image_owner_b_project_a.calls || []).filter(
      (call) => call.op === 'analyze_image'
    );
    expect(analyzeCalls).toEqual([]);
  });

  test('owner B token cannot automate panel population for owner A project_id', () => {
    denied(flask.automate_panel_owner_b_project_a);
    const automationCalls = (flask.automate_panel_owner_b_project_a.calls || []).filter(
      (call) => call.op === 'automate_panel_population_from_defects'
    );
    expect(automationCalls).toEqual([]);
  });
});
