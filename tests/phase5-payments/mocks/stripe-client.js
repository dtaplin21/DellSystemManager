'use strict';

const { getRuntime } = require('../helpers/mock-boundary');

const VALID_SIGNATURE = 'synthetic-valid-signature';

function record(op, detail) {
  const runtime = getRuntime();
  runtime.state.audit.stripeCalls.push({ op, detail, at: Date.now() });
  runtime.state.audit.businessOps.push({ op: `stripe.${op}`, detail });
}

const stripeClient = {
  customers: {
    async retrieve(id) {
      record('customers.retrieve', { id });
      return { id, email: 'synthetic@example.test' };
    },
    async create(payload) {
      record('customers.create', payload);
      return { id: 'cus_synthetic_created', email: payload && payload.email };
    },
  },
  checkout: {
    sessions: {
      async create(payload) {
        record('checkout.sessions.create', payload);
        return { id: 'cs_synthetic_phase5' };
      },
    },
  },
  subscriptions: {
    async list() {
      record('subscriptions.list', {});
      return { data: [] };
    },
    async retrieve() {
      record('subscriptions.retrieve', {});
      return {
        id: 'sub_synthetic',
        customer: 'cus_synthetic_owner_a',
        items: { data: [{ price: { id: 'price_synthetic_basic' } }] },
      };
    },
    async update() {
      record('subscriptions.update', {});
      return { id: 'sub_synthetic' };
    },
  },
  webhooks: {
    constructEvent(body, sig, secret) {
      record('webhooks.constructEvent', {
        bodyType: body === null ? 'null' : Buffer.isBuffer(body) ? 'buffer' : typeof body,
        isBuffer: Buffer.isBuffer(body),
        sigPresent: Boolean(sig),
        secretPresent: Boolean(secret),
      });
      if (!sig) {
        const error = new Error('Missing stripe-signature header');
        error.type = 'StripeSignatureVerificationError';
        throw error;
      }
      if (sig !== VALID_SIGNATURE) {
        const error = new Error('Invalid stripe signature');
        error.type = 'StripeSignatureVerificationError';
        throw error;
      }
      if (!Buffer.isBuffer(body) && typeof body !== 'string') {
        const error = new Error('Webhook payload must be the raw body');
        error.type = 'StripeSignatureVerificationError';
        throw error;
      }
      const parsed = JSON.parse(Buffer.isBuffer(body) ? body.toString('utf8') : body);
      return parsed;
    },
  },
};

module.exports = { stripeClient, VALID_SIGNATURE };
