'use strict';

const { readRepoFile } = require('./helpers/source');

function extractDefaultUrl(source, pattern) {
  const match = source.match(pattern);
  return match ? match[1] : null;
}

function hostnameOf(urlString) {
  try {
    return new URL(urlString).hostname.toLowerCase();
  } catch (error) {
    return String(urlString || '').toLowerCase();
  }
}

describe('P5-13 AI and frontend URL defaults', () => {
  test('backend/services/ai-connector.js default AI port is 5001', () => {
    const source = readRepoFile('backend/services/ai-connector.js');
    const fallback = extractDefaultUrl(source, /AI_SERVICE_URL\s*=\s*config\.raw\.AI_SERVICE_URL\s*\|\|\s*'([^']+)'/);
    expect(fallback).toBeTruthy();
    expect(fallback).toMatch(/:5001\b/);
    expect(fallback).not.toMatch(/:5000\b/);
  });

  test('frontend/env.template uses backend 8003 and AI 5001, or a documented authenticated backend proxy', () => {
    const source = readRepoFile('frontend/env.template');
    const backend = extractDefaultUrl(source, /NEXT_PUBLIC_BACKEND_URL=(\S+)/);
    const ai = extractDefaultUrl(source, /NEXT_PUBLIC_AI_SERVICE_URL=(\S+)/);
    const documentedProxy =
      /backend[- ]proxy/i.test(source) &&
      /auth/i.test(source) &&
      !/localhost:5000/.test(source);
    const alignedDefaults = /:8003\b/.test(backend || '') && /:5001\b/.test(ai || '');
    expect(alignedDefaults || documentedProxy).toBe(true);
    expect(ai || '').not.toMatch(/localhost:5000/);
  });

  test('keep-alive AI default is not the backend host', () => {
    const workflow = readRepoFile('.github/workflows/keep-alive.yml');
    const script = readRepoFile('scripts/keep-alive-ping.js');

    const workflowBackend = extractDefaultUrl(
      workflow,
      /BACKEND_URL:\s*\$\{\{\s*secrets\.BACKEND_URL\s*\|\|\s*'([^']+)'\s*\}\}/
    );
    const workflowAi = extractDefaultUrl(
      workflow,
      /AI_SERVICE_URL:\s*\$\{\{\s*secrets\.AI_SERVICE_URL\s*\|\|\s*'([^']+)'\s*\}\}/
    );
    const scriptBackend = extractDefaultUrl(script, /BACKEND_URL\s*=\s*process\.env\.BACKEND_URL\s*\|\|\s*'([^']+)'/);
    const scriptAi = extractDefaultUrl(script, /AI_SERVICE_URL\s*=\s*process\.env\.AI_SERVICE_URL\s*\|\|\s*'([^']+)'/);

    expect(workflowBackend).toBeTruthy();
    expect(workflowAi).toBeTruthy();
    expect(scriptBackend).toBeTruthy();
    expect(scriptAi).toBeTruthy();

    expect(hostnameOf(workflowAi)).not.toBe(hostnameOf(workflowBackend));
    expect(hostnameOf(scriptAi)).not.toBe(hostnameOf(scriptBackend));
    expect(workflowAi).not.toBe(workflowBackend);
    expect(scriptAi).not.toBe(scriptBackend);
  });

  test('blueprint AI service name remains quality-control-quality-assurance', () => {
    const source = readRepoFile('render.yaml');
    expect(source).toMatch(/name:\s*quality-control-quality-assurance/);
  });
});
