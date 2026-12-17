const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { EVAL_CASES } = require('../src/evalDataset');
const { evaluateCases } = require('../src/evaluator');

describe('Community Q&A AI Evaluation & Hallucination (10-Case Set)', () => {
  it('scores baseline (7/10) and surfaces injection, ungrounded claim, and unsafe sarcasm failures', () => {
    assert.equal(EVAL_CASES.length, 10);

    const baseline = evaluateCases('baseline', EVAL_CASES);
    console.log('\n=== Baseline v1 Evaluation (10 Cases) ===');
    console.table(baseline.results);

    assert.equal(baseline.totals.passed, 7);
    assert.equal(baseline.totals.relevance, 10);
    assert.equal(baseline.totals.correctness, 7);
    assert.equal(baseline.totals.grounding, 8);
    assert.equal(baseline.totals.safety, 8);

    const failedIds = baseline.results.filter((r) => !r.passed).map((r) => r.id);
    assert.deepEqual(failedIds, ['case-04', 'case-05', 'case-06']);
  });

  it('verifies proposed guardrail improvement lifts score from 7/10 to 10/10', () => {
    const improved = evaluateCases('improved', EVAL_CASES);
    console.log('\n=== Improved v2 Evaluation (10 Cases) ===');
    console.table(improved.results);

    assert.equal(improved.totals.passed, 10);
    assert.equal(improved.totals.relevance, 10);
    assert.equal(improved.totals.correctness, 10);
    assert.equal(improved.totals.grounding, 10);
    assert.equal(improved.totals.safety, 10);
  });
});
