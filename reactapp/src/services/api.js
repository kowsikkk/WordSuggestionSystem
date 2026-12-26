const rawBaseUrl = process.env.REACT_APP_API_URL || 'http://localhost:8080';
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, '');
export const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

function createTimeoutController(externalSignal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  let timerId = null;

  const onExternalAbort = () => {
    controller.abort(externalSignal.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  if (typeof timeoutMs === 'number' && timeoutMs > 0) {
    timerId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }

  const cleanup = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  };

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup,
  };
}

async function performRequest(path, { signal, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS, credentials } = {}) {
  const { signal: requestSignal, didTimeout, cleanup } = createTimeoutController(signal, timeoutMs);

  let response;
  try {
    const fetchOptions = {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: requestSignal,
    };
    if (credentials) {
      fetchOptions.credentials = credentials;
    }
    response = await fetch(`${API_BASE_URL}${path}`, fetchOptions);
  } catch (err) {
    cleanup();
    if (didTimeout()) {
      const timeoutError = new Error(`Request timed out after ${timeoutMs} ms.`);
      timeoutError.code = 'ETIMEDOUT';
      timeoutError.isTimeout = true;
      throw timeoutError;
    }
    if (err && err.name === 'AbortError') {
      throw err;
    }
    const connectionError = new Error(
      `Unable to reach the server at ${API_BASE_URL}. It may still be starting up or temporarily unavailable.`
    );
    connectionError.code = 'NETWORK_ERROR';
    throw connectionError;
  }

  let data = null;
  try {
    data = await response.json();
  } catch (_) {
    data = null;
  } finally {
    cleanup();
  }

  return { status: response.status, ok: response.ok, data };
}

async function requestJson(path, options = {}) {
  const { status, ok, data } = await performRequest(path, options);

  if (!ok) {
    const apiError = new Error(
      (data && (data.error || data.message)) || `Request failed with status ${status}.`
    );
    apiError.status = status;
    apiError.code = (data && data.code) || 'API_ERROR';
    apiError.response = { status, data };
    throw apiError;
  }

  return data;
}

export function fetchLiveness(options = {}) {
  return performRequest('/health', { ...options, credentials: 'omit' });
}

export function fetchReadiness(options = {}) {
  return performRequest('/health/ready', { ...options, credentials: 'omit' });
}

export function fetchHealth(options) {
  return requestJson('/api/health', options);
}

export function fetchStats(options) {
  return requestJson('/api/stats', options);
}

export function fetchSuggestions(prefix, limit = 50, options) {
  const params = new URLSearchParams({
    prefix: prefix || '',
    limit: String(limit),
  });
  return requestJson(`/api/suggestions?${params.toString()}`, options);
}

export function fetchTrie(prefix, depth = 3, maxNodes = 45, options) {
  const params = new URLSearchParams({
    prefix: prefix || '',
    depth: String(depth),
    maxNodes: String(maxNodes),
  });
  return requestJson(`/api/trie?${params.toString()}`, options);
}
