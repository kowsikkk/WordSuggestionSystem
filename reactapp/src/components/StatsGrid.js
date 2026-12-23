import React from 'react';

function formatNumber(val) {
  if (typeof val !== 'number' || Number.isNaN(val)) return '—';
  return val.toLocaleString('en-US');
}

function formatSearchTime(result) {
  if (!result || typeof result.executionTimeMs !== 'number') return '—';
  if (result.executionTimeMs < 1 && typeof result.executionTimeMicros === 'number') {
    return `${Math.round(result.executionTimeMicros)} µs`;
  }
  return `${result.executionTimeMs.toFixed(2)} ms`;
}

function formatStartupSeconds(ms) {
  if (typeof ms !== 'number' || Number.isNaN(ms)) return '—';
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatInitMethod(method) {
  if (method === 'Deserialization') return 'Loaded from saved Trie';
  if (method === 'CSV Build') return 'Built from CSV';
  return '';
}

export default function StatsGrid({ stats, statsLoading, suggestionResult, hasQuery }) {
  const totalWords = stats ? formatNumber(stats.wordCount) : statsLoading ? '…' : '—';
  const matches =
    hasQuery && suggestionResult ? formatNumber(suggestionResult.totalMatches) : '—';
  const searchTime = hasQuery && suggestionResult ? formatSearchTime(suggestionResult) : '—';
  const startupTime = stats ? formatStartupSeconds(stats.initTimeMs) : statsLoading ? '…' : '—';
  const initLabel = stats ? formatInitMethod(stats.initMethod) : '';

  return (
    <section className="stats-section" aria-label="System statistics">
      <div className="stats-grid">
        <article className="stat-card">
          <p className="stat-label">Total Words</p>
          <p className="stat-value">{totalWords}</p>
        </article>

        <article className="stat-card">
          <p className="stat-label">Matches</p>
          <p className="stat-value">{matches}</p>
        </article>

        <article className="stat-card">
          <p className="stat-label">Search Time</p>
          <p className="stat-value stat-accent">{searchTime}</p>
        </article>

        <article className="stat-card">
          <p className="stat-label">Startup Time</p>
          <p className="stat-value">{startupTime}</p>
          {initLabel && <p className="stat-note">{initLabel}</p>}
        </article>
      </div>
    </section>
  );
}
