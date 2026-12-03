const express = require('express');
const router = express.Router();
const { getUserSettings, updateUserSettings } = require('../controllers/settingsController');
const valueConfigController = require('../controllers/valueConfigController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { requireTenantPermission } = require('../utils/tenantPermissions');

router.use(protect);

router.get('/', getUserSettings);
router.put('/', updateUserSettings);

const VALUE_CONFIG_ROLES = ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST'];

router.get('/value-configuration', authorize(...VALUE_CONFIG_ROLES), requireTenantPermission('settings.manage'), valueConfigController.getValueConfiguration);
router.put('/value-configuration', authorize(...VALUE_CONFIG_ROLES), requireTenantPermission('settings.manage'), valueConfigController.updateValueConfiguration);
router.post('/value-configuration/reset', authorize(...VALUE_CONFIG_ROLES), requireTenantPermission('settings.manage'), valueConfigController.resetValueConfiguration);

module.exports = router;
