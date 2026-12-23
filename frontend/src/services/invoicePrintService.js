import authService from './auth.js';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const headers = () => {
  const token = authService.getToken ? authService.getToken() : localStorage.getItem('mm_auth_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

const handle = async (res) => {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
};

const EFFECTIVE_CACHE_KEY = 'gymos_effective_print_config';

const getTenantCacheKey = () => {
  const user = authService.getUser ? authService.getUser() : null;
  const tid = user?.tenantId?._id || user?.tenantId || 'default';
  return `${EFFECTIVE_CACHE_KEY}:${tid}`;
};

export const saveEffectivePrintConfigCache = ({ profile, template } = {}) => {
  try {
    if (!profile) return;
    localStorage.setItem(getTenantCacheKey(), JSON.stringify({ profile, template: template || null, savedAt: Date.now() }));
  } catch {
    // ignore storage quota errors
  }
};

export const getEffectivePrintConfigCache = () => {
  try {
    const raw = localStorage.getItem(getTenantCacheKey());
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const invoicePrintService = {
  getBootstrap: async (branchId = null) => {
    const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const res = await fetch(`${BASE_URL}/admin/finance/print/bootstrap${qs}`, { headers: headers() });
    return handle(res);
  },
  listProfiles: async () => {
    const res = await fetch(`${BASE_URL}/admin/finance/print/profiles`, { headers: headers() });
    return handle(res);
  },
  createProfile: async (payload) => {
    const res = await fetch(`${BASE_URL}/admin/finance/print/profiles`, {
      method: 'POST', headers: headers(), body: JSON.stringify(payload),
    });
    return handle(res);
  },
  updateProfile: async (id, payload) => {
    const res = await fetch(`${BASE_URL}/admin/finance/print/profiles/${id}`, {
      method: 'PUT', headers: headers(), body: JSON.stringify(payload),
    });
    return handle(res);
  },
  setDefaultProfile: async (id) => {
    const res = await fetch(`${BASE_URL}/admin/finance/print/profiles/${id}/default`, {
      method: 'PATCH', headers: headers(),
    });
    return handle(res);
  },
  duplicateProfile: async (id) => {
    const res = await fetch(`${BASE_URL}/admin/finance/print/profiles/${id}/duplicate`, {
      method: 'POST', headers: headers(),
    });
    return handle(res);
  },
  archiveProfile: async (id) => {
    const res = await fetch(`${BASE_URL}/admin/finance/print/profiles/${id}`, {
      method: 'DELETE', headers: headers(),
    });
    return handle(res);
  },
  listTemplates: async () => {
    const res = await fetch(`${BASE_URL}/admin/finance/print/templates`, { headers: headers() });
    return handle(res);
  },
  saveTemplate: async (payload) => {
    const res = await fetch(`${BASE_URL}/admin/finance/print/templates`, {
      method: 'POST', headers: headers(), body: JSON.stringify(payload),
    });
    return handle(res);
  },
  duplicateTemplate: async (id) => {
    const res = await fetch(`${BASE_URL}/admin/finance/print/templates/${id}/duplicate`, {
      method: 'POST', headers: headers(),
    });
    return handle(res);
  },
  restoreBuiltInTemplates: async () => {
    const res = await fetch(`${BASE_URL}/admin/finance/print/templates/restore-defaults`, {
      method: 'POST', headers: headers(),
    });
    return handle(res);
  },
};

export default invoicePrintService;
