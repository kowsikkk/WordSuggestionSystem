const rawBaseUrl = process.env.REACT_APP_API_URL || 'http://localhost:8080';
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, '');

async function requestJson(path, { signal } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw err;
    }
    const connectionError = new Error(
      `Unable to reach the Java backend at ${API_BASE_URL}. Confirm the server is running and CORS is enabled.`
    );
    connectionError.code = 'NETWORK_ERROR';
    throw connectionError;
  }

  let data = null;
  try {
    data = await response.json();
  } catch (_) {
    data = null;
  }

  if (!response.ok) {
    const apiError = new Error(
      (data && data.error) || `Request failed with status ${response.status}.`
    );
    apiError.status = response.status;
    apiError.code = (data && data.code) || 'API_ERROR';
    throw apiError;
  }

  return data;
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
