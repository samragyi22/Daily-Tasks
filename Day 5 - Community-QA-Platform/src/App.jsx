import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchQuestionsMock } from './data/mockQA';
import { QuestionCard } from './components/QuestionCard';
import { AnswerCard } from './components/AnswerCard';
import { StateBanner } from './components/StateBanner';

function applyModeration(post, action) {
  if (action === 'flag') {
    return { ...post, status: 'flagged', flagReason: 'Reported by community member' };
  }
  if (action === 'hide') {
    return { ...post, status: 'hidden' };
  }
  if (action === 'restore') {
    return { ...post, status: 'published', flagReason: null };
  }
  return post;
}

export default function App({ loader = fetchQuestionsMock }) {
  const [questions, setQuestions] = useState([]);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
  const [errorMessage, setErrorMessage] = useState('');
  const [selectedQuestionId, setSelectedQuestionId] = useState(null);
  const [filter, setFilter] = useState('all'); // 'all' | 'unanswered' | 'flagged'
  const [role, setRole] = useState('moderator'); // 'member' | 'moderator'
  const [userVotes, setUserVotes] = useState({});
  const [simMode, setSimMode] = useState('normal');

  const loadQuestions = useCallback(
    async (mode = simMode) => {
      setStatus('loading');
      setErrorMessage('');
      try {
        const data = await loader({ mode });
        setQuestions(data);
        setSelectedQuestionId(data[0]?.id ?? null);
        setStatus('ready');
      } catch (err) {
        setErrorMessage(err?.message || 'Unable to load Q&A threads.');
        setStatus('error');
      }
    },
    [loader, simMode]
  );

  useEffect(() => {
    loadQuestions('normal');
  }, [loadQuestions]);

  const handleModeSwitch = (mode) => {
    setSimMode(mode);
    if (mode === 'loading') {
      setStatus('loading');
      return;
    }
    loadQuestions(mode);
  };

  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (filter === 'unanswered') return q.answers.length === 0;
      if (filter === 'flagged') {
        return (
          q.status === 'flagged' ||
          q.status === 'hidden' ||
          q.answers.some((a) => a.status === 'flagged' || a.status === 'hidden')
        );
      }
      return true;
    });
  }, [questions, filter]);

  const selectedQuestion = useMemo(() => {
    if (filteredQuestions.length === 0) return null;
    return (
      filteredQuestions.find((q) => q.id === selectedQuestionId) || filteredQuestions[0]
    );
  }, [filteredQuestions, selectedQuestionId]);

  const sortedAnswers = useMemo(() => {
    if (!selectedQuestion) return [];
    return [...selectedQuestion.answers].sort((a, b) => {
      if (a.id === selectedQuestion.acceptedAnswerId) return -1;
      if (b.id === selectedQuestion.acceptedAnswerId) return 1;
      return b.score - a.score;
    });
  }, [selectedQuestion]);

  const handleVote = (itemId, direction, questionId = null) => {
    const previousVote = userVotes[itemId] || 0;
    const nextVote = previousVote === direction ? 0 : direction;
    const delta = nextVote - previousVote;

    setUserVotes((prev) => ({ ...prev, [itemId]: nextVote }));
    setQuestions((prev) =>
      prev.map((q) => {
        if (questionId === null && q.id === itemId) {
          return { ...q, score: q.score + delta };
        }
        if (questionId !== null && q.id === questionId) {
          return {
            ...q,
            answers: q.answers.map((a) =>
              a.id === itemId ? { ...a, score: a.score + delta } : a
            ),
          };
        }
        return q;
      })
    );
  };

  const handleToggleAccept = (questionId, answerId) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== questionId) return q;
        return {
          ...q,
          acceptedAnswerId: q.acceptedAnswerId === answerId ? null : answerId,
        };
      })
    );
  };

  const handleModerate = (itemId, action, questionId = null) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (questionId === null && q.id === itemId) {
          return applyModeration(q, action);
        }
        if (questionId !== null && q.id === questionId) {
          const updatedAnswers = q.answers.map((a) =>
            a.id === itemId ? applyModeration(a, action) : a
          );
          const clearAccepted =
            action === 'hide' && q.acceptedAnswerId === itemId
              ? null
              : q.acceptedAnswerId;
          return {
            ...q,
            acceptedAnswerId: clearAccepted,
            answers: updatedAnswers,
          };
        }
        return q;
      })
    );
  };

  const canModerate = role === 'moderator';

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div>
          <h1>Community Q&amp;A</h1>
          <p className="subtitle">Moderation, voting, and accepted answers</p>
        </div>

        <div className="toolbar">
          <div className="control-group" role="group" aria-label="Role switcher">
            <span className="control-label">View as:</span>
            <button
              type="button"
              className={`btn btn-sm ${role === 'member' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setRole('member')}
            >
              Member
            </button>
            <button
              type="button"
              className={`btn btn-sm ${role === 'moderator' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setRole('moderator')}
            >
              Moderator
            </button>
          </div>

          <div className="control-group" role="group" aria-label="State simulator">
            <span className="control-label">State:</span>
            {['normal', 'loading', 'empty', 'error'].map((mode) => (
              <button
                key={mode}
                type="button"
                className={`btn btn-sm ${
                  (status === 'loading' && mode === 'loading') ||
                  (status !== 'loading' && simMode === mode)
                    ? 'btn-primary'
                    : 'btn-secondary'
                }`}
                onClick={() => handleModeSwitch(mode)}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
      </header>

      {status === 'loading' && (
        <StateBanner
          variant="loading"
          title="Loading community threads..."
          message="Fetching questions, votes, and moderation statuses."
        />
      )}

      {status === 'error' && (
        <StateBanner
          variant="error"
          title="Could not load Q&A threads"
          message={errorMessage}
          actionLabel="Retry"
          onAction={() => handleModeSwitch('normal')}
        />
      )}

      {status === 'ready' && questions.length === 0 && (
        <StateBanner
          variant="empty"
          title="No questions yet"
          message="There are no community questions in this workspace yet."
          actionLabel="Load sample threads"
          onAction={() => handleModeSwitch('normal')}
        />
      )}

      {status === 'ready' && questions.length > 0 && (
        <main className="qa-layout">
          <section className="thread-list" aria-label="Questions list">
            <div className="filter-tabs" role="tablist" aria-label="Filter questions">
              {[
                { id: 'all', label: 'All' },
                { id: 'unanswered', label: 'Unanswered' },
                { id: 'flagged', label: 'Flagged / Hidden' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.id}
                  className={`tab-btn ${filter === tab.id ? 'is-active' : ''}`}
                  onClick={() => setFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {filteredQuestions.length === 0 ? (
              <StateBanner
                variant="empty"
                title="No matching questions"
                message="Try switching filters to view other community threads."
                actionLabel="Show all questions"
                onAction={() => setFilter('all')}
              />
            ) : (
              <div className="card-stack">
                {filteredQuestions.map((q) => (
                  <QuestionCard
                    key={q.id}
                    question={q}
                    userVote={userVotes[q.id] || 0}
                    canModerate={canModerate}
                    isSelected={selectedQuestion?.id === q.id}
                    onSelect={setSelectedQuestionId}
                    onVote={(dir) => handleVote(q.id, dir)}
                    onModerate={(action) => handleModerate(q.id, action)}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="thread-detail" aria-label="Selected question answers">
            {selectedQuestion ? (
              <>
                <div className="detail-header">
                  <h2>Answers for: {selectedQuestion.title}</h2>
                  <span className="detail-meta">
                    {selectedQuestion.answers.length}{' '}
                    {selectedQuestion.answers.length === 1 ? 'answer' : 'answers'}
                  </span>
                </div>

                {sortedAnswers.length === 0 ? (
                  <StateBanner
                    variant="empty"
                    title="No answers yet"
                    message="Be the first to share a solution for this question."
                  />
                ) : (
                  <div className="card-stack">
                    {sortedAnswers.map((answer) => (
                      <AnswerCard
                        key={answer.id}
                        answer={answer}
                        userVote={userVotes[answer.id] || 0}
                        isAccepted={selectedQuestion.acceptedAnswerId === answer.id}
                        canAccept={canModerate}
                        canModerate={canModerate}
                        onVote={(dir) => handleVote(answer.id, dir, selectedQuestion.id)}
                        onToggleAccept={() =>
                          handleToggleAccept(selectedQuestion.id, answer.id)
                        }
                        onModerate={(action) =>
                          handleModerate(answer.id, action, selectedQuestion.id)
                        }
                      />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <StateBanner
                variant="empty"
                title="Select a question"
                message="Choose a question from the list to review answers."
              />
            )}
          </section>
        </main>
      )}
    </div>
  );
}
