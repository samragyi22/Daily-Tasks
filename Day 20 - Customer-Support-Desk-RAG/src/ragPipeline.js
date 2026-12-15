const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'in', 'on', 'at', 'to', 'for',
  'of', 'and', 'or', 'what', 'when', 'how', 'can', 'does', 'do', 'with', 'be',
]);

function tokenize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9#$%\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !STOPWORDS.has(t));
}

function buildChunks(documents) {
  const chunks = [];
  for (const doc of documents) {
    doc.content.forEach((paragraph, idx) => {
      const tokens = tokenize(`${doc.title} ${paragraph}`);
      chunks.push({
        chunkId: `${doc.id}#${idx}`,
        docId: doc.id,
        title: doc.title,
        text: paragraph,
        tokens,
      });
    });
  }
  return chunks;
}

function scoreChunk(queryTokens, chunkTokens) {
  if (queryTokens.length === 0 || chunkTokens.length === 0) return 0;
  const querySet = new Set(queryTokens);
  const chunkSet = new Set(chunkTokens);

  let overlap = 0;
  for (const qt of querySet) {
    if (chunkSet.has(qt)) overlap += 1;
  }
  if (overlap === 0) return 0;

  // Cosine-style normalized overlap
  return overlap / Math.sqrt(querySet.size * chunkSet.size);
}

class SupportDeskRag {
  constructor(documents, { topK = 2, minScore = 0.2 } = {}) {
    this.chunks = buildChunks(documents);
    this.topK = topK;
    this.minScore = minScore;
  }

  retrieve(query, { minScore = this.minScore, topK = this.topK } = {}) {
    const queryTokens = tokenize(query);
    return this.chunks
      .map((chunk) => ({
        chunkId: chunk.chunkId,
        docId: chunk.docId,
        title: chunk.title,
        text: chunk.text,
        score: Number(scoreChunk(queryTokens, chunk.tokens).toFixed(4)),
      }))
      .filter((c) => c.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  answerQuery(query, options = {}) {
    const retrievedChunks = this.retrieve(query, options);

    if (retrievedChunks.length === 0) {
      return {
        status: 'not_found',
        query,
        answer: 'Not found in the provided support desk knowledge base.',
        retrievedChunks: [],
        citations: [],
      };
    }

    // Grounded synthesis: uses only retrieved chunk text + explicit citations
    const groundedSentences = retrievedChunks.map(
      (c) => `${c.text} [${c.chunkId}]`
    );

    return {
      status: 'answered',
      query,
      answer: groundedSentences.join(' '),
      retrievedChunks,
      citations: retrievedChunks.map((c) => c.chunkId),
    };
  }
}

module.exports = { SupportDeskRag };
