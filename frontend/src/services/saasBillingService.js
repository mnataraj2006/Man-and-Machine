import authService from './auth.js';
import { fetchWithStepUp } from '../utils/platformStepUp.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

class SaasBillingService {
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
    const response = await fetchWithStepUp(`${API_BASE_URL}/billing${endpoint}`, {
      ...options,
      headers: { ...this.getAuthHeaders(), ...options.headers },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) {
        authService.logout();
        if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
      }
      throw new Error(data.message || `Request failed (${response.status})`);
    }
    return data;
  }

  // Tenant Billing Portal
  getOverview(options = {}) {
    return this.request('/overview', { signal: options.signal });
  }

  getPlans() {
    return this.request('/plans');
  }

  async getPublicPlans() {
    const response = await fetch(`${API_BASE_URL}/billing/plans`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Failed to load subscription plans.');
    }
    return data;
  }

  async getRegistrationQuote(payload) {
    const response = await fetch(`${API_BASE_URL}/billing/public/register/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Failed to calculate plan quote.');
    }
    return data;
  }

  async initiatePublicRegistration(payload) {
    const response = await fetch(`${API_BASE_URL}/billing/public/register/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Failed to initiate gym registration.');
    }
    return data;
  }

  async verifyPublicRegistrationPayment(payload) {
    const response = await fetch(`${API_BASE_URL}/billing/public/register/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Payment verification failed.');
    }
    return data;
  }

  async completeSandboxRegistration(payload) {
    const response = await fetch(`${API_BASE_URL}/billing/public/register/sandbox-complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || 'Sandbox payment completion failed.');
    }
    return data;
  }

  async cancelPublicRegistrationPayment(payload) {
    const response = await fetch(`${API_BASE_URL}/billing/public/register/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    return data;
  }

  startTrial(payload = {}) {
    return this.request('/trial/start', { method: 'POST', body: JSON.stringify(payload) });
  }

  createCheckoutOrder(payload) {
    return this.request('/checkout/order', { method: 'POST', body: JSON.stringify(payload) });
  }

  verifyCheckoutPayment(payload) {
    return this.request('/checkout/verify', { method: 'POST', body: JSON.stringify(payload) });
  }

  completeSandboxPayment(payload) {
    return this.request('/checkout/sandbox-complete', { method: 'POST', body: JSON.stringify(payload) });
  }

  previewPlanChange(payload) {
    return this.request('/plan-change/preview', { method: 'POST', body: JSON.stringify(payload) });
  }

  requestPlanChange(payload) {
    return this.request('/plan-change', { method: 'POST', body: JSON.stringify(payload) });
  }

  withdrawScheduledChanges() {
    return this.request('/withdraw-scheduled', { method: 'POST', body: JSON.stringify({}) });
  }

  updateBillingProfile(payload) {
    return this.request('/profile', { method: 'PUT', body: JSON.stringify(payload) });
  }

  cancelSubscription(payload) {
    return this.request('/cancel', { method: 'POST', body: JSON.stringify(payload) });
  }

  getInvoiceDownloadUrl(invoiceId) {
    return `${API_BASE_URL}/billing/invoices/${invoiceId}/download`;
  }

  async downloadInvoice(invoiceId, filename = 'saas-invoice.html') {
    const response = await fetch(`${API_BASE_URL}/billing/invoices/${invoiceId}/download`, {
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

  // Platform Admin
  getPlatformAnalytics() {
    return this.request('/platform/analytics');
  }

  listPlatformTenants() {
    return this.request('/platform/tenants');
  }

  listAllPlans() {
    return this.request('/platform/plans');
  }

  getPlanDetails(id) {
    return this.request(`/platform/plans/${id}`);
  }

  createPlan(payload) {
    return this.request('/platform/plans', { method: 'POST', body: JSON.stringify(payload) });
  }

  updatePlan(id, payload) {
    return this.request(`/platform/plans/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  }

  duplicatePlan(id, payload = {}) {
    return this.request(`/platform/plans/${id}/duplicate`, { method: 'POST', body: JSON.stringify(payload) });
  }

  previewPlanChanges(id, payload) {
    return this.request(`/platform/plans/${id}/preview-changes`, { method: 'POST', body: JSON.stringify(payload) });
  }

  getPlanVersions(id) {
    return this.request(`/platform/plans/${id}/versions`);
  }

  restorePlanVersion(id, version) {
    return this.request(`/platform/plans/${id}/versions/${version}/restore`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  validateFeatures(enabledFeatures = []) {
    return this.request('/platform/plans/validate-features', {
      method: 'POST',
      body: JSON.stringify({ enabledFeatures }),
    });
  }

  updatePlanStatus(id, payload) {
    return this.request(`/platform/plans/${id}/status`, { method: 'PATCH', body: JSON.stringify(payload) });
  }

  deletePlan(id) {
    return this.request(`/platform/plans/${id}`, { method: 'DELETE' });
  }

  assignPlan(tenantId, payload) {
    return this.request(`/platform/tenants/${tenantId}/assign-plan`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  extendTrial(subscriptionId, payload) {
    return this.request(`/platform/subscriptions/${subscriptionId}/extend-trial`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  suspendSubscription(subscriptionId, payload) {
    return this.request(`/platform/subscriptions/${subscriptionId}/suspend`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  reactivateSubscription(subscriptionId, payload) {
    return this.request(`/platform/subscriptions/${subscriptionId}/reactivate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  refundPayment(paymentId, payload) {
    return this.request(`/platform/payments/${paymentId}/refund`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  getPlatformConfig() {
    return this.request('/platform/config');
  }

  updatePlatformConfig(payload) {
    return this.request('/platform/config', { method: 'PUT', body: JSON.stringify(payload) });
  }
}

export default new SaasBillingService();
