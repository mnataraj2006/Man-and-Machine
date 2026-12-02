/**
 * branchService.js
 * ----------------
 * Client service layer for gym branch location data.
 */

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export const branchService = {
  /**
   * Fetch active branches for a gym tenant (?tenantSlug=...) from backend API.
   * Never enumerates all tenants or falls back to another gym's branches.
   */
  getTenantBranches: async (tenantSlug = '') => {
    try {
      const cleanSlug = typeof tenantSlug === 'string' ? tenantSlug.trim().toLowerCase() : '';
      const url = cleanSlug
        ? `${BASE_URL}/branches?tenantSlug=${encodeURIComponent(cleanSlug)}`
        : `${BASE_URL}/branches`;

      const response = await fetch(url);
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        return {
          branches: [],
          tenant: null,
          error: data.message || 'Unable to load gym branches for this signup link.',
        };
      }

      return {
        branches: Array.isArray(data.branches) ? data.branches : [],
        tenant: data.tenant || null,
        error: null,
      };
    } catch (err) {
      return {
        branches: [],
        tenant: null,
        error: err.message || 'Unable to reach server to load branches.',
      };
    }
  },

  getBranches: async (tenantSlug = '') => {
    const result = await branchService.getTenantBranches(tenantSlug);
    return result.branches;
  },
};

export default branchService;
