/**
 * Deterministic, Offline Intelligent Column Mapping Engine for GymOS Migration Center.
 * Never sends sensitive member data to external AI services.
 */

const FIELD_DEFINITIONS = {
  MEMBERS: [
    { key: 'fullName', label: 'Full Name', required: true, aliases: ['name', 'fullname', 'full_name', 'customer_name', 'member_name', 'client_name', 'first_name'] },
    { key: 'phone', label: 'Phone Number', required: false, aliases: ['phone', 'mobile', 'mobile_no', 'phone_number', 'contact', 'contact_no', 'whatsapp', 'cell'] },
    { key: 'email', label: 'Email Address', required: false, aliases: ['email', 'email_id', 'email_address', 'e-mail', 'mail'] },
    { key: 'biometricPin', label: 'Biometric ID / PIN', required: false, aliases: ['biometric_pin', 'biometric_id', 'user_pin', 'pin', 'device_pin', 'device_user_id', 'enroll_id', 'enrollno'] },
    { key: 'legacyMemberId', label: 'Legacy Member ID', required: false, aliases: ['legacy_member_id', 'customer_code', 'member_code', 'old_id', 'member_id', 'client_id', 'reg_no', 'card_no'] },
    { key: 'gender', label: 'Gender', required: false, aliases: ['gender', 'sex'] },
    { key: 'dateOfBirth', label: 'Date of Birth', required: false, aliases: ['dob', 'date_of_birth', 'birth_date', 'birthday'] },
    { key: 'joiningDate', label: 'Joining Date', required: false, aliases: ['join_date', 'joining_date', 'doj', 'registration_date', 'created_at', 'start_date'] },
    { key: 'address', label: 'Address', required: false, aliases: ['address', 'street', 'location', 'residence', 'city'] },
    { key: 'emergencyContact', label: 'Emergency Contact', required: false, aliases: ['emergency_contact', 'emergency_phone', 'ice_contact'] },
    { key: 'status', label: 'Member Status', required: false, aliases: ['status', 'member_status', 'active_status'] },
  ],
  MEMBERSHIPS: [
    { key: 'memberRef', label: 'Member Reference (ID / Phone / PIN)', required: true, aliases: ['member_ref', 'member_id', 'customer_code', 'phone', 'mobile_no', 'biometric_pin', 'user_pin', 'client_id'] },
    { key: 'planName', label: 'Membership Plan', required: true, aliases: ['plan_name', 'plan', 'package', 'membership_plan', 'package_name', 'tier'] },
    { key: 'startDate', label: 'Start Date', required: true, aliases: ['start_date', 'from_date', 'valid_from', 'activation_date', 'join_date'] },
    { key: 'expiryDate', label: 'Expiry Date', required: true, aliases: ['expiry_date', 'valid_upto', 'valid_till', 'end_date', 'to_date', 'expire_on'] },
    { key: 'status', label: 'Membership Status', required: false, aliases: ['status', 'membership_status'] },
    { key: 'amount', label: 'Plan Amount', required: false, aliases: ['amount', 'fee', 'fees', 'price', 'final_amount', 'total_amount'] },
    { key: 'discountAmount', label: 'Discount Amount', required: false, aliases: ['discount', 'discount_amount', 'disc'] },
    { key: 'paidAmount', label: 'Paid Amount', required: false, aliases: ['paid_amount', 'paid', 'received'] },
    { key: 'outstandingAmount', label: 'Outstanding Balance', required: false, aliases: ['balance_due', 'outstanding', 'outstanding_amount', 'due', 'balance'] },
  ],
  PAYMENTS: [
    { key: 'memberRef', label: 'Member Reference (ID / Phone / PIN)', required: true, aliases: ['member_ref', 'member_id', 'customer_code', 'phone', 'mobile_no', 'biometric_pin', 'user_pin', 'client_id'] },
    { key: 'amount', label: 'Payment Amount', required: true, aliases: ['paid_amount', 'amount', 'payment_amount', 'total', 'net_amount', 'received'] },
    { key: 'paymentDate', label: 'Payment Date', required: true, aliases: ['payment_date', 'date', 'paid_on', 'tx_date', 'receipt_date'] },
    { key: 'paymentMethod', label: 'Payment Method', required: false, aliases: ['payment_method', 'mode', 'payment_mode', 'method', 'via'] },
    { key: 'transactionRef', label: 'Legacy Transaction / Receipt Ref', required: false, aliases: ['transaction_ref', 'receipt_no', 'invoice_no', 'tx_id', 'reference', 'ref_no'] },
    { key: 'status', label: 'Payment Status', required: false, aliases: ['status', 'payment_status'] },
    { key: 'refundedAmount', label: 'Refunded Amount', required: false, aliases: ['refund_amount', 'refunded_amount', 'refund'] },
    { key: 'outstandingAmount', label: 'Outstanding Balance', required: false, aliases: ['balance_due', 'outstanding', 'due_amount'] },
    { key: 'description', label: 'Description', required: false, aliases: ['description', 'notes', 'remarks', 'particulars'] },
  ],
  ATTENDANCE: [
    { key: 'memberRef', label: 'Member Reference (PIN / ID / Phone)', required: true, aliases: ['biometric_pin', 'user_pin', 'pin', 'member_id', 'customer_code', 'phone', 'member_ref'] },
    { key: 'eventTime', label: 'Attendance Timestamp', required: true, aliases: ['event_time', 'timestamp', 'punch_time', 'checkin_time', 'datetime', 'date_time', 'time'] },
    { key: 'eventDate', label: 'Attendance Date (if separate)', required: false, aliases: ['date', 'attendance_date', 'punch_date'] },
    { key: 'eventType', label: 'Direction (CHECK_IN / CHECK_OUT / UNKNOWN)', required: false, aliases: ['event_type', 'direction', 'in_out', 'punch_state', 'type', 'status'] },
    { key: 'verificationMethod', label: 'Verification Method', required: false, aliases: ['verification_method', 'verify_mode', 'mode', 'method'] },
    { key: 'deviceSerial', label: 'Device Serial Number', required: false, aliases: ['device_serial', 'serial_number', 'sn', 'device_id', 'terminal'] },
  ],
  TRAINERS: [
    { key: 'fullName', label: 'Trainer Name', required: true, aliases: ['name', 'fullname', 'trainer_name', 'staff_name'] },
    { key: 'phone', label: 'Phone Number', required: true, aliases: ['phone', 'mobile', 'mobile_no', 'contact'] },
    { key: 'email', label: 'Email Address', required: true, aliases: ['email', 'email_id', 'mail'] },
    { key: 'biometricPin', label: 'Biometric ID / PIN', required: false, aliases: ['biometric_pin', 'biometric_id', 'user_pin', 'pin'] },
    { key: 'employmentStatus', label: 'Employment Type', required: false, aliases: ['employment_status', 'type', 'contract_type'] },
  ],
  EMPLOYEES: [
    { key: 'fullName', label: 'Employee Name', required: true, aliases: ['name', 'fullname', 'employee_name', 'staff_name'] },
    { key: 'phone', label: 'Phone Number', required: true, aliases: ['phone', 'mobile', 'mobile_no', 'contact'] },
    { key: 'email', label: 'Email Address', required: false, aliases: ['email', 'email_id', 'mail'] },
    { key: 'department', label: 'Department', required: true, aliases: ['department', 'dept'] },
    { key: 'designation', label: 'Designation / Role', required: true, aliases: ['designation', 'role', 'title', 'position'] },
    { key: 'biometricPin', label: 'Biometric ID / PIN', required: false, aliases: ['biometric_pin', 'biometric_id', 'user_pin', 'pin'] },
    { key: 'legacyEmployeeId', label: 'Legacy Employee ID', required: false, aliases: ['employee_id', 'emp_id', 'staff_id', 'legacy_id'] },
    { key: 'joiningDate', label: 'Joining Date', required: false, aliases: ['joining_date', 'join_date', 'doj'] },
  ],
  BIOMETRIC_MAPPINGS: [
    { key: 'biometricPin', label: 'Biometric ID / PIN', required: true, aliases: ['biometric_pin', 'biometric_id', 'user_pin', 'pin', 'enroll_id'] },
    { key: 'fullName', label: 'Device User Name', required: false, aliases: ['name', 'device_name', 'user_name', 'fullname'] },
    { key: 'memberRef', label: 'Member Reference (ID / Phone)', required: false, aliases: ['member_id', 'customer_code', 'phone', 'mobile_no', 'member_ref'] },
    { key: 'deviceSerial', label: 'Device Serial Number', required: false, aliases: ['device_serial', 'serial_number', 'sn'] },
    { key: 'faceStatus', label: 'Face Status', required: false, aliases: ['face_status', 'face'] },
    { key: 'fingerprintStatus', label: 'Fingerprint Status', required: false, aliases: ['fingerprint_status', 'fp_status', 'fingerprint'] },
  ],
};

const normalizeHeader = (h) =>
  String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const suggestColumnMappings = ({ category, headers = [], sampleRows = [] }) => {
  const defs = FIELD_DEFINITIONS[category] || [];
  const suggestions = {};
  const details = [];
  const usedTargets = new Set();

  for (const rawHeader of headers) {
    const norm = normalizeHeader(rawHeader);
    let bestField = null;
    let confidence = 'LOW';

    for (const def of defs) {
      if (usedTargets.has(def.key)) continue;
      const normKey = normalizeHeader(def.key);
      if (norm === normKey || def.aliases.includes(norm)) {
        bestField = def.key;
        confidence = norm === normKey || def.aliases[0] === norm ? 'HIGH' : 'MEDIUM';
        break;
      }
      if (def.aliases.some((a) => norm.includes(a) || a.includes(norm))) {
        bestField = def.key;
        confidence = 'LOW';
      }
    }

    if (bestField) {
      usedTargets.add(bestField);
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

  const missingRequired = defs
    .filter((d) => d.required && !Object.values(suggestions).includes(d.key))
    .map((d) => ({ key: d.key, label: d.label }));

  return {
    category,
    mappings: suggestions,
    details,
    missingRequired,
    availableFields: defs.map((d) => ({ key: d.key, label: d.label, required: d.required })),
  };
};

module.exports = {
  FIELD_DEFINITIONS,
  suggestColumnMappings,
  normalizeHeader,
};
