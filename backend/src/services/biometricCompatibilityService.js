const mongoose = require('mongoose');
const { findSupportedModel } = require('./biometricAdapters/deviceCatalog');

/**
 * Biometric Hardware Compatibility Validation Layer
 *
 * Validates whether a canonical GymOS Member ID can be used directly as the
 * biometric User ID (PIN) on a specific biometric device without silent truncation,
 * transformation, or overwriting existing device records.
 */

const CONTROL_CHAR_RE = /[\r\n\t\0]/;

const DEFAULT_PIN_CONSTRAINTS = Object.freeze({
  pinFormat: 'NUMERIC_ONLY',
  minPinLength: 1,
  maxPinLength: 9,
  maxPinValue: 999999999,
  allowLeadingZeros: false,
  allowAlphanumeric: false,
  reservedPins: ['0'],
});

const getDevicePinConstraints = (device) => {
  const modelSpec = device ? findSupportedModel(device.manufacturer, device.model) : null;
  const catalogConstraints = modelSpec?.pinConstraints || {};
  const deviceConstraints = device?.capabilities?.pinConstraints || device?.pinConstraints || {};

  const testPin = String(process.env.BIOMETRIC_TEST_PIN || '9999').trim();
  const baseReserved = new Set([
    ...DEFAULT_PIN_CONSTRAINTS.reservedPins,
    ...(Array.isArray(catalogConstraints.reservedPins) ? catalogConstraints.reservedPins : []),
    ...(Array.isArray(deviceConstraints.reservedPins) ? deviceConstraints.reservedPins : []),
  ]);
  if (testPin) baseReserved.add(testPin);

  const allowLeadingZeros = Boolean(deviceConstraints.allowLeadingZeros || catalogConstraints.allowLeadingZeros);
  const allowAlphanumeric = Boolean(deviceConstraints.allowAlphanumeric || catalogConstraints.allowAlphanumeric);
  const pinFormat = allowAlphanumeric
    ? 'ALPHANUMERIC'
    : (deviceConstraints.pinFormat || catalogConstraints.pinFormat || DEFAULT_PIN_CONSTRAINTS.pinFormat);
  const maxPinLength =
    Math.max(Number(deviceConstraints.maxPinLength || 0), Number(catalogConstraints.maxPinLength || 0)) ||
    DEFAULT_PIN_CONSTRAINTS.maxPinLength;

  return {
    pinFormat,
    minPinLength: Number(deviceConstraints.minPinLength || catalogConstraints.minPinLength || DEFAULT_PIN_CONSTRAINTS.minPinLength),
    maxPinLength,
    maxPinValue: Number(deviceConstraints.maxPinValue || catalogConstraints.maxPinValue || DEFAULT_PIN_CONSTRAINTS.maxPinValue),
    allowLeadingZeros,
    allowAlphanumeric,
    reservedPins: Array.from(baseReserved),
  };
};

/**
 * Validates a canonical Member ID against a target device's hardware PIN constraints
 * and existing device-level user records/mappings.
 *
 * Never silently truncates or transforms the identifier.
 */
const validateMemberIdForDevice = async ({
  memberId,
  device,
  clientProfileId = null,
  excludeEnrollmentId = null,
}) => {
  const raw = String(memberId ?? '');
  if (CONTROL_CHAR_RE.test(raw)) {
    return {
      compatible: false,
      pin: null,
      reasonCode: 'INVALID_CONTROL_CHARS',
      reason: 'Member ID contains control characters unsupported by biometric hardware.',
      requiresFallbackMapping: true,
    };
  }

  const clean = raw.trim();
  if (!clean) {
    return {
      compatible: false,
      pin: null,
      reasonCode: 'EMPTY_ID',
      reason: 'Member ID is empty.',
      requiresFallbackMapping: true,
    };
  }

  const constraints = getDevicePinConstraints(device);

  if (!constraints.allowAlphanumeric && !/^\d+$/.test(clean)) {
    return {
      compatible: false,
      pin: null,
      reasonCode: 'ALPHANUMERIC_UNSUPPORTED',
      reason: `Device ${device?.manufacturer || ''} ${device?.model || ''} requires a numeric-only PIN; legacy ID "${clean}" is alphanumeric.`,
      requiresFallbackMapping: true,
      constraints,
    };
  }

  if (!constraints.allowLeadingZeros && /^0\d*/.test(clean)) {
    return {
      compatible: false,
      pin: null,
      reasonCode: 'LEADING_ZERO_UNSUPPORTED',
      reason: `Device ${device?.manufacturer || ''} ${device?.model || ''} does not support leading zeros in biometric PINs.`,
      requiresFallbackMapping: true,
      constraints,
    };
  }

  if (clean.length < constraints.minPinLength || clean.length > constraints.maxPinLength) {
    return {
      compatible: false,
      pin: null,
      reasonCode: 'PIN_LENGTH_EXCEEDED',
      reason: `Member ID "${clean}" (${clean.length} chars) exceeds device PIN length limits (${constraints.minPinLength}-${constraints.maxPinLength}).`,
      requiresFallbackMapping: true,
      constraints,
    };
  }

  if (/^\d+$/.test(clean)) {
    const numVal = Number(clean);
    if (!Number.isSafeInteger(numVal) || numVal <= 0 || numVal > constraints.maxPinValue) {
      return {
        compatible: false,
        pin: null,
        reasonCode: 'PIN_VALUE_OUT_OF_RANGE',
        reason: `Member ID "${clean}" exceeds device maximum PIN value (${constraints.maxPinValue}).`,
        requiresFallbackMapping: true,
        constraints,
      };
    }
  }

  if (constraints.reservedPins.includes(clean)) {
    return {
      compatible: false,
      pin: null,
      reasonCode: 'RESERVED_PIN',
      reason: `Member ID "${clean}" is in the device's reserved PIN range.`,
      requiresFallbackMapping: true,
      constraints,
    };
  }

  if (device?._id) {
    const BiometricUserMapping = mongoose.model('BiometricUserMapping');
    const BiometricEnrollment = mongoose.model('BiometricEnrollment');

    const [existingMapping, existingEnrollment] = await Promise.all([
      BiometricUserMapping.findOne({
        deviceId: device._id,
        biometricUserId: clean,
      }).lean(),
      BiometricEnrollment.findOne({
        assignedDeviceId: device._id,
        biometricUserId: clean,
        status: { $nin: ['REJECTED', 'REVOKED', 'FAILED'] },
        ...(excludeEnrollmentId ? { _id: { $ne: excludeEnrollmentId } } : {}),
      }).lean(),
    ]);

    const mappedToDifferentClient =
      existingMapping &&
      (!clientProfileId ||
        existingMapping.subjectType !== 'CLIENT' ||
        String(existingMapping.clientProfileId || '') !== String(clientProfileId));

    const enrolledToDifferentClient =
      existingEnrollment &&
      (!clientProfileId ||
        existingEnrollment.subjectType !== 'CLIENT' ||
        String(existingEnrollment.clientProfileId || '') !== String(clientProfileId));

    if (mappedToDifferentClient || enrolledToDifferentClient) {
      return {
        compatible: false,
        pin: null,
        reasonCode: 'DEVICE_PIN_COLLISION',
        reason: `Biometric PIN "${clean}" is already assigned to another user on device ${device.deviceName || device.serialNumber || device._id}.`,
        requiresFallbackMapping: true,
        constraints,
      };
    }
  }

  return {
    compatible: true,
    pin: clean,
    reasonCode: null,
    reason: null,
    requiresFallbackMapping: false,
    constraints,
  };
};

module.exports = {
  DEFAULT_PIN_CONSTRAINTS,
  getDevicePinConstraints,
  validateMemberIdForDevice,
};
