// ============================================================
// CulinaryOS-SaaS â€” Cloud Bridge, Remote Storage & Add-On Server
// Connects to Installed CulinaryOS Native Rust Applications
// ============================================================

import crypto from 'node:crypto';

export const SAAS_ADDONS = Object.freeze({
  CLOUD_STORAGE_SYNC: 'cloud_storage_sync',
  ONLINE_ORDERING_BRIDGE: 'online_ordering_bridge',
  AI_AUTOPILOT: 'ai_autopilot',
  MULTI_UNIT_COMMISSARY: 'multi_unit_commissary',
  MANAGED_STRIPE_CONNECT: 'managed_stripe_connect',
});

export const PLAN_ADDON_BUNDLES = Object.freeze({
  saas_starter: [
    SAAS_ADDONS.CLOUD_STORAGE_SYNC,
    SAAS_ADDONS.ONLINE_ORDERING_BRIDGE,
  ],
  saas_pro: [
    SAAS_ADDONS.CLOUD_STORAGE_SYNC,
    SAAS_ADDONS.ONLINE_ORDERING_BRIDGE,
    SAAS_ADDONS.AI_AUTOPILOT,
    SAAS_ADDONS.MANAGED_STRIPE_CONNECT,
  ],
  saas_enterprise: [
    SAAS_ADDONS.CLOUD_STORAGE_SYNC,
    SAAS_ADDONS.ONLINE_ORDERING_BRIDGE,
    SAAS_ADDONS.AI_AUTOPILOT,
    SAAS_ADDONS.MULTI_UNIT_COMMISSARY,
    SAAS_ADDONS.MANAGED_STRIPE_CONNECT,
  ],
});

/**
 * Produces the canonical JSON payload matching Rust's `SaasEntitlementPayload`
 * in `packages/native/src/cloud_bridge.rs` (sorted unique `addons` array).
 */
export function buildEntitlementPayload({
  grantId,
  customerId,
  siteId,
  planTier,
  addons,
  cloudEndpoint = 'https://cloud.culinaryos.io',
  issuedAtUnix,
  expiresAtUnix,
  offlineGraceSeconds = 86_400,
}) {
  if (!grantId || !customerId || !siteId || !planTier) {
    throw new Error('grantId, customerId, siteId, and planTier are required');
  }
  const sortedAddons = Array.from(new Set(addons ?? PLAN_ADDON_BUNDLES[planTier] ?? [])).sort();
  if (sortedAddons.some((addon) => !Object.values(SAAS_ADDONS).includes(addon))) {
    throw new Error('Unknown SaaS addon');
  }
  for (const timestamp of [issuedAtUnix, expiresAtUnix, offlineGraceSeconds]) {
    if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
      throw new Error('Grant times must be non-negative safe integers');
    }
  }
  if (expiresAtUnix <= issuedAtUnix || !Number.isSafeInteger(expiresAtUnix + offlineGraceSeconds)) {
    throw new Error('Invalid grant deadline');
  }
  return {
    grantId: String(grantId),
    customerId: String(customerId),
    siteId: String(siteId),
    planTier: String(planTier),
    addons: sortedAddons,
    cloudEndpoint: String(cloudEndpoint),
    issuedAtUnix: Number(issuedAtUnix),
    expiresAtUnix: Number(expiresAtUnix),
    offlineGraceSeconds: Number(offlineGraceSeconds),
  };
}

export function signEntitlementPayload(payload, signingSecret) {
  if (!signingSecret || signingSecret.length < 16) {
    throw new Error('Signing secret must be at least 16 characters');
  }
  const canonicalJson = JSON.stringify(payload);
  return crypto
    .createHmac('sha256', Buffer.from(signingSecret, 'utf8'))
    .update(Buffer.from(canonicalJson, 'utf8'))
    .digest('hex');
}

export function issueSaasGrant(options, signingSecret) {
  const payload = buildEntitlementPayload(options);
  const signatureHex = signEntitlementPayload(payload, signingSecret);
  return {
    payload,
    contractVersion: 1,
    signatureHex,
  };
}

const KEY_ID_PATTERN = /^[a-zA-Z0-9_.-]+$/;
const RAW_ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function ed25519PublicKeyHex(publicKey) {
  if (publicKey.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 key');
  return publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
}

export function generateEd25519KeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { publicKey, privateKey, publicKeyHex: ed25519PublicKeyHex(publicKey) };
}

export function rawEd25519PublicKeyHexToPem(publicKeyHex) {
  if (typeof publicKeyHex !== 'string' || !/^[a-fA-F0-9]{64}$/.test(publicKeyHex)) {
    throw new Error('Expected a 32-byte Ed25519 public key in hex');
  }
  return crypto.createPublicKey({
    key: Buffer.concat([RAW_ED25519_SPKI_PREFIX, Buffer.from(publicKeyHex, 'hex')]),
    format: 'der',
    type: 'spki',
  }).export({ format: 'pem', type: 'spki' });
}

function ed25519Message(payload, keyId) {
  return Buffer.from(`culinaryos:grant:v1:${keyId}:${JSON.stringify(payload)}`, 'utf8');
}

export function signEntitlementPayloadEd25519(payload, keyId, privateKey) {
  if (typeof keyId !== 'string' || !KEY_ID_PATTERN.test(keyId)) throw new Error('Invalid keyId');
  return crypto.sign(null, ed25519Message(buildEntitlementPayload(payload), keyId), privateKey)
    .toString('hex');
}

export function issueSaasGrantEd25519(options, keyId, privateKey) {
  const payload = buildEntitlementPayload(options);
  return {
    contractVersion: 1,
    keyId,
    payload,
    signatureHex: signEntitlementPayloadEd25519(payload, keyId, privateKey),
  };
}

function verifyGrantScope(payload, expectedSiteId, nowUnix) {
  if (payload.siteId !== expectedSiteId) return { ok: false, code: 'WRONG_SITE' };
  if (nowUnix > payload.expiresAtUnix + payload.offlineGraceSeconds) {
    return { ok: false, code: 'GRANT_EXPIRED' };
  }
  return { ok: true, payload };
}

function isV1Grant(grant) {
  return grant?.payload && (grant.contractVersion === undefined || grant.contractVersion === 1);
}

const BRIDGE_ID_PATTERN = /^[a-zA-Z0-9_.-]{1,128}$/;
const SITE_ID_PATTERN = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const validBridgeId = (value) => typeof value === 'string' && BRIDGE_ID_PATTERN.test(value);
const validCursor = (value) => Number.isSafeInteger(value) && value >= 0;

function grantRejection(verification) {
  return {
    ok: false,
    status: verification.code === 'GRANT_EXPIRED' ? 402 : 401,
    code: verification.code,
  };
}

function canonicalMenuItems(items) {
  return items.map(({ menuItemId, name, priceCents, station, available, revision }) => ({
    menuItemId, name, priceCents, station, available, revision,
  }));
}

export function menuSnapshotContentSha256(items) {
  return crypto.createHash('sha256').update(JSON.stringify(canonicalMenuItems(items))).digest('hex');
}

function validateMenuSnapshot(snapshot) {
  if (snapshot?.contractVersion !== 1 || !validBridgeId(snapshot.snapshotId) ||
      typeof snapshot.siteId !== 'string' || !SITE_ID_PATTERN.test(snapshot.siteId) ||
      !validCursor(snapshot.issuedAt) || !validCursor(snapshot.baseSince) ||
      snapshot.issuedAt <= snapshot.baseSince || !Array.isArray(snapshot.items) ||
      !Array.isArray(snapshot.removedIds)) return 'INVALID_MENU_SNAPSHOT';

  const ids = new Set();
  for (const item of snapshot.items) {
    if (!validBridgeId(item?.menuItemId) || ids.has(item.menuItemId) ||
        typeof item.name !== 'string' || item.name.trim() === '' ||
        typeof item.station !== 'string' || item.station.trim() === '' ||
        !validCursor(item.priceCents) || typeof item.available !== 'boolean' ||
        !validCursor(item.revision) || item.revision === 0) return 'INVALID_MENU_SNAPSHOT';
    ids.add(item.menuItemId);
  }
  for (const id of snapshot.removedIds) {
    if (!validBridgeId(id) || ids.has(id)) return 'INVALID_MENU_SNAPSHOT';
    ids.add(id);
  }
  if (menuSnapshotContentSha256(snapshot.items) !== snapshot.contentSha256) {
    return 'PAYLOAD_CHECKSUM_MISMATCH';
  }
  return null;
}

export function verifySaasGrantEd25519(grant, expectedSiteId, publicKeys, nowUnix) {
  if (!isV1Grant(grant) || typeof grant.keyId !== 'string' || !KEY_ID_PATTERN.test(grant.keyId) ||
      typeof grant.signatureHex !== 'string' || !/^[a-f0-9]{128}$/i.test(grant.signatureHex)) {
    return { ok: false, code: 'INVALID_SIGNATURE' };
  }
  const key = publicKeys.get(grant.keyId);
  if (!key) return { ok: false, code: 'INVALID_SIGNATURE' };
  try {
    const payload = buildEntitlementPayload(grant.payload);
    const valid = crypto.verify(null, ed25519Message(payload, grant.keyId), key, Buffer.from(grant.signatureHex, 'hex'));
    if (valid) return verifyGrantScope(payload, expectedSiteId, nowUnix);
  } catch {
    // Malformed payloads and keys are invalid grants.
  }
  return { ok: false, code: 'INVALID_SIGNATURE' };
}

export function verifySaasGrant(grant, expectedSiteId, signingSecret, nowUnix) {
  if (!isV1Grant(grant) || Object.hasOwn(grant, 'keyId') || !signingSecret ||
      typeof grant.signatureHex !== 'string' || !/^[a-f0-9]{64}$/i.test(grant.signatureHex)) {
    return { ok: false, code: 'INVALID_GRANT_FORMAT' };
  }
  try {
    const payload = buildEntitlementPayload(grant.payload);
    const expected = Buffer.from(signEntitlementPayload(payload, signingSecret), 'hex');
    if (crypto.timingSafeEqual(Buffer.from(grant.signatureHex, 'hex'), expected)) {
      return verifyGrantScope(payload, expectedSiteId, nowUnix);
    }
  } catch {
    // Malformed payloads and keys are invalid grants.
  }
  return { ok: false, code: 'INVALID_SIGNATURE' };
}

/**
 * In-memory / pluggable SaaS Cloud Vault & Online Server Bridge for installed
 * CulinaryOS Rust applications.
 */
export class CulinaryCloudVault {
  constructor({ signingSecret, publicKeyHexById = {}, signingKey } = {}) {
    if (signingSecret && (typeof signingSecret !== 'string' || signingSecret.length < 16)) {
      throw new Error('Transition signing secret must be at least 16 characters');
    }
    this.signingSecret = signingSecret;
    this.publicKeys = new Map();
    this.signingKey = signingKey;
    for (const [keyId, hex] of Object.entries(publicKeyHexById)) {
      if (!KEY_ID_PATTERN.test(keyId)) throw new Error('Invalid registered keyId');
      this.publicKeys.set(keyId, crypto.createPublicKey(rawEd25519PublicKeyHexToPem(hex)));
    }
    if (signingKey) {
      const { keyId, privateKey } = signingKey;
      if (typeof keyId !== 'string' || !KEY_ID_PATTERN.test(keyId)) throw new Error('Invalid signing keyId');
      const publicKey = crypto.createPublicKey(privateKey);
      const hex = ed25519PublicKeyHex(publicKey);
      const registered = this.publicKeys.get(keyId);
      if (registered && ed25519PublicKeyHex(registered) !== hex) {
        throw new Error('Signing key does not match registered public key');
      }
      this.publicKeys.set(keyId, publicKey);
    }
    // siteId -> { customerId, batches: Map<batchId, envelope>, events: Array }
    this.storageBySite = new Map();
    this.menuSnapshotsBySite = new Map();
    // siteId -> Array<RelayedOnlineOrder>
    this.onlineOrdersBySite = new Map();
    // Processed Stripe webhook event IDs for idempotency (Rule 3)
    this.processedWebhookEvents = new Set();
    // customerId -> subscription state
    this.subscriptions = new Map();
  }

  listPublicKeys() {
    return Array.from(this.publicKeys, ([keyId, key]) => ({ keyId, publicKeyHex: ed25519PublicKeyHex(key) }));
  }

  issueGrant(options) {
    if (this.signingKey) {
      const { keyId, privateKey } = this.signingKey;
      return issueSaasGrantEd25519(options, keyId, privateKey);
    }
    return issueSaasGrant(options, this.signingSecret);
  }

  verifyGrant(grant, siteId, nowUnix) {
    if (grant && Object.hasOwn(grant, 'keyId')) {
      return verifySaasGrantEd25519(grant, siteId, this.publicKeys, nowUnix);
    }
    return verifySaasGrant(grant, siteId, this.signingSecret, nowUnix);
  }

  /**
   * Ingests a `CloudSyncEnvelope` uploaded by an installed Rust application
   * (`packages/native/src/cloud_bridge.rs`).
   */
  ingestStorageSyncBatch(signedGrant, envelope, nowUnix) {
    const verification = this.verifyGrant(signedGrant, envelope.siteId, nowUnix);
    if (!verification.ok) {
      return grantRejection(verification);
    }
    if (!verification.payload.addons.includes(SAAS_ADDONS.CLOUD_STORAGE_SYNC)) {
      return { ok: false, status: 403, code: 'SAAS_ADDON_REQUIRED' };
    }
    if (verification.payload.customerId !== envelope.customerId) {
      return { ok: false, status: 403, code: 'CROSS_TENANT_DENIED' };
    }
    if ((envelope.contractVersion !== undefined && envelope.contractVersion !== 1) ||
        !validBridgeId(envelope.batchId) || !Array.isArray(envelope.events) ||
        envelope.eventCount !== envelope.events.length) {
      return { ok: false, status: 422, code: 'INVALID_SYNC_BATCH' };
    }

    const actualSha256 = crypto
      .createHash('sha256')
      .update(Buffer.from(JSON.stringify(envelope.events), 'utf8'))
      .digest('hex');

    if (actualSha256 !== envelope.payloadSha256) {
      return { ok: false, status: 422, code: 'PAYLOAD_CHECKSUM_MISMATCH' };
    }

    let siteBucket = this.storageBySite.get(envelope.siteId);
    if (!siteBucket) {
      siteBucket = {
        customerId: envelope.customerId,
        batches: new Map(),
        events: [],
      };
      this.storageBySite.set(envelope.siteId, siteBucket);
    }

    if (siteBucket.customerId !== envelope.customerId) {
      return { ok: false, status: 403, code: 'CROSS_TENANT_DENIED' };
    }

    const previous = siteBucket.batches.get(envelope.batchId);
    if (previous) {
      if (previous.payloadSha256 !== actualSha256) {
        return { ok: false, status: 409, code: 'SYNC_BATCH_CONFLICT' };
      }
      return {
        ok: true, status: 200, batchId: envelope.batchId,
        storedEventsCount: previous.storedEventsCount, deduplicated: true,
      };
    }
    const storedEventsCount = siteBucket.events.length + envelope.events.length;
    siteBucket.events = siteBucket.events.concat(structuredClone(envelope.events));
    siteBucket.batches.set(envelope.batchId, { payloadSha256: actualSha256, storedEventsCount });
    return {
      ok: true,
      status: 200,
      batchId: envelope.batchId,
      storedEventsCount,
      deduplicated: false,
    };
  }

  getSiteStoredEvents(signedGrant, siteId, nowUnix) {
    const verification = this.verifyGrant(signedGrant, siteId, nowUnix);
    if (!verification.ok) {
      return grantRejection(verification);
    }
    const bucket = this.storageBySite.get(siteId);
    if (!bucket) {
      return { ok: true, status: 200, events: [] };
    }
    if (bucket.customerId !== verification.payload.customerId) {
      return { ok: false, status: 403, code: 'CROSS_TENANT_DENIED' };
    }
    return { ok: true, status: 200, events: [...bucket.events] };
  }

  publishMenuSnapshot(customerId, snapshot) {
    const error = validateMenuSnapshot(snapshot);
    if (error || typeof customerId !== 'string' || !customerId.trim()) {
      return { ok: false, status: 422, code: error || 'INVALID_CUSTOMER' };
    }
    const { contractVersion, siteId, snapshotId, issuedAt, baseSince, items, removedIds, contentSha256 } = snapshot;
    const canonical = {
      contractVersion, siteId, snapshotId, issuedAt, baseSince,
      items: canonicalMenuItems(items), removedIds: [...removedIds], contentSha256,
    };
    const site = this.menuSnapshotsBySite.get(siteId) ?? { customerId, cursor: 0, byId: new Map() };
    if (site.customerId !== customerId) {
      return { ok: false, status: 403, code: 'CROSS_TENANT_DENIED' };
    }
    const previous = site.byId.get(snapshotId);
    if (previous) {
      if (JSON.stringify(previous) !== JSON.stringify(canonical)) {
        return { ok: false, status: 409, code: 'MENU_SNAPSHOT_CONFLICT' };
      }
      return { ok: true, status: 200, snapshotId, deduplicated: true };
    }
    if (issuedAt <= site.cursor || (baseSince !== 0 && baseSince !== site.cursor)) {
      return { ok: false, status: 409, code: 'MENU_SNAPSHOT_BASE_MISMATCH' };
    }
    site.byId.set(snapshotId, canonical);
    site.cursor = issuedAt;
    this.menuSnapshotsBySite.set(siteId, site);
    return { ok: true, status: 201, snapshotId, deduplicated: false };
  }

  getMenuSnapshot(signedGrant, siteId, since, nowUnix) {
    const verified = this.verifyGrant(signedGrant, siteId, nowUnix);
    if (!verified.ok) {
      return grantRejection(verified);
    }
    if (!verified.payload.addons.includes(SAAS_ADDONS.CLOUD_STORAGE_SYNC)) {
      return { ok: false, status: 403, code: 'SAAS_ADDON_REQUIRED' };
    }
    if (!validCursor(since)) return { ok: false, status: 422, code: 'INVALID_SNAPSHOT_CURSOR' };
    const site = this.menuSnapshotsBySite.get(siteId);
    if (site && site.customerId !== verified.payload.customerId) {
      return { ok: false, status: 403, code: 'CROSS_TENANT_DENIED' };
    }
    if (!site || since >= site.cursor) return { ok: true, status: 204 };
    for (const snapshot of site.byId.values()) {
      if (snapshot.issuedAt > since && (snapshot.baseSince === 0 || snapshot.baseSince === since)) {
        return { ok: true, status: 200, snapshot: structuredClone(snapshot) };
      }
    }
    return { ok: false, status: 409, code: 'MENU_SNAPSHOT_BASE_MISMATCH' };
  }

  /**
   * Queues a customer web order to be bridged down to the restaurant's installed
   * Rust application (`RelayedOnlineOrder`).
   */
  queueOnlineOrderForSite(siteId, relayedOrder) {
    if (!relayedOrder?.externalOrderId || !Array.isArray(relayedOrder.items)) {
      throw new Error('Invalid relayed online order');
    }
    const queue = this.onlineOrdersBySite.get(siteId) ?? [];
    if (!queue.some((o) => o.externalOrderId === relayedOrder.externalOrderId)) {
      queue.push(relayedOrder);
      this.onlineOrdersBySite.set(siteId, queue);
    }
    return { queued: true, queueDepth: queue.length };
  }

  /**
   * Called by the installed Rust application to pull pending online orders from
   * the SaaS server bridge.
   */
  drainPendingOnlineOrders(signedGrant, siteId, nowUnix) {
    const verification = this.verifyGrant(signedGrant, siteId, nowUnix);
    if (!verification.ok) {
      return grantRejection(verification);
    }
    if (!verification.payload.addons.includes(SAAS_ADDONS.ONLINE_ORDERING_BRIDGE)) {
      return { ok: false, status: 403, code: 'SAAS_ADDON_REQUIRED' };
    }
    const orders = this.onlineOrdersBySite.get(siteId) ?? [];
    this.onlineOrdersBySite.set(siteId, []);
    return { ok: true, status: 200, orders };
  }

  /**
   * Rule 3: Money in integer cents. Calculates platform application fee on
   * Bring-Your-Own-Stripe Connect Standard transactions.
   */
  static calculateApplicationFeeCents(orderTotalCents, feeBasisPoints = 100) {
    if (!Number.isInteger(orderTotalCents) || orderTotalCents < 0) {
      throw new Error('orderTotalCents must be a non-negative integer');
    }
    if (!Number.isInteger(feeBasisPoints) || feeBasisPoints < 0 || feeBasisPoints > 2000) {
      throw new Error('feeBasisPoints must be an integer between 0 and 2000');
    }
    return Math.floor((orderTotalCents * feeBasisPoints + 5000) / 10_000);
  }

  /**
   * Verifies HMAC-SHA256 webhook signature and processes SaaS billing events
   * idempotently.
   */
  processStripeWebhook(rawBody, signatureHex, webhookSecret) {
    const expectedHex = crypto
      .createHmac('sha256', Buffer.from(webhookSecret, 'utf8'))
      .update(Buffer.from(rawBody, 'utf8'))
      .digest('hex');
    const a = Buffer.from(signatureHex || '', 'hex');
    const b = Buffer.from(expectedHex, 'hex');
    if (a.length !== 32 || b.length !== 32 || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, status: 400, code: 'INVALID_WEBHOOK_SIGNATURE' };
    }

    const event = JSON.parse(rawBody);
    if (!event?.id || !event?.type) {
      return { ok: false, status: 422, code: 'INVALID_EVENT_PAYLOAD' };
    }

    if (this.processedWebhookEvents.has(event.id)) {
      return { ok: true, status: 200, deduplicated: true, eventId: event.id };
    }
    this.processedWebhookEvents.add(event.id);

    if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.created') {
      const sub = event.data?.object;
      if (sub?.customer && sub?.metadata?.siteId) {
        this.subscriptions.set(sub.customer, {
          customerId: sub.customer,
          siteId: sub.metadata.siteId,
          planTier: sub.metadata.planTier ?? 'saas_pro',
          status: sub.status ?? 'active',
        });
      }
    }

    return { ok: true, status: 200, deduplicated: false, eventId: event.id };
  }
}
