import React from 'react';

/**
 * Reusable loading, empty, and error state presenter.
 */
export function StateBanner({ variant, title, message, actionLabel, onAction }) {
  const role = variant === 'error' ? 'alert' : 'status';

  return (
    <div className={`state-banner state-${variant}`} role={role} data-testid={`state-${variant}`}>
      {variant === 'loading' && <div className="spinner" aria-hidden="true" />}
      <h2 className="state-title">{title}</h2>
      {message && <p className="state-message">{message}</p>}
      {actionLabel && onAction && (
        <button type="button" className="btn btn-primary" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
