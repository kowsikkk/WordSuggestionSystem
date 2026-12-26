import React, { useEffect, useRef } from 'react';

const SAMPLE_PREFIXES = ['app', 'car', 'doc', 'ele', 'pre', 'sys'];

function renderHighlightedWord(word, prefix) {
  if (!prefix) return word;
  const lowerWord = word.toLowerCase();
  const lowerPrefix = prefix.toLowerCase();
  if (!lowerWord.startsWith(lowerPrefix)) return word;
  const match = word.slice(0, prefix.length);
  const rest = word.slice(prefix.length);
  return (
    <>
      <span className="prefix-highlight">{match}</span>
      <span>{rest}</span>
    </>
  );
}

export default function SearchPanel({
  inputValue,
  onInputChange,
  onClear,
  onSelectSuggestion,
  activeIndex,
  setActiveIndex,
  suggestions,
  totalMatches,
  returnedCount,
  truncated,
  normalizedPrefix,
  loading,
  error,
  validationError,
  hasQuery,
  disabled = false,
  disabledMessage = 'Waiting for the server and Trie dataset to be ready…',
  onRetry,
}) {
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (activeIndex >= 0 && listRef.current) {
      const activeEl = listRef.current.querySelector(`[data-index="${activeIndex}"]`);
      if (activeEl && typeof activeEl.scrollIntoView === 'function') {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [activeIndex]);

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      if (inputValue) {
        e.preventDefault();
        onClear();
      }
      return;
    }

    if (!suggestions.length) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && activeIndex < suggestions.length) {
      e.preventDefault();
      onSelectSuggestion(suggestions[activeIndex]);
    }
  };

  const activeDescendant =
    activeIndex >= 0 && activeIndex < suggestions.length
      ? `suggestion-option-${activeIndex}`
      : undefined;

  const resultSummary =
    !disabled && hasQuery && !loading && !error && !validationError
      ? truncated
        ? `Showing ${returnedCount} of ${totalMatches.toLocaleString('en-US')} results`
        : `${totalMatches.toLocaleString('en-US')} ${totalMatches === 1 ? 'result' : 'results'}`
      : '';

  return (
    <section className="card search-panel" aria-label="Word Search">
      <div className="card-header">
        <h2 className="card-title">Word Search</h2>
        {resultSummary && (
          <span className="result-summary" aria-live="polite">
            {resultSummary}
          </span>
        )}
      </div>

      <div className="search-input-wrapper">
        <input
          ref={inputRef}
          id="prefix-search-input"
          type="text"
          className={`search-input ${validationError ? 'input-invalid' : ''}`}
          placeholder="Enter prefix (e.g. app, car, doc)"
          value={inputValue}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck="false"
          role="combobox"
          aria-expanded={hasQuery && suggestions.length > 0}
          aria-controls="suggestions-listbox"
          aria-autocomplete="list"
          aria-activedescendant={activeDescendant}
          aria-label="Search prefix"
          maxLength={64}
          disabled={disabled}
        />

        {loading && !disabled && <span className="input-spinner" aria-label="Searching" />}

        {inputValue && !disabled && (
          <button
            type="button"
            className="clear-btn"
            onClick={() => {
              onClear();
              if (inputRef.current) inputRef.current.focus();
            }}
            aria-label="Clear search"
            title="Clear"
          >
            &times;
          </button>
        )}
      </div>

      {validationError && (
        <p className="inline-error" role="alert">
          {validationError}
        </p>
      )}

      <div className="quick-chips" aria-label="Sample prefixes">
        {SAMPLE_PREFIXES.map((sample) => (
          <button
            key={sample}
            type="button"
            className={`chip-btn ${!disabled && normalizedPrefix === sample ? 'chip-active' : ''}`}
            onClick={() => onInputChange(sample)}
            disabled={disabled}
          >
            {sample}
          </button>
        ))}
      </div>

      <div className="suggestions-container">
        {disabled ? (
          <div className="state-box" aria-live="polite">
            <p className="state-text">{disabledMessage}</p>
          </div>
        ) : error ? (
          <div className="state-box" role="alert">
            <p className="state-title state-error-text">Unable to load suggestions</p>
            <p className="state-text">{error}</p>
            <button type="button" className="retry-btn" onClick={onRetry}>
              Retry
            </button>
          </div>
        ) : validationError ? (
          <div className="state-box">
            <p className="state-text">Use English letters only (A–Z).</p>
          </div>
        ) : !hasQuery ? (
          <div className="state-box">
            <p className="state-text">Type a prefix or select a sample above.</p>
          </div>
        ) : loading && suggestions.length === 0 ? (
          <div className="state-box" aria-busy="true">
            <p className="state-text">Searching…</p>
          </div>
        ) : suggestions.length === 0 ? (
          <div className="state-box" aria-live="polite">
            <p className="state-text">
              No words found for <span className="mono-inline">{normalizedPrefix}</span>.
            </p>
          </div>
        ) : (
          <ul
            ref={listRef}
            id="suggestions-listbox"
            className="suggestions-list"
            role="listbox"
            aria-label="Matching words"
          >
            {suggestions.map((word, index) => {
              const isActive = index === activeIndex;
              return (
                <li
                  key={word}
                  id={`suggestion-option-${index}`}
                  data-index={index}
                  role="option"
                  aria-selected={isActive}
                  className={`suggestion-item ${isActive ? 'is-active' : ''}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => onSelectSuggestion(word)}
                >
                  <span className="suggestion-word">
                    {renderHighlightedWord(word, normalizedPrefix)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="keyboard-hints" aria-hidden="true">
        <span><kbd>&uarr;</kbd> <kbd>&darr;</kbd> move</span>
        <span><kbd>Enter</kbd> select</span>
        <span><kbd>Esc</kbd> clear</span>
      </div>
    </section>
  );
}
