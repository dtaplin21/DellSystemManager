'use strict';

process.env.NODE_ENV = 'test';

const { assertSafeTestDestinations, classifyDatabaseUrl } = require('./helpers/isolation-guard');
const { createIsolatedProjectContextRuntime } = require('./helpers/isolated-project-context');
const {
  OWNER_A,
  OWNER_B,
  COLLABORATOR_C,
  PROJECT_A_ID,
} = require('./helpers/synthetic-store');

describe('Phase 1 correction: project-context-store isolation and caller-keyed cache', () => {
  let runtime;

  beforeAll(() => {
    assertSafeTestDestinations();
    runtime = createIsolatedProjectContextRuntime();
  });

  afterAll(() => {
    if (runtime) runtime.restore();
  });

  beforeEach(() => {
    runtime.reset();
  });

  test('isolation guard uses only the synthetic mock destination and mocked db boundary', () => {
    const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
    expect(destination.disposableSentinel).toBe(true);
    expect(destination.forbidden).toBe(false);
    runtime.runtime.assertMocksInstalled();
    expect(process.env.SUPABASE_URL).toBe('https://phase1-authz.example.test');
  });

  test('getProjectContext rejects missing, empty, and non-string userId', async () => {
    await expect(runtime.store.getProjectContext(PROJECT_A_ID)).rejects.toMatchObject({
      code: 'AUTH_USER_REQUIRED',
    });
    await expect(runtime.store.getProjectContext(PROJECT_A_ID, '')).rejects.toMatchObject({
      code: 'AUTH_USER_REQUIRED',
    });
    await expect(runtime.store.getProjectContext(PROJECT_A_ID, '   ')).rejects.toMatchObject({
      code: 'AUTH_USER_REQUIRED',
    });
    await expect(runtime.store.getProjectContext(PROJECT_A_ID, null)).rejects.toMatchObject({
      code: 'AUTH_USER_REQUIRED',
    });
  });

  test('authenticated owner can load own project context', async () => {
    const context = await runtime.store.getProjectContext(PROJECT_A_ID, OWNER_A.id);
    expect(context).toBeTruthy();
    expect(context.project.id).toBe(PROJECT_A_ID);
    expect(context.project.name).toBe('Owner A Project');
    expect(Array.isArray(context.documents)).toBe(true);
    expect(context.documents.some((doc) => doc.name === 'secret-document-a')).toBe(true);
  });

  test('non-owner and collaborator are denied project context', async () => {
    await expect(runtime.store.getProjectContext(PROJECT_A_ID, OWNER_B.id)).rejects.toMatchObject({
      code: 'PROJECT_NOT_FOUND',
    });
    await expect(runtime.store.getProjectContext(PROJECT_A_ID, COLLABORATOR_C.id)).rejects.toMatchObject({
      code: 'PROJECT_NOT_FOUND',
    });
  });

  test('cache is keyed by caller and does not leak owner context to a later non-owner', async () => {
    const ownerContext = await runtime.store.getProjectContext(PROJECT_A_ID, OWNER_A.id);
    expect(ownerContext.project.name).toBe('Owner A Project');

    const cacheKeys = Array.from(runtime.store.contextCache.keys());
    expect(cacheKeys).toContain(`${PROJECT_A_ID}::${OWNER_A.id}`);
    expect(cacheKeys).not.toContain(PROJECT_A_ID);
    expect(runtime.store.contextCache.has(PROJECT_A_ID)).toBe(false);

    await expect(runtime.store.getProjectContext(PROJECT_A_ID, OWNER_B.id)).rejects.toMatchObject({
      code: 'PROJECT_NOT_FOUND',
    });

    const leaked = cacheKeys
      .map((key) => runtime.store.contextCache.get(key))
      .find((cached) => cached && cached.project && cached.project.name === 'Owner A Project' && cacheKeys.includes(PROJECT_A_ID));
    expect(leaked).toBeUndefined();

    const ownerAgain = await runtime.store.getProjectContext(PROJECT_A_ID, OWNER_A.id);
    expect(ownerAgain.project.name).toBe('Owner A Project');
    expect(ownerAgain.project.id).toBe(PROJECT_A_ID);
  });

  test('owner B cache entry cannot be read through owner A caller key', async () => {
    const ownerB = await runtime.store.getProjectContext(
      '22222222-2222-4222-8222-222222222222',
      OWNER_B.id
    );
    expect(ownerB.project.name).toBe('Owner B Project');
    expect(Array.from(runtime.store.contextCache.keys())).toContain(
      `22222222-2222-4222-8222-222222222222::${OWNER_B.id}`
    );

    const ownerA = await runtime.store.getProjectContext(PROJECT_A_ID, OWNER_A.id);
    expect(ownerA.project.name).toBe('Owner A Project');
    expect(ownerA.project.name).not.toBe('Owner B Project');
    expect(runtime.store.contextCache.has(`${PROJECT_A_ID}::${OWNER_B.id}`)).toBe(false);
  });
});
