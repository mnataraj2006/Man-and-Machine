const dashboardConfigService = require('../services/dashboardConfigService');
const dashboardMetricsService = require('../services/dashboardMetricsService');
const dashboardCache = require('../utils/dashboardCache');

const getValueConfiguration = async (req, res, next) => {
  try {
    const requestedBranchId = req.query.branchId || null;
    const { config, isBranchRestricted } = await dashboardConfigService.getOrCreateConfiguration({
      reqUser: req.user,
      requestedBranchId,
    });

    res.status(200).json({
      success: true,
      branchId: config.branchId,
      scopeKey: config.scopeKey,
      isBranchRestricted,
      dashboardValues: config.dashboardValues,
      reminderLists: config.reminderLists,
      kpiOrder: config.kpiOrder,
      charts: config.charts,
      sections: config.sections,
      reminderOrder: config.reminderOrder,
      activePreset: config.activePreset,
      updatedBy: config.updatedBy,
      updatedAt: config.updatedAt,
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message,
        errors: err.details || undefined,
      });
    }
    next(err);
  }
};

const updateValueConfiguration = async (req, res, next) => {
  try {
    const requestedBranchId = req.query.branchId || req.body?.branchId || null;
    const { config, changedKeys, isBranchRestricted } =
      await dashboardConfigService.updateConfiguration({
        reqUser: req.user,
        requestedBranchId,
        payload: req.body,
      });

    console.info(
      JSON.stringify({
        event: 'VALUE_CONFIGURATION_UPDATED',
        userId: String(req.user?._id || ''),
        scopeKey: config.scopeKey,
        changedKeys,
        timestamp: new Date().toISOString(),
      })
    );

    res.status(200).json({
      success: true,
      message: 'Configuration saved successfully.',
      branchId: config.branchId,
      scopeKey: config.scopeKey,
      isBranchRestricted,
      dashboardValues: config.dashboardValues,
      reminderLists: config.reminderLists,
      kpiOrder: config.kpiOrder,
      charts: config.charts,
      sections: config.sections,
      reminderOrder: config.reminderOrder,
      activePreset: config.activePreset,
      updatedBy: config.updatedBy,
      updatedAt: config.updatedAt,
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message,
        errors: err.details || undefined,
      });
    }
    next(err);
  }
};

const resetValueConfiguration = async (req, res, next) => {
  try {
    const requestedBranchId = req.query.branchId || req.body?.branchId || null;
    const { config, isBranchRestricted } = await dashboardConfigService.resetConfiguration({
      reqUser: req.user,
      requestedBranchId,
    });

    console.info(
      JSON.stringify({
        event: 'VALUE_CONFIGURATION_RESET',
        userId: String(req.user?._id || ''),
        scopeKey: config.scopeKey,
        timestamp: new Date().toISOString(),
      })
    );

    res.status(200).json({
      success: true,
      message: 'Configuration reset to default successfully.',
      branchId: config.branchId,
      scopeKey: config.scopeKey,
      isBranchRestricted,
      dashboardValues: config.dashboardValues,
      reminderLists: config.reminderLists,
      kpiOrder: config.kpiOrder,
      charts: config.charts,
      sections: config.sections,
      reminderOrder: config.reminderOrder,
      activePreset: config.activePreset,
      updatedBy: config.updatedBy,
      updatedAt: config.updatedAt,
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message,
      });
    }
    next(err);
  }
};

const getConfiguredDashboardSummary = async (req, res, next) => {
  try {
    const requestedBranchId = req.query.branchId || null;
    const { config } = await dashboardConfigService.getOrCreateConfiguration({
      reqUser: req.user,
      requestedBranchId,
    });

    const requestedWidgetsParam = typeof req.query.widgets === 'string' ? req.query.widgets.trim() : '';
    const requestedWidgets = requestedWidgetsParam
      ? requestedWidgetsParam
          .split(',')
          .map((w) => w.trim())
          .filter((w) => dashboardConfigService.KPI_KEYS.includes(w))
      : null;

    const enabledKpis = dashboardConfigService.KPI_KEYS.filter((key) => {
      if (!config.dashboardValues[key]) return false;
      if (requestedWidgets && !requestedWidgets.includes(key)) return false;
      return true;
    });

    const cacheKey = `admin:dashboard:summary:${config.scopeKey}:${enabledKpis.join(',')}`;
    const cached = dashboardCache.getCached(cacheKey);
    if (cached) {
      return res.status(200).json(cached);
    }

    const { values, reminders } = await dashboardMetricsService.computeConfiguredMetrics({
      tenantId: req.tenantId || null,
      branchId: config.branchId,
      enabledKpis,
      reminderConfig: config.reminderLists,
    });

    const payload = {
      success: true,
      branchId: config.branchId,
      scopeKey: config.scopeKey,
      configuration: {
        dashboardValues: config.dashboardValues,
        reminderLists: config.reminderLists,
        kpiOrder: config.kpiOrder,
        charts: config.charts,
        sections: config.sections,
        reminderOrder: config.reminderOrder,
        activePreset: config.activePreset,
      },
      values,
      reminders,
    };

    dashboardCache.setCached(cacheKey, payload, 30000);
    res.status(200).json(payload);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message,
      });
    }
    next(err);
  }
};

module.exports = {
  getValueConfiguration,
  updateValueConfiguration,
  resetValueConfiguration,
  getConfiguredDashboardSummary,
};
