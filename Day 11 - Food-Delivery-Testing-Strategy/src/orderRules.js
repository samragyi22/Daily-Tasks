const VALID_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered'],
  delivered: [],
  cancelled: [],
};

class OrderRuleError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = 'OrderRuleError';
    this.code = code;
    this.details = details;
  }
}

/**
 * Computes delivery ETA in minutes from prep time, distance, and traffic multiplier.
 */
function calculateEtaMinutes({ prepMinutes, distanceKm, trafficMultiplier = 1.0 }) {
  if (typeof prepMinutes !== 'number' || Number.isNaN(prepMinutes) || prepMinutes < 5) {
    throw new OrderRuleError('INVALID_ETA_INPUT', 'prepMinutes must be a number >= 5');
  }
  if (typeof distanceKm !== 'number' || Number.isNaN(distanceKm) || distanceKm <= 0) {
    throw new OrderRuleError('INVALID_ETA_INPUT', 'distanceKm must be a number > 0');
  }
  if (typeof trafficMultiplier !== 'number' || Number.isNaN(trafficMultiplier) || trafficMultiplier < 1.0) {
    throw new OrderRuleError('INVALID_ETA_INPUT', 'trafficMultiplier must be >= 1.0');
  }

  return Math.ceil(prepMinutes + distanceKm * 3 * trafficMultiplier);
}

/**
 * Transitions an order to a new status while enforcing state-machine and ETA invariants.
 */
function transitionOrderStatus(order, nextStatus, { now = new Date(), deliveryEtaMinutes } = {}) {
  const allowed = VALID_TRANSITIONS[order.status];
  if (!allowed) {
    throw new OrderRuleError('UNKNOWN_STATUS', `Unknown current status '${order.status}'`);
  }

  if (!allowed.includes(nextStatus)) {
    throw new OrderRuleError(
      'INVALID_TRANSITION',
      `Cannot transition order from '${order.status}' to '${nextStatus}'`,
      { currentStatus: order.status, allowedNextStatuses: allowed }
    );
  }

  let etaMinutes = order.etaMinutes;
  let etaTimestamp = order.etaTimestamp;

  if (nextStatus === 'delivered') {
    etaMinutes = 0;
    etaTimestamp = now.toISOString();
  } else if (nextStatus === 'cancelled') {
    etaMinutes = 0;
    etaTimestamp = null;
  } else if (nextStatus === 'out_for_delivery' && typeof deliveryEtaMinutes === 'number') {
    if (deliveryEtaMinutes < 1) {
      throw new OrderRuleError('INVALID_ETA_INPUT', 'deliveryEtaMinutes must be >= 1');
    }
    etaMinutes = Math.min(order.etaMinutes, deliveryEtaMinutes);
    etaTimestamp = new Date(now.getTime() + etaMinutes * 60_000).toISOString();
  }

  return {
    ...order,
    status: nextStatus,
    etaMinutes,
    etaTimestamp,
    updatedAt: now.toISOString(),
  };
}

module.exports = {
  VALID_TRANSITIONS,
  OrderRuleError,
  calculateEtaMinutes,
  transitionOrderStatus,
};
