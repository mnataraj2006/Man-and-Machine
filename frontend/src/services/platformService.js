import authService from './auth.js';
import { fetchWithStepUp } from '../utils/platformStepUp.js';
import {
  FRONTEND_CACHE_POLICIES,
  cachedFetch,
  clearRequestCache,
  getCachedSnapshot,
  invalidateRequestCachePrefix,
} from '../utils/requestCache.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

function resolvePlatformCachePolicy(endpoint) {
  if (endpoint.startsWith('/dashboard')) return 'platformOverview';
  if (endpoint.startsWith('/tenants')) return 'directory';
  if (endpoint.startsWith('/billing/revenue-report')) return 'reports';
  if (endpoint.startsWith('/billing/payments') || endpoint.startsWith('/billing/invoices')) return 'finance';
  if (endpoint === '/features' || endpoint.startsWith('/features/')) return 'staticConfig';
  return null;
}

function invalidatePlatformMutation(endpoint) {
  const path = String(endpoint || '').split('?')[0];
  if (path.startsWith('/tenants')) {
    invalidateRequestCachePrefix('platform:/tenants');
    invalidateRequestCachePrefix('platform:/dashboard');
    return;
  }
  if (path.startsWith('/features')) {
    invalidateRequestCachePrefix('platform:/features');
    invalidateRequestCachePrefix('platform:/dashboard');
    return;
  }
  if (path.startsWith('/billing')) {
    invalidateRequestCachePrefix('platform:/billing');
    invalidateRequestCachePrefix('platform:/dashboard');
    return;
  }
  if (path.startsWith('/announcements')) {
    invalidateRequestCachePrefix('platform:/announcements');
    return;
  }
  if (path.startsWith('/settings')) {
    invalidateRequestCachePrefix('platform:/settings');
    invalidateRequestCachePrefix('platform:/dashboard');
    return;
  }
  clearRequestCache();
}

class PlatformService {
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
    const method = (options.method || 'GET').toUpperCase();
    const cachePolicy = method === 'GET' && !options.skipCache ? resolvePlatformCachePolicy(endpoint) : null;

    const execute = async ({ stripSignal = false } = {}) => {
      const fetchOptions = stripSignal ? { ...options, signal: undefined } : options;
      const response = await fetchWithStepUp(`${API_BASE_URL}/platform${endpoint}`, {
        ...fetchOptions,
        headers: { ...this.getAuthHeaders(), ...options.headers },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 401) {
          clearRequestCache();
          authService.logout();
          if (window.location.pathname !== '/login') {
            window.location.href = '/login';
          }
        }
        throw new Error(data.message || `Request failed (${response.status})`);
      }
      if (method !== 'GET') {
        invalidatePlatformMutation(endpoint);
      }
      return data;
    };

    if (cachePolicy && FRONTEND_CACHE_POLICIES[cachePolicy]) {
      // Never bind a single caller's AbortSignal to a shared cached/deduplicated request,
      // otherwise one caller's unmount (e.g. React StrictMode) aborts all subscribers.
      return cachedFetch(`platform:${endpoint}`, () => execute({ stripSignal: true }), {
        policy: cachePolicy,
        forceRefresh: Boolean(options.forceRefresh),
        onUpdate: options.onUpdate,
      });
    }
    return execute();
  }

  getDashboardSnapshot(params = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return getCachedSnapshot(`platform:/dashboard${qs ? `?${qs}` : ''}`, { allowStale: true });
  }

  async login(email, password, mfaCode = '', recoveryCode = '') {
    return authService.login({ email, password, mfaCode, recoveryCode });
  }

  getDashboard(params = {}, options = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/dashboard${qs ? `?${qs}` : ''}`, options);
  }

  getFeatureCatalog() {
    return this.request('/features');
  }

  getFeatureDetail(key) {
    return this.request(`/features/${encodeURIComponent(key)}`);
  }

  updateFeature(key, payload) {
    return this.request(`/features/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  updateFeatureStatus(key, payload) {
    return this.request(`/features/${encodeURIComponent(key)}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  bulkUpdatePlanMatrix(payload) {
    return this.request('/features/plan-matrix', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  searchOverrideGyms(params = {}, signal = undefined) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/features/gyms${qs ? `?${qs}` : ''}`, signal ? { signal } : {});
  }

  getTenantFeatureOverrides(tenantId, signal = undefined) {
    return this.request(`/features/gyms/${encodeURIComponent(tenantId)}`, signal ? { signal } : {});
  }

  updateTenantFeatureOverride(tenantId, payload) {
    return this.request(`/features/gyms/${encodeURIComponent(tenantId)}/overrides`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  listTenants(params = {}, options = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/tenants${qs ? `?${qs}` : ''}`, options);
  }

  async exportTenantsCsv(params = {}, filename = 'gymos-gyms.csv') {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    const response = await fetch(`${API_BASE_URL}/platform/tenants/export-csv${qs ? `?${qs}` : ''}`, {
      headers: { Authorization: this.getAuthHeaders().Authorization },
    });
    if (!response.ok) {
      if (response.status === 401) {
        authService.logout();
        if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
      }
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || `Export failed (${response.status})`);
    }
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }

  getTenantDetails(tenantId) {
    return this.request(`/tenants/${tenantId}`);
  }

  createTenant(payload) {
    return this.request('/tenants', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateTenant(tenantId, payload) {
    return this.request(`/tenants/${tenantId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  updateTenantStatus(tenantId, payload) {
    return this.request(`/tenants/${tenantId}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  restoreTenant(tenantId, payload) {
    return this.request(`/tenants/${tenantId}/restore`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  completeTenantOnboarding(tenantId) {
    return this.request(`/tenants/${tenantId}/complete-onboarding`, {
      method: 'POST',
    });
  }

  resendTenantInvitation(tenantId) {
    return this.request(`/tenants/${tenantId}/resend-invitation`, {
      method: 'POST',
    });
  }

  getRevenueReport(params = {}, options = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/billing/revenue-report${qs ? `?${qs}` : ''}`, options);
  }

  listPayments(params = {}, options = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/billing/payments${qs ? `?${qs}` : ''}`, options);
  }

  listInvoices(params = {}, options = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/billing/invoices${qs ? `?${qs}` : ''}`, options);
  }

  getExportCsvUrl() {
    return `${API_BASE_URL}/platform/billing/export-csv`;
  }

  async exportDashboardCsv(params = {}, filename = 'gymos-platform-overview.csv') {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    const response = await fetch(`${API_BASE_URL}/platform/dashboard/export-csv${qs ? `?${qs}` : ''}`, {
      headers: { Authorization: this.getAuthHeaders().Authorization },
    });
    if (!response.ok) {
      if (response.status === 401) {
        authService.logout();
        if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
      }
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || `Export failed (${response.status})`);
    }
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }

  async exportRevenueCsv(params = {}, filename = 'saas-revenue-report.csv') {
    const safeParams = typeof params === 'string' ? {} : params;
    const safeFilename = typeof params === 'string' ? params : filename;
    const clean = Object.fromEntries(Object.entries(safeParams).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    const response = await fetch(`${API_BASE_URL}/platform/billing/export-csv${qs ? `?${qs}` : ''}`, {
      headers: { Authorization: this.getAuthHeaders().Authorization },
    });
    if (!response.ok) {
      if (response.status === 401) {
        authService.logout();
        if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
      }
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || `Export failed (${response.status})`);
    }
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', safeFilename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }

  listDeviceFleet(params = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/devices${qs ? `?${qs}` : ''}`);
  }

  getDeviceDetail(id) {
    return this.request(`/devices/${id}`);
  }

  queueDeviceCommand(id, commandType) {
    return this.request(`/devices/${id}/commands`, {
      method: 'POST',
      body: JSON.stringify({ commandType }),
    });
  }

  retryDeviceCommand(commandId) {
    return this.request(`/commands/${commandId}/retry`, { method: 'POST' });
  }

  enableDevice(id, reason) {
    return this.request(`/devices/${id}/enable`, { method: 'POST', body: JSON.stringify({ reason }) });
  }

  disableDevice(id, reason) {
    return this.request(`/devices/${id}/disable`, { method: 'POST', body: JSON.stringify({ reason }) });
  }

  revokeBridge(id, reason) {
    return this.request(`/bridges/${id}/revoke`, { method: 'POST', body: JSON.stringify({ reason }) });
  }

  listSupportTickets(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/support/tickets${qs ? `?${qs}` : ''}`);
  }

  createSupportTicket(payload) {
    return this.request('/support/tickets', { method: 'POST', body: JSON.stringify(payload) });
  }

  replySupportTicket(id, payload) {
    return this.request(`/support/tickets/${id}/reply`, { method: 'POST', body: JSON.stringify(payload) });
  }

  updateSupportTicket(id, payload) {
    return this.request(`/support/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  }

  listPlatformUsers() {
    return this.request('/users');
  }

  createPlatformUser(payload) {
    return this.request('/users', { method: 'POST', body: JSON.stringify(payload) });
  }

  updatePlatformUser(id, payload) {
    return this.request(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  }

  getOnboardingOverview(params = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/onboarding${qs ? `?${qs}` : ''}`);
  }

  retryOnboardingProvisioning(registrationId) {
    return this.request(`/onboarding/${encodeURIComponent(registrationId)}/retry`, {
      method: 'POST',
    });
  }

  startSupportAccess(payload) {
    return this.request('/support-access/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  revokeSupportAccess(sessionId) {
    return this.request(`/support-access/${encodeURIComponent(sessionId)}/revoke`, {
      method: 'POST',
    });
  }

  listActiveSupportAccess() {
    return this.request('/support-access/active');
  }

  getSupportAccessSnapshot(sessionId) {
    return this.request(`/support-access/${encodeURIComponent(sessionId)}/snapshot`);
  }

  async downloadPlatformInvoice(invoiceId, filename = 'saas-invoice.html') {
    const response = await fetch(`${API_BASE_URL}/platform/billing/invoices/${encodeURIComponent(invoiceId)}/download`, {
      headers: { Authorization: this.getAuthHeaders().Authorization },
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || `Failed to download invoice (${response.status})`);
    }
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }

  listAnnouncements(params = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/announcements${qs ? `?${qs}` : ''}`);
  }

  sendAnnouncement(payload) {
    return this.request('/announcements', { method: 'POST', body: JSON.stringify(payload) });
  }

  updateAnnouncement(id, payload) {
    return this.request(`/announcements/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  }

  publishAnnouncement(id) {
    return this.request(`/announcements/${id}/publish`, { method: 'POST' });
  }

  cancelAnnouncement(id) {
    return this.request(`/announcements/${id}/cancel`, { method: 'POST' });
  }

  duplicateAnnouncement(id) {
    return this.request(`/announcements/${id}/duplicate`, { method: 'POST' });
  }

  archiveAnnouncement(id) {
    return this.request(`/announcements/${id}/archive`, { method: 'POST' });
  }

  restoreAnnouncement(id) {
    return this.request(`/announcements/${id}/restore`, { method: 'POST' });
  }

  deleteAnnouncement(id) {
    return this.request(`/announcements/${id}`, { method: 'DELETE' });
  }

  listAuditLogs(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/audit-logs${qs ? `?${qs}` : ''}`);
  }

  getSystemHealth() {
    return this.request('/health');
  }

  getSettings() {
    return this.request('/settings');
  }

  updateSettings(payload) {
    return this.request('/settings', { method: 'PUT', body: JSON.stringify(payload) });
  }

  testIntegration(provider) {
    return this.request('/settings/test-integration', {
      method: 'POST',
      body: JSON.stringify({ provider }),
    });
  }

  getSettingsHistory(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/settings/history${qs ? `?${qs}` : ''}`);
  }

  getPaymentConfig() {
    return this.request('/settings/payment-config');
  }

  manageSandboxTesters(payload) {
    return this.request('/settings/sandbox-testers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  getQueuesHealth() {
    return this.request('/queues/health');
  }

  listQueueFailedJobs(queueName, limit = 15) {
    return this.request(`/queues/${encodeURIComponent(queueName)}/failed?limit=${encodeURIComponent(limit)}`);
  }

  getBackups(params = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/backups${qs ? `?${qs}` : ''}`);
  }

  runBackupNow() {
    return this.request('/backups/run', { method: 'POST' });
  }

  verifyBackupRestore(backupId) {
    return this.request(`/backups/${encodeURIComponent(backupId)}/verify-restore`, { method: 'POST' });
  }

  listUserSessions(userId) {
    return this.request(`/users/${userId}/sessions`);
  }

  revokeUserSessions(userId, payload) {
    return this.request(`/users/${userId}/revoke-sessions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  resetUserMfa(userId, payload) {
    return this.request(`/users/${userId}/reset-mfa`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  listSecurityActivity(params = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/security-activity${qs ? `?${qs}` : ''}`);
  }

  async _downloadCsv(path, params = {}, filename = 'export.csv') {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    const response = await fetch(`${API_BASE_URL}/platform${path}${qs ? `?${qs}` : ''}`, {
      headers: { Authorization: this.getAuthHeaders().Authorization },
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || `Export failed (${response.status})`);
    }
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }

  exportAuditLogsCsv(params = {}) {
    return this._downloadCsv('/audit-logs/export-csv', params, 'gymos-platform-audit-logs.csv');
  }

  exportSecurityActivityCsv(params = {}) {
    return this._downloadCsv('/security-activity/export-csv', params, 'gymos-security-activity.csv');
  }

  getRetentionPlan() {
    return this.request('/retention');
  }

  runRetentionDryRun() {
    return this.request('/retention/dry-run', { method: 'POST' });
  }

  executeRetentionCleanup(payload = {}) {
    return this.request('/retention/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async authRequest(endpoint, options = {}) {
    const res = await fetch(`${API_BASE_URL}/auth${endpoint}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...this.getAuthHeaders(),
        ...options.headers,
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Authentication request failed');
    return data;
  }

  enrollMfa() {
    return this.authRequest('/mfa/enroll', { method: 'POST' });
  }

  verifyMfaEnrollment(code) {
    return this.authRequest('/mfa/verify', { method: 'POST', body: JSON.stringify({ code }) });
  }

  cancelMfaEnrollment() {
    return this.authRequest('/mfa/cancel', { method: 'POST' });
  }

  disableMfa(payload) {
    return this.authRequest('/mfa/disable', { method: 'POST', body: JSON.stringify(payload) });
  }

  regenerateRecoveryCodes(payload) {
    return this.authRequest('/mfa/recovery-codes/regenerate', { method: 'POST', body: JSON.stringify(payload) });
  }

  getHistoricalMetrics(range = '24h') {
    return this.request(`/metrics/history?range=${encodeURIComponent(range)}`);
  }

  retryQueueFailedJob(queueName, jobId) {
    return this.request(`/queues/${encodeURIComponent(queueName)}/failed/${encodeURIComponent(jobId)}/retry`, {
      method: 'POST',
    });
  }

  retryQueueFailedJobsBulk(queueName, payload) {
    return this.request(`/queues/${encodeURIComponent(queueName)}/failed/retry-bulk`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  listOutboxOperations(params = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/outbox${qs ? `?${qs}` : ''}`);
  }

  retryOutboxDeadLetter(eventId, payload) {
    return this.request(`/outbox/${eventId}/retry`, { method: 'POST', body: JSON.stringify(payload) });
  }

  listPlatformMigrations(params = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/migrations${qs ? `?${qs}` : ''}`);
  }

  getMigrationFailureSummary(sessionId) {
    return this.request(`/migrations/${sessionId}/failures`);
  }

  retryMigrationSession(sessionId, payload) {
    return this.request(`/migrations/${sessionId}/retry`, { method: 'POST', body: JSON.stringify(payload) });
  }

  cancelMigrationSession(sessionId, payload) {
    return this.request(`/migrations/${sessionId}/cancel`, { method: 'POST', body: JSON.stringify(payload) });
  }

  getDeviceDiagnostics(deviceId) {
    return this.request(`/devices/${deviceId}/diagnostics`);
  }

  getCommunicationHealth(days = 7) {
    return this.request(`/communications/health?days=${encodeURIComponent(days)}`);
  }

  getPaymentWebhookHealth(params = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/billing/webhook-health${qs ? `?${qs}` : ''}`);
  }

  reconcilePendingRefund(paymentId, payload) {
    return this.request(`/billing/payments/${paymentId}/reconcile-refund`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  replayFailedWebhook(webhookId, payload) {
    return this.request(`/billing/webhooks/${webhookId}/replay`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  listOperationalAlerts(params = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/alerts${qs ? `?${qs}` : ''}`);
  }

  acknowledgeOperationalAlert(alertId) {
    return this.request(`/alerts/${alertId}/acknowledge`, { method: 'POST' });
  }

  listOperationalIncidents(params = {}) {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/incidents${qs ? `?${qs}` : ''}`);
  }

  createOperationalIncident(payload) {
    return this.request('/incidents', { method: 'POST', body: JSON.stringify(payload) });
  }

  updateOperationalIncident(incidentId, payload) {
    return this.request(`/incidents/${incidentId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  }
}

export default new PlatformService();
