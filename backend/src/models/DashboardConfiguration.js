const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const DEFAULT_DASHBOARD_VALUES = Object.freeze({
  // Membership (17)
  todayMembershipCount: false,
  weekMembershipCount: false,
  monthMembershipCount: false,
  todayNewMembershipCount: false,
  weekNewMembershipCount: false,
  monthNewMembershipCount: false,
  todayRenewalMembershipCount: false,
  weekRenewalMembershipCount: false,
  monthRenewalMembershipCount: false,
  activeMemberCount: true,
  inactiveMemberCount: false,
  presentMemberCount: true,
  totalMemberCount: true,
  membershipExpiryCount: true,
  todayPlanExpiry: false,
  weekPlanExpiry: false,
  monthPlanExpiry: false,

  // Finance (10)
  todayCollection: false,
  weekCollection: false,
  monthCollection: true,
  todayPendingCollection: false,
  weekPendingCollection: false,
  monthPendingCollection: false,
  pendingBalance: true,
  todayCollectionCount: false,
  weekCollectionCount: false,
  monthCollectionCount: false,

  // Leads / Staff (6)
  todayLeadCount: false,
  weekLeadCount: false,
  monthLeadCount: false,
  leadReminderCount: false,
  presentStaffCount: false,
  activeStaffCount: true,
});

const DEFAULT_REMINDER_LISTS = Object.freeze({
  membershipExpiry: { enabled: false, daysBefore: 10, limit: 10 },
  membershipExpiry7: { enabled: true, daysBefore: 7, limit: 10 },
  pendingBalanceReminder: { enabled: true, daysBefore: 10, limit: 10 },
  pendingBalanceOverdue: { enabled: false, daysAfter: 10, limit: 10 },
  storePendingBalanceUpcomingReminder: { enabled: false, daysBefore: 10, limit: 10 },
  storePendingBalanceOverdueReminder: { enabled: false, daysAfter: 10, limit: 10 },
  memberBirthday: { enabled: false, daysBefore: 1, limit: 10 },
  memberAnniversary: { enabled: false, daysBefore: 1, limit: 10 },
  memberReminder: { enabled: false, daysBefore: 1, limit: 10 },
  generalReminder: { enabled: false, daysBefore: 1, limit: 10 },
  leadReminder: { enabled: false, daysBefore: 10, limit: 10 },
});

const daysBeforeReminderSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    daysBefore: { type: Number, min: 0, max: 365, default: 10 },
    limit: { type: Number, min: 1, max: 100, default: 10 },
  },
  { _id: false }
);

const daysAfterReminderSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    daysAfter: { type: Number, min: 0, max: 365, default: 10 },
    limit: { type: Number, min: 1, max: 100, default: 10 },
  },
  { _id: false }
);

const DEFAULT_CHARTS = Object.freeze({
  revenueTrend: true,
  membershipStatus: true,
  attendanceTrend: true,
  branchComparison: true,
  order: ['revenueTrend', 'membershipStatus', 'attendanceTrend', 'branchComparison'],
});

const DEFAULT_SECTIONS = Object.freeze({
  financialOverview: true,
  actionRequired: true,
  biometricHealth: true,
  recentActivity: true,
  staffSummary: true,
});

const DEFAULT_KPI_ORDER = Object.freeze([
  'totalMemberCount',
  'activeMemberCount',
  'presentMemberCount',
  'membershipExpiryCount',
  'monthCollection',
  'pendingBalance',
  'activeStaffCount',
]);

const DEFAULT_REMINDER_ORDER = Object.freeze(Object.keys(DEFAULT_REMINDER_LISTS));

const auditEntrySchema = new mongoose.Schema(
  {
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    action: {
      type: String,
      enum: ['CREATED_DEFAULT', 'UPDATED', 'RESET_TO_DEFAULT'],
      default: 'UPDATED',
    },
    changedKeys: {
      type: [String],
      default: [],
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const dashboardValuesSchemaFields = Object.keys(DEFAULT_DASHBOARD_VALUES).reduce((acc, key) => {
  acc[key] = { type: Boolean, default: DEFAULT_DASHBOARD_VALUES[key] };
  return acc;
}, {});

const dashboardConfigurationSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      default: null,
      index: true,
    },
    // Guarantees one active configuration per branch (and one 'GLOBAL' when branchId is null)
    scopeKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    dashboardValues: {
      type: new mongoose.Schema(dashboardValuesSchemaFields, { _id: false }),
      default: () => ({ ...DEFAULT_DASHBOARD_VALUES }),
    },
    reminderLists: {
      membershipExpiry: {
        type: daysBeforeReminderSchema,
        default: () => ({ ...DEFAULT_REMINDER_LISTS.membershipExpiry }),
      },
      membershipExpiry7: {
        type: daysBeforeReminderSchema,
        default: () => ({ ...DEFAULT_REMINDER_LISTS.membershipExpiry7 }),
      },
      pendingBalanceReminder: {
        type: daysBeforeReminderSchema,
        default: () => ({ ...DEFAULT_REMINDER_LISTS.pendingBalanceReminder }),
      },
      pendingBalanceOverdue: {
        type: daysAfterReminderSchema,
        default: () => ({ ...DEFAULT_REMINDER_LISTS.pendingBalanceOverdue }),
      },
      storePendingBalanceUpcomingReminder: {
        type: daysBeforeReminderSchema,
        default: () => ({ ...DEFAULT_REMINDER_LISTS.storePendingBalanceUpcomingReminder }),
      },
      storePendingBalanceOverdueReminder: {
        type: daysAfterReminderSchema,
        default: () => ({ ...DEFAULT_REMINDER_LISTS.storePendingBalanceOverdueReminder }),
      },
      memberBirthday: {
        type: daysBeforeReminderSchema,
        default: () => ({ ...DEFAULT_REMINDER_LISTS.memberBirthday }),
      },
      memberAnniversary: {
        type: daysBeforeReminderSchema,
        default: () => ({ ...DEFAULT_REMINDER_LISTS.memberAnniversary }),
      },
      memberReminder: {
        type: daysBeforeReminderSchema,
        default: () => ({ ...DEFAULT_REMINDER_LISTS.memberReminder }),
      },
      generalReminder: {
        type: daysBeforeReminderSchema,
        default: () => ({ ...DEFAULT_REMINDER_LISTS.generalReminder }),
      },
      leadReminder: {
        type: daysBeforeReminderSchema,
        default: () => ({ ...DEFAULT_REMINDER_LISTS.leadReminder }),
      },
    },
    kpiOrder: {
      type: [String],
      default: () => [...DEFAULT_KPI_ORDER],
    },
    charts: {
      revenueTrend: { type: Boolean, default: true },
      membershipStatus: { type: Boolean, default: true },
      attendanceTrend: { type: Boolean, default: true },
      branchComparison: { type: Boolean, default: true },
      order: { type: [String], default: () => [...DEFAULT_CHARTS.order] },
    },
    sections: {
      financialOverview: { type: Boolean, default: true },
      actionRequired: { type: Boolean, default: true },
      biometricHealth: { type: Boolean, default: true },
      recentActivity: { type: Boolean, default: true },
      staffSummary: { type: Boolean, default: true },
    },
    reminderOrder: {
      type: [String],
      default: () => [...DEFAULT_REMINDER_ORDER],
    },
    activePreset: {
      type: String,
      enum: ['recommended', 'operations', 'finance', 'minimal', 'custom'],
      default: 'recommended',
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    auditHistory: {
      type: [auditEntrySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

dashboardConfigurationSchema.statics.DEFAULT_DASHBOARD_VALUES = DEFAULT_DASHBOARD_VALUES;
dashboardConfigurationSchema.statics.DEFAULT_REMINDER_LISTS = DEFAULT_REMINDER_LISTS;
dashboardConfigurationSchema.statics.DEFAULT_CHARTS = DEFAULT_CHARTS;
dashboardConfigurationSchema.statics.DEFAULT_SECTIONS = DEFAULT_SECTIONS;
dashboardConfigurationSchema.statics.DEFAULT_KPI_ORDER = DEFAULT_KPI_ORDER;
dashboardConfigurationSchema.statics.DEFAULT_REMINDER_ORDER = DEFAULT_REMINDER_ORDER;

dashboardConfigurationSchema.plugin(tenantPlugin);

const DashboardConfiguration = mongoose.model('DashboardConfiguration', dashboardConfigurationSchema);

module.exports = DashboardConfiguration;
