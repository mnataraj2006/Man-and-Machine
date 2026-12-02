const multer = require('multer');
const tenantConfigService = require('../services/tenantConfigService');
const { getTenantId } = require('../utils/tenantContext');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      const err = new Error('Only PNG, JPG, and WEBP images are allowed (max 2 MB).');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

const handleBrandAssetUpload = (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        err.statusCode = 400;
        err.message = 'Image size cannot exceed 2 MB.';
      }
      return next(err);
    }
    return next();
  });
};

const getConfiguration = async (req, res, next) => {
  try {
    const data = await tenantConfigService.getTenantConfiguration(getTenantId(req));
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const updateSection = async (req, res, next) => {
  try {
    const data = await tenantConfigService.updateTenantSection(
      getTenantId(req),
      req.params.section,
      req.body || {},
      req.user
    );
    res.status(200).json({ success: true, message: 'Configuration updated.', ...data });
  } catch (err) {
    next(err);
  }
};

const updateBranchConfig = async (req, res, next) => {
  try {
    const branch = await tenantConfigService.updateBranchConfiguration(
      getTenantId(req),
      req.params.branchId,
      req.body || {},
      req.user
    );
    res.status(200).json({ success: true, message: 'Branch configuration updated.', branch });
  } catch (err) {
    next(err);
  }
};

const uploadAsset = async (req, res, next) => {
  try {
    const result = await tenantConfigService.saveTenantBrandAsset(
      getTenantId(req),
      req.params.assetType,
      req.file?.buffer,
      req.user
    );
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  handleBrandAssetUpload,
  getConfiguration,
  updateSection,
  updateBranchConfig,
  uploadAsset,
};
