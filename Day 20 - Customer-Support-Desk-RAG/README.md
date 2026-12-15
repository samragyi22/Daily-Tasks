# Customer Support Desk — RAG Mini-Prototype

A tiny Retrieval-Augmented Generation (RAG) pipeline over **4 Customer Support Desk documents** (SLA policies, agent assignment limits, shift handoffs, and refund thresholds), demonstrating chunk retrieval, grounded answers with citations, and `"Not found"` abstention.

## Quick Start

```bash
cd "Day 20 - Customer-Support-Desk-RAG"
npm test
```

## Pipeline Overview

1. **Documents (`src/documents.js`)**: 4 support-desk policy documents split into paragraph chunks (`docId#idx`).
2. **Retrieval (`src/ragPipeline.js`)**: Tokenizes queries (removing stopwords), computes normalized overlap score against each chunk, and filters by `minScore = 0.2`, returning `topK = 2` chunks.
3. **Grounded Answer & Abstention**:
   - If matching chunks exist, returns `status: "answered"` with text grounded in those chunks and explicit `[chunkId]` citations.
   - If no chunk meets `minScore`, returns `status: "not_found"` (`"Not found in the provided support desk knowledge base."`).

## Assumptions

- Support desk policies are concise, self-contained paragraphs where a single chunk (`<= 100` words) holds a complete rule.
- Keyword/token overlap with stopword removal is sufficient for this 4-document mock; production deployments should swap `scoreChunk` for dense embeddings + hybrid BM25 search.
- Grounded answers must never extrapolate beyond retrieved chunks.

## Failure Case Documented

**Weak Similarity Threshold (`minScore` too low) Causing False-Positive Grounding:**
- If `minScore` is set too low (e.g., `0.01`), an unrelated question containing a common word like `"support"` (`"Where is employee parking for support staff?"`) matches `doc-4-refund-limits#0` (`"Support Credit & Refund Thresholds"`) and produces a misleading answer.
- Setting `minScore = 0.2` filters out weak incidental overlaps so the pipeline safely returns `"Not found"` instead of hallucinating or citing irrelevant policies.

## How We Tested the Result (`npm test`)

Ran `node --test tests/rag.test.js`:
1. **Grounded SLA query**: Retrieved `doc-1-sla-policy#0` and answered `1-hour first response SLA` with citation.
2. **Grounded Assignment/Escalation query**: Retrieved `doc-2-assignment-rules` chunks (`80% of its SLA window`, `at most 5 active critical tickets`).
3. **Out-of-scope `"Not found"` query**: `"What is the Wi-Fi password for the Austin office?"` returned `status: "not_found"` and `0` chunks.
4. **Failure case verification**: Confirmed `minScore: 0.01` triggers a false-positive match on `"Where is employee parking for support staff?"`, while the default `minScore: 0.2` safely returns `"not_found"`.
