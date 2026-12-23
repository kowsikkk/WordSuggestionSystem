import React, { useCallback, useEffect, useState } from 'react';
import Header from './components/Header';
import StatsGrid from './components/StatsGrid';
import SearchPanel from './components/SearchPanel';
import TrieVisualizer from './components/TrieVisualizer';
import useDebounce from './hooks/useDebounce';
import {
  API_BASE_URL,
  fetchHealth,
  fetchStats,
  fetchSuggestions,
  fetchTrie,
} from './services/api';
import './App.css';

const SUGGESTION_LIMIT = 50;
const DEBOUNCE_MS = 200;
const VALID_PREFIX_REGEX = /^[a-zA-Z]*$/;

export default function App() {
  const [backendStatus, setBackendStatus] = useState('connecting');
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [connectionError, setConnectionError] = useState('');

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

  // Initial health & stats fetch
  useEffect(() => {
    const controller = new AbortController();
    setBackendStatus('connecting');
    setStatsLoading(true);
    setConnectionError('');

    Promise.all([
      fetchHealth({ signal: controller.signal }),
      fetchStats({ signal: controller.signal }),
    ])
      .then(([, statsPayload]) => {
        setStats(statsPayload);
        setBackendStatus('online');
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setBackendStatus('offline');
        setConnectionError(
          err.message ||
            `Could not connect to the Java backend at ${API_BASE_URL}.`
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setStatsLoading(false);
        }
      });

    return () => controller.abort();
  }, [retryCounter]);

  // Fetch suggestions when debounced prefix changes
  useEffect(() => {
    if (!effectiveDebouncedPrefix) {
      setSuggestionResult(null);
      setSearchError('');
      setSearchLoading(false);
      setActiveIndex(-1);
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
        setBackendStatus('online');
        setConnectionError('');
        setActiveIndex(-1);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setSuggestionResult(null);
        setSearchError(err.message || 'Failed to retrieve suggestions.');
        if (err.code === 'NETWORK_ERROR') {
          setBackendStatus('offline');
          setConnectionError(err.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setSearchLoading(false);
        }
      });

    return () => controller.abort();
  }, [effectiveDebouncedPrefix, retryCounter]);

  // Fetch Trie visualization subtree whenever prefix or depth changes
  useEffect(() => {
    if (validationError) {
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
        setBackendStatus('online');
        setConnectionError('');
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setTrieError(err.message || 'Failed to retrieve Trie structure.');
        if (err.code === 'NETWORK_ERROR') {
          setBackendStatus('offline');
          setConnectionError(err.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setTrieLoading(false);
        }
      });

    return () => controller.abort();
  }, [effectiveDebouncedPrefix, treeDepth, validationError, retryCounter]);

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

  const suggestions = (suggestionResult && suggestionResult.suggestions) || [];
  const totalMatches = suggestionResult ? suggestionResult.totalMatches : 0;
  const returnedCount = suggestionResult ? suggestionResult.returnedCount : 0;
  const truncated = suggestionResult ? suggestionResult.truncated : false;
  const normalizedPrefix = suggestionResult
    ? suggestionResult.normalizedPrefix
    : effectiveDebouncedPrefix.toLowerCase();

  return (
    <div className="app-shell">
      <Header />

      <main className="main-container">
        {backendStatus === 'offline' && connectionError && (
          <div className="connection-banner" role="alert">
            <div className="banner-copy">
              <strong>Backend unavailable</strong>
              <span>{connectionError}</span>
            </div>
            <button type="button" className="retry-btn" onClick={handleRetry}>
              Retry
            </button>
          </div>
        )}

        <StatsGrid
          stats={stats}
          statsLoading={statsLoading}
          suggestionResult={suggestionResult}
          hasQuery={Boolean(effectiveDebouncedPrefix)}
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
            loading={searchLoading || (hasQuery && !validationError && trimmedInput !== debouncedPrefix)}
            error={searchError}
            validationError={validationError}
            hasQuery={hasQuery}
            onRetry={handleRetry}
          />

          <TrieVisualizer
            trieData={trieData}
            loading={trieLoading}
            error={trieError}
            depth={treeDepth}
            onDepthChange={setTreeDepth}
            onSelectPrefix={handleSelectPrefix}
          />
        </div>
      </main>
    </div>
  );
}
