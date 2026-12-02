const Branch = require('../models/Branch');
const Tenant = require('../models/Tenant');

/**
 * @route   GET /api/branches
 * @desc    Get active branches for a specific gym tenant (?tenantSlug=...)
 * @access  Public (tenant-scoped; never enumerates branches across multiple gyms)
 */
const getBranches = async (req, res, next) => {
  try {
    const rawSlug = typeof req.query.tenantSlug === 'string' ? req.query.tenantSlug.trim().toLowerCase() : '';
    let branchFilter = { isActive: true };
    let publicTenant = null;

    if (rawSlug) {
      if (!/^[a-z0-9-]+$/.test(rawSlug)) {
        return res.status(400).json({ success: false, message: 'Invalid tenantSlug format.' });
      }
      const tenant = await Tenant.findOne({ slug: rawSlug, status: 'ACTIVE' })
        .select('_id name slug logoUrl')
        .lean();
      if (!tenant) {
        return res.status(404).json({ success: false, message: 'Gym not found.' });
      }
      branchFilter.tenantId = tenant._id;
      publicTenant = { name: tenant.name, slug: tenant.slug, logoUrl: tenant.logoUrl || null };
    } else {
      const activeTenants = await Tenant.find({ status: 'ACTIVE' })
        .select('_id name slug logoUrl')
        .limit(2)
        .lean();

      if (activeTenants.length > 1) {
        return res.status(400).json({
          success: false,
          message: 'tenantSlug query parameter is required to list branches.',
        });
      }
      if (activeTenants.length === 1) {
        branchFilter.tenantId = activeTenants[0]._id;
        publicTenant = {
          name: activeTenants[0].name,
          slug: activeTenants[0].slug,
          logoUrl: activeTenants[0].logoUrl || null,
        };
      } else {
        // Legacy pre-migration mode (0 tenants configured)
        branchFilter.tenantId = null;
      }
    }

    const branches = await Branch.find(branchFilter).sort({ city: 1 }).lean();
    return res.status(200).json({
      success: true,
      count: branches.length,
      ...(publicTenant ? { tenant: publicTenant } : {}),
      branches: branches.map((b) => ({
        id: b._id,
        _id: b._id,
        name: b.name,
        city: b.city,
        address: b.address,
        phone: b.phone,
        openingHours: b.openingHours,
      })),
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getBranches,
};
