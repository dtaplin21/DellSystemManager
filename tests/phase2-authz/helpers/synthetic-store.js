'use strict';

const OWNER_A = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  email: 'owner-a@example.test',
  display_name: 'Owner A',
  displayName: 'Owner A',
  company: 'Synthetic Customer A',
  subscription: 'premium',
  is_admin: false,
  isAdmin: false,
  profile_image_url: null,
  stripe_customer_id: 'cus_synthetic_owner_a',
  stripeCustomerId: 'cus_synthetic_owner_a',
  token: 'synthetic-owner-a-token',
};

const OWNER_B = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  email: 'owner-b@example.test',
  display_name: 'Owner B',
  displayName: 'Owner B',
  company: 'Synthetic Customer B',
  subscription: 'premium',
  is_admin: false,
  isAdmin: false,
  profile_image_url: null,
  stripe_customer_id: 'cus_synthetic_owner_b',
  stripeCustomerId: 'cus_synthetic_owner_b',
  token: 'synthetic-owner-b-token',
};

const COLLABORATOR_C = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  email: 'collaborator-c@example.test',
  display_name: 'Collaborator C',
  displayName: 'Collaborator C',
  company: 'Synthetic Customer C',
  subscription: 'basic',
  is_admin: false,
  isAdmin: false,
  profile_image_url: null,
  stripe_customer_id: null,
  stripeCustomerId: null,
  token: 'synthetic-collaborator-c-token',
};

const PROJECT_A_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_B_ID = '22222222-2222-4222-8222-222222222222';
const PANEL_A_ID = 'panel-a-001';
const PANEL_B_ID = 'panel-b-001';
const LAYOUT_A_ID = '33333333-3333-4333-8333-333333333333';
const LAYOUT_B_ID = '44444444-4444-4444-8444-444444444444';
const DOCUMENT_A_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const DOCUMENT_B_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const FORM_A_ID = 'forma-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FORM_B_ID = 'formb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const JOB_A_ID = 'job-a-001';
const JOB_B_ID = 'job-b-001';
const REQUIREMENTS_A_ID = 'aaaa1111-1111-4111-8111-111111111111';
const REQUIREMENTS_B_ID = 'bbbb2222-2222-4222-8222-222222222222';
const OPERATION_A_ID = '0aaa1111-1111-4111-8111-111111111111';
const OPERATION_B_ID = '0bbb2222-2222-4222-8222-222222222222';
const PGM_A_ID = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const PGM_B_ID = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const TRANSFORM_A_ID = 'aaaaaaaa-3333-4333-8333-aaaaaaaaaaaa';
const TRANSFORM_B_ID = 'bbbbbbbb-4444-4444-8444-bbbbbbbbbbbb';
const PGM_A_DOCUMENT_ID = 'dddddddd-aaaa-4aaa-8aaa-ddddddddaaaa';
const REPORT_A_FILENAME = `QC_Report_${PROJECT_A_ID}_2026-01-01T00-00-00-000Z.xlsx`;
const REPORT_B_FILENAME = `QC_Report_${PROJECT_B_ID}_2026-01-01T00-00-00-000Z.xlsx`;

const SECRET_MARKERS = [
  'Owner A Project',
  'Owner B Project',
  'secret-document-a',
  'secret-document-b',
  'secret-form-a',
  'secret-form-b',
  'secret-requirements-a',
  'secret-job-a',
  'secret-layout-a',
  'secret-telemetry-a',
  'secret-report-a',
  'secret-geometry-a',
  'Owner A synthetic document',
  PANEL_A_ID,
  FORM_A_ID,
  JOB_A_ID,
  DOCUMENT_A_ID,
];

function panelA() {
  return {
    id: PANEL_A_ID,
    x: 120,
    y: 80,
    width: 22.5,
    height: 100,
    rotation: 0,
    shape: 'rectangle',
    panelNumber: 'A-1',
    rollNumber: 'RA-1',
  };
}

function panelB() {
  return {
    id: PANEL_B_ID,
    x: 40,
    y: 40,
    width: 22.5,
    height: 90,
    rotation: 0,
    shape: 'rectangle',
    panelNumber: 'B-1',
    rollNumber: 'RB-1',
  };
}

function createInitialStore() {
  return {
    users: [{ ...OWNER_A }, { ...OWNER_B }, { ...COLLABORATOR_C }],
    projects: [
      {
        id: PROJECT_A_ID,
        user_id: OWNER_A.id,
        userId: OWNER_A.id,
        name: 'Owner A Project',
        description: 'Synthetic project for owner A',
        location: 'Test Site A',
        status: 'active',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: PROJECT_B_ID,
        user_id: OWNER_B.id,
        userId: OWNER_B.id,
        name: 'Owner B Project',
        description: 'Synthetic project for owner B',
        location: 'Test Site B',
        status: 'active',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    layouts: [
      {
        id: LAYOUT_A_ID,
        project_id: PROJECT_A_ID,
        projectId: PROJECT_A_ID,
        panels: [panelA()],
        patches: [{ id: 'patch-a-001', x: 10, y: 10, radius: 1.5, label: 'secret-layout-a' }],
        destructiveTests: [],
        destructive_tests: [],
        width: 4000,
        height: 4000,
        scale: 1,
        marker: 'secret-layout-a',
      },
      {
        id: LAYOUT_B_ID,
        project_id: PROJECT_B_ID,
        projectId: PROJECT_B_ID,
        panels: [panelB()],
        patches: [],
        destructiveTests: [],
        destructive_tests: [],
        width: 4000,
        height: 4000,
        scale: 1,
        marker: 'layout-b',
      },
    ],
    documents: [
      {
        id: DOCUMENT_A_ID,
        projectId: PROJECT_A_ID,
        project_id: PROJECT_A_ID,
        name: 'secret-document-a',
        type: 'application/pdf',
        size: 128,
        path: '/synthetic/secret-document-a.pdf',
        uploadedAt: '2026-01-01T00:00:00.000Z',
        uploadedBy: OWNER_A.id,
        text: 'Owner A synthetic document',
        textContent: 'Owner A synthetic document',
        text_content: 'Owner A synthetic document',
      },
      {
        id: DOCUMENT_B_ID,
        projectId: PROJECT_B_ID,
        project_id: PROJECT_B_ID,
        name: 'secret-document-b',
        type: 'application/pdf',
        size: 64,
        path: '/synthetic/secret-document-b.pdf',
        uploadedAt: '2026-01-01T00:00:00.000Z',
        uploadedBy: OWNER_B.id,
        text: 'Owner B synthetic document',
        textContent: 'Owner B synthetic document',
        text_content: 'Owner B synthetic document',
      },
    ],
    forms: [
      {
        id: FORM_A_ID,
        project_id: PROJECT_A_ID,
        projectId: PROJECT_A_ID,
        domain: 'panel_placement',
        source: 'mobile',
        status: 'pending',
        mapped_data: { note: 'secret-form-a' },
        raw_data: { note: 'secret-form-a' },
        notes: 'secret-form-a',
      },
      {
        id: FORM_B_ID,
        project_id: PROJECT_B_ID,
        projectId: PROJECT_B_ID,
        domain: 'panel_placement',
        source: 'mobile',
        status: 'pending',
        mapped_data: { note: 'secret-form-b' },
        raw_data: { note: 'secret-form-b' },
        notes: 'secret-form-b',
      },
    ],
    jobs: [
      {
        job_id: JOB_A_ID,
        project_id: PROJECT_A_ID,
        asbuilt_record_id: FORM_A_ID,
        status: 'failed',
        progress: 10,
        result: { note: 'secret-job-a' },
        error_message: 'synthetic failure a',
        metadata: { user_id: OWNER_A.id, defect_data: { note: 'secret-job-a' } },
        created_at: '2026-01-01T00:00:00.000Z',
        started_at: null,
        completed_at: null,
        upload_id: null,
      },
      {
        job_id: JOB_B_ID,
        project_id: PROJECT_B_ID,
        asbuilt_record_id: FORM_B_ID,
        status: 'failed',
        progress: 10,
        result: { note: 'job-b' },
        error_message: 'synthetic failure b',
        metadata: { user_id: OWNER_B.id },
        created_at: '2026-01-01T00:00:00.000Z',
        started_at: null,
        completed_at: null,
        upload_id: null,
      },
    ],
    requirements: [
      {
        id: REQUIREMENTS_A_ID,
        projectId: PROJECT_A_ID,
        project_id: PROJECT_A_ID,
        panelSpecifications: {
          panelCount: 1,
          panelNumbers: ['A-1'],
          dimensions: '22.5x100',
          note: 'secret-requirements-a',
        },
        materialRequirements: { primaryMaterial: 'HDPE', thickness: '60 mil' },
        rollInventory: { rolls: [{ id: 'RA-1' }] },
        installationNotes: { requirements: 'secret-requirements-a' },
        siteDimensions: { width: 100, length: 200 },
        confidenceScore: 80,
      },
      {
        id: REQUIREMENTS_B_ID,
        projectId: PROJECT_B_ID,
        project_id: PROJECT_B_ID,
        panelSpecifications: { panelCount: 1, panelNumbers: ['B-1'] },
        confidenceScore: 40,
      },
    ],
    complianceValidations: [
      {
        id: '0vaa1111-1111-4111-8111-111111111111',
        projectId: PROJECT_A_ID,
        project_id: PROJECT_A_ID,
        validationType: 'boundary',
        passed: false,
        issues: [{ note: 'secret-layout-a' }],
      },
    ],
    planGeometryModels: [
      {
        id: PGM_A_ID,
        projectId: PROJECT_A_ID,
        project_id: PROJECT_A_ID,
        documentId: PGM_A_DOCUMENT_ID,
        document_id: PGM_A_DOCUMENT_ID,
        siteBoundary: [
          { x: 0, y: 0, marker: 'secret-geometry-a' },
          { x: 4000, y: 0 },
          { x: 4000, y: 4000 },
          { x: 0, y: 4000 },
        ],
        referencePoints: [],
        siteWidth: 4000,
        siteHeight: 4000,
        units: 'feet',
        scaleFactor: 1,
        marker: 'secret-geometry-a',
        confidenceScore: 0.91,
        noGoZones: [],
        no_go_zones: [],
        panelMapRequirements: {},
        panel_map_requirements: {},
      },
      {
        id: PGM_B_ID,
        projectId: PROJECT_B_ID,
        project_id: PROJECT_B_ID,
        documentId: DOCUMENT_B_ID,
        document_id: DOCUMENT_B_ID,
        siteBoundary: [
          { x: 0, y: 0 },
          { x: 1000, y: 0 },
          { x: 1000, y: 1000 },
          { x: 0, y: 1000 },
        ],
        referencePoints: [],
        siteWidth: 1000,
        siteHeight: 1000,
        units: 'feet',
        scaleFactor: 1,
        marker: 'geometry-b',
        confidenceScore: 0.5,
        noGoZones: [],
        no_go_zones: [],
        panelMapRequirements: {},
        panel_map_requirements: {},
      },
    ],
    layoutTransforms: [
      {
        id: TRANSFORM_A_ID,
        projectId: PROJECT_A_ID,
        project_id: PROJECT_A_ID,
        planGeometryModelId: PGM_A_ID,
        plan_geometry_model_id: PGM_A_ID,
        translationX: 12.5,
        translationY: 8.25,
        rotationDegrees: 0,
        scaleX: 9.876,
        scaleY: 9.876,
        method: 'boundary_fit',
        isActive: true,
        marker: 'secret-geometry-a',
      },
      {
        id: TRANSFORM_B_ID,
        projectId: PROJECT_B_ID,
        project_id: PROJECT_B_ID,
        planGeometryModelId: PGM_B_ID,
        plan_geometry_model_id: PGM_B_ID,
        translationX: 1,
        translationY: 1,
        rotationDegrees: 0,
        scaleX: 1,
        scaleY: 1,
        method: 'boundary_fit',
        isActive: true,
        marker: 'transform-b',
      },
    ],
    complianceOperations: [
      {
        id: OPERATION_A_ID,
        projectId: PROJECT_A_ID,
        project_id: PROJECT_A_ID,
        operationType: 'PROPOSE_SHAPE_CORRECTION',
        operationData: { panelId: PANEL_A_ID },
        riskLevel: 'critical',
        status: 'pending',
        requiresApproval: true,
        changePlan: { description: 'secret-layout-a' },
      },
      {
        id: OPERATION_B_ID,
        projectId: PROJECT_B_ID,
        project_id: PROJECT_B_ID,
        operationType: 'PROPOSE_SHAPE_CORRECTION',
        operationData: { panelId: PANEL_B_ID },
        riskLevel: 'critical',
        status: 'pending',
        requiresApproval: true,
      },
    ],
    costMetrics: [
      {
        user_id: OWNER_A.id,
        user_tier: 'paid_user',
        service: 'openai',
        model: 'gpt-6.3-astra',
        cost: 1.23,
        tokens: 100,
        metadata: { note: 'secret-telemetry-a' },
      },
      {
        user_id: OWNER_B.id,
        user_tier: 'paid_user',
        service: 'openai',
        model: 'gpt-6.3-astra',
        cost: 0.45,
        tokens: 40,
        metadata: { note: 'telemetry-b' },
      },
    ],
    errorLogs: [
      {
        error_name: 'OwnerAError',
        error_message: 'secret-telemetry-a',
        user_id: OWNER_A.id,
        environment: 'test',
      },
      {
        error_name: 'OwnerBError',
        error_message: 'telemetry-b',
        user_id: OWNER_B.id,
        environment: 'test',
      },
    ],
    analyticsEvents: [],
    files: [],
    asbuilt: [],
    qcData: [],
    userSettings: [],
  };
}

function cloneStore(store) {
  return JSON.parse(JSON.stringify(store));
}

function snapshotStore(store) {
  return JSON.stringify({
    users: store.users,
    projects: store.projects,
    layouts: store.layouts,
    documents: store.documents,
    forms: store.forms,
    jobs: store.jobs,
    requirements: store.requirements,
    complianceOperations: store.complianceOperations,
    complianceValidations: store.complianceValidations,
    planGeometryModels: store.planGeometryModels,
    layoutTransforms: store.layoutTransforms,
    costMetrics: store.costMetrics,
    errorLogs: store.errorLogs,
  });
}

module.exports = {
  OWNER_A,
  OWNER_B,
  COLLABORATOR_C,
  PROJECT_A_ID,
  PROJECT_B_ID,
  PANEL_A_ID,
  PANEL_B_ID,
  LAYOUT_A_ID,
  DOCUMENT_A_ID,
  DOCUMENT_B_ID,
  FORM_A_ID,
  FORM_B_ID,
  JOB_A_ID,
  JOB_B_ID,
  REQUIREMENTS_A_ID,
  OPERATION_A_ID,
  OPERATION_B_ID,
  PGM_A_ID,
  PGM_B_ID,
  TRANSFORM_A_ID,
  TRANSFORM_B_ID,
  PGM_A_DOCUMENT_ID,
  REPORT_A_FILENAME,
  REPORT_B_FILENAME,
  SECRET_MARKERS,
  panelA,
  panelB,
  createInitialStore,
  cloneStore,
  snapshotStore,
};
