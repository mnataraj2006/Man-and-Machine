import authService from './auth.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

class PlatformPhase4Service {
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
    const response = await fetch(`${API_BASE_URL}/platform/phase4${endpoint}`, {
      ...options,
      headers: { ...this.getAuthHeaders(), ...options.headers },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || `Request failed (${response.status})`);
    }
    return data;
  }

  getFleetOverview() {
    return this.request('/fleet/overview');
  }
  getConnectOverview(params = {}) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => Boolean(v))).toString();
    return this.request(`/connect/overview${qs ? `?${qs}` : ''}`);
  }
  getEnrollmentReconciliation(params = {}) {
    const normalized = typeof params === 'string' ? { tenantId: params } : params;
    const qs = new URLSearchParams(Object.entries(normalized || {}).filter(([, v]) => Boolean(v))).toString();
    return this.request(`/enrollments/reconciliation${qs ? `?${qs}` : ''}`);
  }
  listMigrations(params = {}) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => Boolean(v))).toString();
    return this.request(`/migrations${qs ? `?${qs}` : ''}`);
  }
  getTenantStorage(tenantId) {
    return this.request(`/tenants/${encodeURIComponent(tenantId)}/storage`);
  }
  getIncidents() {
    return this.request('/incidents');
  }
  acknowledgeIncident(incidentId, reason = '') {
    return this.request(`/incidents/${encodeURIComponent(incidentId)}/acknowledge`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }
}

export default new PlatformPhase4Service();
