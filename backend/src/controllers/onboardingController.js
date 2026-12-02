const onboardingService = require('../services/onboardingService');
const { getTenantId } = require('../utils/tenantContext');

const getOnboardingStatus = async (req, res, next) => {
  try {
    const status = await onboardingService.getOnboardingStatus(getTenantId(req));
    res.status(200).json({ success: true, ...status });
  } catch (err) {
    next(err);
  }
};

const saveOnboardingStep = async (req, res, next) => {
  try {
    const status = await onboardingService.saveOnboardingStep(
      getTenantId(req),
      req.params.stepKey,
      req.body || {},
      req.user
    );
    res.status(200).json({ success: true, ...status });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getOnboardingStatus,
  saveOnboardingStep,
};
