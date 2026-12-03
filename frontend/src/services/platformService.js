import authService from './auth.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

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
    const response = await fetch(`${API_BASE_URL}/platform${endpoint}`, {
      ...options,
      headers: { ...this.getAuthHeaders(), ...options.headers },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) {
        authService.logout();
        window.location.href = '/platform/login';
      }
      throw new Error(data.message || `Request failed (${response.status})`);
    }
    return data;
  }

  async login(email, password) {
    const response = await fetch(`${API_BASE_URL}/platform/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Platform login failed');
    }
    if (data.token) {
      localStorage.setItem('mm_auth_token', data.token);
      localStorage.setItem('mm_auth_user', JSON.stringify(data.user));
    }
    return data;
  }

  getDashboard(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/dashboard${qs ? `?${qs}` : ''}`);
  }

  getFeatureCatalog() {
    return this.request('/features');
  }

  listTenants(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/tenants${qs ? `?${qs}` : ''}`);
  }

  getTenantDetails(tenantId) {
    return this.request(`/tenants/${tenantId}`);
  }

  updateTenantStatus(tenantId, payload) {
    return this.request(`/tenants/${tenantId}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  getRevenueReport() {
    return this.request('/billing/revenue-report');
  }

  listPayments(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/billing/payments${qs ? `?${qs}` : ''}`);
  }

  listInvoices(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/billing/invoices${qs ? `?${qs}` : ''}`);
  }

  getExportCsvUrl() {
    return `${API_BASE_URL}/platform/billing/export-csv`;
  }

  async exportRevenueCsv(filename = 'saas-revenue-report.csv') {
    const response = await fetch(`${API_BASE_URL}/platform/billing/export-csv`, {
      headers: { Authorization: this.getAuthHeaders().Authorization },
    });
    if (!response.ok) {
      if (response.status === 401) {
        authService.logout();
        window.location.href = '/platform/login';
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

  listDeviceFleet(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request(`/devices${qs ? `?${qs}` : ''}`);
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

  getOnboardingOverview() {
    return this.request('/onboarding');
  }

  listAnnouncements() {
    return this.request('/announcements');
  }

  sendAnnouncement(payload) {
    return this.request('/announcements', { method: 'POST', body: JSON.stringify(payload) });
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
}

export default new PlatformService();
