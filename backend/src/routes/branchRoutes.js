const express = require('express');
const router = express.Router();
const { getBranches } = require('../controllers/branchController');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const publicBranchLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 1000 : 120,
  keyPrefix: 'public-branches',
  message: 'Too many branch lookup requests. Please wait a minute.',
});

router.get('/', publicBranchLimiter, getBranches);

module.exports = router;
