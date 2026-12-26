import React, { useCallback, useEffect, useState } from 'react';
import Header from './components/Header';
import BackendStatusBanner from './components/BackendStatusBanner';
import StatsGrid from './components/StatsGrid';
import SearchPanel from './components/SearchPanel';
import TrieVisualizer from './components/TrieVisualizer';
import { useBackendReadiness } from './context/BackendReadinessContext';
import useDebounce from './hooks/useDebounce';
import { fetchStats, fetchSuggestions, fetchTrie } from './services/api';
import { isReadinessFresh } from './utils/backendReadiness';
import {
  getApiErrorMessage,
  isBackendStartupError,
  isRequestCanceled,
} from './utils/errorMessages';
import './App.css';

const SUGGESTION_LIMIT = 50;
const DEBOUNCE_MS = 200;
const VALID_PREFIX_REGEX = /^[a-zA-Z]*$/;

export default function App() {
  const {
    isReady,
    isUnavailable,
    ensureReady,
    markBackendUnavailable,
  } = useBackendReadiness();

  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);

  const [inputValue, setInputValue] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [treeDepth, setTreeDepth] = useState(3);

  const [suggestionResult, setSuggestionResult] = useState(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');

  const [trieData, setTrieData] = useState(null);
  const [trieLoading, setTrieLoading] = useState(false);
  const [trieError, setTrieError] = useState('');

  const [retryCounter, setRetryCounter] = useState(0);

  const trimmedInput = inputValue.trim();
  const isInvalidInput = trimmedInput.length > 0 && !VALID_PREFIX_REGEX.test(trimmedInput);
  const validationError = isInvalidInput
    ? 'Only English letters (A–Z) are allowed.'
    : trimmedInput.length > 64
    ? 'Prefix cannot exceed 64 characters.'
    : '';

  const debouncedPrefix = useDebounce(trimmedInput, DEBOUNCE_MS);
  const hasQuery = trimmedInput.length > 0;
  const effectiveDebouncedPrefix = validationError ? '' : debouncedPrefix;

  // Fetch stats only after backend + Trie readiness check succeeds.
  useEffect(() => {
    if (!isReady) {
      setStats(null);
      setStatsLoading(false);
      return undefined;
    }

    if (!isReadinessFresh()) {
      ensureReady();
      return undefined;
    }

    const controller = new AbortController();
    setStatsLoading(true);

    fetchStats({ signal: controller.signal })
      .then((statsPayload) => {
        setStats(statsPayload);
      })
      .catch((err) => {
        if (isRequestCanceled(err)) return;
        setStats(null);
        if (isBackendStartupError(err)) {
          markBackendUnavailable(err);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setStatsLoading(false);
        }
      });

    return () => controller.abort();
  }, [isReady, retryCounter, ensureReady, markBackendUnavailable]);

  // Fetch suggestions only when backend + Trie are ready and prefix is valid.
  useEffect(() => {
    if (!isReady || !effectiveDebouncedPrefix) {
      setSuggestionResult(null);
      setSearchError('');
      setSearchLoading(false);
      setActiveIndex(-1);
      return undefined;
    }

    if (!isReadinessFresh()) {
      ensureReady();
      return undefined;
    }

    const controller = new AbortController();
    setSearchLoading(true);
    setSearchError('');

    fetchSuggestions(effectiveDebouncedPrefix, SUGGESTION_LIMIT, {
      signal: controller.signal,
    })
      .then((data) => {
        setSuggestionResult(data);
        setActiveIndex(-1);
      })
      .catch((err) => {
        if (isRequestCanceled(err)) return;
        setSuggestionResult(null);
        if (isBackendStartupError(err)) {
          markBackendUnavailable(err);
          return;
        }
        setSearchError(getApiErrorMessage(err, { fallback: 'Failed to retrieve suggestions.' }));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setSearchLoading(false);
        }
      });

    return () => controller.abort();
  }, [isReady, effectiveDebouncedPrefix, retryCounter, ensureReady, markBackendUnavailable]);

  // Fetch Trie visualization subtree only when backend + Trie are ready.
  useEffect(() => {
    if (!isReady) {
      setTrieData(null);
      setTrieError('');
      setTrieLoading(false);
      return undefined;
    }

    if (validationError) {
      return undefined;
    }

    if (!isReadinessFresh()) {
      ensureReady();
      return undefined;
    }

    const controller = new AbortController();
    setTrieLoading(true);
    setTrieError('');

    fetchTrie(effectiveDebouncedPrefix, treeDepth, 45, {
      signal: controller.signal,
    })
      .then((data) => {
        setTrieData(data);
      })
      .catch((err) => {
        if (isRequestCanceled(err)) return;
        setTrieData(null);
        if (isBackendStartupError(err)) {
          markBackendUnavailable(err);
          return;
        }
        setTrieError(getApiErrorMessage(err, { fallback: 'Failed to retrieve Trie structure.' }));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setTrieLoading(false);
        }
      });

    return () => controller.abort();
  }, [isReady, effectiveDebouncedPrefix, treeDepth, validationError, retryCounter, ensureReady, markBackendUnavailable]);

  const handleInputChange = useCallback((value) => {
    setInputValue(value);
    setActiveIndex(-1);
  }, []);

  const handleClear = useCallback(() => {
    setInputValue('');
    setActiveIndex(-1);
    setSuggestionResult(null);
    setSearchError('');
  }, []);

  const handleSelectSuggestion = useCallback((word) => {
    setInputValue(word);
    setActiveIndex(-1);
  }, []);

  const handleSelectPrefix = useCallback((prefix) => {
    setInputValue(prefix);
    setActiveIndex(-1);
  }, []);

  const handleRetry = useCallback(() => {
    setRetryCounter((c) => c + 1);
  }, []);

  const suggestions = isReady && suggestionResult ? suggestionResult.suggestions || [] : [];
  const totalMatches = isReady && suggestionResult ? suggestionResult.totalMatches : 0;
  const returnedCount = isReady && suggestionResult ? suggestionResult.returnedCount : 0;
  const truncated = isReady && suggestionResult ? suggestionResult.truncated : false;
  const normalizedPrefix = suggestionResult
    ? suggestionResult.normalizedPrefix
    : effectiveDebouncedPrefix.toLowerCase();

  const searchDisabledMessage = isUnavailable
    ? 'Word search is unavailable while the backend is offline.'
    : 'Waiting for the server and Trie dataset to finish starting…';

  const trieDisabledMessage = isUnavailable
    ? 'Trie visualization is unavailable while the backend is offline.'
    : 'Trie visualization will load once the server and word dataset are ready.';

  return (
    <div className="app-shell">
      <Header />

      <main className="main-container">
        <BackendStatusBanner />

        <StatsGrid
          stats={stats}
          statsLoading={statsLoading}
          suggestionResult={isReady ? suggestionResult : null}
          hasQuery={isReady && Boolean(effectiveDebouncedPrefix)}
        />

        <div className="workspace-grid">
          <SearchPanel
            inputValue={inputValue}
            onInputChange={handleInputChange}
            onClear={handleClear}
            onSelectSuggestion={handleSelectSuggestion}
            activeIndex={activeIndex}
            setActiveIndex={setActiveIndex}
            suggestions={suggestions}
            totalMatches={totalMatches}
            returnedCount={returnedCount}
            truncated={truncated}
            normalizedPrefix={normalizedPrefix}
            loading={
              isReady &&
              (searchLoading ||
                (hasQuery && !validationError && trimmedInput !== debouncedPrefix))
            }
            error={searchError}
            validationError={validationError}
            hasQuery={hasQuery}
            disabled={!isReady}
            disabledMessage={searchDisabledMessage}
            onRetry={handleRetry}
          />

          <TrieVisualizer
            trieData={trieData}
            loading={trieLoading}
            error={trieError}
            depth={treeDepth}
            disabled={!isReady}
            disabledMessage={trieDisabledMessage}
            onDepthChange={setTreeDepth}
            onSelectPrefix={handleSelectPrefix}
          />
        </div>
      </main>
    </div>
  );
}
