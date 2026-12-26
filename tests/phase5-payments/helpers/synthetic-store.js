'use strict';

const OWNER_A = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  email: 'owner-a@example.test',
  display_name: 'Owner A',
  displayName: 'Owner A',
  company: 'Synthetic Customer A',
  subscription: 'basic',
  is_admin: false,
  isAdmin: false,
  profile_image_url: null,
  stripe_customer_id: 'cus_synthetic_owner_a',
  stripeCustomerId: 'cus_synthetic_owner_a',
  stripe_subscription_id: null,
  stripeSubscriptionId: null,
  token: 'synthetic-owner-a-token',
};

const OWNER_B = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  email: 'owner-b@example.test',
  display_name: 'Owner B',
  displayName: 'Owner B',
  company: 'Synthetic Customer B',
  subscription: 'basic',
  is_admin: false,
  isAdmin: false,
  profile_image_url: null,
  stripe_customer_id: 'cus_synthetic_owner_b',
  stripeCustomerId: 'cus_synthetic_owner_b',
  stripe_subscription_id: null,
  stripeSubscriptionId: null,
  token: 'synthetic-owner-b-token',
};

const COLLABORATOR_C = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  email: 'collaborator-c@example.test',
  display_name: 'Collaborator C',
  displayName: 'Collaborator C',
  company: 'Synthetic Customer C',
  subscription: 'basic',
  is_admin: false,
  isAdmin: false,
  profile_image_url: null,
  stripe_customer_id: null,
  stripeCustomerId: null,
  token: 'synthetic-collaborator-c-token',
};

function createInitialStore() {
  return {
    users: [{ ...OWNER_A }, { ...OWNER_B }, { ...COLLABORATOR_C }],
  };
}

function cloneStore(store) {
  return JSON.parse(JSON.stringify(store));
}

module.exports = {
  OWNER_A,
  OWNER_B,
  COLLABORATOR_C,
  createInitialStore,
  cloneStore,
};
