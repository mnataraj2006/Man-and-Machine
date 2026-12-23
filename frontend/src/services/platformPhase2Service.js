import authService from './auth.js';
import { fetchWithStepUp } from '../utils/platformStepUp.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

class PlatformPhase2Service {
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
    const response = await fetchWithStepUp(`${API_BASE_URL}/platform/phase2${endpoint}`, {
      ...options,
      headers: { ...this.getAuthHeaders(), ...options.headers },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || `Request failed (${response.status})`);
    }
    return data;
  }

  // PO-11 Ownership Transfers
  listOwnershipTransfers(params = {}) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => Boolean(v))).toString();
    return this.request(`/ownership-transfers${qs ? `?${qs}` : ''}`);
  }
  initiateOwnershipTransfer(tenantId, payload) {
    return this.request(`/tenants/${tenantId}/ownership-transfers`, { method: 'POST', body: JSON.stringify(payload) });
  }
  executeOwnershipTransfer(transferId, reason = '') {
    return this.request(`/ownership-transfers/${transferId}/execute`, { method: 'POST', body: JSON.stringify({ reason }) });
  }
  cancelOwnershipTransfer(transferId, reason = '') {
    return this.request(`/ownership-transfers/${transferId}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) });
  }

  // PO-12 Offboarding
  listOffboardings(params = {}) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => Boolean(v))).toString();
    return this.request(`/offboardings${qs ? `?${qs}` : ''}`);
  }
  initiateOffboarding(tenantId, payload) {
    return this.request(`/tenants/${tenantId}/offboardings`, { method: 'POST', body: JSON.stringify(payload) });
  }
  advanceOffboardingStage(offboardingId, nextStage, note = '') {
    return this.request(`/offboardings/${offboardingId}/stage`, { method: 'POST', body: JSON.stringify({ nextStage, note }) });
  }
  toggleRetentionHold(offboardingId, hold, reason = '') {
    return this.request(`/offboardings/${offboardingId}/retention-hold`, { method: 'POST', body: JSON.stringify({ hold, reason }) });
  }

  // PO-13 Data Exports
  listTenantExportJobs(tenantId = '') {
    return this.request(`/exports${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ''}`);
  }
  createTenantExportJob(tenantId, payload) {
    return this.request(`/tenants/${tenantId}/exports`, { method: 'POST', body: JSON.stringify(payload) });
  }

  // PO-23 Coupons
  listCoupons(status = '') {
    return this.request(`/coupons${status ? `?status=${encodeURIComponent(status)}` : ''}`);
  }
  createCoupon(payload) {
    return this.request('/coupons', { method: 'POST', body: JSON.stringify(payload) });
  }
  quoteCoupon(payload) {
    return this.request('/coupons/quote', { method: 'POST', body: JSON.stringify(payload) });
  }
  listCouponRedemptions(couponId) {
    return this.request(`/coupons/${couponId}/redemptions`);
  }

  // PO-24 Churn & Dunning
  getChurnAnalytics(months = 6) {
    return this.request(`/analytics/churn?months=${months}`);
  }
  listFailedPaymentFollowUps() {
    return this.request('/dunning/follow-ups');
  }
  getDunningPolicy() {
    return this.request('/dunning/policy');
  }
  updateDunningPolicy(payload) {
    return this.request('/dunning/policy', { method: 'PUT', body: JSON.stringify(payload) });
  }

  // PO-30 Feature Config History & Rollback
  listFeatureConfigVersions(params = {}) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => Boolean(v))).toString();
    return this.request(`/features/history${qs ? `?${qs}` : ''}`);
  }
  rollbackFeatureConfigVersion(versionNumber, reason) {
    return this.request(`/features/history/${versionNumber}/rollback`, { method: 'POST', body: JSON.stringify({ reason }) });
  }
}

export default new PlatformPhase2Service();
