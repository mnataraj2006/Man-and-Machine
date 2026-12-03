/**
 * Safe, idempotent migration script to make Man & Machine the first tenant
 * of the multi-tenant Gym Management SaaS platform.
 *
 * Usage:
 *   node src/scripts/migrateToMultiTenant.js --dry-run
 *   node src/scripts/migrateToMultiTenant.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const Branch = require('../models/Branch');
const ClientProfile = require('../models/ClientProfile');
const TrainerProfile = require('../models/TrainerProfile');
const Employee = require('../models/Employee');
const MembershipPlan = require('../models/MembershipPlan');
const Membership = require('../models/Membership');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const Expense = require('../models/Expense');
const FinanceConfig = require('../models/FinanceConfig');
const FinanceCounter = require('../models/FinanceCounter');
const Attendance = require('../models/Attendance');
const AttendanceNotification = require('../models/AttendanceNotification');
const Enquiry = require('../models/Enquiry');
const Notification = require('../models/Notification');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricConsent = require('../models/BiometricConsent');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricDeviceLog = require('../models/BiometricDeviceLog');
const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
const BiometricPinSequence = require('../models/BiometricPinSequence');
const AdmsBridgeState = require('../models/AdmsBridgeState');
const DashboardConfiguration = require('../models/DashboardConfiguration');
const AccessController = require('../models/AccessController');
const AccessControlEvent = require('../models/AccessControlEvent');
const TrainerBooking = require('../models/TrainerBooking');
const TrainingAppointment = require('../models/TrainingAppointment');
const TrainerNote = require('../models/TrainerNote');
const WorkoutPlan = require('../models/WorkoutPlan');
const WorkoutSession = require('../models/WorkoutSession');
const ProgressRecord = require('../models/ProgressRecord');
const Exercise = require('../models/Exercise');
const SmsSettings = require('../models/SmsSettings');
const SmsTemplate = require('../models/SmsTemplate');
const SmsLog = require('../models/SmsLog');
const EmailTemplate = require('../models/EmailTemplate');
const EmailLog = require('../models/EmailLog');
const WhatsAppAutomation = require('../models/WhatsAppAutomation');
const WhatsAppTemplate = require('../models/WhatsAppTemplate');
const WhatsAppMessage = require('../models/WhatsAppMessage');
const WebsiteContent = require('../models/WebsiteContent');
const WebsiteMedia = require('../models/WebsiteMedia');

const { PLATFORM_ROLES } = require('../utils/platformPermissions');

const TENANT_OWNED_MODELS = [
  { name: 'Branch', model: Branch },
  { name: 'User', model: User, extraFilter: { role: { $nin: PLATFORM_ROLES } } },
  { name: 'ClientProfile', model: ClientProfile },
  { name: 'TrainerProfile', model: TrainerProfile },
  { name: 'Employee', model: Employee },
  { name: 'MembershipPlan', model: MembershipPlan },
  { name: 'Membership', model: Membership },
  { name: 'Payment', model: Payment },
  { name: 'Invoice', model: Invoice },
  { name: 'Expense', model: Expense },
  { name: 'FinanceConfig', model: FinanceConfig },
  { name: 'FinanceCounter', model: FinanceCounter },
  { name: 'Attendance', model: Attendance },
  { name: 'AttendanceNotification', model: AttendanceNotification },
  { name: 'Enquiry', model: Enquiry },
  { name: 'Notification', model: Notification },
  { name: 'BiometricDevice', model: BiometricDevice },
  { name: 'BiometricEnrollment', model: BiometricEnrollment },
  { name: 'BiometricConsent', model: BiometricConsent },
  { name: 'BiometricUserMapping', model: BiometricUserMapping },
  { name: 'BiometricDeviceCommand', model: BiometricDeviceCommand },
  { name: 'BiometricDeviceLog', model: BiometricDeviceLog },
  { name: 'BiometricDeviceSyncJob', model: BiometricDeviceSyncJob },
  { name: 'BiometricPinSequence', model: BiometricPinSequence },
  { name: 'AdmsBridgeState', model: AdmsBridgeState },
  { name: 'DashboardConfiguration', model: DashboardConfiguration },
  { name: 'AccessController', model: AccessController },
  { name: 'AccessControlEvent', model: AccessControlEvent },
  { name: 'TrainerBooking', model: TrainerBooking },
  { name: 'TrainingAppointment', model: TrainingAppointment },
  { name: 'TrainerNote', model: TrainerNote },
  { name: 'WorkoutPlan', model: WorkoutPlan },
  { name: 'WorkoutSession', model: WorkoutSession },
  { name: 'ProgressRecord', model: ProgressRecord },
  { name: 'Exercise', model: Exercise },
  { name: 'SmsSettings', model: SmsSettings },
  { name: 'SmsTemplate', model: SmsTemplate },
  { name: 'SmsLog', model: SmsLog },
  { name: 'EmailTemplate', model: EmailTemplate },
  { name: 'EmailLog', model: EmailLog },
  { name: 'WhatsAppAutomation', model: WhatsAppAutomation },
  { name: 'WhatsAppTemplate', model: WhatsAppTemplate },
  { name: 'WhatsAppMessage', model: WhatsAppMessage },
  { name: 'WebsiteContent', model: WebsiteContent },
  { name: 'WebsiteMedia', model: WebsiteMedia },
];

async function migrateToMultiTenant({ dryRun = false } = {}) {
  let tenant = await Tenant.findOne({ slug: 'man-and-machine' });
  if (!tenant && !dryRun) {
    tenant = await Tenant.create({
      name: 'Man & Machine Fitness',
      slug: 'man-and-machine',
      status: 'ACTIVE',
      config: {
        timezone: 'Asia/Kolkata',
        currency: 'INR',
        currencySymbol: '₹',
      },
    });
  }

  const report = {
    dryRun,
    tenantId: tenant ? String(tenant._id) : '(to-be-created)',
    collections: {},
    unmappedWarnings: [],
  };

  for (const entry of TENANT_OWNED_MODELS) {
    const missingFilter = {
      $or: [{ tenantId: { $exists: false } }, { tenantId: null }],
      ...(entry.extraFilter || {}),
    };

    if (dryRun) {
      const pendingCount = await entry.model.countDocuments(missingFilter);
      report.collections[entry.name] = { pendingBackfill: pendingCount };
    } else {
      const res = await entry.model.updateMany(missingFilter, {
        $set: { tenantId: tenant._id },
      });
      report.collections[entry.name] = {
        matched: res.matchedCount || 0,
        modified: res.modifiedCount || 0,
      };
    }
  }

  // Namespace DashboardConfiguration scopeKey with tenantId if not already prefixed
  if (!dryRun && tenant) {
    const configs = await DashboardConfiguration.find({ tenantId: tenant._id });
    for (const cfg of configs) {
      const prefix = `${String(tenant._id)}:`;
      if (!String(cfg.scopeKey || '').startsWith(prefix)) {
        const nextScopeKey = `${prefix}${cfg.branchId ? String(cfg.branchId) : 'GLOBAL'}`;
        const conflict = await DashboardConfiguration.findOne({ scopeKey: nextScopeKey, _id: { $ne: cfg._id } });
        if (!conflict) {
          cfg.scopeKey = nextScopeKey;
          await cfg.save();
        }
      }
    }
  }

  // Validate critical collections have no orphaned null tenantId after live run
  if (!dryRun && tenant) {
    for (const critical of [
      { name: 'Branch', model: Branch },
      { name: 'BiometricDevice', model: BiometricDevice },
      { name: 'Attendance', model: Attendance },
      { name: 'Membership', model: Membership },
      { name: 'Payment', model: Payment },
    ]) {
      const stillMissing = await critical.model.countDocuments({
        $or: [{ tenantId: { $exists: false } }, { tenantId: null }],
      });
      if (stillMissing > 0) {
        report.unmappedWarnings.push(`${critical.name} still has ${stillMissing} document(s) without tenantId`);
      }
    }
  }

  return report;
}

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  (async () => {
    try {
      await connectDB();
      const result = await migrateToMultiTenant({ dryRun });
      console.log(JSON.stringify(result, null, 2));
    } catch (err) {
      console.error('[MIGRATION] Failed:', err.message);
      process.exitCode = 1;
    } finally {
      await mongoose.disconnect();
    }
  })();
}

module.exports = { migrateToMultiTenant };
