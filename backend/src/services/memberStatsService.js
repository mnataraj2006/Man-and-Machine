const mongoose = require('mongoose');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const Membership = require('../models/Membership');

/**
 * Resolves the canonical set of non-deleted members in scope (tenant + optional branch)
 * and computes consistent operational member statistics:
 * - totalMembers
 * - activeMembers
 * - expiringSoon (subset of activeMembers expiring within 7 days)
 * - expiredMembers (members with historical/expired memberships and no active membership)
 * - noMembership (members with zero membership records)
 * - deletedMembers (soft-deleted ClientProfiles in scope)
 */
async function getOperationalMemberScope({ tenantId = null, branchId = null } = {}) {
  const tenantFilter =
    tenantId && mongoose.Types.ObjectId.isValid(String(tenantId))
      ? { tenantId: new mongoose.Types.ObjectId(String(tenantId)) }
      : tenantId
        ? { tenantId }
        : {};
  const branchFilter =
    branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(String(branchId))
      ? { branchId: new mongoose.Types.ObjectId(String(branchId)) }
      : {};

  const userScope = {
    ...tenantFilter,
    ...branchFilter,
    role: 'CLIENT',
    status: { $ne: 'DELETED' },
    isDeleted: { $ne: true },
  };
  const profileScope = {
    ...tenantFilter,
    ...branchFilter,
    isDeleted: { $ne: true },
  };

  const [users, profiles, deletedMembers] = await Promise.all([
    User.find(userScope).select('_id').lean(),
    ClientProfile.find(profileScope).select('_id userId').lean(),
    ClientProfile.countDocuments({ ...tenantFilter, ...branchFilter, isDeleted: true }),
  ]);

  const userIdSet = new Set(users.map((u) => String(u._id)));
  const profileIdSet = new Set(profiles.map((p) => String(p._id)));

  // Map every valid userId and profileId to a single canonical member key
  // so a member with both User and ClientProfile is never counted twice.
  const canonicalKeyByUserId = new Map();
  const canonicalKeyByProfileId = new Map();
  const allMemberKeys = new Set();

  for (const u of users) {
    const key = `U:${u._id}`;
    canonicalKeyByUserId.set(String(u._id), key);
    allMemberKeys.add(key);
  }
  for (const p of profiles) {
    const uIdStr = p.userId ? String(p.userId) : null;
    if (uIdStr && canonicalKeyByUserId.has(uIdStr)) {
      const key = canonicalKeyByUserId.get(uIdStr);
      canonicalKeyByProfileId.set(String(p._id), key);
    } else {
      const key = `P:${p._id}`;
      canonicalKeyByProfileId.set(String(p._id), key);
      allMemberKeys.add(key);
    }
  }

  return {
    tenantFilter,
    branchFilter,
    validUserIds: users.map((u) => u._id),
    validProfileIds: profiles.map((p) => p._id),
    userIdSet,
    profileIdSet,
    canonicalKeyByUserId,
    canonicalKeyByProfileId,
    totalMembers: allMemberKeys.size,
    deletedMembers,
  };
}

async function computeOperationalMemberStats({ tenantId = null, branchId = null, now = new Date() } = {}) {
  const scope = await getOperationalMemberScope({ tenantId, branchId });

  if (scope.totalMembers === 0) {
    return {
      totalMembers: 0,
      activeMembers: 0,
      expiringSoon: 0,
      expiredMembers: 0,
      noMembership: 0,
      deletedMembers: scope.deletedMembers,
      scope,
    };
  }

  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const ownerOr = [];
  if (scope.validUserIds.length > 0) ownerOr.push({ userId: { $in: scope.validUserIds } });
  if (scope.validProfileIds.length > 0) ownerOr.push({ clientProfileId: { $in: scope.validProfileIds } });

  const memberships =
    ownerOr.length > 0
      ? await Membership.find({
          ...scope.tenantFilter,
          ...scope.branchFilter,
          'reversal.isReversed': { $ne: true },
          $or: ownerOr,
        })
          .select('userId clientProfileId status startDate expiryDate')
          .lean()
      : [];

  const activeMemberKeys = new Set();
  const expiringSoonKeys = new Set();
  const anyMembershipKeys = new Set();

  for (const m of memberships) {
    const key =
      (m.userId && scope.canonicalKeyByUserId.get(String(m.userId))) ||
      (m.clientProfileId && scope.canonicalKeyByProfileId.get(String(m.clientProfileId))) ||
      null;
    if (!key) continue;

    anyMembershipKeys.add(key);

    const start = m.startDate ? new Date(m.startDate) : null;
    const expiry = m.expiryDate ? new Date(m.expiryDate) : null;
    const isActive =
      m.status === 'ACTIVE' &&
      (!start || start <= endOfToday) &&
      expiry &&
      expiry >= now;

    if (isActive) {
      activeMemberKeys.add(key);
      if (expiry <= sevenDaysFromNow) {
        expiringSoonKeys.add(key);
      }
    }
  }

  const activeMembers = activeMemberKeys.size;
  const expiringSoon = expiringSoonKeys.size;
  const expiredMembers = Math.max(0, anyMembershipKeys.size - activeMembers);
  const noMembership = Math.max(0, scope.totalMembers - anyMembershipKeys.size);

  return {
    totalMembers: scope.totalMembers,
    activeMembers,
    expiringSoon,
    expiredMembers,
    noMembership,
    deletedMembers: scope.deletedMembers,
    scope,
  };
}

module.exports = {
  getOperationalMemberScope,
  computeOperationalMemberStats,
};
