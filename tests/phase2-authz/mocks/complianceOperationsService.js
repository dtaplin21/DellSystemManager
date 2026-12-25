'use strict';

const { getRuntime } = require('../helpers/mock-boundary');
const { PROJECT_A_ID } = require('../helpers/synthetic-store');

function record(op, detail) {
  const runtime = getRuntime();
  runtime.state.audit.serviceCalls.push({ op, ...detail });
  runtime.state.audit.businessOps.push({ op, detail });
}

function mutateLayout(projectId) {
  const runtime = getRuntime();
  const layout = runtime.state.store.layouts.find(
    (row) => row.projectId === projectId || row.project_id === projectId
  );
  if (layout) {
    layout.marker = `${layout.marker || 'layout'}-mutated`;
    runtime.state.audit.mutations.push({ op: 'compliance.layout.mutate', detail: { projectId } });
  }
}

const service = {
  async extractPlanGeometry(projectId, documentIds) {
    record('compliance.extractPlanGeometry', { projectId, documentIds });
    mutateLayout(projectId);
    return { plan_geometry_model_id: 'pgm-synthetic', confidence_score: 0.9 };
  },
  async registerLayoutToPlan(projectId) {
    record('compliance.registerLayoutToPlan', { projectId });
    mutateLayout(projectId);
    return { transform_id: 'tf-synthetic', confidence_score: 0.9 };
  },
  async validateLayoutScale(projectId) {
    record('compliance.validateLayoutScale', { projectId });
    return { valid: true, projectId, marker: projectId === PROJECT_A_ID ? 'secret-layout-a' : 'layout-b' };
  },
  async applyLayoutTransform(projectId) {
    record('compliance.applyLayoutTransform', { projectId });
    mutateLayout(projectId);
    return { operation_id: 'op-apply', status: 'pending' };
  },
  async validateBoundaryCompliance(projectId) {
    record('compliance.validateBoundaryCompliance', { projectId });
    return { valid: true, projectId };
  },
  async clampToBoundary(projectId) {
    record('compliance.clampToBoundary', { projectId });
    mutateLayout(projectId);
    return { operation_id: 'op-clamp', status: 'pending' };
  },
  async validatePanelShapes(projectId) {
    record('compliance.validatePanelShapes', { projectId });
    return { valid: true, projectId };
  },
  async proposeShapeCorrection(projectId, panelId) {
    record('compliance.proposeShapeCorrection', { projectId, panelId });
    mutateLayout(projectId);
    return { proposal_id: 'op-shape', status: 'pending' };
  },
  async rejectOperation(operationId, userId, reason) {
    const runtime = getRuntime();
    record('compliance.rejectOperation', { operationId, userId, reason });
    const operation = runtime.state.store.complianceOperations.find((row) => row.id === operationId);
    if (operation) {
      operation.status = 'rejected';
      operation.rejectedBy = userId;
      runtime.state.audit.mutations.push({ op: 'compliance.rejectOperation', detail: { operationId } });
    }
    return { success: true, operationId, status: 'rejected' };
  },
  async approveOperation(operationId, userId) {
    const runtime = getRuntime();
    record('compliance.approveOperation', { operationId, userId });
    const operation = runtime.state.store.complianceOperations.find((row) => row.id === operationId);
    if (operation) {
      operation.status = 'approved';
      operation.approvedBy = userId;
      runtime.state.audit.mutations.push({ op: 'compliance.approveOperation', detail: { operationId } });
      mutateLayout(operation.projectId || operation.project_id);
    }
    return { success: true, operationId, status: 'approved' };
  },
};

module.exports = service;
