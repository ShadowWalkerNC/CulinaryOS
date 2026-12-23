use crate::local_store::{LocalStore, LocalStoreError, RelayedOrderReceipt};
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use subtle::ConstantTimeEq;
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SaasAddon {
    AiAutopilot,
    CloudStorageSync,
    ManagedStripeConnect,
    MultiUnitCommissary,
    OnlineOrderingBridge,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaasEntitlementPayload {
    pub grant_id: String,
    pub customer_id: String,
    pub site_id: Uuid,
    pub plan_tier: String,
    pub addons: BTreeSet<SaasAddon>,
    pub cloud_endpoint: String,
    pub issued_at_unix: u64,
    pub expires_at_unix: u64,
    pub offline_grace_seconds: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignedSaasGrant {
    #[serde(default = "contract_version")]
    pub contract_version: u8,
    #[serde(
        default,
        deserialize_with = "deserialize_key_id",
        skip_serializing_if = "Option::is_none"
    )]
    pub key_id: Option<String>,
    pub payload: SaasEntitlementPayload,
    pub signature_hex: String,
}

fn contract_version() -> u8 {
    1
}

fn deserialize_key_id<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<String>, D::Error> {
    String::deserialize(deserializer).map(Some)
}

fn valid_key_id(key_id: &str) -> bool {
    !key_id.is_empty()
        && key_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
}

#[derive(Debug, Default)]
pub struct Ed25519PublicKeyRegistry(BTreeMap<String, [u8; 32]>);

impl Ed25519PublicKeyRegistry {
    pub fn parse(config: &str) -> Result<Self, CloudBridgeError> {
        let config = config.trim();
        let mut registry = Self::default();
        if config.is_empty() {
            return Ok(registry);
        }

        // Deserialize through the same entry validation for inline and JSON settings.
        let entries: Vec<(String, String)> = if config.starts_with('{') {
            serde_json::from_str::<BTreeMap<String, String>>(config)
                .map_err(|_| CloudBridgeError::InvalidSignature)?
                .into_iter()
                .collect()
        } else {
            config
                .split(',')
                .map(|entry| {
                    let (id, key) = entry
                        .split_once('=')
                        .ok_or(CloudBridgeError::InvalidSignature)?;
                    Ok((id.trim().into(), key.trim().into()))
                })
                .collect::<Result<_, CloudBridgeError>>()?
        };

        for (id, key) in entries {
            let mut raw = [0; 32];
            if !valid_key_id(&id)
                || hex::decode_to_slice(key, &mut raw).is_err()
                || registry.0.insert(id, raw).is_some()
            {
                return Err(CloudBridgeError::InvalidSignature);
            }
        }
        Ok(registry)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CloudBridgeError {
    InvalidSignature,
    WrongSite,
    GrantExpired,
    AddonNotSubscribed(SaasAddon),
    StoreError(LocalStoreError),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSyncEnvelope {
    #[serde(default = "contract_version")]
    pub contract_version: u8,
    pub batch_id: String,
    pub site_id: Uuid,
    pub customer_id: String,
    pub cloud_endpoint: String,
    pub event_count: usize,
    pub payload_sha256: String,
    pub events: Vec<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayedOnlineOrder {
    #[serde(default = "contract_version")]
    pub contract_version: u8,
    pub external_order_id: String,
    #[serde(default)]
    pub idempotency_key: Option<String>,
    pub customer_name: String,
    pub fulfillment_mode: String,
    #[serde(default)]
    pub placed_at_unix: Option<u64>,
    pub items: Vec<RelayedOrderItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(from = "RelayedOrderItemInput", rename_all = "camelCase")]
pub struct RelayedOrderItem {
    pub menu_item_id: String,
    pub quantity: i64,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum RelayedOrderItemInput {
    #[serde(rename_all = "camelCase")]
    Named {
        menu_item_id: String,
        quantity: i64,
    },
    Legacy(String, i64),
}

impl From<RelayedOrderItemInput> for RelayedOrderItem {
    fn from(input: RelayedOrderItemInput) -> Self {
        let (menu_item_id, quantity) = match input {
            RelayedOrderItemInput::Named {
                menu_item_id,
                quantity,
            } => (menu_item_id, quantity),
            RelayedOrderItemInput::Legacy(id, quantity) => (id, quantity),
        };
        Self {
            menu_item_id,
            quantity,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuSnapshotItem {
    pub menu_item_id: String,
    pub name: String,
    pub price_cents: i64,
    pub station: String,
    pub available: bool,
    pub revision: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuSnapshotPayload {
    pub contract_version: u8,
    pub site_id: Uuid,
    pub snapshot_id: String,
    pub issued_at: u64,
    pub base_since: u64,
    pub items: Vec<MenuSnapshotItem>,
    pub removed_ids: Vec<String>,
    pub content_sha256: String,
}

impl MenuSnapshotPayload {
    pub fn verify(&self, site_id: Uuid) -> Result<(), LocalStoreError> {
        if self.site_id != site_id {
            return Err(LocalStoreError::Forbidden(
                "Menu snapshot belongs to another site",
            ));
        }
        if self.contract_version != 1
            || !valid_bridge_id(&self.snapshot_id)
            || self.issued_at <= self.base_since
            || self.issued_at > MAX_WIRE_INTEGER
        {
            return Err(LocalStoreError::InvalidInput(
                "Invalid menu snapshot metadata",
            ));
        }
        let mut ids = BTreeSet::new();
        for item in &self.items {
            if !valid_bridge_id(&item.menu_item_id)
                || !ids.insert(item.menu_item_id.as_str())
                || item.name.trim().is_empty()
                || item.station.trim().is_empty()
                || !(0..=MAX_WIRE_INTEGER as i64).contains(&item.price_cents)
                || item.revision == 0
                || item.revision > MAX_WIRE_INTEGER
            {
                return Err(LocalStoreError::InvalidInput(
                    "Invalid or duplicate menu snapshot item",
                ));
            }
        }
        for id in &self.removed_ids {
            if !valid_bridge_id(id) || !ids.insert(id.as_str()) {
                return Err(LocalStoreError::InvalidInput(
                    "Invalid or duplicate menu snapshot removal",
                ));
            }
        }
        let canonical_items =
            serde_json::to_vec(&self.items).map_err(|_| LocalStoreError::Storage)?;
        if hex::encode(Sha256::digest(canonical_items)) != self.content_sha256 {
            return Err(LocalStoreError::InvalidInput(
                "Menu snapshot checksum mismatch",
            ));
        }
        Ok(())
    }
}

const MAX_WIRE_INTEGER: u64 = (1 << 53) - 1;

pub(crate) fn valid_bridge_id(id: &str) -> bool {
    id.len() <= 128 && valid_key_id(id)
}

pub fn sign_entitlement_payload(
    payload: &SaasEntitlementPayload,
    signing_secret: &str,
) -> Result<String, CloudBridgeError> {
    let canonical = serde_json::to_vec(payload).map_err(|_| CloudBridgeError::InvalidSignature)?;
    let mut mac = Hmac::<Sha256>::new_from_slice(signing_secret.as_bytes())
        .map_err(|_| CloudBridgeError::InvalidSignature)?;
    mac.update(&canonical);
    Ok(hex::encode(mac.finalize().into_bytes()))
}

pub fn verify_signed_grant(
    grant: &SignedSaasGrant,
    expected_site_id: Uuid,
    signing_secret: &str,
    now_unix: u64,
) -> Result<(), CloudBridgeError> {
    if grant.contract_version != 1 || grant.key_id.is_some() || signing_secret.trim().is_empty() {
        return Err(CloudBridgeError::InvalidSignature);
    }
    let expected_sig = sign_entitlement_payload(&grant.payload, signing_secret)?;
    let mut provided_bytes = [0u8; 32];
    let mut expected_bytes = [0u8; 32];
    if hex::decode_to_slice(&grant.signature_hex, &mut provided_bytes).is_err()
        || hex::decode_to_slice(&expected_sig, &mut expected_bytes).is_err()
    {
        return Err(CloudBridgeError::InvalidSignature);
    }
    if !bool::from(provided_bytes.ct_eq(&expected_bytes)) {
        return Err(CloudBridgeError::InvalidSignature);
    }
    verify_grant_scope(&grant.payload, expected_site_id, now_unix)
}

pub fn verify_signed_grant_ed25519(
    grant: &SignedSaasGrant,
    expected_site_id: Uuid,
    registry: &Ed25519PublicKeyRegistry,
    now_unix: u64,
) -> Result<(), CloudBridgeError> {
    let key_id = grant
        .key_id
        .as_deref()
        .ok_or(CloudBridgeError::InvalidSignature)?;
    if grant.contract_version != 1 {
        return Err(CloudBridgeError::InvalidSignature);
    }
    let key = registry
        .0
        .get(key_id)
        .ok_or(CloudBridgeError::InvalidSignature)?;
    let canonical =
        serde_json::to_string(&grant.payload).map_err(|_| CloudBridgeError::InvalidSignature)?;
    let message = format!(
        "culinaryos:grant:v{}:{key_id}:{canonical}",
        grant.contract_version
    );
    let mut signature = [0; 64];
    hex::decode_to_slice(&grant.signature_hex, &mut signature)
        .map_err(|_| CloudBridgeError::InvalidSignature)?;
    ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519, key)
        .verify(message.as_bytes(), &signature)
        .map_err(|_| CloudBridgeError::InvalidSignature)?;
    verify_grant_scope(&grant.payload, expected_site_id, now_unix)
}

pub fn verify_signed_grant_dual(
    grant: &SignedSaasGrant,
    expected_site_id: Uuid,
    registry: &Ed25519PublicKeyRegistry,
    transition_secret: Option<&str>,
    now_unix: u64,
) -> Result<(), CloudBridgeError> {
    if grant.key_id.is_some() {
        return verify_signed_grant_ed25519(grant, expected_site_id, registry, now_unix);
    }
    let secret = transition_secret.ok_or(CloudBridgeError::InvalidSignature)?;
    verify_signed_grant(grant, expected_site_id, secret, now_unix)
}

fn verify_grant_scope(
    payload: &SaasEntitlementPayload,
    expected_site_id: Uuid,
    now_unix: u64,
) -> Result<(), CloudBridgeError> {
    if payload.site_id != expected_site_id {
        return Err(CloudBridgeError::WrongSite);
    }
    let final_deadline = payload
        .expires_at_unix
        .saturating_add(payload.offline_grace_seconds);
    if now_unix > final_deadline {
        return Err(CloudBridgeError::GrantExpired);
    }
    Ok(())
}

/// Manages the installed Rust application's connection to the CulinaryOS SaaS
/// server for cloud storage sync, online ordering relay, and paid add-ons.
/// Note: Local POS, KDS, cash drawer, and hardware printing ALWAYS remain active
/// locally even when disconnected from SaaS.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudBridge {
    active_grant: Option<SignedSaasGrant>,
}

impl CloudBridge {
    pub fn new() -> Self {
        Self { active_grant: None }
    }

    pub fn connect(
        &mut self,
        grant: SignedSaasGrant,
        expected_site_id: Uuid,
        signing_secret: &str,
        now_unix: u64,
    ) -> Result<&SaasEntitlementPayload, CloudBridgeError> {
        verify_signed_grant(&grant, expected_site_id, signing_secret, now_unix)?;
        self.active_grant = Some(grant);
        Ok(&self.active_grant.as_ref().expect("just set").payload)
    }

    pub fn connect_verified(
        &mut self,
        grant: SignedSaasGrant,
        expected_site_id: Uuid,
        registry: &Ed25519PublicKeyRegistry,
        transition_secret: Option<&str>,
        now_unix: u64,
    ) -> Result<&SaasEntitlementPayload, CloudBridgeError> {
        verify_signed_grant_dual(
            &grant,
            expected_site_id,
            registry,
            transition_secret,
            now_unix,
        )?;
        self.active_grant = Some(grant);
        Ok(&self.active_grant.as_ref().expect("just set").payload)
    }

    pub fn disconnect(&mut self) {
        self.active_grant = None;
    }

    pub fn is_connected(&self) -> bool {
        self.active_grant.is_some()
    }

    pub fn current_grant(&self) -> Option<&SaasEntitlementPayload> {
        self.active_grant.as_ref().map(|g| &g.payload)
    }

    pub fn require_addon(
        &self,
        addon: SaasAddon,
        now_unix: u64,
    ) -> Result<&SaasEntitlementPayload, CloudBridgeError> {
        let Some(grant) = &self.active_grant else {
            return Err(CloudBridgeError::AddonNotSubscribed(addon));
        };
        let deadline = grant
            .payload
            .expires_at_unix
            .saturating_add(grant.payload.offline_grace_seconds);
        if now_unix > deadline {
            return Err(CloudBridgeError::GrantExpired);
        }
        if !grant.payload.addons.contains(&addon) {
            return Err(CloudBridgeError::AddonNotSubscribed(addon));
        }
        Ok(&grant.payload)
    }

    /// Packages pending local database mutations into a verifiable batch for
    /// the CulinaryOS SaaS Cloud Storage & Backup service.
    pub fn prepare_storage_sync_batch(
        &self,
        store: &mut LocalStore,
        now_unix: u64,
    ) -> Result<CloudSyncEnvelope, CloudBridgeError> {
        let grant = self.require_addon(SaasAddon::CloudStorageSync, now_unix)?;
        let mut rnd = [0u8; 16];
        getrandom::fill(&mut rnd)
            .map_err(|_| CloudBridgeError::StoreError(LocalStoreError::Storage))?;
        let events = store
            .drain_sync_outbox()
            .map_err(CloudBridgeError::StoreError)?;
        let serialized =
            serde_json::to_vec(&events).map_err(|_| CloudBridgeError::InvalidSignature)?;
        let payload_sha256 = hex::encode(Sha256::digest(&serialized));
        Ok(CloudSyncEnvelope {
            contract_version: 1,
            batch_id: format!("sync-{}", hex::encode(rnd)),
            site_id: grant.site_id,
            customer_id: grant.customer_id.clone(),
            cloud_endpoint: grant.cloud_endpoint.clone(),
            event_count: events.len(),
            payload_sha256,
            events,
        })
    }

    /// Receives an online order from the CulinaryOS SaaS Online Ordering Bridge,
    /// reprices all items authoritatively against the installed local database,
    /// and dispatches tickets directly to the local KDS.
    pub fn ingest_relayed_online_order(
        &self,
        store: &mut LocalStore,
        relayed: RelayedOnlineOrder,
        now_unix: u64,
    ) -> Result<(RelayedOrderReceipt, bool), CloudBridgeError> {
        self.require_addon(SaasAddon::OnlineOrderingBridge, now_unix)?;
        store
            .ingest_relayed_order(relayed)
            .map_err(CloudBridgeError::StoreError)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEST_ONLY_HMAC_TRANSITION_SECRET: &str = "test-only-hmac-transition-secret";

    fn sample_grant(site_id: Uuid) -> SignedSaasGrant {
        let mut addons = BTreeSet::new();
        addons.insert(SaasAddon::CloudStorageSync);
        addons.insert(SaasAddon::OnlineOrderingBridge);
        addons.insert(SaasAddon::AiAutopilot);
        let payload = SaasEntitlementPayload {
            grant_id: "grant-001".to_string(),
            customer_id: "cust-northern-fixins".to_string(),
            site_id,
            plan_tier: "saas_pro".to_string(),
            addons,
            cloud_endpoint: "https://cloud.culinaryos.io".to_string(),
            issued_at_unix: 1_000,
            expires_at_unix: 2_000,
            offline_grace_seconds: 600,
        };
        let signature_hex =
            sign_entitlement_payload(&payload, TEST_ONLY_HMAC_TRANSITION_SECRET).unwrap();
        SignedSaasGrant {
            contract_version: 1,
            key_id: None,
            payload,
            signature_hex,
        }
    }

    #[test]
    fn ed25519_grant_matches_node_vector_and_rejects_downgrades() {
        let site_id = Uuid::from_u128(777);
        let legacy = sample_grant(site_id);
        let registry = Ed25519PublicKeyRegistry::parse(concat!(
            "test-vector=d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a,",
            "wrong=3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c"
        ))
        .unwrap();
        let grant = SignedSaasGrant {
            key_id: Some("test-vector".into()),
            signature_hex: concat!(
                "6714bcfd1c1081862d7bcae984e7d88d3f31ec3ba126ffbcd6e3aba4feefc2a7b7",
                "e0d500dbbc8aaa62dd3e6b89f45f8e58e4d6b71ecac881fb9f8b336ce66e02"
            )
            .into(),
            ..legacy.clone()
        };
        let transition = Some(TEST_ONLY_HMAC_TRANSITION_SECRET);
        assert_eq!(
            verify_signed_grant_dual(&grant, site_id, &registry, None, 2600),
            Ok(())
        );
        assert_eq!(
            verify_signed_grant_dual(&grant, site_id, &registry, transition, 2601),
            Err(CloudBridgeError::GrantExpired)
        );
        assert_eq!(
            verify_signed_grant_ed25519(&grant, Uuid::nil(), &registry, 1500),
            Err(CloudBridgeError::WrongSite)
        );
        assert_eq!(
            verify_signed_grant_dual(&legacy, site_id, &registry, None, 1500),
            Err(CloudBridgeError::InvalidSignature)
        );
        assert_eq!(
            verify_signed_grant_dual(&legacy, site_id, &registry, transition, 1500),
            Ok(())
        );

        let mut tampered = grant.clone();
        tampered.payload.plan_tier = "saas_enterprise".into();
        for invalid in [
            tampered,
            SignedSaasGrant {
                signature_hex: legacy.signature_hex,
                ..grant.clone()
            },
            SignedSaasGrant {
                signature_hex: "00".repeat(64),
                ..grant.clone()
            },
            SignedSaasGrant {
                key_id: Some("unknown".into()),
                ..grant.clone()
            },
            SignedSaasGrant {
                key_id: Some("wrong".into()),
                ..grant.clone()
            },
            SignedSaasGrant {
                key_id: None,
                ..grant.clone()
            },
            SignedSaasGrant {
                contract_version: 2,
                ..grant.clone()
            },
        ] {
            assert_eq!(
                verify_signed_grant_dual(&invalid, site_id, &registry, transition, 1500),
                Err(CloudBridgeError::InvalidSignature)
            );
        }

        let mut wire = serde_json::to_value(grant).unwrap();
        wire["keyId"] = serde_json::Value::Null;
        assert!(serde_json::from_value::<SignedSaasGrant>(wire).is_err());
    }

    #[test]
    fn installed_rust_app_verifies_saas_addons_syncs_storage_and_relays_online_orders() {
        let dir = tempfile::tempdir().unwrap();
        let site_id = Uuid::from_u128(777);
        let mut store = LocalStore::open_or_init(&dir.path().join("local.db"), site_id).unwrap();
        let mut bridge = CloudBridge::new();

        // Without SaaS connection, local POS works, but cloud sync requires the SaaS add-on
        store
            .create_order(
                Some("local-ord-1".to_string()),
                "Table 1".to_string(),
                vec![("item-margherita".to_string(), 1, 1, 1)],
            )
            .unwrap();
        assert_eq!(
            bridge
                .prepare_storage_sync_batch(&mut store, 1_500)
                .unwrap_err(),
            CloudBridgeError::AddonNotSubscribed(SaasAddon::CloudStorageSync)
        );

        // Connect installed Rust app to SaaS server using signed entitlement grant
        let grant = sample_grant(site_id);
        bridge
            .connect(grant, site_id, TEST_ONLY_HMAC_TRANSITION_SECRET, 1_500)
            .unwrap();
        assert!(bridge.is_connected());

        // Relay online order from SaaS bridge -> local store reprices & fires to KDS
        let (receipt, deduplicated) = bridge
            .ingest_relayed_online_order(
                &mut store,
                RelayedOnlineOrder {
                    contract_version: 1,
                    external_order_id: "web-901".to_string(),
                    idempotency_key: None,
                    placed_at_unix: None,
                    customer_name: "Nathaniel".to_string(),
                    fulfillment_mode: "pickup".to_string(),
                    items: vec![RelayedOrderItem {
                        menu_item_id: "item-ribeye".into(),
                        quantity: 1,
                    }],
                },
                1_500,
            )
            .unwrap();
        assert!(!deduplicated);
        assert_eq!(receipt.order.subtotal_cents, 4600);
        assert_eq!(receipt.tickets.len(), 1);
        assert_eq!(receipt.tickets[0].station, "grill");

        // Prepare cloud storage sync batch containing both the local order and online order
        let sync_batch = bridge
            .prepare_storage_sync_batch(&mut store, 1_500)
            .unwrap();
        assert_eq!(sync_batch.event_count, 2);
        assert_eq!(store.pending_outbox_len(), 0);

        // Offline grace window keeps add-ons working at t=2500 (expires 2000 + 600 grace = 2600)
        assert!(bridge.require_addon(SaasAddon::AiAutopilot, 2_500).is_ok());
        // Past grace window (t=2700), cloud add-on returns GrantExpired while local store still works
        assert_eq!(
            bridge.require_addon(SaasAddon::AiAutopilot, 2_700),
            Err(CloudBridgeError::GrantExpired)
        );
    }
}
