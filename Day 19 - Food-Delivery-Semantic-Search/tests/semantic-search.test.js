const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { OrderSemanticIndex, chunkText } = require('../src/semanticSearch');

function buildSampleIndex() {
  const index = new OrderSemanticIndex();

  index.indexOrderNote({
    text: 'Courier reported monsoon downpour flooding on MG Road; ETA pushed +18 mins.',
    metadata: {
      orderId: 'ord-501',
      restaurantId: 'rest-07',
      status: 'out_for_delivery',
      etaMinutes: 28,
    },
  });

  index.indexOrderNote({
    text: 'Restaurant prep queue overloaded during Friday peak; status still preparing.',
    metadata: {
      orderId: 'ord-502',
      restaurantId: 'rest-12',
      status: 'preparing',
      etaMinutes: 35,
    },
  });

  index.indexOrderNote({
    text: 'Customer reports dropoff photo shows neighboring building entrance instead of Tower B.',
    metadata: {
      orderId: 'ord-503',
      restaurantId: 'rest-07',
      status: 'delivered',
      etaMinutes: 0,
    },
  });

  index.indexOrderNote({
    text: 'Order cancelled because restaurant ran out_of_stock on primary item; refund initiated.',
    metadata: {
      orderId: 'ord-504',
      restaurantId: 'rest-09',
      status: 'cancelled',
      etaMinutes: 0,
    },
  });

  return index;
}

describe('Food Delivery Dashboard — Semantic Search Evaluation (3 Queries)', () => {
  it('Query 1: finds weather/traffic ETA delay order without exact keyword match', () => {
    const index = buildSampleIndex();
    const hits = index.search('rider stuck in heavy rain causing late arrival', { topK: 2 });

    assert.ok(hits.length >= 1);
    assert.equal(hits[0].orderId, 'ord-501');
    assert.ok(hits[0].score > 0.3);
  });

  it('Query 2: finds kitchen backlog order during dinner rush', () => {
    const index = buildSampleIndex();
    const hits = index.search('kitchen backed up with dinner rush orders', { topK: 2 });

    assert.ok(hits.length >= 1);
    assert.equal(hits[0].orderId, 'ord-502');
  });

  it('Query 3: finds wrong-gate dropoff issue and respects metadata pre-filtering', () => {
    const index = buildSampleIndex();
    const hits = index.search('courier left bag at wrong apartment gate', { topK: 2 });

    assert.ok(hits.length >= 1);
    assert.equal(hits[0].orderId, 'ord-503');

    // Metadata filter: searching only 'out_for_delivery' excludes delivered ord-503
    const activeOnly = index.search('courier left bag at wrong apartment gate', {
      topK: 2,
      filter: { status: 'out_for_delivery' },
    });
    assert.ok(activeOnly.every((h) => h.status === 'out_for_delivery'));
    assert.ok(!activeOnly.some((h) => h.orderId === 'ord-503'));
  });

  it('chunks long delivery notes with overlap', () => {
    const longNote = Array.from({ length: 65 }, (_, i) => `word${i}`).join(' ');
    const chunks = chunkText(longNote, 40, 8);
    assert.equal(chunks.length, 2);
  });
});
