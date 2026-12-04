const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  OrderRuleError,
  calculateEtaMinutes,
  transitionOrderStatus,
} = require('../../src/orderRules');

function makeOrder(overrides = {}) {
  return {
    id: 'ord-test-1',
    customerId: 'cust-1',
    restaurantId: 'rest-1',
    status: 'pending',
    etaMinutes: 25,
    etaTimestamp: '2026-12-04T12:25:00.000Z',
    ...overrides,
  };
}

describe('Food Delivery Business Rules — Unit Tests (3 Edge Cases)', () => {
  it('Edge Case 1: blocks backward and terminal status transitions', () => {
    const preparingOrder = makeOrder({ status: 'preparing' });
    assert.throws(
      () => transitionOrderStatus(preparingOrder, 'confirmed'),
      (err) => err instanceof OrderRuleError && err.code === 'INVALID_TRANSITION'
    );

    const deliveredOrder = makeOrder({ status: 'delivered', etaMinutes: 0 });
    assert.throws(
      () => transitionOrderStatus(deliveredOrder, 'cancelled'),
      (err) => err instanceof OrderRuleError && err.code === 'INVALID_TRANSITION'
    );
  });

  it('Edge Case 2: enforces cancellation cutoff once order is out_for_delivery', () => {
    const preparingOrder = makeOrder({ status: 'preparing' });
    const cancelled = transitionOrderStatus(preparingOrder, 'cancelled');
    assert.equal(cancelled.status, 'cancelled');

    const dispatchedOrder = makeOrder({ status: 'out_for_delivery', etaMinutes: 10 });
    assert.throws(
      () => transitionOrderStatus(dispatchedOrder, 'cancelled'),
      (err) => err instanceof OrderRuleError && err.code === 'INVALID_TRANSITION'
    );
  });

  it('Edge Case 3: zeroes ETA on terminal states, caps ETA on dispatch, and rejects invalid ETA inputs', () => {
    const fixedNow = new Date('2026-12-04T12:00:00.000Z');

    // Dispatching cannot increase ETA above current order ETA
    const preparingOrder = makeOrder({ status: 'preparing', etaMinutes: 18 });
    const dispatched = transitionOrderStatus(preparingOrder, 'out_for_delivery', {
      now: fixedNow,
      deliveryEtaMinutes: 25,
    });
    assert.equal(dispatched.etaMinutes, 18);

    // Delivered zeroes etaMinutes and stamps delivery time
    const delivered = transitionOrderStatus(dispatched, 'delivered', { now: fixedNow });
    assert.equal(delivered.etaMinutes, 0);
    assert.equal(delivered.etaTimestamp, fixedNow.toISOString());

    // Cancelled zeroes etaMinutes and clears etaTimestamp
    const cancelled = transitionOrderStatus(makeOrder({ status: 'confirmed' }), 'cancelled', {
      now: fixedNow,
    });
    assert.equal(cancelled.etaMinutes, 0);
    assert.equal(cancelled.etaTimestamp, null);

    // Invalid ETA inputs are rejected
    assert.throws(
      () => calculateEtaMinutes({ prepMinutes: 15, distanceKm: 0, trafficMultiplier: 1.0 }),
      (err) => err instanceof OrderRuleError && err.code === 'INVALID_ETA_INPUT'
    );
    assert.throws(
      () => calculateEtaMinutes({ prepMinutes: 15, distanceKm: 2, trafficMultiplier: 0.5 }),
      (err) => err instanceof OrderRuleError && err.code === 'INVALID_ETA_INPUT'
    );
  });
});
