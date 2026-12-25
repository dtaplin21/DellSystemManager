'use strict';

const { queryWithRetry } = require('../db');
const logger = require('../lib/logger');

async function attachStripeCustomer(req, res, next) {
  try {
    if (!req.user || !req.user.id) {
      return next();
    }

    const result = await queryWithRetry(
      `SELECT stripe_customer_id
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [req.user.id],
      3
    );

    const row = result.rows[0] || {};
    req.user.stripeCustomerId = row.stripe_customer_id || row.stripeCustomerId || null;
    return next();
  } catch (error) {
    logger.error('[PAYMENTS] Failed to load Stripe customer id', {
      userId: req.user?.id,
      error: { message: error.message, code: error.code },
    });
    return next(error);
  }
}

module.exports = {
  attachStripeCustomer,
};
