import React from 'react';
import { useBackendReadiness } from '../context/BackendReadinessContext';
import './BackendStatusBanner.css';

const BackendStatusBanner = () => {
  const { status, isWarmingUp, isUnavailable, attempt, errorMessage, retry } =
    useBackendReadiness();

  if (status === 'idle' || status === 'ready') {
    return null;
  }

  if (isWarmingUp) {
    return (
      <div
        className="backend-status-banner backend-status-warming"
        role="status"
        aria-live="polite"
      >
        <span className="backend-status-spinner" aria-hidden="true" />
        <div className="backend-status-copy">
          <p className="backend-status-title">Starting server. Please wait...</p>
          <p className="backend-status-subtext">
            {attempt > 0
              ? `Waking up the backend service (attempt ${attempt}). You can browse freely while it starts.`
              : 'You can browse freely while it starts.'}
          </p>
        </div>
      </div>
    );
  }

  if (isUnavailable) {
    return (
      <div
        className="backend-status-banner backend-status-unavailable"
        role="alert"
      >
        <div className="backend-status-copy">
          <p className="backend-status-title">Backend unavailable</p>
          <p className="backend-status-subtext">
            {errorMessage || 'Server is currently unavailable. Please try again later.'}
          </p>
        </div>
        <button type="button" className="backend-status-retry-btn" onClick={retry}>
          Retry Connection
        </button>
      </div>
    );
  }

  return null;
};

export default BackendStatusBanner;
