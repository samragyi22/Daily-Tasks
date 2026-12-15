const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { SUPPORT_DOCUMENTS } = require('../src/documents');
const { SupportDeskRag } = require('../src/ragPipeline');

describe('Customer Support Desk — Mini RAG Pipeline', () => {
  it('1. Retrieves SLA chunks and returns a grounded answer with citations', () => {
    const rag = new SupportDeskRag(SUPPORT_DOCUMENTS, { topK: 2, minScore: 0.2 });
    const res = rag.answerQuery('What is the SLA response time for critical priority tickets?');

    assert.equal(res.status, 'answered');
    assert.ok(res.retrievedChunks.length >= 1);
    assert.equal(res.retrievedChunks[0].docId, 'doc-1-sla-policy');
    assert.match(res.answer, /1-hour first response SLA/);
    assert.ok(res.citations.includes('doc-1-sla-policy#0'));
  });

  it('2. Retrieves assignment and escalation chunks grounded in support docs', () => {
    const rag = new SupportDeskRag(SUPPORT_DOCUMENTS, { topK: 2, minScore: 0.2 });
    const res = rag.answerQuery('When does a ticket escalate to #oncall-lead and how many critical tickets can an agent hold?');

    assert.equal(res.status, 'answered');
    assert.match(res.answer, /80% of its SLA window/);
    assert.match(res.answer, /at most 5 active critical tickets/);
    assert.ok(res.citations.some((c) => c.startsWith('doc-2-assignment-rules')));
  });

  it('3. Returns "Not found" for out-of-scope query instead of hallucinating', () => {
    const rag = new SupportDeskRag(SUPPORT_DOCUMENTS, { topK: 2, minScore: 0.2 });
    const res = rag.answerQuery('What is the Wi-Fi password for the Austin office?');

    assert.equal(res.status, 'not_found');
    assert.equal(res.retrievedChunks.length, 0);
    assert.match(res.answer, /Not found/i);
  });

  it('4. Failure case: setting minScore=0 causes false-positive retrieval on unrelated query', () => {
    const rag = new SupportDeskRag(SUPPORT_DOCUMENTS, { topK: 2, minScore: 0.2 });
    // "support" appears in doc titles even though the question is about office parking
    const falsePositive = rag.answerQuery('Where is employee parking for support staff?', {
      minScore: 0.01,
    });
    assert.equal(falsePositive.status, 'answered');

    // With minScore=0.2, the weak match is filtered out -> safe "not_found"
    const safeResult = rag.answerQuery('Where is employee parking for support staff?');
    assert.equal(safeResult.status, 'not_found');
  });
});
