/**
 * Centralized client-side Step-Up Authentication coordinator for Platform Owner actions.
 * - Never stores step-up tokens in localStorage or sessionStorage.
 * - Keeps tokens strictly in memory for the single retry request.
 * - Dispatches a window event handled by PlatformLayout's <StepUpAuthModal />.
 */

let activeRequestResolver = null;

export const STEP_UP_EVENT_NAME = 'gymos:platform-step-up-request';

export function registerStepUpHandler(resolveFn) {
  activeRequestResolver = resolveFn;
  return () => {
    if (activeRequestResolver === resolveFn) {
      activeRequestResolver = null;
    }
  };
}

export function requestStepUpToken(meta = {}) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !activeRequestResolver) {
      resolve(null);
      return;
    }
    activeRequestResolver({
      meta,
      resolve,
    });
  });
}

/**
 * Drop-in wrapper around fetch() for Platform Owner mutations.
 * If the backend responds with 403 STEP_UP_REQUIRED, prompts StepUpAuthModal,
 * then transparently retries the exact original request once with X-Step-Up-Token.
 */
export async function fetchWithStepUp(url, options = {}) {
  const response = await fetch(url, options);
  if (response.status !== 403) return response;

  let payload = null;
  try {
    payload = await response.clone().json();
  } catch {
    return response;
  }

  if (payload?.code !== 'STEP_UP_REQUIRED' || !payload?.stepUp) {
    return response;
  }

  const token = await requestStepUpToken(payload.stepUp);
  if (!token) {
    // Operator cancelled — return original 403 without mutating anything
    return response;
  }

  const retryHeaders = {
    ...(options.headers || {}),
    'X-Step-Up-Token': token,
  };
  return fetch(url, { ...options, headers: retryHeaders });
}
