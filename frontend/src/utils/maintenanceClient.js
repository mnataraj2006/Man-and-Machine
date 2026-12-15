const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

let interceptorInstalled = false;

export function installMaintenanceFetchInterceptor() {
  if (interceptorInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  interceptorInstalled = true;
  const originalFetch = window.fetch.bind(window);

  window.fetch = async (...args) => {
    const response = await originalFetch(...args);
    if (response.status === 503) {
      try {
        const cloned = response.clone();
        const data = await cloned.json().catch(() => null);
        if (data && data.code === 'MAINTENANCE_MODE') {
          window.dispatchEvent(
            new CustomEvent('mm-maintenance-mode', {
              detail: data.maintenance || {
                active: true,
                message: data.message || 'Scheduled maintenance in progress.',
              },
            })
          );
        }
      } catch {
        // ignore non-JSON 503 responses
      }
    }
    return response;
  };
}

export async function fetchMaintenanceStatus() {
  try {
    const response = await fetch(`${API_BASE_URL}/maintenance/status`);
    if (!response.ok) return null;
    const data = await response.json().catch(() => null);
    return data?.maintenance || null;
  } catch {
    return null;
  }
}
