/**
 * Capability-Based Biometric Device Adapter Catalog (Phase 5)
 *
 * Separates manufacturer, model, protocol, capabilities, and model-specific
 * configuration guides so new eSSL / ZKTeco models can be added cleanly
 * without hardcoding X2008 assumptions across the platform.
 */

const SUPPORTED_DEVICE_MODELS = [
  {
    id: 'essl-x2008',
    manufacturer: 'eSSL',
    model: 'X2008',
    displayName: 'eSSL X2008 (Face + Fingerprint ADMS)',
    protocols: ['ADMS'],
    defaultPort: 8081,
    verifiedWithHardware: true,
    capabilities: {
      supportsAdms: true,
      supportsFace: true,
      supportsFingerprint: true,
      supportsCard: true,
      supportsAccessControl: true,
      supportsRelayControl: true,
      supportsRemoteUserSync: true,
      supportsRemoteEnrollment: false,
      supportsCheckInOut: true,
      accessGroupModel: 'GROUP_1_GRANT_2_DENY_TZ0',
    },
    accessControlProfile: {
      allowed: { grp: 1, tz: '0000000100000000', action: 'RESTORE_ACCESS' },
      denied: { grp: 2, tz: '0000000000000000', action: 'REVOKE_ACCESS' },
      supportsRemoteTzProvisioning: false,
      manualSetupSummary:
        'Configure Access Control on terminal: Time Zone 1 = 00:00–23:59 (All Days), Time Zone 0 = No Access, Access Group 1 = TZ 1 (Active), Access Group 2 = TZ 0 (Denied).',
      manualSteps: [
        'Menu → Access Control → Time Zone Settings → Verify TZ 1 is 00:00–23:59 for all days.',
        'Menu → Access Control → Time Zone Settings → Verify TZ 0 has no active intervals (00:00–00:00).',
        'Menu → Access Control → Access Group → Set Group 1 to TZ 1 (Active Members) and Group 2 to TZ 0 (Expired/Denied Members).',
        'Test physical relay lock with a denied test PIN before enabling Hardware Relay Verified.',
      ],
    },
    pinConstraints: {
      pinFormat: 'NUMERIC_ONLY',
      minPinLength: 1,
      maxPinLength: 9,
      maxPinValue: 999999999,
      allowLeadingZeros: false,
      allowAlphanumeric: false,
      reservedPins: ['0'],
    },
    discoveryHints: {
      ipLocation: 'Menu → Comm. → Ethernet → IP Address',
      serialLocation: 'Menu → System Info → Device Info → Serial Number (or back sticker)',
      admsMenuPath: 'Menu → Comm. → Cloud Server Setting (ADMS)',
    },
  },
  {
    id: 'essl-k30',
    manufacturer: 'eSSL',
    model: 'K30',
    displayName: 'eSSL K30 (Fingerprint Attendance Terminal)',
    protocols: ['ADMS'],
    defaultPort: 8081,
    verifiedWithHardware: false,
    capabilities: {
      supportsAdms: true,
      supportsFace: false,
      supportsFingerprint: true,
      supportsCard: true,
      supportsAccessControl: false,
      supportsRelayControl: false,
      supportsRemoteUserSync: true,
      supportsRemoteEnrollment: false,
      supportsCheckInOut: true,
      accessGroupModel: 'NONE',
    },
    discoveryHints: {
      ipLocation: 'Menu → Comm. → Ethernet → IP Address',
      serialLocation: 'Menu → System Info → Device Info → Serial No.',
      admsMenuPath: 'Menu → Comm. → ADMS / Cloud Server Setting',
    },
  },
  {
    id: 'essl-k90-pro',
    manufacturer: 'eSSL',
    model: 'K90 Pro',
    displayName: 'eSSL K90 Pro (Fingerprint + Card Terminal)',
    protocols: ['ADMS'],
    defaultPort: 8081,
    verifiedWithHardware: false,
    capabilities: {
      supportsAdms: true,
      supportsFace: false,
      supportsFingerprint: true,
      supportsCard: true,
      supportsAccessControl: false,
      supportsRelayControl: false,
      supportsRemoteUserSync: true,
      supportsRemoteEnrollment: false,
      supportsCheckInOut: true,
      accessGroupModel: 'NONE',
    },
    discoveryHints: {
      ipLocation: 'Menu → Comm. → Ethernet → IP Address',
      serialLocation: 'Menu → System Info → Device Info → Serial No.',
      admsMenuPath: 'Menu → Comm. → Cloud Server Setting',
    },
  },
  {
    id: 'zkteco-speedface-v5l',
    manufacturer: 'ZKTeco',
    model: 'SpeedFace-V5L',
    displayName: 'ZKTeco SpeedFace-V5L (Visible Light Face + Access)',
    protocols: ['ADMS'],
    defaultPort: 8081,
    verifiedWithHardware: false,
    capabilities: {
      supportsAdms: true,
      supportsFace: true,
      supportsFingerprint: true,
      supportsCard: true,
      supportsAccessControl: true,
      supportsRelayControl: true,
      supportsRemoteUserSync: true,
      supportsRemoteEnrollment: false,
      supportsCheckInOut: true,
      accessGroupModel: 'GROUP_1_GRANT_2_DENY_TZ0',
    },
    accessControlProfile: {
      allowed: { grp: 1, tz: '0000000100000000', action: 'RESTORE_ACCESS' },
      denied: { grp: 2, tz: '0000000000000000', action: 'REVOKE_ACCESS' },
      supportsRemoteTzProvisioning: false,
      manualSetupSummary:
        'Configure Access Control on terminal: Time Zone 1 = 00:00–23:59 (All Days), Time Zone 0 = No Access, Access Group 1 = TZ 1 (Active), Access Group 2 = TZ 0 (Denied).',
      manualSteps: [
        'Main Menu → Access Control → Time Rule → Verify TZ 1 is 00:00–23:59 for all days.',
        'Main Menu → Access Control → Time Rule → Verify TZ 0 has no active intervals.',
        'Main Menu → Access Control → Access Group → Set Group 1 to TZ 1 and Group 2 to TZ 0.',
        'Test physical door/turnstile relay with a denied test PIN before enabling Hardware Relay Verified.',
      ],
    },
    pinConstraints: {
      pinFormat: 'NUMERIC_ONLY',
      minPinLength: 1,
      maxPinLength: 9,
      maxPinValue: 999999999,
      allowLeadingZeros: false,
      allowAlphanumeric: false,
      reservedPins: ['0'],
    },
    discoveryHints: {
      ipLocation: 'Main Menu → Comm. → Ethernet → IP Address',
      serialLocation: 'Main Menu → System Info → Device Info → Serial Number',
      admsMenuPath: 'Main Menu → Comm. → Cloud Server Setting',
    },
  },
  {
    id: 'zkteco-mb460',
    manufacturer: 'ZKTeco',
    model: 'MB460',
    displayName: 'ZKTeco MB460 (Multi-Bio Attendance Terminal)',
    protocols: ['ADMS'],
    defaultPort: 8081,
    verifiedWithHardware: false,
    capabilities: {
      supportsAdms: true,
      supportsFace: true,
      supportsFingerprint: true,
      supportsCard: true,
      supportsAccessControl: false,
      supportsRelayControl: false,
      supportsRemoteUserSync: true,
      supportsRemoteEnrollment: false,
      supportsCheckInOut: true,
      accessGroupModel: 'NONE',
    },
    discoveryHints: {
      ipLocation: 'Menu → Comm. → Ethernet → IP Address',
      serialLocation: 'Menu → System Info → Device Info → Serial No.',
      admsMenuPath: 'Menu → Comm. → Cloud Server Setting',
    },
  },
];

const DEFAULT_UNSUPPORTED_CAPABILITIES = {
  supportsAdms: false,
  supportsFace: false,
  supportsFingerprint: false,
  supportsCard: false,
  supportsAccessControl: false,
  supportsRelayControl: false,
  supportsRemoteUserSync: false,
  supportsRemoteEnrollment: false,
  supportsCheckInOut: true,
  accessGroupModel: 'NONE',
};

function findSupportedModel(manufacturer = '', model = '') {
  const cleanMfg = String(manufacturer || '').trim().toLowerCase();
  const cleanModel = String(model || '').trim().toLowerCase();
  if (!cleanMfg || !cleanModel) return null;
  return (
    SUPPORTED_DEVICE_MODELS.find(
      (entry) =>
        entry.manufacturer.toLowerCase() === cleanMfg &&
        entry.model.toLowerCase() === cleanModel
    ) || null
  );
}

function getDeviceCapabilities(manufacturer = '', model = '') {
  const matched = findSupportedModel(manufacturer, model);
  if (!matched) {
    return {
      isSupportedModel: false,
      verifiedWithHardware: false,
      adapterId: 'unsupported',
      protocols: [],
      capabilities: { ...DEFAULT_UNSUPPORTED_CAPABILITIES },
      compatibilityMessage:
        `Model "${manufacturer || 'Unknown'} ${model || 'Unknown'}" is not in the verified supported device catalog. ` +
        'Verify ADMS push compatibility before enabling automated sync or access control.',
    };
  }

  return {
    isSupportedModel: true,
    verifiedWithHardware: matched.verifiedWithHardware,
    adapterId: matched.id,
    protocols: [...matched.protocols],
    capabilities: { ...matched.capabilities },
    compatibilityMessage: matched.verifiedWithHardware
      ? `${matched.displayName} is hardware-verified for production ADMS operation.`
      : `${matched.displayName} uses standard ADMS push adapter; verify physical terminal sync during onboarding.`,
  };
}

function generateDeviceConfigurationGuide({
  manufacturer = '',
  model = '',
  communicationMethod = 'BRIDGE_ADMS',
  bridgeHost = '<BRIDGE_LAN_IP>',
  bridgePort = 8081,
  cloudServerUrl = '<CLOUD_ADMS_HOST>',
  serialNumber = '<DEVICE_SERIAL>',
} = {}) {
  const matched = findSupportedModel(manufacturer, model);
  const cleanMethod = String(communicationMethod || 'BRIDGE_ADMS').toUpperCase();

  if (!matched) {
    return {
      supported: false,
      manufacturer,
      model,
      communicationMethod: cleanMethod,
      compatibilityMessage:
        `Unsupported or unverified device model (${manufacturer || 'Unknown'} ${model || 'Unknown'}). ` +
        'Only verified eSSL and ZKTeco ADMS models have automated setup guides. Please select a supported model or contact support.',
      steps: [],
    };
  }

  const targetHost = cleanMethod === 'DIRECT_ADMS' ? cloudServerUrl : bridgeHost;
  const targetPort = cleanMethod === 'DIRECT_ADMS' ? 443 : Number(bridgePort) || matched.defaultPort;
  const enableHttps = cleanMethod === 'DIRECT_ADMS' ? 'ON (HTTPS)' : 'OFF (HTTP on local LAN)';

  const steps = [
    {
      step: 1,
      title: 'Identify Device IP Address',
      instruction: `On the ${matched.manufacturer} ${matched.model} terminal, navigate to: ${matched.discoveryHints.ipLocation}. Note the LAN IPv4 address (e.g. 192.168.1.x) and ensure DHCP or a static IP on the gym LAN is active.`,
    },
    {
      step: 2,
      title: 'Locate Device Serial Number',
      instruction: `Navigate to: ${matched.discoveryHints.serialLocation}. Confirm the serial number matches "${serialNumber}" (case-insensitive).`,
    },
    {
      step: 3,
      title: 'Configure Network & Gateway',
      instruction:
        cleanMethod === 'BRIDGE_ADMS'
          ? 'Ensure the terminal and the Windows PC running Man & Machine ADMS Bridge are on the same local subnet (LAN/VLAN) and can ping each other.'
          : 'Ensure the terminal has outbound internet access (DNS + Gateway configured) so it can reach the cloud server.',
    },
    {
      step: 4,
      title: 'Set ADMS / Cloud Server Address & Port',
      instruction: `Open ${matched.discoveryHints.admsMenuPath}. Set Server Mode = ADMS, Enable Domain Name = ${cleanMethod === 'DIRECT_ADMS' ? 'ON' : 'OFF'}, Server Address = ${targetHost}, Server Port = ${targetPort}, HTTPS = ${enableHttps}.`,
    },
    {
      step: 5,
      title: 'Enable Real-Time Push Communication',
      instruction:
        'Enable Push / Realtime upload on the device (Upload Interval = 1, Realtime = ON). Save settings and restart the terminal if prompted.',
    },
    {
      step: 6,
      title: 'Verify Communication',
      instruction:
        'Wait 10–30 seconds for the device to send its initial GET /iclock/cdata handshake and GET /iclock/getrequest heartbeat. Click "Verify Communication" in the wizard.',
    },
  ];

  if (matched.capabilities.supportsAccessControl) {
    steps.push({
      step: 7,
      title: 'Access Control Capability Notice',
      instruction:
        'This model supports access-control group commands, but physical door/turnstile relay control remains disabled until you complete a hardware relay verification test.',
    });
  } else {
    steps.push({
      step: 7,
      title: 'Attendance-Only Terminal Notice',
      instruction:
        `${matched.manufacturer} ${matched.model} is configured for attendance tracking and user sync only (relay door unlock commands are not supported on this model).`,
    });
  }

  return {
    supported: true,
    verifiedWithHardware: matched.verifiedWithHardware,
    manufacturer: matched.manufacturer,
    model: matched.model,
    displayName: matched.displayName,
    communicationMethod: cleanMethod,
    capabilities: { ...matched.capabilities },
    steps,
  };
}

/**
 * Centralized, device-specific access configuration resolver.
 * Never assumes Grp=0 or Grp=2 universally denies access without checking model/capabilities.
 */
function resolveDeviceAccessConfig(device = null) {
  const matched = findSupportedModel(device?.manufacturer, device?.model);
  const isKnownAttendanceOnly = Boolean(matched && !matched.capabilities?.supportsAccessControl);
  const supportsAccessControl = Boolean(
    device?.capabilities?.supportsAccessControl ||
      matched?.capabilities?.supportsAccessControl ||
      (!isKnownAttendanceOnly && device?.accessControlSyncEnabled)
  );
  const supportsAdms = Boolean(
    device?.capabilities?.supportsAdms || matched?.capabilities?.supportsAdms || device?.communicationProtocol === 'ADMS'
  );
  const allowLeadingZeros = Boolean(
    device?.capabilities?.pinConstraints?.allowLeadingZeros ||
      device?.capabilities?.allowLeadingZeros ||
      matched?.pinConstraints?.allowLeadingZeros
  );
  const allowAlphanumeric = Boolean(
    device?.capabilities?.pinConstraints?.allowAlphanumeric ||
      device?.capabilities?.allowAlphanumeric ||
      matched?.pinConstraints?.allowAlphanumeric
  );
  const accessGroupModel =
    device?.capabilities?.accessGroupModel && device.capabilities.accessGroupModel !== 'NONE'
      ? device.capabilities.accessGroupModel
      : matched?.capabilities?.accessGroupModel || (supportsAccessControl ? 'GROUP_1_GRANT_2_DENY_TZ0' : 'NONE');

  const profile = matched?.accessControlProfile || null;
  const isZeroRevoke = accessGroupModel === 'GROUP_1_GRANT_0_REVOKE';
  const allowed = profile?.allowed || { grp: 1, tz: '0000000100000000', action: 'RESTORE_ACCESS' };
  const denied = profile?.denied || {
    grp: isZeroRevoke ? 0 : 2,
    tz: '0000000000000000',
    action: 'REVOKE_ACCESS',
  };

  return {
    supportsAccessControl,
    supportsAdms,
    allowLeadingZeros,
    allowAlphanumeric,
    accessGroupModel,
    allowed,
    denied,
    supportsRemoteTzProvisioning: Boolean(profile?.supportsRemoteTzProvisioning),
    requiresManualTzSetup: supportsAccessControl && !profile?.supportsRemoteTzProvisioning,
    manualSetupSummary:
      profile?.manualSetupSummary ||
      (supportsAccessControl
        ? 'Ensure Time Zone 1 is 24/7, Time Zone 0 is empty, Group 1 uses TZ 1, and Group 2 uses TZ 0 on the terminal.'
        : 'Attendance-only device: physical door relay access control is not supported on this model.'),
    manualSteps: profile?.manualSteps || [],
    isSupportedModel: Boolean(matched),
    verifiedWithHardware: Boolean(matched?.verifiedWithHardware),
  };
}

module.exports = {
  SUPPORTED_DEVICE_MODELS,
  findSupportedModel,
  getDeviceCapabilities,
  resolveDeviceAccessConfig,
  generateDeviceConfigurationGuide,
};
