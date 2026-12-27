/**
 * Test data fixtures for E2E tests
 */

const LOCAL_DEFAULT_BASE_URL = 'http://localhost:3000';
const configuredBaseUrl =
  process.env.PLAYWRIGHT_TEST_BASE_URL || process.env.STAGING_BASE_URL || '';
if (configuredBaseUrl.includes('dellsystemmanager.vercel.app')) {
  throw new Error(
    'E2E tests refused the production host. Set PLAYWRIGHT_TEST_BASE_URL to the staging site.'
  );
}
if (process.env.CI && !configuredBaseUrl) {
  throw new Error(
    'CI E2E tests require PLAYWRIGHT_TEST_BASE_URL or STAGING_BASE_URL pointing at staging.'
  );
}
const baseUrlForTests = configuredBaseUrl || LOCAL_DEFAULT_BASE_URL;
const isRemoteTarget =
  /^https?:\/\//i.test(baseUrlForTests) &&
  !baseUrlForTests.includes('localhost') &&
  !baseUrlForTests.includes('127.0.0.1');

const testUserPassword = process.env.TEST_USER_PASSWORD;

if (!testUserPassword) {
  throw new Error(
    [
      'TEST_USER_PASSWORD is required for E2E tests.',
      '',
      'Fix: create a local .env.playwright file (not committed) with:',
      '  TEST_USER_PASSWORD=your-supabase-test-user-password',
      '',
      'Or export TEST_USER_PASSWORD in your shell before running Playwright.',
    ].join('\n')
  );
}

if (isRemoteTarget && !process.env.TEST_USER_EMAIL) {
  throw new Error(
    [
      'E2E tests are targeting a deployed URL but TEST_USER_EMAIL is not set.',
      `Target: ${baseUrlForTests}`,
      '',
      'Fix: create a local .env.playwright file (not committed) with:',
      '  TEST_USER_EMAIL=your-supabase-test-user-email',
      '  TEST_USER_PASSWORD=your-supabase-test-user-password',
      '',
      'Or export them in your shell before running Playwright.',
    ].join('\n')
  );
}

export const testUsers = {
  admin: {
    email: process.env.TEST_USER_EMAIL || 'test@example.com',
    password: testUserPassword,
  },
  // Add more test users as needed
};

export const testProjects = {
  valid: {
    name: `Test Project ${Date.now()}`,
    description: 'Test project description for E2E testing',
    location: 'Test Location',
    status: 'active' as const,
  },
  minimal: {
    name: `Minimal Project ${Date.now()}`,
  },
};

export const testDocuments = {
  pdf: {
    name: 'test-document.pdf',
    type: 'application/pdf',
    // In real tests, you'd provide a path to a test file
  },
  excel: {
    name: 'test-data.xlsx',
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
};

export const testAsbuiltData = {
  valid: {
    panelNumber: 'P-001',
    location: 'North Section',
    date: new Date().toISOString().split('T')[0],
    notes: 'Test as-built entry',
  },
};

export const testPanelLayout = {
  valid: {
    panels: [
      {
        id: 'panel-1',
        x: 100,
        y: 100,
        width: 50,
        height: 50,
        rotation: 0,
      },
    ],
  },
};

export const testAIData = {
  documents: {
    pdf: {
      path: '../../backend/test-document.pdf',
      type: 'application/pdf',
    },
    qc: {
      path: '../../backend/test-qc-document.pdf',
      type: 'application/pdf',
    },
  },
  images: {
    form: '../../backend/test-form-image.jpg',
    defect: '../../backend/test-defect-image.jpg',
    clean: '../../backend/test-clean-image.jpg',
  },
  panels: {
    sample: [
      {
        id: 'P001',
        width: 40,
        height: 100,
        x: 0,
        y: 0,
        rotation: 0,
      },
      {
        id: 'P002',
        width: 40,
        height: 100,
        x: 50,
        y: 0,
        rotation: 0,
      },
    ],
  },
  workflows: {
    newProject: 'new_project_setup',
    panelOptimization: 'panel_optimization',
    formReview: 'form_review_and_placement',
  },
};
