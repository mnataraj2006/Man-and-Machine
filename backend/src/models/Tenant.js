const mongoose = require('mongoose');

const tenantSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Gym / Tenant name is required'],
      trim: true,
      maxlength: [120, 'Gym name cannot exceed 120 characters'],
    },
    slug: {
      type: String,
      required: [true, 'Tenant slug is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[a-z0-9-]+$/, 'Slug must contain only lowercase letters, numbers, and hyphens'],
      index: true,
    },
    logoUrl: {
      type: String,
      trim: true,
      default: '',
    },
    faviconUrl: {
      type: String,
      trim: true,
      default: '',
    },
    website: {
      type: String,
      trim: true,
      default: '',
    },
    socialLinks: {
      instagram: { type: String, trim: true, default: '' },
      facebook: { type: String, trim: true, default: '' },
      youtube: { type: String, trim: true, default: '' },
      twitter: { type: String, trim: true, default: '' },
    },
    branding: {
      primaryColor: { type: String, trim: true, default: '#EB3E2E' },
      secondaryColor: { type: String, trim: true, default: '#181818' },
      accentColor: { type: String, trim: true, default: '#F59E0B' },
      hidePlatformBranding: { type: Boolean, default: false },
    },
    contactEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    contactPhone: {
      type: String,
      trim: true,
      default: '',
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    country: {
      type: String,
      trim: true,
      default: 'India',
    },
    state: {
      type: String,
      trim: true,
      default: '',
    },
    city: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED', 'INACTIVE', 'ARCHIVED'],
      default: 'ACTIVE',
      index: true,
    },
    subscriptionRef: {
      plan: { type: String, trim: true, default: 'STANDARD' },
      status: { type: String, trim: true, default: 'ACTIVE' },
      externalId: { type: String, trim: true, default: '' },
      subscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: 'SaasSubscription', default: null },
      trialEndsAt: { type: Date, default: null },
      currentPeriodEnd: { type: Date, default: null },
      gracePeriodEnd: { type: Date, default: null },
    },
    legalName: {
      type: String,
      trim: true,
      maxlength: [160, 'Registered business name cannot exceed 160 characters'],
      default: '',
    },
    businessRegistrationNumber: {
      type: String,
      trim: true,
      maxlength: [80, 'Business registration number cannot exceed 80 characters'],
      default: '',
    },
    gstin: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    onboarding: {
      isCompleted: { type: Boolean, default: false },
      completedAt: { type: Date, default: null },
      currentStep: { type: Number, default: 1, min: 1, max: 7 },
      steps: {
        gymDetails: { type: String, enum: ['PENDING', 'COMPLETED', 'SKIPPED'], default: 'PENDING' },
        firstBranch: { type: String, enum: ['PENDING', 'COMPLETED', 'SKIPPED'], default: 'PENDING' },
        businessHours: { type: String, enum: ['PENDING', 'COMPLETED', 'SKIPPED'], default: 'PENDING' },
        membershipPlans: { type: String, enum: ['PENDING', 'COMPLETED', 'SKIPPED'], default: 'PENDING' },
        paymentPreferences: { type: String, enum: ['PENDING', 'COMPLETED', 'SKIPPED'], default: 'PENDING' },
        notifications: { type: String, enum: ['PENDING', 'COMPLETED', 'SKIPPED'], default: 'PENDING' },
        completed: { type: String, enum: ['PENDING', 'COMPLETED', 'SKIPPED'], default: 'PENDING' },
      },
    },
    config: {
      timezone: { type: String, default: 'Asia/Kolkata' },
      currency: { type: String, default: 'INR' },
      currencySymbol: { type: String, default: '₹' },
      dateFormat: { type: String, enum: ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'], default: 'DD/MM/YYYY' },
      timeFormat: { type: String, enum: ['12h', '24h'], default: '12h' },
      language: { type: String, enum: ['en', 'ta'], default: 'en' },
      financialYearStartMonth: { type: Number, min: 1, max: 12, default: 4 },
      weekStartDay: { type: String, enum: ['monday', 'sunday'], default: 'monday' },
      admsBridgeKey: { type: String, trim: true, select: false, default: '' },
    },
    membershipSettings: {
      defaultDurationDays: { type: Number, default: 30, min: 1, max: 3650 },
      gracePeriodDays: { type: Number, default: 0, min: 0, max: 60 },
      autoRenewalReminderDays: { type: Number, default: 7, min: 1, max: 60 },
      allowSelfRenewal: { type: Boolean, default: true },
      defaultStartDateMode: { type: String, enum: ['PURCHASE_DATE', 'FIRST_CHECKIN', 'CUSTOM'], default: 'PURCHASE_DATE' },
      expiredAccessRule: { type: String, enum: ['BLOCK_IMMEDIATELY', 'ALLOW_GRACE_PERIOD'], default: 'ALLOW_GRACE_PERIOD' },
      allowMembershipFreeze: { type: Boolean, default: true },
      maxFreezeDaysPerYear: { type: Number, default: 30, min: 0, max: 365 },
      allowCancellation: { type: Boolean, default: true },
      termsAndConditions: { type: String, trim: true, default: '', maxlength: 5000 },
    },
    attendanceSettings: {
      allowMemberCheckIn: { type: Boolean, default: true },
      duplicatePunchWindowSeconds: { type: Number, default: 60, min: 10, max: 3600 },
      defaultStaffShiftStart: { type: String, trim: true, default: '06:00' },
      defaultStaffShiftEnd: { type: String, trim: true, default: '22:00' },
      lateArrivalGraceMinutes: { type: Number, default: 15, min: 0, max: 180 },
      earlyDepartureGraceMinutes: { type: Number, default: 15, min: 0, max: 180 },
      autoMarkCheckoutAfterHours: { type: Number, default: 12, min: 1, max: 24 },
      notifyOnEmployeePunch: { type: Boolean, default: true },
      notifyOnMemberCheckIn: { type: Boolean, default: false },
    },
    biometricSettings: {
      defaultDeviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'BiometricDevice', default: null },
      branchDefaultDevices: { type: mongoose.Schema.Types.Mixed, default: {} },
      autoSyncOnCreate: { type: Boolean, default: true },
      autoRetryFailedSync: { type: Boolean, default: true },
      maxSyncRetries: { type: Number, default: 3, min: 0, max: 10 },
      notifyOnDeviceOffline: { type: Boolean, default: true },
      notifyOnSyncFailure: { type: Boolean, default: true },
    },
    memberRegistrationSettings: {
      isPubliclyListed: { type: Boolean, default: true },
      allowPublicSelfRegistration: { type: Boolean, default: true },
      approvalPolicy: { type: String, enum: ['AUTO_APPROVE', 'ADMIN_APPROVAL'], default: 'AUTO_APPROVE' },
      requireBranchSelection: { type: Boolean, default: true },
      publicRegistrationNote: { type: String, trim: true, default: '', maxlength: 500 },
    },
    documentBranding: {
      headerTagline: { type: String, trim: true, default: '' },
      showLogoOnInvoices: { type: Boolean, default: true },
      showBranchAddress: { type: Boolean, default: true },
      invoiceFooter: { type: String, trim: true, default: 'Thank you for training with us.' },
      receiptFooter: { type: String, trim: true, default: 'Computer generated receipt.' },
    },
    sidebarDefaultPreferences: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    defaultAppearance: {
      theme: { type: String, enum: ['dark', 'light', 'system'], default: 'dark' },
      preset: {
        type: String,
        enum: ['classic', 'executive-blue', 'forest-green', 'midnight', 'graphite', 'copper', 'royal-violet'],
        default: 'classic',
      },
      customAccentColor: { type: String, trim: true, default: '' },
      sidebarAppearance: { type: String, enum: ['match', 'light', 'dark'], default: 'match' },
      density: { type: String, enum: ['comfortable', 'compact'], default: 'comfortable' },
      fontSize: { type: String, enum: ['small', 'default', 'large'], default: 'default' },
    },
    auditLogs: [
      {
        section: { type: String, trim: true },
        summary: { type: String, trim: true },
        actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        timestamp: { type: Date, default: Date.now },
      },
    ],
    isTestTenant: { type: Boolean, default: false, index: true },
    billingEnvironment: {
      type: String,
      enum: ['SANDBOX', 'LIVE', 'UNKNOWN'],
      default: 'LIVE',
      index: true,
    },
    archivedAt: { type: Date, default: null },
    archivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    archiveReason: { type: String, trim: true, default: '' },
    preArchiveStatus: { type: String, enum: ['ACTIVE', 'SUSPENDED', 'INACTIVE', ''], default: '' },
  },
  {
    timestamps: true,
  }
);

tenantSchema.index({ 'config.admsBridgeKey': 1 }, { sparse: true });
tenantSchema.index({ isTestTenant: 1, status: 1, createdAt: -1 });

const Tenant = mongoose.model('Tenant', tenantSchema);

module.exports = Tenant;
