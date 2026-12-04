const assert = require('node:assert/strict');
const http = require('node:http');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');
const { validateEnvironment } = require('../config/envValidator');

(async () => {
  const fixture = await createTestEnvironment({ name: 'phase1_isolation' });
  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const jwt = require('jsonwebtoken');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const TrainerProfile = require('../models/TrainerProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const WebsiteContent = require('../models/WebsiteContent');
  const WebsiteMedia = require('../models/WebsiteMedia');
  const serverApp = require('../server');

  await Branch.init();
  await WebsiteContent.init();
  const initialBranchCount = await Branch.countDocuments({});
  assert.equal(initialBranchCount, 0, 'fresh fixture must have no legacy branches');

  const tenantA = await Tenant.create({ name: 'Gym Alpha', slug: 'gym-alpha' });
  const tenantB = await Tenant.create({ name: 'Gym Beta', slug: 'gym-beta' });
  const saasPlan = await SaasPlan.create({ name: 'Phase1 Custom', code: 'PHASE1_CUSTOM', pricing: { monthly: 1, quarterly: 3, annual: 12 }, enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'TRAINER_MANAGEMENT', 'CLIENT_LOGIN'], limits: { maxBranches: -1, maxActiveClients: -1 } });
  for (const tenant of [tenantA, tenantB]) await SaasSubscription.create({ subscriptionNumber: `SUB-${tenant.slug}`, tenantId: tenant._id, planId: saasPlan._id, status: 'ACTIVE', billingInterval: 'MONTHLY', startDate: new Date(), currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000 * 30) });
  const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Alpha Central', code: 'AC1', city: 'Chennai' });
  const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Beta Central', code: 'BC1', city: 'Chennai' });
  assert.notEqual(String(branchA.tenantId), String(branchB.tenantId));
  await assert.rejects(() => Branch.create({ name: 'Unowned', city: 'No City' }));

  await WebsiteContent.create({ tenantId: tenantA._id, key: 'main' });
  await WebsiteContent.create({ tenantId: tenantB._id, key: 'main' });
  assert.equal(await WebsiteContent.countDocuments({ key: 'main' }), 2);
  const concurrent = await Promise.all(Array.from({ length: 12 }, () => WebsiteContent.getOrCreateMain(tenantA._id)));
  assert.equal(new Set(concurrent.map((d) => String(d._id))).size, 1, 'concurrent initialization returns one CMS record');

  await MembershipPlan.create({ tenantId: tenantA._id, name: 'A Plan', durationDays: 30, branchPricing: [{ branchId: branchA._id, basePrice: 1200, finalPrice: 1200, isAvailable: true }] });
  await MembershipPlan.create({ tenantId: tenantB._id, name: 'B Plan', durationDays: 30, branchPricing: [{ branchId: branchB._id, basePrice: 2700, finalPrice: 2700, isAvailable: true }] });

  const userA = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Trainer A', email: 'trainer-a@test.invalid', phone: '+15550000001', password: 'Test-password-123', role: 'TRAINER', status: 'ACTIVE' });
  const userB = await User.create({ tenantId: tenantB._id, branchId: branchB._id, name: 'Trainer B', email: 'trainer-b@test.invalid', phone: '+15550000002', password: 'Test-password-123', role: 'TRAINER', status: 'ACTIVE' });
  await TrainerProfile.create({ tenantId: tenantA._id, userId: userA._id, branchId: branchA._id, isPubliclyVisible: true, experienceYears: 0, rating: 0, ratingCount: 0 });
  await TrainerProfile.create({ tenantId: tenantB._id, userId: userB._id, branchId: branchB._id, isPubliclyVisible: true });
  const unpublished = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Unpublished Coach', email: 'unpublished@test.invalid', phone: '+15550000003', password: 'Test-password-123', role: 'TRAINER', status: 'ACTIVE' });
  await TrainerProfile.create({ tenantId: tenantA._id, userId: unpublished._id, branchId: branchA._id, isPubliclyVisible: false });
  const inactive = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Inactive Coach', email: 'inactive@test.invalid', phone: '+15550000004', password: 'Test-password-123', role: 'TRAINER', status: 'INACTIVE' });
  await TrainerProfile.create({ tenantId: tenantA._id, userId: inactive._id, branchId: branchA._id, isPubliclyVisible: true });
  const noClaimsTrainer = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'No Claims Coach', email: 'no-claims@test.invalid', phone: '+15550000008', password: 'Test-password-123', role: 'TRAINER', status: 'ACTIVE' });
  await TrainerProfile.create({ tenantId: tenantA._id, userId: noClaimsTrainer._id, branchId: branchA._id, isPubliclyVisible: true });
  const adminA = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Admin A', email: 'admin-a@test.invalid', phone: '+15550000005', password: 'Test-password-123', role: 'ADMIN', status: 'ACTIVE' });
  const adminB = await User.create({ tenantId: tenantB._id, branchId: branchB._id, name: 'Admin B', email: 'admin-b@test.invalid', phone: '+15550000006', password: 'Test-password-123', role: 'ADMIN', status: 'ACTIVE' });
  const platformAdmin = await User.create({ name: 'Platform Admin', email: 'platform-admin@test.invalid', phone: '+15550000007', password: 'Test-password-123', role: 'PLATFORM_OWNER', status: 'ACTIVE' });
  await MembershipPlan.create({ tenantId: tenantA._id, name: 'Archived Plan', durationDays: 30, isActive: false, branchPricing: [{ branchId: branchA._id, basePrice: 500, finalPrice: 500, isAvailable: true }] });

  const server = markTestServer(http.createServer(serverApp), fixture);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  await fixture.verifyServer(server);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const tokenFor = (user) => jwt.sign({ id: String(user._id), tokenVersion: 0 }, process.env.JWT_SECRET, { algorithm: 'HS256' });
  const adminBToken = tokenFor(adminB);
  let response = await fetch(`${baseUrl}/api/admin/website/content?tenantId=${tenantA._id}`, { headers: { Authorization: `Bearer ${adminBToken}` } });
  let tenantBContent = (await response.json()).content;
  assert.equal(String(tenantBContent.tenantId), String(tenantB._id), 'tenant query injection cannot read another gym CMS');
  response = await fetch(`${baseUrl}/api/admin/website/content/hero`, { method: 'PUT', headers: { Authorization: `Bearer ${adminBToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ tenantId: String(tenantA._id), headline: 'Beta private headline' }) });
  assert.equal(response.status, 200);
  const tenantAContentAfter = await WebsiteContent.findOne({ tenantId: tenantA._id, key: 'main' }).lean();
  const tenantBContentAfter = await WebsiteContent.findOne({ tenantId: tenantB._id, key: 'main' }).lean();
  assert.notEqual(tenantAContentAfter.hero.headline, 'Beta private headline', 'tenant B write cannot modify tenant A content');
  assert.equal(tenantBContentAfter.hero.headline, 'Beta private headline', 'tenant B can modify its own CMS content');
  response = await fetch(`${baseUrl}/api/admin/website/content`, { headers: { Authorization: `Bearer ${tokenFor(platformAdmin)}` } });
  assert.equal(response.status, 403, 'platform users cannot modify tenant CMS through gym admin routes');
  response = await fetch(`${baseUrl}/api/membership-plans/available`);
  assert.equal(response.status, 400, 'membership preview requires explicit branch');
  response = await fetch(`${baseUrl}/api/membership-plans/available?branchId=${branchA._id}`);
  const plansA = await response.json();
  assert.equal(response.status, 200);
  assert.equal(plansA.count, 1);
  assert.equal(plansA.plans[0].finalPrice, 1200);
  response = await fetch(`${baseUrl}/api/membership-plans/available?branchId=${branchB._id}`);
  const plansB = await response.json();
  assert.equal(plansB.plans[0].finalPrice, 2700);
  assert.equal((await fetch(`${baseUrl}/api/membership-plans/available?branchId=${branchA._id}&tenantId=${tenantB._id}`)).status, 404, 'mismatched tenant and branch are rejected');
  assert.equal((await fetch(`${baseUrl}/api/membership-plans/available?branchId=invalid`)).status, 400, 'invalid branch selection rejected');
  await Branch.collection.insertOne({ _id: new (require('mongoose').Types.ObjectId)(), name: 'Legacy unowned', code: 'OLD1', branchCode: 'OLD1', city: 'Chennai', tenantId: null, isActive: true });
  const unownedBranch = await Branch.collection.findOne({ code: 'OLD1' });
  assert.equal((await fetch(`${baseUrl}/api/membership-plans/available?branchId=${unownedBranch._id}`)).status, 404, 'unowned legacy branches are excluded');

  await Tenant.updateOne({ _id: tenantB._id }, { $set: { status: 'SUSPENDED' } });
  response = await fetch(`${baseUrl}/api/public/trainers`);
  const directory = await response.json();
  assert.equal(directory.count, 2);
  const publicTrainerA = directory.trainers.find((trainer) => trainer.name === 'Trainer A');
  assert.ok(publicTrainerA);
  assert.equal(publicTrainerA.experienceYears, 0, 'zero experience must remain zero');
  assert.equal(publicTrainerA.rating, 0, 'zero rating must remain zero');
  assert.equal(publicTrainerA.email, undefined);
  assert.equal(publicTrainerA.phone, undefined);
  assert.equal(publicTrainerA.tenantId, undefined);
  const noClaimsPublic = directory.trainers.find((trainer) => trainer.name === 'No Claims Coach');
  assert.equal(noClaimsPublic.experienceYears, null, 'missing experience must not be invented');
  assert.equal(noClaimsPublic.rating, null, 'missing rating must not be invented');
  assert.equal(noClaimsPublic.ratingCount, 0, 'missing review count remains zero');
  assert.equal(directory.trainers.some((trainer) => trainer.name === 'Unpublished Coach' || trainer.name === 'Inactive Coach'), false, 'only active trainers with explicit publication consent are listed');
  const noTenantContent = await fetch(`${baseUrl}/api/public/website-content`);
  assert.equal(noTenantContent.status, 400, 'website content requires selected listed tenant');
  assert.equal((await fetch(`${baseUrl}/api/public/website-content?tenantId=${tenantB._id}`)).status, 404, 'suspended tenant content hidden');
  assert.equal((await fetch(`${baseUrl}/api/public/gallery?tenantId=${tenantA._id}&limit=1000`)).status, 200);
  const maximumPage = await (await fetch(`${baseUrl}/api/public/gallery?tenantId=${tenantA._id}&page=1&limit=1000`)).json();
  assert.equal(maximumPage.limit, 100, 'gallery page size is capped');
  assert.equal((await fetch(`${baseUrl}/api/public/gallery?tenantId=${tenantA._id}&page=2&limit=1`)).status, 200, 'gallery pagination accepts later pages');

  const trainerToken = tokenFor(userA);
  response = await fetch(`${baseUrl}/api/trainer/profile`, { method: 'PUT', headers: { Authorization: `Bearer ${trainerToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ isPubliclyVisible: true }) });
  assert.equal(response.status, 200, 'trainer can manage their own explicit public profile setting');
  response = await fetch(`${baseUrl}/api/trainer/profile`, { method: 'PUT', headers: { Authorization: `Bearer ${trainerToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ isPubliclyVisible: 'yes' }) });
  assert.equal(response.status, 400, 'invalid publication consent value rejected');

  await Tenant.updateOne({ _id: tenantB._id }, { $set: { status: 'ACTIVE', 'memberRegistrationSettings.isPubliclyListed': false } });
  assert.equal((await fetch(`${baseUrl}/api/public/website-content?tenantId=${tenantB._id}`)).status, 404, 'private gym content hidden');
  await Tenant.updateOne({ _id: tenantB._id }, { $set: { status: 'ARCHIVED', 'memberRegistrationSettings.isPubliclyListed': true } });
  assert.equal((await fetch(`${baseUrl}/api/public/website-content?tenantId=${tenantB._id}`)).status, 404, 'archived gym content hidden');
  assert.equal((await fetch(`${baseUrl}/api/membership-plans/available?branchId=${branchB._id}`)).status, 404, 'archived gym membership previews are unavailable');

  await Tenant.updateOne({ _id: tenantB._id }, { $set: { status: 'ACTIVE', 'memberRegistrationSettings.isPubliclyListed': true } });
  const { invalidateEntitlementCache } = require('../services/saasUsageEntitlementService');
  invalidateEntitlementCache(tenantB._id);

  const mediaA = await WebsiteMedia.create({ tenantId: tenantA._id, type: 'VIDEO', title: 'A Media', mediaUrl: 'https://www.youtube.com/watch?v=sample', category: 'GYM' });
  const mediaB = await WebsiteMedia.create({ tenantId: tenantB._id, type: 'VIDEO', title: 'B Media', mediaUrl: 'https://www.youtube.com/watch?v=sample', category: 'GYM' });
  require('../utils/dashboardCache').clearAllDashboardCache();
  const mediaResponse = await fetch(`${baseUrl}/api/public/gallery?tenantId=${tenantA._id}`);
  const galleryA = await mediaResponse.json();
  assert.equal(galleryA.total, 1);
  assert.equal(galleryA.items[0].title, 'A Media');
  assert.equal(galleryA.items.some((item) => String(item._id) === String(mediaB._id)), false);
  assert.equal(galleryA.items[0].tenantId, undefined, 'public media excludes tenant identity and storage keys');
  assert.equal(galleryA.limit, 24);
  assert.equal((await fetch(`${baseUrl}/api/public/gallery?tenantId=${tenantA._id}&limit=1000`)).status, 200);

  const freshEnv = validateEnvironment({ NODE_ENV: 'test', APP_ENV: 'test' });
  assert.equal(freshEnv.ok, true);
  console.log('PASS: empty startup state, branch tenant ownership and same-city independence, tenant CMS records, preview isolation, public trainer eligibility and truthful zero values.');
  await fixture.cleanup();
})().catch((error) => { console.error(error); process.exit(1); });
