'use strict';

const { getRuntime } = require('../helpers/mock-boundary');

const VALID_SIGNATURE = 'synthetic-valid-signature';

function record(op, detail) {
  const runtime = getRuntime();
  runtime.state.audit.stripeCalls.push({ op, detail, at: Date.now() });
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
      async create() {
        record('checkout.sessions.create', {});
        return { id: 'cs_synthetic_phase6' };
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
      return { id: 'sub_synthetic', status: 'active' };
    },
  },
  webhooks: {
    constructEvent(body, signature) {
      const bodyType = Buffer.isBuffer(body) ? 'buffer' : typeof body;
      record('webhooks.constructEvent', { bodyType, signaturePresent: Boolean(signature) });
      if (signature !== VALID_SIGNATURE) {
        const error = new Error('synthetic invalid signature');
        error.type = 'StripeSignatureVerificationError';
        throw error;
      }
      const raw = Buffer.isBuffer(body) ? body.toString('utf8') : String(body || '');
      return JSON.parse(raw);
    },
  },
};

module.exports = {
  stripeClient,
  VALID_SIGNATURE,
};
