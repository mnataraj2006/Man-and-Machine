/**
 * Centralized client-side Step-Up Authentication coordinator for Platform Owner actions.
 * - Never stores step-up tokens in localStorage or sessionStorage.
 * - Keeps tokens strictly in memory for the single retry request.
 * - Serializes concurrent prompts so an unrelated operation can never hijack another's token.
 */

let uiHandler = null;
let pendingQueue = [];
let activePrompt = null;

export const STEP_UP_EVENT_NAME = 'gymos:platform-step-up-request';

function flushNext() {
  if (activePrompt || !uiHandler || pendingQueue.length === 0) return;
  const next = pendingQueue.shift();
  activePrompt = next;
  uiHandler({
    meta: next.meta,
    resolve: (token) => {
      if (activePrompt !== next) return;
      activePrompt = null;
      next.resolve(token || null);
      flushNext();
    },
  });
}

export function registerStepUpHandler(handlerFn) {
  uiHandler = handlerFn;
  flushNext();
  return () => {
    if (uiHandler === handlerFn) {
      uiHandler = null;
      // Cancel any queued prompts cleanly so no mutation fires without explicit approval
      if (activePrompt) {
        activePrompt.resolve(null);
        activePrompt = null;
      }
      while (pendingQueue.length > 0) {
        pendingQueue.shift().resolve(null);
      }
    }
  };
}

export function requestStepUpToken(meta = {}) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !uiHandler) {
      resolve(null);
      return;
    }
    pendingQueue.push({ meta, resolve });
    flushNext();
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
    // Operator cancelled — never execute the mutation
    return response;
  }

  const retryHeaders = {
    ...(options.headers || {}),
    'X-Step-Up-Token': token,
  };
  return fetch(url, { ...options, headers: retryHeaders });
}
