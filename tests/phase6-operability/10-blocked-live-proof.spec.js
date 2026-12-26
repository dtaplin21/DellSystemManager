'use strict';

const { FORBIDDEN_HOST_MARKERS, classifyDatabaseUrl } = require('./helpers/isolation-guard');

describe('P6-10 live proof remains blocked under isolation', () => {
  test('live backend and AI hostnames are forbidden destinations', () => {
    expect(FORBIDDEN_HOST_MARKERS).toContain('render.com');
    expect(classifyDatabaseUrl('postgresql://user:pass@db.example.render.com:5432/app').forbidden).toBe(true);
  });

  test('live iOS hostname proof is blocked; source alignment is the required evidence', async () => {
    await expect(fetch('https://geosyntec-backend-ugea.onrender.com/health')).rejects.toThrow(
      /refused outbound fetch to non-local host/
    );
  });

  test('live object-store proof is blocked; isolated tests do not configure a production bucket', () => {
    expect(process.env.S3_BUCKET).toBeUndefined();
    expect(process.env.OBJECT_STORE_BUCKET).toBeUndefined();
    expect(process.env.STORAGE_BUCKET).toBeUndefined();
    expect(process.env.AWS_ACCESS_KEY_ID).toBeUndefined();
  });
});
