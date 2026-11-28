import React from 'react';
import { VoteControl } from './VoteControl';
import { ModerationBar } from './ModerationBar';

/**
 * Reusable question card for both thread list items and the active question header.
 */
export function QuestionCard({
  question,
  userVote = 0,
  canModerate = false,
  isSelected = false,
  onSelect,
  onVote,
  onModerate,
}) {
  const isHidden = question.status === 'hidden';

  return (
    <article
      className={`qa-card question-card ${isSelected ? 'is-selected' : ''} ${
        isHidden ? 'is-hidden-post' : ''
      }`}
      data-testid={`question-${question.id}`}
    >
      <VoteControl
        score={question.score}
        userVote={userVote}
        disabled={isHidden}
        onVote={onVote}
        itemLabel={`question ${question.title}`}
      />

      <div className="qa-card-body">
        <div className="qa-meta">
          <span className="qa-author">@{question.author}</span>
          <span>•</span>
          <span>{question.createdAt}</span>
          {question.acceptedAnswerId && (
            <span className="accepted-pill">Solved</span>
          )}
        </div>

        <h3 className="question-title">
          {onSelect ? (
            <button type="button" className="title-btn" onClick={() => onSelect(question.id)}>
              {question.title}
            </button>
          ) : (
            question.title
          )}
        </h3>

        <p className="qa-text">
          {isHidden && !canModerate
            ? '[This question has been hidden by a moderator pending review.]'
            : question.body}
        </p>

        <div className="qa-footer">
          <div className="tag-list">
            {question.tags.map((tag) => (
              <span key={tag} className="tag">
                #{tag}
              </span>
            ))}
          </div>
          <span className="answer-count">
            {question.answers.length} {question.answers.length === 1 ? 'answer' : 'answers'}
          </span>
        </div>

        <ModerationBar
          status={question.status}
          flagReason={question.flagReason}
          canModerate={canModerate}
          onFlag={() => onModerate('flag')}
          onHide={() => onModerate('hide')}
          onRestore={() => onModerate('restore')}
        />
      </div>
    </article>
  );
}
