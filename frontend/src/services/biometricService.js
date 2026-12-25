import authService from './auth.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

class BiometricService {
  getAuthHeaders() {
    const token =
      (authService && typeof authService.getToken === 'function' ? authService.getToken() : null) ||
      localStorage.getItem('mm_auth_token') ||
      '';
    return {
      'Content-Type': 'application/json',
      Authorization: token ? `Bearer ${token}` : '',
    };
  }

  async request(endpoint, options = {}) {
    const url = `${API_BASE_URL}/biometric${endpoint}`;
    const response = await fetch(url, {
      ...options,
      headers: { ...this.getAuthHeaders(), ...options.headers },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) {
        authService.logout();
        window.location.href = '/login';
      }
      throw new Error(data.message || `Request failed (${response.status})`);
    }
    return data;
  }

  getSetupContext(branchId = '') {
    const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    return this.request(`/setup-context${qs}`);
  }

  getPendingDevices(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/pending-devices${qs ? `?${qs}` : ''}`);
  }

  dismissPendingDevice(id) {
    return this.request(`/pending-devices/${id}/dismiss`, { method: 'POST' });
  }

  registerDeviceAssisted(payload) {
    return this.request('/devices/register-assisted', { method: 'POST', body: JSON.stringify(payload) });
  }

  verifyDeviceSetup(id) {
    return this.request(`/devices/${id}/verify-setup`, { method: 'POST' });
  }

  getDevices(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/devices${qs ? `?${qs}` : ''}`);
  }

  registerDevice(payload) {
    return this.request('/devices', { method: 'POST', body: JSON.stringify(payload) });
  }

  getDeviceDetails(id) {
    return this.request(`/devices/${id}`);
  }

  getDeviceHealth(id) {
    return this.request(`/devices/${id}/health`);
  }

  getDeviceReplacePreview(id) {
    return this.request(`/devices/${id}/replace-preview`);
  }

  replaceDevice(id, payload) {
    return this.request(`/devices/${id}/replace`, { method: 'POST', body: JSON.stringify(payload) });
  }

  getDeviceMappings(id, params = {}) {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/devices/${id}/mappings${qs ? `?${qs}` : ''}`);
  }

  reconcileDeviceMappings(id) {
    return this.request(`/devices/${id}/mappings/reconcile`, { method: 'POST' });
  }

  getDeviceLogs(id, params = {}) {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/devices/${id}/logs${qs ? `?${qs}` : ''}`);
  }

  updateDevice(id, payload) {
    return this.request(`/devices/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  }

  getDeviceDeletePreview(id) {
    return this.request(`/devices/${id}/delete-preview`);
  }

  deleteDevice(id, payload = {}) {
    return this.request(`/devices/${id}`, { method: 'DELETE', body: JSON.stringify(payload) });
  }

  toggleDevice(id, isActive) {
    return this.request(`/devices/${id}/toggle`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    });
  }

  testConnection(id) {
    return this.request(`/devices/${id}/test-connection`, { method: 'POST' });
  }

  syncDevice(id) {
    return this.request(`/devices/${id}/sync`, { method: 'POST' });
  }

  mapUser(payload) {
    return this.request('/mappings', { method: 'POST', body: JSON.stringify(payload) });
  }

  unmapUser(mappingId) {
    return this.request(`/mappings/${mappingId}`, { method: 'DELETE' });
  }

  getAttendance(params = {}) {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== 'ALL') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/attendance${qs ? `?${qs}` : ''}`);
  }

  getClientLogs(clientId, params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/clients/${clientId}/logs${qs ? `?${qs}` : ''}`);
  }

  getEnrollmentOverview(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/enrollments/overview${qs ? `?${qs}` : ''}`);
  }

  listEnrollments(params = {}) {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== 'ALL') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/enrollments${qs ? `?${qs}` : ''}`);
  }

  getEnrollmentDetails(id) {
    return this.request(`/enrollments/${id}`);
  }

  completeManualEnrollment(payload) {
    const ep = payload.enrollmentId ? `/enrollments/${payload.enrollmentId}/manual-complete` : '/enrollments/manual';
    return this.request(ep, { method: 'POST', body: JSON.stringify(payload) });
  }

  confirmPhysicalFaceEnrollment(id, payload = {}) {
    return this.request(`/enrollments/${id}/confirm-face`, { method: 'POST', body: JSON.stringify(payload) });
  }

  initiatePhysicalEnrollment(payload) {
    return this.request('/enrollments/physical-request', { method: 'POST', body: JSON.stringify(payload) });
  }

  initiateRemoteEnrollment(payload) {
    const ep = payload.enrollmentId ? `/enrollments/${payload.enrollmentId}/remote-enroll` : '/enrollments/remote-enroll';
    return this.request(ep, { method: 'POST', body: JSON.stringify(payload) });
  }

  startStaffEnrollment(payload) {
    return this.request('/enrollments/staff/start', { method: 'POST', body: JSON.stringify(payload) });
  }

  cancelStaffEnrollment(payload) {
    return this.request('/enrollments/staff/cancel', { method: 'POST', body: JSON.stringify(payload) });
  }

  getStaffBiometricStatus(subjectType, subjectId) {
    return this.request(`/enrollments/staff/${subjectType}/${subjectId}`);
  }

  approveEnrollment(id, payload = {}) {
    return this.request(`/enrollments/${id}/approve`, { method: 'POST', body: JSON.stringify(payload) });
  }

  rejectEnrollment(id, reason) {
    return this.request(`/enrollments/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) });
  }

  retryEnrollmentSync(id) {
    return this.request(`/enrollments/${id}/retry-sync`, { method: 'POST' });
  }

  analyzeMigration(payload) {
    return this.request('/migration/analyze', { method: 'POST', body: JSON.stringify(payload) });
  }

  getMigrationPreview(params = {}) {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/migration/preview${qs ? `?${qs}` : ''}`);
  }

  bulkMapMigration(payload) {
    return this.request('/migration/bulk-map', { method: 'POST', body: JSON.stringify(payload) });
  }

  getDeviceCommands(deviceId, params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/devices/${deviceId}/commands${qs ? `?${qs}` : ''}`);
  }

  queueDeviceCommand(deviceId, payload) {
    return this.request(`/devices/${deviceId}/commands`, { method: 'POST', body: JSON.stringify(payload) });
  }

  cancelDeviceCommand(commandId) {
    return this.request(`/commands/${commandId}/cancel`, { method: 'POST' });
  }

  getAccessControllers(params = {}) {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== 'ALL') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/access-controllers${qs ? `?${qs}` : ''}`);
  }

  registerAccessController(payload) {
    return this.request('/access-controllers', { method: 'POST', body: JSON.stringify(payload) });
  }

  toggleAccessController(id, isEnabled) {
    return this.request(`/access-controllers/${id}/toggle`, {
      method: 'PATCH',
      body: JSON.stringify({ isEnabled }),
    });
  }

  testAccessControllerConnection(id) {
    return this.request(`/access-controllers/${id}/test-connection`, { method: 'POST' });
  }

  getAccessControllerEvents(id, params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/access-controllers/${id}/events${qs ? `?${qs}` : ''}`);
  }

  getDeviceAccessSyncStatus(id) {
    return this.request(`/devices/${id}/access-sync`);
  }

  reconcileDeviceAccess(id) {
    return this.request(`/devices/${id}/access-sync/reconcile`, { method: 'POST' });
  }

  verifyHardwareRelay(id, verified) {
    return this.request(`/devices/${id}/verify-hardware-relay`, {
      method: 'POST',
      body: JSON.stringify({ verified: Boolean(verified) }),
    });
  }

  getSupportedModels() {
    return this.request('/supported-models');
  }

  getSetupGuide(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/setup-guide${qs ? `?${qs}` : ''}`);
  }

  saveOnboardingStep(id, payload) {
    return this.request(`/devices/${id}/onboarding`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  activateDevice(id) {
    return this.request(`/devices/${id}/activate`, { method: 'POST' });
  }

  getDeviceHealth(id) {
    return this.request(`/devices/${id}/health`);
  }

  listBridges(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/bridges${qs ? `?${qs}` : ''}`);
  }

  registerBridge(payload) {
    return this.request('/bridges', { method: 'POST', body: JSON.stringify(payload) });
  }

  rotateBridgeCredential(id) {
    return this.request(`/bridges/${id}/rotate`, { method: 'POST' });
  }

  revokeBridge(id) {
    return this.request(`/bridges/${id}/revoke`, { method: 'POST' });
  }

  reassignBridge(id, payload) {
    return this.request(`/bridges/${id}/reassign`, { method: 'PUT', body: JSON.stringify(payload) });
  }

  getBridgeInstallerBundle(id) {
    return this.request(`/bridges/${id}/installer-bundle`);
  }

  getGymOsConnectRelease() {
    return this.request('/gymos-connect/release');
  }

  listPairingCodes(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/bridges/pairing-codes${qs ? `?${qs}` : ''}`);
  }

  createPairingCode(payload) {
    return this.request('/bridges/pairing-codes', { method: 'POST', body: JSON.stringify(payload) });
  }

  cancelPairingCode(id) {
    return this.request(`/bridges/pairing-codes/${id}/cancel`, { method: 'POST' });
  }

  replaceBridge(id, payload = {}) {
    return this.request(`/bridges/${id}/replace`, { method: 'POST', body: JSON.stringify(payload) });
  }

  reconcileDeviceQueue(deviceId) {
    return this.request(`/devices/${deviceId}/reconcile-queue`, { method: 'POST' });
  }

  async verifyEnrollmentStatus(payload) {
    return this.request('/enrollments/verify', {
      method: 'POST',
      body: JSON.stringify(payload || {})
    });
  }

  async bulkVerifyEnrollmentStatus(payload) {
    return this.request('/enrollments/verify-bulk', {
      method: 'POST',
      body: JSON.stringify(payload || {})
    });
  }

  async getFailedEmployeeDeletions(branchId = '') {
    const qs = branchId && branchId !== 'ALL' ? `?branchId=${encodeURIComponent(branchId)}` : '';
    return this.request(`/failed-deletions${qs}`);
  }

  async retryFailedEmployeeDeletions(payload) {
    return this.request('/failed-deletions/retry', {
      method: 'POST',
      body: JSON.stringify(payload || {})
    });
  }

  async getDeviceUsers(deviceId, params = {}) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const q = qs.toString();
    return this.request(`/devices/${encodeURIComponent(deviceId)}/users${q ? `?${q}` : ''}`);
  }

  async fetchDeviceUsersFromDevice(deviceId) {
    return this.request(`/devices/${encodeURIComponent(deviceId)}/users/fetch`, {
      method: 'POST',
      body: JSON.stringify({})
    });
  }

  async deletePhysicalDeviceUsers(deviceId, payload) {
    return this.request(`/devices/${encodeURIComponent(deviceId)}/users/delete`, {
      method: 'POST',
      body: JSON.stringify(payload || {})
    });
  }

  async downloadArtifact(endpointOrUrl, filename) {
    if (!endpointOrUrl) throw new Error('Download URL is not available.');
    if (/^https?:\/\//i.test(endpointOrUrl)) {
      window.open(endpointOrUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    const cleanEndpoint = endpointOrUrl.replace(/^\/api\/biometric/, '');
    const url = `${API_BASE_URL}/biometric${cleanEndpoint}`;
    const headers = this.getAuthHeaders();
    delete headers['Content-Type'];
    const response = await fetch(url, { headers });
    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      throw new Error(errJson.message || `Download failed (${response.status})`);
    }
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(blobUrl);
  }

  getCommandCenterOverview(branchId = '') {
    const qs = branchId && branchId !== 'ALL' ? `?branchId=${encodeURIComponent(branchId)}` : '';
    return this.request(`/command-center/overview${qs}`);
  }

  listCommandCenterCommands(params = {}) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    return this.request(`/command-center/commands${qs.toString() ? `?${qs.toString()}` : ''}`);
  }

  getCommandCenterDetail(id) {
    return this.request(`/command-center/commands/${encodeURIComponent(id)}`);
  }

  listCommandCenterQuarantine() {
    return this.request('/command-center/quarantine');
  }

  previewCommandCenterOptimization(branchId = '', deviceId = '') {
    const qs = new URLSearchParams();
    if (branchId && branchId !== 'ALL') qs.set('branchId', branchId);
    if (deviceId && deviceId !== 'ALL') qs.set('deviceId', deviceId);
    return this.request(`/command-center/optimize-preview${qs.toString() ? `?${qs.toString()}` : ''}`);
  }

  reconcileCommandCenterQueue(payload = {}) {
    return this.request('/command-center/reconcile-queue', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  retryCommandCenterCommands(payload = {}) {
    return this.request('/command-center/commands/retry', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  cancelCommandCenterCommands(payload = {}) {
    return this.request('/command-center/commands/cancel', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  reconcileCommandCenterQuarantine(payload = {}) {
    return this.request('/command-center/quarantine/reconcile', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  previewInventoryQuarantine() {
    return this.request('/command-center/quarantine/inventory-preview');
  }

  applyInventoryQuarantine(payload = {}) {
    return this.request('/command-center/quarantine/inventory-reconcile', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  setCommandCenterQueuePaused(deviceId, paused) {
    return this.request(`/command-center/devices/${encodeURIComponent(deviceId)}/queue-state`, {
      method: 'POST',
      body: JSON.stringify({ paused: Boolean(paused) }),
    });
  }

  executeCommandCenterDeviceUsersAction(deviceId, payload = {}) {
    return this.request(`/command-center/devices/${encodeURIComponent(deviceId)}/users/action`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  previewCommandCenterFullSync(deviceId) {
    return this.request(`/command-center/devices/${encodeURIComponent(deviceId)}/full-sync/preview`);
  }

  applyCommandCenterFullSync(deviceId, payload = {}) {
    return this.request(`/command-center/devices/${encodeURIComponent(deviceId)}/full-sync/apply`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  resolveCommandCenterIdentityConflict(deviceId, payload = {}) {
    return this.request(`/command-center/devices/${encodeURIComponent(deviceId)}/resolve-conflict`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }
}

export default new BiometricService();
