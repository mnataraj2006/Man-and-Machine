const path = require('path');
if (process.env.NODE_ENV !== 'test') require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');

/**
 * Secure Platform Owner Bootstrap.
 * Requires PLATFORM_OWNER_EMAIL and PLATFORM_OWNER_INITIAL_PASSWORD in environment.
 * Never hardcodes fallback passwords or logs secret credentials.
 */
async function bootstrapPlatformOwner() {
  try {
    const email = String(process.env.PLATFORM_OWNER_EMAIL || '').toLowerCase().trim();
    const initialPassword = String(process.env.PLATFORM_OWNER_INITIAL_PASSWORD || '');
    const name = String(process.env.PLATFORM_OWNER_NAME || 'Platform Owner').trim();

    if (!email || !initialPassword) {
      return null;
    }

    if (initialPassword.length < 8) {
      console.warn('⚠️ [PLATFORM_BOOTSTRAP] PLATFORM_OWNER_INITIAL_PASSWORD must be at least 8 characters. Skipping.');
      return null;
    }

    if (mongoose.connection.readyState !== 1) {
      await connectDB();
    }

    const existingOwner = await User.findOne({ role: 'PLATFORM_OWNER' }).select('_id email').lean();
    if (existingOwner) {
      return existingOwner;
    }

    const existingByEmail = await User.findOne({ email }).select('_id role').lean();
    if (existingByEmail) {
      console.warn('⚠️ [PLATFORM_BOOTSTRAP] Email already exists with a non-owner role. Skipping.');
      return null;
    }

    const owner = new User({
      tenantId: null,
      branchId: null,
      name,
      email,
      phone: String(process.env.PLATFORM_OWNER_PHONE || '+91 90000 00000').trim(),
      password: initialPassword,
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
      activationUsedAt: new Date(),
    });

    await owner.save();
    console.log(`✅ [PLATFORM_BOOTSTRAP] Initial PLATFORM_OWNER provisioned for ${email}`);
    return owner;
  } catch (err) {
    console.error('Platform owner bootstrap error:', err.message);
    return null;
  }
}

if (require.main === module) {
  bootstrapPlatformOwner()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}

module.exports = bootstrapPlatformOwner;
