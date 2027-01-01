const express = require('express');
const router = express.Router();
const { protect, authorizeTenantAdminPortal } = require('../middleware/authMiddleware');
const { requireTenantPermission } = require('../utils/tenantPermissions');
const { requireFeature } = require('../services/saasUsageEntitlementService');
const { createTenantConcurrencyGuard } = require('../middleware/tenantConcurrencyGuard');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');
const adminController = require('../controllers/adminController');
const valueConfigController = require('../controllers/valueConfigController');
const financeRoutes = require('./financeRoutes');
const employeeRoutes = require('./employeeRoutes');
const smsRoutes = require('./smsRoutes');
const employeeController = require('../controllers/employeeController');
const onboardingController = require('../controllers/onboardingController');
const tenantConfigController = require('../controllers/tenantConfigController');
const settingsCenterController = require('../controllers/settingsCenterController');
const memberProfile360Controller = require('../controllers/memberProfile360Controller');
const { handleTrainerPhotoUpload } = require('../services/trainerPhotoService');

// All admin routes require valid token and authorized tenant staff role
router.use(protect);
router.use(authorizeTenantAdminPortal('GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT'));

// SaaS Gym Onboarding Dashboard & Setup Wizard (/api/admin/onboarding/*)
router.get('/onboarding', onboardingController.getOnboardingStatus);
router.put('/onboarding/step/:stepKey', onboardingController.saveOnboardingStep);

const adminPasswordLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 15,
  keyPrefix: 'admin-password',
  message: 'Too many password change attempts. Please wait 15 minutes and try again.',
  keyGenerator: (req, ip) => (req.user?._id ? String(req.user._id) : ip),
});

const adminExportLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 20,
  keyPrefix: 'admin-export',
  message: 'Too many export requests. Please wait a few minutes and try again.',
  keyGenerator: (req, ip) => (req.tenantId ? `${req.tenantId}:${req.user?._id || ip}` : ip),
});

// Tenant White-Label Configuration (/api/admin/tenant-config/*)
router.get('/tenant-config', tenantConfigController.getConfiguration);
router.put('/tenant-config/branches/:branchId', requireTenantPermission('settings.manage'), tenantConfigController.updateBranchConfig);
router.post(
  '/tenant-config/assets/:assetType',
  requireTenantPermission('settings.manage'),
  tenantConfigController.handleBrandAssetUpload,
  tenantConfigController.uploadAsset
);
router.put('/tenant-config/:section', requireTenantPermission('settings.manage'), tenantConfigController.updateSection);

// Finance Module Routes (/api/admin/finance/*)
router.use('/finance', financeRoutes);

// Employee Management Routes (/api/admin/employees/*)
router.use('/employees', employeeRoutes);

// Centralized Communication Settings (SMS & Email), Templates & History Routes
router.use('/sms', smsRoutes);
router.use('/communications', smsRoutes);

// Real-Time Employee Attendance Notifications (/api/admin/attendance-notifications/*)
router.get('/attendance-notifications', employeeController.listAttendanceNotifications);
router.patch('/attendance-notifications/read-all', employeeController.markAllAttendanceNotificationsRead);
router.patch('/attendance-notifications/:id/read', employeeController.markAttendanceNotificationRead);
router.delete('/attendance-notifications/clear', employeeController.clearAttendanceNotifications);

// 1. Dashboard & KPIs
router.get('/dashboard', adminController.getDashboardOverview);
router.get('/dashboard/summary', valueConfigController.getConfiguredDashboardSummary);

// 2. Branch Management
router.get('/branches', adminController.getBranches);
router.post('/branches', requireTenantPermission('branches.manage'), adminController.createBranch);
router.get('/branches/:id', adminController.getBranchDetails);
router.put('/branches/:id', requireTenantPermission('branches.manage'), adminController.updateBranch);
router.put('/branches/:id/toggle', requireTenantPermission('branches.manage'), adminController.toggleBranchStatus);
router.delete('/branches/:id', requireTenantPermission('branches.manage'), adminController.deleteBranch);

// 3. Client Management
router.get('/clients', adminController.getClients);
router.post('/clients', adminController.createClient);
router.get('/clients/deleted', adminController.getDeletedMembersList);
router.post('/clients/delete-preview', adminController.previewMemberDeletion);
router.post('/clients/bulk-delete', requireTenantPermission('members.archive'), adminController.bulkDeleteMembers);
router.post('/clients/bulk-restore', requireTenantPermission('members.archive'), adminController.bulkRestoreDeletedMembers);
router.post('/clients/bulk-permanent-delete', requireTenantPermission('members.archive'), adminController.bulkPermanentDeleteMembersHandler);
router.get('/clients/bulk-delete-jobs/active', adminController.getActiveBulkDeletionJobHandler);
router.get('/clients/bulk-delete-jobs/:jobId', adminController.getBulkDeletionJobStatusHandler);
router.post('/clients/bulk-delete-jobs/:jobId/retry', adminController.retryFailedBulkDeletionHandler);
router.post('/clients/bulk-assign-trainer', requireTenantPermission('members.assign_trainer'), adminController.bulkAssignTrainer);
router.post('/clients/bulk-archive', requireTenantPermission('members.archive'), adminController.bulkArchiveMembers);
router.post('/clients/bulk-biometric-sync', requireFeature('BIOMETRIC_INTEGRATION'), requireTenantPermission('biometric.enrollment.manage'), adminController.bulkSyncBiometricMembers);
router.post('/clients/bulk-reminders', requireTenantPermission('members.update'), adminController.bulkSendReminders);
router.get('/clients/:id', adminController.getClientDetails);
router.get('/clients/:id/profile-360', memberProfile360Controller.getMemberProfile360);
router.get('/clients/:id/attendance-360', memberProfile360Controller.getMemberAttendance360);
router.get('/clients/:id/payments-360', memberProfile360Controller.getMemberPayments360);
router.get('/clients/:id/biometrics-360', memberProfile360Controller.getMemberBiometrics360);
router.post('/clients/:id/biometric-sync', memberProfile360Controller.syncMemberBiometrics360);
router.get('/clients/:id/activity-360', memberProfile360Controller.getMemberActivity360);
router.put('/clients/:id', adminController.updateClient);
router.delete('/clients/:id', requireTenantPermission('members.archive'), adminController.deleteSingleMember);
router.post('/clients/:id/restore', requireTenantPermission('members.archive'), adminController.restoreDeletedMember);
router.post('/clients/:id/biometric-cleanup/retry', requireTenantPermission('members.archive'), adminController.retryMemberBiometricDeletion);
router.delete('/clients/:id/permanent', requireTenantPermission('members.archive'), adminController.permanentDeleteMemberHandler);
router.post('/clients/:id/login-access', requireTenantPermission('members.manage_login'), adminController.createClientLoginAccess);
router.post('/clients/:id/resend-invitation', requireTenantPermission('members.manage_login'), adminController.resendClientInvitation);
router.put('/clients/:id/status', requireTenantPermission('members.update'), adminController.updateClientStatus);
router.put('/clients/:id/assign-trainer', requireTenantPermission('members.assign_trainer'), adminController.assignTrainer);
router.put('/clients/:id/change-branch', requireTenantPermission('members.update'), adminController.changeClientBranch);
router.put('/clients/:id/reset-password', requireTenantPermission('members.manage_login'), adminController.resetClientPassword);

// 4. Trainer Management
router.use('/trainers', requireFeature('TRAINER_MANAGEMENT'));
router.use('/trainer-bookings', requireFeature('TRAINER_MANAGEMENT'));
router.get('/trainers', adminController.getTrainers);
router.post('/trainers', requireTenantPermission('trainers.manage'), handleTrainerPhotoUpload, adminController.createTrainer);
router.get('/trainers/:id', adminController.getTrainerDetails);
router.put('/trainers/:id', requireTenantPermission('trainers.manage'), handleTrainerPhotoUpload, adminController.updateTrainer);
router.post('/trainers/:id/photo', requireTenantPermission('trainers.manage'), handleTrainerPhotoUpload, adminController.uploadTrainerPhoto);
router.delete('/trainers/:id/photo', requireTenantPermission('trainers.manage'), adminController.deleteTrainerPhoto);
router.patch('/trainers/:id/status', requireTenantPermission('trainers.manage'), adminController.updateTrainerStatus);
router.post('/trainers/:id/resend-invitation', requireTenantPermission('trainers.manage'), adminController.resendTrainerInvitation);
router.post('/trainers/:id/reset-password', requireTenantPermission('trainers.manage'), adminController.resetTrainerPassword);
router.delete('/trainers/:id', requireTenantPermission('trainers.manage'), adminController.deleteTrainer);
router.get('/trainer-bookings', adminController.getTrainerBookings);
router.post('/trainer-bookings/:id/confirm-payment', requireTenantPermission('payments.create'), adminController.confirmTrainerBookingPayment);

// 5. Membership Management
router.use('/membership-plans', requireFeature('MEMBERSHIP_MANAGEMENT'));
router.use('/memberships', requireFeature('MEMBERSHIP_MANAGEMENT'));
router.use('/membership-upgrades', requireFeature('MEMBERSHIP_MANAGEMENT'));
router.get('/membership-plans', requireTenantPermission('memberships.read'), adminController.getMembershipPlans);
router.post('/membership-plans', requireTenantPermission('memberships.create'), adminController.createMembershipPlan);
router.get('/membership-plans/:id', requireTenantPermission('memberships.read'), adminController.getMembershipPlanById);
router.put('/membership-plans/:id', requireTenantPermission('settings.manage'), adminController.updateMembershipPlan);
router.patch('/membership-plans/:id/status', requireTenantPermission('settings.manage'), adminController.toggleMembershipPlanStatus);
router.post('/membership-plans/:id/duplicate', requireTenantPermission('settings.manage'), adminController.duplicateMembershipPlan);
router.post('/membership-plans/:id/archive', requireTenantPermission('settings.manage'), adminController.archiveMembershipPlan);
router.get('/membership-plans/:id/delete-preview', requireTenantPermission('settings.manage'), adminController.getMembershipPlanDeletePreview);
router.delete('/membership-plans/:id', requireTenantPermission('settings.manage'), adminController.deleteMembershipPlan);
router.get('/memberships', requireTenantPermission('memberships.read'), adminController.getClientMemberships);
router.post('/memberships', requireTenantPermission('memberships.create'), adminController.createClientMembership);
router.get(
  '/memberships/renewal-context',
  requireFeature('MEMBERSHIP_MANAGEMENT'),
  requireTenantPermission('memberships.renew'),
  adminController.getMembershipRenewalContext
);
router.post(
  '/memberships/renewal-preview',
  requireFeature('MEMBERSHIP_MANAGEMENT'),
  requireTenantPermission('memberships.renew'),
  adminController.previewMembershipRenewal
);
router.post(
  '/memberships/renew',
  requireFeature('MEMBERSHIP_MANAGEMENT'),
  requireTenantPermission('memberships.renew'),
  adminController.renewClientMembership
);
router.get('/memberships/:id', adminController.getClientMembershipById);
const membershipUpgradeController = require('../controllers/membershipUpgradeController');
router.post('/memberships/:id/upgrade/quote', requireTenantPermission('memberships.upgrade'), membershipUpgradeController.getUpgradeQuote);
router.post('/memberships/:id/upgrade', requireTenantPermission('memberships.upgrade'), membershipUpgradeController.executeUpgrade);
router.get('/membership-upgrades', requireTenantPermission('memberships.read'), membershipUpgradeController.listUpgrades);
router.post('/membership-upgrades/:upgradeId/cancel', requireTenantPermission('memberships.upgrade_cancel'), membershipUpgradeController.cancelScheduledUpgrade);
router.post('/memberships/:id/extend', adminController.extendClientMembership);
router.post('/memberships/:id/freeze', adminController.freezeClientMembership);
router.post('/memberships/:id/resume', adminController.resumeClientMembership);
router.post('/memberships/:id/payments', adminController.recordMembershipPayment);
router.post('/memberships/:id/reminder', adminController.sendMembershipReminder);
router.put('/memberships/:id/status', adminController.updateClientMembershipStatus);

// 6. Attendance Management
router.use('/attendance', requireFeature('ATTENDANCE_TRACKING'));
router.get('/attendance', requireTenantPermission('attendance.read'), adminController.getAttendanceOverview);
router.get('/attendance/events', requireTenantPermission('attendance.read'), adminController.getAttendanceEvents);
router.get('/attendance/sessions', requireTenantPermission('attendance.read'), adminController.getAttendanceSessions);
router.get('/attendance/export', requireFeature('DATA_EXPORTS'), requireTenantPermission('reports.export'), adminController.exportAttendanceCsv);
router.get('/attendance/summary', requireTenantPermission('attendance.read'), adminController.getAttendanceOverview);
router.post('/attendance', requireTenantPermission('attendance.correct'), adminController.recordAttendance);
router.post('/attendance/:id/reconcile', requireTenantPermission('attendance.correct'), adminController.reconcileUnmappedAttendance);
router.put('/attendance/:id', requireTenantPermission('attendance.correct'), adminController.correctAttendanceRecord);

// 7. Workout Management
router.use('/exercises', requireFeature('WORKOUT_MANAGEMENT'));
router.use('/workouts', requireFeature('WORKOUT_MANAGEMENT'));
router.get('/exercises', adminController.getExercises);
router.post('/exercises', requireTenantPermission('trainers.manage'), adminController.createExercise);
router.get('/workouts/templates', adminController.getWorkoutTemplates);
router.post('/workouts/templates', requireTenantPermission('trainers.manage'), adminController.createWorkoutTemplate);
router.post('/workouts/assign', requireTenantPermission('trainers.manage'), adminController.assignWorkoutToClient);

// 8. Payments & Finance
router.get('/payments/overview', requireTenantPermission('payments.read'), adminController.getFinancialOverview);
router.get('/payments', requireTenantPermission('payments.read'), adminController.getPayments);
router.post('/payments/offline', requireTenantPermission('payments.create'), adminController.recordOfflinePayment);
router.put('/payments/:id/status', requireTenantPermission('payments.approve'), adminController.updatePaymentStatus);

// 8b. Invoice payment recording (partial / full settlement against existing invoice)
router.post('/invoices/:id/record-payment', requireTenantPermission('payments.create'), adminController.recordInvoicePayment);
router.get('/clients/:id/invoices', adminController.getClientInvoices);

// 9. Reports & Analytics
router.get('/reports', requireFeature('ADVANCED_REPORTS'), requireTenantPermission('reports.view_financial'), createTenantConcurrencyGuard({ maxConcurrent: 4, scope: 'reports' }), adminController.getReportsData);

// 10. Notifications & Announcements
router.get('/notifications/announcements', adminController.getAnnouncements);
router.post('/notifications/announcements', requireTenantPermission('settings.manage'), adminController.createAnnouncement);

// 11. Enquiries & Lead Management
router.get('/enquiries', requireTenantPermission('members.read'), adminController.getEnquiries);
router.post('/enquiries', requireTenantPermission('members.create'), adminController.createEnquiry);
router.put('/enquiries/:id', requireTenantPermission('members.update'), adminController.updateEnquiry);
router.post('/enquiries/:id/convert', requireTenantPermission('members.create'), adminController.convertEnquiryToClient);

// 12. Settings & Centralized Configuration Hub
router.get('/settings', adminController.getSettings);
router.put('/settings/password', adminPasswordLimiter, adminController.changeAdminPassword);
router.get('/account', settingsCenterController.getMyAccount);
router.put('/account', settingsCenterController.updateMyAccount);
router.post('/account/photo', settingsCenterController.handleAvatarUpload, settingsCenterController.uploadProfilePhoto);
router.get('/security/overview', settingsCenterController.getSecurityOverview);
router.delete('/security/sessions/:sessionKey', settingsCenterController.revokeUserSession);
router.post('/security/sessions/revoke-others', settingsCenterController.revokeOtherSessions);
router.get('/staff-access', requireTenantPermission('employees.read'), settingsCenterController.getStaffAccessOverview);
router.patch('/staff-access/:userId/status', requireTenantPermission('roles.manage'), settingsCenterController.updateStaffAccessStatus);
router.patch('/staff-access/:userId/role', requireTenantPermission('roles.manage'), settingsCenterController.updateStaffAccessRole);
router.get('/data-export/:type', requireFeature('DATA_EXPORTS'), requireTenantPermission('settings.manage'), adminExportLimiter, settingsCenterController.exportTenantData);
router.get('/sidebar-preferences', adminController.getSidebarPreferences);
router.put('/sidebar-preferences/personal', adminController.updatePersonalSidebarPreferences);
router.put('/sidebar-preferences/gym-default', requireTenantPermission('settings.manage'), adminController.updateGymDefaultSidebarPreferences);
router.get('/settings/value-configuration', valueConfigController.getValueConfiguration);
router.put('/settings/value-configuration', requireTenantPermission('settings.manage'), valueConfigController.updateValueConfiguration);
router.post('/settings/value-configuration/reset', requireTenantPermission('settings.manage'), valueConfigController.resetValueConfiguration);

module.exports = router;
