import authService from './auth.js';
import {
  FRONTEND_CACHE_POLICIES,
  cachedFetch,
  cachedFetchWithMeta,
  clearRequestCache,
  getCachedSnapshot,
  invalidateRequestCachePrefix,
} from '../utils/requestCache.js';

function resolveAdminCachePolicy(endpoint) {
  if (endpoint.startsWith('/dashboard')) return 'dashboard';
  if (endpoint === '/branches' || endpoint.startsWith('/branches/')) return 'branches';
  if (endpoint.startsWith('/membership-plans')) return 'membershipPlans';
  if (endpoint.startsWith('/settings/value-configuration') || endpoint === '/settings') return 'staticConfig';
  if (endpoint.startsWith('/clients/deleted') || endpoint.startsWith('/clients/bulk-delete-jobs')) return null;
  if (endpoint.startsWith('/clients') || endpoint.startsWith('/trainers') || endpoint.startsWith('/memberships')) return 'directory';
  if (endpoint.startsWith('/attendance')) return 'attendance';
  if (endpoint.startsWith('/payments')) return 'finance';
  if (endpoint.startsWith('/reports')) return 'reports';
  if (endpoint.startsWith('/notifications')) return 15000; // strict freshness, no SWR
  return null;
}

function invalidateAdminMutation(endpoint) {
  const path = String(endpoint || '').split('?')[0];
  if (path.startsWith('/clients')) {
    invalidateRequestCachePrefix('admin:/clients');
    invalidateRequestCachePrefix('admin:/memberships');
    invalidateRequestCachePrefix('admin:/dashboard');
    invalidateRequestCachePrefix('admin:/reports');
    return;
  }
  if (path.startsWith('/memberships') || path.startsWith('/membership-upgrades')) {
    invalidateRequestCachePrefix('admin:/memberships');
    invalidateRequestCachePrefix('admin:/clients');
    invalidateRequestCachePrefix('admin:/payments');
    invalidateRequestCachePrefix('admin:/dashboard');
    invalidateRequestCachePrefix('admin:/reports');
    return;
  }
  if (path.startsWith('/membership-plans')) {
    invalidateRequestCachePrefix('admin:/membership-plans');
    invalidateRequestCachePrefix('admin:/memberships');
    invalidateRequestCachePrefix('admin:/dashboard');
    return;
  }
  if (path.startsWith('/trainers') || path.startsWith('/trainer-bookings')) {
    invalidateRequestCachePrefix('admin:/trainers');
    invalidateRequestCachePrefix('admin:/dashboard');
    invalidateRequestCachePrefix('admin:/reports');
    return;
  }
  if (path.startsWith('/attendance')) {
    invalidateRequestCachePrefix('admin:/attendance');
    invalidateRequestCachePrefix('admin:/dashboard');
    invalidateRequestCachePrefix('admin:/reports');
    return;
  }
  if (path.startsWith('/payments') || path.startsWith('/invoices')) {
    invalidateRequestCachePrefix('admin:/payments');
    invalidateRequestCachePrefix('admin:/memberships');
    invalidateRequestCachePrefix('admin:/dashboard');
    invalidateRequestCachePrefix('admin:/reports');
    return;
  }
  if (path.startsWith('/branches')) {
    invalidateRequestCachePrefix('admin:/branches');
    invalidateRequestCachePrefix('admin:/dashboard');
    invalidateRequestCachePrefix('admin:/clients');
    invalidateRequestCachePrefix('admin:/reports');
    return;
  }
  if (path.startsWith('/settings')) {
    invalidateRequestCachePrefix('admin:/settings');
    invalidateRequestCachePrefix('admin:/dashboard');
    return;
  }
  if (path.startsWith('/notifications')) {
    invalidateRequestCachePrefix('admin:/notifications');
    return;
  }
  if (path.startsWith('/enquiries')) {
    invalidateRequestCachePrefix('admin:/clients');
    invalidateRequestCachePrefix('admin:/dashboard');
    return;
  }
  clearRequestCache();
}

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

function buildQueryString(params = {}) {
  const clean = {};
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue;
    clean[key] = String(value);
  }
  return new URLSearchParams(clean).toString();
}

if (typeof window !== 'undefined') {
  window.addEventListener('mm:attendance-updated', () => {
    invalidateRequestCachePrefix('admin:/attendance');
    invalidateRequestCachePrefix('admin:/dashboard');
  });
  window.addEventListener('mm:dashboard-updated', () => {
    invalidateRequestCachePrefix('admin:/dashboard');
  });
}

class AdminService {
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
    const cachePolicy = method === 'GET' && !options.skipCache ? resolveAdminCachePolicy(endpoint) : null;
    const isCacheableGet = Boolean(cachePolicy);

    const execute = async () => {
      const url = `${API_BASE_URL}/admin${endpoint}`;
      const headers = { ...this.getAuthHeaders(), ...options.headers };
      if (options.body instanceof FormData) {
        delete headers['Content-Type'];
      }
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs || 25000);

      try {
        const response = await fetch(url, {
          ...options,
          headers,
          signal: options.signal || controller.signal,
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
          const apiError = new Error(data.message || `Request failed with status ${response.status}`);
          apiError.status = response.status;
          apiError.data = data;
          throw apiError;
        }

        if (method !== 'GET') {
          invalidateAdminMutation(endpoint);
        }

        return data;
      } catch (err) {
        if (err.name === 'AbortError') {
          if (options.signal?.aborted) {
            throw err;
          }
          const timeoutErr = new Error('Request timed out while waiting for the server. Please refresh and check if the record was created.');
          console.error(`Admin API Timeout [${endpoint}]:`, timeoutErr);
          throw timeoutErr;
        }
        console.error(`Admin API Error [${endpoint}]:`, err);
        throw err;
      } finally {
        clearTimeout(timeoutId);
      }
    };

    if (isCacheableGet) {
      const fn = options.withMeta ? cachedFetchWithMeta : cachedFetch;
      if (typeof cachePolicy === 'string' && FRONTEND_CACHE_POLICIES[cachePolicy]) {
        return fn(`admin:${endpoint}`, execute, {
          policy: cachePolicy,
          forceRefresh: Boolean(options.forceRefresh),
          onUpdate: options.onUpdate,
          onBgError: options.onBgError,
        });
      }
      return fn(`admin:${endpoint}`, execute, cachePolicy);
    }
    if (options.withMeta) {
      const data = await execute();
      return {
        data,
        isStale: false,
        superseded: false,
        fetchedAt: Date.now(),
        source: 'NETWORK',
      };
    }
    return execute();
  }

  // 1. Dashboard & KPIs
  getDashboardCacheKey(branchId = 'ALL', range = 'thisMonth', options = {}) {
    const qs = buildQueryString({
      branchId,
      range,
      startDate: options.startDate,
      endDate: options.endDate,
    });
    return `admin:/dashboard?${qs}`;
  }

  getDashboardSnapshot(branchId = 'ALL', range = 'thisMonth', options = {}) {
    return getCachedSnapshot(this.getDashboardCacheKey(branchId, range, options), { allowStale: true });
  }

  async getDashboardOverview(branchId = 'ALL', range = 'thisMonth', options = {}) {
    const qs = buildQueryString({
      branchId,
      range,
      startDate: options.startDate,
      endDate: options.endDate,
    });
    return this.request(`/dashboard?${qs}`, {
      signal: options.signal,
      skipCache: options.skipCache,
      forceRefresh: options.forceRefresh,
      onUpdate: options.onUpdate,
      onBgError: options.onBgError,
      withMeta: Boolean(options.withMeta),
    });
  }

  // 2. Branch Management
  async getBranches() {
    return this.request('/branches');
  }

  async getBranchDetails(id) {
    return this.request(`/branches/${id}`);
  }

  async createBranch(branchData) {
    return this.request('/branches', {
      method: 'POST',
      body: JSON.stringify(branchData),
    });
  }

  async updateBranch(id, branchData) {
    return this.request(`/branches/${id}`, {
      method: 'PUT',
      body: JSON.stringify(branchData),
    });
  }

  async toggleBranchStatus(id) {
    return this.request(`/branches/${id}/toggle`, {
      method: 'PUT',
    });
  }

  async deleteBranch(id) {
    return this.request(`/branches/${id}`, {
      method: 'DELETE',
    });
  }

  // 3. Client Management
  async getClients(params = {}, options = {}) {
    const query = buildQueryString(params);
    return this.request(`/clients?${query}`, options);
  }

  async bulkAssignTrainer(payload) {
    return this.request('/clients/bulk-assign-trainer', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async bulkArchiveMembers(payload) {
    return this.request('/clients/bulk-archive', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async previewMemberDeletion(payload) {
    return this.request('/clients/delete-preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async deleteMember(id, payload = {}) {
    const res = await this.request(`/clients/${id}`, {
      method: 'DELETE',
      body: JSON.stringify(payload),
    });
    invalidateRequestCachePrefix('admin:/clients');
    invalidateRequestCachePrefix('admin:/memberships');
    invalidateRequestCachePrefix('admin:/dashboard');
    return res;
  }

  invalidateMemberCaches() {
    invalidateRequestCachePrefix('admin:/clients');
    invalidateRequestCachePrefix('admin:/memberships');
    invalidateRequestCachePrefix('admin:/dashboard');
    invalidateRequestCachePrefix('admin:/reports');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mm:dashboard-updated'));
    }
  }

  async bulkDeleteMembers(payload) {
    const res = await this.request('/clients/bulk-delete', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    this.invalidateMemberCaches();
    return res;
  }

  async getActiveBulkDeletionJob(operation = null) {
    const qs = operation ? `?operation=${encodeURIComponent(operation)}` : '';
    return this.request(`/clients/bulk-delete-jobs/active${qs}`, { skipCache: true });
  }

  async getBulkDeletionJobStatus(jobId) {
    return this.request(`/clients/bulk-delete-jobs/${encodeURIComponent(jobId)}`, { skipCache: true });
  }

  async retryBulkDeletionJob(jobId) {
    const res = await this.request(`/clients/bulk-delete-jobs/${encodeURIComponent(jobId)}/retry`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    this.invalidateMemberCaches();
    return res;
  }

  async getDeletedMembers(params = {}) {
    const qs = buildQueryString(params);
    return this.request(`/clients/deleted${qs ? `?${qs}` : ''}`, { skipCache: true });
  }

  async restoreMember(id, payload = {}) {
    const res = await this.request(`/clients/${id}/restore`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    invalidateRequestCachePrefix('admin:/clients');
    invalidateRequestCachePrefix('admin:/memberships');
    invalidateRequestCachePrefix('admin:/dashboard');
    return res;
  }

  async retryMemberBiometricDeletion(id) {
    return this.request(`/clients/${id}/biometric-cleanup/retry`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async permanentDeleteMember(id, payload = {}) {
    const res = await this.request(`/clients/${id}/permanent`, {
      method: 'DELETE',
      body: JSON.stringify(payload),
    });
    invalidateRequestCachePrefix('admin:/clients');
    invalidateRequestCachePrefix('admin:/memberships');
    invalidateRequestCachePrefix('admin:/dashboard');
    invalidateRequestCachePrefix('admin:/reports');
    return res;
  }

  async bulkRestoreDeletedMembers(payload = {}) {
    const res = await this.request('/clients/bulk-restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    invalidateRequestCachePrefix('admin:/clients');
    invalidateRequestCachePrefix('admin:/memberships');
    invalidateRequestCachePrefix('admin:/dashboard');
    invalidateRequestCachePrefix('admin:/reports');
    return res;
  }

  async bulkPermanentDeleteMembers(payload = {}) {
    const res = await this.request('/clients/bulk-permanent-delete', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    invalidateRequestCachePrefix('admin:/clients');
    invalidateRequestCachePrefix('admin:/memberships');
    invalidateRequestCachePrefix('admin:/dashboard');
    invalidateRequestCachePrefix('admin:/reports');
    return res;
  }

  async bulkSyncBiometricMembers(payload) {
    return this.request('/clients/bulk-biometric-sync', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async bulkSendReminders(payload) {
    return this.request('/clients/bulk-reminders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getClientDetails(id) {
    return this.request(`/clients/${id}`);
  }

  async createClient(clientData) {
    return this.request('/clients', {
      method: 'POST',
      body: JSON.stringify(clientData),
    });
  }

  async updateClient(id, clientData) {
    return this.request(`/clients/${id}`, {
      method: 'PUT',
      body: JSON.stringify(clientData),
    });
  }

  async createClientLoginAccess(id) {
    return this.request(`/clients/${id}/login-access`, { method: 'POST' });
  }

  async resendClientInvitation(id) {
    return this.request(`/clients/${id}/resend-invitation`, { method: 'POST' });
  }

  async updateClientStatus(id, status) {
    return this.request(`/clients/${id}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
  }

  async assignTrainer(id, trainerId) {
    return this.request(`/clients/${id}/assign-trainer`, {
      method: 'PUT',
      body: JSON.stringify({ trainerId }),
    });
  }

  async changeClientBranch(id, branchId) {
    return this.request(`/clients/${id}/change-branch`, {
      method: 'PUT',
      body: JSON.stringify({ branchId }),
    });
  }

  async resetClientPassword(id, newPassword) {
    return this.request(`/clients/${id}/reset-password`, {
      method: 'PUT',
      body: JSON.stringify({ newPassword }),
    });
  }

  // 4. Trainer Management
  async getTrainers(params = {}) {
    const query = buildQueryString(params);
    return this.request(`/trainers?${query}`);
  }

  async getTrainerDetails(id) {
    return this.request(`/trainers/${id}`);
  }

  async createTrainer(trainerData, photoFile = null) {
    if (photoFile) {
      const formData = new FormData();
      Object.entries(trainerData || {}).forEach(([key, val]) => {
        if (val !== undefined && val !== null) formData.append(key, String(val));
      });
      formData.append('photo', photoFile);
      return this.request('/trainers', {
        method: 'POST',
        body: formData,
      });
    }
    return this.request('/trainers', {
      method: 'POST',
      body: JSON.stringify(trainerData),
    });
  }

  async updateTrainer(id, trainerData, { photoFile = null, removePhoto = false } = {}) {
    if (photoFile || removePhoto) {
      const formData = new FormData();
      Object.entries(trainerData || {}).forEach(([key, val]) => {
        if (val !== undefined && val !== null) formData.append(key, String(val));
      });
      if (photoFile) {
        formData.append('photo', photoFile);
      } else if (removePhoto) {
        formData.append('removePhoto', 'true');
      }
      return this.request(`/trainers/${id}`, {
        method: 'PUT',
        body: formData,
      });
    }
    return this.request(`/trainers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(trainerData),
    });
  }

  async uploadTrainerPhoto(id, photoFile) {
    const formData = new FormData();
    formData.append('photo', photoFile);
    return this.request(`/trainers/${id}/photo`, {
      method: 'POST',
      body: formData,
    });
  }

  async deleteTrainerPhoto(id) {
    return this.request(`/trainers/${id}/photo`, {
      method: 'DELETE',
    });
  }

  async updateTrainerStatus(id, status) {
    return this.request(`/trainers/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  async resendTrainerInvitation(id) {
    return this.request(`/trainers/${id}/resend-invitation`, {
      method: 'POST',
    });
  }

  async resetTrainerPassword(id) {
    return this.request(`/trainers/${id}/reset-password`, {
      method: 'POST',
    });
  }

  async deleteTrainer(id) {
    return this.request(`/trainers/${id}`, {
      method: 'DELETE',
    });
  }

  async getTrainerBookings(params = {}) {
    const query = buildQueryString(params);
    return this.request(`/trainer-bookings${query ? `?${query}` : ''}`);
  }

  async confirmTrainerBookingPayment(id, data = {}) {
    return this.request(`/trainer-bookings/${id}/confirm-payment`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // 5. Membership Plans Management
  async getMembershipPlans(params = {}, options = {}) {
    const query = buildQueryString(params);
    return this.request(`/membership-plans${query ? `?${query}` : ''}`, options);
  }

  async getMembershipPlanById(id) {
    return this.request(`/membership-plans/${id}`);
  }

  async createMembershipPlan(planData) {
    return this.request('/membership-plans', {
      method: 'POST',
      body: JSON.stringify(planData),
    });
  }

  async updateMembershipPlan(id, planData) {
    return this.request(`/membership-plans/${id}`, {
      method: 'PUT',
      body: JSON.stringify(planData),
    });
  }

  async toggleMembershipPlanStatus(id, isActive) {
    return this.request(`/membership-plans/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    });
  }

  async duplicateMembershipPlan(id) {
    return this.request(`/membership-plans/${id}/duplicate`, {
      method: 'POST',
    });
  }

  async archiveMembershipPlan(id) {
    return this.request(`/membership-plans/${id}/archive`, {
      method: 'POST',
    });
  }

  async getMembershipPlanDeletePreview(id) {
    return this.request(`/membership-plans/${id}/delete-preview`);
  }

  async deleteMembershipPlan(id, { archiveIfReferenced = false } = {}) {
    const qs = archiveIfReferenced ? '?archiveIfReferenced=true' : '';
    return this.request(`/membership-plans/${id}${qs}`, {
      method: 'DELETE',
    });
  }

  async getMemberships(params = {}, options = {}) {
    const query = buildQueryString(params);
    return this.request(`/memberships${query ? `?${query}` : ''}`, options);
  }

  async getClientMemberships(params = {}, options = {}) {
    return this.getMemberships(params, options);
  }

  async getMembershipById(id) {
    return this.request(`/memberships/${id}`);
  }

  async createClientMembership(data, idempotencyKey) {
    return this.request('/memberships', {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(idempotencyKey ? { ...data, idempotencyKey } : data),
    });
  }

  async updateClientMembershipStatus(id, actionData) {
    return this.request(`/memberships/${id}/status`, {
      method: 'PUT',
      body: JSON.stringify(actionData),
    });
  }

  async extendMembership(id, data) {
    return this.request(`/memberships/${id}/extend`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async freezeMembership(id, data) {
    return this.request(`/memberships/${id}/freeze`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async resumeMembership(id, data = {}) {
    return this.request(`/memberships/${id}/resume`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async recordMembershipPayment(id, data, idempotencyKey) {
    return this.request(`/memberships/${id}/payments`, {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(idempotencyKey ? { ...data, idempotencyKey } : data),
    });
  }

  async sendMembershipReminder(id, data = {}) {
    return this.request(`/memberships/${id}/reminder`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getMembershipRenewalContext(params = {}) {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    const query = new URLSearchParams(clean).toString();
    return this.request(`/memberships/renewal-context?${query}`);
  }

  async previewMembershipRenewal(payload) {
    return this.request('/memberships/renewal-preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async renewClientMembership(payload, idempotencyKey) {
    return this.request('/memberships/renew', {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify({ ...payload, idempotencyKey }),
    });
  }

  async getUpgradeQuote(membershipId, payload) {
    return this.request(`/memberships/${membershipId}/upgrade/quote`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async executeMembershipUpgrade(membershipId, payload, idempotencyKey) {
    return this.request(`/memberships/${membershipId}/upgrade`, {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(idempotencyKey ? { ...payload, idempotencyKey } : payload),
    });
  }

  async cancelScheduledUpgrade(upgradeId, reason) {
    return this.request(`/membership-upgrades/${upgradeId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }

  // 6. Attendance Management
  async getAttendance(params = {}, options = {}) {
    const query = buildQueryString(params);
    return this.request(`/attendance?${query}`, options);
  }

  async getAttendanceSessions(params = {}, options = {}) {
    const query = buildQueryString(params);
    return this.request(`/attendance/sessions?${query}`, options);
  }

  async exportAttendanceCsv(params = {}) {
    const query = buildQueryString(params);
    const token = authService.getToken();
    const res = await fetch(`${API_BASE}/admin/attendance/export?${query}`, {
      method: 'GET',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Export failed with status ${res.status}`);
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match ? match[1] : `attendance_export_${new Date().toISOString().slice(0, 10)}.csv`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async recordAttendance(data) {
    return this.request('/attendance', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async reconcileAttendance(id, data) {
    return this.request(`/attendance/${id}/reconcile`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async correctAttendance(id, data) {
    return this.request(`/attendance/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // 7. Workout Management
  async getExercises(params = {}) {
    const query = buildQueryString(params);
    return this.request(`/exercises?${query}`);
  }

  async createExercise(exerciseData) {
    return this.request('/exercises', {
      method: 'POST',
      body: JSON.stringify(exerciseData),
    });
  }

  async getWorkoutTemplates() {
    return this.request('/workouts/templates');
  }

  async createWorkoutTemplate(templateData) {
    return this.request('/workouts/templates', {
      method: 'POST',
      body: JSON.stringify(templateData),
    });
  }

  async assignWorkout(data) {
    return this.request('/workouts/assign', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // 8. Payments & Finance
  async getFinancialOverview(branchId = 'ALL') {
    return this.request(`/payments/overview?branchId=${branchId}`);
  }

  async getPayments(params = {}) {
    const query = buildQueryString(params);
    return this.request(`/payments?${query}`);
  }

  async recordOfflinePayment(paymentData) {
    return this.request('/payments/offline', {
      method: 'POST',
      body: JSON.stringify(paymentData),
    });
  }

  async updatePaymentStatus(id, status) {
    return this.request(`/payments/${id}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
  }

  // Record a partial or full payment against an existing invoice
  async recordInvoicePayment(invoiceId, data) {
    return this.request(`/invoices/${invoiceId}/record-payment`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Get all invoices for a client
  async getClientInvoices(clientId) {
    return this.request(`/clients/${clientId}/invoices`);
  }

  // 9. Reports & Analytics
  async getReportsData(params = {}) {
    const query = buildQueryString(params);
    return this.request(`/reports?${query}`);
  }

  // 10. Notifications & Announcements
  async getAnnouncements() {
    return this.request('/notifications/announcements');
  }

  async createAnnouncement(announcementData) {
    return this.request('/notifications/announcements', {
      method: 'POST',
      body: JSON.stringify(announcementData),
    });
  }

  // 11. Enquiries & Lead Management
  async getEnquiries(params = {}) {
    const query = buildQueryString(params);
    return this.request(`/enquiries?${query}`);
  }

  async createEnquiry(enquiryData) {
    return this.request('/enquiries', {
      method: 'POST',
      body: JSON.stringify(enquiryData),
    });
  }

  async updateEnquiry(id, enquiryData) {
    return this.request(`/enquiries/${id}`, {
      method: 'PUT',
      body: JSON.stringify(enquiryData),
    });
  }

  async convertEnquiryToClient(id, data = {}) {
    return this.request(`/enquiries/${id}/convert`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // 12. Settings
  async getSettings() {
    return this.request('/settings');
  }

  async getSidebarPreferences() {
    return this.request('/sidebar-preferences', { skipCache: true });
  }

  async updatePersonalSidebarPreferences(layout) {
    return this.request('/sidebar-preferences/personal', {
      method: 'PUT',
      body: JSON.stringify({ layout }),
    });
  }

  async updateGymDefaultSidebarPreferences(layout) {
    return this.request('/sidebar-preferences/gym-default', {
      method: 'PUT',
      body: JSON.stringify({ layout }),
    });
  }

  async changeAdminPassword(data) {
    return this.request('/settings/password', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // 13. Value Configuration & Configured Dashboard Summary
  async getValueConfiguration(branchId = 'ALL') {
    const query = branchId && branchId !== 'ALL' ? `?branchId=${encodeURIComponent(branchId)}` : '';
    return this.request(`/settings/value-configuration${query}`);
  }

  async updateValueConfiguration(payload, branchId = 'ALL') {
    const query = branchId && branchId !== 'ALL' ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const res = await this.request(`/settings/value-configuration${query}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    invalidateRequestCachePrefix('admin:/settings/value-configuration');
    invalidateRequestCachePrefix('admin:/dashboard');
    return res;
  }

  async resetValueConfiguration(branchId = 'ALL') {
    const query = branchId && branchId !== 'ALL' ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const res = await this.request(`/settings/value-configuration/reset${query}`, {
      method: 'POST',
    });
    invalidateRequestCachePrefix('admin:/settings/value-configuration');
    invalidateRequestCachePrefix('admin:/dashboard');
    return res;
  }

  getConfiguredDashboardSummarySnapshot(branchId = 'ALL', widgets = []) {
    const params = new URLSearchParams();
    if (branchId && branchId !== 'ALL') {
      params.set('branchId', branchId);
    }
    if (Array.isArray(widgets) && widgets.length > 0) {
      params.set('widgets', widgets.join(','));
    }
    const qs = params.toString();
    return getCachedSnapshot(`admin:/dashboard/summary${qs ? `?${qs}` : ''}`, { allowStale: true });
  }

  async getConfiguredDashboardSummary(branchId = 'ALL', widgets = [], options = {}) {
    const params = new URLSearchParams();
    if (branchId && branchId !== 'ALL') {
      params.set('branchId', branchId);
    }
    if (Array.isArray(widgets) && widgets.length > 0) {
      params.set('widgets', widgets.join(','));
    }
    const qs = params.toString();
    return this.request(`/dashboard/summary${qs ? `?${qs}` : ''}`, options);
  }

  // CSV Export utility
  exportToCSV(data, filename = 'export.csv') {
    if (!data || !data.length) {
      alert('No records available to export.');
      return;
    }
    const headers = Object.keys(data[0]);
    const csvRows = [];
    csvRows.push(headers.join(','));

    for (const row of data) {
      const values = headers.map((header) => {
        const val = row[header] === null || row[header] === undefined ? '' : row[header];
        const escaped = ('' + val).replace(/"/g, '""');
        return `"${escaped}"`;
      });
      csvRows.push(values.join(','));
    }

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

export default new AdminService();
