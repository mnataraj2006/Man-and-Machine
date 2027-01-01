const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const Branch = require('../models/Branch');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceLog = require('../models/BiometricDeviceLog');
const Attendance = require('../models/Attendance');
const ClientSequence = require('../models/ClientSequence');
const { assertAdminBranchAccess, getDeviceConnectivityInfo } = require('./biometricDeviceService');
const {
  getTenantId,
  getTenantFilter,
  assertSameTenant,
  assertBranchBelongsToTenant,
} = require('../utils/tenantContext');
const { processTrainerPhotoBuffer, UPLOAD_ROOT } = require('./trainerPhotoService');

const EMPLOYEE_UPLOAD_DIR = path.join(UPLOAD_ROOT, 'employees');

const ensureEmployeeUploadDir = () => {
  if (!fs.existsSync(EMPLOYEE_UPLOAD_DIR)) {
    fs.mkdirSync(EMPLOYEE_UPLOAD_DIR, { recursive: true });
  }
};

const saveEmployeePhoto = async (employeeKey, buffer, tenantId = null) => {
  const processed = await processTrainerPhotoBuffer(buffer);
  ensureEmployeeUploadDir();
  const safeId = String(employeeKey || 'emp').replace(/[^a-zA-Z0-9_-]/g, '');
  const randomSuffix = crypto.randomBytes(6).toString('hex');
  const fileName = `employee-${safeId}-${Date.now()}-${randomSuffix}.webp`;
  const targetPath = path.resolve(EMPLOYEE_UPLOAD_DIR, fileName);
  if (!targetPath.startsWith(EMPLOYEE_UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid storage path resolved.');
  }
  const { getActiveTenantContext } = require('../utils/tenantContext');
  const effectiveTenantId = tenantId || getActiveTenantContext()?.tenantId || null;
  const tenantStorageService = require('./tenantStorageService');
  const reservedBytes = processed.buffer.length;
  if (effectiveTenantId) {
    await tenantStorageService.reserveTenantStorageBytes(effectiveTenantId, reservedBytes);
  }
  try {
    await fs.promises.writeFile(targetPath, processed.buffer);
  } catch (writeErr) {
    if (effectiveTenantId) {
      await tenantStorageService.releaseTenantStorageBytes(effectiveTenantId, reservedBytes).catch(() => {});
    }
    throw writeErr;
  }
  return `/uploads/employees/${fileName}`;
};

const deleteEmployeePhotoIfLocal = async (photoUrl, tenantId = null) => {
  if (!photoUrl || typeof photoUrl !== 'string' || !photoUrl.startsWith('/uploads/employees/')) return;
  const safeName = path.basename(photoUrl.trim());
  const targetPath = path.resolve(EMPLOYEE_UPLOAD_DIR, safeName);
  if (!targetPath.startsWith(EMPLOYEE_UPLOAD_DIR + path.sep)) return;
  try {
    let freedBytes = 0;
    try {
      const stat = await fs.promises.stat(targetPath);
      freedBytes = stat.size || 0;
    } catch { /* ignore */ }
    await fs.promises.unlink(targetPath);
    if (freedBytes > 0) {
      const { getActiveTenantContext } = require('../utils/tenantContext');
      const effectiveTenantId = tenantId || getActiveTenantContext()?.tenantId || null;
      if (effectiveTenantId) {
        const tenantStorageService = require('./tenantStorageService');
        await tenantStorageService.releaseTenantStorageBytes(effectiveTenantId, freedBytes).catch(() => {});
      }
    }
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.warn(`Failed to delete employee photo (${safeName}):`, err.message);
    }
  }
};

const resolveScopedBranchFilter = async (requestedBranchId, adminUser) => {
  const adminBranch = adminUser?.branchId?._id || adminUser?.branchId;
  if (adminBranch) {
    if (requestedBranchId && requestedBranchId !== 'ALL' && String(requestedBranchId) !== String(adminBranch)) {
      const err = new Error('Access denied: you can only access employees in your assigned branch.');
      err.statusCode = 403;
      throw err;
    }
    return new mongoose.Types.ObjectId(adminBranch);
  }
  if (requestedBranchId && requestedBranchId !== 'ALL' && mongoose.Types.ObjectId.isValid(requestedBranchId)) {
    if (getTenantId(adminUser)) {
      await assertBranchBelongsToTenant(requestedBranchId, adminUser);
    }
    return new mongoose.Types.ObjectId(requestedBranchId);
  }
  return null;
};

const validateBiometricIdFormat = (bioId, device = null) => {
  const clean = String(bioId || '').trim();
  if (!clean) return '';

  // Always preserve leading zeros and store as string; never cast to Number
  const { findSupportedModel } = require('./biometricAdapters/deviceCatalog');
  const modelMeta = device ? findSupportedModel(device.manufacturer, device.model) : null;
  const constraints = modelMeta?.pinConstraints || null;

  if (constraints) {
    if (constraints.reservedPins && constraints.reservedPins.includes(clean)) {
      const err = new Error(`Biometric PIN "${clean}" is reserved on ${device.model || 'this device'} and cannot be assigned.`);
      err.statusCode = 400;
      throw err;
    }
    const minLen = constraints.minPinLength || 1;
    const maxLen = constraints.maxPinLength || 32;
    if (clean.length < minLen || clean.length > maxLen) {
      const err = new Error(
        `Biometric PIN must be ${minLen}–${maxLen} characters for ${device.deviceName || device.model || 'this device'}.`
      );
      err.statusCode = 400;
      throw err;
    }
    if (constraints.pinFormat === 'NUMERIC_ONLY' && !constraints.allowAlphanumeric) {
      if (!/^\d+$/.test(clean)) {
        const err = new Error(
          `Biometric PIN for ${device.deviceName || device.model || 'this device'} must contain digits only (leading zeros preserved).`
        );
        err.statusCode = 400;
        throw err;
      }
      return clean;
    }
  }

  if (!/^[A-Za-z0-9_-]{1,32}$/.test(clean)) {
    const err = new Error('Biometric User ID must be 1–32 alphanumeric characters (letters, numbers, _ or -).');
    err.statusCode = 400;
    throw err;
  }
  return clean;
};

const VALID_EMPLOYMENT_TYPES = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY', 'INTERN', 'OTHER'];
const VALID_EMPLOYMENT_STATUSES = ['ACTIVE', 'SUSPENDED', 'INACTIVE', 'ON_LEAVE', 'RESIGNED', 'TERMINATED'];
const INACTIVE_LIKE_STATUSES = ['SUSPENDED', 'INACTIVE', 'RESIGNED', 'TERMINATED'];

const validateEmployeeFields = (payload = {}, { isEdit = false } = {}) => {
  const errors = [];
  if (payload.fullName !== undefined) {
    const fn = String(payload.fullName || '').trim();
    if (!fn || fn.length < 2) errors.push('Full name must be at least 2 characters.');
    if (fn.length > 100) errors.push('Full name cannot exceed 100 characters.');
  } else if (!isEdit) {
    errors.push('Full name is required.');
  }

  if (payload.phone !== undefined && String(payload.phone || '').trim()) {
    const ph = String(payload.phone).trim();
    const digits = ph.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15 || !/^[+\d\s()-]{7,25}$/.test(ph)) {
      errors.push('Please enter a valid phone number (7–15 digits).');
    }
  }

  if (payload.email !== undefined && String(payload.email || '').trim()) {
    const em = String(payload.email).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
      errors.push('Please enter a valid email address.');
    }
  }

  if (payload.dateOfBirth) {
    const dob = new Date(payload.dateOfBirth);
    if (Number.isNaN(dob.getTime())) {
      errors.push('Invalid date of birth.');
    } else if (dob > new Date()) {
      errors.push('Date of birth cannot be in the future.');
    }
  }

  const joining = payload.joiningDate ? new Date(payload.joiningDate) : null;
  const exit = payload.exitDate ? new Date(payload.exitDate) : null;
  if (joining && Number.isNaN(joining.getTime())) {
    errors.push('Invalid joining date.');
  }
  if (exit && Number.isNaN(exit.getTime())) {
    errors.push('Invalid exit date.');
  }
  if (joining && exit && !Number.isNaN(joining.getTime()) && !Number.isNaN(exit.getTime()) && exit < joining) {
    errors.push('Exit date cannot be earlier than joining date.');
  }

  if (payload.employmentType !== undefined && payload.employmentType !== '') {
    if (!VALID_EMPLOYMENT_TYPES.includes(payload.employmentType)) {
      errors.push('Invalid employment type.');
    }
  }
  if (payload.employmentStatus !== undefined && payload.employmentStatus !== '') {
    if (!VALID_EMPLOYMENT_STATUSES.includes(payload.employmentStatus)) {
      errors.push('Invalid employment status.');
    }
  }

  if (errors.length > 0) {
    const err = new Error(errors[0]);
    err.statusCode = 400;
    err.validationErrors = errors;
    throw err;
  }
};

const assertNoEmployeeBiometricConflict = async ({
  deviceId,
  biometricUserId,
  excludeEmployeeId = null,
}) => {
  if (!deviceId || !biometricUserId) return;

  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const [conflictEmployee, conflictMapping, conflictEnrollment] = await Promise.all([
    Employee.findOne({
      $or: [{ assignedDeviceId: deviceId }, { assignedDeviceIds: deviceId }],
      biometricUserId,
      employmentStatus: { $in: ['ACTIVE', 'ON_LEAVE'] },
      ...(excludeEmployeeId ? { _id: { $ne: excludeEmployeeId } } : {}),
    })
      .select('employeeId fullName')
      .lean(),
    BiometricUserMapping.findOne({
      deviceId,
      biometricUserId,
      status: 'ACTIVE',
      ...(excludeEmployeeId ? { employeeId: { $ne: excludeEmployeeId } } : {}),
    })
      .populate('clientProfileId', 'clientId name')
      .populate('employeeId', 'employeeId fullName')
      .lean(),
    BiometricEnrollment.findOne({
      assignedDeviceId: deviceId,
      biometricUserId,
      status: { $nin: ['REJECTED', 'REVOKED', 'FAILED', 'CANCELLED'] },
      ...(excludeEmployeeId ? { employeeId: { $ne: excludeEmployeeId } } : {}),
    })
      .populate('clientProfileId', 'clientId name')
      .populate('employeeId', 'employeeId fullName')
      .lean(),
  ]);

  if (conflictEmployee) {
    const err = new Error(
      `Biometric PIN "${biometricUserId}" is already assigned to active employee ${conflictEmployee.fullName} (${conflictEmployee.employeeId}) on this device. Choose a different PIN or unlink the existing assignment first.`
    );
    err.statusCode = 409;
    throw err;
  }

  if (conflictMapping) {
    if (conflictMapping.subjectType === 'CLIENT' && conflictMapping.clientProfileId) {
      const err = new Error(
        `Biometric PIN "${biometricUserId}" is already assigned to gym member ${conflictMapping.clientProfileId.name} (${conflictMapping.clientProfileId.clientId}) on this device. Member and employee PINs cannot collide.`
      );
      err.statusCode = 409;
      throw err;
    }
    if (conflictMapping.employeeId) {
      const err = new Error(
        `Biometric PIN "${biometricUserId}" is already mapped to employee ${conflictMapping.employeeId.fullName} (${conflictMapping.employeeId.employeeId}) on this device. Choose a different PIN.`
      );
      err.statusCode = 409;
      throw err;
    }
    const err = new Error(
      `Biometric PIN "${biometricUserId}" is already in use on this device. Choose an unused PIN.`
    );
    err.statusCode = 409;
    throw err;
  }

  if (conflictEnrollment) {
    if (conflictEnrollment.clientProfileId) {
      const err = new Error(
        `Biometric PIN "${biometricUserId}" is reserved by member ${conflictEnrollment.clientProfileId.name} (${conflictEnrollment.clientProfileId.clientId}) on this device.`
      );
      err.statusCode = 409;
      throw err;
    }
    if (conflictEnrollment.employeeId) {
      const err = new Error(
        `Biometric PIN "${biometricUserId}" is reserved by employee ${conflictEnrollment.employeeId.fullName} (${conflictEnrollment.employeeId.employeeId}) on this device.`
      );
      err.statusCode = 409;
      throw err;
    }
  }
};

const normalizeDeviceIdList = (assignedDeviceIds, assignedDeviceId) => {
  const list = [];
  if (Array.isArray(assignedDeviceIds)) {
    for (const id of assignedDeviceIds) {
      if (id && mongoose.Types.ObjectId.isValid(id) && !list.includes(String(id))) {
        list.push(String(id));
      }
    }
  } else if (typeof assignedDeviceIds === 'string' && assignedDeviceIds.trim()) {
    for (const part of assignedDeviceIds.split(',')) {
      const id = part.trim();
      if (id && mongoose.Types.ObjectId.isValid(id) && !list.includes(id)) {
        list.push(id);
      }
    }
  }
  if (assignedDeviceId && mongoose.Types.ObjectId.isValid(assignedDeviceId)) {
    const primary = String(assignedDeviceId);
    if (!list.includes(primary)) list.unshift(primary);
  }
  return list;
};

const syncEmployeeBiometricMapping = async ({
  employee,
  deviceId,
  deviceIds = [],
  biometricUserId,
  biometricConfigMode = null,
  biometricConsentGiven = false,
  requestedStatus,
  biometricError = '',
  adminUser = null,
}) => {
  const normalizedDeviceIds = normalizeDeviceIdList(deviceIds, deviceId);
  const primaryDeviceId = normalizedDeviceIds[0] || null;
  const mode = ['CONFIGURE_LATER', 'CREATE_NEW', 'LINK_EXISTING'].includes(biometricConfigMode)
    ? biometricConfigMode
    : null;

  if (mode === 'CONFIGURE_LATER') {
    await BiometricUserMapping.updateMany(
      { employeeId: employee._id, status: 'ACTIVE' },
      { $set: { status: 'INACTIVE' } }
    );
    employee.biometricConfigMode = 'CONFIGURE_LATER';
    employee.biometricUserId = '';
    employee.assignedDeviceId = null;
    employee.assignedDeviceIds = [];
    employee.biometricEnrollmentStatus = 'NOT_LINKED';
    employee.biometricError = '';
    employee.biometricLinkedAt = null;
    return { employee, warning: '' };
  }

  let primaryDevice = null;
  if (primaryDeviceId) {
    primaryDevice = await BiometricDevice.findById(primaryDeviceId);
    if (!primaryDevice || primaryDevice.isDeleted || primaryDevice.status === 'DELETED') {
      const err = new Error('Selected biometric device not found.');
      err.statusCode = 404;
      throw err;
    }
    assertSameTenant(adminUser, primaryDevice.tenantId, 'Biometric device');
    assertAdminBranchAccess(adminUser, primaryDevice.branchId);
    if (String(primaryDevice.branchId) !== String(employee.branchId)) {
      const err = new Error('Branch mismatch: assigned biometric device belongs to a different branch than the employee.');
      err.statusCode = 409;
      throw err;
    }
  }

  // Validate all additional devices belong to same tenant/branch
  const resolvedDevices = [];
  for (const dId of normalizedDeviceIds) {
    const dev = dId === String(primaryDevice?._id)
      ? primaryDevice
      : await BiometricDevice.findById(dId);
    if (!dev || dev.isDeleted || dev.status === 'DELETED') {
      const err = new Error('One of the selected biometric devices was not found.');
      err.statusCode = 404;
      throw err;
    }
    assertSameTenant(adminUser, dev.tenantId, 'Biometric device');
    assertAdminBranchAccess(adminUser, dev.branchId);
    if (String(dev.branchId) !== String(employee.branchId)) {
      const err = new Error(`Branch mismatch: device "${dev.deviceName}" belongs to a different branch than the employee.`);
      err.statusCode = 409;
      throw err;
    }
    resolvedDevices.push(dev);
  }

  let cleanBioId = validateBiometricIdFormat(biometricUserId, primaryDevice);

  if (mode === 'CREATE_NEW' && !primaryDevice) {
    const err = new Error('Please select at least one biometric device to register the employee.');
    err.statusCode = 400;
    throw err;
  }
  if (mode === 'LINK_EXISTING' && (!primaryDevice || !cleanBioId)) {
    const err = new Error('Please select a biometric device and enter the existing machine PIN.');
    err.statusCode = 400;
    throw err;
  }
  if (cleanBioId && !primaryDevice) {
    const err = new Error('Assigned Biometric Device is required when setting a Biometric User ID.');
    err.statusCode = 400;
    throw err;
  }

  // If CREATE_NEW without manual PIN, allocate a unique device PIN safely
  if (mode === 'CREATE_NEW' && primaryDevice && !cleanBioId) {
    const { allocateUniqueBiometricPin } = require('./biometricEnrollmentService');
    cleanBioId = await allocateUniqueBiometricPin(primaryDevice._id);
  }

  // Check conflicts across all selected devices BEFORE mutating mappings
  if (cleanBioId && resolvedDevices.length > 0 && !INACTIVE_LIKE_STATUSES.includes(employee.employmentStatus)) {
    for (const dev of resolvedDevices) {
      await assertNoEmployeeBiometricConflict({
        deviceId: dev._id,
        biometricUserId: cleanBioId,
        excludeEmployeeId: employee._id,
      });
    }
  }

  // Deactivate any previous active mapping owned by this employee not in the new device/PIN set
  await BiometricUserMapping.updateMany(
    {
      employeeId: employee._id,
      status: 'ACTIVE',
      $or: [
        { deviceId: { $nin: resolvedDevices.map((d) => d._id) } },
        { biometricUserId: { $ne: cleanBioId } },
      ],
    },
    { $set: { status: 'INACTIVE' } }
  );

  if (!cleanBioId || resolvedDevices.length === 0) {
    employee.biometricConfigMode = mode || 'CONFIGURE_LATER';
    employee.biometricUserId = '';
    employee.assignedDeviceId = primaryDevice?._id || null;
    employee.assignedDeviceIds = resolvedDevices.map((d) => d._id);
    employee.biometricEnrollmentStatus = requestedStatus === 'ERROR' ? 'ERROR' : 'NOT_LINKED';
    employee.biometricError = requestedStatus === 'ERROR' ? String(biometricError || '').trim() : '';
    employee.biometricLinkedAt = null;
    return { employee, warning: '' };
  }

  // Record biometric consent if granted
  if (biometricConsentGiven && !employee.biometricConsentGranted) {
    const BiometricConsent = require('../models/BiometricConsent');
    const consent = await BiometricConsent.create({
      tenantId: employee.tenantId || getTenantId(adminUser) || null,
      subjectType: 'EMPLOYEE',
      employeeId: employee._id,
      branchId: employee.branchId,
      consentGiven: true,
      consentVersion: 'v1.0',
      purpose: 'Employee attendance verification and access control via branch biometric terminal.',
      consentedAt: new Date(),
      status: 'GRANTED',
    });
    employee.biometricConsentId = consent._id;
    employee.biometricConsentGranted = true;
  }

  if (mode) {
    employee.biometricConfigMode = mode;
  }

  if (!INACTIVE_LIKE_STATUSES.includes(employee.employmentStatus)) {
    for (const dev of resolvedDevices) {
      await BiometricUserMapping.findOneAndUpdate(
        { deviceId: dev._id, biometricUserId: cleanBioId },
        {
          tenantId: employee.tenantId || dev.tenantId || null,
          biometricUserId: cleanBioId,
          subjectType: 'EMPLOYEE',
          employeeId: employee._id,
          clientProfileId: null,
          userId: null,
          deviceId: dev._id,
          branchId: dev.branchId,
          status: 'ACTIVE',
        },
        { upsert: true, new: true }
      );

      await BiometricDeviceLog.create({
        tenantId: employee.tenantId || dev.tenantId || null,
        deviceId: dev._id,
        branchId: dev.branchId,
        category: 'USER_SYNC',
        status: 'INFO',
        action: mode === 'LINK_EXISTING' ? 'EMPLOYEE_BIOMETRIC_LINKED' : 'EMPLOYEE_BIOMETRIC_MAPPED',
        message: `${mode === 'LINK_EXISTING' ? 'Linked existing' : 'Mapped'} Employee ${employee.fullName} (${employee.employeeId}) to Biometric PIN "${cleanBioId}" on ${dev.deviceName}.`,
        actorUserId: adminUser?._id || null,
      });
    }
  }

  employee.biometricUserId = cleanBioId;
  employee.assignedDeviceId = primaryDevice._id;
  employee.assignedDeviceIds = resolvedDevices.map((d) => d._id);
  employee.biometricLinkedAt = employee.biometricLinkedAt || new Date();

  let warning = '';

  if (mode === 'CREATE_NEW' && !INACTIVE_LIKE_STATUSES.includes(employee.employmentStatus)) {
    // Queue real GymOS Connect / ADMS device user registration via biometricEnrollmentService
    try {
      const { startStaffBiometricEnrollment } = require('./biometricEnrollmentService');
      await startStaffBiometricEnrollment(
        {
          subjectType: 'EMPLOYEE',
          subjectId: employee._id,
          deviceId: primaryDevice._id,
          biometricUserId: cleanBioId,
        },
        adminUser
      );
      employee.biometricEnrollmentStatus = 'PENDING_VERIFICATION';
      employee.biometricError = '';

      // Queue sync jobs for any additional selected devices
      if (resolvedDevices.length > 1) {
        const BiometricEnrollment = require('../models/BiometricEnrollment');
        const biometricDeviceSyncService = require('./biometricDeviceSyncService');
        const enrollment = await BiometricEnrollment.findOne({
          subjectType: 'EMPLOYEE',
          employeeId: employee._id,
        });
        for (const extraDev of resolvedDevices.slice(1)) {
          if (enrollment) {
            await biometricDeviceSyncService.syncEnrollmentDeviceUser({
              enrollment,
              device: extraDev,
              subject: { _id: employee._id, name: employee.fullName },
              adminUser,
            }).catch((err) => {
              console.warn(`Extra device sync queue failed for ${extraDev.deviceName}:`, err.message);
            });
          }
        }
      }
    } catch (syncErr) {
      warning = syncErr.message || 'Biometric device synchronization could not be queued.';
      employee.biometricEnrollmentStatus = 'ERROR';
      employee.biometricError = warning;
    }
  } else {
    // LINK_EXISTING or legacy status update: never falsely mark VERIFIED from form input
    const allowedNonVerified = ['LINKED', 'PENDING_VERIFICATION', 'ERROR'];
    const nextBioStatus = allowedNonVerified.includes(requestedStatus)
      ? requestedStatus
      : employee.biometricEnrollmentStatus === 'VERIFIED'
        ? 'VERIFIED'
        : 'LINKED';
    employee.biometricEnrollmentStatus = nextBioStatus;
    employee.biometricError = nextBioStatus === 'ERROR' ? String(biometricError || '').trim() : '';

    if (mode === 'LINK_EXISTING') {
      const BiometricEnrollment = require('../models/BiometricEnrollment');
      const now = new Date();
      await BiometricEnrollment.findOneAndUpdate(
        { subjectType: 'EMPLOYEE', employeeId: employee._id, branchId: employee.branchId },
        {
          $set: {
            tenantId: employee.tenantId || null,
            subjectType: 'EMPLOYEE',
            employeeId: employee._id,
            branchId: employee.branchId,
            assignedDeviceId: primaryDevice._id,
            biometricUserId: cleanBioId,
            enrollmentMethod: 'MANUAL_PHYSICAL',
            adminApprovalStatus: 'APPROVED',
            identityVerificationStatus: 'VERIFIED',
            status: 'DEVICE_USER_READY',
            deviceEnrollmentStatus: 'DEVICE_USER_SYNCED',
            lastVerifiedAt: now,
          },
          $push: {
            history: {
              action: 'EMPLOYEE_EXISTING_BIOMETRIC_LINKED',
              fromStatus: 'NOT_STARTED',
              toStatus: 'DEVICE_USER_READY',
              actorUserId: adminUser?._id || null,
              timestamp: now,
              note: `Linked existing device PIN "${cleanBioId}" on ${primaryDevice.deviceName} (unverified physical template until next punch).`,
            },
          },
        },
        { upsert: true, new: true }
      );
    }
  }

  return { employee, warning };
};

const getHighestEmployeeSequenceNumber = async (tenantFilter = {}) => {
  const rows = await Employee.find({
    ...tenantFilter,
    employeeId: /^EMP\d+$/i,
  })
    .select('employeeId')
    .lean();
  let maxNum = 0;
  for (const r of rows) {
    const match = String(r.employeeId || '').match(/^EMP(\d+)$/i);
    if (match) {
      const num = parseInt(match[1], 10);
      if (Number.isFinite(num) && num > maxNum) maxNum = num;
    }
  }
  return maxNum;
};

const getNextEmployeeId = async (adminUser = null) => {
  const tenantId = getTenantId(adminUser);
  const tenantFilter = getTenantFilter(adminUser);
  const seqId = tenantId ? `${tenantId}:employee` : 'employee';
  const highestExisting = await getHighestEmployeeSequenceNumber(tenantFilter);
  if (highestExisting > 0) {
    await ClientSequence.ensureSequenceFloor({
      seqId,
      tenantId,
      sequenceKey: 'employee',
      minSequence: highestExisting,
    });
  }

  for (let i = 0; i < 20; i += 1) {
    const candidate = await ClientSequence.getNextEmployeeId({ tenantId });
    const exists = await Employee.exists({ ...tenantFilter, employeeId: candidate });
    if (!exists) return candidate;
  }
  const fallbackNum = Math.max(highestExisting + 1, (await Employee.countDocuments(tenantFilter)) + 1);
  return `EMP${String(fallbackNum).padStart(3, '0')}`;
};

const previewNextEmployeeId = async (adminUser = null) => {
  const tenantId = getTenantId(adminUser);
  const tenantFilter = getTenantFilter(adminUser);
  const seqId = tenantId ? `${tenantId}:employee` : 'employee';
  const [seqDoc, highestExisting] = await Promise.all([
    ClientSequence.findById(seqId).lean(),
    getHighestEmployeeSequenceNumber(tenantFilter),
  ]);
  let nextNum = Math.max(seqDoc?.sequence || 0, highestExisting) + 1;
  for (let i = 0; i < 50; i += 1) {
    const candidate = `EMP${String(nextNum).padStart(3, '0')}`;
    const exists = await Employee.exists({ ...tenantFilter, employeeId: candidate });
    if (!exists) return candidate;
    nextNum += 1;
  }
  return `EMP${String(nextNum).padStart(3, '0')}`;
};

const getEmployeeFormOptions = async (query = {}, adminUser = null) => {
  const tenantFilter = getTenantFilter(adminUser);
  const [departments, designations, nextEmployeeId] = await Promise.all([
    Employee.distinct('department', tenantFilter),
    Employee.distinct('designation', tenantFilter),
    previewNextEmployeeId(adminUser),
  ]);

  return {
    departments: departments.filter(Boolean).sort((a, b) => a.localeCompare(b)),
    designations: designations.filter(Boolean).sort((a, b) => a.localeCompare(b)),
    nextEmployeeId,
  };
};

const checkDuplicateEmployee = async (payload = {}, adminUser = null) => {
  const tenantFilter = getTenantFilter(adminUser);
  const excludeId =
    payload.excludeEmployeeId && mongoose.Types.ObjectId.isValid(payload.excludeEmployeeId)
      ? payload.excludeEmployeeId
      : null;

  const orClauses = [];
  const rawPhone = String(payload.phone || '').trim();
  const phoneDigits = rawPhone.replace(/\D/g, '');
  if (phoneDigits.length >= 7) {
    const last10 = phoneDigits.slice(-10);
    const flexPattern = last10
      .split('')
      .map((d) => d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[\\s()-]*');
    orClauses.push({ phone: new RegExp(`${flexPattern}$`) });
  }
  const rawEmail = String(payload.email || '').trim().toLowerCase();
  if (rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    orClauses.push({ email: rawEmail });
  }

  if (orClauses.length === 0) {
    return { hasDuplicate: false, matches: [] };
  }

  const matches = await Employee.find({
    ...tenantFilter,
    isDeleted: { $ne: true },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
    $or: orClauses,
  })
    .select('employeeId fullName phone email department designation employmentStatus')
    .limit(5)
    .lean();

  return {
    hasDuplicate: matches.length > 0,
    matches,
  };
};

const getDeviceRegisteredUsers = async (deviceId, query = {}, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(deviceId)) {
    const err = new Error('Invalid biometric device ID.');
    err.statusCode = 400;
    throw err;
  }

  const device = await BiometricDevice.findById(deviceId)
    .select('_id deviceName model manufacturer branchId tenantId status lastSeenAt isDeleted')
    .lean();

  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }

  assertSameTenant(adminUser, device.tenantId, 'Biometric device');
  assertAdminBranchAccess(adminUser, device.branchId);

  const search = String(query.search || '').trim().toLowerCase();
  const mappings = await BiometricUserMapping.find({ deviceId: device._id })
    .populate('clientProfileId', 'clientId name phone')
    .populate('employeeId', 'employeeId fullName phone department')
    .sort({ biometricUserId: 1 })
    .lean();

  const users = mappings
    .map((m) => {
      const ownerName =
        m.employeeId?.fullName ||
        m.clientProfileId?.name ||
        'Unassigned device user';
      const ownerCode =
        m.employeeId?.employeeId ||
        m.clientProfileId?.clientId ||
        '';
      return {
        _id: String(m._id),
        biometricUserId: m.biometricUserId,
        subjectType: m.subjectType || 'CLIENT',
        status: m.status,
        ownerName,
        ownerCode,
        employeeId: m.employeeId?._id ? String(m.employeeId._id) : null,
        clientProfileId: m.clientProfileId?._id ? String(m.clientProfileId._id) : null,
        isAvailableForEmployeeLink:
          m.status === 'INACTIVE' || (!m.employeeId && !m.clientProfileId),
      };
    })
    .filter((u) => {
      if (!search) return true;
      return (
        u.biometricUserId.toLowerCase().includes(search) ||
        u.ownerName.toLowerCase().includes(search) ||
        u.ownerCode.toLowerCase().includes(search)
      );
    });

  return {
    device: {
      _id: String(device._id),
      deviceName: device.deviceName,
      model: device.model,
      manufacturer: device.manufacturer,
      status: device.status,
      lastSeenAt: device.lastSeenAt,
    },
    users,
  };
};

const getEmployeeOverview = async (query = {}, adminUser = null) => {
  const branchObjectId = await resolveScopedBranchFilter(query.branchId, adminUser);
  const baseFilter = { ...getTenantFilter(adminUser), ...(branchObjectId ? { branchId: branchObjectId } : {}) };
  const filter = { ...baseFilter, isDeleted: { $ne: true } };

  const [
    totalEmployees,
    activeEmployees,
    suspendedEmployees,
    inactiveEmployees,
    terminatedEmployees,
    deletedEmployees,
    withoutBiometricId,
    departments,
    designations,
  ] = await Promise.all([
    Employee.countDocuments(filter),
    Employee.countDocuments({ ...filter, employmentStatus: { $in: ['ACTIVE', 'ON_LEAVE'] } }),
    Employee.countDocuments({ ...filter, employmentStatus: 'SUSPENDED' }),
    Employee.countDocuments({ ...filter, employmentStatus: { $in: ['INACTIVE', 'RESIGNED', 'TERMINATED'] } }),
    Employee.countDocuments({ ...filter, employmentStatus: 'TERMINATED' }),
    Employee.countDocuments({ ...baseFilter, isDeleted: true }),
    Employee.countDocuments({
      ...filter,
      employmentStatus: 'ACTIVE',
      $or: [{ biometricUserId: '' }, { biometricUserId: null }, { biometricUserId: { $exists: false } }],
    }),
    Employee.distinct('department', filter),
    Employee.distinct('designation', filter),
  ]);

  return {
    totalEmployees,
    activeEmployees,
    suspendedEmployees,
    inactiveEmployees,
    terminatedEmployees,
    deletedEmployees,
    withoutBiometricId,
    departments: departments.filter(Boolean).sort((a, b) => a.localeCompare(b)),
    designations: designations.filter(Boolean).sort((a, b) => a.localeCompare(b)),
  };
};

const listEmployees = async (query = {}, adminUser = null) => {
  const branchObjectId = await resolveScopedBranchFilter(query.branchId, adminUser);
  const deletedOnly = query.deletedOnly === true || String(query.deletedOnly || '').toLowerCase() === 'true';
  const filter = {
    ...getTenantFilter(adminUser),
    isDeleted: deletedOnly ? true : { $ne: true },
  };
  if (branchObjectId) filter.branchId = branchObjectId;

  if (query.department && query.department !== 'ALL') {
    filter.department = query.department.trim();
  }
  if (query.designation && query.designation !== 'ALL') {
    filter.designation = query.designation.trim();
  }
  if (query.employmentStatus && query.employmentStatus !== 'ALL') {
    const stUpper = String(query.employmentStatus).toUpperCase();
    if (stUpper === 'INACTIVE_OR_TERMINATED') {
      const group = ['INACTIVE', 'RESIGNED', 'TERMINATED'];
      if (deletedOnly) filter.previousEmploymentStatus = { $in: group };
      else filter.employmentStatus = { $in: group };
    } else if (stUpper === 'ACTIVE_GROUP') {
      const group = ['ACTIVE', 'ON_LEAVE'];
      if (deletedOnly) filter.previousEmploymentStatus = { $in: group };
      else filter.employmentStatus = { $in: group };
    } else if (deletedOnly) {
      filter.previousEmploymentStatus = stUpper;
    } else {
      filter.employmentStatus = stUpper;
    }
  }
  if (query.biometricStatus && query.biometricStatus !== 'ALL') {
    if (query.biometricStatus === 'UNLINKED') {
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [{ biometricUserId: '' }, { biometricUserId: null }, { biometricEnrollmentStatus: 'NOT_LINKED' }],
      });
    } else if (query.biometricStatus === 'NO_BIOMETRIC') {
      if (!deletedOnly && !filter.employmentStatus) {
        filter.employmentStatus = 'ACTIVE';
      }
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [{ biometricUserId: '' }, { biometricUserId: null }, { biometricUserId: { $exists: false } }],
      });
    } else {
      filter.biometricEnrollmentStatus = query.biometricStatus;
    }
  }
  if (query.search && query.search.trim()) {
    const safe = query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(safe, 'i');
    filter.$and = filter.$and || [];
    filter.$and.push({
      $or: [{ fullName: regex }, { employeeId: regex }, { biometricUserId: regex }, { phone: regex }],
    });
  }

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 15));
  const skip = (page - 1) * limit;

  const allowedSortFields = [
    'createdAt',
    'deletedAt',
    'employeeId',
    'fullName',
    'joiningDate',
    'department',
    'designation',
    'branch',
    'employmentStatus',
    'biometricUserId',
    'biometricEnrollmentStatus',
  ];
  const defaultSortBy = deletedOnly ? 'deletedAt' : 'createdAt';
  const sortBy = allowedSortFields.includes(String(query.sortBy))
    ? String(query.sortBy)
    : defaultSortBy;
  const sortOrder = String(query.sortOrder).toLowerCase() === 'asc' ? 1 : -1;

  let total = 0;
  let employees = [];

  if (sortBy === 'createdAt' || sortBy === 'deletedAt') {
    [total, employees] = await Promise.all([
      Employee.countDocuments(filter),
      Employee.find(filter)
        .populate('branchId', 'name city code')
        .populate('assignedDeviceId', 'deviceName model serialNumber status isActive lastSeenAt lastDeviceHeartbeatAt heartbeatTimeoutSeconds')
        .sort({ [sortBy]: sortOrder, _id: sortOrder })
        .skip(skip)
        .limit(limit)
        .lean(),
    ]);
  } else if (sortBy === 'fullName') {
    [total, employees] = await Promise.all([
      Employee.countDocuments(filter),
      Employee.find(filter)
        .populate('branchId', 'name city code')
        .populate('assignedDeviceId', 'deviceName model serialNumber status isActive lastSeenAt lastDeviceHeartbeatAt heartbeatTimeoutSeconds')
        .sort({ fullName: sortOrder, _id: sortOrder })
        .collation({ locale: 'en', strength: 2 })
        .skip(skip)
        .limit(limit)
        .lean(),
    ]);
  } else {
    const {
      compareMemberIds,
      compareNullableDates,
      compareStrings,
      getEmployeeStatusRank,
      getBiometricStatusRank,
    } = require('../utils/memberSort');

    const allMatched = await Employee.find(filter)
      .select(
        '_id employeeId fullName joiningDate department designation branchId employmentStatus previousEmploymentStatus biometricUserId biometricEnrollmentStatus createdAt deletedAt'
      )
      .lean();
    total = allMatched.length;

    if (total > 0) {
      let branchLabelById = null;
      if (sortBy === 'branch') {
        const branchIds = [...new Set(allMatched.map((e) => e.branchId).filter(Boolean).map(String))];
        const branchDocs =
          branchIds.length > 0
            ? await Branch.find({ _id: { $in: branchIds } }).select('name city').lean()
            : [];
        branchLabelById = new Map(
          branchDocs.map((b) => [String(b._id), b.city || b.name || ''])
        );
      }

      const tieBreak = (a, b) =>
        compareStrings(a.fullName, b.fullName, 1) ||
        compareMemberIds(a.employeeId, b.employeeId, 1) ||
        String(a._id).localeCompare(String(b._id));

      allMatched.sort((a, b) => {
        if (sortBy === 'employeeId') {
          return compareMemberIds(a.employeeId, b.employeeId, sortOrder) || tieBreak(a, b);
        }
        if (sortBy === 'biometricUserId') {
          return compareMemberIds(a.biometricUserId, b.biometricUserId, sortOrder) || tieBreak(a, b);
        }
        if (sortBy === 'joiningDate') {
          return compareNullableDates(a.joiningDate, b.joiningDate, sortOrder) || tieBreak(a, b);
        }
        if (sortBy === 'department') {
          return compareStrings(a.department, b.department, sortOrder) || tieBreak(a, b);
        }
        if (sortBy === 'designation') {
          return compareStrings(a.designation, b.designation, sortOrder) || tieBreak(a, b);
        }
        if (sortBy === 'branch') {
          const aBranch = a.branchId ? branchLabelById.get(String(a.branchId)) || '' : '';
          const bBranch = b.branchId ? branchLabelById.get(String(b.branchId)) || '' : '';
          return compareStrings(aBranch, bBranch, sortOrder) || tieBreak(a, b);
        }
        if (sortBy === 'employmentStatus') {
          const aStatus = deletedOnly ? a.previousEmploymentStatus || 'INACTIVE' : a.employmentStatus;
          const bStatus = deletedOnly ? b.previousEmploymentStatus || 'INACTIVE' : b.employmentStatus;
          return (
            (getEmployeeStatusRank(aStatus) - getEmployeeStatusRank(bStatus)) * sortOrder ||
            tieBreak(a, b)
          );
        }
        if (sortBy === 'biometricEnrollmentStatus') {
          return (
            (getBiometricStatusRank(a.biometricEnrollmentStatus) -
              getBiometricStatusRank(b.biometricEnrollmentStatus)) *
              sortOrder || tieBreak(a, b)
          );
        }
        return tieBreak(a, b);
      });

      const pageIds = allMatched.slice(skip, skip + limit).map((e) => e._id);
      const pageDocs =
        pageIds.length > 0
          ? await Employee.find({ _id: { $in: pageIds } })
              .populate('branchId', 'name city code')
              .populate('assignedDeviceId', 'deviceName model serialNumber status isActive lastSeenAt lastDeviceHeartbeatAt heartbeatTimeoutSeconds')
              .lean()
          : [];
      const docById = new Map(pageDocs.map((d) => [String(d._id), d]));
      employees = pageIds.map((id) => docById.get(String(id))).filter(Boolean);
    }
  }

  const enrichedEmployees = employees.map((emp) => {
    if (!emp.assignedDeviceId) return emp;
    const conn = getDeviceConnectivityInfo(emp.assignedDeviceId);
    return {
      ...emp,
      assignedDeviceId: {
        ...emp.assignedDeviceId,
        status: conn.effectiveStatus,
        effectiveStatus: conn.effectiveStatus,
        connectivityState: conn.connectivityState,
        lastHeartbeatAt: conn.lastHeartbeatAt,
      },
    };
  });

  return {
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    employees: enrichedEmployees,
  };
};

const getEmployeeById = async (id, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid employee ID.');
    err.statusCode = 400;
    throw err;
  }

  const employee = await Employee.findById(id)
    .populate('branchId', 'name city code')
    .populate('assignedDeviceId', 'deviceName model serialNumber status isActive lastSeenAt lastDeviceHeartbeatAt heartbeatTimeoutSeconds')
    .populate('deactivatedBy', 'name email')
    .populate('reactivatedBy', 'name email')
    .populate('statusHistory.actorUserId', 'name email')
    .lean();

  if (!employee) {
    const err = new Error('Employee not found.');
    err.statusCode = 404;
    throw err;
  }

  assertSameTenant(adminUser, employee.tenantId, 'Employee');
  assertAdminBranchAccess(adminUser, employee.branchId?._id || employee.branchId);

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const { getStaffBiometricDossierLogs } = require('./biometricEnrollmentService');
  const [recentAttendance, totalAttendanceCount, monthAttendanceCount, bioDossier] = await Promise.all([
    Attendance.find({ employeeId: employee._id })
      .populate('deviceId', 'deviceName model serialNumber')
      .populate('branchId', 'name city')
      .sort({ checkInTime: -1 })
      .limit(20)
      .lean(),
    Attendance.countDocuments({ employeeId: employee._id }),
    Attendance.countDocuments({ employeeId: employee._id, date: { $gte: monthStart } }),
    getStaffBiometricDossierLogs({ subjectType: 'EMPLOYEE', subjectId: employee._id }).catch(() => ({
      enrollment: null,
      biometricLogs: [],
    })),
  ]);

  if (employee.assignedDeviceId) {
    const conn = getDeviceConnectivityInfo(employee.assignedDeviceId);
    employee.assignedDeviceId = {
      ...employee.assignedDeviceId,
      status: conn.effectiveStatus,
      effectiveStatus: conn.effectiveStatus,
      connectivityState: conn.connectivityState,
      lastHeartbeatAt: conn.lastHeartbeatAt,
    };
  }

  return {
    employee,
    attendanceSummary: {
      totalPunches: totalAttendanceCount,
      thisMonthPunches: monthAttendanceCount,
      lastCheckIn: recentAttendance[0]?.checkInTime || null,
    },
    recentAttendance,
    biometricEnrollment: bioDossier.enrollment,
    biometricLogs: bioDossier.biometricLogs,
  };
};

const getEmployeeAttendance = async (id, query = {}, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid employee ID.');
    err.statusCode = 400;
    throw err;
  }

  const employee = await Employee.findById(id).select('tenantId branchId fullName employeeId').lean();
  if (!employee) {
    const err = new Error('Employee not found.');
    err.statusCode = 404;
    throw err;
  }
  assertSameTenant(adminUser, employee.tenantId, 'Employee');
  assertAdminBranchAccess(adminUser, employee.branchId);

  const filter = { employeeId: employee._id };
  if (query.from || query.to) {
    filter.checkInTime = {};
    if (query.from) filter.checkInTime.$gte = new Date(`${String(query.from).slice(0, 10)}T00:00:00+05:30`);
    if (query.to) filter.checkInTime.$lte = new Date(`${String(query.to).slice(0, 10)}T23:59:59.999+05:30`);
  }

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const [total, records] = await Promise.all([
    Attendance.countDocuments(filter),
    Attendance.find(filter)
      .populate('deviceId', 'deviceName model serialNumber')
      .populate('branchId', 'name city')
      .sort({ checkInTime: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  return {
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    records,
  };
};

const createEmployee = async (payload = {}, photoFile = null, adminUser = null) => {
  const fullName = String(payload.fullName || '').trim();
  const phone = String(payload.phone || '').trim();
  const department = String(payload.department || '').trim();
  const designation = String(payload.designation || '').trim();
  const branchId = payload.branchId;

  if (!fullName || !department || !designation || !branchId) {
    const err = new Error('Full name, department, designation, and branch are required.');
    err.statusCode = 400;
    throw err;
  }

  validateEmployeeFields(payload, { isEdit: false });

  if (!mongoose.Types.ObjectId.isValid(branchId)) {
    const err = new Error('A valid branch ID is required.');
    err.statusCode = 400;
    throw err;
  }

  const branch = await Branch.findById(branchId).lean();
  if (!branch) {
    const err = new Error('Selected branch not found.');
    err.statusCode = 404;
    throw err;
  }
  assertSameTenant(adminUser, branch.tenantId, 'Branch');
  assertAdminBranchAccess(adminUser, branch._id);

  const tenantScope = getTenantFilter(adminUser);
  let employeeId = String(payload.employeeId || '').trim().toUpperCase();
  if (!employeeId) {
    employeeId = await getNextEmployeeId(adminUser);
  } else {
    const dup = await Employee.exists({ ...tenantScope, employeeId });
    if (dup) {
      const err = new Error(`Employee ID "${employeeId}" is already in use.`);
      err.statusCode = 409;
      throw err;
    }
  }

  const employmentStatus = VALID_EMPLOYMENT_STATUSES.includes(payload.employmentStatus)
    ? payload.employmentStatus
    : 'ACTIVE';
  const employmentType = VALID_EMPLOYMENT_TYPES.includes(payload.employmentType)
    ? payload.employmentType
    : 'FULL_TIME';
  const biometricConfigMode = ['CONFIGURE_LATER', 'CREATE_NEW', 'LINK_EXISTING'].includes(payload.biometricConfigMode)
    ? payload.biometricConfigMode
    : payload.biometricUserId || payload.assignedDeviceId
      ? 'LINK_EXISTING'
      : 'CONFIGURE_LATER';

  const employee = new Employee({
    tenantId: getTenantId(adminUser) || branch.tenantId || null,
    employeeId,
    fullName,
    gender: payload.gender || '',
    dateOfBirth: payload.dateOfBirth ? new Date(payload.dateOfBirth) : null,
    phone,
    email: String(payload.email || '').trim().toLowerCase(),
    address: String(payload.address || '').trim(),
    department,
    designation,
    branchId: branch._id,
    joiningDate: payload.joiningDate ? new Date(payload.joiningDate) : new Date(),
    employmentType,
    employmentStatus,
    exitDate: payload.exitDate && INACTIVE_LIKE_STATUSES.includes(employmentStatus) ? new Date(payload.exitDate) : null,
    biometricConfigMode,
    createdBy: adminUser?._id || null,
    updatedBy: adminUser?._id || null,
    statusHistory: [
      {
        action: 'CREATED',
        fromStatus: '',
        toStatus: employmentStatus,
        actorUserId: adminUser?._id || null,
        reason: 'Employee record created',
      },
    ],
  });

  if (photoFile && photoFile.buffer) {
    employee.profilePhoto = await saveEmployeePhoto(employeeId, photoFile.buffer);
  }

  let biometricWarning = '';
  const hasBiometricRequest =
    biometricConfigMode !== 'CONFIGURE_LATER' ||
    Boolean(payload.biometricUserId) ||
    Boolean(payload.assignedDeviceId) ||
    Boolean(payload.assignedDeviceIds);

  try {
    await employee.save();
  } catch (err) {
    if (employee.profilePhoto) {
      await deleteEmployeePhotoIfLocal(employee.profilePhoto);
    }
    throw err;
  }

  if (hasBiometricRequest) {
    try {
      const syncOut = await syncEmployeeBiometricMapping({
        employee,
        deviceId: payload.assignedDeviceId,
        deviceIds: payload.assignedDeviceIds,
        biometricUserId: payload.biometricUserId,
        biometricConfigMode,
        biometricConsentGiven:
          payload.biometricConsentGiven === true || payload.biometricConsentGiven === 'true',
        requestedStatus: payload.biometricEnrollmentStatus,
        biometricError: payload.biometricError,
        adminUser,
      });
      biometricWarning = syncOut?.warning || '';
      await employee.save();
    } catch (bioErr) {
      if ([400, 403, 404, 409].includes(bioErr.statusCode)) {
        await Employee.deleteOne({ _id: employee._id }).catch(() => {});
        if (employee.profilePhoto) {
          await deleteEmployeePhotoIfLocal(employee.profilePhoto);
        }
        throw bioErr;
      }
      biometricWarning = bioErr.message || 'Biometric configuration failed after employee creation.';
      employee.biometricEnrollmentStatus = 'ERROR';
      employee.biometricError = biometricWarning;
      await employee.save().catch(() => {});
    }
  }

  const populated = await Employee.findById(employee._id)
    .populate('branchId', 'name city code')
    .populate('assignedDeviceId', 'deviceName model serialNumber status isActive lastSeenAt lastDeviceHeartbeatAt heartbeatTimeoutSeconds')
    .populate('assignedDeviceIds', 'deviceName model serialNumber status lastSeenAt')
    .lean();

  return { employee: populated, biometricWarning };
};

const updateEmployee = async (id, payload = {}, photoFile = null, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid employee ID.');
    err.statusCode = 400;
    throw err;
  }

  const employee = await Employee.findById(id);
  if (!employee) {
    const err = new Error('Employee not found.');
    err.statusCode = 404;
    throw err;
  }

  assertSameTenant(adminUser, employee.tenantId, 'Employee');
  assertAdminBranchAccess(adminUser, employee.branchId);

  if (payload.branchId && String(payload.branchId) !== String(employee.branchId)) {
    if (!mongoose.Types.ObjectId.isValid(payload.branchId)) {
      const err = new Error('Invalid branch ID.');
      err.statusCode = 400;
      throw err;
    }
    const branch = await Branch.findById(payload.branchId).lean();
    if (!branch) {
      const err = new Error('Selected branch not found.');
      err.statusCode = 404;
      throw err;
    }
    assertSameTenant(adminUser, branch.tenantId, 'Branch');
    assertAdminBranchAccess(adminUser, branch._id);
    employee.branchId = branch._id;
  }

  validateEmployeeFields(
    {
      ...payload,
      joiningDate: payload.joiningDate !== undefined ? payload.joiningDate : employee.joiningDate,
      exitDate: payload.exitDate !== undefined ? payload.exitDate : employee.exitDate,
    },
    { isEdit: true }
  );

  if (payload.employeeId !== undefined) {
    const nextCode = String(payload.employeeId).trim().toUpperCase();
    if (!nextCode) {
      const err = new Error('Employee ID cannot be empty.');
      err.statusCode = 400;
      throw err;
    }
    if (nextCode !== employee.employeeId) {
      const dup = await Employee.exists({
        ...getTenantFilter(adminUser),
        employeeId: nextCode,
        _id: { $ne: employee._id },
      });
      if (dup) {
        const err = new Error(`Employee ID "${nextCode}" is already assigned to another employee.`);
        err.statusCode = 409;
        throw err;
      }
      employee.employeeId = nextCode;
    }
  }

  if (payload.fullName !== undefined) employee.fullName = String(payload.fullName).trim();
  if (payload.gender !== undefined) employee.gender = payload.gender;
  if (payload.dateOfBirth !== undefined) employee.dateOfBirth = payload.dateOfBirth ? new Date(payload.dateOfBirth) : null;
  if (payload.phone !== undefined) employee.phone = String(payload.phone || '').trim();
  if (payload.email !== undefined) employee.email = String(payload.email || '').trim().toLowerCase();
  if (payload.address !== undefined) employee.address = String(payload.address || '').trim();
  if (payload.department !== undefined) employee.department = String(payload.department).trim();
  if (payload.designation !== undefined) employee.designation = String(payload.designation).trim();
  if (payload.joiningDate !== undefined && payload.joiningDate) employee.joiningDate = new Date(payload.joiningDate);
  if (payload.employmentType !== undefined && VALID_EMPLOYMENT_TYPES.includes(payload.employmentType)) {
    employee.employmentType = payload.employmentType;
  }
  const prevStatus = employee.employmentStatus;
  if (payload.employmentStatus !== undefined && VALID_EMPLOYMENT_STATUSES.includes(payload.employmentStatus)) {
    employee.employmentStatus = payload.employmentStatus;
  }
  if (payload.exitDate !== undefined) {
    employee.exitDate = payload.exitDate ? new Date(payload.exitDate) : null;
  } else if (!INACTIVE_LIKE_STATUSES.includes(employee.employmentStatus)) {
    employee.exitDate = null;
  }
  const transitionedToInactive =
    !INACTIVE_LIKE_STATUSES.includes(prevStatus) && INACTIVE_LIKE_STATUSES.includes(employee.employmentStatus);
  const transitionedToActive =
    INACTIVE_LIKE_STATUSES.includes(prevStatus) && !INACTIVE_LIKE_STATUSES.includes(employee.employmentStatus);

  if (photoFile && photoFile.buffer) {
    const oldPhoto = employee.profilePhoto;
    employee.profilePhoto = await saveEmployeePhoto(employee.employeeId, photoFile.buffer);
    if (oldPhoto) await deleteEmployeePhotoIfLocal(oldPhoto);
  } else if (payload.removePhoto === true || payload.removePhoto === 'true') {
    const oldPhoto = employee.profilePhoto;
    employee.profilePhoto = '';
    if (oldPhoto) await deleteEmployeePhotoIfLocal(oldPhoto);
  }

  const hasBiometricFields =
    payload.biometricConfigMode !== undefined ||
    payload.biometricUserId !== undefined ||
    payload.assignedDeviceId !== undefined ||
    payload.assignedDeviceIds !== undefined ||
    payload.biometricEnrollmentStatus !== undefined;

  if (hasBiometricFields) {
    await syncEmployeeBiometricMapping({
      employee,
      deviceId: payload.assignedDeviceId !== undefined ? payload.assignedDeviceId : employee.assignedDeviceId,
      deviceIds: payload.assignedDeviceIds !== undefined ? payload.assignedDeviceIds : employee.assignedDeviceIds,
      biometricUserId: payload.biometricUserId !== undefined ? payload.biometricUserId : employee.biometricUserId,
      biometricConfigMode: payload.biometricConfigMode,
      biometricConsentGiven:
        payload.biometricConsentGiven === true || payload.biometricConsentGiven === 'true',
      requestedStatus:
        payload.biometricEnrollmentStatus !== undefined
          ? payload.biometricEnrollmentStatus
          : employee.biometricEnrollmentStatus,
      biometricError: payload.biometricError,
      adminUser,
    });
  }

  employee.updatedBy = adminUser?._id || null;
  employee.statusHistory.push({
    action: transitionedToInactive ? 'DEACTIVATED' : transitionedToActive ? 'REACTIVATED' : 'UPDATED',
    fromStatus: prevStatus,
    toStatus: employee.employmentStatus,
    actorUserId: adminUser?._id || null,
    reason: transitionedToInactive
      ? `Status changed to ${employee.employmentStatus}`
      : transitionedToActive
        ? `Status restored to ${employee.employmentStatus}`
        : 'Employee details updated',
  });

  await employee.save();

  if (transitionedToInactive) {
    await BiometricUserMapping.updateMany(
      { employeeId: employee._id, status: 'ACTIVE' },
      { $set: { status: 'INACTIVE' } }
    );
    if (employee.biometricUserId && employee.assignedDeviceId) {
      const { syncStaffDeviceAccess } = require('./biometricAccessControlService');
      await syncStaffDeviceAccess({
        subjectType: 'EMPLOYEE',
        subjectId: employee._id,
        name: employee.fullName,
        biometricUserId: employee.biometricUserId,
        assignedDeviceId: employee.assignedDeviceId,
        branchId: employee.branchId,
        allowed: false,
        actorUserId: adminUser?._id || null,
        reason: `EMPLOYEE_${employee.employmentStatus}`,
        now: new Date(),
      }).catch((err) => {
        console.warn('Employee status change biometric revoke error:', err.message);
      });
    }
  }

  return Employee.findById(employee._id)
    .populate('branchId', 'name city code')
    .populate('assignedDeviceId', 'deviceName model serialNumber status isActive lastSeenAt lastDeviceHeartbeatAt heartbeatTimeoutSeconds')
    .populate('assignedDeviceIds', 'deviceName model serialNumber status lastSeenAt')
    .lean();
};

const updateEmployeeBiometric = async (id, payload = {}, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid employee ID.');
    err.statusCode = 400;
    throw err;
  }

  const employee = await Employee.findById(id);
  if (!employee) {
    const err = new Error('Employee not found.');
    err.statusCode = 404;
    throw err;
  }
  assertSameTenant(adminUser, employee.tenantId, 'Employee');
  assertAdminBranchAccess(adminUser, employee.branchId);

  await syncEmployeeBiometricMapping({
    employee,
    deviceId: payload.assignedDeviceId,
    biometricUserId: payload.biometricUserId,
    requestedStatus: payload.biometricEnrollmentStatus,
    biometricError: payload.biometricError,
    adminUser,
  });

  employee.updatedBy = adminUser?._id || null;
  employee.statusHistory.push({
    action: 'BIOMETRIC_UPDATED',
    fromStatus: employee.employmentStatus,
    toStatus: employee.employmentStatus,
    actorUserId: adminUser?._id || null,
    reason: employee.biometricUserId
      ? `Biometric ID "${employee.biometricUserId}" (${employee.biometricEnrollmentStatus})`
      : 'Biometric mapping unlinked',
  });

  await employee.save();

  return Employee.findById(employee._id)
    .populate('branchId', 'name city code')
    .populate('assignedDeviceId', 'deviceName model serialNumber status')
    .lean();
};

const deactivateEmployee = async (id, { reason = '', exitDate = null } = {}, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid employee ID.');
    err.statusCode = 400;
    throw err;
  }

  const employee = await Employee.findById(id);
  if (!employee) {
    const err = new Error('Employee not found.');
    err.statusCode = 404;
    throw err;
  }
  assertSameTenant(adminUser, employee.tenantId, 'Employee');
  assertAdminBranchAccess(adminUser, employee.branchId);

  if (INACTIVE_LIKE_STATUSES.includes(employee.employmentStatus)) {
    const err = new Error(`Employee is already ${employee.employmentStatus.toLowerCase()}.`);
    err.statusCode = 409;
    throw err;
  }

  const prevStatus = employee.employmentStatus;
  const now = new Date();
  employee.employmentStatus = 'INACTIVE';
  employee.exitDate = exitDate ? new Date(exitDate) : employee.exitDate || now;
  employee.deactivatedAt = now;
  employee.deactivatedBy = adminUser?._id || null;
  employee.deactivationReason = String(reason || '').trim();
  employee.updatedBy = adminUser?._id || null;
  employee.statusHistory.push({
    action: 'DEACTIVATED',
    fromStatus: prevStatus,
    toStatus: 'INACTIVE',
    actorUserId: adminUser?._id || null,
    reason: employee.deactivationReason || 'Safe deactivation',
    timestamp: now,
  });

  await employee.save();

  // Retain biometricUserId & assignedDeviceId on Employee for historical attendance interpretation,
  // but mark active BiometricUserMapping INACTIVE so they are not treated as an active workforce member.
  await BiometricUserMapping.updateMany(
    { employeeId: employee._id, status: 'ACTIVE' },
    { $set: { status: 'INACTIVE' } }
  );

  const { syncStaffDeviceAccess } = require('./biometricAccessControlService');
  await syncStaffDeviceAccess({
    subjectType: 'EMPLOYEE',
    subjectId: employee._id,
    name: employee.fullName,
    biometricUserId: employee.biometricUserId,
    assignedDeviceId: employee.assignedDeviceId,
    branchId: employee.branchId,
    allowed: false,
    actorUserId: adminUser?._id || null,
    reason: employee.deactivationReason || 'EMPLOYEE_INACTIVE',
    now,
  }).catch((err) => {
    console.error('Employee deactivate biometric sync error:', err.message);
  });

  return Employee.findById(employee._id)
    .populate('branchId', 'name city code')
    .populate('assignedDeviceId', 'deviceName model serialNumber status')
    .populate('deactivatedBy', 'name email')
    .lean();
};

const reactivateEmployee = async (id, { reason = '' } = {}, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid employee ID.');
    err.statusCode = 400;
    throw err;
  }

  const employee = await Employee.findById(id);
  if (!employee) {
    const err = new Error('Employee not found.');
    err.statusCode = 404;
    throw err;
  }
  assertSameTenant(adminUser, employee.tenantId, 'Employee');
  assertAdminBranchAccess(adminUser, employee.branchId);

  if (employee.employmentStatus === 'ACTIVE') {
    const err = new Error('Employee is already active.');
    err.statusCode = 409;
    throw err;
  }

  const now = new Date();
  employee.employmentStatus = 'ACTIVE';
  employee.exitDate = null;
  employee.reactivatedAt = now;
  employee.reactivatedBy = adminUser?._id || null;
  employee.updatedBy = adminUser?._id || null;
  employee.statusHistory.push({
    action: 'REACTIVATED',
    fromStatus: 'INACTIVE',
    toStatus: 'ACTIVE',
    actorUserId: adminUser?._id || null,
    reason: String(reason || '').trim() || 'Employee reactivated',
    timestamp: now,
  });

  // Restore BiometricUserMapping if no conflict occurred while inactive
  if (employee.biometricUserId && employee.assignedDeviceId) {
    try {
      await assertNoEmployeeBiometricConflict({
        deviceId: employee.assignedDeviceId,
        biometricUserId: employee.biometricUserId,
        excludeEmployeeId: employee._id,
      });
      await BiometricUserMapping.findOneAndUpdate(
        { deviceId: employee.assignedDeviceId, biometricUserId: employee.biometricUserId },
        {
          biometricUserId: employee.biometricUserId,
          subjectType: 'EMPLOYEE',
          employeeId: employee._id,
          clientProfileId: null,
          userId: null,
          deviceId: employee.assignedDeviceId,
          branchId: employee.branchId,
          status: 'ACTIVE',
        },
        { upsert: true, new: true }
      );
    } catch (conflictErr) {
      employee.biometricEnrollmentStatus = 'ERROR';
      employee.biometricError = conflictErr.message;
    }
  }

  await employee.save();

  const { syncStaffDeviceAccess } = require('./biometricAccessControlService');
  await syncStaffDeviceAccess({
    subjectType: 'EMPLOYEE',
    subjectId: employee._id,
    name: employee.fullName,
    biometricUserId: employee.biometricUserId,
    assignedDeviceId: employee.assignedDeviceId,
    branchId: employee.branchId,
    allowed: true,
    actorUserId: adminUser?._id || null,
    now,
  }).then(async (syncRes) => {
    await applyBiometricLifecycleOutcome(employee, 'RESTORE', syncRes);
  }).catch((err) => {
    console.error('Employee reactivate biometric sync error:', err.message);
  });

  await syncLinkedPortalAccount(employee, 'ACTIVE', adminUser).catch(() => {});
  const dashboardCache = require('../utils/dashboardCache');
  dashboardCache.invalidateAdminDashboards();

  return Employee.findById(employee._id)
    .populate('branchId', 'name city code')
    .populate('assignedDeviceId', 'deviceName model serialNumber status')
    .populate('reactivatedBy', 'name email')
    .lean();
};

const PROTECTED_ADMIN_ROLES = ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN'];

const findLinkedPortalUser = async (employee) => {
  if (!employee?.email || !employee?.tenantId) return null;
  const User = require('../models/User');
  return User.findOne({
    tenantId: employee.tenantId,
    email: String(employee.email).trim().toLowerCase(),
    isDeleted: { $ne: true },
    role: { $ne: 'CLIENT' },
  });
};

const assertSafeAccountModification = async (employee, adminUser) => {
  const linked = await findLinkedPortalUser(employee);
  if (!linked) return null;

  if (adminUser && String(linked._id) === String(adminUser._id)) {
    const err = new Error('You cannot suspend, terminate, or delete your own administrator account.');
    err.statusCode = 409;
    throw err;
  }

  if (linked.role === 'GYM_OWNER') {
    const err = new Error('The primary Gym Owner account is protected and cannot be suspended, terminated, or deleted.');
    err.statusCode = 409;
    throw err;
  }

  if (PROTECTED_ADMIN_ROLES.includes(linked.role) && linked.status === 'ACTIVE') {
    const User = require('../models/User');
    const otherAdmins = await User.countDocuments({
      tenantId: employee.tenantId,
      _id: { $ne: linked._id },
      role: { $in: PROTECTED_ADMIN_ROLES },
      status: 'ACTIVE',
      isDeleted: { $ne: true },
    });
    if (otherAdmins === 0) {
      const err = new Error('Cannot restrict or delete the last active gym administrator.');
      err.statusCode = 409;
      throw err;
    }
  }

  return linked;
};

const syncLinkedPortalAccount = async (employee, targetUserStatus) => {
  const linked = await findLinkedPortalUser(employee);
  if (!linked) return { updated: false };

  const User = require('../models/User');
  const UserSession = require('../models/UserSession');
  const RevokedToken = require('../models/RevokedToken');

  if (targetUserStatus === 'ACTIVE') {
    if (['INACTIVE', 'SUSPENDED'].includes(linked.status)) {
      linked.status = 'ACTIVE';
      await linked.save();
    }
    return { updated: true, status: linked.status };
  }

  linked.status = targetUserStatus;
  linked.tokenVersion = (linked.tokenVersion || 0) + 1;
  await linked.save();

  const activeSessions = await UserSession.find({ userId: linked._id, revokedAt: null }).lean();
  if (activeSessions.length > 0) {
    await Promise.all(
      activeSessions.map((s) =>
        RevokedToken.updateOne(
          { jti: s.jti },
          {
            $setOnInsert: {
              jti: s.jti,
              userId: linked._id,
              reason: `EMPLOYEE_${targetUserStatus}`,
              expiresAt: s.expiresAt || new Date(Date.now() + 7 * 24 * 3600 * 1000),
            },
          },
          { upsert: true }
        )
      )
    );
    await UserSession.updateMany(
      { userId: linked._id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokeReason: `EMPLOYEE_${targetUserStatus}` } }
    );
  }
  return { updated: true, status: linked.status };
};

const applyBiometricLifecycleOutcome = async (employee, mode, syncRes) => {
  const now = new Date();
  let status = 'NOT_CONFIGURED';
  let note = '';

  if (!employee.biometricUserId || !employee.assignedDeviceId) {
    status = 'NOT_CONFIGURED';
    note = 'No biometric device or PIN assigned.';
  } else if (!syncRes) {
    status = 'SYNC_FAILED';
    note = 'Biometric synchronization could not be queued.';
  } else if (syncRes.skipped) {
    if (syncRes.reason === 'DEVICE_ACCESS_CONTROL_SYNC_DISABLED') {
      status = 'UNSUPPORTED_DEVICE';
      note = 'Assigned device does not support remote access-control restrictions; biometric template preserved.';
    } else if (syncRes.reason === 'DEVICE_INACTIVE') {
      status = 'SYNC_FAILED';
      note = 'Assigned biometric device is inactive or disabled.';
    } else if (syncRes.reason === 'NO_DEVICE_OR_PIN') {
      status = 'NOT_CONFIGURED';
      note = 'No biometric device or PIN configured.';
    } else {
      status = 'SYNC_FAILED';
      note = syncRes.reason || 'Access command was skipped.';
    }
  } else {
    status =
      mode === 'SUSPEND'
        ? 'PENDING_RESTRICTION'
        : mode === 'REVOKE'
        ? 'PENDING_REVOCATION'
        : 'PENDING_RESTORATION';
    note =
      mode === 'RESTORE'
        ? 'Access restoration queued; awaiting device confirmation.'
        : 'Access restriction queued; awaiting device confirmation (biometric templates preserved).';
  }

  await Employee.updateOne(
    { _id: employee._id },
    {
      $set: {
        biometricAccessStatus: status,
        biometricAccessNote: note,
        biometricAccessUpdatedAt: now,
      },
    }
  );
  return { status, note };
};

const suspendEmployee = async (
  id,
  { reason = '', effectiveDate = null, endDate = null, notes = '' } = {},
  adminUser = null
) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid employee ID.');
    err.statusCode = 400;
    throw err;
  }

  const employee = await Employee.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!employee) {
    const err = new Error('Employee not found.');
    err.statusCode = 404;
    throw err;
  }
  assertSameTenant(adminUser, employee.tenantId, 'Employee');
  assertAdminBranchAccess(adminUser, employee.branchId);
  await assertSafeAccountModification(employee, adminUser);

  if (employee.employmentStatus === 'SUSPENDED') {
    const err = new Error('Employee is already suspended.');
    err.statusCode = 409;
    throw err;
  }
  if (employee.employmentStatus === 'TERMINATED') {
    const err = new Error('Terminated employees cannot be suspended.');
    err.statusCode = 409;
    throw err;
  }

  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    const err = new Error('Suspension reason is required.');
    err.statusCode = 400;
    throw err;
  }

  const now = new Date();
  const prevStatus = employee.employmentStatus;
  employee.employmentStatus = 'SUSPENDED';
  employee.suspensionDetails = {
    reason: cleanReason,
    effectiveDate: effectiveDate ? new Date(effectiveDate) : now,
    endDate: endDate ? new Date(endDate) : null,
    notes: String(notes || '').trim(),
    suspendedAt: now,
    suspendedBy: adminUser?._id || null,
  };
  employee.updatedBy = adminUser?._id || null;
  employee.statusHistory.push({
    action: 'SUSPENDED',
    fromStatus: prevStatus,
    toStatus: 'SUSPENDED',
    actorUserId: adminUser?._id || null,
    reason: cleanReason,
    timestamp: now,
  });
  await employee.save();

  // Preserve BiometricUserMapping and templates; only restrict device access
  await syncLinkedPortalAccount(employee, 'SUSPENDED').catch(() => {});

  const { syncStaffDeviceAccess } = require('./biometricAccessControlService');
  const syncRes = await syncStaffDeviceAccess({
    subjectType: 'EMPLOYEE',
    subjectId: employee._id,
    name: employee.fullName,
    biometricUserId: employee.biometricUserId,
    assignedDeviceId: employee.assignedDeviceId,
    branchId: employee.branchId,
    allowed: false,
    actorUserId: adminUser?._id || null,
    reason: cleanReason,
    now,
  }).catch(() => null);
  const bioOutcome = await applyBiometricLifecycleOutcome(employee, 'SUSPEND', syncRes);

  const dashboardCache = require('../utils/dashboardCache');
  dashboardCache.invalidateAdminDashboards();

  const updated = await Employee.findById(employee._id)
    .populate('branchId', 'name city code')
    .populate('assignedDeviceId', 'deviceName model serialNumber status')
    .lean();
  return { employee: updated, biometricOutcome: bioOutcome };
};

const terminateEmployee = async (
  id,
  { terminationDate = null, reason = '', notes = '' } = {},
  adminUser = null
) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid employee ID.');
    err.statusCode = 400;
    throw err;
  }

  const employee = await Employee.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!employee) {
    const err = new Error('Employee not found.');
    err.statusCode = 404;
    throw err;
  }
  assertSameTenant(adminUser, employee.tenantId, 'Employee');
  assertAdminBranchAccess(adminUser, employee.branchId);
  await assertSafeAccountModification(employee, adminUser);

  if (employee.employmentStatus === 'TERMINATED') {
    const err = new Error('Employee employment is already terminated.');
    err.statusCode = 409;
    throw err;
  }

  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    const err = new Error('Termination reason is required.');
    err.statusCode = 400;
    throw err;
  }

  const now = new Date();
  const termDate = terminationDate ? new Date(terminationDate) : now;
  const prevStatus = employee.employmentStatus;

  employee.employmentStatus = 'TERMINATED';
  employee.exitDate = termDate;
  employee.terminationDetails = {
    terminationDate: termDate,
    reason: cleanReason,
    notes: String(notes || '').trim(),
    terminatedAt: now,
    terminatedBy: adminUser?._id || null,
  };
  employee.deactivatedAt = now;
  employee.deactivatedBy = adminUser?._id || null;
  employee.deactivationReason = cleanReason;
  employee.updatedBy = adminUser?._id || null;
  employee.statusHistory.push({
    action: 'TERMINATED',
    fromStatus: prevStatus,
    toStatus: 'TERMINATED',
    actorUserId: adminUser?._id || null,
    reason: cleanReason,
    timestamp: now,
  });
  await employee.save();

  await BiometricUserMapping.updateMany(
    { employeeId: employee._id, status: 'ACTIVE' },
    { $set: { status: 'INACTIVE' } }
  );
  await syncLinkedPortalAccount(employee, 'INACTIVE').catch(() => {});

  const { syncStaffDeviceAccess } = require('./biometricAccessControlService');
  const syncRes = await syncStaffDeviceAccess({
    subjectType: 'EMPLOYEE',
    subjectId: employee._id,
    name: employee.fullName,
    biometricUserId: employee.biometricUserId,
    assignedDeviceId: employee.assignedDeviceId,
    branchId: employee.branchId,
    allowed: false,
    actorUserId: adminUser?._id || null,
    reason: cleanReason,
    now,
  }).catch(() => null);
  const bioOutcome = await applyBiometricLifecycleOutcome(employee, 'REVOKE', syncRes);

  const dashboardCache = require('../utils/dashboardCache');
  dashboardCache.invalidateAdminDashboards();

  const updated = await Employee.findById(employee._id)
    .populate('branchId', 'name city code')
    .populate('assignedDeviceId', 'deviceName model serialNumber status')
    .lean();
  return { employee: updated, biometricOutcome: bioOutcome };
};

const queueEmployeeBiometricDeletion = async (employee, { actorUserId = null, reason = 'EMPLOYEE_DELETED' } = {}) => {
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
  const { deviceSupportsAlphanumericPin } = require('./biometricDeviceService');
  const { findSupportedModel } = require('./biometricAdapters/deviceCatalog');
  const deviceSupportsRemoteUserSync = (dev) =>
    Boolean(
      dev?.supportsRemoteEnrollment ||
        dev?.capabilities?.supportsRemoteUserSync ||
        findSupportedModel(dev?.manufacturer, dev?.model)?.capabilities?.supportsRemoteUserSync
    );

  const [enrollments, mappings] = await Promise.all([
    BiometricEnrollment.find({ employeeId: employee._id, tenantId: employee.tenantId }),
    BiometricUserMapping.find({ employeeId: employee._id }).lean(),
  ]);

  const pinSet = new Set();
  if (employee.biometricUserId && String(employee.biometricUserId).trim()) {
    pinSet.add(String(employee.biometricUserId).trim());
  }
  for (const e of enrollments) {
    if (e.biometricUserId && String(e.biometricUserId).trim()) pinSet.add(String(e.biometricUserId).trim());
  }
  for (const m of mappings) {
    if (m.biometricUserId && String(m.biometricUserId).trim()) pinSet.add(String(m.biometricUserId).trim());
  }
  const pins = Array.from(pinSet);

  const deviceIdSet = new Set();
  if (employee.assignedDeviceId) deviceIdSet.add(String(employee.assignedDeviceId));
  for (const id of employee.assignedDeviceIds || []) {
    if (id) deviceIdSet.add(String(id));
  }
  for (const e of enrollments) {
    if (e.assignedDeviceId) deviceIdSet.add(String(e.assignedDeviceId));
  }
  for (const m of mappings) {
    if (m.deviceId) deviceIdSet.add(String(m.deviceId));
  }

  // Cancel any pending/sent provisioning or access-grant commands so stale jobs never recreate this deleted employee
  await Promise.all([
    BiometricDeviceSyncJob.updateMany(
      {
        employeeId: employee._id,
        status: { $in: ['PENDING', 'SENT', 'QUEUED'] },
      },
      { $set: { status: 'CANCELLED', failureReason: `Cancelled on employee deletion (${reason}).` } }
    ),
    pins.length > 0
      ? BiometricDeviceCommand.updateMany(
          {
            tenantId: employee.tenantId,
            targetPin: { $in: pins },
            accessControlAction: { $ne: 'DELETE_USER' },
            status: { $in: ['PENDING', 'SENT'] },
          },
          { $set: { status: 'CANCELLED', error: `Cancelled on employee deletion (${reason}).` } }
        )
      : Promise.resolve(),
    BiometricUserMapping.updateMany(
      { employeeId: employee._id, status: 'ACTIVE' },
      { $set: { status: 'INACTIVE' } }
    ),
  ]);

  if (pins.length === 0 || deviceIdSet.size === 0) {
    return { queuedCommands: 0, devices: [] };
  }

  const devices = await BiometricDevice.find({
    _id: { $in: Array.from(deviceIdSet) },
    tenantId: employee.tenantId,
    isDeleted: { $ne: true },
    status: { $nin: ['DISABLED', 'REPLACED', 'DELETED'] },
  }).lean();

  let queuedCommands = 0;
  const deviceResults = [];
  const now = new Date();

  for (const dev of devices) {
    const devMapping = mappings.find((m) => String(m.deviceId) === String(dev._id) && m.biometricUserId);
    const devEnr = enrollments.find((e) => String(e.assignedDeviceId) === String(dev._id) && e.biometricUserId);
    const pin = String(devMapping?.biometricUserId || devEnr?.biometricUserId || employee.biometricUserId || '').trim();
    if (!pin) continue;

    if (dev.communicationProtocol !== 'ADMS' || !deviceSupportsRemoteUserSync(dev)) {
      deviceResults.push({
        deviceId: String(dev._id),
        deviceName: dev.deviceName,
        pin,
        status: 'UNSUPPORTED_HARDWARE',
      });
      continue;
    }

    const hasLetters = /[A-Za-z]/.test(pin);
    if (hasLetters && !deviceSupportsAlphanumericPin(dev)) {
      deviceResults.push({
        deviceId: String(dev._id),
        deviceName: dev.deviceName,
        pin,
        status: 'DEVICE_PIN_INCOMPATIBLE',
      });
      continue;
    }

    const existingDeleteCmd = await BiometricDeviceCommand.findOne({
      deviceId: dev._id,
      commandType: 'DATA_DELETE_USERINFO',
      targetPin: pin,
      status: { $in: ['PENDING', 'SENT'] },
    }).lean();

    if (existingDeleteCmd) {
      deviceResults.push({
        deviceId: String(dev._id),
        deviceName: dev.deviceName,
        pin,
        commandId: existingDeleteCmd.commandId,
        status: existingDeleteCmd.status === 'SENT' ? 'DELETION_IN_PROGRESS' : 'PENDING_DELETION',
      });
      continue;
    }

    const commandId = `DEL-${pin}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    await BiometricDeviceCommand.create({
      tenantId: employee.tenantId,
      deviceId: dev._id,
      branchId: dev.branchId,
      commandId,
      commandType: 'DATA_DELETE_USERINFO',
      commandPayload: `DATA DELETE USERINFO PIN=${pin}`,
      targetPin: pin,
      accessControlAction: 'DELETE_USER',
      subjectType: 'EMPLOYEE',
      employeeId: employee._id,
      metadata: {
        employeeName: employee.fullName,
        employeeCode: employee.employeeId,
        deletionDate: employee.deletedAt || now,
        reason,
      },
      status: 'PENDING',
      createdBy: actorUserId || null,
    });
    queuedCommands += 1;

    const conn = getDeviceConnectivityInfo(dev, null, now.getTime());
    deviceResults.push({
      deviceId: String(dev._id),
      deviceName: dev.deviceName,
      pin,
      commandId,
      status: conn.isOnline ? 'PENDING_DELETION' : 'DEVICE_OFFLINE',
    });
  }

  for (const enr of enrollments) {
    enr.status = 'REVOKED';
    enr.accessState = 'DENIED';
    enr.accessSyncStatus = queuedCommands > 0 ? 'QUEUED' : 'OUT_OF_SYNC';
    enr.accessDenialReason = reason;
    enr.accessUpdatedAt = now;
    await enr.save().catch(() => {});
  }

  return { queuedCommands, devices: deviceResults };
};

const softDeleteEmployee = async (id, { reason = '' } = {}, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid employee ID.');
    err.statusCode = 400;
    throw err;
  }

  const employee = await Employee.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!employee) {
    const err = new Error('Employee not found.');
    err.statusCode = 404;
    throw err;
  }
  assertSameTenant(adminUser, employee.tenantId, 'Employee');
  assertAdminBranchAccess(adminUser, employee.branchId);
  await assertSafeAccountModification(employee, adminUser);

  const now = new Date();
  const prevStatus = employee.employmentStatus;
  employee.previousEmploymentStatus = prevStatus;
  employee.isDeleted = true;
  employee.deletedAt = now;
  employee.deletedBy = adminUser?._id || null;
  employee.deletionReason = String(reason || '').trim() || 'Moved to Deleted Employees';
  employee.employmentStatus = 'INACTIVE';
  employee.updatedBy = adminUser?._id || null;
  employee.statusHistory.push({
    action: 'DELETED',
    fromStatus: prevStatus,
    toStatus: 'DELETED',
    actorUserId: adminUser?._id || null,
    reason: employee.deletionReason,
    timestamp: now,
  });
  await employee.save();

  await BiometricUserMapping.updateMany(
    { employeeId: employee._id, status: 'ACTIVE' },
    { $set: { status: 'INACTIVE' } }
  );
  await syncLinkedPortalAccount(employee, 'INACTIVE').catch(() => {});

  const deletionResult = await queueEmployeeBiometricDeletion(employee, {
    actorUserId: adminUser?._id || null,
    reason: 'EMPLOYEE_DELETED',
  });

  if (deletionResult.queuedCommands > 0) {
    await Employee.updateOne(
      { _id: employee._id },
      {
        $set: {
          biometricAccessStatus: 'PENDING_REVOCATION',
          biometricAccessNote: `Queued physical user deletion (${deletionResult.queuedCommands} device(s)).`,
          biometricAccessUpdatedAt: now,
        },
      }
    );
  }

  const dashboardCache = require('../utils/dashboardCache');
  dashboardCache.invalidateAdminDashboards();

  return {
    id: employee._id,
    employeeId: employee.employeeId,
    fullName: employee.fullName,
    biometricDeletion: deletionResult,
  };
};

const restoreEmployee = async (id, { reason = '' } = {}, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid employee ID.');
    err.statusCode = 400;
    throw err;
  }

  const employee = await Employee.findOne({ _id: id, isDeleted: true });
  if (!employee) {
    const err = new Error('Deleted employee record not found.');
    err.statusCode = 404;
    throw err;
  }
  assertSameTenant(adminUser, employee.tenantId, 'Employee');
  assertAdminBranchAccess(adminUser, employee.branchId);

  const now = new Date();
  const restoredStatus = VALID_EMPLOYMENT_STATUSES.includes(employee.previousEmploymentStatus)
    ? employee.previousEmploymentStatus
    : 'INACTIVE';

  employee.isDeleted = false;
  employee.deletedAt = null;
  employee.deletedBy = null;
  employee.deletionReason = '';
  employee.employmentStatus = restoredStatus;
  employee.updatedBy = adminUser?._id || null;
  employee.statusHistory.push({
    action: 'RESTORED',
    fromStatus: 'DELETED',
    toStatus: restoredStatus,
    actorUserId: adminUser?._id || null,
    reason: String(reason || '').trim() || `Restored to previous status (${restoredStatus})`,
    timestamp: now,
  });

  // Restore active biometric mapping only if restored status is ACTIVE and no conflict exists
  if (restoredStatus === 'ACTIVE' && employee.biometricUserId && employee.assignedDeviceId) {
    try {
      await assertNoEmployeeBiometricConflict({
        deviceId: employee.assignedDeviceId,
        biometricUserId: employee.biometricUserId,
        excludeEmployeeId: employee._id,
      });
      await BiometricUserMapping.findOneAndUpdate(
        { deviceId: employee.assignedDeviceId, biometricUserId: employee.biometricUserId },
        {
          biometricUserId: employee.biometricUserId,
          subjectType: 'EMPLOYEE',
          employeeId: employee._id,
          deviceId: employee.assignedDeviceId,
          branchId: employee.branchId,
          status: 'ACTIVE',
        },
        { upsert: true, new: true }
      );
    } catch (conflictErr) {
      employee.biometricEnrollmentStatus = 'ERROR';
      employee.biometricError = conflictErr.message;
    }
  }

  await employee.save();

  if (restoredStatus === 'ACTIVE') {
    await syncLinkedPortalAccount(employee, 'ACTIVE').catch(() => {});
    const { syncStaffDeviceAccess } = require('./biometricAccessControlService');
    const syncRes = await syncStaffDeviceAccess({
      subjectType: 'EMPLOYEE',
      subjectId: employee._id,
      name: employee.fullName,
      biometricUserId: employee.biometricUserId,
      assignedDeviceId: employee.assignedDeviceId,
      branchId: employee.branchId,
      allowed: true,
      actorUserId: adminUser?._id || null,
      now,
    }).catch(() => null);
    await applyBiometricLifecycleOutcome(employee, 'RESTORE', syncRes);
  }

  const dashboardCache = require('../utils/dashboardCache');
  dashboardCache.invalidateAdminDashboards();

  return Employee.findById(employee._id)
    .populate('branchId', 'name city code')
    .populate('assignedDeviceId', 'deviceName model serialNumber status')
    .lean();
};

const permanentDeleteEmployee = async (id, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid employee ID.');
    err.statusCode = 400;
    throw err;
  }

  const employee = await Employee.findOne({ _id: id, isDeleted: true });
  if (!employee) {
    const err = new Error('Employee must be moved to Deleted Employees before permanent deletion.');
    err.statusCode = 404;
    throw err;
  }
  assertSameTenant(adminUser, employee.tenantId, 'Employee');
  assertAdminBranchAccess(adminUser, employee.branchId);
  await assertSafeAccountModification(employee, adminUser);

  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const StaffInvitation = require('../models/StaffInvitation');
  const AttendanceNotification = require('../models/AttendanceNotification');
  const TrainerProfile = require('../models/TrainerProfile');
  const TrainerBooking = require('../models/TrainerBooking');
  const TrainingAppointment = require('../models/TrainingAppointment');
  const MigrationRecord = require('../models/MigrationRecord');

  const linkedUser = await findLinkedPortalUser(employee);
  const [attendanceCount, trainerProfile, migrationRefs] = await Promise.all([
    Attendance.countDocuments({ tenantId: employee.tenantId, employeeId: employee._id }),
    linkedUser
      ? TrainerProfile.findOne({ tenantId: employee.tenantId, userId: linkedUser._id }).select('_id').lean()
      : null,
    MigrationRecord.countDocuments({
      tenantId: employee.tenantId,
      entityType: 'STAFF',
      createdEntityId: employee._id,
    }),
  ]);

  if (attendanceCount > 0) {
    const err = new Error(
      `Cannot permanently delete ${employee.fullName}: ${attendanceCount} historical attendance record(s) exist and must be retained.`
    );
    err.statusCode = 409;
    throw err;
  }

  if (trainerProfile) {
    const [bookings, appointments] = await Promise.all([
      TrainerBooking.countDocuments({ trainerId: trainerProfile._id }),
      TrainingAppointment.countDocuments({ trainerId: trainerProfile._id }),
    ]);
    if (bookings > 0 || appointments > 0) {
      const err = new Error(
        `Cannot permanently delete ${employee.fullName}: trainer has ${bookings + appointments} historical training booking(s).`
      );
      err.statusCode = 409;
      throw err;
    }
  }

  if (linkedUser) {
    const err = new Error(
      `Cannot permanently delete ${employee.fullName}: linked portal user account (${linkedUser.email}) must be preserved or unlinked first.`
    );
    err.statusCode = 409;
    throw err;
  }

  // Queue physical device user deletion before cleaning up MongoDB biometric references
  await queueEmployeeBiometricDeletion(employee, {
    actorUserId: adminUser?._id || null,
    reason: 'EMPLOYEE_PERMANENTLY_DELETED',
  }).catch(() => {});

  // Clean up obsolete non-statutory references safely without touching other employees or members
  const IdentityReservation = require('../models/IdentityReservation');
  const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
  await Promise.all([
    BiometricEnrollment.deleteMany({ employeeId: employee._id }),
    BiometricUserMapping.deleteMany({ employeeId: employee._id }),
    BiometricDeviceSyncJob.deleteMany({
      employeeId: employee._id,
      status: { $in: ['PENDING', 'SENT', 'FAILED'] },
    }),
    employee.biometricUserId
      ? BiometricDeviceCommand.updateMany(
          {
            tenantId: employee.tenantId,
            targetPin: employee.biometricUserId,
            accessControlAction: { $ne: 'DELETE_USER' },
            status: { $in: ['PENDING', 'SENT'] },
          },
          { $set: { status: 'CANCELLED' } }
        )
      : Promise.resolve(),
    IdentityReservation.updateMany(
      {
        tenantId: employee.tenantId,
        targetId: employee._id,
      },
      {
        $set: {
          status: 'RETIRED',
          targetId: null,
          sessionId: null,
          quarantineReason: '',
          quarantinedAt: null,
        },
      }
    ),
    StaffInvitation.deleteMany({ employeeId: employee._id }),
    AttendanceNotification.deleteMany({ employeeId: employee._id }),
  ]);

  if (employee.biometricUserId) {
    const { releaseMemberIdForReuse, isValidNumericMemberId } = require('./memberIdService');
    if (isValidNumericMemberId(employee.biometricUserId)) {
      await releaseMemberIdForReuse({
        tenantId: employee.tenantId,
        numericId: employee.biometricUserId,
        quarantineOnBlocked: true,
      }).catch(() => {});
    }
  }

  // Preserve migration audit trail without dangling createdEntityId conflict
  if (migrationRefs > 0) {
    await MigrationRecord.updateMany(
      { tenantId: employee.tenantId, entityType: 'STAFF', createdEntityId: employee._id },
      { $set: { createdEntityId: null } }
    );
  }

  if (employee.profilePhoto) {
    await deleteEmployeePhotoIfLocal(employee.profilePhoto);
  }

  const { recordAuditEvent } = require('./employeeAuditService');
  await recordAuditEvent({
    actor: adminUser,
    actorUserId: adminUser?._id || null,
    actorRole: adminUser?.role || 'ADMIN',
    action: 'EMPLOYEE_PERMANENTLY_DELETED',
    module: 'EMPLOYEES',
    targetEntity: 'Employee',
    targetId: String(employee._id),
    entityDisplayId: employee.employeeId || '',
    entityName: employee.fullName || '',
    tenantId: employee.tenantId,
    branchId: employee.branchId || null,
    changedFields: ['permanentlyDeleted'],
    previousState: {
      employeeId: employee.employeeId,
      fullName: employee.fullName,
      biometricUserId: employee.biometricUserId || '',
      assignedDeviceId: employee.assignedDeviceId ? String(employee.assignedDeviceId) : '',
      assignedDeviceIds: (employee.assignedDeviceIds || []).map((d) => String(d)),
    },
    reason: employee.deletionReason || 'Permanently deleted',
    severity: 'CRITICAL',
  }).catch(() => {});

  await Employee.deleteOne({ _id: employee._id });

  const dashboardCache = require('../utils/dashboardCache');
  dashboardCache.invalidateAdminDashboards(employee.tenantId || null);

  return { deleted: true, employeeId: employee.employeeId, fullName: employee.fullName };
};

const runBulkEmployeeJob = async (jobId, adminUser) => {
  const BulkEmployeeJob = require('../models/BulkEmployeeJob');
  const job = await BulkEmployeeJob.findById(jobId);
  if (!job || job.status !== 'QUEUED') return;

  job.status = 'PROCESSING';
  job.startedAt = new Date();
  await job.save();

  const results = [];
  let successCount = 0;
  let failedCount = 0;

  try {
    const ids = job.employeeObjectIds || [];
    const BATCH_SIZE = 10;

    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      const batch = ids.slice(i, i + BATCH_SIZE);
      for (const empId of batch) {
        const emp = await Employee.findById(empId).select('employeeId fullName').lean();
        const empCode = emp?.employeeId || '';
        const empName = emp?.fullName || 'Unknown';
        try {
          if (job.action === 'SUSPEND') {
            await suspendEmployee(empId, job.payload || {}, adminUser);
          } else if (job.action === 'REACTIVATE') {
            await reactivateEmployee(empId, job.payload || {}, adminUser);
          } else if (job.action === 'DELETE') {
            await softDeleteEmployee(empId, job.payload || {}, adminUser);
          } else if (job.action === 'RESTORE') {
            await restoreEmployee(empId, job.payload || {}, adminUser);
          } else if (job.action === 'PERMANENT_DELETE') {
            await permanentDeleteEmployee(empId, adminUser);
          }
          successCount++;
          results.push({ employeeObjectId: empId, employeeId: empCode, fullName: empName, success: true, message: 'Completed' });
        } catch (err) {
          failedCount++;
          results.push({
            employeeObjectId: empId,
            employeeId: empCode,
            fullName: empName,
            success: false,
            message: err.message || 'Operation failed',
          });
        }
      }

      await BulkEmployeeJob.updateOne(
        { _id: job._id },
        {
          $set: {
            processedCount: results.length,
            successCount,
            failedCount,
            results,
          },
        }
      );
    }

    await BulkEmployeeJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: 'COMPLETED',
          processedCount: results.length,
          successCount,
          failedCount,
          results,
          completedAt: new Date(),
        },
      }
    );
  } catch (fatalErr) {
    await BulkEmployeeJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: 'FAILED',
          error: fatalErr.message || 'Bulk job failed unexpectedly.',
          completedAt: new Date(),
        },
      }
    );
  }
};

const startBulkEmployeeLifecycleJob = async (
  { action, employeeIds = [], selectAllMatching = false, filters = {}, payload = {} },
  adminUser = null
) => {
  const BulkEmployeeJob = require('../models/BulkEmployeeJob');
  const tenantId = getTenantId(adminUser);
  const VALID_ACTIONS = ['SUSPEND', 'REACTIVATE', 'DELETE', 'RESTORE', 'PERMANENT_DELETE'];
  const cleanAction = String(action || '').toUpperCase();
  if (!VALID_ACTIONS.includes(cleanAction)) {
    const err = new Error('Invalid bulk action.');
    err.statusCode = 400;
    throw err;
  }

  const existingActive = await BulkEmployeeJob.findOne({
    tenantId,
    status: { $in: ['QUEUED', 'PROCESSING'] },
  }).lean();
  if (existingActive) {
    const err = new Error('Another bulk employee operation is already in progress. Please wait for it to finish.');
    err.statusCode = 409;
    throw err;
  }

  let targetIds = [];
  if (selectAllMatching) {
    const branchObjectId = await resolveScopedBranchFilter(filters.branchId, adminUser);
    const isDeletedScope = ['RESTORE', 'PERMANENT_DELETE'].includes(cleanAction);
    const q = {
      ...getTenantFilter(adminUser),
      isDeleted: isDeletedScope ? true : { $ne: true },
      ...(branchObjectId ? { branchId: branchObjectId } : {}),
    };
    if (filters.department && filters.department !== 'ALL') q.department = filters.department.trim();
    if (filters.employmentStatus && filters.employmentStatus !== 'ALL') {
      if (isDeletedScope) q.previousEmploymentStatus = filters.employmentStatus.toUpperCase();
      else q.employmentStatus = filters.employmentStatus.toUpperCase();
    }
    if (filters.search && filters.search.trim()) {
      const safe = filters.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(safe, 'i');
      q.$or = [{ fullName: regex }, { employeeId: regex }, { biometricUserId: regex }, { phone: regex }];
    }
    const matched = await Employee.find(q).select('_id').lean();
    targetIds = matched.map((m) => m._id);
  } else {
    targetIds = Array.from(new Set((employeeIds || []).filter((id) => mongoose.Types.ObjectId.isValid(id))));
  }

  if (targetIds.length === 0) {
    const err = new Error('No eligible employees selected.');
    err.statusCode = 400;
    throw err;
  }

  const job = await BulkEmployeeJob.create({
    tenantId,
    actorUserId: adminUser._id,
    action: cleanAction,
    status: 'QUEUED',
    employeeObjectIds: targetIds,
    payload,
    totalCount: targetIds.length,
    processedCount: 0,
    successCount: 0,
    failedCount: 0,
  });

  setImmediate(() => {
    runBulkEmployeeJob(job._id, adminUser).catch((e) => {
      console.error('Bulk employee job runner error:', e.message);
    });
  });

  return {
    jobId: String(job._id),
    action: job.action,
    status: job.status,
    totalCount: job.totalCount,
  };
};

const getBulkEmployeeJobStatus = async (jobId, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(jobId)) {
    const err = new Error('Invalid bulk job ID.');
    err.statusCode = 400;
    throw err;
  }
  const BulkEmployeeJob = require('../models/BulkEmployeeJob');
  const tenantId = getTenantId(adminUser);
  const job = await BulkEmployeeJob.findOne({ _id: jobId, tenantId }).lean();
  if (!job) {
    const err = new Error('Bulk operation job not found.');
    err.statusCode = 404;
    throw err;
  }
  return job;
};

module.exports = {
  previewNextEmployeeId,
  getNextEmployeeId,
  getEmployeeFormOptions,
  checkDuplicateEmployee,
  getDeviceRegisteredUsers,
  getEmployeeOverview,
  listEmployees,
  getEmployeeById,
  getEmployeeAttendance,
  createEmployee,
  updateEmployee,
  updateEmployeeBiometric,
  deactivateEmployee,
  reactivateEmployee,
  suspendEmployee,
  terminateEmployee,
  softDeleteEmployee,
  restoreEmployee,
  permanentDeleteEmployee,
  startBulkEmployeeLifecycleJob,
  getBulkEmployeeJobStatus,
};
