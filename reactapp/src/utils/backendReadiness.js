import { fetchLiveness, fetchReadiness } from '../services/api';
import { getErrorStatus, isRequestCanceled, isTimeoutError } from './errorMessages';

export const HEALTH_ENDPOINT = '/health';
export const READINESS_ENDPOINT = '/health/ready';
export const MAX_STARTUP_WAIT_MS = 6 * 60 * 1000; // 6 minutes
export const REQUEST_TIMEOUT_MS = 15 * 1000; // 15 seconds per probe
export const INITIAL_RETRY_DELAY_MS = 3 * 1000; // 3 seconds
export const MAX_RETRY_DELAY_MS = 15 * 1000; // 15 seconds cap
export const RETRY_BACKOFF_FACTOR = 1.5;
export const READY_STALE_MS = 4 * 60 * 1000; // 4 minutes

const SERVICE_NAME = 'WordSuggestionSystem';

const INITIAL_STATE = {
  status: 'idle', // 'idle' | 'checking' | 'starting' | 'ready' | 'unavailable'
  attempt: 0,
  elapsedMs: 0,
  lastCheckedAt: null,
  lastReadyAt: null,
  errorMessage: '',
  lastError: null,
};

let state = { ...INITIAL_STATE };
const listeners = new Set();
let inFlightPromise = null;
let activeAbortController = null;
let activeDelayTimer = null;
let activeDelayReject = null;
let runGeneration = 0;

const notify = () => {
  const snapshot = { ...state };
  listeners.forEach((listener) => listener(snapshot));
};

const updateState = (partial) => {
  state = { ...state, ...partial };
  notify();
};

export const getReadinessState = () => ({ ...state });

export const subscribeReadiness = (listener) => {
  listeners.add(listener);
  listener({ ...state });
  return () => {
    listeners.delete(listener);
  };
};

export const isReadinessFresh = (now = Date.now()) => {
  if (state.status !== 'ready' || !state.lastReadyAt) {
    return false;
  }
  return now - state.lastReadyAt < READY_STALE_MS;
};

const isValidHealthResponse = (response) => {
  if (!response || response.status !== 200) {
    return false;
  }
  const data = response.data;
  return Boolean(data && data.status === 'UP' && data.service === SERVICE_NAME);
};

const isValidTrieReadinessResponse = (response) => {
  if (!isValidHealthResponse(response)) {
    return false;
  }
  const data = response.data;
  return (
    data.trie === 'READY' &&
    typeof data.wordCount === 'number' &&
    data.wordCount > 0
  );
};

const classifyProbeFailure = (error, checkingReadiness = false) => {
  const status = getErrorStatus(error);
  if (status === 502) {
    return 'The server returned HTTP 502 Bad Gateway while starting up.';
  }
  if (status === 503) {
    return checkingReadiness
      ? 'The server is awake, but the Trie word dataset is still initializing (HTTP 503).'
      : 'The server is temporarily unavailable (HTTP 503).';
  }
  if (status === 504) {
    return 'The server gateway timed out (HTTP 504).';
  }
  if (isTimeoutError(error)) {
    return checkingReadiness
      ? 'The Trie readiness check timed out while waiting for the server.'
      : 'The health check request timed out while waiting for the server.';
  }
  if (status === undefined) {
    return 'Unable to reach the server yet. It may still be waking up or blocked by a network/cross-origin issue.';
  }
  return `The server returned an unexpected response (HTTP ${status}).`;
};

const clearPendingDelay = () => {
  if (activeDelayTimer !== null) {
    clearTimeout(activeDelayTimer);
    activeDelayTimer = null;
  }
  if (activeDelayReject) {
    const rejectFn = activeDelayReject;
    activeDelayReject = null;
    rejectFn(Object.assign(new Error('Warm-up cancelled'), { code: 'ERR_CANCELED' }));
  }
};

const waitWithCancel = (delayMs) =>
  new Promise((resolve, reject) => {
    activeDelayReject = reject;
    activeDelayTimer = setTimeout(() => {
      activeDelayTimer = null;
      activeDelayReject = null;
      resolve();
    }, delayMs);
  });

export const cancelWarmUp = () => {
  runGeneration += 1;
  clearPendingDelay();
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  inFlightPromise = null;
};

export const resetReadinessForTests = () => {
  cancelWarmUp();
  state = { ...INITIAL_STATE };
  listeners.clear();
};

export const markBackendUnavailable = (error) => {
  const now = Date.now();
  const message = error
    ? classifyProbeFailure(error, false)
    : 'Connection to the server was lost. Checking server availability...';
  updateState({
    status: 'starting',
    lastCheckedAt: now,
    lastReadyAt: null,
    errorMessage: message,
    lastError: error || null,
  });
  return startWarmUp({ force: true });
};

/**
 * Starts a bounded two-stage warm-up sequence:
 * 1) GET /health confirms the Java server process is awake.
 * 2) GET /health/ready confirms the Trie and word dataset are initialized.
 * Deduplicates concurrent calls and stops completely once ready (no keep-alive pings).
 */
export const startWarmUp = (options = {}) => {
  const {
    force = false,
    maxWaitMs = MAX_STARTUP_WAIT_MS,
    requestTimeoutMs = REQUEST_TIMEOUT_MS,
    initialDelayMs = INITIAL_RETRY_DELAY_MS,
    maxDelayMs = MAX_RETRY_DELAY_MS,
  } = options;

  if (!force && isReadinessFresh()) {
    return Promise.resolve(true);
  }

  if (inFlightPromise) {
    return inFlightPromise;
  }

  const generation = ++runGeneration;
  const startedAt = Date.now();

  updateState({
    status: state.status === 'unavailable' ? 'starting' : 'checking',
    attempt: 0,
    elapsedMs: 0,
    errorMessage: '',
    lastError: null,
  });

  const run = async () => {
    let attempt = 0;
    let delayMs = initialDelayMs;
    let appAvailable = false;

    while (generation === runGeneration) {
      attempt += 1;
      const elapsedBefore = Date.now() - startedAt;

      const controller = new AbortController();
      activeAbortController = controller;

      updateState({
        attempt,
        elapsedMs: elapsedBefore,
        status: attempt === 1 && state.status === 'checking' ? 'checking' : 'starting',
      });

      try {
        if (!appAvailable) {
          const healthResponse = await fetchLiveness({
            timeoutMs: requestTimeoutMs,
            signal: controller.signal,
          });

          if (generation !== runGeneration) {
            return false;
          }

          if (!isValidHealthResponse(healthResponse)) {
            const status = getErrorStatus(healthResponse);
            updateState({
              status: 'starting',
              lastCheckedAt: Date.now(),
              elapsedMs: Date.now() - startedAt,
              errorMessage:
                status && status !== 200
                  ? classifyProbeFailure(healthResponse, false)
                  : 'The server responded, but it is not ready yet.',
            });
          } else {
            appAvailable = true;
          }
        }

        if (appAvailable) {
          const readyResponse = await fetchReadiness({
            timeoutMs: requestTimeoutMs,
            signal: controller.signal,
          });

          if (generation !== runGeneration) {
            return false;
          }

          const now = Date.now();
          if (isValidTrieReadinessResponse(readyResponse)) {
            updateState({
              status: 'ready',
              attempt,
              elapsedMs: now - startedAt,
              lastCheckedAt: now,
              lastReadyAt: now,
              errorMessage: '',
              lastError: null,
            });
            return true;
          }

          const readyStatus = getErrorStatus(readyResponse);
          if (readyStatus === 502 || readyStatus === 504) {
            appAvailable = false;
          }

          updateState({
            status: 'starting',
            lastCheckedAt: now,
            elapsedMs: now - startedAt,
            errorMessage:
              readyStatus === 503
                ? classifyProbeFailure(readyResponse, true)
                : readyStatus && readyStatus !== 200
                ? classifyProbeFailure(readyResponse, true)
                : 'The server is awake, but the Trie word dataset is not ready yet.',
          });
        }
      } catch (error) {
        if (generation !== runGeneration || isRequestCanceled(error)) {
          return false;
        }

        const status = getErrorStatus(error);
        if (appAvailable && (status === 502 || status === 504 || status === undefined)) {
          appAvailable = false;
        }

        const now = Date.now();
        updateState({
          status: 'starting',
          lastCheckedAt: now,
          elapsedMs: now - startedAt,
          errorMessage: classifyProbeFailure(error, appAvailable),
          lastError: error,
        });
      } finally {
        if (activeAbortController === controller) {
          activeAbortController = null;
        }
      }

      const elapsedAfter = Date.now() - startedAt;
      if (elapsedAfter >= maxWaitMs) {
        updateState({
          status: 'unavailable',
          elapsedMs: elapsedAfter,
          errorMessage:
            'The server is currently unavailable after waiting several minutes. Please try again in a moment, or check the service status.',
        });
        return false;
      }

      const remainingMs = maxWaitMs - elapsedAfter;
      const sleepMs = Math.min(delayMs, remainingMs);
      delayMs = Math.min(Math.round(delayMs * RETRY_BACKOFF_FACTOR), maxDelayMs);

      try {
        await waitWithCancel(sleepMs);
      } catch (_) {
        return false;
      }
    }

    return false;
  };

  inFlightPromise = run().finally(() => {
    if (generation === runGeneration) {
      inFlightPromise = null;
    }
  });

  return inFlightPromise;
};

/**
 * Ensures the backend and Trie dataset passed a fresh readiness check before dependent actions.
 */
export const ensureBackendReady = (options = {}) => {
  if (isReadinessFresh()) {
    return Promise.resolve(true);
  }
  return startWarmUp(options);
};
