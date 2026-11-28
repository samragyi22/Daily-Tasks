import React from 'react';

/**
 * Reusable vote widget for both questions and answers.
 * Stateless/controlled: parent owns vote counts and per-user vote direction.
 */
export function VoteControl({ score, userVote = 0, disabled = false, onVote, itemLabel = 'post' }) {
  return (
    <div className="vote-control" aria-label={`Voting controls for ${itemLabel}`}>
      <button
        type="button"
        className={`vote-btn ${userVote === 1 ? 'is-active-up' : ''}`}
        aria-label={`Upvote ${itemLabel}`}
        aria-pressed={userVote === 1}
        disabled={disabled}
        onClick={() => onVote(1)}
      >
        ▲
      </button>
      <span className="vote-score" data-testid="vote-score">
        {score}
      </span>
      <button
        type="button"
        className={`vote-btn ${userVote === -1 ? 'is-active-down' : ''}`}
        aria-label={`Downvote ${itemLabel}`}
        aria-pressed={userVote === -1}
        disabled={disabled}
        onClick={() => onVote(-1)}
      >
        ▼
      </button>
    </div>
  );
}
