import authService from './auth.js';
import { fetchWithStepUp } from '../utils/platformStepUp.js';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

class PlatformPhase3Service {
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
    const response = await fetchWithStepUp(`${API_BASE_URL}/platform/phase3${endpoint}`, {
      ...options,
      headers: { ...this.getAuthHeaders(), ...options.headers },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || `Request failed (${response.status})`);
    }
    return data;
  }

  // 3A Providers
  getAllProviders(refresh = false) {
    return this.request(`/providers${refresh ? '?refresh=1' : ''}`);
  }
  getProvider(name, refresh = false) {
    return this.request(`/providers/${encodeURIComponent(name)}${refresh ? '?refresh=1' : ''}`);
  }

  // 3B Queues, Failed Jobs, Scheduled Tasks, Outbox
  listQueues() {
    return this.request('/queues');
  }
  pauseQueue(name, reason = '') {
    return this.request(`/queues/${encodeURIComponent(name)}/pause`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }
  resumeQueue(name, reason = '') {
    return this.request(`/queues/${encodeURIComponent(name)}/resume`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }
  listFailedJobs(queueName = '') {
    return this.request(`/jobs/failed${queueName ? `?queueName=${encodeURIComponent(queueName)}` : ''}`);
  }
  retryFailedJob(queueName, jobId, reason = '') {
    return this.request(`/queues/${encodeURIComponent(queueName)}/jobs/${encodeURIComponent(jobId)}/retry`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }
  listScheduledTasks() {
    return this.request('/scheduled-tasks');
  }
  runScheduledTask(taskId, dryRun = false) {
    return this.request(`/scheduled-tasks/${encodeURIComponent(taskId)}/run`, {
      method: 'POST',
      body: JSON.stringify({ dryRun }),
    });
  }
  getOutboxOverview() {
    return this.request('/outbox');
  }

  // 3C Communications
  getCommunicationOverview() {
    return this.request('/communications');
  }

  // 3D Financial Reconciliation, Refund Reconciliation & Dry-Run Invoice Maintenance
  runFinancialReconciliation(environment = '') {
    return this.request(`/finance/reconciliation${environment ? `?environment=${encodeURIComponent(environment)}` : ''}`);
  }
  getRefundReconciliation() {
    return this.request('/finance/refunds/reconciliation');
  }
  previewInvoiceMaintenance() {
    return this.request('/finance/invoices/maintenance/preview', { method: 'POST' });
  }
  executeInvoiceMaintenance(previewId, previewHash, reason) {
    return this.request('/finance/invoices/maintenance/execute', {
      method: 'POST',
      body: JSON.stringify({ previewId, previewHash, reason }),
    });
  }
}

export default new PlatformPhase3Service();
