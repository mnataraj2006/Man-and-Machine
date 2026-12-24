/**
 * auth.js
 * -------
 * Authentication service layer for Man & Machine Fitness.
 * Communicates directly with the Express + MongoDB backend.
 */

import { clearRequestCache, setCacheScope } from '../utils/requestCache.js';

let authSessionEpoch = 0;

function applyCacheScopeFromUser(user) {
  if (!user) {
    authSessionEpoch += 1;
    setCacheScope({ userId: null, tenantId: null, role: null, sessionEpoch: authSessionEpoch });
    return;
  }
  const tenantId =
    user.tenantId ||
    user.tenant?._id ||
    user.tenant?.id ||
    null;
  setCacheScope({
    userId: user._id || user.id || null,
    tenantId,
    role: user.role || null,
    sessionEpoch: authSessionEpoch,
  });
}

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const TOKEN_KEY = 'mm_auth_token';
const USER_KEY = 'mm_auth_user';

const PLATFORM_ROLES = [
  'PLATFORM_OWNER',
  'PLATFORM_ADMIN',
  'PLATFORM_SUPPORT',
  'PLATFORM_FINANCE',
  'PLATFORM_TECHNICAL_SUPPORT',
];

const TENANT_ADMIN_ROLES = [
  'GYM_OWNER',
  'ADMIN',
  'GYM_ADMIN',
  'BRANCH_MANAGER',
  'RECEPTIONIST',
  'ACCOUNTANT',
];

const FINANCE_ONLY_PERMS = new Set([
  'payments.read',
  'payments.create',
  'payments.approve',
  'payments.refund',
  'invoices.read',
  'invoices.create',
  'invoices.download',
  'expenses.read',
  'expenses.create',
  'expenses.adjust',
]);

const BIOMETRIC_ONLY_PERMS = new Set([
  'biometric.devices.read',
  'biometric.devices.manage',
  'biometric.enrollment.manage',
  'biometric.commands.manage',
]);

const decodeJwtPayloadUnsafe = (token) => {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
};

const extractRoleAndUser = (roleOrUser) => {
  if (roleOrUser && typeof roleOrUser === 'object') {
    return { role: roleOrUser.role || null, user: roleOrUser };
  }
  const role = roleOrUser || null;
  let storedUser = null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    storedUser = raw ? JSON.parse(raw) : null;
  } catch {
    storedUser = null;
  }
  const user = storedUser && (!role || storedUser.role === role) ? storedUser : null;
  return { role, user };
};

const getCustomOperationalPermissions = (user) => {
  if (!user) return [];
  const customPerms = Array.isArray(user?.customRole?.permissions) ? user.customRole.permissions : [];
  const effectivePerms = Array.isArray(user?.effectivePermissions)
    ? user.effectivePermissions
    : Array.isArray(user?.permissions)
    ? user.permissions
    : [];
  const combined = Array.from(new Set([...customPerms, ...effectivePerms]));
  if (user.role === 'TRAINER') {
    return customPerms.filter((p) => p && p !== 'attendance.read' && p !== 'members.read');
  }
  if (user.role === 'EMPLOYEE') {
    return combined.filter((p) => p && p !== 'attendance.read');
  }
  if (user.role === 'CLIENT') {
    return customPerms.filter((p) => p && p !== 'attendance.read');
  }
  return combined;
};

export const authService = {
  /**
   * Submit credentials for member login.
   * @param {Object} credentials - { email, password }
   * @returns {Promise<Object>} API response { success, token, user }
   */
  login: async ({ email, password, tenantSlug = '', mfaCode = '', recoveryCode = '' }) => {
    try {
      const response = await fetch(`${BASE_URL}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email,
          password,
          ...(tenantSlug ? { tenantSlug } : {}),
          ...(mfaCode ? { mfaCode } : {}),
          ...(recoveryCode ? { recoveryCode } : {}),
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const err = new Error(data.message || 'Invalid email or password.');
        if (data.code) err.code = data.code;
        throw err;
      }

      if (data.token && data.user) {
        authSessionEpoch += 1;
        clearRequestCache();
        localStorage.setItem(TOKEN_KEY, data.token);
        localStorage.setItem(USER_KEY, JSON.stringify(data.user));
        applyCacheScopeFromUser(data.user);
        window.dispatchEvent(new CustomEvent('mm-auth-changed', { detail: { user: data.user } }));
      }

      return data;
    } catch (error) {
      if (error.name === 'TypeError' || error.message.includes('Failed to fetch')) {
        throw new Error('Unable to connect to the server. Please check your connection and try again.');
      }
      throw error;
    }
  },

  /**
   * Register a new client account.
   * Public registration always assigns role: "CLIENT".
   */
  register: async (formData) => {
    try {
      const response = await fetch(`${BASE_URL}/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(formData),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const err = new Error(data.message || 'Registration failed. Please check the details entered.');
        err.code = data.code || '';
        throw err;
      }

      if (data.token && data.user) {
        authSessionEpoch += 1;
        clearRequestCache();
        localStorage.setItem(TOKEN_KEY, data.token);
        localStorage.setItem(USER_KEY, JSON.stringify(data.user));
        applyCacheScopeFromUser(data.user);
        window.dispatchEvent(new CustomEvent('mm-auth-changed', { detail: { user: data.user } }));
      }

      return data;
    } catch (error) {
      if (error.name === 'TypeError' || error.message.includes('Failed to fetch')) {
        throw new Error('Unable to connect to the server. Please check your connection and try again.');
      }
      throw error;
    }
  },

  /**
   * Signup alias for register
   */
  signup: async (formData) => {
    return authService.register(formData);
  },

  registerGym: async (formData) => {
    const response = await fetch(`${BASE_URL}/auth/register-gym`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formData),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Gym registration failed.');
    }
    if (data.token && data.user) {
      authSessionEpoch += 1;
      clearRequestCache();
      localStorage.setItem(TOKEN_KEY, data.token);
      localStorage.setItem(USER_KEY, JSON.stringify(data.user));
      applyCacheScopeFromUser(data.user);
      window.dispatchEvent(new CustomEvent('mm-auth-changed', { detail: { user: data.user } }));
    }
    return data;
  },

  getTenantBySlug: async (slug) => {
    const clean = typeof slug === 'string' ? slug.trim().toLowerCase() : '';
    if (!clean) return null;
    const response = await fetch(`${BASE_URL}/auth/tenant/${encodeURIComponent(clean)}`);
    if (!response.ok) return null;
    const data = await response.json().catch(() => ({}));
    return data.tenant || null;
  },

  getPublicGyms: async (searchOrOpts = '') => {
    const opts = typeof searchOrOpts === 'string' ? { search: searchOrOpts } : (searchOrOpts || {});
    const params = new URLSearchParams();
    if (opts.search && String(opts.search).trim()) params.set('search', String(opts.search).trim());
    if (opts.page) params.set('page', String(opts.page));
    if (opts.limit) params.set('limit', String(opts.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    const response = await fetch(`${BASE_URL}/auth/public-gyms${qs}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Unable to load available gyms.');
    }
    return {
      gyms: Array.isArray(data.gyms) ? data.gyms : [],
      pagination: data.pagination || { page: 1, limit: 10, total: (data.gyms || []).length, totalPages: 1 },
    };
  },

  requestMemberActivation: async ({ tenantSlug, email, phone }) => {
    const response = await fetch(`${BASE_URL}/auth/request-member-activation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantSlug, email, phone }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Unable to verify existing member record.');
    }
    return data;
  },

  /**
   * Verify single-use account activation token.
   */
  verifyActivationToken: async (token) => {
    const response = await fetch(`${BASE_URL}/auth/activate/${encodeURIComponent(token)}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Invalid or expired activation link.');
    }
    return data;
  },

  /**
   * Complete account activation by setting password.
   */
  activateAccount: async (token, { password, confirmPassword }) => {
    const response = await fetch(`${BASE_URL}/auth/activate/${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password, confirmPassword }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Account activation failed.');
    }
    return data;
  },

  /**
   * Request password reset link via email.
   */
  forgotPassword: async (email) => {
    const response = await fetch(`${BASE_URL}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Unable to process password reset request.');
    }
    return data;
  },

  /**
   * Verify password reset token validity.
   */
  verifyResetToken: async (token) => {
    const response = await fetch(`${BASE_URL}/auth/reset-password/${encodeURIComponent(token)}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Invalid or expired password reset link.');
    }
    return data;
  },

  /**
   * Reset password using valid single-use reset token.
   */
  resetPassword: async (token, { password, confirmPassword }) => {
    const response = await fetch(`${BASE_URL}/auth/reset-password/${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password, confirmPassword }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Password reset failed.');
    }
    return data;
  },

  /**
   * Retrieve currently authenticated member profile with role & branch.
   * @returns {Promise<Object|null>}
   */
  getMe: async () => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) return null;

    try {
      const response = await fetch(`${BASE_URL}/auth/me`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        authService.logout();
        return null;
      }

      const data = await response.json();
      if (data.user) {
        localStorage.setItem(USER_KEY, JSON.stringify(data.user));
        applyCacheScopeFromUser(data.user);
        window.dispatchEvent(new CustomEvent('mm-auth-changed', { detail: { user: data.user } }));
      }
      return data.user;
    } catch (error) {
      return null;
    }
  },

  /**
   * Retrieve stored JWT auth token.
   * @returns {string|null}
   */
  getToken: () => {
    return localStorage.getItem(TOKEN_KEY);
  },

  /**
   * Get cached user from localStorage.
   */
  getUser: () => {
    try {
      const stored = localStorage.getItem(USER_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  },

  /**
   * Get user role (CLIENT, TRAINER, ADMIN)
   */
  getRole: () => {
    const user = authService.getUser();
    return user ? user.role : null;
  },

  /**
   * Determine the appropriate dashboard route for a user role or user object (including custom roles).
   */
  isPlatformRole: (roleOrUser) => {
    const { role } = extractRoleAndUser(roleOrUser);
    return PLATFORM_ROLES.includes(role);
  },

  isTenantAdminRole: (roleOrUser) => {
    const { role, user } = extractRoleAndUser(roleOrUser);
    if (PLATFORM_ROLES.includes(role)) return false;
    if (TENANT_ADMIN_ROLES.includes(role)) return true;
    const customOps = getCustomOperationalPermissions(user);
    return customOps.length > 0;
  },

  getDashboardRoute: (roleOrUser) => {
    const { role, user } = extractRoleAndUser(roleOrUser);
    if (PLATFORM_ROLES.includes(role)) {
      return '/platform/dashboard';
    }
    if (
      ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN'].includes(role) &&
      user?.tenant?.onboarding?.isCompleted === false
    ) {
      return '/admin/onboarding';
    }
    if (TENANT_ADMIN_ROLES.includes(role)) {
      return '/admin/dashboard';
    }
    const customOps = getCustomOperationalPermissions(user);
    if (customOps.length > 0) {
      const hasGeneralAdmin = customOps.some(
        (p) => !FINANCE_ONLY_PERMS.has(p) && !BIOMETRIC_ONLY_PERMS.has(p) && p !== 'reports.view_financial'
      );
      if (hasGeneralAdmin) {
        return '/admin/dashboard';
      }
      if (customOps.some((p) => FINANCE_ONLY_PERMS.has(p))) {
        return '/admin/finance/summary';
      }
      if (customOps.includes('reports.view_financial')) {
        return '/admin/reports';
      }
      if (customOps.some((p) => BIOMETRIC_ONLY_PERMS.has(p))) {
        return '/admin/biometric';
      }
      return '/admin/dashboard';
    }
    if (role === 'TRAINER') {
      return '/trainer/dashboard';
    }
    return '/client/dashboard';
  },

  /**
   * Validate an intended post-login destination and ensure the user's role is authorized for it.
   * Falls back to getDashboardRoute(user) if the target is unsafe, public-only, or unauthorized.
   */
  getSafeRedirectRoute: (rawTarget, roleOrUser) => {
    const fallback = authService.getDashboardRoute(roleOrUser);
    const { role, user } = extractRoleAndUser(roleOrUser);
    if (!rawTarget || typeof rawTarget !== 'string') return fallback;

    const target = rawTarget.trim();
    if (!target.startsWith('/') || target.startsWith('//') || target.includes('://')) {
      return fallback;
    }

    const pathname = target.split('?')[0].split('#')[0];
    const publicOnlyPrefixes = [
      '/login',
      '/signup',
      '/register',
      '/register-gym',
      '/register-member',
      '/platform/login',
      '/forgot-password',
      '/reset-password',
      '/activate-account',
    ];
    if (publicOnlyPrefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
      return fallback;
    }

    if (pathname.startsWith('/platform')) {
      return authService.isPlatformRole(user) ? target : fallback;
    }
    if (pathname.startsWith('/admin')) {
      return authService.isTenantAdminRole(user) ? target : fallback;
    }
    if (pathname.startsWith('/trainer')) {
      return role === 'TRAINER' || authService.isTenantAdminRole(user) ? target : fallback;
    }
    if (pathname.startsWith('/client')) {
      const isEmployeePortalOnly =
        role === 'EMPLOYEE' &&
        !authService.isTenantAdminRole(user) &&
        (pathname === '/client' || pathname === '/client/dashboard' || pathname === '/client/settings');
      return role === 'CLIENT' || isEmployeePortalOnly ? target : fallback;
    }

    return fallback;
  },

  /**
   * Check if user is currently authenticated with a non-expired session token.
   */
  isAuthenticated: () => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) return false;
    const payload = decodeJwtPayloadUnsafe(token);
    if (payload && typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
      applyCacheScopeFromUser(null);
      clearRequestCache();
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      return false;
    }
    return true;
  },

  setSession: ({ token, user }) => {
    if (!token || !user) return;
    authSessionEpoch += 1;
    clearRequestCache();
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    applyCacheScopeFromUser(user);
    window.dispatchEvent(new CustomEvent('mm-auth-changed', { detail: { user } }));
  },

  /**
   * Remove auth session and log out.
   */
  logout: async () => {
    const token = localStorage.getItem(TOKEN_KEY);
    applyCacheScopeFromUser(null);
    clearRequestCache();
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    try {
      sessionStorage.removeItem('mm_selected_branch_id');
      sessionStorage.removeItem('mm_selected_plan_id');
      localStorage.removeItem('mm_user_themes');
    } catch {}
    try {
      if (token) {
        await fetch(`${BASE_URL}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          keepalive: true,
        }).catch(() => {});
      }
    } catch {}
    window.dispatchEvent(new CustomEvent('mm-auth-changed', { detail: { user: null } }));
  },
};

export default authService;
