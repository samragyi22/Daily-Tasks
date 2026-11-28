import React from 'react';

/**
 * Reusable moderation status badge & action bar for questions and answers.
 * Members can flag published posts; moderators can hide or restore flagged/hidden posts.
 */
export function ModerationBar({
  status = 'published',
  flagReason,
  canModerate = false,
  onFlag,
  onHide,
  onRestore,
}) {
  return (
    <div className="moderation-bar">
      {status === 'flagged' && (
        <span className="mod-badge mod-flagged">
          Flagged{flagReason ? `: ${flagReason}` : ''}
        </span>
      )}
      {status === 'hidden' && (
        <span className="mod-badge mod-hidden">Hidden by moderator</span>
      )}

      <div className="mod-actions">
        {status === 'published' && (
          <button type="button" className="btn-link" onClick={onFlag}>
            Flag
          </button>
        )}

        {canModerate && status !== 'hidden' && (
          <button type="button" className="btn-link btn-danger" onClick={onHide}>
            Hide post
          </button>
        )}

        {canModerate && status !== 'published' && (
          <button type="button" className="btn-link btn-success" onClick={onRestore}>
            Restore
          </button>
        )}
      </div>
    </div>
  );
}
