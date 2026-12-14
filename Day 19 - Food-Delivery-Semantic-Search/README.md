# Food Delivery Dashboard — Embeddings & Semantic Search

A semantic-search design and runnable prototype for the **Food Delivery Dashboard**, enabling dispatchers and support agents to search order status logs, courier delay reasons, and delivery ETA updates using natural language.

## Quick Start

```bash
cd "Day 19 - Food-Delivery-Semantic-Search"
npm test
```

## Architecture Diagram

```mermaid
flowchart LR
    A["Order Timeline & ETA Notes"] --> B["Chunker (<=300 tokens, 30 overlap)"]
    B --> C["Embedding Model (text-embedding-004)"]
    C --> D[("Vector Store (pgvector HNSW + Metadata)")]
    Q["Ops Query + Status Filter"] --> E["Embed Query"]
    E --> D
    D --> F["Top-K Cosine Matches"]
```

## Design Specification

- **Source Text**: Order status timeline events, courier delay notes, and customer dropoff/ETA notes.
- **Chunking**: Per-event chunks (`<= 300` tokens; long multi-paragraph notes split with `chunkText` overlap) so each retrieved match maps directly to a specific order & ETA update.
- **Metadata**: `{ orderId, restaurantId, status, etaMinutes, createdAt }` stored alongside each vector for pre-filtering (e.g., `status = 'out_for_delivery'`).
- **Embedding Model**: `text-embedding-004` (768-dim) in production; `src/semanticSearch.js` uses a deterministic domain-concept + hashed-token cosine embedder for offline, reproducible verification.
- **Vector Retrieval**: Cosine similarity (`pgvector` `HNSW` with `vector_cosine_ops`), `topK = 3`, `minScore = 0.2`, combined with exact metadata filters.

## API Example (`POST /api/dashboard/search`)

```json
POST /api/dashboard/search
{
  "query": "rider stuck in heavy rain causing late arrival",
  "filter": { "status": "out_for_delivery" },
  "topK": 3
}

-> 200 OK
{
  "results": [
    {
      "chunkId": "ord-501#0",
      "orderId": "ord-501",
      "status": "out_for_delivery",
      "etaMinutes": 28,
      "score": 0.6547,
      "text": "Courier reported monsoon downpour flooding on MG Road; ETA pushed +18 mins."
    }
  ]
}
```

## 3 Evaluation Queries & Expected Matches

| # | Evaluation Query | Expected Top Match | Verified? |
|---|---|---|---|
| 1 | `"rider stuck in heavy rain causing late arrival"` | `ord-501` (monsoon downpour, ETA +18 mins) | Yes (`npm test`) |
| 2 | `"kitchen backed up with dinner rush orders"` | `ord-502` (prep queue overloaded, Friday peak) | Yes (`npm test`) |
| 3 | `"courier left bag at wrong apartment gate"` | `ord-503` (dropoff photo at neighboring building) | Yes (`npm test`) |
