const assert = require('assert');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const CustomRole = require('./src/models/CustomRole');
const StaffInvitation = require('./src/models/StaffInvitation');
const { runWithSystemTenantContext } = require('./src/utils/tenantContext');
const {
  resolveEffectivePermissions,
  requireTenantPermission,
  resolveAuthorizedBranchFilter,
} = require('./src/utils/tenantPermissions');
const { isPlatformRole } = require('./src/utils/platformPermissions');
const {
  generateBase32Secret,
  generateTotpCode,
  verifyTotpCode,
  generateRecoveryCodes,
  hashRecoveryCode,
} = require('./src/utils/totpMfa');

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([CustomRole.init(), StaffInvitation.init()]);

  try {
    let passed = 0;
    const check = async (name, fn) => {
      await fn();
      passed += 1;
      console.log(`PASS [${passed}]: ${name}`);
    };

    const [tenantA, tenantB] = await Tenant.create([
      { name: 'RBAC Gym A', slug: 'rbac-gym-a', status: 'ACTIVE' },
      { name: 'RBAC Gym B', slug: 'rbac-gym-b', status: 'ACTIVE' },
    ]);
    const [b1, b2, b3] = await Branch.create([
      { tenantId: tenantA._id, name: 'A Branch 1', city: 'Chennai', code: 'AB1' },
      { tenantId: tenantA._id, name: 'A Branch 2', city: 'Chennai', code: 'AB2' },
      { tenantId: tenantA._id, name: 'A Branch 3', city: 'Chennai', code: 'AB3' },
    ]);

    await check('1. Platform vs Tenant role separation & deny-by-default RBAC enforcement', async () => {
      assert.strictEqual(isPlatformRole('GYM_OWNER'), false);
      assert.strictEqual(isPlatformRole('ADMIN'), false);
      assert.strictEqual(isPlatformRole('PLATFORM_OWNER'), true);

      const receptionist = { _id: new mongoose.Types.ObjectId(), role: 'RECEPTIONIST', tenantId: tenantA._id };
      const accountant = { _id: new mongoose.Types.ObjectId(), role: 'ACCOUNTANT', tenantId: tenantA._id };

      assert.ok(resolveEffectivePermissions(receptionist).includes('members.create'));
      assert.strictEqual(resolveEffectivePermissions(receptionist).includes('payments.refund'), false);
      assert.ok(resolveEffectivePermissions(accountant).includes('reports.view_financial'));
      assert.strictEqual(resolveEffectivePermissions(accountant).includes('roles.manage'), false);

      let statusOut = 0;
      const resMock = {
        status(code) {
          statusOut = code;
          return this;
        },
        json() {
          return this;
        },
      };
      let nextCalled = false;
      requireTenantPermission('payments.refund')({ user: receptionist }, resMock, () => {
        nextCalled = true;
      });
      assert.strictEqual(nextCalled, false);
      assert.strictEqual(statusOut, 403);
    });

    await check('2. Multi-branch authorization supports tenant-wide, multi-branch, and rejects unauthorized branches', async () => {
      const owner = { _id: new mongoose.Types.ObjectId(), role: 'GYM_OWNER', tenantId: tenantA._id, branchId: null };
      assert.deepStrictEqual(resolveAuthorizedBranchFilter(owner, null), {});
      assert.strictEqual(String(resolveAuthorizedBranchFilter(owner, b2._id).branchId), String(b2._id));

      const multiBranchMgr = {
        _id: new mongoose.Types.ObjectId(),
        role: 'BRANCH_MANAGER',
        tenantId: tenantA._id,
        authorizedBranchIds: [b1._id, b2._id],
        branchAccessScope: 'SELECTED_BRANCHES',
      };
      const allAllowed = resolveAuthorizedBranchFilter(multiBranchMgr, null);
      assert.strictEqual(allAllowed.branchId.$in.length, 2);
      assert.strictEqual(String(resolveAuthorizedBranchFilter(multiBranchMgr, b2._id).branchId), String(b2._id));

      assert.throws(
        () => resolveAuthorizedBranchFilter(multiBranchMgr, b3._id),
        (err) => err.statusCode === 403 && err.code === 'BRANCH_ACCESS_DENIED'
      );
    });

    await check('3. CustomRole is tenant-scoped and StaffInvitation blocks privilege escalation', async () => {
      await runWithSystemTenantContext(tenantA._id, 'p4-test', async () => {
        const roleA = await CustomRole.create({
          tenantId: tenantA._id,
          name: 'Front Desk Lead',
          permissions: ['members.read', 'members.create', 'payments.create'],
        });
        assert.strictEqual(roleA.isActive, true);

        const rawToken = crypto.randomBytes(24).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        const inv = await StaffInvitation.create({
          tenantId: tenantA._id,
          email: 'staff@rbaca.test',
          role: 'RECEPTIONIST',
          authorizedBranchIds: [b1._id],
          tokenHash,
          invitedBy: new mongoose.Types.ObjectId(),
          expiresAt: new Date(Date.now() + 86400000),
        });
        assert.strictEqual(inv.status, 'PENDING');

        // Escalation to PLATFORM_OWNER must fail schema enum validation
        await assert.rejects(() =>
          StaffInvitation.create({
            tenantId: tenantA._id,
            email: 'bad@rbaca.test',
            role: 'PLATFORM_OWNER',
            tokenHash: `${tokenHash}-2`,
            invitedBy: new mongoose.Types.ObjectId(),
            expiresAt: new Date(Date.now() + 86400000),
          })
        );
      });

      // Same CustomRole name in Tenant B succeeds independently
      await runWithSystemTenantContext(tenantB._id, 'p4-test', async () => {
        const roleB = await CustomRole.create({
          tenantId: tenantB._id,
          name: 'Front Desk Lead',
          permissions: ['members.read'],
        });
        assert.strictEqual(String(roleB.tenantId), String(tenantB._id));
      });
    });

    await check('4. TOTP MFA secret generation, verification, and hashed recovery codes', async () => {
      const secret = generateBase32Secret();
      const validCode = generateTotpCode(secret);
      assert.strictEqual(verifyTotpCode(secret, validCode), true);
      assert.strictEqual(verifyTotpCode(secret, '000000'), false);

      const { plain, hashes } = generateRecoveryCodes(4);
      assert.strictEqual(plain.length, 4);
      assert.strictEqual(hashes[0], hashRecoveryCode(plain[0]));
    });

    console.log(`\nALL ${passed} PHASE 4 AUTHENTICATION & RBAC TESTS PASSED!`);
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
