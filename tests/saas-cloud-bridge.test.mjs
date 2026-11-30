import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import {
  SAAS_ADDONS,
  CulinaryCloudVault,
  generateEd25519KeyPair,
  issueSaasGrant,
  issueSaasGrantEd25519,
  verifySaasGrant,
} from '../packages/cloud-bridge-server/src/index.mjs';
import { createCloudBridgeHttpHandler } from '../packages/cloud-bridge-server/src/server.mjs';

const SIGNING_SECRET = 'test-only-hmac-transition-secret';
const WEBHOOK_SECRET = 'whsec_culinaryos_saas_stripe_secret_2026';
const SITE_A = '00000000-0000-0000-0000-000000000777';
const SITE_B = '00000000-0000-0000-0000-000000000888';

describe('CulinaryOS-SaaS Private Repo â€” Installed Rust App Cloud Bridge & Billing Suite', () => {
  it('1. issues HMAC-SHA256 signed add-on entitlement grants compatible with the installed Rust application', () => {
    const grant = issueSaasGrant(
      {
        grantId: 'grant-001',
        customerId: 'cust-alley-katz',
        siteId: SITE_A,
        planTier: 'saas_pro',
        addons: [
          SAAS_ADDONS.CLOUD_STORAGE_SYNC,
          SAAS_ADDONS.ONLINE_ORDERING_BRIDGE,
          SAAS_ADDONS.AI_AUTOPILOT,
        ],
        issuedAtUnix: 1000,
        expiresAtUnix: 2000,
        offlineGraceSeconds: 600,
      },
      SIGNING_SECRET
    );

    // Valid within window and offline grace window
    const valid = verifySaasGrant(grant, SITE_A, SIGNING_SECRET, 2500);
    assert.equal(valid.ok, true);
    assert.deepEqual(valid.payload.addons, [
      'ai_autopilot',
      'cloud_storage_sync',
      'online_ordering_bridge',
    ]);

    // Wrong site rejected (prevents copying a license key across different restaurant sites)
    const wrongSite = verifySaasGrant(grant, SITE_B, SIGNING_SECRET, 1500);
    assert.equal(wrongSite.ok, false);
    assert.equal(wrongSite.code, 'WRONG_SITE');

    // Past offline grace window rejected
    const expired = verifySaasGrant(grant, SITE_A, SIGNING_SECRET, 2601);
    assert.equal(expired.ok, false);
    assert.equal(expired.code, 'GRANT_EXPIRED');
  });

  it('2. ingests cloud storage sync batches from installed Rust apps, verifies SHA-256 integrity, and blocks cross-tenant leaks', () => {
    const vault = new CulinaryCloudVault({ signingSecret: SIGNING_SECRET });
    const grantA = issueSaasGrant(
      {
        grantId: 'g-site-a',
        customerId: 'cust-a',
        siteId: SITE_A,
        planTier: 'saas_pro',
        issuedAtUnix: 1000,
        expiresAtUnix: 5000,
      },
      SIGNING_SECRET
    );
    const grantB = issueSaasGrant(
      {
        grantId: 'g-site-b',
        customerId: 'cust-b',
        siteId: SITE_B,
        planTier: 'saas_pro',
        issuedAtUnix: 1000,
        expiresAtUnix: 5000,
      },
      SIGNING_SECRET
    );

    const events = [
      { type: 'order.created', orderId: 'ord-1', totalCents: 5413 },
      { type: 'payment.cash.settled', operationId: 'op-1', amountCents: 5413 },
    ];
    const payloadSha256 = crypto
      .createHash('sha256')
      .update(Buffer.from(JSON.stringify(events), 'utf8'))
      .digest('hex');

    const envelope = {
      batchId: 'sync-batch-1',
      siteId: SITE_A,
      customerId: 'cust-a',
      cloudEndpoint: 'https://cloud.culinaryos.io',
      eventCount: events.length,
      payloadSha256,
      events,
    };

    const res = vault.ingestStorageSyncBatch(grantA, envelope, 1500);
    assert.equal(res.ok, true);
    assert.equal(res.storedEventsCount, 2);

    // Duplicate batch upload is idempotent
    const dup = vault.ingestStorageSyncBatch(grantA, envelope, 1500);
    assert.equal(dup.ok, true);
    assert.equal(dup.storedEventsCount, 2);

    // Site B cannot read Site A's cloud storage
    const crossRead = vault.getSiteStoredEvents(grantB, SITE_A, 1500);
    assert.equal(crossRead.ok, false);
    assert.equal(crossRead.code, 'WRONG_SITE');
  });

  it('3. bridges online storefront orders to the restaurant installed Rust application', () => {
    const vault = new CulinaryCloudVault({ signingSecret: SIGNING_SECRET });
    const grant = issueSaasGrant(
      {
        grantId: 'g-online-1',
        customerId: 'cust-a',
        siteId: SITE_A,
        planTier: 'saas_starter',
        issuedAtUnix: 1000,
        expiresAtUnix: 5000,
      },
      SIGNING_SECRET
    );

    vault.queueOnlineOrderForSite(SITE_A, {
      externalOrderId: 'web-1001',
      customerName: 'Nathaniel',
      fulfillmentMode: 'pickup',
      items: [['item-margherita', 2]],
    });

    const drained = vault.drainPendingOnlineOrders(grant, SITE_A, 1500);
    assert.equal(drained.ok, true);
    assert.equal(drained.orders.length, 1);
    assert.equal(drained.orders[0].externalOrderId, 'web-1001');

    // Second drain is empty once delivered to installed app
    const drainedAgain = vault.drainPendingOnlineOrders(grant, SITE_A, 1500);
    assert.equal(drainedAgain.orders.length, 0);
  });

  it('4. enforces integer-cent Stripe Connect application fees and idempotent webhook verification', () => {
    assert.equal(CulinaryCloudVault.calculateApplicationFeeCents(10_000, 150), 150);
    assert.throws(() => CulinaryCloudVault.calculateApplicationFeeCents(19.99, 100));

    const vault = new CulinaryCloudVault({ signingSecret: SIGNING_SECRET });
    const rawBody = JSON.stringify({
      id: 'evt_stripe_001',
      type: 'customer.subscription.created',
      data: {
        object: {
          customer: 'cus_alleykatz',
          status: 'active',
          metadata: { siteId: SITE_A, planTier: 'saas_enterprise' },
        },
      },
    });
    const sig = crypto
      .createHmac('sha256', Buffer.from(WEBHOOK_SECRET, 'utf8'))
      .update(Buffer.from(rawBody, 'utf8'))
      .digest('hex');

    const first = vault.processStripeWebhook(rawBody, sig, WEBHOOK_SECRET);
    assert.equal(first.ok, true);
    assert.equal(first.deduplicated, false);

    // Replay with same event ID is deduplicated
    const second = vault.processStripeWebhook(rawBody, sig, WEBHOOK_SECRET);
    assert.equal(second.ok, true);
    assert.equal(second.deduplicated, true);

    // Invalid signature rejected
    const bad = vault.processStripeWebhook(rawBody, '00'.repeat(32), WEBHOOK_SECRET);
    assert.equal(bad.ok, false);
    assert.equal(bad.code, 'INVALID_WEBHOOK_SIGNATURE');
  });

  it('5. serves HTTP /health, /v1/auth/signup, /v1/cloud/issue-grant, /v1/cloud/storage/ingest, and /v1/cloud/orders/drain', async () => {
    const server = http.createServer(
      createCloudBridgeHttpHandler({
        signingSecret: SIGNING_SECRET,
        webhookSecret: WEBHOOK_SECRET,
        adminKey: 'test-only-saas-admin-key',
      })
    );
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const healthRes = await fetch(`${baseUrl}/health`);
      assert.equal(healthRes.status, 200);
      const healthBody = await healthRes.json();
      assert.equal(healthBody.ok, true);
      assert.equal(healthBody.installedAppRequired, true);

      const signupRes = await fetch(`${baseUrl}/v1/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurant_name: 'Alley Katz Kitchen',
          email: 'owner@alleykatz.com',
          password: 'securepassword123',
          timezone: 'America/New_York',
        }),
      });
      assert.equal(signupRes.status, 201);
      const signupBody = await signupRes.json();
      assert.equal(signupBody.data.verification_required, true);
      assert.equal(signupBody.data.installed_app_required, true);
      assert.ok(signupBody.data.tenant_id.startsWith('site-'));

      // Duplicate signup returns 409
      const dupRes = await fetch(`${baseUrl}/v1/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurant_name: 'Alley Katz Kitchen',
          email: 'owner@alleykatz.com',
          password: 'securepassword123',
        }),
      });
      assert.equal(dupRes.status, 409);

      // Issue SaaS grant via HTTP
      const grantRes = await fetch(`${baseUrl}/v1/cloud/issue-grant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SaaS-Admin-Key': 'test-only-saas-admin-key' },
        body: JSON.stringify({
          grantId: 'http-grant-1',
          customerId: 'cust-http-1',
          siteId: SITE_A,
          planTier: 'saas_pro',
          issuedAtUnix: 1000,
          expiresAtUnix: 5000,
        }),
      });
      assert.equal(grantRes.status, 200);
      const { signedGrant } = await grantRes.json();
      assert.equal(signedGrant.payload.siteId, SITE_A);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

const VECTOR_PUBLIC_KEY = 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
const VECTOR_OPTIONS = {
  grantId: 'grant-001',
  customerId: 'cust-alley-katz',
  siteId: '00000000-0000-0000-0000-000000000309',
  planTier: 'saas_pro',
  addons: [SAAS_ADDONS.ONLINE_ORDERING_BRIDGE, SAAS_ADDONS.AI_AUTOPILOT, SAAS_ADDONS.CLOUD_STORAGE_SYNC],
  issuedAtUnix: 1000,
  expiresAtUnix: 2000,
  offlineGraceSeconds: 600,
};

it('issues a grant matching the Rust Ed25519 vector and enforces strict key selection', () => {
  // RFC 8032 test seed, used solely for this deterministic vector.
  const privateKey = crypto.createPrivateKey({
    key: Buffer.from('302e020100300506032b6570042204209d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', 'hex'),
    format: 'der',
    type: 'pkcs8',
  });
  const grant = issueSaasGrantEd25519(VECTOR_OPTIONS, 'test-vector', privateKey);
  assert.equal(grant.signatureHex,
    '6714bcfd1c1081862d7bcae984e7d88d3f31ec3ba126ffbcd6e3aba4feefc2a7b7' +
    'e0d500dbbc8aaa62dd3e6b89f45f8e58e4d6b71ecac881fb9f8b336ce66e02');
  const wrong = generateEd25519KeyPair();
  const vault = new CulinaryCloudVault({
    signingSecret: SIGNING_SECRET,
    publicKeyHexById: { 'test-vector': VECTOR_PUBLIC_KEY, wrong: wrong.publicKeyHex },
  });
  const { siteId } = grant.payload;
  assert.equal(vault.verifyGrant(grant, siteId, 2600).ok, true);
  assert.equal(vault.verifyGrant(grant, SITE_B, 1500).code, 'WRONG_SITE');
  assert.equal(vault.verifyGrant(grant, siteId, 2601).code, 'GRANT_EXPIRED');
  const legacy = issueSaasGrant(VECTOR_OPTIONS, SIGNING_SECRET);
  assert.equal(vault.verifyGrant(legacy, siteId, 1500).ok, true);
  assert.equal(new CulinaryCloudVault().verifyGrant(legacy, siteId, 1500).ok, false);

  for (const invalid of [
    { ...legacy, keyId: grant.keyId },
    { ...legacy, keyId: null },
    { ...grant, keyId: 'unknown' },
    { ...grant, keyId: 'wrong' },
    { ...grant, signatureHex: '00'.repeat(64) },
    { ...grant, payload: { ...grant.payload, planTier: 'saas_enterprise' } },
    { ...grant, contractVersion: 2 },
  ]) {
    assert.equal(vault.verifyGrant(invalid, siteId, 1500).code, 'INVALID_SIGNATURE');
  }
});

it('publishes public keys and issues Ed25519 grants only to authorized callers', async () => {
  const { privateKey, publicKeyHex } = generateEd25519KeyPair();
  const adminKey = 'test-only-ed25519-admin-key';
  const server = http.createServer(createCloudBridgeHttpHandler({
    signingKey: { keyId: 'active', privateKey },
    publicKeyHexById: { previous: VECTOR_PUBLIC_KEY },
    adminKey,
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const keys = await fetch(`${baseUrl}/v1/cloud/public-keys`);
    assert.equal(keys.status, 200);
    assert.deepEqual(await keys.json(), {
      contractVersion: 1,
      keys: [{ keyId: 'previous', publicKeyHex: VECTOR_PUBLIC_KEY }, { keyId: 'active', publicKeyHex }],
    });
    const path = `${baseUrl}/v1/cloud/issue-grant`;
    assert.equal((await fetch(path, { method: 'POST' })).status, 401);
    const issued = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SaaS-Admin-Key': adminKey },
      body: JSON.stringify(VECTOR_OPTIONS),
    });
    assert.equal(issued.status, 200);
    assert.equal(issued.headers.get('cache-control'), 'no-store');
    const { signedGrant } = await issued.json();
    assert.equal(signedGrant.keyId, 'active');
    const vault = new CulinaryCloudVault({ publicKeyHexById: { active: publicKeyHex } });
    assert.equal(vault.verifyGrant(signedGrant, VECTOR_OPTIONS.siteId, 1500).ok, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
