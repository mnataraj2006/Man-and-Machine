const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TOKEN_KEY = 'mm_auth_token';

const getToken = () => localStorage.getItem(TOKEN_KEY);

const jsonHeaders = () => {
  const token = getToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

const authOnlyHeaders = () => {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

const handleRes = async (res) => {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `Request failed (${res.status})`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
};

export const migrationService = {
  getOverview: async () => {
    const res = await fetch(`${BASE_URL}/migration/overview`, { headers: jsonHeaders() });
    return handleRes(res);
  },

  getBranchesAndDevices: async () => {
    const res = await fetch(`${BASE_URL}/migration/branches-and-devices`, { headers: jsonHeaders() });
    return handleRes(res);
  },

  getBiometricSyncStatus: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/biometric-sync`, { headers: jsonHeaders() });
    return handleRes(res);
  },

  listBiometricSyncRecords: async (sessionId, params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/biometric-sync/records?${qs.toString()}`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  listFailedRecords: async (sessionId, params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/failed-records?${qs.toString()}`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  updateFailedRecord: async (sessionId, recordId, payload) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/failed-records/${recordId}`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
    return handleRes(res);
  },

  retryFailedImports: async (sessionId, payload = {}) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/retry-failed-imports`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
    return handleRes(res);
  },

  recoverStaffSession: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/recover-staff`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({}),
    });
    return handleRes(res);
  },

  reconcileSourceToDatabase: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/reconcile-source`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  recoverMissingMembers: async (sessionId, recordIds = []) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/recover-missing-members`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ recordIds }),
    });
    return handleRes(res);
  },

  retryBiometricSync: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/biometric-sync/retry`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({}),
    });
    return handleRes(res);
  },

  createSession: async (payload) => {
    const res = await fetch(`${BASE_URL}/migration/sessions`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
    return handleRes(res);
  },

  getSession: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}`, { headers: jsonHeaders() });
    return handleRes(res);
  },

  uploadSourceFile: async (sessionId, { file, category = 'AUTO', autoDetectCategory, sheetName = '', headerRow = null, importAllSheets = false, allowDuplicateFile = false }) => {
    const form = new FormData();
    form.append('file', file);
    form.append('category', category);
    form.append('autoDetectCategory', String(autoDetectCategory !== undefined ? autoDetectCategory : category === 'AUTO'));
    if (sheetName) form.append('sheetName', sheetName);
    if (headerRow) form.append('headerRow', String(headerRow));
    if (importAllSheets) form.append('importAllSheets', 'true');
    if (allowDuplicateFile) form.append('allowDuplicateFile', 'true');
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/upload`, {
      method: 'POST',
      headers: authOnlyHeaders(),
      body: form,
    });
    return handleRes(res);
  },

  uploadSourceFiles: async (sessionId, { files = [], category = 'AUTO', autoDetectCategory, sheetName = '', headerRow = null, allowDuplicateFile = false }) => {
    const form = new FormData();
    for (const file of files) {
      form.append('files', file);
    }
    form.append('category', category);
    form.append('autoDetectCategory', String(autoDetectCategory !== undefined ? autoDetectCategory : category === 'AUTO'));
    if (sheetName) form.append('sheetName', sheetName);
    if (headerRow) form.append('headerRow', String(headerRow));
    if (allowDuplicateFile) form.append('allowDuplicateFile', 'true');
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/uploads`, {
      method: 'POST',
      headers: authOnlyHeaders(),
      body: form,
    });
    return handleRes(res);
  },

  removeSourceFile: async (sessionId, sourceId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/sources/${encodeURIComponent(sourceId)}`, {
      method: 'DELETE',
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  updateSourceCategory: async (sessionId, sourceId, category) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/sources/${encodeURIComponent(sourceId)}/category`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify({ category }),
    });
    return handleRes(res);
  },

  restageSession: async (sessionId, payload = {}) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/restage`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
    return handleRes(res);
  },

  getSessionPlans: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/plans`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  getSessionStaffOptions: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/staff-options`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  listPresets: async (category = '') => {
    const qs = category ? `?category=${encodeURIComponent(category)}` : '';
    const res = await fetch(`${BASE_URL}/migration/presets${qs}`, { headers: jsonHeaders() });
    return handleRes(res);
  },

  savePreset: async (payload) => {
    const res = await fetch(`${BASE_URL}/migration/presets`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
    return handleRes(res);
  },

  searchSessionMembers: async (sessionId, q = '') => {
    const res = await fetch(
      `${BASE_URL}/migration/sessions/${encodeURIComponent(sessionId)}/member-search?q=${encodeURIComponent(q)}`,
      { headers: jsonHeaders() }
    );
    return handleRes(res);
  },

  downloadErrorReportUrl: (sessionId) =>
    `${BASE_URL}/migration/sessions/${encodeURIComponent(sessionId)}/errors.csv?scope=failed`,

  downloadFullReportUrl: (sessionId) =>
    `${BASE_URL}/migration/sessions/${encodeURIComponent(sessionId)}/errors.csv?scope=all`,

  updateConfig: async (sessionId, payload) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/config`, {
      method: 'PUT',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
    return handleRes(res);
  },

  listStagingRecords: async (sessionId, params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/staging?${qs.toString()}`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  getMemberPreview: async (sessionId, params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/member-preview?${qs.toString()}`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  getConflictDetail: async (sessionId, recordId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/staging/${recordId}/detail`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  validateConflictIdentifier: async (sessionId, recordId, payload) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/staging/${recordId}/validate-identifier`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
    return handleRes(res);
  },

  resolveConflict: async (sessionId, recordId, payload) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/staging/${recordId}/resolve`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
    return handleRes(res);
  },

  undoConflictResolution: async (sessionId, recordId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/staging/${recordId}/undo`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({}),
    });
    return handleRes(res);
  },

  bulkResolveConflicts: async (sessionId, payload) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/staging/bulk-resolve`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    });
    return handleRes(res);
  },

  generatePreview: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/preview`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({}),
    });
    return handleRes(res);
  },

  approveSession: async (sessionId, note = '') => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/approve`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ note }),
    });
    return handleRes(res);
  },

  executeSession: async (sessionId, batchSize = 200) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/execute`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ batchSize }),
    });
    return handleRes(res);
  },

  pauseSession: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/pause`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({}),
    });
    return handleRes(res);
  },

  cancelSession: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/cancel`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({}),
    });
    return handleRes(res);
  },

  deleteDraftSession: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}`, {
      method: 'DELETE',
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  previewLegacyIdRecovery: async (branchId = '') => {
    const qs = branchId && branchId !== 'ALL' ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const res = await fetch(`${BASE_URL}/migration/reconcile-legacy-ids/preview${qs}`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  applyLegacyIdRecovery: async (profileIds = []) => {
    const res = await fetch(`${BASE_URL}/migration/reconcile-legacy-ids/apply`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ profileIds }),
    });
    return handleRes(res);
  },

  previewEmployeePinRecovery: async (branchId = '') => {
    const qs = branchId && branchId !== 'ALL' ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const res = await fetch(`${BASE_URL}/migration/reconcile-employee-pins/preview${qs}`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  applyEmployeePinRecovery: async (employeeIds = []) => {
    const res = await fetch(`${BASE_URL}/migration/reconcile-employee-pins/apply`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ employeeIds }),
    });
    return handleRes(res);
  },

  previewRollback: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/rollback/preview`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  executeRollback: async (sessionId) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/rollback`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({}),
    });
    return handleRes(res);
  },

  updateCutoverChecklist: async (sessionId, checklist) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/cutover`, {
      method: 'PUT',
      headers: jsonHeaders(),
      body: JSON.stringify({ checklist }),
    });
    return handleRes(res);
  },

  listDeviceCapabilities: async () => {
    const res = await fetch(`${BASE_URL}/migration/devices/capabilities`, { headers: jsonHeaders() });
    return handleRes(res);
  },

  requestDeviceDiscovery: async (deviceId) => {
    const res = await fetch(`${BASE_URL}/migration/devices/${deviceId}/discover`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({}),
    });
    return handleRes(res);
  },

  getDiscoveredUsers: async (deviceId) => {
    const res = await fetch(`${BASE_URL}/migration/devices/${deviceId}/discovered-users`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  importDeviceUsersToSession: async (sessionId, { deviceId, users = null }) => {
    const res = await fetch(`${BASE_URL}/migration/sessions/${sessionId}/device-users`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ deviceId, users }),
    });
    return handleRes(res);
  },

  downloadTemplateUrl: (category, format = 'xlsx') =>
    `${BASE_URL}/migration/templates/${encodeURIComponent(category)}?format=${encodeURIComponent(format)}`,

  getFieldDefinitions: async (category = 'MEMBERS') => {
    const res = await fetch(`${BASE_URL}/migration/field-definitions/${encodeURIComponent(category)}`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  diagnoseStaleReferences: async () => {
    const res = await fetch(`${BASE_URL}/migration/stale-references/diagnose`, {
      headers: jsonHeaders(),
    });
    return handleRes(res);
  },

  repairStaleReferences: async () => {
    const res = await fetch(`${BASE_URL}/migration/stale-references/repair`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({}),
    });
    return handleRes(res);
  },
};
