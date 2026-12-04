const crypto = require('crypto');
const express = require('express');
const {
  OrderRuleError,
  calculateEtaMinutes,
  transitionOrderStatus,
} = require('./orderRules');

function createApp() {
  const app = express();
  app.use(express.json());

  const orders = new Map();

  app.post('/api/orders', (req, res, next) => {
    try {
      const { customerId, restaurantId, prepMinutes = 15, distanceKm = 3, trafficMultiplier = 1.0 } =
        req.body || {};

      if (typeof customerId !== 'string' || !customerId.trim() || typeof restaurantId !== 'string' || !restaurantId.trim()) {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_INPUT', message: 'customerId and restaurantId are required' },
        });
      }

      const etaMinutes = calculateEtaMinutes({ prepMinutes, distanceKm, trafficMultiplier });
      const now = new Date();
      const order = {
        id: `ord-${crypto.randomUUID().slice(0, 8)}`,
        customerId: customerId.trim(),
        restaurantId: restaurantId.trim(),
        status: 'pending',
        etaMinutes,
        etaTimestamp: new Date(now.getTime() + etaMinutes * 60_000).toISOString(),
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };
      orders.set(order.id, order);

      return res.status(201).json({ success: true, data: order });
    } catch (err) {
      return next(err);
    }
  });

  app.patch('/api/orders/:id/status', (req, res, next) => {
    try {
      const existing = orders.get(req.params.id);
      if (!existing) {
        return res.status(404).json({
          success: false,
          error: { code: 'ORDER_NOT_FOUND', message: `Order '${req.params.id}' not found` },
        });
      }

      const { status, deliveryEtaMinutes } = req.body || {};
      const updated = transitionOrderStatus(existing, status, { deliveryEtaMinutes });
      orders.set(updated.id, updated);

      return res.json({ success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/orders/:id/eta', (req, res) => {
    const existing = orders.get(req.params.id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: { code: 'ORDER_NOT_FOUND', message: `Order '${req.params.id}' not found` },
      });
    }

    return res.json({
      success: true,
      data: {
        orderId: existing.id,
        status: existing.status,
        etaMinutes: existing.etaMinutes,
        etaTimestamp: existing.etaTimestamp,
      },
    });
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof OrderRuleError) {
      const statusCode = err.code === 'INVALID_TRANSITION' ? 422 : 400;
      return res.status(statusCode).json({
        success: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' },
    });
  });

  return app;
}

module.exports = { createApp };
