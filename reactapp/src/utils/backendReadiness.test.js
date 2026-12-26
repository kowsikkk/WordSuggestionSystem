import { fetchLiveness, fetchReadiness, fetchSuggestions } from '../services/api';
import {
  cancelWarmUp,
  ensureBackendReady,
  getReadinessState,
  markBackendUnavailable,
  MAX_STARTUP_WAIT_MS,
  READY_STALE_MS,
  REQUEST_TIMEOUT_MS,
  resetReadinessForTests,
  startWarmUp,
  subscribeReadiness,
} from './backendReadiness';
import { getApiErrorMessage, isBackendStartupError } from './errorMessages';

jest.mock('../services/api', () => {
  const actual = jest.requireActual('../services/api');
  return {
    ...actual,
    fetchLiveness: jest.fn(),
    fetchReadiness: jest.fn(),
  };
});

const HEALTH_UP = {
  status: 200,
  ok: true,
  data: { status: 'UP', service: 'WordSuggestionSystem' },
};

const TRIE_READY = {
  status: 200,
  ok: true,
  data: {
    status: 'UP',
    service: 'WordSuggestionSystem',
    trie: 'READY',
    wordCount: 7781,
    nodeCount: 25641,
  },
};

describe('backendReadiness utility', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetReadinessForTests();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    cancelWarmUp();
  });

  test('uses ~6 minute maximum startup timeout and 15s per-request timeout', () => {
    expect(MAX_STARTUP_WAIT_MS).toBe(6 * 60 * 1000);
    expect(REQUEST_TIMEOUT_MS).toBe(15 * 1000);
  });

  test('checks /health then /health/ready, marks ready, and stops polling', async () => {
    fetchLiveness.mockResolvedValue(HEALTH_UP);
    fetchReadiness.mockResolvedValue(TRIE_READY);

    const ready = await startWarmUp({ initialDelayMs: 5, maxWaitMs: 500 });

    expect(ready).toBe(true);
    expect(getReadinessState().status).toBe('ready');
    expect(fetchLiveness).toHaveBeenCalledTimes(1);
    expect(fetchReadiness).toHaveBeenCalledTimes(1);
    expect(fetchLiveness).toHaveBeenCalledWith(
      expect.objectContaining({ timeoutMs: REQUEST_TIMEOUT_MS })
    );

    // Calling ensureBackendReady while fresh should NOT issue any extra request
    const readyAgain = await ensureBackendReady({ initialDelayMs: 5, maxWaitMs: 500 });
    expect(readyAgain).toBe(true);
    expect(fetchLiveness).toHaveBeenCalledTimes(1);
    expect(fetchReadiness).toHaveBeenCalledTimes(1);
  });

  test('waits for Trie readiness when /health is UP but /health/ready returns 503 or wordCount=0', async () => {
    fetchLiveness.mockResolvedValue(HEALTH_UP);
    fetchReadiness
      .mockResolvedValueOnce({ status: 503, ok: false, data: { status: 'DOWN', trie: 'NOT_READY' } })
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        data: { status: 'UP', service: 'WordSuggestionSystem', trie: 'READY', wordCount: 0 },
      })
      .mockResolvedValueOnce(TRIE_READY);

    const ready = await startWarmUp({
      initialDelayMs: 5,
      maxDelayMs: 10,
      maxWaitMs: 1000,
    });

    expect(ready).toBe(true);
    expect(getReadinessState().status).toBe('ready');
    expect(fetchLiveness).toHaveBeenCalledTimes(1);
    expect(fetchReadiness).toHaveBeenCalledTimes(3);
  });

  test('retries on 502 and unexpected 200 proxy body until backend and Trie are READY', async () => {
    fetchLiveness
      .mockRejectedValueOnce({ status: 502, response: { status: 502 } })
      .mockResolvedValueOnce({ status: 200, ok: true, data: '<html>proxy loading</html>' })
      .mockResolvedValueOnce(HEALTH_UP);
    fetchReadiness.mockResolvedValueOnce(TRIE_READY);

    const ready = await startWarmUp({
      initialDelayMs: 5,
      maxDelayMs: 10,
      maxWaitMs: 1000,
    });

    expect(ready).toBe(true);
    expect(getReadinessState().status).toBe('ready');
    expect(fetchLiveness).toHaveBeenCalledTimes(3);
    expect(fetchReadiness).toHaveBeenCalledTimes(1);
  });

  test('rechecks /health if /health/ready loses connectivity with 502', async () => {
    fetchLiveness.mockResolvedValue(HEALTH_UP);
    fetchReadiness
      .mockRejectedValueOnce({ status: 502, response: { status: 502 } })
      .mockResolvedValueOnce(TRIE_READY);

    const ready = await startWarmUp({
      initialDelayMs: 5,
      maxDelayMs: 10,
      maxWaitMs: 1000,
    });

    expect(ready).toBe(true);
    expect(fetchLiveness).toHaveBeenCalledTimes(2);
    expect(fetchReadiness).toHaveBeenCalledTimes(2);
  });

  test('deduplicates concurrent warm-up requests', async () => {
    let resolveHealth;
    fetchLiveness.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveHealth = resolve;
        })
    );
    fetchReadiness.mockResolvedValue(TRIE_READY);

    const p1 = startWarmUp({ initialDelayMs: 5, maxWaitMs: 500 });
    const p2 = ensureBackendReady({ initialDelayMs: 5, maxWaitMs: 500 });

    expect(fetchLiveness).toHaveBeenCalledTimes(1);

    resolveHealth(HEALTH_UP);
    const results = await Promise.all([p1, p2]);

    expect(results).toEqual([true, true]);
    expect(fetchLiveness).toHaveBeenCalledTimes(1);
    expect(fetchReadiness).toHaveBeenCalledTimes(1);
  });

  test('uses exponential backoff capped at maxDelayMs', async () => {
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout');
    fetchLiveness
      .mockRejectedValueOnce({ code: 'NETWORK_ERROR' })
      .mockRejectedValueOnce({ code: 'NETWORK_ERROR' })
      .mockRejectedValueOnce({ code: 'NETWORK_ERROR' })
      .mockRejectedValueOnce({ code: 'NETWORK_ERROR' })
      .mockResolvedValueOnce(HEALTH_UP);
    fetchReadiness.mockResolvedValueOnce(TRIE_READY);

    const ready = await startWarmUp({
      initialDelayMs: 10,
      maxDelayMs: 25,
      maxWaitMs: 2000,
    });

    expect(ready).toBe(true);
    const delays = setTimeoutSpy.mock.calls.map((call) => call[1]);
    expect(delays).toEqual([10, 15, 23, 25]);
  });

  test('transitions to unavailable when startup deadline is exceeded and recovers on retry', async () => {
    fetchLiveness.mockRejectedValue({ status: 502, response: { status: 502 } });

    const ready = await startWarmUp({
      initialDelayMs: 20,
      maxDelayMs: 20,
      maxWaitMs: 10,
    });

    expect(ready).toBe(false);
    expect(getReadinessState().status).toBe('unavailable');
    expect(getReadinessState().errorMessage).toMatch(/unavailable/i);

    // Manual retry recovers cleanly
    fetchLiveness.mockResolvedValueOnce(HEALTH_UP);
    fetchReadiness.mockResolvedValueOnce(TRIE_READY);

    const retried = await startWarmUp({ force: true, initialDelayMs: 5, maxWaitMs: 500 });
    expect(retried).toBe(true);
    expect(getReadinessState().status).toBe('ready');
  });

  test('cancels pending probe and stops retry loop on cancelWarmUp', async () => {
    let capturedSignal;
    fetchLiveness.mockImplementation(({ signal }) => {
      capturedSignal = signal;
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    const promise = startWarmUp({ initialDelayMs: 5, maxWaitMs: 500 });
    expect(capturedSignal.aborted).toBe(false);

    cancelWarmUp();
    const result = await promise;

    expect(result).toBe(false);
    expect(capturedSignal.aborted).toBe(true);
    expect(getReadinessState().status).not.toBe('ready');
  });

  test('markBackendUnavailable invalidates ready state and restarts warm-up', async () => {
    fetchLiveness.mockResolvedValue(HEALTH_UP);
    fetchReadiness.mockResolvedValue(TRIE_READY);

    await startWarmUp({ initialDelayMs: 5, maxWaitMs: 500 });
    expect(getReadinessState().status).toBe('ready');

    const states = [];
    const unsubscribe = subscribeReadiness((s) => states.push(s.status));

    await markBackendUnavailable({ status: 503, response: { status: 503 } });
    unsubscribe();

    expect(states).toContain('starting');
    expect(getReadinessState().status).toBe('ready');
    expect(fetchLiveness).toHaveBeenCalledTimes(2);
  });

  test('rechecks readiness when previous ready state is stale', async () => {
    const baseTime = 1_700_000_000_000;
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(baseTime);

    fetchLiveness.mockResolvedValue(HEALTH_UP);
    fetchReadiness.mockResolvedValue(TRIE_READY);

    await startWarmUp({ initialDelayMs: 5, maxWaitMs: 500 });
    expect(fetchLiveness).toHaveBeenCalledTimes(1);

    nowSpy.mockReturnValue(baseTime + READY_STALE_MS + 1000);
    await ensureBackendReady({ initialDelayMs: 5, maxWaitMs: 500 });
    expect(fetchLiveness).toHaveBeenCalledTimes(2);
    expect(fetchReadiness).toHaveBeenCalledTimes(2);
  });
});

describe('errorMessages helper', () => {
  test('distinguishes 502, 503, 504, timeout, and network errors without mislabeling CORS', () => {
    expect(getApiErrorMessage({ status: 502 })).toMatch(/502/);
    expect(getApiErrorMessage({ status: 503 })).toMatch(/503/);
    expect(getApiErrorMessage({ status: 503, code: 'TRIE_NOT_READY' })).toMatch(/Trie/i);
    expect(getApiErrorMessage({ status: 504 })).toMatch(/504/);
    expect(getApiErrorMessage({ code: 'ETIMEDOUT', isTimeout: true, message: 'Request timed out' })).toMatch(
      /timed out/i
    );

    const networkMsg = getApiErrorMessage({ code: 'NETWORK_ERROR', message: 'Network Error' });
    expect(networkMsg).toMatch(/could not reach the server/i);
    expect(networkMsg).toMatch(/starting up/i);

    expect(isBackendStartupError({ status: 502 })).toBe(true);
    expect(isBackendStartupError({ status: 503 })).toBe(true);
    expect(isBackendStartupError({ code: 'NETWORK_ERROR' })).toBe(true);
    expect(isBackendStartupError({ status: 400 })).toBe(false);
    expect(isBackendStartupError({ name: 'AbortError' })).toBe(false);
  });

  test('hides internal server exception details on 500 responses', () => {
    const msg = getApiErrorMessage({
      status: 500,
      response: { status: 500, data: { error: 'java.lang.NullPointerException: secret path' } },
    });
    expect(msg).not.toMatch(/NullPointerException/i);
    expect(msg).not.toMatch(/secret/i);
  });
});

describe('api service timeout handling', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  test('aborts hung request and rejects with ETIMEDOUT after timeoutMs', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_url, { signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        })
    );

    const requestPromise = fetchSuggestions('app', 50, { timeoutMs: 200 });
    jest.advanceTimersByTime(250);

    await expect(requestPromise).rejects.toMatchObject({
      code: 'ETIMEDOUT',
      isTimeout: true,
    });
  });
});
