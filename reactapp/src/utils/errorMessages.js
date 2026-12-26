export const isRequestCanceled = (error) => {
  if (!error) return false;
  return (
    error.code === 'ERR_CANCELED' ||
    error.name === 'CanceledError' ||
    error.name === 'AbortError'
  );
};

export const isTimeoutError = (error) => {
  if (!error) return false;
  if (error.isTimeout === true || error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
    return true;
  }
  const message = typeof error.message === 'string' ? error.message.toLowerCase() : '';
  return message.includes('timeout') || message.includes('timed out');
};

export const getErrorStatus = (error) => {
  if (!error) return undefined;
  if (typeof error.status === 'number') return error.status;
  if (typeof error.response?.status === 'number') return error.response.status;
  return undefined;
};

export const isBackendStartupError = (error) => {
  if (!error || isRequestCanceled(error)) return false;
  const status = getErrorStatus(error);
  if (status === 502 || status === 503 || status === 504) return true;
  if (isTimeoutError(error)) return true;
  if (status === undefined) return true;
  return false;
};

const isLikelyInternalError = (message) => {
  const lower = message.toLowerCase();
  return (
    lower.includes('exception') ||
    lower.includes('stack') ||
    lower.includes('java.') ||
    lower.includes('nullpointer') ||
    lower.includes('outofmemory') ||
    lower.includes('password') ||
    lower.includes('secret')
  );
};

/**
 * Produces a safe, user-facing message without assuming every network failure is CORS
 * and without exposing internal configuration, stack traces, or secrets.
 */
export const getApiErrorMessage = (error, options = {}) => {
  const {
    fallback = 'Unable to complete your request. Please try again.'
  } = options;

  if (!error) return fallback;
  if (isRequestCanceled(error)) {
    return 'Request was cancelled. Please try again.';
  }

  const status = getErrorStatus(error);
  const rawServerMessage =
    (typeof error.response?.data?.error === 'string' && error.response.data.error) ||
    (typeof error.response?.data?.message === 'string' && error.response.data.message) ||
    null;
  const serverMessage = rawServerMessage && rawServerMessage.trim() ? rawServerMessage.trim() : null;

  if (status === 502) {
    return 'The server is temporarily unavailable or still starting up (HTTP 502). Please wait a moment and try again.';
  }

  if (status === 503) {
    if (error.code === 'TRIE_NOT_READY') {
      return 'The server is awake, but the Trie word dataset is still initializing (HTTP 503). Please wait a moment.';
    }
    return 'The service is temporarily unavailable (HTTP 503). It may still be starting up—please wait and try again.';
  }

  if (status === 504) {
    return 'The server took too long to respond (HTTP 504). Please try again shortly.';
  }

  if (status === 429) {
    return serverMessage || 'Too many requests. Please wait a moment before trying again.';
  }

  if (status === 404) {
    return 'The requested resource was not found.';
  }

  if (status === 400 && serverMessage && !isLikelyInternalError(serverMessage)) {
    return serverMessage;
  }

  if (status >= 500) {
    return 'A server error occurred while processing your request. Please try again later.';
  }

  if (isTimeoutError(error)) {
    return 'The request timed out while waiting for the server. The server may still be starting up—please wait and try again.';
  }

  if (status === undefined) {
    return 'Could not reach the server. It may still be starting up, temporarily offline, or your connection/browser blocked the response. Please wait a moment and try again.';
  }

  if (serverMessage && !isLikelyInternalError(serverMessage)) {
    return serverMessage;
  }

  return fallback;
};
