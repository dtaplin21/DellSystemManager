const express = require('express');
const router = express.Router();
const { auth } = require('../middlewares/auth');
const { db } = require('../db');
const { userSettings } = require('../db/schema');
const { eq } = require('drizzle-orm');
const logger = require('../lib/logger');

/**
 * GET /api/settings
 * Get user settings
 */
router.get('/', auth, async (req, res, next) => {
  try {
    const userId = req.user.id;

    let [settings] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, userId))
      .limit(1);

    // If no settings exist, create default settings
    if (!settings) {
      const [newSettings] = await db
        .insert(userSettings)
        .values({
          userId,
          autoCreateFromForms: true,  // Default to enabled
          autoCreateProjectIds: []
        })
        .returning();

      settings = newSettings;
    }

    res.json({
      success: true,
      settings: {
        autoCreateFromForms: settings.autoCreateFromForms,
        autoCreateProjectIds: settings.autoCreateProjectIds || [],
        automationTriggerTiming: settings.automationTriggerTiming || 'approval'
      }
    });
  } catch (error) {
    logger.error('[SETTINGS] Error fetching user settings', { error: error.message, stack: error.stack });
    next(error);
  }
});

/**
 * PUT /api/settings
 * Update user settings
 */
router.put('/', auth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { autoCreateFromForms, autoCreateProjectIds, automationTriggerTiming } = req.body;

    // Validate automationTriggerTiming
    if (automationTriggerTiming && !['upload', 'approval'].includes(automationTriggerTiming)) {
      return res.status(400).json({
        success: false,
        error: 'automationTriggerTiming must be either "upload" or "approval"'
      });
    }

    // Check if settings exist
    let [existingSettings] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, userId))
      .limit(1);

    let updatedSettings;
    if (existingSettings) {
      // Update existing settings
      [updatedSettings] = await db
        .update(userSettings)
        .set({
          autoCreateFromForms: autoCreateFromForms !== undefined ? autoCreateFromForms : existingSettings.autoCreateFromForms,
          autoCreateProjectIds: autoCreateProjectIds !== undefined ? autoCreateProjectIds : existingSettings.autoCreateProjectIds,
          automationTriggerTiming: automationTriggerTiming !== undefined ? automationTriggerTiming : existingSettings.automationTriggerTiming,
          updatedAt: new Date()
        })
        .where(eq(userSettings.userId, userId))
        .returning();
    } else {
      // Create new settings
      [updatedSettings] = await db
        .insert(userSettings)
        .values({
          userId,
          autoCreateFromForms: autoCreateFromForms !== undefined ? autoCreateFromForms : true,  // Default to enabled
          autoCreateProjectIds: autoCreateProjectIds !== undefined ? autoCreateProjectIds : [],
          automationTriggerTiming: automationTriggerTiming || 'approval'
        })
        .returning();
    }

    res.json({
      success: true,
      settings: {
        autoCreateFromForms: updatedSettings.autoCreateFromForms,
        autoCreateProjectIds: updatedSettings.autoCreateProjectIds || [],
        automationTriggerTiming: updatedSettings.automationTriggerTiming || 'approval'
      }
    });
  } catch (error) {
    logger.error('[SETTINGS] Error updating user settings', { error: error.message });
    next(error);
  }
});

/**
 * GET /api/settings/auto-create
 * Get auto-create setting for specific project
 */
router.get('/auto-create', auth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { projectId } = req.query;

    if (!projectId) {
      return res.status(400).json({
        success: false,
        error: 'projectId query parameter is required'
      });
    }

    let [settings] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, userId))
      .limit(1);

    if (!settings) {
      return res.json({
        success: true,
        enabled: true,  // Default to enabled
        source: 'default'
      });
    }

    // Check global setting first
    if (settings.autoCreateFromForms) {
      return res.json({
        success: true,
        enabled: true,
        source: 'global'
      });
    }

    // Check project-specific setting
    // Convert projectId to string for comparison to handle UUID/string mismatches
    const projectIdStr = String(projectId);
    const projectIds = settings.autoCreateProjectIds || [];
    const projectIdsStr = Array.isArray(projectIds) 
      ? projectIds.map(id => String(id))
      : [];
    const isProjectEnabled = projectIdsStr.includes(projectIdStr);

    res.json({
      success: true,
      enabled: isProjectEnabled,
      source: isProjectEnabled ? 'project' : 'disabled'
    });
  } catch (error) {
    logger.error('[SETTINGS] Error fetching auto-create setting', { error: error.message });
    next(error);
  }
});

/**
 * PUT /api/settings/auto-create/:projectId
 * Enable/disable auto-create for specific project
 */
router.put('/auto-create/:projectId', auth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { projectId } = req.params;
    const { enabled } = req.body;

    if (typeof enabled !== 'boolean') {
      return res.status(400).json({
        success: false,
        error: 'enabled must be a boolean'
      });
    }

    // Get or create settings
    let [settings] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, userId))
      .limit(1);

    if (!settings) {
      [settings] = await db
        .insert(userSettings)
        .values({
          userId,
          autoCreateFromForms: true,  // Default to enabled
          autoCreateProjectIds: enabled ? [projectId] : []
        })
        .returning();
    } else {
      // Update project-specific list
      // Convert projectId to string for comparison to handle UUID/string mismatches
      const projectIdStr = String(projectId);
      const projectIds = settings.autoCreateProjectIds || [];
      const projectIdsStr = Array.isArray(projectIds) 
        ? projectIds.map(id => String(id))
        : [];
      let updatedProjectIds;

      if (enabled) {
        // Add project ID if not already present
        updatedProjectIds = projectIdsStr.includes(projectIdStr) 
          ? projectIds 
          : [...projectIds, projectId];
      } else {
        // Remove project ID (compare as strings)
        updatedProjectIds = projectIds.filter(id => String(id) !== projectIdStr);
      }

      [settings] = await db
        .update(userSettings)
        .set({
          autoCreateProjectIds: updatedProjectIds,
          updatedAt: new Date()
        })
        .where(eq(userSettings.userId, userId))
        .returning();
    }

    res.json({
      success: true,
      enabled,
      projectId,
      autoCreateProjectIds: settings.autoCreateProjectIds || []
    });
  } catch (error) {
    logger.error('[SETTINGS] Error updating auto-create setting', { error: error.message });
    next(error);
  }
});

module.exports = router;

