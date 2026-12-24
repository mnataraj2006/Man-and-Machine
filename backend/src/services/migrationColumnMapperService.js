/**
 * Deterministic, Offline Intelligent Column Mapping Engine for GymOS Migration Center.
 * Never sends sensitive member data to external AI services.
 */

const FIELD_GROUPS = {
  MEMBER: 'Member Information',
  MEMBERSHIP: 'Membership Information',
  BIOMETRIC: 'Biometric Information',
  FINANCIAL: 'Financial Information',
  ORGANIZATION: 'Organization Information',
};

const UNIVERSAL_MEMBER_FIELDS = [
  // Member Information
  {
    key: 'legacyMemberId',
    label: 'Member Reference ID',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: [
      'member_id',
      'legacy_member_id',
      'client_id',
      'customer_id',
      'user_id',
      'member_code',
      'registration_number',
      'registration_no',
      'reg_no',
      'customer_code',
      'old_id',
      'card_no',
      'member_ref',
    ],
  },
  {
    key: 'fullName',
    label: 'Full Name',
    group: FIELD_GROUPS.MEMBER,
    required: true,
    aliases: ['member_name', 'full_name', 'fullname', 'client_name', 'customer_name', 'name'],
  },
  {
    key: 'firstName',
    label: 'First Name',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['first_name', 'fname', 'given_name'],
  },
  {
    key: 'lastName',
    label: 'Last Name',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['last_name', 'lname', 'surname', 'family_name'],
  },
  {
    key: 'phone',
    label: 'Phone Number',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: [
      'contact',
      'contact_number',
      'contact_no',
      'mobile',
      'mobile_number',
      'mobile_no',
      'phone',
      'phone_number',
      'phone_no',
      'whatsapp',
      'cell',
    ],
  },
  {
    key: 'alternatePhone',
    label: 'Alternate Phone Number',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['alternate_phone', 'alt_phone', 'secondary_phone', 'other_phone', 'alternate_mobile'],
  },
  {
    key: 'email',
    label: 'Email Address',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['email', 'email_id', 'email_address', 'e_mail', 'mail'],
  },
  {
    key: 'gender',
    label: 'Gender',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['gender', 'sex'],
  },
  {
    key: 'dateOfBirth',
    label: 'Date of Birth',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['dob', 'date_of_birth', 'birth_date', 'birthday'],
  },
  {
    key: 'address',
    label: 'Address',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['address', 'street', 'location', 'residence', 'city'],
  },
  {
    key: 'emergencyContactName',
    label: 'Emergency Contact Name',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['emergency_contact_name', 'emergency_name', 'ice_name', 'guardian_name'],
  },
  {
    key: 'emergencyContact',
    label: 'Emergency Contact Number',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['emergency_contact', 'emergency_contact_number', 'emergency_phone', 'ice_contact', 'ice_phone'],
  },
  {
    key: 'group',
    label: 'Member Group',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['group', 'member_group', 'batch', 'category', 'segment'],
  },
  {
    key: 'trainerName',
    label: 'Assigned Trainer',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['trainer', 'assigned_trainer', 'trainer_name', 'coach', 'instructor'],
  },
  {
    key: 'joiningDate',
    label: 'Joining Date',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['joining_date', 'join_date', 'doj', 'registration_date', 'created_at'],
  },
  {
    key: 'remark',
    label: 'Notes / Remarks',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['remark', 'remarks', 'notes', 'note', 'comment', 'comments', 'description'],
  },
  {
    key: 'status',
    label: 'Member Status',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['member_status', 'active_status', 'status'],
  },

  // Membership Information
  {
    key: 'planName',
    label: 'Membership Plan',
    group: FIELD_GROUPS.MEMBERSHIP,
    required: false,
    aliases: ['membership', 'membership_plan', 'plan', 'plan_name', 'package', 'package_name', 'subscription', 'tier'],
  },
  {
    key: 'startDate',
    label: 'Membership Start Date',
    group: FIELD_GROUPS.MEMBERSHIP,
    required: false,
    aliases: ['start_date', 'membership_start_date', 'activation_date', 'from_date', 'valid_from'],
  },
  {
    key: 'expiryDate',
    label: 'Membership Expiry Date',
    group: FIELD_GROUPS.MEMBERSHIP,
    required: false,
    aliases: ['end_date', 'expiry_date', 'expiration_date', 'valid_until', 'membership_end_date', 'valid_upto', 'valid_till', 'to_date', 'expire_on'],
  },
  {
    key: 'membershipStatus',
    label: 'Membership Status',
    group: FIELD_GROUPS.MEMBERSHIP,
    required: false,
    aliases: ['membership_status', 'plan_status', 'subscription_status'],
  },
  {
    key: 'membershipDuration',
    label: 'Membership Duration',
    group: FIELD_GROUPS.MEMBERSHIP,
    required: false,
    aliases: ['membership_duration', 'duration', 'duration_days', 'validity', 'tenure'],
  },

  // Biometric Information
  {
    key: 'biometricPin',
    label: 'Biometric PIN',
    group: FIELD_GROUPS.BIOMETRIC,
    required: false,
    optionalNote: 'Optional for software-only or member-only migration; required only when mapping directly to device PINs.',
    aliases: [
      'pin',
      'bio_id',
      'biometric_id',
      'biometric_pin',
      'device_user_id',
      'existing_device_user_id',
      'enrollment_id',
      'enroll_id',
      'enrollno',
      'attendance_id',
      'user_pin',
      'device_pin',
    ],
  },
  {
    key: 'deviceSerial',
    label: 'Device Serial Number',
    group: FIELD_GROUPS.BIOMETRIC,
    required: false,
    aliases: ['device_serial', 'serial_number', 'sn', 'device_id', 'terminal'],
  },

  // Financial Information
  {
    key: 'amount',
    label: 'Plan Amount',
    group: FIELD_GROUPS.FINANCIAL,
    required: false,
    aliases: ['amount', 'actual_amt', 'actual_amount', 'original_amount', 'plan_amount', 'fee', 'fees', 'price', 'final_amount', 'total_amount'],
  },
  {
    key: 'discountAmount',
    label: 'Discount Amount',
    group: FIELD_GROUPS.FINANCIAL,
    required: false,
    aliases: ['discount', 'discount_amount', 'discounted_amt', 'discounted_amount', 'disc'],
  },
  {
    key: 'paidAmount',
    label: 'Paid Amount',
    group: FIELD_GROUPS.FINANCIAL,
    required: false,
    aliases: ['paid_amount', 'paid_amt', 'paid_amp', 'paid', 'received'],
  },
  {
    key: 'outstandingAmount',
    label: 'Outstanding Balance',
    group: FIELD_GROUPS.FINANCIAL,
    required: false,
    aliases: ['balance_due', 'outstanding', 'outstanding_amount', 'outstanding_balance', 'due', 'balance'],
  },
  {
    key: 'paymentDate',
    label: 'Payment Date',
    group: FIELD_GROUPS.FINANCIAL,
    required: false,
    aliases: ['payment_date', 'paid_on', 'tx_date', 'receipt_date'],
  },
  {
    key: 'paymentMethod',
    label: 'Payment Method',
    group: FIELD_GROUPS.FINANCIAL,
    required: false,
    aliases: ['payment_method', 'payment_mode', 'mode', 'via'],
  },
  {
    key: 'transactionRef',
    label: 'Payment Reference',
    group: FIELD_GROUPS.FINANCIAL,
    required: false,
    aliases: ['payment_reference', 'transaction_ref', 'receipt_no', 'invoice_no', 'tx_id', 'ref_no'],
  },

  // Organization Information
  {
    key: 'branchName',
    label: 'Branch',
    group: FIELD_GROUPS.ORGANIZATION,
    required: false,
    aliases: ['branch', 'branch_name', 'center', 'club', 'outlet'],
  },
  {
    key: 'externalBranchRef',
    label: 'External Branch Reference',
    group: FIELD_GROUPS.ORGANIZATION,
    required: false,
    aliases: ['external_branch_ref', 'branch_code', 'branch_id', 'center_code', 'location_code'],
  },
];

const MEMBERSHIP_EXTRA_FIELDS = [
  {
    key: 'sourceMembershipId',
    label: 'Source Membership ID',
    group: FIELD_GROUPS.MEMBERSHIP,
    required: false,
    aliases: ['membership_id', 'source_membership_id', 'subscription_id', 'enrollment_no', 'contract_id', 'package_id'],
  },
  {
    key: 'memberRef',
    label: 'Source Member Reference',
    group: FIELD_GROUPS.MEMBER,
    required: false,
    aliases: ['member_ref', 'member_reference', 'source_member_ref', 'source_member_reference', 'source_member_id', 'member_code', 'client_ref', 'customer_id'],
  },
  {
    key: 'freezeStartDate',
    label: 'Freeze Start Date',
    group: FIELD_GROUPS.MEMBERSHIP,
    required: false,
    aliases: ['freeze_start', 'freeze_start_date', 'frozen_from', 'pause_start', 'hold_start'],
  },
  {
    key: 'freezeEndDate',
    label: 'Freeze End Date',
    group: FIELD_GROUPS.MEMBERSHIP,
    required: false,
    aliases: ['freeze_end', 'freeze_end_date', 'frozen_until', 'pause_end', 'hold_end'],
  },
  {
    key: 'freezeReason',
    label: 'Freeze / Suspension Reason',
    group: FIELD_GROUPS.MEMBERSHIP,
    required: false,
    aliases: ['freeze_reason', 'hold_reason', 'suspension_reason', 'pause_reason'],
  },
];

const FIELD_DEFINITIONS = {
  MEMBERS: UNIVERSAL_MEMBER_FIELDS,
  MEMBERSHIP_PLANS: [
    { key: 'sourcePlanId', label: 'Source Plan ID', group: FIELD_GROUPS.MEMBERSHIP, required: false, aliases: ['plan_id', 'source_plan_id', 'package_id', 'plan_code', 'code'] },
    { key: 'planName', label: 'Plan Name', group: FIELD_GROUPS.MEMBERSHIP, required: true, aliases: ['plan_name', 'name', 'membership_plan', 'package_name', 'package', 'title'] },
    { key: 'description', label: 'Description', group: FIELD_GROUPS.MEMBERSHIP, required: false, aliases: ['description', 'details', 'notes', 'summary'] },
    { key: 'durationDays', label: 'Duration', group: FIELD_GROUPS.MEMBERSHIP, required: false, aliases: ['duration', 'duration_days', 'days', 'validity', 'validity_days', 'term'] },
    { key: 'durationUnit', label: 'Duration Unit', group: FIELD_GROUPS.MEMBERSHIP, required: false, aliases: ['duration_unit', 'unit', 'validity_unit', 'period_unit'] },
    { key: 'price', label: 'Membership Price', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['price', 'base_price', 'amount', 'fee', 'fees', 'rate', 'cost', 'plan_price'] },
    { key: 'joiningFee', label: 'Registration / Joining Fee', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['joining_fee', 'registration_fee', 'admission_fee', 'signup_fee'] },
    { key: 'taxRatePercent', label: 'Tax Rate (%)', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['tax', 'tax_rate', 'tax_percent', 'gst', 'gst_percent'] },
    { key: 'discountAmount', label: 'Discount', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['discount', 'discount_amount', 'discount_value'] },
    { key: 'status', label: 'Plan Status', group: FIELD_GROUPS.MEMBERSHIP, required: false, aliases: ['status', 'plan_status', 'active', 'is_active', 'state'] },
    { key: 'branchName', label: 'Branch', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['branch', 'branch_name', 'center', 'club', 'outlet'] },
    { key: 'accessType', label: 'Access Scope', group: FIELD_GROUPS.MEMBERSHIP, required: false, aliases: ['access_type', 'access_scope', 'branch_access'] },
    { key: 'biometricAccessEligible', label: 'Biometric Access Eligible', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['biometric_eligible', 'biometric_access', 'door_access'] },
  ],
  MEMBERSHIPS: [...MEMBERSHIP_EXTRA_FIELDS, ...UNIVERSAL_MEMBER_FIELDS].map((f) => {
    if (['planName', 'startDate', 'expiryDate'].includes(f.key)) {
      return { ...f, required: true };
    }
    if (f.key === 'fullName') {
      return { ...f, required: false };
    }
    return f;
  }),
  PAYMENTS: [
    { key: 'sourcePaymentId', label: 'Original Payment ID', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['payment_id', 'original_payment_id', 'source_payment_id', 'pay_id', 'txn_id'] },
    { key: 'transactionRef', label: 'Original Transaction / Receipt Ref', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['transaction_ref', 'receipt_no', 'receipt_number', 'tx_id', 'reference', 'ref_no', 'utr', 'cheque_no', 'payment_reference'] },
    { key: 'legacyMemberId', label: 'Member Reference / Source ID', group: FIELD_GROUPS.MEMBER, required: true, aliases: ['member_ref', 'member_id', 'source_member_id', 'customer_code', 'customer_id', 'client_id', 'reg_no'] },
    { key: 'memberName', label: 'Member Name (display/assist only)', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['member_name', 'customer_name', 'client_name', 'full_name', 'name'] },
    { key: 'biometricPin', label: 'Biometric PIN (Secondary ID)', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['biometric_pin', 'biometric_id', 'user_pin', 'pin', 'enroll_id'] },
    { key: 'phone', label: 'Member Phone', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['phone', 'mobile', 'mobile_no', 'contact_no', 'contact'] },
    { key: 'email', label: 'Member Email', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['email', 'email_id', 'email_address'] },
    { key: 'amount', label: 'Payment Amount', group: FIELD_GROUPS.FINANCIAL, required: true, aliases: ['paid_amount', 'amount', 'amount_received', 'payment_amount', 'net_amount', 'received', 'collected_amount'] },
    { key: 'paymentDate', label: 'Payment Date & Time', group: FIELD_GROUPS.FINANCIAL, required: true, aliases: ['payment_date', 'transaction_date', 'paid_on', 'tx_date', 'txn_date', 'receipt_date', 'paid_at', 'payment_time', 'transaction_time'] },
    { key: 'startDate', label: 'Membership Start Date', group: FIELD_GROUPS.MEMBERSHIP, required: false, aliases: ['start_date', 'membership_start_date', 'from_date', 'valid_from'] },
    { key: 'expiryDate', label: 'Membership Expiry Date', group: FIELD_GROUPS.MEMBERSHIP, required: false, aliases: ['end_date', 'expiry_date', 'membership_expiry_date', 'valid_to', 'valid_until'] },
    { key: 'paymentMethod', label: 'Payment Method', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['payment_method', 'payment_type', 'mode', 'payment_mode', 'method', 'via'] },
    { key: 'staffName', label: 'Staff / Collected By', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['staff', 'staff_name', 'collected_by', 'employee', 'salesperson', 'user'] },
    { key: 'status', label: 'Payment Status', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['status', 'payment_status', 'txn_status'] },
    { key: 'sourceInvoiceNumber', label: 'Invoice Reference / No', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['invoice_no', 'invoice_number', 'invoice_ref', 'invoice_id', 'bill_no'] },
    { key: 'membershipRef', label: 'Membership / Plan Reference', group: FIELD_GROUPS.MEMBERSHIP, required: false, aliases: ['membership', 'membership_ref', 'membership_id', 'plan_name', 'plan', 'service'] },
    { key: 'branchName', label: 'Branch', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['branch', 'branch_name', 'center', 'outlet', 'location'] },
    { key: 'currency', label: 'Currency', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['currency', 'curr', 'currency_code'] },
    { key: 'refundedAmount', label: 'Refunded Amount', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['refund_amount', 'refunded_amount', 'refund'] },
    { key: 'description', label: 'Transaction Notes / Particulars', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['description', 'notes', 'remark', 'remarks', 'particulars', 'transaction_notes'] },
  ],
  INVOICES: [
    { key: 'sourceInvoiceId', label: 'Original Invoice ID', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['invoice_id', 'original_invoice_id', 'source_invoice_id', 'bill_id'] },
    { key: 'sourceInvoiceNumber', label: 'Original Invoice Number', group: FIELD_GROUPS.FINANCIAL, required: true, aliases: ['invoice_no', 'invoice_number', 'bill_no', 'bill_number', 'inv_no', 'voucher_no'] },
    { key: 'legacyMemberId', label: 'Member Reference / Source ID', group: FIELD_GROUPS.MEMBER, required: true, aliases: ['member_ref', 'member_id', 'source_member_id', 'customer_code', 'customer_id', 'client_id', 'reg_no'] },
    { key: 'memberName', label: 'Member Name (display/assist only)', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['member_name', 'customer_name', 'client_name', 'full_name', 'name'] },
    { key: 'biometricPin', label: 'Biometric PIN (Secondary ID)', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['biometric_pin', 'biometric_id', 'user_pin', 'pin'] },
    { key: 'phone', label: 'Member Phone', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['phone', 'mobile', 'mobile_no', 'contact_no'] },
    { key: 'email', label: 'Member Email', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['email', 'email_id'] },
    { key: 'invoiceDate', label: 'Invoice Date', group: FIELD_GROUPS.FINANCIAL, required: true, aliases: ['invoice_date', 'bill_date', 'date', 'issued_on', 'created_date'] },
    { key: 'dueDate', label: 'Due Date', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['due_date', 'payment_due_date', 'due_on'] },
    { key: 'description', label: 'Membership / Service Description', group: FIELD_GROUPS.MEMBERSHIP, required: false, aliases: ['description', 'service', 'plan_name', 'plan', 'item_description', 'particulars'] },
    { key: 'subtotal', label: 'Subtotal', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['subtotal', 'sub_total', 'gross_amount', 'base_amount', 'fee'] },
    { key: 'discountAmount', label: 'Discount Amount', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['discount', 'discount_amount', 'concession', 'waiver'] },
    { key: 'taxAmount', label: 'Tax Amount (GST/VAT)', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['tax', 'tax_amount', 'gst', 'gst_amount', 'vat'] },
    { key: 'totalAmount', label: 'Total Invoice Amount', group: FIELD_GROUPS.FINANCIAL, required: true, aliases: ['total_amount', 'total_fee', 'invoice_total', 'net_amount', 'total', 'grand_total'] },
    { key: 'paidAmount', label: 'Paid Amount', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['paid_amount', 'amount_received', 'received', 'amount_paid'] },
    { key: 'outstandingAmount', label: 'Outstanding Balance', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['outstanding_balance', 'balance', 'balance_due', 'outstanding', 'due_amount', 'pending_amount'] },
    { key: 'status', label: 'Invoice Status', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['status', 'invoice_status', 'payment_status'] },
    { key: 'paymentMethod', label: 'Payment Method', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['payment_method', 'payment_type', 'mode', 'payment_mode'] },
    { key: 'currency', label: 'Currency', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['currency', 'curr', 'currency_code'] },
    { key: 'branchName', label: 'Branch', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['branch', 'branch_name', 'center', 'outlet', 'location'] },
    { key: 'notes', label: 'Notes', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['notes', 'remarks', 'comments'] },
  ],
  REFUNDS: [
    { key: 'sourceRefundRef', label: 'Original Refund Reference', group: FIELD_GROUPS.FINANCIAL, required: true, aliases: ['refund_ref', 'refund_id', 'refund_no', 'credit_note_no', 'reference'] },
    { key: 'associatedPaymentRef', label: 'Associated Payment Reference', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['payment_ref', 'original_payment_ref', 'receipt_no', 'transaction_ref', 'payment_id', 'invoice_no'] },
    { key: 'sourceInvoiceNumber', label: 'Associated Invoice Number', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['invoice_no', 'invoice_number', 'invoice_ref'] },
    { key: 'legacyMemberId', label: 'Member Reference / Source ID', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['member_ref', 'member_id', 'customer_id', 'customer_code', 'client_id'] },
    { key: 'memberName', label: 'Member Name (display/assist only)', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['member_name', 'customer_name', 'name'] },
    { key: 'biometricPin', label: 'Biometric PIN (Secondary ID)', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['biometric_pin', 'user_pin', 'pin'] },
    { key: 'phone', label: 'Member Phone', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['phone', 'mobile', 'mobile_no'] },
    { key: 'refundAmount', label: 'Refund Amount', group: FIELD_GROUPS.FINANCIAL, required: true, aliases: ['refund_amount', 'refunded_amount', 'amount', 'credit_amount'] },
    { key: 'refundDate', label: 'Refund Date', group: FIELD_GROUPS.FINANCIAL, required: true, aliases: ['refund_date', 'date', 'refunded_on', 'tx_date'] },
    { key: 'refundReason', label: 'Refund Reason', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['refund_reason', 'reason', 'notes', 'remarks', 'description'] },
    { key: 'status', label: 'Refund Status', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['refund_status', 'status'] },
    { key: 'branchName', label: 'Branch', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['branch', 'branch_name', 'center', 'outlet'] },
    { key: 'currency', label: 'Currency', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['currency', 'curr'] },
  ],
  FINANCIAL_COMBINED: [
    { key: 'sourceInvoiceNumber', label: 'Original Invoice Number', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['invoice_no', 'invoice_number', 'bill_no', 'inv_no'] },
    { key: 'sourceInvoiceId', label: 'Original Invoice ID', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['invoice_id', 'original_invoice_id'] },
    { key: 'sourcePaymentId', label: 'Original Payment ID', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['payment_id', 'original_payment_id'] },
    { key: 'transactionRef', label: 'Original Payment / Receipt Ref', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['receipt_no', 'receipt_number', 'transaction_ref', 'payment_reference', 'tx_id', 'ref_no'] },
    { key: 'legacyMemberId', label: 'Member Reference / Source ID', group: FIELD_GROUPS.MEMBER, required: true, aliases: ['member_ref', 'member_id', 'source_member_id', 'customer_code', 'customer_id', 'client_id'] },
    { key: 'memberName', label: 'Member Name (display/assist only)', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['member_name', 'customer_name', 'client_name', 'full_name', 'name'] },
    { key: 'biometricPin', label: 'Biometric PIN (Secondary ID)', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['biometric_pin', 'user_pin', 'pin'] },
    { key: 'phone', label: 'Member Phone', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['phone', 'mobile', 'mobile_no', 'contact'] },
    { key: 'email', label: 'Member Email', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['email', 'email_id'] },
    { key: 'invoiceDate', label: 'Invoice Date', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['invoice_date', 'bill_date', 'issued_on'] },
    { key: 'dueDate', label: 'Due Date', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['due_date', 'payment_due_date'] },
    { key: 'paymentDate', label: 'Payment Date', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['payment_date', 'transaction_date', 'paid_on', 'receipt_date', 'date'] },
    { key: 'description', label: 'Membership / Service Description', group: FIELD_GROUPS.MEMBERSHIP, required: false, aliases: ['description', 'service', 'plan_name', 'plan', 'particulars'] },
    { key: 'subtotal', label: 'Subtotal', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['subtotal', 'sub_total', 'gross_amount', 'fee'] },
    { key: 'discountAmount', label: 'Discount Amount', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['discount', 'discount_amount', 'concession'] },
    { key: 'taxAmount', label: 'Tax Amount', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['tax', 'tax_amount', 'gst', 'gst_amount'] },
    { key: 'totalAmount', label: 'Total Invoice Amount', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['total_amount', 'total_fee', 'invoice_total', 'total'] },
    { key: 'paidAmount', label: 'Paid / Received Amount', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['paid_amount', 'amount_received', 'amount', 'received'] },
    { key: 'outstandingAmount', label: 'Outstanding Balance', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['outstanding_balance', 'balance', 'balance_due', 'outstanding', 'due_amount'] },
    { key: 'refundedAmount', label: 'Refunded Amount', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['refund_amount', 'refunded_amount', 'refund'] },
    { key: 'paymentMethod', label: 'Payment Method', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['payment_method', 'payment_type', 'mode', 'payment_mode'] },
    { key: 'status', label: 'Record Status', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['status', 'invoice_status', 'payment_status'] },
    { key: 'currency', label: 'Currency', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['currency', 'curr'] },
    { key: 'branchName', label: 'Branch', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['branch', 'branch_name', 'center', 'outlet'] },
    { key: 'notes', label: 'Notes', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['notes', 'remarks'] },
  ],
  ATTENDANCE: [
    { key: 'memberRef', label: 'Member Reference (PIN / ID / Phone)', group: FIELD_GROUPS.MEMBER, required: true, aliases: ['biometric_pin', 'user_pin', 'pin', 'member_id', 'customer_code', 'phone', 'member_ref'] },
    { key: 'eventTime', label: 'Attendance Timestamp', group: FIELD_GROUPS.BIOMETRIC, required: true, aliases: ['event_time', 'timestamp', 'punch_time', 'checkin_time', 'datetime', 'date_time', 'time'] },
    { key: 'eventDate', label: 'Attendance Date (if separate)', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['date', 'attendance_date', 'punch_date'] },
    { key: 'eventType', label: 'Direction (CHECK_IN / CHECK_OUT / UNKNOWN)', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['event_type', 'direction', 'in_out', 'punch_state', 'type', 'status'] },
    { key: 'verificationMethod', label: 'Verification Method', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['verification_method', 'verify_mode', 'mode', 'method'] },
    { key: 'deviceSerial', label: 'Device Serial Number', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['device_serial', 'serial_number', 'sn', 'device_id', 'terminal'] },
  ],
  TRAINERS: [
    { key: 'fullName', label: 'Trainer Name', group: FIELD_GROUPS.MEMBER, required: true, aliases: ['name', 'fullname', 'trainer_name', 'staff_name'] },
    { key: 'phone', label: 'Phone Number', group: FIELD_GROUPS.MEMBER, required: true, aliases: ['phone', 'mobile', 'mobile_no', 'contact'] },
    { key: 'email', label: 'Email Address', group: FIELD_GROUPS.MEMBER, required: true, aliases: ['email', 'email_id', 'mail'] },
    { key: 'biometricPin', label: 'Biometric PIN', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['biometric_pin', 'biometric_id', 'user_pin', 'pin'] },
    { key: 'employmentStatus', label: 'Employment Type', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['employment_status', 'type', 'contract_type'] },
  ],
  EMPLOYEES: [
    { key: 'fullName', label: 'Full Name', group: FIELD_GROUPS.MEMBER, required: true, aliases: ['name', 'fullname', 'full_name', 'employee_name', 'staff_name', 'emp_name'] },
    { key: 'legacyEmployeeId', label: 'Source Employee ID', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['employee_id', 'emp_id', 'staff_id', 'external_employee_id', 'legacy_id', 'emp_code', 'employee_code', 'staff_code', 'user_id'] },
    { key: 'phone', label: 'Phone Number', group: FIELD_GROUPS.MEMBER, required: true, aliases: ['phone', 'phone_number', 'mobile', 'mobile_no', 'mobile_number', 'contact', 'contact_no', 'whatsapp'] },
    { key: 'email', label: 'Email Address', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['email', 'email_id', 'email_address', 'mail'] },
    { key: 'gender', label: 'Gender', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['gender', 'sex'] },
    { key: 'dateOfBirth', label: 'Date of Birth', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['dob', 'date_of_birth', 'birth_date', 'birthday'] },
    { key: 'address', label: 'Residential Address', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['address', 'residential_address', 'street', 'location'] },
    { key: 'branchName', label: 'Branch', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['branch', 'branch_name', 'location_name', 'gym_branch', 'outlet'] },
    { key: 'department', label: 'Department', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['department', 'dept', 'team', 'division'] },
    { key: 'designation', label: 'Designation / Title', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['designation', 'role', 'title', 'position', 'job_title'] },
    { key: 'employeeRole', label: 'Employee Role', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['employee_role', 'staff_role', 'role_type', 'staff_type'] },
    { key: 'joiningDate', label: 'Joining Date', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['joining_date', 'join_date', 'doj', 'date_of_joining', 'hire_date'] },
    { key: 'employmentType', label: 'Employment Type', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['employment_type', 'emp_type', 'contract_type', 'work_type'] },
    { key: 'employmentStatus', label: 'Employment Status', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['employment_status', 'status', 'emp_status', 'active_status'] },
    { key: 'exitDate', label: 'Exit Date', group: FIELD_GROUPS.ORGANIZATION, required: false, aliases: ['exit_date', 'leaving_date', 'relieving_date', 'termination_date', 'end_date'] },
    { key: 'salary', label: 'Salary', group: FIELD_GROUPS.FINANCIAL, required: false, aliases: ['salary', 'monthly_salary', 'base_salary', 'ctc', 'pay', 'wage'] },
    { key: 'biometricPin', label: 'Biometric Machine PIN', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['biometric_pin', 'biometric_machine_pin', 'biometric_id', 'biometric_user_id', 'machine_pin', 'user_pin', 'enroll_id', 'enrollno', 'attendance_id', 'pin'] },
    { key: 'deviceSerial', label: 'Biometric Device Serial', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['device_serial', 'serial_number', 'sn', 'device_id'] },
    { key: 'deviceName', label: 'Biometric Device Name', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['biometric_device', 'device_name', 'terminal', 'machine_name'] },
  ],
  BIOMETRIC_MAPPINGS: [
    { key: 'biometricPin', label: 'Biometric PIN', group: FIELD_GROUPS.BIOMETRIC, required: true, aliases: ['biometric_pin', 'biometric_id', 'user_pin', 'pin', 'enroll_id', 'device_user_id'] },
    { key: 'fullName', label: 'Device User Name', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['name', 'device_name', 'user_name', 'fullname'] },
    { key: 'legacyMemberId', label: 'Member Reference ID', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['member_id', 'customer_code', 'member_ref', 'client_id'] },
    { key: 'phone', label: 'Phone Number', group: FIELD_GROUPS.MEMBER, required: false, aliases: ['phone', 'mobile_no', 'contact'] },
    { key: 'deviceSerial', label: 'Device Serial Number', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['device_serial', 'serial_number', 'sn'] },
    { key: 'faceStatus', label: 'Face Status', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['face_status', 'face'] },
    { key: 'fingerprintStatus', label: 'Fingerprint Status', group: FIELD_GROUPS.BIOMETRIC, required: false, aliases: ['fingerprint_status', 'fp_status', 'fingerprint'] },
  ],
};

const normalizeHeader = (h) =>
  String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const ALL_ALIAS_SET = new Set(
  Object.values(FIELD_DEFINITIONS)
    .flat()
    .flatMap((d) => [normalizeHeader(d.key), ...d.aliases])
    .filter(Boolean)
);

const isSafeTokenMatch = (norm, alias) => {
  if (!norm || !alias) return false;
  if (norm === alias) return true;
  if (norm.length < 4 || alias.length < 4) return false;
  const normTokens = norm.split('_').filter(Boolean);
  const aliasTokens = alias.split('_').filter(Boolean);
  const [shorter, longer] = normTokens.length <= aliasTokens.length ? [normTokens, aliasTokens] : [aliasTokens, normTokens];
  if (shorter.length === 0) return false;
  return shorter.every((tok) => tok.length >= 3 && longer.includes(tok));
};

const resolveCanonicalCategory = (category = 'MEMBERS') => {
  const clean = String(category || 'MEMBERS').toUpperCase();
  if (clean === 'ACTIVE_MEMBERS' || clean === 'ALL_MEMBERS') return 'MEMBERS';
  return clean;
};

const scoreHeaderCells = (cells = [], category = 'ALL') => {
  const nonEmpty = cells.map((c) => String(c || '').trim()).filter(Boolean);
  if (nonEmpty.length === 0) return { score: -100, exactMatches: 0, nonEmptyCount: 0 };

  const canonicalCategory = resolveCanonicalCategory(category);
  const targetDefs =
    canonicalCategory && canonicalCategory !== 'ALL' && FIELD_DEFINITIONS[canonicalCategory]
      ? FIELD_DEFINITIONS[canonicalCategory]
      : UNIVERSAL_MEMBER_FIELDS;

  let score = 0;
  let exactMatches = 0;

  if (nonEmpty.length === 1) {
    score -= 40;
  } else {
    score += Math.min(nonEmpty.length, 15) * 2;
  }

  for (const cell of nonEmpty) {
    const norm = normalizeHeader(cell);
    if (!norm) continue;
    if (/^\d+$/.test(norm) || /^\d{1,2}[-/][a-z0-9]{2,3}[-/]\d{2,4}$/i.test(cell)) {
      score -= 8;
      continue;
    }
    const matchedDef = targetDefs.find((d) => normalizeHeader(d.key) === norm || d.aliases.includes(norm));
    if (matchedDef || ALL_ALIAS_SET.has(norm)) {
      exactMatches += 1;
      score += 18;
    } else if (targetDefs.some((d) => d.aliases.some((a) => isSafeTokenMatch(norm, a)))) {
      score += 6;
    }
  }

  return { score, exactMatches, nonEmptyCount: nonEmpty.length };
};

const suggestColumnMappings = ({ category = 'MEMBERS', headers = [], sampleRows = [], scenario = 'SOFTWARE_ONLY' }) => {
  const canonicalCategory = resolveCanonicalCategory(category);
  const defs = FIELD_DEFINITIONS[canonicalCategory] || UNIVERSAL_MEMBER_FIELDS;
  const suggestions = {};
  const details = [];
  const usedTargets = new Set();

  const looksLikeTimestamp = (vals = []) =>
    vals.length > 0 &&
    vals.every((v) =>
      /\d{1,2}[-\s/][A-Za-z]{3,9}[-\s/]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}/.test(String(v || ''))
    );

  // Pass 1: exact / smart TXN matches across ALL headers so fuzzy matching never steals an exact target
  const matchByHeader = new Map();
  for (const rawHeader of headers) {
    const norm = normalizeHeader(rawHeader);
    const colSamples = sampleRows
      .slice(0, 5)
      .map((r) => (r && r[rawHeader] !== undefined ? String(r[rawHeader]).trim() : ''))
      .filter(Boolean);

    if (canonicalCategory === 'PAYMENTS' && ['txn', 'tx', 'transaction', 'txn_time', 'txn_datetime'].includes(norm)) {
      if (looksLikeTimestamp(colSamples) && !usedTargets.has('paymentDate')) {
        usedTargets.add('paymentDate');
        matchByHeader.set(rawHeader, { bestField: 'paymentDate', confidence: 'MEDIUM' });
        continue;
      }
      if (!usedTargets.has('transactionRef')) {
        usedTargets.add('transactionRef');
        matchByHeader.set(rawHeader, { bestField: 'transactionRef', confidence: 'MEDIUM' });
        continue;
      }
    }

    for (const def of defs) {
      if (usedTargets.has(def.key)) continue;
      const normKey = normalizeHeader(def.key);
      if (norm === normKey || def.aliases.includes(norm)) {
        usedTargets.add(def.key);
        matchByHeader.set(rawHeader, {
          bestField: def.key,
          confidence: norm === normKey || def.aliases[0] === norm ? 'HIGH' : 'MEDIUM',
        });
        break;
      }
    }
  }

  // Pass 2: fuzzy token matches only for remaining unmatched headers
  for (const rawHeader of headers) {
    const norm = normalizeHeader(rawHeader);
    let entry = matchByHeader.get(rawHeader) || { bestField: null, confidence: 'LOW' };

    if (!entry.bestField) {
      for (const def of defs) {
        if (usedTargets.has(def.key)) continue;
        if (def.aliases.some((a) => isSafeTokenMatch(norm, a))) {
          usedTargets.add(def.key);
          entry = { bestField: def.key, confidence: 'LOW' };
          break;
        }
      }
    }

    const bestField = entry.bestField;
    const confidence = entry.confidence;
    if (bestField) {
      suggestions[rawHeader] = bestField;
    } else {
      suggestions[rawHeader] = '__IGNORE__';
    }

    const samples = sampleRows
      .slice(0, 3)
      .map((r) => (r && r[rawHeader] !== undefined ? String(r[rawHeader]) : ''))
      .filter(Boolean);

    details.push({
      sourceColumn: rawHeader,
      suggestedField: suggestions[rawHeader],
      confidence: bestField ? confidence : 'NONE',
      requiresConfirmation: bestField ? confidence === 'LOW' : false,
      samples,
    });
  }

  const mappedValues = new Set(Object.values(suggestions).filter((v) => v && v !== '__IGNORE__' && v !== '__STAGED_METADATA__'));
  const hasNameField = mappedValues.has('fullName') || (mappedValues.has('firstName') && mappedValues.has('lastName')) || mappedValues.has('firstName');
  const hasFinancialMemberId = mappedValues.has('legacyMemberId') || mappedValues.has('biometricPin') || mappedValues.has('phone') || mappedValues.has('email');

  const missingRequired = defs
    .filter((d) => {
      if (d.key === 'fullName' && category === 'MEMBERS') return !hasNameField;
      if (d.key === 'biometricPin' && scenario === 'DEVICE_ONLY') return !mappedValues.has('biometricPin');
      if (d.key === 'legacyMemberId' && ['PAYMENTS', 'INVOICES', 'REFUNDS', 'FINANCIAL_COMBINED'].includes(category)) {
        return !hasFinancialMemberId;
      }
      return d.required && !mappedValues.has(d.key);
    })
    .map((d) => ({ key: d.key, label: d.label, group: d.group }));

  const missingOptional = defs
    .filter((d) => !d.required && !mappedValues.has(d.key))
    .map((d) => ({ key: d.key, label: d.label, group: d.group, note: d.optionalNote || '' }));

  return {
    category,
    scenario,
    mappings: suggestions,
    details,
    mappedCount: mappedValues.size,
    ignoredCount: Object.values(suggestions).filter((v) => v === '__IGNORE__').length,
    totalSourceColumns: headers.length,
    hasBiometricPinColumn: mappedValues.has('biometricPin'),
    hasCombinedMembershipColumns: mappedValues.has('planName') || mappedValues.has('startDate') || mappedValues.has('expiryDate'),
    missingRequired,
    missingOptional,
    availableFields: defs.map((d) => ({
      key: d.key,
      label: d.label,
      group: d.group || FIELD_GROUPS.MEMBER,
      required: Boolean(d.required),
    })),
  };
};

function detectFileCategory({ headers = [], fileName = '', fallbackCategory = 'MEMBERS' } = {}) {
  const normList = (Array.isArray(headers) ? headers : [])
    .map((h) => normalizeHeader(h))
    .filter(Boolean);
  const normSet = new Set(normList);

  const hasExact = (...terms) => terms.some((t) => normSet.has(normalizeHeader(t)));
  const hasPart = (...terms) =>
    terms.some((t) => {
      const nt = normalizeHeader(t);
      return nt && normList.some((h) => h === nt || h.includes(nt));
    });

  const hasMemberId = hasExact('member id', 'memberid', 'member code', 'member no', 'reg no', 'client id', 'customer id', 'id');
  const hasMemberName = hasExact('member name', 'membername', 'full name', 'client name', 'customer name', 'name');
  const hasPaymentId = hasExact('payment id', 'paymentid', 'receipt no', 'receipt number', 'receipt id', 'txn id', 'transaction id');
  const hasPaymentMode = hasExact('payment mode', 'payment method', 'pay mode', 'mode of payment', 'mode');
  const hasTxn = hasExact('txn', 'txn date', 'transaction date', 'payment date', 'paid date', 'payment datetime');
  const hasStartDate = hasExact('start date', 'startdate', 'from date', 'membership start', 'join date');
  const hasEndDate = hasExact('end date', 'enddate', 'expiry date', 'expiry', 'to date', 'valid till', 'valid upto', 'membership end');
  const hasPlanCol = hasExact('membership', 'plan', 'plan name', 'membership plan', 'package', 'package name', 'program');
  const hasEmpId = hasExact('employee id', 'emp id', 'staff id', 'employee code', 'emp code', 'staff code');
  const hasEmpMeta = hasExact('designation', 'department', 'salary', 'joining date', 'date of joining', 'employment status');
  const hasRefund = hasPart('refund id', 'refund amount', 'refund date', 'refund reason', 'refunded');
  const hasInvoice = hasExact('invoice id', 'invoice no', 'invoice number', 'bill no', 'bill number');
  const hasAttendance = hasExact('check in', 'checkin', 'in time', 'punch in', 'entry time', 'check out', 'checkout', 'out time', 'punch out', 'attendance date');
  const hasBiometric = hasExact('biometric pin', 'pin', 'enroll no', 'device user id', 'machine pin');
  const hasDevice = hasExact('device', 'device id', 'device name', 'device serial', 'serial number', 'serial no');
  const hasDuration = hasExact('duration', 'duration days', 'duration months', 'validity', 'tenure');

  // 1. Header-structure rules (authoritative — ignores misleading report titles like "Invoice Report")
  if (normList.length > 0) {
    if (hasBiometric && hasDevice && !hasMemberName && !hasEmpMeta) {
      return 'BIOMETRIC_MAPPINGS';
    }
    if (hasRefund) {
      return 'REFUNDS';
    }
    if (hasPaymentId || (hasPaymentMode && (hasTxn || hasExact('amount', 'paid amount')) && !hasExact('actual amt', 'discounted amt'))) {
      return 'PAYMENTS';
    }
    if (hasInvoice && !hasPaymentMode) {
      return 'INVOICES';
    }
    if (hasAttendance) {
      return 'ATTENDANCE';
    }
    if (hasPlanCol && hasStartDate && hasEndDate && !hasPaymentId && !hasPaymentMode) {
      return 'MEMBERSHIPS';
    }
    if (hasExact('plan name', 'package name') && hasDuration && hasExact('price', 'fee', 'amount', 'rate') && !hasMemberId && !hasStartDate) {
      return 'MEMBERSHIP_PLANS';
    }
    if (hasExact('specialization', 'specialty', 'certifications') && hasPart('trainer', 'coach') && !hasMemberId) {
      return 'TRAINERS';
    }
    if (hasEmpId || (hasEmpMeta && !hasMemberId && !hasPlanCol)) {
      return 'EMPLOYEES';
    }
    if ((hasMemberId || hasMemberName) && !(hasPlanCol && hasStartDate && hasEndDate) && !hasPaymentId) {
      return 'MEMBERS';
    }
  }

  // 2. Secondary filename hints when headers are ambiguous
  const name = String(fileName || '').toLowerCase();
  if (name) {
    if (/refund/.test(name)) return 'REFUNDS';
    if (/payment|receipt|collection|txn/.test(name)) return 'PAYMENTS';
    if (/invoice|bill/.test(name)) return 'INVOICES';
    if (/membership|subscription|renewal|package/.test(name)) return 'MEMBERSHIPS';
    if (/\bplan/.test(name)) return 'MEMBERSHIP_PLANS';
    if (/attend|punch|check[\s_-]?in/.test(name)) return 'ATTENDANCE';
    if (/biometric|device|pin[\s_-]?map/.test(name)) return 'BIOMETRIC_MAPPINGS';
    if (/trainer|coach/.test(name)) return 'TRAINERS';
    if (/employee|staff|\bhr\b|roster/.test(name)) return 'EMPLOYEES';
    if (/active[\s_-]?member/.test(name)) return 'ACTIVE_MEMBERS';
    if (/all[\s_-]?member/.test(name)) return 'ALL_MEMBERS';
    if (/member|client|customer/.test(name)) return 'MEMBERS';
  }

  return fallbackCategory || 'MEMBERS';
}

module.exports = {
  FIELD_GROUPS,
  UNIVERSAL_MEMBER_FIELDS,
  FIELD_DEFINITIONS,
  suggestColumnMappings,
  detectFileCategory,
  normalizeHeader,
  scoreHeaderCells,
};
