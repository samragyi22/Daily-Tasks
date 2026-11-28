import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import App from './App';
import { INITIAL_QUESTIONS } from './data/mockQA';

describe('Community Q&A Platform — State & Component Design', () => {
  it('shows loading state initially and then renders questions and answers', async () => {
    const loader = vi.fn().mockResolvedValue(structuredClone(INITIAL_QUESTIONS));
    render(<App loader={loader} />);

    expect(screen.getByTestId('state-loading')).toBeInTheDocument();
    expect(await screen.findByText(INITIAL_QUESTIONS[0].title)).toBeInTheDocument();
    expect(screen.getByTestId('answer-a-101')).toBeInTheDocument();
  });

  it('shows error state on fetch failure and recovers on Retry', async () => {
    const loader = vi
      .fn()
      .mockRejectedValueOnce(new Error('Service unavailable'))
      .mockResolvedValueOnce(structuredClone(INITIAL_QUESTIONS));

    render(<App loader={loader} />);

    const errorBanner = await screen.findByTestId('state-error');
    expect(within(errorBanner).getByText('Service unavailable')).toBeInTheDocument();

    fireEvent.click(within(errorBanner).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(INITIAL_QUESTIONS[0].title)).toBeInTheDocument();
  });

  it('shows empty state when no questions exist and when a question has 0 answers', async () => {
    const emptyLoader = vi.fn().mockResolvedValue([]);
    render(<App loader={emptyLoader} />);

    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(screen.getByText('No questions yet')).toBeInTheDocument();

    // Re-render with normal data and select q-2 which has 0 answers
    const normalLoader = vi.fn().mockResolvedValue(structuredClone(INITIAL_QUESTIONS));
    render(<App loader={normalLoader} />);
    const q2Button = await screen.findByRole('button', {
      name: INITIAL_QUESTIONS[1].title,
    });
    fireEvent.click(q2Button);

    expect(screen.getByText('No answers yet')).toBeInTheDocument();
  });

  it('supports upvoting, downvoting, and toggling vote off on both questions and answers', async () => {
    const loader = vi.fn().mockResolvedValue(structuredClone(INITIAL_QUESTIONS));
    render(<App loader={loader} />);

    const q1Card = await screen.findByTestId('question-q-1');
    const q1Score = within(q1Card).getByTestId('vote-score');
    expect(q1Score).toHaveTextContent('14');

    const upvoteQ1 = within(q1Card).getByRole('button', { name: /Upvote question/i });
    fireEvent.click(upvoteQ1);
    expect(q1Score).toHaveTextContent('15');

    // Clicking upvote again toggles the vote off
    fireEvent.click(upvoteQ1);
    expect(q1Score).toHaveTextContent('14');

    // Downvote answer a-102
    const a102Card = screen.getByTestId('answer-a-102');
    const a102Score = within(a102Card).getByTestId('vote-score');
    expect(a102Score).toHaveTextContent('7');
    fireEvent.click(within(a102Card).getByRole('button', { name: /Downvote answer/i }));
    expect(a102Score).toHaveTextContent('6');
  });

  it('allows switching the accepted answer and keeps only one accepted answer per question', async () => {
    const loader = vi.fn().mockResolvedValue(structuredClone(INITIAL_QUESTIONS));
    render(<App loader={loader} />);

    const a101Card = await screen.findByTestId('answer-a-101');
    const a102Card = screen.getByTestId('answer-a-102');

    expect(within(a101Card).getByTestId('accepted-badge')).toBeInTheDocument();
    expect(within(a102Card).queryByTestId('accepted-badge')).not.toBeInTheDocument();

    // Accept a-102 instead
    fireEvent.click(within(a102Card).getByRole('button', { name: 'Mark as accepted' }));
    expect(within(a102Card).getByTestId('accepted-badge')).toBeInTheDocument();
    expect(within(a101Card).queryByTestId('accepted-badge')).not.toBeInTheDocument();
  });

  it('supports flagging, hiding, and restoring posts via ModerationBar', async () => {
    const loader = vi.fn().mockResolvedValue(structuredClone(INITIAL_QUESTIONS));
    render(<App loader={loader} />);

    const a102Card = await screen.findByTestId('answer-a-102');

    // Flag as community member/moderator
    fireEvent.click(within(a102Card).getByRole('button', { name: 'Flag' }));
    expect(within(a102Card).getByText(/Flagged:/)).toBeInTheDocument();

    // Hide as moderator
    fireEvent.click(within(a102Card).getByRole('button', { name: 'Hide post' }));
    expect(within(a102Card).getByText('Hidden by moderator')).toBeInTheDocument();

    // Restore as moderator
    fireEvent.click(within(a102Card).getByRole('button', { name: 'Restore' }));
    expect(within(a102Card).queryByText('Hidden by moderator')).not.toBeInTheDocument();
  });
});
