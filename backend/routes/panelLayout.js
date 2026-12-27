const express = require('express');
const router = express.Router();
const panelLayoutService = require('../services/panelLayoutService');
const { auth } = require('../middlewares/auth');
const { requireProjectAccess, mapOwnerScopedError } = require('../middlewares/projectAccess');
const { subscriptionCheck } = require('../middlewares/subscription');

function handleRouteError(error, res, next, fallbackMessage) {
  if (error?.code === 'PROJECT_NOT_FOUND' || error?.code === 'AUTH_USER_REQUIRED' || error?.status === 404 || error?.status === 401) {
    return mapOwnerScopedError(error, res, next);
  }

  console.error(fallbackMessage, error);
  return res.status(500).json({
    error: fallbackMessage,
    details: error.message
  });
}

// Create a single panel
router.post('/create-panel', auth, requireProjectAccess, async (req, res, next) => {
  try {
    const { projectId, panelData } = req.body;

    if (!projectId) {
      return res.status(400).json({ error: 'Project ID is required' });
    }

    if (!panelData) {
      return res.status(400).json({ error: 'Panel data is required' });
    }

    const newPanel = await panelLayoutService.createPanel(projectId, panelData, req.user.id);

    res.json({
      success: true,
      panel: newPanel,
      message: 'Panel created successfully'
    });

  } catch (error) {
    return handleRouteError(error, res, next, 'Failed to create panel');
  }
});

// Move a panel to a new position
router.post('/move-panel', auth, requireProjectAccess, async (req, res, next) => {
  try {
    const { projectId, panelId, newPosition } = req.body;

    if (!projectId || !panelId || !newPosition) {
      return res.status(400).json({ 
        error: 'Project ID, panel ID, and new position are required' 
      });
    }

    const updatedPanel = await panelLayoutService.movePanel(projectId, panelId, newPosition, req.user.id);

    res.json({
      success: true,
      panel: updatedPanel,
      message: 'Panel moved successfully'
    });

  } catch (error) {
    console.error('Error moving panel:', error);
    console.error('Error details:', {
      message: error.message,
      stack: error.stack,
      name: error.name
    });
    if (error?.code === 'PROJECT_NOT_FOUND' || error?.code === 'AUTH_USER_REQUIRED') {
      return mapOwnerScopedError(error, res, next);
    }
    res.status(500).json({
      error: 'Failed to move panel',
      details: error.message,
      type: error.name || 'Error'
    });
  }
});

// Delete a panel
router.delete('/delete-panel', auth, requireProjectAccess, async (req, res, next) => {
  try {
    const { projectId, panelId } = req.body;

    if (!projectId || !panelId) {
      return res.status(400).json({ 
        error: 'Project ID and panel ID are required' 
      });
    }

    const result = await panelLayoutService.deletePanel(projectId, panelId, req.user.id);

    res.json({
      success: true,
      result,
      message: 'Panel deleted successfully'
    });

  } catch (error) {
    return handleRouteError(error, res, next, 'Failed to delete panel');
  }
});

// Get layout for a project (authenticated)
router.get('/get-layout/:projectId', auth, requireProjectAccess, async (req, res, next) => {
  try {
    const { projectId } = req.params;

    if (!projectId) {
      return res.status(400).json({ error: 'Project ID is required' });
    }

    const layout = await panelLayoutService.getLayout(projectId, req.user.id);

    res.json({
      success: true,
      layout,
      message: 'Layout retrieved successfully'
    });

  } catch (error) {
    return handleRouteError(error, res, next, 'Failed to get layout');
  }
});

// Get layout for a project (SSR route retained, now authenticated and owner-scoped)
router.get('/ssr-layout/:projectId', auth, requireProjectAccess, async (req, res, next) => {
  try {
    const { projectId } = req.params;

    if (!projectId) {
      return res.status(400).json({ error: 'Project ID is required' });
    }

    const layout = await panelLayoutService.getLayout(projectId, req.user.id);

    res.json({
      success: true,
      layout,
      message: 'Layout retrieved successfully'
    });

  } catch (error) {
    return handleRouteError(error, res, next, 'Failed to get layout');
  }
});

// Batch operations (create multiple panels)
router.post('/batch-operations', auth, requireProjectAccess, async (req, res, next) => {
  try {
    const { projectId, operations } = req.body;

    if (!projectId || !operations || !Array.isArray(operations)) {
      return res.status(400).json({ 
        error: 'Project ID and operations array are required' 
      });
    }

    const results = [];

    for (const operation of operations) {
      try {
        switch (operation.type) {
          case 'CREATE_PANEL':
            const newPanel = await panelLayoutService.createPanel(projectId, operation.payload, req.user.id);
            results.push({ success: true, type: 'CREATE_PANEL', panel: newPanel });
            break;

          case 'MOVE_PANEL':
            // Validate newPosition before moving
            if (!operation.payload.newPosition || typeof operation.payload.newPosition !== 'object') {
              results.push({ 
                success: false, 
                type: 'MOVE_PANEL', 
                error: 'Invalid newPosition: must be an object' 
              });
              break;
            }
            
            // Validate rotation if present
            if (operation.payload.newPosition.rotation !== undefined) {
              const rotation = operation.payload.newPosition.rotation;
              if (typeof rotation !== 'number' || rotation < 0 || rotation >= 360 || !isFinite(rotation)) {
                results.push({ 
                  success: false, 
                  type: 'MOVE_PANEL', 
                  error: 'Invalid rotation: must be a number between 0 and 360 degrees' 
                });
                break;
              }
            }
            
            try {
              const movedPanel = await panelLayoutService.movePanel(
                projectId, 
                operation.payload.panelId, 
                operation.payload.newPosition,
                req.user.id
              );
              results.push({ success: true, type: 'MOVE_PANEL', panel: movedPanel });
            } catch (error) {
              results.push({ 
                success: false, 
                type: 'MOVE_PANEL', 
                error: error.message || 'Failed to move panel',
                panelId: operation.payload.panelId
              });
            }
            break;

          case 'DELETE_PANEL':
            const deleteResult = await panelLayoutService.deletePanel(
              projectId, 
              operation.payload.panelId,
              req.user.id
            );
            results.push({ success: true, type: 'DELETE_PANEL', result: deleteResult });
            break;

          default:
            results.push({ 
              success: false, 
              type: operation.type, 
              error: 'Unknown operation type' 
            });
        }
      } catch (error) {
        results.push({ 
          success: false, 
          type: operation.type, 
          error: error.message 
        });
      }
    }

    res.json({
      success: true,
      results,
      message: 'Batch operations completed'
    });

  } catch (error) {
    return handleRouteError(error, res, next, 'Failed to execute batch operations');
  }
});

// Optimize layout
router.post('/optimize', auth, requireProjectAccess, subscriptionCheck('premium'), async (req, res, next) => {
  try {
    const { projectId, constraints } = req.body;

    if (!projectId) {
      return res.status(400).json({ error: 'Project ID is required' });
    }

    const optimizedPanels = await panelLayoutService.optimizeLayout(projectId, constraints, req.user.id);

    res.json({
      success: true,
      panels: optimizedPanels,
      message: 'Layout optimized successfully'
    });

  } catch (error) {
    return handleRouteError(error, res, next, 'Failed to optimize layout');
  }
});

// Execute AI-generated layout actions
router.post('/execute-ai-layout', auth, requireProjectAccess, subscriptionCheck('premium'), async (req, res, next) => {
  try {
    const { projectId, actions } = req.body;

    if (!projectId || !actions || !Array.isArray(actions)) {
      return res.status(400).json({ 
        error: 'Project ID and actions array are required' 
      });
    }

    const results = [];

    for (const action of actions) {
      try {
        switch (action.type) {
          case 'CREATE_PANEL':
            const newPanel = await panelLayoutService.createPanel(projectId, action.payload, req.user.id);
            results.push({ 
              success: true, 
              type: 'CREATE_PANEL', 
              panel: newPanel,
              actionId: action.id 
            });
            break;

          case 'MOVE_PANEL':
            // Validate newPosition before moving
            if (!action.payload.newPosition || typeof action.payload.newPosition !== 'object') {
              results.push({ 
                success: false, 
                type: 'MOVE_PANEL', 
                error: 'Invalid newPosition: must be an object',
                actionId: action.id 
              });
              break;
            }
            
            // Validate rotation if present
            if (action.payload.newPosition.rotation !== undefined) {
              const rotation = action.payload.newPosition.rotation;
              if (typeof rotation !== 'number' || rotation < 0 || rotation >= 360 || !isFinite(rotation)) {
                results.push({ 
                  success: false, 
                  type: 'MOVE_PANEL', 
                  error: 'Invalid rotation: must be a number between 0 and 360 degrees',
                  actionId: action.id 
                });
                break;
              }
            }
            
            try {
              const movedPanel = await panelLayoutService.movePanel(
                projectId, 
                action.payload.panelId, 
                action.payload.newPosition,
                req.user.id
              );
              results.push({ 
                success: true, 
                type: 'MOVE_PANEL', 
                panel: movedPanel,
                actionId: action.id 
              });
            } catch (error) {
              results.push({ 
                success: false, 
                type: 'MOVE_PANEL', 
                error: error.message || 'Failed to move panel',
                panelId: action.payload.panelId,
                actionId: action.id 
              });
            }
            break;

          case 'DELETE_PANEL':
            const deleteResult = await panelLayoutService.deletePanel(
              projectId, 
              action.payload.panelId,
              req.user.id
            );
            results.push({ 
              success: true, 
              type: 'DELETE_PANEL', 
              result: deleteResult,
              actionId: action.id 
            });
            break;

          default:
            results.push({ 
              success: false, 
              type: action.type, 
              error: 'Unknown action type',
              actionId: action.id 
            });
        }
      } catch (error) {
        results.push({ 
          success: false, 
          type: action.type, 
          error: error.message,
          actionId: action.id 
        });
      }
    }

    const successCount = results.filter(r => r.success).length;
    const totalCount = results.length;

    res.json({
      success: true,
      results,
      summary: {
        totalActions: totalCount,
        successfulActions: successCount,
        failedActions: totalCount - successCount,
        successRate: (successCount / totalCount) * 100
      },
      message: `Executed ${successCount}/${totalCount} AI layout actions successfully`
    });

  } catch (error) {
    return handleRouteError(error, res, next, 'Failed to execute AI layout');
  }
});

module.exports = router;
