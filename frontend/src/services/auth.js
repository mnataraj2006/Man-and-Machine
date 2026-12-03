/**
 * auth.js
 * -------
 * Authentication service layer for Man & Machine Fitness.
 * Communicates directly with the Express + MongoDB backend.
 */

import { clearRequestCache } from '../utils/requestCache.js';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const TOKEN_KEY = 'mm_auth_token';
const USER_KEY = 'mm_auth_user';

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
        clearRequestCache();
        localStorage.setItem(TOKEN_KEY, data.token);
        localStorage.setItem(USER_KEY, JSON.stringify(data.user));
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
        throw new Error(data.message || 'Registration failed. Please check the details entered.');
      }

      if (data.token && data.user) {
        clearRequestCache();
        localStorage.setItem(TOKEN_KEY, data.token);
        localStorage.setItem(USER_KEY, JSON.stringify(data.user));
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
      clearRequestCache();
      localStorage.setItem(TOKEN_KEY, data.token);
      localStorage.setItem(USER_KEY, JSON.stringify(data.user));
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
   * Determine the appropriate dashboard route for a user role.
   */
  isPlatformRole: (role) =>
    ['PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_FINANCE', 'PLATFORM_TECHNICAL_SUPPORT'].includes(role),

  isTenantAdminRole: (role) =>
    ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT'].includes(role),

  getDashboardRoute: (role) => {
    switch (role) {
      case 'PLATFORM_OWNER':
      case 'PLATFORM_ADMIN':
      case 'PLATFORM_SUPPORT':
      case 'PLATFORM_FINANCE':
      case 'PLATFORM_TECHNICAL_SUPPORT':
        return '/platform/dashboard';
      case 'GYM_OWNER':
      case 'ADMIN':
      case 'GYM_ADMIN':
      case 'BRANCH_MANAGER':
      case 'RECEPTIONIST':
      case 'ACCOUNTANT':
        return '/admin/dashboard';
      case 'TRAINER':
        return '/trainer/dashboard';
      case 'EMPLOYEE':
      case 'CLIENT':
      default:
        return '/client/dashboard';
    }
  },

  /**
   * Check if user is currently authenticated.
   */
  isAuthenticated: () => {
    return !!localStorage.getItem(TOKEN_KEY);
  },

  setSession: ({ token, user }) => {
    if (!token || !user) return;
    clearRequestCache();
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    window.dispatchEvent(new CustomEvent('mm-auth-changed', { detail: { user } }));
  },

  /**
   * Remove auth session and log out.
   */
  logout: async () => {
    const token = localStorage.getItem(TOKEN_KEY);
    clearRequestCache();
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    try {
      sessionStorage.removeItem('mm_selected_branch_id');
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
