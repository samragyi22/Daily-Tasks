import React from 'react';
import { VoteControl } from './VoteControl';
import { ModerationBar } from './ModerationBar';

/**
 * Reusable answer card composing VoteControl, ModerationBar, and accepted-answer toggle.
 */
export function AnswerCard({
  answer,
  userVote = 0,
  isAccepted = false,
  canAccept = false,
  canModerate = false,
  onVote,
  onToggleAccept,
  onModerate,
}) {
  const isHidden = answer.status === 'hidden';

  return (
    <article
      className={`qa-card answer-card ${isAccepted ? 'is-accepted' : ''} ${
        isHidden ? 'is-hidden-post' : ''
      }`}
      data-testid={`answer-${answer.id}`}
    >
      <VoteControl
        score={answer.score}
        userVote={userVote}
        disabled={isHidden}
        onVote={onVote}
        itemLabel={`answer by ${answer.author}`}
      />

      <div className="qa-card-body">
        <div className="qa-meta">
          <span className="qa-author">@{answer.author}</span>
          <span>•</span>
          <span>{answer.createdAt}</span>
          {isAccepted && (
            <span className="accepted-pill" data-testid="accepted-badge">
              ✓ Accepted Answer
            </span>
          )}
        </div>

        <p className="qa-text">
          {isHidden && !canModerate
            ? '[This answer has been hidden by a moderator.]'
            : answer.body}
        </p>

        <div className="answer-actions">
          {canAccept && !isHidden && (
            <button
              type="button"
              className={`btn btn-sm ${isAccepted ? 'btn-secondary' : 'btn-accept'}`}
              onClick={onToggleAccept}
            >
              {isAccepted ? 'Unaccept answer' : 'Mark as accepted'}
            </button>
          )}
        </div>

        <ModerationBar
          status={answer.status}
          flagReason={answer.flagReason}
          canModerate={canModerate}
          onFlag={() => onModerate('flag')}
          onHide={() => onModerate('hide')}
          onRestore={() => onModerate('restore')}
        />
      </div>
    </article>
  );
}
