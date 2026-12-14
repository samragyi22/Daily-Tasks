// Concept lexicon maps domain synonyms/phrases into shared semantic dimensions
// so offline cosine-similarity evaluation mirrors dense embedding retrieval.
const CONCEPT_GROUPS = {
  weather_delay: ['rain', 'monsoon', 'downpour', 'flooding', 'storm', 'weather', 'traffic', 'stuck', 'late', 'eta', 'delayed'],
  kitchen_prep: ['kitchen', 'prep', 'preparing', 'backed', 'overloaded', 'rush', 'peak', 'cooking', 'oven', 'restaurant'],
  dropoff_issue: ['wrong', 'apartment', 'gate', 'building', 'entrance', 'dropoff', 'photo', 'left', 'neighboring', 'address'],
  cancelled_refund: ['cancelled', 'refund', 'unavailable', 'out_of_stock', 'closed'],
};

const ALL_CONCEPTS = Object.keys(CONCEPT_GROUPS);

function tokenize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Produces a normalized semantic vector combining concept dimensions and token hashes.
 * In production, replace with `text-embedding-004` / `text-embedding-3-small`.
 */
function embedText(text) {
  const tokens = tokenize(text);
  const vec = new Array(ALL_CONCEPTS.length + 64).fill(0);

  for (const token of tokens) {
    // Concept dimensions (weighted higher for semantic grouping)
    ALL_CONCEPTS.forEach((concept, idx) => {
      if (CONCEPT_GROUPS[concept].includes(token)) {
        vec[idx] += 2.0;
      }
    });

    // Deterministic hashed token dimension
    let hash = 0;
    for (let i = 0; i < token.length; i++) {
      hash = (hash * 31 + token.charCodeAt(i)) >>> 0;
    }
    vec[ALL_CONCEPTS.length + (hash % 64)] += 1.0;
  }

  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

function cosineSimilarity(a, b) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

/**
 * Chunks long order timeline notes into <= maxWords segments with optional overlap.
 */
function chunkText(text, maxWords = 40, overlapWords = 8) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return [words.join(' ')];

  const chunks = [];
  let start = 0;
  while (start < words.length) {
    const end = Math.min(start + maxWords, words.length);
    chunks.push(words.slice(start, end).join(' '));
    if (end === words.length) break;
    start = Math.max(0, end - overlapWords);
  }
  return chunks;
}

class OrderSemanticIndex {
  constructor() {
    this.records = [];
  }

  indexOrderNote({ text, metadata }) {
    const chunks = chunkText(text);
    chunks.forEach((chunk, idx) => {
      this.records.push({
        chunkId: `${metadata.orderId}#${idx}`,
        text: chunk,
        metadata,
        vector: embedText(chunk),
      });
    });
  }

  search(query, { topK = 3, minScore = 0.2, filter = {} } = {}) {
    const queryVec = embedText(query);

    return this.records
      .filter((rec) => {
        for (const [key, val] of Object.entries(filter)) {
          if (rec.metadata[key] !== val) return false;
        }
        return true;
      })
      .map((rec) => ({
        chunkId: rec.chunkId,
        orderId: rec.metadata.orderId,
        status: rec.metadata.status,
        etaMinutes: rec.metadata.etaMinutes,
        text: rec.text,
        score: Number(cosineSimilarity(queryVec, rec.vector).toFixed(4)),
      }))
      .filter((hit) => hit.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }
}

module.exports = {
  embedText,
  cosineSimilarity,
  chunkText,
  OrderSemanticIndex,
};
