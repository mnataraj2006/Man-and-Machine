const express = require('express');
const router = express.Router();
const { getUserSettings, updateUserSettings } = require('../controllers/settingsController');
const valueConfigController = require('../controllers/valueConfigController');
const { protect, authorize } = require('../middleware/authMiddleware');

router.use(protect);

router.get('/', getUserSettings);
router.put('/', updateUserSettings);

router.get('/value-configuration', authorize('ADMIN'), valueConfigController.getValueConfiguration);
router.put('/value-configuration', authorize('ADMIN'), valueConfigController.updateValueConfiguration);
router.post('/value-configuration/reset', authorize('ADMIN'), valueConfigController.resetValueConfiguration);

module.exports = router;
