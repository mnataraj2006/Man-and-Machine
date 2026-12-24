import authService from './auth.js';
import { cachedFetch, clearRequestCache, invalidateRequestCachePrefix } from '../utils/requestCache.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

function resolveEmployeeCachePolicy(endpoint) {
  if (endpoint.startsWith('/overview')) return 'directory';
  if (endpoint === '' || endpoint.startsWith('?')) return 'directory';
  if (endpoint.startsWith('/options')) return 'staticConfig';
  return null;
}

class EmployeeService {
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
    const cachePolicy = method === 'GET' && !options.skipCache ? resolveEmployeeCachePolicy(endpoint) : null;

    const execute = async () => {
      const url = `${API_BASE_URL}/admin/employees${endpoint}`;
      const headers = { ...this.getAuthHeaders(), ...options.headers };
      if (options.body instanceof FormData) {
        delete headers['Content-Type'];
      }

      const response = await fetch(url, { ...options, headers });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (response.status === 401) {
          clearRequestCache();
          authService.logout();
          window.location.href = '/login';
        }
        throw new Error(data.message || `Request failed (${response.status})`);
      }

      if (method !== 'GET' && !endpoint.startsWith('/check-duplicate')) {
        invalidateRequestCachePrefix('employees:');
        invalidateRequestCachePrefix('admin:/dashboard');
      }
      return data;
    };

    if (cachePolicy) {
      return cachedFetch(`employees:${endpoint}`, execute, {
        policy: cachePolicy,
        forceRefresh: Boolean(options.forceRefresh),
        onUpdate: options.onUpdate,
      });
    }
    return execute();
  }

  getNextEmployeeId() {
    return this.request('/next-id');
  }

  getFormOptions(params = {}) {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== 'ALL') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/options${qs ? `?${qs}` : ''}`);
  }

  checkDuplicate(payload = {}) {
    return this.request('/check-duplicate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  getDeviceRegisteredUsers(deviceId, params = {}) {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/biometric-devices/${deviceId}/users${qs ? `?${qs}` : ''}`);
  }

  getOverview(params = {}, options = {}) {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== 'ALL') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/overview${qs ? `?${qs}` : ''}`, options);
  }

  listEmployees(params = {}, options = {}) {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== 'ALL') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    return this.request(`${qs ? `?${qs}` : ''}`, options);
  }

  getEmployee(id) {
    return this.request(`/${id}`);
  }

  getEmployeeAttendance(id, params = {}) {
    const clean = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') clean[k] = v;
    });
    const qs = new URLSearchParams(clean).toString();
    return this.request(`/${id}/attendance${qs ? `?${qs}` : ''}`);
  }

  createEmployee(payload) {
    const body = payload instanceof FormData ? payload : JSON.stringify(payload);
    return this.request('', { method: 'POST', body });
  }

  updateEmployee(id, payload) {
    const body = payload instanceof FormData ? payload : JSON.stringify(payload);
    return this.request(`/${id}`, { method: 'PUT', body });
  }

  updateEmployeeBiometric(id, payload) {
    return this.request(`/${id}/biometric`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  deactivateEmployee(id, payload = {}) {
    return this.request(`/${id}/deactivate`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  reactivateEmployee(id, payload = {}) {
    return this.request(`/${id}/reactivate`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  suspendEmployee(id, payload = {}) {
    return this.request(`/${id}/suspend`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  terminateEmployee(id, payload = {}) {
    return this.request(`/${id}/terminate`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  softDeleteEmployee(id, payload = {}) {
    return this.request(`/${id}`, {
      method: 'DELETE',
      body: JSON.stringify(payload),
    });
  }

  restoreEmployee(id, payload = {}) {
    return this.request(`/${id}/restore`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  permanentDeleteEmployee(id) {
    return this.request(`/${id}/permanent`, {
      method: 'DELETE',
    });
  }

  startBulkLifecycleJob(payload = {}) {
    return this.request('/bulk-lifecycle', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  getBulkJobStatus(jobId) {
    return this.request(`/bulk-jobs/${jobId}`);
  }
}

export default new EmployeeService();
