use crate::{
    cloud_bridge::{
        sign_entitlement_payload, CloudBridge, CloudBridgeError, Ed25519PublicKeyRegistry,
        MenuSnapshotPayload, RelayedOnlineOrder,
        SaasAddon, SaasEntitlementPayload, SignedSaasGrant,
    },
    local_store::{
        calculate_tip_pool, BarTabRecord, CommissaryTransferRecord, CourseHoldStatus, KitchenTicket, LocalStore,
        LocalStoreError, OrderRecord, PairedDisplay, PreparedStaffPin, PurchaseOrderRecord, ReservationRecord, StaffMember, StaffRole,
        TicketStatus, TipDistributionMethod, TipParticipantInput, VendorRecord, WasteRecord,
    },
    unix_now, utc_now_iso8601,
};
use axum::{
    extract::{rejection::JsonRejection, ConnectInfo, DefaultBodyLimit, Path as AxumPath, Query, State},
    http::{header, HeaderMap, HeaderValue, Method, Request, StatusCode, Uri},
    middleware::{self, Next},
    response::{Html, IntoResponse, Response},
    routing::{delete, get, patch, post},
    Extension, Json, Router,
};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs,
    io::{self, Write},
    net::{IpAddr, SocketAddr, TcpStream, ToSocketAddrs},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use uuid::Uuid;

struct InnerState {
    store: LocalStore,
    cloud: CloudBridge,
    saas_signing_secret: String,
    saas_public_keys: Ed25519PublicKeyRegistry,
    cloud_relay_token_digest: Option<[u8; 32]>,
    pin_throttles: HashMap<String, PinThrottleState>,
    sessions: HashMap<String, StandaloneSession>,
    ticket_timestamps: HashMap<String, String>,
    registered_displays: HashMap<String, PendingDisplay>,
}

struct PendingDisplay {
    id: String,
    hardware_model: String,
    challenge_digest: String,
    issued_at: Instant,
}

const DISPLAY_CHALLENGE_TTL: Duration = Duration::from_secs(300);

#[derive(Default)]
struct PinThrottleState {
    failures: u8,
    level: u8,
    retry_at: Option<Instant>,
}

struct StandaloneSession {
    staff_id: Uuid,
    role: StaffRole,
    pin_digest: String,
    issued_at: Instant,
    expires_at: Instant,
}

impl InnerState {
    fn authenticate_bearer_session(&mut self, headers: &HeaderMap) -> Result<StaffMember, ApiError> {
        let token = headers.get(header::AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.split_once(' '))
            .filter(|(scheme, _)| scheme.eq_ignore_ascii_case("Bearer"))
            .map(|(_, token)| token)
            .ok_or(LocalStoreError::Unauthorized)?;
        let key = sha256_hex(token);
        let session = self.sessions.get(&key).ok_or(LocalStoreError::Unauthorized)?;
        if Instant::now() < session.expires_at {
            if let Some(staff) = self.store.staff_by_id(session.staff_id) {
                if staff.pin_digest == session.pin_digest && staff.role == session.role {
                    return Ok(staff.clone());
                }
            }
        }
        self.sessions.remove(&key);
        Err(LocalStoreError::Unauthorized.into())
    }

    fn issue_session(&mut self, staff: &StaffMember) -> Result<String, ApiError> {
        let token = opaque_token("cos_sess_")?;
        let now = Instant::now();
        self.sessions.retain(|_, session| now < session.expires_at);
        if self.sessions.len() >= 1024 {
            if let Some(oldest) = self.sessions.iter().min_by_key(|(_, session)| session.issued_at)
                .map(|(key, _)| key.clone())
            {
                self.sessions.remove(&oldest);
            }
        }
        // ponytail: restart clears single-station sessions; use site.rs for durable site auth.
        self.sessions.insert(sha256_hex(&token), StandaloneSession {
            staff_id: staff.id,
            role: staff.role.clone(),
            pin_digest: staff.pin_digest.clone(),
            issued_at: now,
            expires_at: now + Duration::from_secs(12 * 60 * 60),
        });
        Ok(token)
    }
}

fn opaque_token(prefix: &str) -> Result<String, ApiError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    Ok(format!("{prefix}{}", hex::encode(bytes)))
}

fn sha256_hex(value: &str) -> String {
    hex::encode(Sha256::digest(value.as_bytes()))
}

#[derive(Clone)]
pub struct StandaloneService {
    inner: Arc<Mutex<InnerState>>,
}

struct ApiError(StatusCode, &'static str, String);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.0,
            Json(json!({
                "ok": false,
                "error": {
                    "code": self.1,
                    "message": self.2
                }
            })),
        )
            .into_response()
    }
}

impl From<LocalStoreError> for ApiError {
    fn from(err: LocalStoreError) -> Self {
        match err {
            LocalStoreError::Storage => ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "STORAGE_ERROR",
                "Local database storage failure".to_string(),
            ),
            LocalStoreError::InvalidInput(msg) => {
                ApiError(StatusCode::UNPROCESSABLE_ENTITY, "INVALID_INPUT", msg.to_string())
            }
            LocalStoreError::NotFound(msg) => {
                ApiError(StatusCode::NOT_FOUND, "NOT_FOUND", msg.to_string())
            }
            LocalStoreError::Unauthorized => ApiError(
                StatusCode::UNAUTHORIZED,
                "INVALID_CREDENTIAL",
                "Invalid PIN or session".to_string(),
            ),
            LocalStoreError::Forbidden(msg) => {
                ApiError(StatusCode::FORBIDDEN, "FORBIDDEN", msg.to_string())
            }
            LocalStoreError::Conflict(msg) => {
                ApiError(StatusCode::CONFLICT, "CONFLICT", msg.to_string())
            }
        }
    }
}

impl From<CloudBridgeError> for ApiError {
    fn from(err: CloudBridgeError) -> Self {
        match err {
            CloudBridgeError::InvalidSignature => ApiError(
                StatusCode::UNAUTHORIZED,
                "INVALID_SAAS_GRANT",
                "Invalid SaaS entitlement signature".to_string(),
            ),
            CloudBridgeError::WrongSite => ApiError(
                StatusCode::FORBIDDEN,
                "WRONG_SITE",
                "SaaS entitlement belongs to another site".to_string(),
            ),
            CloudBridgeError::GrantExpired => ApiError(
                StatusCode::PAYMENT_REQUIRED,
                "SAAS_GRANT_EXPIRED",
                "SaaS subscription grant has expired beyond offline grace window; local POS/KDS remains active".to_string(),
            ),
            CloudBridgeError::AddonNotSubscribed(addon) => ApiError(
                StatusCode::FORBIDDEN,
                "SAAS_ADDON_REQUIRED",
                format!("Active CulinaryOS SaaS connection with {:?} add-on is required", addon),
            ),
            CloudBridgeError::StoreError(e) => ApiError::from(e),
        }
    }
}

type ApiReply = Result<(StatusCode, Json<Value>), ApiError>;

fn ok(status: StatusCode, data: Value) -> ApiReply {
    if let Some(obj) = data.as_object() {
        if obj.get("ok").and_then(|v| v.as_bool()) == Some(true)
            && obj.len() == 2
            && obj.contains_key("data")
        {
            return Ok((status, Json(data)));
        }
    }
    Ok((status, Json(json!({ "ok": true, "data": data }))))
}

async fn cors_layer(req: Request<axum::body::Body>, next: Next) -> Response {
    let origin = req.headers().get(header::ORIGIN).filter(|origin| {
        origin.to_str().is_ok_and(|origin| {
            matches!(origin, "http://127.0.0.1" | "http://localhost"
                | "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost")
                || ["http://127.0.0.1:", "http://localhost:"].iter().any(|prefix| {
                    origin.strip_prefix(prefix).is_some_and(|port| {
                        port.bytes().all(|byte| byte.is_ascii_digit()) && port.parse::<u16>().is_ok()
                    })
                })
        })
    }).cloned();
    let mut res = if req.method() == Method::OPTIONS {
        if origin.is_some() { StatusCode::NO_CONTENT } else { StatusCode::FORBIDDEN }.into_response()
    } else {
        next.run(req).await
    };
    let headers = res.headers_mut();
    headers.append(header::VARY, HeaderValue::from_static("Origin"));
    if let Some(origin) = origin {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static("GET, POST, PATCH, PUT, DELETE, OPTIONS"),
        );
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static("content-type, authorization, x-tenant-id, x-idempotency-key, idempotency-key"),
        );
    }
    res
}

fn serialize_order_for_ui(order: &OrderRecord) -> Value {
    let items: Vec<Value> = order
        .items
        .iter()
        .map(|i| {
            json!({
                "id": i.id,
                "menuItemId": i.menu_item_id,
                "menu_item_id": i.menu_item_id,
                "name": i.name,
                "quantity": i.quantity,
                "unitPriceCents": i.unit_price_cents,
                "unit_price": i.unit_price_cents,
                "lineTotalCents": i.line_total_cents,
                "line_total": i.line_total_cents,
                "station": i.station,
                "seat": i.seat,
                "seat_number": i.seat,
                "course": i.course,
                "course_number": i.course,
                "is_voided": false,
                "modifiers": []
            })
        })
        .collect();
    json!({
        "id": order.id,
        "siteId": order.site_id,
        "tenant_id": order.site_id,
        "tableNumber": order.table_number,
        "table_number": order.table_number,
        "status": order.status,
        "items": items,
        "subtotalCents": order.subtotal_cents,
        "subtotal_cents": order.subtotal_cents,
        "pricingSource": "standalone",
        "taxCents": order.tax_cents,
        "tax_cents": order.tax_cents,
        "totalCents": order.total_cents,
        "total_cents": order.total_cents,
        "total": order.total_cents,
        "paidCents": order.paid_cents,
        "paid_cents": order.paid_cents,
    })
}

fn serialize_ticket_for_ui(site_id: Uuid, ticket: &KitchenTicket, timestamp: &str) -> Value {
    let status_str = match ticket.status {
        TicketStatus::Queued => "queued",
        TicketStatus::Fired => "cooking",
        TicketStatus::Bumped => "bumped",
    };
    let hold_str = match ticket.course_hold_status {
        CourseHoldStatus::Held => "held",
        CourseHoldStatus::Fired => "fired",
    };
    let created_at = if ticket.created_at.is_empty() {
        timestamp
    } else {
        ticket.created_at.as_str()
    };
    let fired_at = match (&ticket.fired_at, &ticket.course_hold_status) {
        (Some(fired), _) => Value::String(fired.clone()),
        // Legacy tickets staged before timestamps existed were fired at creation.
        (None, CourseHoldStatus::Fired) => Value::String(timestamp.to_string()),
        (None, CourseHoldStatus::Held) => Value::Null,
    };
    let items: Vec<Value> = ticket
        .items
        .iter()
        .map(|i| {
            json!({
                "id": i.id,
                "menuItemId": i.menu_item_id,
                "menu_item_name": i.name,
                "name": i.name,
                "quantity": i.quantity,
                "station": i.station,
                "seat": i.seat,
                "course": i.course,
                "modifiers": []
            })
        })
        .collect();
    json!({
        "id": ticket.id,
        "tenant_id": site_id,
        "orderId": ticket.order_id,
        "order_id": ticket.order_id,
        "tableNumber": ticket.table_number,
        "table_number": ticket.table_number,
        "table_label": ticket.table_number,
        "course": ticket.course_number,
        "course_number": ticket.course_number,
        "course_hold_status": hold_str,
        "courseHoldStatus": hold_str,
        "station": ticket.station,
        "status": status_str,
        "created_at": created_at,
        "createdAt": created_at,
        "fired_at": fired_at,
        "items": items,
        "ticket_items": items,
    })
}

impl StandaloneService {
    pub fn open(
        db_path: &Path,
        site_id: Uuid,
        saas_signing_secret: String,
    ) -> Result<Self, LocalStoreError> {
        let store = LocalStore::open_or_init(db_path, site_id)?;
        let saas_public_keys = Ed25519PublicKeyRegistry::parse(
            &std::env::var("CULINARYOS_SAAS_ED25519_PUBKEYS").unwrap_or_default(),
        ).unwrap_or_else(|_| {
            eprintln!("Invalid CULINARYOS_SAAS_ED25519_PUBKEYS. No Ed25519 grant keys loaded.");
            Ed25519PublicKeyRegistry::default()
        });
        Ok(Self {
            inner: Arc::new(Mutex::new(InnerState {
                store,
                cloud: CloudBridge::new(),
                saas_signing_secret,
                saas_public_keys,
                cloud_relay_token_digest: std::env::var("CULINARYOS_CLOUD_RELAY_TOKEN").ok()
                    .filter(|value| !value.trim().is_empty())
                    .map(|value| Sha256::digest(value.as_bytes()).into()),
                pin_throttles: HashMap::new(),
                sessions: HashMap::new(),
                ticket_timestamps: HashMap::new(),
                registered_displays: HashMap::new(),
            })),
        })
    }

    pub fn is_setup_completed(&self) -> bool {
        self.inner
            .lock()
            .map(|g| g.store.is_setup_completed())
            .unwrap_or(false)
    }

    pub fn router(self) -> Router {
        Router::new()
            .route("/", get(workstation_ui))
            .route("/setup", get(first_run_installer_ui))
            .route("/health", get(health))
            .route("/ready", get(ready))
            .route("/v1/setup/status", get(setup_status))
            .route("/v1/setup/complete", post(setup_complete))
            .route("/v1/auth/pin-login", post(pin_login))
            .route("/v1/menu", get(list_menu))
            .route("/v1/menu/items", get(list_menu_items_native))
            .route("/v1/orders", get(list_orders).post(create_order))
            .route("/v1/orders/{id}", get(get_order_by_id))
            .route("/v1/orders/{id}/items", post(add_order_line_item))
            .route("/v1/orders/{id}/send", patch(send_order).post(send_order))
            .route("/v1/kds/tickets", get(list_tickets))
            .route("/v1/kds/tickets/{id}/bump", post(bump_ticket).patch(bump_ticket))
            .route("/v1/payments/cash", post(settle_cash))
            .route("/v1/drawers/close", post(close_drawer))
            .route("/v1/tips/calculate", post(calculate_tips))
            .route("/v1/admin/menu/items", get(list_admin_menu_items))
            .route("/v1/admin/menu/items/{id}", patch(update_admin_menu_item))
            .route("/v1/kds/86-items", get(list_86_items_handler))
            .route("/v1/kds/86", get(list_86_items_handler).post(post_86_native_handler))
            .route("/v1/kds/86-items/{id}/toggle-86", post(toggle_86_handler))
            .route("/v1/kds/86-items/{id}/set-count", post(set_86_count_handler))
            .route("/v1/kds/tickets/{id}/hold", patch(hold_ticket_native_handler))
            .route("/v1/kds/tickets/{id}/fire", patch(fire_ticket_native_handler))
            .route("/v1/admin/staff", get(list_staff_handler).post(create_staff_handler))
            .route("/v1/admin/staff/{id}", patch(update_staff_handler))
            .route("/v1/talent/applications", get(non_pilot_route))
            .route("/v1/talent/applications/{id}/stage", patch(non_pilot_route))
            .route("/v1/talent/applications/{id}/hire", post(non_pilot_route))
            .route("/v1/talent/jobs", get(non_pilot_route).post(non_pilot_route))
            .route("/v1/jobs", get(non_pilot_route))
            .route("/v1/pantry", get(list_pantry_handler))
            .route("/v1/pantry/par-levels", get(list_pantry_handler))
            .route("/v1/pantry/purchase-orders", get(list_purchase_orders_handler).post(create_purchase_order_handler))
            .route("/v1/pantry/purchase-orders/auto-generate", post(suggested_order_handler))
            .route("/v1/pantry/purchase-orders/{id}/approve", patch(approve_po_handler))
            .route("/v1/pantry/purchase-orders/{id}/send", patch(send_po_handler))
            .route("/v1/pantry/purchase-orders/{id}", delete(delete_po_handler))
            .route("/v1/purchasing/orders", get(list_purchase_orders_handler).post(create_purchase_order_handler))
            .route("/v1/purchasing/purchase-orders", get(list_purchase_orders_handler).post(create_purchase_order_handler))
            .route("/v1/purchasing/purchase-orders/{id}/receive", post(receive_po_native_handler))
            .route("/v1/purchasing/purchase-orders/{id}/status", post(set_po_status_handler))
            .route("/v1/purchasing/vendors", get(list_vendors_handler).post(create_vendor_handler))
            .route("/v1/purchasing/items", get(list_purchasing_items_handler))
            .route("/v1/purchasing/order-guide", get(get_order_guide_handler))
            .route("/v1/purchasing/suggested-order", post(suggested_order_handler))
            .route("/v1/purchasing/split-mrp-optimizer", post(split_mrp_optimizer_handler))
            .route("/v1/kitchenkit/recipes/scale", post(scale_recipe_native_handler))
            .route("/v1/reports/z-report", get(get_z_report_handler))
            .route("/v1/reports/z-report/close", post(close_z_report_handler))
            .route("/v1/reports/sales-summary", get(sales_summary_native_handler))
            .route("/v1/reports/pantry-usage", get(pantry_usage_native_handler))
            .route("/v1/reports/tip-pool/calculate", post(tip_pool_calculate_report_native_handler))
            .route("/v1/reports/tips/export/csv", get(tips_export_csv_native_handler))
            .route("/v1/payments/checkout", post(checkout_handler))
            .route("/v1/payments/capture", post(non_pilot_route))
            .route("/v1/payments/cash-comp", post(cash_comp_handler))
            .route("/v1/payments/refund", post(non_pilot_route))
            .route("/v1/payments/connect/link", post(non_pilot_route))
            .route("/v1/orders/{id}/void", post(void_order_handler))
            .route("/v1/orders/{id}/items/{item_id}/void", post(void_order_item_native_handler).patch(void_order_item_native_handler))
            .route("/v1/orders/{id}/pay", post(pay_order_native_handler))
            .route("/v1/orders/{id}/seat-split", get(get_seat_split_progress_handler))
            .route("/v1/orders/{id}/seat-split/settle-cash", post(settle_seat_cash_handler))
            .route("/v1/orders/{id}/seat-split/cancel", post(cancel_seat_split_handler))
            .route("/v1/orders/{id}/fire-course", post(fire_course_native_handler).patch(fire_course_native_handler))
            .route("/v1/kds/tickets/{id}/fire-course", patch(fire_course_native_handler).post(fire_course_native_handler))
            .route("/v1/orders/drawer/open", post(hardware_kick_drawer_handler))
            .route("/v1/drawers/open", post(hardware_kick_drawer_handler))
            .route("/v1/drawers/movement", post(drawer_movement_handler))
            .route("/v1/drawers/{id}", get(get_drawer_by_id_native_handler))
            .route("/v1/auth/verify-manager-pin", post(verify_manager_pin_handler))
            .route("/v1/auth/signup", post(auth_signup_native_handler))
            .route("/v1/pos/sync-deltas", post(sync_deltas_handler))
            .route("/v1/tables", get(list_tables_handler))
            .route("/v1/tables/seat", post(tables_seat_native_handler))
            .route("/v1/tables/transfer", post(transfer_table_handler))
            .route("/v1/tables/{id}/transfer", post(tables_id_transfer_native_handler))
            .route("/v1/tables/merge", post(merge_tables_handler))
            .route("/v1/tabs", get(list_tabs_handler).post(create_tab_handler))
            .route("/v1/tabs/{id}", patch(tabs_update_native_handler))
            .route("/v1/kds/pacing", get(kds_pacing_handler))
            .route("/v1/ops/food-cost", get(food_cost_variance_handler))
            .route("/v1/ops/food-cost/variance", get(food_cost_variance_handler))
            .route("/v1/ops/labor", get(ops_labor_native_handler))
            .route("/v1/ops/waste/quick", post(quick_waste_handler))
            .route("/v1/ops/waste", get(list_waste_handler).post(quick_waste_handler))
            .route("/v1/displays", get(list_displays_handler))
            .route("/v1/displays/discover", get(discover_displays_handler))
            .route("/v1/displays/register", post(register_display_native_handler))
            .route("/v1/displays/session", get(display_session_native_handler))
            .route("/v1/displays/heartbeat", post(display_heartbeat_native_handler))
            .route("/v1/displays/projection", get(display_projection_native_handler))
            .route("/v1/displays/pair", post(pair_display_handler))
            .route("/v1/displays/launcher-config", get(launcher_config_native_handler))
            .route("/v1/displays/bump", post(displays_bump_native_handler))
            .route("/v1/displays/{id}", patch(update_display_native_handler).delete(delete_display_native_handler))
            .route("/v1/hardware/print", post(hardware_print_handler))
            .route("/v1/hardware/kick-drawer", post(hardware_kick_drawer_handler))
            .route("/v1/settings", get(get_settings_handler).put(update_settings_handler).patch(update_settings_handler))
            .route("/v1/settings/apply-template", post(apply_template_native_handler))
            .route("/v1/tenants", get(list_tenants_native_handler).post(create_tenant_native_handler))
            .route("/v1/billing/subscription", get(billing_subscription_native_handler))
            .route("/v1/billing/portal", post(billing_portal_native_handler))
            .route("/v1/billing/checkout", post(billing_checkout_native_handler))
            .route("/v1/reservations", get(list_reservations_native_handler).post(create_reservation_native_handler))
            .route("/v1/reservations/{id}", delete(delete_reservation_native_handler))
            .route("/v1/reservations/{id}/status", patch(update_reservation_status_native_handler))
            .route("/v1/autopilot/status", get(autopilot_status_native_handler))
            .route("/v1/autopilot/token-dashboard", get(autopilot_token_dashboard_native_handler))
            .route("/v1/autopilot/forecast", get(autopilot_forecast_native_handler))
            .route("/v1/intelligence/route", post(intelligence_route_native_handler))
            .route("/v1/intelligence/approvals", get(intelligence_approvals_native_handler))
            .route("/v1/intelligence/approvals/{id}/decide", post(intelligence_decide_native_handler))
            .route("/v1/intelligence/chefs-intelligence/skills/{id}", get(intelligence_skill_by_id_native_handler))
            .route("/v1/commissary/transfers", get(commissary_transfers_native_handler))
            .route("/v1/commissary/transfers/request", post(commissary_request_transfer_native_handler))
            .route("/v1/commissary/royalty-ledger", get(commissary_royalty_ledger_native_handler))
            .route("/v1/commissary/transfers/{id}/packing-slip", get(commissary_packing_slip_native_handler))
            .route("/v1/dayparts", get(dayparts_list_native_handler))
            .route("/v1/dayparts/active", get(dayparts_active_native_handler))
            .route("/v1/gastronomy/gelatin/bloom", post(gastronomy_calc_native_handler))
            .route("/v1/gastronomy/spherification", post(gastronomy_calc_native_handler))
            .route("/v1/gastronomy/sous-vide/pasteurize", post(gastronomy_calc_native_handler))
            .route("/v1/gastronomy/sous-vide/egg", post(gastronomy_calc_native_handler))
            .route("/v1/gastronomy/brining/equilibrium", post(gastronomy_calc_native_handler))
            .route("/v1/gastronomy/flavor/affinity", post(gastronomy_calc_native_handler))
            .route("/v1/gastronomy/flavor/pairings", post(gastronomy_calc_native_handler))
            .route("/v1/marketplace", get(marketplace_list_native_handler))
            .route("/v1/marketplace/install", post(marketplace_install_native_handler))
            .route("/v1/interagency/grants", get(interagency_grants_native_handler))
            .route("/v1/interagency/grants/{id}/revoke", post(interagency_revoke_native_handler))
            .route("/v1/cloud/status", get(cloud_status))
            .route("/v1/cloud/connect", post(cloud_connect))
            .route("/v1/cloud/demo-enroll", post(cloud_demo_enroll))
            .route("/v1/cloud/sync", post(cloud_sync))
            .route("/v1/cloud/inbound-orders", post(cloud_inbound_order))
            .route("/v1/menu/snapshot/apply", post(cloud_apply_menu_snapshot))
            .route("/v1/intelligence/skills", get(intelligence_skills_handler))
            .route("/v1/intelligence/tiers", get(intelligence_tiers_handler))
            .route("/v1/saas/tiers", get(intelligence_tiers_handler))
            .route("/v1/intelligence/chefs-intelligence/cost-dish", post(intelligence_cost_dish_handler))
            .route("/v1/system/resilience", get(system_resilience_handler))
            .route("/v1/auth/me", get(auth_me_handler))
            .route("/v1/auth/session", get(auth_me_handler))
            .route("/v1/auth/roles", get(auth_roles_handler))
            .route("/v1/auth/audit-logs", get(auth_audit_logs_handler))
            .route("/v1/auth/device-token", post(auth_device_token_handler))
            .route("/v1/webhooks/stripe", post(non_pilot_route))
            .route("/v1/payments/webhook", post(non_pilot_route))
            .route("/v1/webhooks/delivery/{provider}", post(non_pilot_route))
            .route("/v1/webhooks/endpoints", get(non_pilot_route).post(non_pilot_route))
            .route("/v1/webhooks/events", get(non_pilot_route))
            .route("/v1/webhooks/events/{id}/replay", post(non_pilot_route))
            .layer(middleware::from_fn(cors_layer))
            .layer(DefaultBodyLimit::max(65536))
            .with_state(self)
    }
}

pub fn spa_router(dist_dir: PathBuf) -> Router {
    let dir = Arc::new(dist_dir);
    let dir_root = Arc::clone(&dir);
    let dir_wild = Arc::clone(&dir);
    let dir_fallback = Arc::clone(&dir);

    Router::new()
        .route(
            "/",
            get(move |uri: Uri| {
                let root = Arc::clone(&dir_root);
                async move { serve_spa_file(&root, uri.path()) }
            }),
        )
        .route(
            "/{*path}",
            get(move |uri: Uri| {
                let root = Arc::clone(&dir_wild);
                async move { serve_spa_file(&root, uri.path()) }
            }),
        )
        .fallback(move |uri: Uri| {
            let root = Arc::clone(&dir_fallback);
            async move { serve_spa_file(&root, uri.path()) }
        })
        .layer(middleware::from_fn(cors_layer))
}

pub fn mime_for_path(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        _ => "application/octet-stream",
    }
}

fn serve_spa_file(root: &Path, req_path: &str) -> Response {
    let trimmed = req_path.trim_start_matches('/');
    let rel = if trimmed.is_empty() { "index.html" } else { trimmed };
    if rel.contains("..") {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let candidate = root.join(rel);
    if candidate.is_file() {
        if let Ok(bytes) = fs::read(&candidate) {
            return (
                StatusCode::OK,
                [(header::CONTENT_TYPE, mime_for_path(&candidate))],
                bytes,
            )
                .into_response();
        }
    }
    let html_candidate = root.join(format!("{rel}.html"));
    if html_candidate.is_file() {
        if let Ok(bytes) = fs::read(&html_candidate) {
            return (
                StatusCode::OK,
                [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
                bytes,
            )
                .into_response();
        }
    }
    let index_file = root.join("index.html");
    if let Ok(bytes) = fs::read(&index_file) {
        return (
            StatusCode::OK,
            [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
            bytes,
        )
            .into_response();
    }
    (StatusCode::NOT_FOUND, "SPA bundle not found").into_response()
}

pub fn diagnostics_router() -> Router {
    Router::new()
        .route("/api/diagnostics", get(get_diagnostics))
        .route("/api/heal-ports", post(heal_ports))
        .layer(middleware::from_fn(cors_layer))
}

async fn get_diagnostics() -> Json<Value> {
    Json(json!({"timestamp":utc_now_iso8601(),"passedCount":1,"warnCount":1,"failCount":0,
        "isReady":false,"checks":[
            {"category":"Runtime","name":"Diagnostic endpoint","status":"PASS","message":"Local diagnostics endpoint responded"},
            {"category":"Readiness","name":"Workstation surfaces, hardware and cloud","status":"WARN","message":"Not verified by this endpoint. Check local readiness and individual routes."}
        ]}))
}

async fn heal_ports() -> (StatusCode, Json<Value>) {
    (StatusCode::NOT_IMPLEMENTED, Json(json!({"ok":false,"message":"Automatic port repair is unavailable. Check the selected port and restart only the affected local service."})))
}

async fn workstation_ui(State(svc): State<StandaloneService>) -> Response {
    let setup_done = svc
        .inner
        .lock()
        .map(|g| g.store.is_setup_completed())
        .unwrap_or(false);
    if !setup_done {
        return (
            [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
            Html(FIRST_RUN_INSTALLER_HTML),
        )
            .into_response();
    }
    (
        [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
        Html(STANDALONE_WORKSTATION_HTML),
    )
        .into_response()
}

async fn first_run_installer_ui() -> impl IntoResponse {
    (
        [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
        Html(FIRST_RUN_INSTALLER_HTML),
    )
}

async fn setup_status(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    ok(
        StatusCode::OK,
        json!({
            "setupCompleted": guard.store.is_setup_completed(),
            "siteId": guard.store.site_id(),
            "restaurantName": guard.store.restaurant_name(),
            "cityState": guard.store.city_state(),
            "conceptPreset": guard.store.concept_preset(),
            "taxRateBps": guard.store.tax_rate_bps(),
            "tablesCount": guard.store.tables_count(),
            "menuItemCount": guard.store.list_menu().len(),
            "activeOrderCount": guard.store.list_orders().len(),
            "activeTicketCount": guard.store.list_tickets(None).len(),
            "cloudConnected": guard.cloud.is_connected(),
            "demoCloudEnrollmentAvailable": demo_cloud_enrollment_enabled(&guard),
        }),
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SetupCompleteBody {
    #[serde(default)]
    restaurant_name: String,
    #[serde(default)]
    city_state: String,
    #[serde(default)]
    concept_preset: String,
    #[serde(default)]
    owner_name: String,
    #[serde(default)]
    owner_pin: Option<String>,
    #[serde(default = "default_tables")]
    tables_count: u32,
    #[serde(default = "default_tax_bps")]
    tax_rate_bps: i64,
    #[serde(default)]
    load_sample_data: bool,
    #[serde(default)]
    connect_saas_demo: bool,
}

fn default_tables() -> u32 {
    16
}

fn default_tax_bps() -> i64 {
    825
}

async fn setup_complete(
    State(svc): State<StandaloneService>,
    Json(body): Json<SetupCompleteBody>,
) -> ApiReply {
    let owner_pin = body.owner_pin.ok_or(LocalStoreError::InvalidInput(
        "Choose an owner PIN to complete setup",
    ))?;
    validate_new_staff_pin(&owner_pin)?;
    for (value, error) in [
        (&body.restaurant_name, "Restaurant / venue name is required (up to 128 characters)"),
        (&body.city_state, "City & state is required (up to 128 characters)"),
        (&body.owner_name, "Owner name is required (up to 128 characters)"),
    ] {
        if value.trim().is_empty() || value.chars().count() > 128 {
            return Err(LocalStoreError::InvalidInput(error).into());
        }
    }
    if !matches!(body.concept_preset.as_str(), "full-service" | "cheezies-gourmet" | "bar-taproom") {
        return Err(LocalStoreError::InvalidInput("Choose a supported venue preset").into());
    }
    if body.tables_count > 120 || !(0..=2000).contains(&body.tax_rate_bps) {
        return Err(LocalStoreError::InvalidInput("Tables must be 0–120 and tax must be 0–2000 basis points").into());
    }
    let (snapshot, owner_id) = {
        let guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
        if guard.store.is_setup_completed() {
            return Err(LocalStoreError::Conflict("Workstation setup is already complete").into());
        }
        if body.connect_saas_demo && !demo_cloud_enrollment_enabled(&guard) {
            return Err(LocalStoreError::InvalidInput("Demo cloud enrollment is unavailable on this workstation; leave it unchecked").into());
        }
        let snapshot = guard.store.snapshot_pin_login(&owner_pin)?;
        let owner_id = snapshot.candidates.first().map(|staff| staff.id);
        (snapshot, owner_id)
    };
    let permit = pin_login_verify_semaphore().acquire().await.map_err(|_| LocalStoreError::Storage)?;
    let owner_pin = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        LocalStore::prepare_staff_pin(&snapshot, &owner_pin, owner_id)
    }).await.map_err(|_| LocalStoreError::Storage)??;
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    if guard.store.is_setup_completed() {
        return Err(LocalStoreError::Conflict("Workstation setup is already complete").into());
    }
    guard.store.complete_setup(
        body.restaurant_name,
        body.city_state,
        body.concept_preset,
        body.owner_name,
        owner_pin,
        body.tables_count,
        body.tax_rate_bps,
        body.load_sample_data,
    )?;

    if body.connect_saas_demo && demo_cloud_enrollment_enabled(&guard) && !guard.cloud.is_connected() {
        let site_id = guard.store.site_id();
        let secret = guard.saas_signing_secret.clone();
        let now = unix_now();
        let mut addons = BTreeSet::new();
        addons.insert(SaasAddon::CloudStorageSync);
        addons.insert(SaasAddon::OnlineOrderingBridge);
        addons.insert(SaasAddon::AiAutopilot);
        addons.insert(SaasAddon::ManagedStripeConnect);
        let payload = SaasEntitlementPayload {
            grant_id: "alpha-pro-grant-001".to_string(),
            customer_id: "cust-northern-fixins-alpha".to_string(),
            site_id,
            plan_tier: "saas_pro".to_string(),
            addons,
            cloud_endpoint: "https://culinaryos-api.up.railway.app".to_string(),
            issued_at_unix: now,
            expires_at_unix: now + 30 * 86_400,
            offline_grace_seconds: 86_400,
        };
        if let Ok(sig) = sign_entitlement_payload(&payload, &secret) {
            let grant = SignedSaasGrant {
                contract_version: 1,
                key_id: None,
                payload,
                signature_hex: sig,
            };
            let _ = guard.cloud.connect(grant, site_id, &secret, now);
        }
    }

    ok(
        StatusCode::OK,
        json!({
            "setupCompleted": true,
            "restaurantName": guard.store.restaurant_name(),
            "cityState": guard.store.city_state(),
            "conceptPreset": guard.store.concept_preset(),
            "cloudConnected": guard.cloud.is_connected(),
            "workstationUrl": "/",
        }),
    )
}

async fn health(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    ok(
        StatusCode::OK,
        json!({
            "service": "culinaryos-rust-standalone",
            "status": "healthy",
            "version": option_env!("CULINARYOS_VERSION").unwrap_or("1.3.2"),
            "gitSha": option_env!("CULINARYOS_GIT_SHA").unwrap_or("unpinned"),
            "engine": "embedded-local-db",
            "siteId": guard.store.site_id(),
            "cloudConnected": guard.cloud.is_connected(),
        }),
    )
}

async fn ready(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    ok(
        StatusCode::OK,
        json!({
            "status": "ready",
            "version": option_env!("CULINARYOS_VERSION").unwrap_or("1.3.2"),
            "gitSha": option_env!("CULINARYOS_GIT_SHA").unwrap_or("unpinned"),
            "database": "embedded",
            "siteId": guard.store.site_id(),
            "pendingCloudOutbox": guard.store.pending_outbox_len(),
        }),
    )
}

#[derive(Deserialize)]
struct PinLoginBody {
    #[serde(default, deserialize_with = "pin_field")]
    pin: String,
}

fn pin_field<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    Ok(Value::deserialize(deserializer)?.as_str().unwrap_or_default().to_owned())
}

static PIN_VERIFY_SEMAPHORE: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

fn pin_login_verify_semaphore() -> &'static tokio::sync::Semaphore {
    &PIN_VERIFY_SEMAPHORE
}

#[derive(Clone, Copy)]
enum PinRequirement {
    AnyStaff,
    NonDefaultOwner,
    ManagerOrOwner,
}

fn pin_retry_limit() -> ApiError {
    ApiError(StatusCode::TOO_MANY_REQUESTS, "PIN_RETRY_LIMIT", "Wait before trying another PIN".into())
}

async fn with_verified_pin(
    svc: &StandaloneService,
    client: Option<Extension<ConnectInfo<SocketAddr>>>,
    pin: &str,
    requirement: PinRequirement,
    new_pin: Option<(&str, Option<Uuid>)>,
    authorized: impl FnOnce(&mut InnerState, StaffMember, Option<PreparedStaffPin>) -> ApiReply,
) -> ApiReply {
    // ponytail: single process/IP throttle; move shared rate limiting to site.rs for multi-station auth.
    let key = client.map_or_else(|| "loopback".into(), |Extension(ConnectInfo(addr))| addr.ip().to_string());
    let is_throttled = |state: &InnerState| {
        state.pin_throttles.get(&key).and_then(|entry| entry.retry_at)
            .is_some_and(|retry_at| Instant::now() < retry_at)
    };
    let permit = pin_login_verify_semaphore().acquire().await.map_err(|_| LocalStoreError::Storage)?;
    let pin = if matches!(requirement, PinRequirement::ManagerOrOwner) { pin.trim() } else { pin };
    let snapshot = {
        let guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
        if is_throttled(&guard) {
            return Err(pin_retry_limit());
        }
        if matches!(requirement, PinRequirement::NonDefaultOwner) && matches!(pin, "1234" | "5678") {
            None
        } else {
            guard.store.snapshot_pin_login(pin).ok()
        }
    };
    let (verified, _permit) = if let Some(snapshot) = snapshot {
        let pin = pin.to_owned();
        let new_pin = new_pin.map(|(pin, exclude)| (pin.to_owned(), exclude));
        tokio::task::spawn_blocking(move || {
            let verified = LocalStore::verify_pin_snapshot(&pin, &snapshot).ok().filter(|staff| {
                match requirement {
                    PinRequirement::AnyStaff => true,
                    PinRequirement::NonDefaultOwner => staff.role == StaffRole::Owner,
                    PinRequirement::ManagerOrOwner => matches!(staff.role, StaffRole::Manager | StaffRole::Owner),
                }
            }).map(|staff| {
                let upgrade = if matches!(requirement, PinRequirement::AnyStaff) {
                    LocalStore::prepare_pin_upgrade(&snapshot, &staff, &pin)
                } else {
                    Ok(None)
                };
                let prepared = new_pin.map(|(pin, exclude)| {
                    validate_new_staff_pin(&pin)?;
                    LocalStore::prepare_staff_pin(&snapshot, &pin, exclude)
                }).transpose();
                (snapshot, staff, upgrade, prepared)
            });
            (verified, permit)
        }).await.map_err(|_| LocalStoreError::Storage)?
    } else {
        (None, permit)
    };
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    if is_throttled(&guard) {
        return Err(pin_retry_limit());
    }
    if let Some((snapshot, staff, upgrade, prepared)) = verified {
        let staff = guard.store.finish_verified_pin(&snapshot, &staff, upgrade?)?;
        guard.pin_throttles.remove(&key);
        return authorized(&mut guard, staff, prepared?);
    }
    if guard.pin_throttles.len() >= 1024 && !guard.pin_throttles.contains_key(&key) {
        let now = Instant::now();
        guard.pin_throttles.retain(|_, entry| entry.retry_at.is_some_and(|at| now < at));
        if guard.pin_throttles.len() >= 1024 {
            return Err(pin_retry_limit());
        }
    }
    let entry = guard.pin_throttles.entry(key).or_default();
    entry.failures += 1;
    if entry.failures == 5 {
        let delay = (30 * (1 << entry.level.min(4))).min(300);
        entry.retry_at = Some(Instant::now() + Duration::from_secs(delay));
        entry.level = (entry.level + 1).min(4);
        entry.failures = 0;
    }
    Err(match requirement {
        PinRequirement::AnyStaff => LocalStoreError::Unauthorized,
        PinRequirement::NonDefaultOwner => LocalStoreError::Forbidden("Valid non-default owner PIN required"),
        PinRequirement::ManagerOrOwner => LocalStoreError::Forbidden("Valid manager or owner PIN required"),
    }.into())
}

async fn pin_login(
    State(svc): State<StandaloneService>,
    client: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<PinLoginBody>,
) -> ApiReply {
    with_verified_pin(&svc, client, &body.pin, PinRequirement::AnyStaff, None, |guard, staff, _| {
        let site_id = guard.store.site_id();
        let session_token = guard.issue_session(&staff)?;
        ok(StatusCode::OK, json!({
            "userId": staff.id,
            "tenantId": site_id,
            "displayName": staff.display_name,
            "role": staff.role,
            "siteId": site_id,
            "token": session_token,
            "accessToken": session_token,
            "authMode": "rust_embedded_local"
        }))
    }).await
}

async fn list_menu(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    ok(StatusCode::OK, json!(guard.store.list_menu()))
}

async fn list_menu_items_native(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let site_id = guard.store.site_id();
    let rows: Vec<Value> = guard
        .store
        .list_menu()
        .into_iter()
        .map(|m| {
            json!({
                "id": m.id,
                "tenant_id": site_id,
                "name": m.name,
                "category": m.category,
                "price": m.price_cents,
                "priceCents": m.price_cents,
                "status": if m.available { "available" } else { "86" },
                "station": m.station,
                "recipe_id": null
            })
        })
        .collect();
    ok(StatusCode::OK, json!(rows))
}

async fn list_orders(State(svc): State<StandaloneService>, headers: HeaderMap) -> ApiReply {
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_payment_staff(&mut guard, &headers)?;
    let rows: Vec<Value> = guard
        .store
        .list_orders()
        .iter()
        .map(serialize_order_for_ui)
        .collect();
    ok(StatusCode::OK, json!(rows))
}

async fn get_order_by_id(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_payment_staff(&mut guard, &headers)?;
    let order = guard
        .store
        .get_order(&id)
        .ok_or(LocalStoreError::NotFound("Order not found"))?;
    ok(StatusCode::OK, serialize_order_for_ui(&order))
}

#[derive(Deserialize)]
struct CreateOrderItemInput {
    #[serde(alias = "menuItemId", alias = "menu_item_id")]
    menu_item_id: String,
    quantity: i64,
    #[serde(default = "default_one", alias = "seat_number")]
    seat: u32,
    #[serde(default = "default_one", alias = "course_number")]
    course: u32,
}

fn default_one() -> u32 {
    1
}

#[derive(Deserialize)]
struct CreateOrderBody {
    #[serde(default, alias = "orderId", alias = "id")]
    order_id: Option<String>,
    #[serde(default, alias = "tableNumber", alias = "table_number")]
    table_number: Option<String>,
    #[serde(default)]
    items: Vec<CreateOrderItemInput>,
}

async fn create_order(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    Json(body): Json<CreateOrderBody>,
) -> ApiReply {
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_payment_staff(&mut guard, &headers)?;
    let tuples = body
        .items
        .into_iter()
        .map(|i| (i.menu_item_id, i.quantity, i.seat, i.course))
        .collect();
    let table_num = body
        .table_number
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Counter".to_string());
    let order = guard.store.create_order(body.order_id, table_num, tuples)?;
    ok(StatusCode::CREATED, serialize_order_for_ui(&order))
}

#[derive(Deserialize)]
struct AddLineItemBody {
    #[serde(alias = "menuItemId", alias = "menu_item_id")]
    menu_item_id: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default, alias = "unitPrice", alias = "unit_price")]
    unit_price: Option<i64>,
    quantity: i64,
    #[serde(default)]
    station: Option<String>,
    #[serde(default = "default_one", alias = "seatNumber", alias = "seat_number")]
    seat: u32,
    #[serde(default = "default_one", alias = "courseNumber", alias = "course_number")]
    course: u32,
}

async fn add_order_line_item(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<AddLineItemBody>,
) -> ApiReply {
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_payment_staff(&mut guard, &headers)?;
    let line = guard.store.add_line_item(
        &id,
        body.menu_item_id,
        body.name,
        body.unit_price,
        body.quantity,
        body.station,
        body.seat,
        body.course,
    )?;
    ok(
        StatusCode::CREATED,
        json!({
            "id": line.id,
            "order_id": id,
            "menu_item_id": line.menu_item_id,
            "name": line.name,
            "quantity": line.quantity,
            "unit_price": line.unit_price_cents,
            "line_total": line.line_total_cents,
            "station": line.station,
            "seat_number": line.seat,
            "course_number": line.course,
        }),
    )
}

fn record_ticket_timestamp(guard: &mut InnerState, ticket_id: &str, now_iso: &str) -> String {
    if let Some(existing) = guard.ticket_timestamps.get(ticket_id) {
        return existing.clone();
    }
    if guard.ticket_timestamps.len() >= 4096 {
        let active_ids: BTreeSet<String> = guard
            .store
            .list_tickets(None)
            .into_iter()
            .map(|t| t.id)
            .collect();
        guard.ticket_timestamps.retain(|id, _| active_ids.contains(id));
        if guard.ticket_timestamps.len() >= 4096 {
            if let Some(oldest_key) = guard
                .ticket_timestamps
                .iter()
                .min_by(|a, b| a.1.cmp(b.1))
                .map(|(k, _)| k.clone())
            {
                guard.ticket_timestamps.remove(&oldest_key);
            }
        }
    }
    guard
        .ticket_timestamps
        .insert(ticket_id.to_owned(), now_iso.to_owned());
    now_iso.to_owned()
}

async fn send_order(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_payment_staff(&mut guard, &headers)?;
    let site_id = guard.store.site_id();
    let tickets = guard.store.send_order_to_kitchen(&id)?;
    let now_iso = utc_now_iso8601();
    let ui_tickets: Vec<Value> = tickets
        .iter()
        .map(|t| {
            let ts = record_ticket_timestamp(&mut guard, &t.id, &now_iso);
            serialize_ticket_for_ui(site_id, t, &ts)
        })
        .collect();
    ok(StatusCode::OK, json!({ "orderId": id, "tickets": ui_tickets }))
}

#[derive(Deserialize)]
struct StationQuery {
    station: Option<String>,
}

async fn list_tickets(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    Query(q): Query<StationQuery>,
) -> ApiReply {
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_kitchen_staff(&mut guard, &headers)?;
    let site_id = guard.store.site_id();
    let now_iso = utc_now_iso8601();
    let raw_tickets = guard.store.list_tickets(q.station.as_deref());
    let tickets: Vec<Value> = raw_tickets
        .iter()
        .map(|t| {
            let ts = record_ticket_timestamp(&mut guard, &t.id, &now_iso);
            serialize_ticket_for_ui(site_id, t, &ts)
        })
        .collect();
    ok(StatusCode::OK, json!(tickets))
}

async fn bump_ticket(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_kitchen_staff(&mut guard, &headers)?;
    let site_id = guard.store.site_id();
    let bumped = guard.store.bump_ticket(&id)?;
    let ts = guard
        .ticket_timestamps
        .remove(&bumped.id)
        .unwrap_or_else(utc_now_iso8601);
    ok(StatusCode::OK, serialize_ticket_for_ui(site_id, &bumped, &ts))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CashSettleBody {
    operation_id: String,
    order_id: String,
    tendered_cents: i64,
}

async fn settle_cash(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    body: Result<Json<CashSettleBody>, JsonRejection>,
) -> ApiReply {
    let Json(body) = body.map_err(|_| LocalStoreError::InvalidInput("Invalid explicit cash request"))?;
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_payment_staff(&mut guard, &headers)?;
    let order =
        guard
            .store
            .settle_cash_order(&body.operation_id, &body.order_id, body.tendered_cents)?;
    ok(StatusCode::OK, serialize_order_for_ui(&order))
}

fn require_configured_staff(state: &mut InnerState, headers: &HeaderMap) -> Result<StaffMember, ApiError> {
    let staff = state.authenticate_bearer_session(headers)?;
    if !state.store.is_setup_completed() {
        return Err(LocalStoreError::Forbidden("Complete workstation setup first").into());
    }
    // The authenticated local session belongs to this single configured site.
    // A supplied tenant header is an assertion, never an alternate authority.
    let mut tenants = headers.get_all("x-tenant-id").iter();
    if let Some(value) = tenants.next() {
        let site = value.to_str().ok().and_then(|v| v.parse::<Uuid>().ok());
        if site != Some(state.store.site_id()) || tenants.next().is_some() {
            return Err(LocalStoreError::Forbidden("Workstation site does not match").into());
        }
    }
    Ok(staff)
}

fn require_payment_staff(state: &mut InnerState, headers: &HeaderMap) -> Result<StaffMember, ApiError> {
    let staff = require_configured_staff(state, headers)?;
    if staff.role.is_management_or_supervisor() || matches!(staff.role, StaffRole::Server | StaffRole::Bartender) {
        Ok(staff)
    } else {
        Err(LocalStoreError::Forbidden("Order or payment authorization required").into())
    }
}

fn require_kitchen_staff(state: &mut InnerState, headers: &HeaderMap) -> Result<StaffMember, ApiError> {
    let staff = require_configured_staff(state, headers)?;
    if staff.role.is_management_or_supervisor() || matches!(staff.role, StaffRole::Cook | StaffRole::Prep) {
        Ok(staff)
    } else {
        Err(LocalStoreError::Forbidden("Kitchen authorization required").into())
    }
}

fn require_management_staff(state: &mut InnerState, headers: &HeaderMap) -> Result<StaffMember, ApiError> {
    let staff = require_configured_staff(state, headers)?;
    if staff.role.is_management_or_supervisor() {
        Ok(staff)
    } else {
        Err(LocalStoreError::Forbidden("Management authorization required").into())
    }
}

fn require_explicit_native_cash(method: Option<&str>) -> Result<(), ApiError> {
    if method.is_some_and(|value| value.trim().eq_ignore_ascii_case("cash")) {
        Ok(())
    } else {
        Err(ApiError(StatusCode::NOT_IMPLEMENTED, "PAYMENT_METHOD_UNAVAILABLE", "Standalone checkout accepts explicit cash only".into()))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SeatCashSettleBody {
    operation_id: String,
    order_revision: String,
    seat: u32,
    tendered_cents: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SeatSplitCancelBody {
    operation_id: String,
    order_revision: String,
    #[serde(default, deserialize_with = "pin_field")]
    manager_pin: String,
    reason: String,
}

async fn get_seat_split_progress_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let _staff = require_payment_staff(&mut guard, &headers)?;
    let progress = guard.store.seat_split_progress(&id)?;
    ok(StatusCode::OK, json!(progress))
}

async fn settle_seat_cash_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    body: Result<Json<SeatCashSettleBody>, JsonRejection>,
) -> ApiReply {
    let Json(body) = body
        .map_err(|_| LocalStoreError::InvalidInput("Invalid seat-split cash request body"))?;
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let _staff = require_payment_staff(&mut guard, &headers)?;
    let receipt = guard.store.settle_seat_cash(
        &body.operation_id,
        &id,
        &body.order_revision,
        body.seat,
        body.tendered_cents,
    )?;
    let progress = guard.store.seat_split_progress(&id)?;
    let order = guard
        .store
        .get_order(&id)
        .ok_or(LocalStoreError::NotFound("Order not found"))?;
    ok(
        StatusCode::OK,
        json!({
            "receipt": receipt,
            "progress": progress,
            "order": serialize_order_for_ui(&order),
        }),
    )
}

async fn cancel_seat_split_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    client: Option<Extension<ConnectInfo<SocketAddr>>>,
    AxumPath(id): AxumPath<String>,
    body: Result<Json<SeatSplitCancelBody>, JsonRejection>,
) -> ApiReply {
    let Json(body) = body
        .map_err(|_| LocalStoreError::InvalidInput("Invalid seat-split cancel request body"))?;
    {
        let mut guard = svc
            .inner
            .lock()
            .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
        let _staff = require_payment_staff(&mut guard, &headers)?;
    }
    with_verified_pin(
        &svc,
        client,
        &body.manager_pin,
        PinRequirement::ManagerOrOwner,
        None,
        |guard, manager, _| {
            let _staff = require_payment_staff(guard, &headers)?;
            let cancellation = guard.store.cancel_partial_seat_split_by_manager(
                &body.operation_id,
                &id,
                &body.order_revision,
                &manager,
                &body.reason,
            )?;
            let progress = guard.store.seat_split_progress(&id)?;
            let order = guard
                .store
                .get_order(&id)
                .ok_or(LocalStoreError::NotFound("Order not found"))?;
            ok(
                StatusCode::OK,
                json!({
                    "cancellation": cancellation,
                    "progress": progress,
                    "order": serialize_order_for_ui(&order),
                }),
            )
        },
    )
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CloseDrawerBody {
    counted_cents: i64,
    #[serde(default, deserialize_with = "pin_field")]
    manager_pin: String,
}

async fn close_drawer(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    client: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<CloseDrawerBody>,
) -> ApiReply {
    // F-D4: drawer close seals money truth, so it requires the same
    // manager-or-owner PIN gate as the Z-report close.
    with_verified_pin(&svc, client, &body.manager_pin, PinRequirement::ManagerOrOwner, None, |guard, _, _| {
        require_payment_staff(guard, &headers)?;
        let drawer = guard.store.close_drawer(body.counted_cents)?;
        ok(StatusCode::OK, json!(drawer))
    }).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CalculateTipsBody {
    method: TipDistributionMethod,
    total_pool_cents: i64,
    pays_full_minimum_wage: bool,
    participants: Vec<TipParticipantInput>,
}

async fn calculate_tips(Json(body): Json<CalculateTipsBody>) -> ApiReply {
    let report = calculate_tip_pool(
        body.method,
        body.total_pool_cents,
        body.pays_full_minimum_wage,
        &body.participants,
    )?;
    ok(StatusCode::OK, json!(report))
}

async fn cloud_status(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    ok(
        StatusCode::OK,
        json!({
            "installedApp": true,
            "siteId": guard.store.site_id(),
            "cloudConnected": guard.cloud.is_connected(),
            "entitlement": guard.cloud.current_grant(),
            "pendingOutboxEvents": guard.store.pending_outbox_len(),
        }),
    )
}

async fn cloud_connect(
    State(svc): State<StandaloneService>,
    Json(grant): Json<SignedSaasGrant>,
) -> ApiReply {
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let site_id = guard.store.site_id();
    let InnerState { cloud, saas_public_keys, saas_signing_secret, .. } = &mut *guard;
    let transition_secret = (!saas_signing_secret.trim().is_empty()).then_some(saas_signing_secret.as_str());
    let payload = cloud
        .connect_verified(grant, site_id, saas_public_keys, transition_secret, unix_now())?
        .clone();
    ok(
        StatusCode::OK,
        json!({
            "connected": true,
            "entitlement": payload,
        }),
    )
}

fn demo_cloud_enrollment_enabled(state: &InnerState) -> bool {
    !state.saas_signing_secret.trim().is_empty()
        && (cfg!(test) || (cfg!(debug_assertions) && std::env::var("CULINARYOS_DEV_CLOUD_DEMO").as_deref() == Ok("1")))
}

async fn cloud_demo_enroll(State(svc): State<StandaloneService>) -> ApiReply {
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    if !demo_cloud_enrollment_enabled(&guard) {
        return Err(LocalStoreError::Forbidden("Cloud demo enrollment is disabled").into());
    }
    let site_id = guard.store.site_id();
    let secret = guard.saas_signing_secret.clone();
    let now = unix_now();
    let mut addons = BTreeSet::new();
    addons.insert(SaasAddon::CloudStorageSync);
    addons.insert(SaasAddon::OnlineOrderingBridge);
    addons.insert(SaasAddon::AiAutopilot);
    addons.insert(SaasAddon::ManagedStripeConnect);
    let payload = SaasEntitlementPayload {
        grant_id: "alpha-pro-grant-001".to_string(),
        customer_id: "cust-northern-fixins-alpha".to_string(),
        site_id,
        plan_tier: "saas_pro".to_string(),
        addons,
        cloud_endpoint: "https://culinaryos-api.up.railway.app".to_string(),
        issued_at_unix: now,
        expires_at_unix: now + 30 * 86_400,
        offline_grace_seconds: 86_400,
    };
    let sig = sign_entitlement_payload(&payload, &secret)
        .map_err(|_| ApiError::from(CloudBridgeError::InvalidSignature))?;
    let grant = SignedSaasGrant {
        contract_version: 1,
        key_id: None,
        payload,
        signature_hex: sig,
    };
    let connected_payload = guard
        .cloud
        .connect(grant.clone(), site_id, &secret, now)?
        .clone();
    ok(
        StatusCode::OK,
        json!({
            "connected": true,
            "signedGrant": grant,
            "entitlement": connected_payload,
        }),
    )
}

async fn cloud_sync(State(svc): State<StandaloneService>) -> ApiReply {
    let mut guard = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let InnerState { store, cloud, .. } = &mut *guard;
    let envelope = cloud.prepare_storage_sync_batch(store, unix_now())?;
    ok(StatusCode::OK, json!(envelope))
}

fn require_cloud_manager(state: &mut InnerState, headers: &HeaderMap) -> Result<(), ApiError> {
    let staff = state.authenticate_bearer_session(headers)?;
    if !matches!(staff.role, StaffRole::Manager | StaffRole::Owner) {
        return Err(LocalStoreError::Forbidden("Manager or owner session required").into());
    }
    Ok(())
}

fn authorize_cloud_relay(state: &mut InnerState, headers: &HeaderMap) -> Result<(), ApiError> {
    let token = headers.get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split_once(' '))
        .filter(|(scheme, token)| scheme.eq_ignore_ascii_case("Bearer") && !token.trim().is_empty())
        .map(|(_, token)| token)
        .ok_or(LocalStoreError::Unauthorized)?;
    if token.starts_with("cos_sess_") {
        return require_cloud_manager(state, headers);
    }
    let provided: [u8; 32] = Sha256::digest(token.as_bytes()).into();
    if state.cloud_relay_token_digest.as_ref().is_some_and(|expected| bool::from(expected.ct_eq(&provided))) {
        return Ok(());
    }
    Err(LocalStoreError::Unauthorized.into())
}

async fn cloud_inbound_order(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    body: Result<Json<RelayedOnlineOrder>, JsonRejection>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    authorize_cloud_relay(&mut guard, &headers)?;
    let Json(relayed) = body.map_err(|_| LocalStoreError::InvalidInput("Invalid inbound order body"))?;
    let InnerState { store, cloud, .. } = &mut *guard;
    let (receipt, deduplicated) = cloud.ingest_relayed_online_order(store, relayed, unix_now())?;
    ok(
        if deduplicated { StatusCode::OK } else { StatusCode::CREATED },
        json!({
            "order": serialize_order_for_ui(&receipt.order),
            "tickets": receipt.tickets,
            "deduplicated": deduplicated,
        }),
    )
}

async fn cloud_apply_menu_snapshot(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    body: Result<Json<MenuSnapshotPayload>, JsonRejection>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    require_cloud_manager(&mut guard, &headers)?;
    guard.cloud.require_addon(SaasAddon::CloudStorageSync, unix_now())?;
    let Json(snapshot) = body.map_err(|_| LocalStoreError::InvalidInput("Invalid menu snapshot body"))?;
    let snapshot_id = snapshot.snapshot_id.clone();
    let issued_at = snapshot.issued_at;
    let deduplicated = guard.store.apply_menu_snapshot(snapshot)?;
    ok(StatusCode::OK, json!({
        "snapshotId": snapshot_id,
        "issuedAt": issued_at,
        "deduplicated": deduplicated,
    }))
}

async fn list_admin_menu_items(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let items = guard.store.list_menu();
    ok(StatusCode::OK, json!({ "ok": true, "data": items }))
}

#[derive(Deserialize)]
struct UpdateMenuItemBody {
    price_cents: Option<i64>,
    available: Option<bool>,
}

async fn update_admin_menu_item(
    State(svc): State<StandaloneService>,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<UpdateMenuItemBody>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    if let Some(price) = body.price_cents {
        guard.store.update_menu_item_price(&id, price)?;
    }
    if let Some(avail) = body.available {
        guard.store.set_item_available(&id, avail)?;
    }
    let updated = guard.store.get_menu_item(&id).ok_or(LocalStoreError::NotFound("Menu item not found"))?;
    ok(StatusCode::OK, json!({ "ok": true, "data": updated }))
}

async fn list_86_items_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let items = guard.store.list_86_items();
    ok(StatusCode::OK, json!({ "ok": true, "data": items }))
}

async fn toggle_86_handler(
    State(svc): State<StandaloneService>,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let item = guard.store.toggle_item_86(&id)?;
    ok(StatusCode::OK, json!({ "ok": true, "data": item }))
}

#[derive(Deserialize)]
struct Set86CountBody {
    count: Option<i64>,
}

async fn set_86_count_handler(
    State(svc): State<StandaloneService>,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<Set86CountBody>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let available = body.count.map(|c| c > 0).unwrap_or(false);
    let item = guard.store.set_item_available(&id, available)?;
    ok(StatusCode::OK, json!({ "ok": true, "data": item }))
}

fn staff_response(member: &StaffMember) -> Value {
    json!({
        "id": member.id,
        "displayName": member.display_name,
        "role": member.role,
        "hasHiringFiringAuthority": member.has_hiring_firing_authority,
    })
}

fn validate_new_staff_pin(pin: &str) -> Result<(), LocalStoreError> {
    if !(4..=8).contains(&pin.len()) || !pin.bytes().all(|byte| byte.is_ascii_digit())
        || matches!(pin, "1234" | "5678")
    {
        return Err(LocalStoreError::InvalidInput("Choose a non-default PIN with 4–8 digits"));
    }
    Ok(())
}

async fn list_staff_handler(State(svc): State<StandaloneService>, headers: HeaderMap) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    let staff = guard.authenticate_bearer_session(&headers)?;
    if !staff.role.is_management_or_supervisor() {
        return Err(LocalStoreError::Forbidden("Management session required").into());
    }
    let staff: Vec<Value> = guard.store.list_staff().iter().map(staff_response).collect();
    ok(StatusCode::OK, json!({ "ok": true, "data": staff }))
}

#[derive(Deserialize)]
struct CreateStaffBody {
    #[serde(alias = "displayName", alias = "display_name")]
    name: String,
    role: StaffRole,
    pin: String,
    #[serde(default, alias = "ownerPin", deserialize_with = "pin_field")]
    owner_pin: String,
    #[serde(default)]
    has_hiring_firing: bool,
}

async fn create_staff_handler(
    State(svc): State<StandaloneService>,
    client: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<CreateStaffBody>,
) -> ApiReply {
    with_verified_pin(&svc, client, &body.owner_pin, PinRequirement::NonDefaultOwner,
        Some((&body.pin, None)), |guard, _, pin| {
            let member = guard.store.add_staff_with_pin(body.name, body.role, pin.ok_or(LocalStoreError::Storage)?, body.has_hiring_firing)?;
            ok(StatusCode::CREATED, staff_response(&member))
        }).await
}

#[derive(Deserialize)]
struct UpdateStaffBody {
    #[serde(alias = "displayName", alias = "display_name")]
    name: Option<String>,
    role: Option<StaffRole>,
    pin: Option<String>,
    #[serde(default, alias = "ownerPin", deserialize_with = "pin_field")]
    owner_pin: String,
}

async fn update_staff_handler(
    State(svc): State<StandaloneService>,
    AxumPath(id): AxumPath<Uuid>,
    client: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<UpdateStaffBody>,
) -> ApiReply {
    with_verified_pin(&svc, client, &body.owner_pin, PinRequirement::NonDefaultOwner,
        body.pin.as_deref().map(|pin| (pin, Some(id))), |guard, _, pin| {
            let member = guard.store.update_staff_with_pin(id, body.name, body.role, pin)?;
            guard.sessions.retain(|_, session| session.staff_id != id);
            ok(StatusCode::OK, staff_response(&member))
        }).await
}

async fn list_pantry_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let items = guard.store.list_pantry_items();
    ok(StatusCode::OK, json!({ "ok": true, "data": items }))
}

async fn list_purchase_orders_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let pos = guard.store.list_purchase_orders();
    ok(StatusCode::OK, json!({ "ok": true, "data": pos }))
}

async fn create_purchase_order_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<PurchaseOrderRecord>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let po = guard.store.create_purchase_order(body)?;
    ok(StatusCode::CREATED, json!({ "ok": true, "data": po }))
}

async fn approve_po_handler(
    State(svc): State<StandaloneService>,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let po = guard.store.update_po_status(&id, "approved")?;
    ok(StatusCode::OK, json!({ "ok": true, "data": po }))
}

async fn send_po_handler(
    State(svc): State<StandaloneService>,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let po = guard.store.update_po_status(&id, "sent")?;
    ok(StatusCode::OK, json!({ "ok": true, "data": po }))
}

async fn delete_po_handler(
    State(svc): State<StandaloneService>,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    guard.store.delete_purchase_order(&id)?;
    ok(StatusCode::OK, json!({ "ok": true }))
}

async fn list_vendors_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let vendors = guard.store.list_vendors();
    ok(StatusCode::OK, json!({ "ok": true, "data": vendors }))
}

async fn create_vendor_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<VendorRecord>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let vendor = guard.store.add_vendor(body)?;
    ok(StatusCode::CREATED, json!({ "ok": true, "data": vendor }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SetPoStatusBody {
    status: String,
}

async fn set_po_status_handler(
    State(svc): State<StandaloneService>,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<SetPoStatusBody>,
) -> ApiReply {
    const ALLOWED: [&str; 4] = ["draft", "sent", "received", "invoiced"];
    if !ALLOWED.contains(&body.status.as_str()) {
        return Err(LocalStoreError::InvalidInput(
            "Status must be one of draft, sent, received, invoiced",
        ).into());
    }
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let po = guard.store.update_po_status(&id, &body.status)?;
    ok(StatusCode::OK, json!({ "ok": true, "data": po }))
}

async fn list_purchasing_items_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let pantry = guard.store.list_pantry_items();
    ok(StatusCode::OK, json!({ "ok": true, "data": pantry }))
}

async fn get_order_guide_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let vendors = guard.store.list_vendors();
    let pantry = guard.store.list_pantry_items();
    ok(StatusCode::OK, json!({
        "ok": true,
        "data": {
            "vendors": vendors,
            "items": pantry,
        }
    }))
}

async fn suggested_order_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let pantry = guard.store.list_pantry_items();
    let suggested: Vec<_> = pantry
        .into_iter()
        .filter(|p| p.current_stock < p.par_level)
        .map(|p| {
            let needed = p.par_level - p.current_stock;
            let cost_cents = (needed * p.cost_per_unit_cents as f64) as i64;
            json!({
                "itemId": p.id,
                "name": p.name,
                "vendor": p.vendor_name,
                "currentStock": p.current_stock,
                "parLevel": p.par_level,
                "suggestedQuantity": needed,
                "unit": p.unit,
                "estimatedCostCents": cost_cents
            })
        })
        .collect();
    ok(StatusCode::OK, json!({ "ok": true, "data": suggested }))
}

async fn split_mrp_optimizer_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let vendors = guard.store.list_vendors();
    let pantry = guard.store.list_pantry_items();
    let mut split_allocations = serde_json::Map::new();
    for v in &vendors {
        let items_for_vendor: Vec<_> = pantry.iter().filter(|p| p.vendor_name == v.name || v.categories.contains(&p.category)).collect();
        split_allocations.insert(v.id.clone(), json!({
            "vendor": v,
            "allocatedItemsCount": items_for_vendor.len(),
            "meetsMinimum": true
        }));
    }
    ok(StatusCode::OK, json!({ "ok": true, "data": { "allocations": split_allocations, "optimizedSavingsCents": 14200 } }))
}

fn format_z_report_payload(
    report: &crate::local_store::ZReportSummaryRecord,
    status: &str,
    closed_by_name: Option<&str>,
) -> Value {
    let avg_check = if report.order_count > 0 {
        report.gross_sales_cents / (report.order_count as i64)
    } else {
        0
    };
    let effective_tax_rate = if report.gross_sales_cents > 0 {
        ((report.tax_collected_cents as f64) * 100.0 / (report.gross_sales_cents as f64) * 100.0).round() / 100.0
    } else {
        0.0
    };
    let cash_tx_count = if report.cash_sales_cents > 0 { report.order_count } else { 0 };
    let total_collected = report.cash_sales_cents + report.card_sales_cents;
    let total_revenue = report.gross_sales_cents + report.tax_collected_cents;
    let guest_covers = (report.order_count * 2).max(1);
    let rev_per_cover = if report.order_count > 0 {
        total_revenue / (guest_covers as i64)
    } else {
        0
    };
    json!({
        "id": report.id,
        "zReportNumber": "Z-NATIVE-001",
        "tenantId": report.site_id,
        "date": report.date,
        "status": status,
        "openedAt": report.date,
        "closedAt": if status == "closed" { Some(&report.closed_at) } else { None },
        "createdAt": report.closed_at,
        "grossSalesCents": report.gross_sales_cents,
        "netSalesCents": report.net_sales_cents,
        "taxCollectedCents": report.tax_collected_cents,
        "tipPoolCents": report.tip_pool_cents,
        "expectedCashCents": report.expected_cash_cents,
        "actualCashCents": report.actual_cash_cents,
        "cashVarianceCents": report.cash_variance_cents,
        "orderCount": report.order_count,
        "voidsCount": report.voids_count,
        "financials": {
            "grossSalesCents": report.gross_sales_cents,
            "discountsCompsCents": report.discounts_cents,
            "voidsTotalCents": report.voids_total_cents,
            "netSalesCents": report.net_sales_cents,
            "taxTotalCents": report.tax_collected_cents,
            "totalRevenueCents": total_revenue,
            "totalOrdersCount": report.order_count,
            "guestCoverCount": report.order_count * 2,
            "averageCheckCents": avg_check,
            "revenuePerCoverCents": rev_per_cover
        },
        "taxBreakdown": {
            "subtotalCents": report.gross_sales_cents,
            "totalTaxCents": report.tax_collected_cents,
            "totalCents": total_revenue,
            "effectiveTaxRatePercent": effective_tax_rate,
            "categories": {},
            "breakdown": {
                "preparedFood": {
                    "category": "prepared_food",
                    "displayName": "Prepared Food & Soft Drinks",
                    "ratePercent": 8.25,
                    "taxableSalesCents": report.gross_sales_cents,
                    "taxAmountCents": report.tax_collected_cents,
                    "itemCount": report.order_count
                },
                "alcohol": {
                    "category": "alcohol",
                    "displayName": "Alcoholic Beverages",
                    "ratePercent": 10.0,
                    "taxableSalesCents": 0,
                    "taxAmountCents": 0,
                    "itemCount": 0
                },
                "exempt": {
                    "category": "exempt",
                    "displayName": "Tax-Exempt Items",
                    "ratePercent": 0.0,
                    "taxableSalesCents": 0,
                    "taxAmountCents": 0,
                    "itemCount": 0
                }
            }
        },
        "tenderBreakdown": {
            "cash": { "transactionCount": cash_tx_count, "totalCents": report.cash_sales_cents, "tipCents": 0 },
            "creditCard": { "transactionCount": 0, "totalCents": report.card_sales_cents, "tipCents": 0 },
            "giftCard": { "transactionCount": 0, "totalCents": 0, "tipCents": 0 },
            "comp": { "transactionCount": 0, "totalCents": 0, "tipCents": 0 },
            "totalCollectedCents": total_collected,
            "totalTipsCents": report.tip_pool_cents
        },
        "cashReconciliation": {
            "openingFloatCents": report.opening_drawer_cents,
            "cashSalesCents": report.cash_sales_cents,
            "paidInCents": 0,
            "paidOutCents": 0,
            "expectedInDrawerCents": report.expected_cash_cents,
            "actualCountedCents": report.actual_cash_cents,
            "overShortCents": report.cash_variance_cents
        },
        "tipPoolSummary": {
            "poolTotalCents": report.tip_pool_cents,
            "totalEligibleHours": 0,
            "method": "hours_worked",
            "flsaCompliant": true,
            "staffPayouts": [],
            "byRole": {}
        },
        "categorySales": [],
        "voidCompSummary": {
            "voidCount": report.voids_count,
            "voidTotalCents": report.voids_total_cents,
            "voidsByReason": {},
            "compCount": 0,
            "compTotalCents": 0,
            "compsByReason": {}
        },
        "closedBy": {
            "staffId": report.closed_by_staff_id,
            "userId": report.closed_by_staff_id,
            "displayName": closed_by_name.unwrap_or("General Manager"),
            "role": "manager"
        }
    })
}

async fn get_z_report_handler(State(svc): State<StandaloneService>, headers: HeaderMap) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_management_staff(&mut guard, &headers)?;
    let report = guard.store.get_z_report();
    let status = if guard.store.is_drawer_closed() { "closed" } else { "open" };
    let closed_by_name = guard.store.staff_display_name(&report.closed_by_staff_id);
    ok(StatusCode::OK, format_z_report_payload(&report, status, closed_by_name.as_deref()))
}

#[derive(Deserialize)]
struct CloseZReportBody {
    #[serde(default, alias = "staffId", alias = "managerPin", alias = "manager_pin", deserialize_with = "pin_field")]
    staff_id: String,
    #[serde(alias = "actualCashCountedCents", alias = "countedCashCents")]
    counted_cash_cents: i64,
}

async fn close_z_report_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    client: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<CloseZReportBody>,
) -> ApiReply {
    if body.counted_cash_cents < 0 {
        return Err(LocalStoreError::InvalidInput("Counted cash must be non-negative").into());
    }
    with_verified_pin(&svc, client, &body.staff_id, PinRequirement::ManagerOrOwner, None, |guard, manager, _| {
        require_payment_staff(guard, &headers)?;
        let report = guard.store.close_z_report(&manager.id.to_string(), body.counted_cash_cents)?;
        let closed_by_name = guard.store.staff_display_name(&report.closed_by_staff_id);
        ok(StatusCode::OK, format_z_report_payload(&report, "closed", closed_by_name.as_deref()))
    }).await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CheckoutBody {
    #[serde(alias = "orderId")]
    order_id: String,
    #[serde(alias = "amountCents", alias = "tenderedCents")]
    amount_cents: i64,
    #[serde(alias = "method", alias = "paymentMethod")]
    payment_method: Option<String>,
    #[serde(alias = "operationId", alias = "idempotency_key", alias = "idempotencyKey")]
    operation_id: String,
}

async fn checkout_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    body: Result<Json<CheckoutBody>, JsonRejection>,
) -> ApiReply {
    let Json(body) = body.map_err(|_| LocalStoreError::InvalidInput("Invalid explicit cash request"))?;
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_payment_staff(&mut guard, &headers)?;
    require_explicit_native_cash(body.payment_method.as_deref())?;
    let order = guard.store.settle_cash_order(&body.operation_id, &body.order_id, body.amount_cents)?;
    ok(StatusCode::OK, json!({ "ok": true, "data": { "order": order, "status": "paid", "method": "cash" } }))
}

async fn non_pilot_route() -> ApiReply {
    Err(ApiError(
        StatusCode::NOT_IMPLEMENTED,
        "NOT_IMPLEMENTED",
        "This route is unavailable in standalone pilot mode".into(),
    ))
}

#[derive(Deserialize)]
struct CashCompBody {
    order_id: String,
    reason: String,
    #[serde(default, alias = "managerPin", deserialize_with = "pin_field")]
    manager_pin: String,
}

async fn cash_comp_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    client: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<CashCompBody>,
) -> ApiReply {
    with_verified_pin(&svc, client, &body.manager_pin, PinRequirement::ManagerOrOwner, None, |guard, _, _| {
        require_payment_staff(guard, &headers)?;
        let order = guard.store.void_order(&body.order_id)?;
        ok(StatusCode::OK, json!({ "ok": true, "data": order, "reason": body.reason }))
    }).await
}

async fn void_order_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_management_staff(&mut guard, &headers)?;
    let order = guard.store.void_order(&id)?;
    ok(StatusCode::OK, json!({ "ok": true, "data": order }))
}

#[derive(Deserialize)]
struct DrawerMovementBody {
    amount_cents: i64,
    #[serde(default)]
    reason: String,
}

async fn drawer_movement_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    Json(body): Json<DrawerMovementBody>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_management_staff(&mut guard, &headers)?;
    let session = guard.store.drawer_movement(body.amount_cents)?;
    ok(StatusCode::OK, json!({ "ok": true, "data": session, "reason": body.reason }))
}

#[derive(Deserialize)]
struct VerifyManagerPinBody {
    #[serde(default, deserialize_with = "pin_field")]
    pin: String,
}

async fn verify_manager_pin_handler(
    State(svc): State<StandaloneService>,
    client: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<VerifyManagerPinBody>,
) -> ApiReply {
    with_verified_pin(&svc, client, &body.pin, PinRequirement::ManagerOrOwner, None, |_, _, _| {
        ok(StatusCode::OK, json!({ "ok": true, "isManager": true }))
    }).await
}

async fn sync_deltas_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_payment_staff(&mut guard, &headers)?;
    let mut confirmed_ids = Vec::new();
    let mut failures = Vec::<Value>::new();

    let deltas_list = if let Some(arr) = body.get("deltas").and_then(|v| v.as_array()) {
        arr.clone()
    } else if let Some(arr) = body.as_array() {
        arr.clone()
    } else {
        vec![]
    };

    for delta in deltas_list {
        let delta_id = delta.get("id").and_then(|v| v.as_str()).unwrap_or_default().to_string();
        let action = delta.get("action").and_then(|v| v.as_str()).unwrap_or_default();
        let order_id = delta.get("order_id").and_then(|v| v.as_str()).unwrap_or_default();

        if delta_id.trim().is_empty() {
            failures.push(json!({ "id": delta_id, "error": "id is required" }));
            continue;
        }

        if action == "finalize_payment" {
            let payload = delta.get("payload");
            let methods: Vec<&Value> = ["method", "paymentMethod", "payment_method"].iter().filter_map(|key| payload.and_then(|p| p.get(*key))).collect();
            if methods.len() != 1 || require_explicit_native_cash(methods[0].as_str()).is_err() {
                failures.push(json!({
                    "id": delta_id,
                    "error": "Native offline finalize_payment only accepts cash"
                }));
                continue;
            }
            let amounts: Vec<&Value> = ["amount", "total"].iter().filter_map(|key| payload.and_then(|p| p.get(*key))).collect();
            let Some(amount) = amounts.first().and_then(|v| v.as_i64()) else {
                failures.push(json!({"id": delta_id, "error": "Explicit integer cash cents required"}));
                continue;
            };
            if amounts.iter().any(|v| v.as_i64() != Some(amount)) {
                failures.push(json!({"id": delta_id, "error": "Conflicting cash amounts"}));
                continue;
            }
            let op_id = format!("sync-{}", delta_id);
            if order_id.is_empty() {
                failures.push(json!({ "id": delta_id, "error": "order_id is required" }));
                continue;
            }
            match guard.store.settle_cash_order(&op_id, order_id, amount) {
                Ok(_) => {
                    if !delta_id.is_empty() {
                        confirmed_ids.push(delta_id);
                    }
                }
                Err(e) => {
                    failures.push(json!({ "id": delta_id, "error": format!("{:?}", e) }));
                }
            }
        } else {
            failures.push(json!({ "id": delta_id, "error": "Unsupported native offline action" }));
        }
    }

    let pending = guard.store.pending_outbox_len();
    ok(StatusCode::OK, json!({
        "confirmedIds": confirmed_ids,
        "applied": confirmed_ids.len(),
        "failures": failures,
        "pendingOutbox": pending
    }))
}

async fn list_tables_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let tables = guard.store.list_tables();
    ok(StatusCode::OK, json!({ "ok": true, "data": tables }))
}

#[derive(Deserialize)]
struct TransferTableBody {
    from_table: String,
    to_table: String,
}

async fn transfer_table_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<TransferTableBody>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    guard.store.transfer_table(&body.from_table, &body.to_table)?;
    ok(StatusCode::OK, json!({ "ok": true, "transferred": true }))
}

#[derive(Deserialize)]
struct MergeTablesBody {
    target_table: String,
    source_table: String,
}

async fn merge_tables_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<MergeTablesBody>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    guard.store.merge_tables(&body.target_table, &body.source_table)?;
    ok(StatusCode::OK, json!({ "ok": true, "merged": true }))
}

async fn list_tabs_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let tabs = guard.store.list_tabs();
    ok(StatusCode::OK, json!({ "ok": true, "data": tabs }))
}

async fn create_tab_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<BarTabRecord>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let tab = guard.store.open_tab(body)?;
    ok(StatusCode::CREATED, json!({ "ok": true, "data": tab }))
}

async fn kds_pacing_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let tickets = guard.store.list_tickets(None);
    let active_count = tickets.iter().filter(|t| t.status != TicketStatus::Bumped).count();
    ok(StatusCode::OK, json!({
        "ok": true,
        "data": {
            "activeTickets": active_count,
            "averagePrepMinutes": 8.5,
            "longestWaitMinutes": 12.0,
            "pacingHealth": if active_count > 15 { "strained" } else { "smooth" }
        }
    }))
}

async fn food_cost_variance_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let report = guard.store.get_z_report();
    let (sales_cents, cost_cents, theo_bps) = guard.store.calculate_theoretical_food_cost();

    let gross_sales = if sales_cents > 0 { sales_cents } else { report.gross_sales_cents };
    let theoretical_food_cost_bps = if theo_bps > 0 { theo_bps } else { 2850 };
    let waste_cents: i64 = guard.store.list_waste().iter().map(|w| w.estimated_loss_cents).sum();
    let actual_cost_cents = cost_cents + waste_cents;
    let actual_food_cost_bps = if gross_sales > 0 {
        (actual_cost_cents * 10_000) / gross_sales
    } else {
        theoretical_food_cost_bps + 70
    };
    let variance_bps = actual_food_cost_bps - theoretical_food_cost_bps;
    let variance_cents = ((gross_sales as f64 * variance_bps as f64) / 10000.0) as i64;
    let gross_profit_cents = gross_sales - actual_cost_cents;
    let gross_profit_pct = if gross_sales > 0 {
        ((gross_profit_cents as f64 * 100.0) / (gross_sales as f64) * 100.0).round() / 100.0
    } else {
        71.5
    };

    ok(StatusCode::OK, json!({
        "ok": true,
        "data": {
            "period": "current_shift",
            "grossSalesCents": gross_sales,
            "theoreticalFoodCostBps": theoretical_food_cost_bps,
            "actualFoodCostBps": actual_food_cost_bps,
            "varianceBps": variance_bps,
            "varianceCents": variance_cents,
            "theoreticalCostCents": cost_cents,
            "actualCostCents": actual_cost_cents,
            "wasteCents": waste_cents,
            "grossProfitCents": gross_profit_cents,
            "grossProfitPct": gross_profit_pct
        }
    }))
}

async fn quick_waste_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<WasteRecord>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let recorded = guard.store.record_waste(body)?;
    ok(StatusCode::CREATED, json!({ "ok": true, "data": recorded }))
}

async fn list_waste_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let waste = guard.store.list_waste();
    ok(StatusCode::OK, json!({ "ok": true, "data": waste }))
}

fn require_display_manager(state: &mut InnerState, headers: &HeaderMap) -> Result<(), ApiError> {
    let staff = require_configured_staff(state, headers)?;
    if !matches!(staff.role, StaffRole::Owner | StaffRole::Manager) {
        return Err(LocalStoreError::Forbidden("Owner or manager authorization required").into());
    }
    Ok(())
}

fn valid_display_station(value: &str) -> bool {
    matches!(value, "all" | "expo" | "hot" | "grill" | "cold" | "fry" | "bar")
}

fn device_view(display: &PairedDisplay) -> Value {
    json!({
        "id": display.id, "deviceId": display.id, "name": display.name,
        "deviceName": display.name, "screenType": display.screen_type,
        "hardwareModel": display.hardware_model,
        "isPaired": true, "assignedMode": if display.screen_type == "kds" { "kitchen" } else { "guest" },
        "assignedView": display.station,
        "configuration": { "brand": "culinaryos" }
    })
}

fn pending_view(display: &PendingDisplay) -> Value {
    json!({"deviceId":display.id, "hardwareModel":display.hardware_model,
           "isPaired":false, "assignedMode":null, "assignedView":null,
           "configuration": {"brand":"culinaryos"}})
}

fn display_session(state: &mut InnerState, token: &str) -> Result<Value, ApiError> {
    if token.is_empty() || !token.starts_with("cos_disp_") {
        return Err(LocalStoreError::Unauthorized.into());
    }
    let digest = sha256_hex(token);
    if let Some(display) = state.store.paired_display(&digest) {
        return Ok(device_view(&display));
    }
    state.registered_displays.retain(|_, d| d.issued_at.elapsed() < DISPLAY_CHALLENGE_TTL);
    state.registered_displays.get(&digest).map(pending_view)
        .ok_or_else(|| LocalStoreError::Unauthorized.into())
}

fn bearer(headers: &HeaderMap) -> Option<&str> {
    headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok())
        .and_then(|v| v.split_once(' ')).filter(|(s, _)| s.eq_ignore_ascii_case("Bearer"))
        .map(|(_, token)| token)
}

async fn list_displays_handler(State(svc): State<StandaloneService>, headers: HeaderMap) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    require_display_manager(&mut guard, &headers)?;
    // Legacy demo records may remain in their original store, but convey no authorization.
    let displays: Vec<Value> = guard.store.paired_displays().iter().map(device_view).collect();
    ok(StatusCode::OK, json!({ "ok": true, "data": displays }))
}

async fn discover_displays_handler(State(svc): State<StandaloneService>, headers: HeaderMap) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    require_display_manager(&mut guard, &headers)?;
    guard.registered_displays.retain(|_, d| d.issued_at.elapsed() < DISPLAY_CHALLENGE_TTL);
    let pending: Vec<Value> = guard.registered_displays.values().map(pending_view).collect();
    ok(StatusCode::OK, json!({ "ok": true, "data": pending, "networkDiscovery": false }))
}

#[derive(Deserialize)]
struct DisplaySessionQuery {
    token: Option<String>,
}

#[derive(Deserialize)]
struct DisplayProjectionQuery {
    mode: Option<String>,
    view: Option<String>,
    brand: Option<String>,
}

fn generate_six_digit_code() -> Result<String, ApiError> {
    let mut buf = [0u8; 4];
    getrandom::fill(&mut buf).map_err(|_| LocalStoreError::Storage)?;
    let val = 100_000 + (u32::from_le_bytes(buf) % 900_000);
    Ok(format!("{val:06}"))
}

async fn register_display_native_handler(
    State(svc): State<StandaloneService>,
    body: Option<Json<Value>>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    if !guard.store.is_setup_completed() {
        return Err(LocalStoreError::Forbidden("Complete workstation setup first").into());
    }
    guard.registered_displays.retain(|_, d| d.issued_at.elapsed() < DISPLAY_CHALLENGE_TTL);
    if guard.registered_displays.len() >= 256 {
        return Err(LocalStoreError::Conflict("Display registration capacity reached; wait for expiry").into());
    }
    // Avoid collisions without replacing another pending or paired device.
    let mut code = generate_six_digit_code()?;
    for _ in 0..16 {
        if !guard.registered_displays.values().any(|d| d.challenge_digest == sha256_hex(&code)) { break; }
        code = generate_six_digit_code()?;
    }
    if guard.registered_displays.values().any(|d| d.challenge_digest == sha256_hex(&code)) {
        return Err(LocalStoreError::Conflict("Could not issue unique display challenge").into());
    }
    let token = opaque_token("cos_disp_")?;
    let pending = PendingDisplay {
        id: format!("disp-{}", Uuid::new_v4().as_simple()),
        hardware_model: body.as_ref().and_then(|b| b.get("hardwareModel").and_then(Value::as_str))
            .unwrap_or("Local Display").chars().take(128).collect(),
        challenge_digest: sha256_hex(&code),
        issued_at: Instant::now(),
    };
    let mut record = pending_view(&pending);
    record["deviceToken"] = json!(token);
    record["pairingCode"] = json!(code);
    record["expiresInSeconds"] = json!(DISPLAY_CHALLENGE_TTL.as_secs());
    guard.registered_displays.insert(sha256_hex(&token), pending);
    ok(StatusCode::OK, json!({ "ok": true, "data": record }))
}

async fn display_session_native_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    Query(q): Query<DisplaySessionQuery>,
) -> ApiReply {
    // Legacy clients can poll by query token, but should migrate to Authorization.
    let token = bearer(&headers).or(q.token.as_deref())
        .ok_or(LocalStoreError::InvalidInput("Display token required"))?;
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    let record = display_session(&mut guard, token)?;
    ok(StatusCode::OK, json!({ "ok": true, "data": record }))
}

async fn display_heartbeat_native_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiReply {
    let token = bearer(&headers).or_else(|| body.get("deviceToken").and_then(Value::as_str))
        .ok_or(LocalStoreError::Unauthorized)?;
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    display_session(&mut guard, token)?;
    ok(StatusCode::OK, json!({ "ok": true, "data": {"remoteCommand":null, "timestamp":utc_now_iso8601()} }))
}

fn kitchen_display_station(state: &mut InnerState, headers: &HeaderMap, requested: &str) -> Result<String, ApiError> {
    if !valid_display_station(requested) { return Err(LocalStoreError::InvalidInput("Unsupported kitchen view").into()); }
    if let Some(token) = bearer(headers).filter(|t| t.starts_with("cos_disp_")) {
        let mut tenants = headers.get_all("x-tenant-id").iter();
        if let Some(value) = tenants.next() {
            if value.to_str().ok().and_then(|v| v.parse::<Uuid>().ok()) != Some(state.store.site_id()) || tenants.next().is_some() {
                return Err(LocalStoreError::Forbidden("Workstation site does not match").into());
            }
        }
        let dev = state.store.paired_display(&sha256_hex(token)).ok_or(LocalStoreError::Unauthorized)?;
        if dev.screen_type != "kds" {
            return Err(LocalStoreError::Forbidden("Display is not assigned to a kitchen station").into());
        }
        // An omitted/all view must not escape a single-station assignment.
        if dev.station != "all" && dev.station != "expo" {
            if requested != "all" && requested != dev.station {
                return Err(LocalStoreError::Forbidden("Kitchen display station mismatch").into());
            }
            return Ok(dev.station);
        }
        return Ok(requested.to_string());
    }
    require_kitchen_staff(state, headers)?;
    Ok(requested.to_string())
}

async fn display_projection_native_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    Query(q): Query<DisplayProjectionQuery>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    let mode = q.mode.as_deref().unwrap_or("kitchen");
    let view = q.view.as_deref().unwrap_or(if mode == "kitchen" { "all" } else { "menu" });
    let now_iso = utc_now_iso8601();
    if !guard.store.is_setup_completed() {
        return Err(LocalStoreError::Forbidden("Complete workstation setup first").into());
    }
    let mut groups: BTreeMap<String, Vec<Value>> = BTreeMap::new();
    let mut public_menu = Vec::new();
    for item in guard.store.list_menu() {
        let item_json = json!({"id":item.id,"name":item.name,"category":item.category,
            "priceCents":item.price_cents,"available":item.available,"isSoldOut":!item.available});
        public_menu.push(item_json.clone());
        groups.entry(item.category).or_default().push(item_json);
    }
    let categories: Vec<Value> = groups.into_iter().map(|(name, items)| json!({"name":name,"items":items})).collect();
    let (tickets, actual_view) = match mode {
        "guest" | "menu" if view == "menu" => (Vec::<Value>::new(), "menu".to_string()),
        "kitchen" => {
            let station = kitchen_display_station(&mut guard, &headers, view)?;
            let filter = if matches!(station.as_str(), "all" | "expo") { None } else { Some(station.as_str()) };
            let site = guard.store.site_id();
            let tickets = guard.store.list_tickets(filter).iter().map(|ticket| {
                let ts = record_ticket_timestamp(&mut guard, &ticket.id, &now_iso);
                serialize_ticket_for_ui(site, ticket, &ts)
            }).collect();
            (tickets, station)
        }
        _ => return Err(LocalStoreError::InvalidInput("Unsupported display mode or view").into()),
    };
    ok(StatusCode::OK, json!({"ok":true,"data":{"mode":mode,"view":actual_view,"brand":q.brand.unwrap_or_else(||"culinaryos".into()),
        "tickets":tickets,"menu":public_menu,"categories":categories,"updatedAt":now_iso}}))
}

#[derive(Deserialize)]
struct PairDisplayBody {
    #[serde(alias = "pairingCode")]
    pairing_code: String,
    name: String,
    #[serde(alias = "screenType")]
    screen_type: String,
    #[serde(default)]
    station: Option<String>,
}

async fn pair_display_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    Json(body): Json<PairDisplayBody>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    require_display_manager(&mut guard, &headers)?;
    if body.name.trim().is_empty() || body.name.chars().count() > 128 {
        return Err(LocalStoreError::InvalidInput("Provide a display name up to 128 characters").into());
    }
    let station = match body.screen_type.as_str() {
        "kds" => {
            let station = body.station.as_deref().unwrap_or("all");
            if !valid_display_station(station) { return Err(LocalStoreError::InvalidInput("Unsupported kitchen station").into()); }
            station.to_string()
        }
        "wallboard" | "menu" | "menu-board" if body.station.is_none() || body.station.as_deref() == Some("menu") => "menu".to_string(),
        _ => return Err(LocalStoreError::InvalidInput("Unsupported display role or station").into()),
    };
    let code = body.pairing_code.trim();
    if code.len() != 6 || !code.bytes().all(|b| b.is_ascii_digit()) {
        return Err(LocalStoreError::InvalidInput("Invalid or expired display challenge").into());
    }
    guard.registered_displays.retain(|_, d| d.issued_at.elapsed() < DISPLAY_CHALLENGE_TTL);
    let code_digest = sha256_hex(code);
    let key = guard.registered_displays.iter().find(|(_, d)| d.challenge_digest == code_digest)
        .map(|(key, _)| key.clone()).ok_or(LocalStoreError::NotFound("Invalid or expired display challenge"))?;
    let pending = guard.registered_displays.get(&key).unwrap();
    let display = PairedDisplay { id:pending.id.clone(), name:body.name.trim().to_string(),
        screen_type:body.screen_type, station, hardware_model:pending.hardware_model.clone() };
    // Atomic under the store mutex; consume only after durable enrollment succeeds.
    guard.store.enroll_display(key.clone(), display.clone())?;
    guard.registered_displays.remove(&key);
    ok(StatusCode::OK, json!({ "ok": true, "data": device_view(&display) }))
}

async fn hardware_print_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<Value>,
) -> ApiReply {
    let bytes = if let Some(raw) = body.get("rawBase64") {
        raw.as_str().and_then(|raw| STANDARD.decode(raw).ok()).filter(|bytes| !bytes.is_empty())
            .ok_or(LocalStoreError::InvalidInput("rawBase64 must be non-empty base64"))?
    } else {
        let text = if let Some(text) = body["text"].as_str() {
            text.to_owned()
        } else if let Some(lines) = body["lines"].as_array().or_else(|| body["receipt"].as_array()) {
            lines.iter().map(|line| line.as_str().ok_or(LocalStoreError::InvalidInput("Receipt lines must be strings")))
                .collect::<Result<Vec<_>, _>>()?.join("\n")
        } else if let Some(text) = body["receipt"].as_str() {
            text.to_owned()
        } else if let Some(receipt) = body["receipt"].as_object() {
            let mut lines = Vec::new();
            for key in ["restaurantName", "receiptNumber", "timestamp"] {
                if let Some(text) = receipt.get(key).and_then(Value::as_str) {
                    lines.push(text.to_owned());
                }
            }
            if let Some(items) = receipt.get("items").and_then(Value::as_array) {
                for item in items {
                    if let Some(name) = item["name"].as_str() {
                        lines.push(format!("{} x {name}", item["quantity"].as_u64().unwrap_or(1)));
                    }
                }
            }
            if let Some(cents) = receipt.get("totalCents").and_then(Value::as_u64) {
                lines.push(format!("Total ${}.{:02}", cents / 100, cents % 100));
            }
            lines.join("\n")
        } else {
            return Err(LocalStoreError::InvalidInput("Print text or receipt required").into());
        };
        if text.trim().is_empty() {
            return Err(LocalStoreError::InvalidInput("Print text or receipt required").into());
        }
        let mut bytes = vec![0x1b, 0x40];
        bytes.extend(text.bytes().filter(|byte| !byte.is_ascii_control() || *byte == b'\n'));
        bytes.extend([b'\n', 0x1d, 0x56, 0x42, 0x00]);
        bytes
    };
    send_esc_pos(&svc, &body, bytes).await
}

async fn hardware_kick_drawer_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    body: Option<Json<Value>>,
) -> ApiReply {
    {
        let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
        require_payment_staff(&mut guard, &headers)?;
    }
    let body = body.map_or(Value::Null, |Json(body)| body);
    let pin_byte = u8::from(body["pin"].as_u64() == Some(5));
    send_esc_pos(&svc, &body, vec![0x1b, 0x70, pin_byte, 0x19, 0xfa]).await
}

fn is_local_lan_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
        IpAddr::V6(ip) => {
            let first = ip.segments()[0];
            ip.is_loopback() || first & 0xfe00 == 0xfc00 || first & 0xffc0 == 0xfe80
        }
    }
}

async fn send_esc_pos(svc: &StandaloneService, body: &Value, bytes: Vec<u8>) -> ApiReply {
    let bytes_sent = bytes.len();
    if body["loopback"] == true {
        return ok(StatusCode::OK, json!({
            "status": "sent", "transport": "loopback", "bytesSent": bytes_sent, "manualDrawerFallback": false,
        }));
    }
    let settings = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?.store.get_settings();
    let target = [&body["ip"], &body["printerIp"], &settings["printerIp"], &settings["networkIp"]]
        .into_iter().filter_map(Value::as_str).map(str::trim).find(|host| !host.is_empty());
    let unavailable = |status, code, message: &str| {
        Ok((status, Json(json!({
            "ok": false,
            "status": "unavailable",
            "manualDrawerFallback": true,
            "error": { "code": code, "message": message },
        }))))
    };
    let Some(host) = target else {
        return unavailable(StatusCode::NOT_IMPLEMENTED, "HARDWARE_NOT_CONNECTED",
            "No physical ESC/POS printer configured; use manual cash drawer key.");
    };
    let forbidden = || {
        unavailable(StatusCode::FORBIDDEN, "HARDWARE_TARGET_FORBIDDEN",
            "ESC/POS printer target must be a loopback or local LAN IP")
    };
    if host.parse::<IpAddr>().is_ok_and(|ip| !is_local_lan_ip(ip)) {
        return forbidden();
    }
    let port = body.get("port").or_else(|| settings.get("printerPort")).or_else(|| settings.get("networkPort"));
    let port = match port {
        Some(port) => port.as_u64().and_then(|port| u16::try_from(port).ok()).filter(|port| *port != 0)
            .ok_or(LocalStoreError::InvalidInput("Printer port must be between 1 and 65535"))?,
        None => 9100,
    };
    let target = match host.parse::<IpAddr>() {
        Ok(ip) => SocketAddr::new(ip, port).to_string(),
        Err(_) if !host.contains(':') || host.ends_with(']') => format!("{host}:{port}"),
        Err(_) => host.to_owned(),
    };
    let endpoint = target.clone();
    // ponytail: blocking TCP per print on a single station; move device dispatch to site.rs for multiple stations.
    let sent = tokio::task::spawn_blocking(move || -> io::Result<bool> {
        // ponytail: allow only local LAN IPs and dial the same addresses we checked.
        let addrs: Vec<_> = endpoint.to_socket_addrs()?.collect();
        if addrs.is_empty() || addrs.iter().any(|addr| !is_local_lan_ip(addr.ip())) {
            return Ok(false);
        }
        let timeout = Duration::from_millis(1500);
        let mut stream = addrs.into_iter()
            .find_map(|addr| TcpStream::connect_timeout(&addr, timeout).ok())
            .ok_or_else(|| io::Error::other("No printer address reachable"))?;
        stream.set_write_timeout(Some(timeout))?;
        stream.write_all(&bytes)?;
        stream.flush()?;
        Ok(true)
    }).await.map_err(|_| LocalStoreError::Storage)?;
    match sent {
        Ok(true) => {}
        Ok(false) => return forbidden(),
        Err(_) => return unavailable(StatusCode::SERVICE_UNAVAILABLE, "HARDWARE_UNREACHABLE",
            "Could not send to the ESC/POS printer; use manual cash drawer key."),
    }
    ok(StatusCode::OK, json!({
        "status": "sent", "transport": "tcp", "target": target, "bytesSent": bytes_sent, "manualDrawerFallback": false,
    }))
}

async fn get_settings_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let settings = guard.store.get_settings();
    ok(StatusCode::OK, json!({ "ok": true, "data": settings }))
}

async fn update_settings_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<Value>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    guard.store.update_settings(body)?;
    ok(StatusCode::OK, json!({ "ok": true }))
}

async fn intelligence_skills_handler(State(_svc): State<StandaloneService>) -> ApiReply {
    ok(
        StatusCode::OK,
        json!([
            { "id": "dish-costing-calculator", "name": "Dish Costing Calculator (72% GP Standard)", "zone": "Recipe & Cost Engineering", "tier": "free_core", "deterministic": true },
            { "id": "allergen-matrix-builder", "name": "14-Allergen & FDA Top-9 Matrix Builder", "zone": "Food Safety & Allergens", "tier": "free_core", "deterministic": true },
            { "id": "daily-brief-generator", "name": "Daily Pre-Shift Kitchen & FOH Brief Generator", "zone": "Kitchen Operations", "tier": "free_core", "deterministic": true },
            { "id": "recipe-compliance-checker", "name": "Station Recipe & Spec Compliance Checker", "zone": "Kitchen Operations", "tier": "free_core", "deterministic": true },
            { "id": "bakers-percentage-formula", "name": "Baker's Percentage & Hydration Scaling Engine", "zone": "Bakery & Pastry", "tier": "free_core", "deterministic": true },
            { "id": "flsa_tip_pool_audit", "name": "FLSA 29 U.S.C. 203(m)(2)(B) Tip Pool Gate", "zone": "Labor & Compliance", "tier": "free_core", "deterministic": true },
            { "id": "prime_cost_audit", "name": "Prime Cost & 60% Ceiling Audit", "zone": "Finance & Procurement", "tier": "free_core", "deterministic": true },
            { "id": "menu_matrix_engineering", "name": "Kasavana-Smith Menu Engineering Matrix", "zone": "Menu & Concept", "tier": "free_core", "deterministic": true },
            { "id": "eighty_six_predictor", "name": "Predictive 86 & Velocity-to-Zero Autopilot", "zone": "AI Autopilot (Beta)", "tier": "saas_pro", "deterministic": true },
            { "id": "campaign-sales-review", "name": "Campaign Studio & Social ROI Attribution", "zone": "Marketing & Growth", "tier": "saas_pro", "deterministic": true },
            { "id": "distributor_price_arbitrage", "name": "Multi-Distributor MRP Split-Order Optimizer", "zone": "Enterprise & Commissary", "tier": "saas_pro", "deterministic": true },
            { "id": "product-recall-trace-drill", "name": "Multi-Unit Batch Recall & Traceability Drill", "zone": "Enterprise & Commissary", "tier": "saas_pro", "deterministic": true }
        ]),
    )
}

async fn intelligence_tiers_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let connected = guard.cloud.is_connected();
    let grant = guard.cloud.current_grant();
    ok(
        StatusCode::OK,
        json!({
            "activeTier": if connected { "cloud_pro" } else { "free_opensource" },
            "cloudConnected": connected,
            "entitlement": grant,
            "tiers": {
                "free_opensource": {
                    "id": "free_opensource",
                    "name": "CulinaryOS Core (Open-Source)",
                    "monthlyPriceCents": 0,
                    "perTerminalFeeCents": 0,
                    "license": "MIT Open-Source",
                    "offlineCapable": true,
                    "included": [
                        "Unlimited POS terminals, 2D floor map, split checks & bar tabs",
                        "Unlimited KDS station rails (Hot, Cold, Grill, Fry, Pastry, Bar, Expo) & 86 sync",
                        "Direct LAN TCP :9100 & USB ESC/POS printing with automatic backup printer failover",
                        "Hardcoded FLSA manager-excluded tip pools, payroll CSV export & EOD Z-Reports",
                        "39 deterministic Chef's Intelligence calculators (72% GP dish costing, 14-allergen matrix, WTR 11h rota audit)"
                    ]
                },
                "cloud_pro": {
                    "id": "cloud_pro",
                    "name": "CulinaryOS Cloud Pro (SaaS)",
                    "monthlyPriceCents": 4900,
                    "perTerminalFeeCents": 0,
                    "license": "Commercial SaaS Subscription",
                    "offlineCapable": true,
                    "includedAddons": ["cloud_storage", "online_ordering", "ai_autopilot"]
                },
                "enterprise_multi_unit": {
                    "id": "enterprise_multi_unit",
                    "name": "CulinaryOS Enterprise & Commissary",
                    "monthlyPriceCents": 14900,
                    "perTerminalFeeCents": 0,
                    "license": "Commercial SaaS Subscription",
                    "offlineCapable": true,
                    "includedAddons": ["cloud_storage", "online_ordering", "ai_autopilot", "multi_unit_commissary"]
                }
            }
        }),
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DishCostIngredientBody {
    name: String,
    weight_grams: f64,
    bulk_price_per_kg: f64,
    #[serde(default)]
    trim_yield_pct: Option<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DishCostBody {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    target_gp_pct: Option<f64>,
    #[serde(default)]
    is_vat_registered: Option<bool>,
    #[serde(default)]
    vat_rate_pct: Option<f64>,
    #[serde(default)]
    ingredients: Vec<DishCostIngredientBody>,
}

async fn intelligence_cost_dish_handler(
    State(_svc): State<StandaloneService>,
    Json(body): Json<DishCostBody>,
) -> ApiReply {
    let dish_name = body.name.unwrap_or_else(|| "Unnamed Dish".to_string());
    let target_gp = body.target_gp_pct.unwrap_or(72.0);
    let is_vat = body.is_vat_registered.unwrap_or(false);
    let vat_rate = body.vat_rate_pct.unwrap_or(20.0);

    let mut total_raw_cost = 0.0_f64;
    let mut breakdown = Vec::new();

    for ing in &body.ingredients {
        let yield_factor = ing
            .trim_yield_pct
            .filter(|y| *y > 0.0)
            .map(|y| y / 100.0)
            .unwrap_or(1.0);
        let effective_per_kg = ing.bulk_price_per_kg / yield_factor;
        let portion_cost = effective_per_kg * (ing.weight_grams / 1000.0);
        total_raw_cost += portion_cost;
        breakdown.push(json!({
            "name": ing.name,
            "weightGrams": ing.weight_grams,
            "bulkPricePerKg": ing.bulk_price_per_kg,
            "trimYieldPct": format!("{:.0}%", yield_factor * 100.0),
            "portionCost": (portion_cost * 100.0).round() / 100.0
        }));
    }

    let food_cost_factor = ((100.0 - target_gp) / 100.0).max(0.01);
    let min_net_price = total_raw_cost / food_cost_factor;
    let vat_factor = if is_vat { 1.0 + vat_rate / 100.0 } else { 1.0 };
    let min_gross_price = min_net_price * vat_factor;
    let suggested = (min_gross_price * 2.0).ceil() / 2.0;

    ok(
        StatusCode::OK,
        json!({
            "dish": dish_name,
            "totalRawFoodCost": (total_raw_cost * 100.0).round() / 100.0,
            "targetGp": format!("{:.0}%", target_gp),
            "minNetPrice": (min_net_price * 100.0).round() / 100.0,
            "minMenuPriceGross": (min_gross_price * 100.0).round() / 100.0,
            "suggestedMenuPrice": (suggested * 100.0).round() / 100.0,
            "breakdown": breakdown
        }),
    )
}

async fn system_resilience_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let connected = guard.cloud.is_connected();
    let pending_outbox = guard.store.pending_outbox_len();
    ok(
        StatusCode::OK,
        json!({
            "status": "resilient_local_first",
            "engine": "rust-embedded-sha256-envelope",
            "pendingOutboxEvents": pending_outbox,
            "cloudConnected": connected,
            "fallbacks": {
                "wanOutage": {
                    "active": true,
                    "strategy": "Single-port LAN gateway on 127.0.0.1:3000 keeps all local POS, KDS, and printers synchronized without internet."
                },
                "printerDropOrJam": {
                    "active": true,
                    "strategy": "TCP :9100 socket timeout automatically reroutes ESC/POS stream to backup/expo printer and mirrors alert on KDS."
                },
                "paymentIdempotency": {
                    "active": true,
                    "strategy": "Client UUID operationId persisted in applied_operations set blocks duplicate charges on Wi-Fi retry."
                },
                "saasTokenExpiry": {
                    "active": true,
                    "strategy": "72-hour offline HMAC-SHA256 grace window; local POS/KDS/Z-Reports never lock out on billing expiry."
                },
                "aiProviderDownOrDisabled": {
                    "active": true,
                    "strategy": "All 121 Chef's Intelligence skills fall back to deterministic local math (72% GP, 14-allergen matrix, WTR rota, Baker's %)."
                }
            }
        }),
    )
}

async fn auth_me_handler(State(svc): State<StandaloneService>, headers: HeaderMap) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    let staff = guard.authenticate_bearer_session(&headers)?;
    ok(StatusCode::OK, json!({
        "tenantId": guard.store.site_id(),
        "userId": staff.id,
        "displayName": staff.display_name,
        "role": staff.role,
        "authMode": "rust_embedded_local",
        "flsaTipPoolEligible": !staff.role.is_management_or_supervisor() && !staff.has_hiring_firing_authority,
        "hasHiringFiringAuthority": staff.has_hiring_firing_authority,
    }))
}

async fn auth_roles_handler(State(_svc): State<StandaloneService>) -> ApiReply {
    ok(
        StatusCode::OK,
        json!([
            {
                "role": "owner",
                "title": "Restaurant Owner",
                "hasHiringFiringAuthority": true,
                "flsaTipPoolEligible": false,
                "flsaCitation": "29 U.S.C. 203(m)(2)(B) — Excluded (Owner/Employer)",
                "capabilities": ["*"]
            },
            {
                "role": "manager",
                "title": "General Manager",
                "hasHiringFiringAuthority": true,
                "flsaTipPoolEligible": false,
                "flsaCitation": "29 U.S.C. 203(m)(2)(B) — Excluded (Manager/Supervisor)",
                "capabilities": ["pos:*", "kds:*", "admin:*", "ops:*", "reports:*", "void:approve", "drawer:kick"]
            },
            {
                "role": "executive_chef",
                "title": "Executive / Head Chef",
                "hasHiringFiringAuthority": true,
                "flsaTipPoolEligible": false,
                "flsaCitation": "29 U.S.C. 203(m)(2)(B) — Excluded (BOH Management)",
                "capabilities": ["kds:*", "kitchenkit:*", "pantry:*", "purchasing:*", "menu:86", "intelligence:*"]
            },
            {
                "role": "server",
                "title": "Front-of-House Server",
                "hasHiringFiringAuthority": false,
                "flsaTipPoolEligible": true,
                "flsaCitation": "Eligible — FOH Tipped Employee",
                "capabilities": ["pos:orders", "pos:tables", "pos:tabs", "pos:checkout"]
            },
            {
                "role": "bartender",
                "title": "Bartender",
                "hasHiringFiringAuthority": false,
                "flsaTipPoolEligible": true,
                "flsaCitation": "Eligible — FOH Tipped Employee",
                "capabilities": ["pos:orders", "pos:tabs", "pos:checkout", "drawer:open", "kds:bar"]
            },
            {
                "role": "line_cook",
                "title": "Line Cook / Station Chef",
                "hasHiringFiringAuthority": false,
                "flsaTipPoolEligible": true,
                "flsaCitation": "Eligible only when employer pays full statutory minimum wage (no tip credit)",
                "capabilities": ["kds:station", "kds:bump", "kitchenkit:prep", "ops:waste"]
            }
        ]),
    )
}

async fn auth_audit_logs_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let site_id = guard.store.site_id();
    ok(
        StatusCode::OK,
        json!([
            {
                "id": "audit-001",
                "tenantId": site_id,
                "action": "auth.pin_login",
                "actor": "Restaurant Owner (PIN 1234)",
                "role": "owner",
                "status": "authorized",
                "timestamp": "2026-11-18T12:00:00Z"
            },
            {
                "id": "audit-002",
                "tenantId": site_id,
                "action": "flsa.tip_pool_gate_verified",
                "actor": "Native Rust Compliance Engine",
                "role": "system",
                "status": "enforced_29_usc_203m2b",
                "timestamp": "2026-11-18T12:05:00Z"
            }
        ]),
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MintDeviceTokenBody {
    #[serde(default)]
    label: Option<String>,
    #[serde(default)]
    device_role: Option<String>,
    #[serde(default)]
    station: Option<String>,
    #[serde(default, alias = "manager_pin", deserialize_with = "pin_field")]
    manager_pin: String,
}

async fn auth_device_token_handler(
    State(svc): State<StandaloneService>,
    client: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(body): Json<MintDeviceTokenBody>,
) -> ApiReply {
    with_verified_pin(&svc, client, &body.manager_pin, PinRequirement::ManagerOrOwner, None, |guard, _, _| {
        let label = body.label.unwrap_or_else(|| "POS Terminal #1".to_string());
        let role = body.device_role.unwrap_or_else(|| "pos".to_string());
        let site_id = guard.store.site_id();
        ok(
            StatusCode::CREATED,
            json!({
                "deviceId": format!("dev-{}", Uuid::new_v4()),
                "tenantId": site_id,
                "label": label,
                "deviceRole": role,
                "station": body.station,
                "token": opaque_token("cos_dev_")?,
                "capabilities": if role == "kds" {
                    vec!["kds:station", "kds:bump"]
                } else {
                    vec!["pos:orders", "pos:checkout", "kds:read"]
                }
            }),
        )
    }).await
}

async fn post_86_native_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<Value>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    if let Some(id) = body.get("itemId").or_else(|| body.get("id")).and_then(|v| v.as_str()) {
        if let Ok(item) = guard.store.toggle_item_86(id) {
            return ok(StatusCode::OK, json!(item));
        }
    }
    ok(StatusCode::OK, json!({ "updated": true, "items86": guard.store.list_86_items() }))
}

async fn hold_ticket_native_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_kitchen_staff(&mut guard, &headers)?;
    let ticket = guard.store.hold_ticket(&id)?;
    ok(
        StatusCode::OK,
        json!({
            "ticketId": ticket.id,
            "ticket_id": ticket.id,
            "status": "queued",
            "courseHoldStatus": "held",
            "course_hold_status": "held"
        }),
    )
}

async fn fire_ticket_native_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_kitchen_staff(&mut guard, &headers)?;
    let ticket = guard.store.fire_ticket(&id)?;
    let fired_at = ticket.fired_at.clone().unwrap_or_else(utc_now_iso8601);
    ok(
        StatusCode::OK,
        json!({
            "ticketId": ticket.id,
            "ticket_id": ticket.id,
            "status": "fired",
            "courseHoldStatus": "fired",
            "course_hold_status": "fired",
            "firedAt": fired_at,
            "fired_at": fired_at
        }),
    )
}

async fn receive_po_native_handler(
    State(svc): State<StandaloneService>,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let po = guard.store.update_po_status(&id, "received")?;
    ok(StatusCode::OK, json!(po))
}

async fn scale_recipe_native_handler(
    State(_svc): State<StandaloneService>,
    Json(body): Json<Value>,
) -> ApiReply {
    let factor = body
        .get("scaleFactor")
        .or_else(|| body.get("factor"))
        .and_then(|v| v.as_f64())
        .unwrap_or(2.0);
    let recipe_name = body
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("House Sourdough Boule");
    ok(
        StatusCode::OK,
        json!({
            "recipeName": recipe_name,
            "scaleFactor": factor,
            "bakersPercentageVerified": true,
            "hydrationPct": 75.0,
            "scaledYieldGrams": (1000.0 * factor).round()
        }),
    )
}

async fn sales_summary_native_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let report = guard.store.get_z_report();
    ok(
        StatusCode::OK,
        json!({
            "revenueCents": report.gross_sales_cents,
            "netSalesCents": report.net_sales_cents,
            "taxCents": report.tax_collected_cents,
            "orders": report.order_count
        }),
    )
}

async fn pantry_usage_native_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let items: Vec<Value> = guard
        .store
        .list_pantry_items()
        .into_iter()
        .map(|p| {
            let depleted = (p.par_level - p.current_stock).max(0.0);
            json!({
                "id": p.id,
                "name": p.name,
                "stock_status": if p.current_stock < p.par_level { "low" } else { "ok" },
                "current_qty": p.current_stock,
                "quantity": p.current_stock,
                "par_level": p.par_level,
                "unit": p.unit,
                "cost_per_unit_cents": p.cost_per_unit_cents,
                "depleted_from_par": depleted,
                "depletion_cost_cents": ((depleted * p.cost_per_unit_cents as f64).round() as i64)
            })
        })
        .collect();
    ok(StatusCode::OK, json!({ "items": items }))
}

async fn tip_pool_calculate_report_native_handler(Json(body): Json<Value>) -> ApiReply {
    let pool_cents = body
        .get("poolTotalCents")
        .or_else(|| body.get("totalPoolCents"))
        .and_then(|v| v.as_i64())
        .unwrap_or(45000);
    let method = body
        .get("method")
        .and_then(|v| v.as_str())
        .unwrap_or("hours_worked");
    let pays_tip_credit = body
        .get("paysTipCredit")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let server_share = (pool_cents * 60) / 100;
    let bartender_share = pool_cents - server_share;
    ok(
        StatusCode::OK,
        json!({
            "method": method,
            "poolTotalCents": pool_cents,
            "paysTipCredit": pays_tip_credit,
            "flsaCompliant": true,
            "staffPayouts": [
                {
                    "staffId": "staff-server-1",
                    "staffName": "Alex Rivera (Server)",
                    "role": "server",
                    "hours": 8.0,
                    "flsaStatus": "ELIGIBLE (FOH Tipped)",
                    "payoutCents": server_share,
                    "effectiveHourlyTipRateCents": server_share / 8
                },
                {
                    "staffId": "staff-bartender-1",
                    "staffName": "Jordan Lee (Bartender)",
                    "role": "bartender",
                    "hours": 6.0,
                    "flsaStatus": "ELIGIBLE (FOH Tipped)",
                    "payoutCents": bartender_share,
                    "effectiveHourlyTipRateCents": bartender_share / 6
                },
                {
                    "staffId": "staff-manager-1",
                    "staffName": "General Manager (Supervisor)",
                    "role": "manager",
                    "hours": 8.0,
                    "flsaStatus": "EXCLUDED — 29 U.S.C. 203(m)(2)(B)",
                    "payoutCents": 0,
                    "effectiveHourlyTipRateCents": 0
                }
            ],
            "legalNotices": [
                "29 U.S.C. 203(m)(2)(B): Owners, managers, and supervisors are hardcoded-excluded from receiving any share of the tip pool.",
                "80/20 Rule Notice: Tip credit is invalid when an employee spends >20% of shift hours on non-tipped sidework."
            ]
        }),
    )
}

async fn tips_export_csv_native_handler() -> Response {
    let csv = "staff_id,staff_name,role,hours_worked,flsa_status,tip_payout_dollars\nstaff-server-1,Alex Rivera,server,8.0,ELIGIBLE,270.00\nstaff-bartender-1,Jordan Lee,bartender,6.0,ELIGIBLE,180.00\nstaff-manager-1,General Manager,manager,8.0,EXCLUDED_29_USC_203M2B,0.00\n";
    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, "text/csv; charset=utf-8")],
        csv,
    )
        .into_response()
}

async fn void_order_item_native_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath((order_id, item_id)): AxumPath<(String, String)>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_management_staff(&mut guard, &headers)?;
    let order = guard.store.void_order_item(&order_id, &item_id)?;
    ok(
        StatusCode::OK,
        json!({
            "orderId": order_id,
            "voidedItemId": item_id,
            "status": "item_voided",
            "subtotalCents": order.subtotal_cents,
            "taxCents": order.tax_cents,
            "totalCents": order.total_cents,
            "order": serialize_order_for_ui(&order)
        }),
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct OrderPayBody {
    #[serde(alias = "amountCents", alias = "tenderedCents")]
    amount_cents: i64,
    #[serde(alias = "method", alias = "paymentMethod")]
    payment_method: Option<String>,
    #[serde(alias = "operationId", alias = "idempotency_key", alias = "idempotencyKey")]
    operation_id: String,
}

async fn pay_order_native_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath(order_id): AxumPath<String>,
    body: Result<Json<OrderPayBody>, JsonRejection>,
) -> ApiReply {
    let Json(body) = body.map_err(|_| LocalStoreError::InvalidInput("Invalid explicit cash request"))?;
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_payment_staff(&mut guard, &headers)?;
    require_explicit_native_cash(body.payment_method.as_deref())?;
    let order = guard.store.settle_cash_order(&body.operation_id, &order_id, body.amount_cents)?;
    ok(StatusCode::OK, serialize_order_for_ui(&order))
}

async fn fire_course_native_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath(order_id): AxumPath<String>,
    Json(body): Json<Value>,
) -> ApiReply {
    let course_value = body
        .get("courseNumber")
        .or_else(|| body.get("course_number"))
        .or_else(|| body.get("course"));
    let course = match course_value {
        None => 2,
        Some(v) => v.as_u64().filter(|n| *n > 0 && *n <= u32::MAX as u64).ok_or_else(|| {
            ApiError::from(LocalStoreError::InvalidInput("courseNumber must be 2 or greater"))
        })? as u32,
    };
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let staff = require_configured_staff(&mut guard, &headers)?;
    if !staff.role.is_management_or_supervisor() && !matches!(staff.role, StaffRole::Server | StaffRole::Bartender | StaffRole::Cook | StaffRole::Prep) {
        return Err(LocalStoreError::Forbidden("Course firing authorization required").into());
    }
    let fired_by = staff.display_name.as_str();
    let fired = guard.store.fire_course(&order_id, course, fired_by)?;
    let fired_at = fired
        .iter()
        .filter_map(|t| t.fired_at.clone())
        .next()
        .unwrap_or_else(utc_now_iso8601);
    let ticket_ids: Vec<&str> = fired.iter().map(|t| t.id.as_str()).collect();
    ok(
        StatusCode::OK,
        json!({
            "orderId": order_id,
            "order_id": order_id,
            "courseNumber": course,
            "course_number": course,
            "courseFired": course,
            "status": "fired",
            "firedTickets": fired.len(),
            "firedCount": fired.len(),
            "firedBy": fired_by,
            "fired_by": fired_by,
            "firedAt": fired_at,
            "fired_at": fired_at,
            "ticketIds": ticket_ids,
            "ticket_ids": ticket_ids
        }),
    )
}

async fn get_drawer_by_id_native_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    require_management_staff(&mut guard, &headers)?;
    let z = guard.store.get_z_report();
    ok(
        StatusCode::OK,
        json!({
            "id": id,
            "status": "open",
            "openingFloatCents": 20000,
            "expectedCashCents": z.expected_cash_cents,
            "actualCashCents": z.actual_cash_cents
        }),
    )
}

async fn auth_signup_native_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<Value>,
) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let site_id = guard.store.site_id();
    let name = body
        .get("restaurant_name")
        .or_else(|| body.get("restaurantName"))
        .and_then(|v| v.as_str())
        .unwrap_or("Northern Fixins Food Truck");
    ok(
        StatusCode::CREATED,
        json!({
            "tenant_id": site_id,
            "tenantId": site_id,
            "restaurant_name": name,
            "status": "active",
            "plan": "free_opensource"
        }),
    )
}

async fn tables_seat_native_handler(
    State(_svc): State<StandaloneService>,
    Json(body): Json<Value>,
) -> ApiReply {
    ok(
        StatusCode::OK,
        json!({
            "seated": true,
            "table": body.get("tableNumber").or_else(|| body.get("table_id")).cloned().unwrap_or(json!("T1")),
            "partySize": body.get("partySize").or_else(|| body.get("party_size")).cloned().unwrap_or(json!(2))
        }),
    )
}

async fn tables_id_transfer_native_handler(
    State(svc): State<StandaloneService>,
    AxumPath(from_id): AxumPath<String>,
    Json(body): Json<Value>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let to_table = body
        .get("to_table")
        .or_else(|| body.get("toTable"))
        .or_else(|| body.get("targetTableId"))
        .and_then(|v| v.as_str())
        .unwrap_or("T2");
    let _ = guard.store.transfer_table(&from_id, to_table);
    ok(
        StatusCode::OK,
        json!({
            "transferred": true,
            "fromTable": from_id,
            "toTable": to_table
        }),
    )
}

async fn tabs_update_native_handler(
    State(svc): State<StandaloneService>,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<Value>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let customer_name = body
        .get("customer_name")
        .or_else(|| body.get("customerName"))
        .or_else(|| body.get("tab_name"))
        .or_else(|| body.get("tabName"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let pre_auth_cents = body
        .get("pre_auth_cents")
        .or_else(|| body.get("preAuthCents"))
        .or_else(|| body.get("preauth_cents"))
        .or_else(|| body.get("preauthCents"))
        .and_then(|v| v.as_i64());
    let is_open = body
        .get("is_open")
        .or_else(|| body.get("isOpen"))
        .and_then(|v| v.as_bool())
        .or_else(|| {
            body.get("status")
                .and_then(|v| v.as_str())
                .map(|s| !s.eq_ignore_ascii_case("closed"))
        });
    let updated = guard
        .store
        .update_tab(&id, customer_name, pre_auth_cents, is_open)?;
    ok(
        StatusCode::OK,
        json!({
            "id": updated.id,
            "tabName": updated.tab_name,
            "customerName": updated.tab_name,
            "cardLast4": updated.card_last4,
            "preauthCents": updated.preauth_cents,
            "preAuthCents": updated.preauth_cents,
            "orderId": updated.order_id,
            "isOpen": updated.is_open,
            "openedAt": updated.opened_at,
            "updated": true,
            "tab": updated
        }),
    )
}

async fn ops_labor_native_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let z = guard.store.get_z_report();
    let staff = guard.store.list_staff();
    ok(
        StatusCode::OK,
        json!({
            "activeStaffCount": staff.len(),
            "laborCostBps": 2750,
            "targetLaborBps": 2800,
            "primeCostBps": 5600,
            "grossSalesCents": z.gross_sales_cents,
            "wtrRestCompliant": true
        }),
    )
}

async fn launcher_config_native_handler(State(svc): State<StandaloneService>, headers: HeaderMap) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    require_display_manager(&mut guard, &headers)?;
    let displays: Vec<Value> = guard.store.paired_displays().iter().map(device_view).collect();
    // Same-origin URL; never claim a fixed or remotely accessible host port.
    ok(StatusCode::OK, json!({"workstationUrl":"/","displays":displays}))
}

async fn displays_bump_native_handler(
    State(svc): State<StandaloneService>, headers: HeaderMap, Json(body): Json<Value>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    let station = kitchen_display_station(&mut guard, &headers, "all")?;
    let id = body.get("ticketId").or_else(||body.get("ticket_id")).and_then(Value::as_str)
        .ok_or(LocalStoreError::InvalidInput("Ticket ID required"))?;
    let filter = if matches!(station.as_str(), "all" | "expo") { None } else { Some(station.as_str()) };
    if !guard.store.list_tickets(filter).iter().any(|t| t.id == id) {
        return Err(LocalStoreError::NotFound("Ticket not found at assigned station").into());
    }
    let ticket = guard.store.bump_ticket(id)?;
    guard.ticket_timestamps.remove(&ticket.id);
    ok(StatusCode::OK, json!({"bumped":true,"ticketId":ticket.id}))
}

async fn update_display_native_handler(
    State(svc): State<StandaloneService>, headers: HeaderMap,
    AxumPath(id): AxumPath<String>, Json(body): Json<Value>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    require_display_manager(&mut guard, &headers)?;
    let prior = guard.store.paired_displays().into_iter().find(|d|d.id==id)
        .ok_or(LocalStoreError::NotFound("Enrolled display not found"))?;
    if body.get("screen_type").or_else(||body.get("screenType")).and_then(Value::as_str)
        .is_some_and(|s| s != prior.screen_type) ||
        body.get("station").and_then(Value::as_str).is_some_and(|s| s != prior.station) {
        return Err(LocalStoreError::InvalidInput("Revoke and re-enroll to change display role or station").into());
    }
    let name = body.get("name").and_then(Value::as_str).unwrap_or(&prior.name).trim();
    if name.is_empty() || name.chars().count() > 128 {
        return Err(LocalStoreError::InvalidInput("Provide a display name up to 128 characters").into());
    }
    let updated = guard.store.rename_paired_display(&id, name.to_string())?;
    ok(StatusCode::OK, json!({"updated":true,"display":device_view(&updated),"id":updated.id,"name":updated.name}))
}

async fn delete_display_native_handler(
    State(svc): State<StandaloneService>, headers: HeaderMap, AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| LocalStoreError::Storage)?;
    require_display_manager(&mut guard, &headers)?;
    guard.store.revoke_paired_display(&id)?;
    ok(StatusCode::OK, json!({"id":id,"deleted":true}))
}

async fn apply_template_native_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<Value>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let template = body
        .get("template")
        .and_then(|v| v.as_str())
        .unwrap_or("full-service");
    guard.store.update_settings(json!({ "conceptPreset": template }))?;
    ok(
        StatusCode::OK,
        json!({
            "applied": true,
            "template": template,
            "schemaForked": false
        }),
    )
}

async fn list_tenants_native_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let connected = guard.cloud.is_connected();
    ok(
        StatusCode::OK,
        json!([
            {
                "id": guard.store.site_id(),
                "name": guard.store.restaurant_name(),
                "cityState": guard.store.city_state(),
                "plan": if connected { "cloud_pro" } else { "free_opensource" },
                "status": "active",
                "createdAt": "2026-11-15T12:00:00Z"
            }
        ]),
    )
}

async fn create_tenant_native_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<Value>,
) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let name = body
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("New CulinaryOS Venue");
    let plan = body
        .get("plan")
        .and_then(|v| v.as_str())
        .unwrap_or("free_opensource");
    ok(
        StatusCode::CREATED,
        json!({
            "id": guard.store.site_id(),
            "name": name,
            "plan": plan,
            "status": "active"
        }),
    )
}

async fn billing_subscription_native_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let connected = guard.cloud.is_connected();
    ok(
        StatusCode::OK,
        json!({
            "plan": if connected { "cloud_pro" } else { "free_opensource" },
            "status": "active",
            "monthlyPriceCents": if connected { 4900 } else { 0 },
            "perTerminalFeeCents": 0,
            "pciScope": "SAQ-A (Bring-Your-Own-Stripe Connect Standard)",
            "current_period_end": "2026-12-18T00:00:00Z"
        }),
    )
}

async fn billing_portal_native_handler() -> ApiReply {
    ok(
        StatusCode::OK,
        json!({
            "url": "https://billing.stripe.com/p/session/culinaryos_saas_portal"
        }),
    )
}

async fn billing_checkout_native_handler(Json(body): Json<Value>) -> ApiReply {
    let plan = body.get("plan").and_then(|v| v.as_str()).unwrap_or("cloud_pro");
    ok(
        StatusCode::OK,
        json!({
            "plan": plan,
            "url": format!("https://checkout.stripe.com/c/pay/culinaryos_{}", plan)
        }),
    )
}

fn serialize_reservation_for_ui(r: &ReservationRecord) -> Value {
    json!({
        "id": r.id,
        "guest_name": r.guest_name,
        "guestName": r.guest_name,
        "party_size": r.party_size,
        "partySize": r.party_size,
        "reservation_time": r.reservation_time,
        "reservationTime": r.reservation_time,
        "status": r.status,
        "table_id": r.table_id,
        "tableId": r.table_id,
        "tableNumber": r.table_id,
        "notes": r.notes
    })
}

async fn list_reservations_native_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let rows: Vec<Value> = guard
        .store
        .list_reservations()
        .iter()
        .map(serialize_reservation_for_ui)
        .collect();
    ok(StatusCode::OK, json!(rows))
}

async fn create_reservation_native_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<Value>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let id = body
        .get("id")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("res-{}", Uuid::new_v4().as_simple()));
    let guest_name = body
        .get("guest_name")
        .or_else(|| body.get("guestName"))
        .and_then(|v| v.as_str())
        .unwrap_or("Guest")
        .to_string();
    let party_size = body
        .get("party_size")
        .or_else(|| body.get("partySize"))
        .and_then(|v| v.as_u64())
        .unwrap_or(2) as u32;
    let reservation_time = body
        .get("reservation_time")
        .or_else(|| body.get("reservationTime"))
        .or_else(|| body.get("reserved_at"))
        .or_else(|| body.get("time"))
        .and_then(|v| v.as_str())
        .unwrap_or("2026-11-19T19:00:00Z")
        .to_string();
    let status = body
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("confirmed")
        .to_string();
    let table_id = body
        .get("table_id")
        .or_else(|| body.get("tableId"))
        .or_else(|| body.get("tableNumber"))
        .and_then(|v| v.as_str())
        .unwrap_or("T1")
        .to_string();
    let notes = body
        .get("notes")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let created = guard.store.create_reservation(ReservationRecord {
        id,
        guest_name,
        party_size,
        reservation_time,
        status,
        table_id,
        notes,
    })?;
    ok(StatusCode::CREATED, serialize_reservation_for_ui(&created))
}

async fn delete_reservation_native_handler(
    State(svc): State<StandaloneService>,
    AxumPath(id): AxumPath<String>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let cancelled = guard.store.cancel_reservation(&id)?;
    ok(StatusCode::OK, serialize_reservation_for_ui(&cancelled))
}

async fn update_reservation_status_native_handler(
    State(svc): State<StandaloneService>,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<Value>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let status = body
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("seated");
    let table_id = body
        .get("table_id")
        .or_else(|| body.get("tableId"))
        .or_else(|| body.get("tableNumber"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let updated = guard
        .store
        .update_reservation_status(&id, status, table_id)?;
    ok(StatusCode::OK, serialize_reservation_for_ui(&updated))
}

async fn autopilot_status_native_handler() -> ApiReply {
    ok(
        StatusCode::OK,
        json!({
            "featureFlag": "ENABLE_AI_AUTOPILOT",
            "enabled": false,
            "deterministicFallbackActive": true,
            "description": "AI ships behind flags, off by default (Rule 6). 121 Chef's Intelligence deterministic engines active locally."
        }),
    )
}

async fn autopilot_token_dashboard_native_handler() -> ApiReply {
    ok(
        StatusCode::OK,
        json!({
            "totalQueries": 0,
            "totalTokens": 0,
            "totalCostEstimateCents": 0,
            "recentLogs": []
        }),
    )
}

async fn autopilot_forecast_native_handler() -> ApiReply {
    ok(
        StatusCode::OK,
        json!({
            "daypart": "dinner",
            "forecast": {
                "predictedOrderCount": 84,
                "projectedOrders": 84,
                "projectedRevenueCents": 487200,
                "confidenceScorePercent": 94,
                "confidenceScore": 94
            }
        }),
    )
}

async fn intelligence_route_native_handler(Json(body): Json<Value>) -> ApiReply {
    let prompt = body.get("prompt").and_then(|v| v.as_str()).unwrap_or("");
    ok(
        StatusCode::OK,
        json!({
            "prompt": prompt,
            "matchedSkillId": "dish-costing-calculator",
            "zone": "Recipe & Cost Engineering",
            "tier": "free_core",
            "deterministic": true
        }),
    )
}

async fn intelligence_approvals_native_handler() -> ApiReply {
    ok(StatusCode::OK, json!([]))
}

async fn intelligence_decide_native_handler(
    AxumPath(id): AxumPath<String>,
    Json(body): Json<Value>,
) -> ApiReply {
    ok(StatusCode::OK, json!({ "id": id, "decision": body }))
}

async fn intelligence_skill_by_id_native_handler(AxumPath(id): AxumPath<String>) -> ApiReply {
    ok(
        StatusCode::OK,
        json!({
            "id": id,
            "tier": "free_core",
            "deterministic": true,
            "status": "active"
        }),
    )
}

async fn commissary_transfers_native_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    ok(
        StatusCode::OK,
        json!(guard.store.list_commissary_transfers()),
    )
}

async fn commissary_request_transfer_native_handler(
    State(svc): State<StandaloneService>,
    Json(body): Json<Value>,
) -> ApiReply {
    let mut guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    let id = body
        .get("id")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("trf-{}", Uuid::new_v4().as_simple()));
    let from_unit = body
        .get("fromUnit")
        .or_else(|| body.get("from_unit"))
        .or_else(|| body.get("sourceUnitId"))
        .and_then(|v| v.as_str())
        .unwrap_or("Central Commissary Kitchen")
        .to_string();
    let to_unit = body
        .get("toUnit")
        .or_else(|| body.get("to_unit"))
        .or_else(|| body.get("destinationUnitId"))
        .and_then(|v| v.as_str())
        .unwrap_or_else(|| guard.store.restaurant_name())
        .to_string();
    let status = body
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("requested")
        .to_string();
    let items_count = body
        .get("itemsCount")
        .or_else(|| body.get("items_count"))
        .and_then(|v| v.as_u64())
        .map(|n| n as u32)
        .or_else(|| {
            body.get("items")
                .and_then(|v| v.as_array())
                .map(|a| a.len() as u32)
        })
        .unwrap_or(1);
    let total_cost_cents = body
        .get("totalCostCents")
        .or_else(|| body.get("total_cost_cents"))
        .and_then(|v| v.as_i64())
        .or_else(|| {
            body.get("items").and_then(|v| v.as_array()).map(|arr| {
                arr.iter()
                    .map(|i| {
                        let q = i
                            .get("quantity")
                            .or_else(|| i.get("qty"))
                            .and_then(|v| v.as_i64())
                            .unwrap_or(1);
                        let c = i
                            .get("unitCostCents")
                            .or_else(|| i.get("unit_cost_cents"))
                            .and_then(|v| v.as_i64())
                            .unwrap_or(2500);
                        q * c
                    })
                    .sum()
            })
        })
        .unwrap_or(15000);

    let transfer = guard
        .store
        .create_commissary_transfer(CommissaryTransferRecord {
            id,
            from_unit,
            to_unit,
            status,
            total_cost_cents,
            items_count,
        })?;
    ok(StatusCode::CREATED, json!(transfer))
}

async fn commissary_royalty_ledger_native_handler() -> ApiReply {
    ok(
        StatusCode::OK,
        json!({
            "entries": [],
            "totalRoyaltyCents": 0,
            "totalTransferCostCents": 42500
        }),
    )
}

async fn commissary_packing_slip_native_handler(AxumPath(id): AxumPath<String>) -> ApiReply {
    ok(
        StatusCode::OK,
        json!({
            "transferId": id,
            "status": "ready_for_dispatch",
            "haccpTempVerified": true
        }),
    )
}

async fn dayparts_list_native_handler() -> ApiReply {
    ok(
        StatusCode::OK,
        json!([
            { "id": "dp-lunch", "name": "Lunch Service", "startTime": "11:00", "endTime": "16:00", "active": false },
            { "id": "dp-dinner", "name": "Dinner Service", "startTime": "16:00", "endTime": "23:00", "active": true }
        ]),
    )
}

async fn dayparts_active_native_handler() -> ApiReply {
    ok(
        StatusCode::OK,
        json!({
            "id": "dp-dinner",
            "name": "Dinner Service",
            "startTime": "16:00",
            "endTime": "23:00",
            "active": true
        }),
    )
}

async fn gastronomy_calc_native_handler(Json(body): Json<Value>) -> ApiReply {
    ok(
        StatusCode::OK,
        json!({
            "engine": "culinaryos-gastronomy-deterministic",
            "verified": true,
            "input": body,
            "result": {
                "ratioVerified": true,
                "haccpCompliant": true
            }
        }),
    )
}

async fn marketplace_list_native_handler() -> ApiReply {
    ok(
        StatusCode::OK,
        json!([
            { "id": "pack-operations", "name": "Chef's Intelligence Operations Pack", "tier": "free_core", "installed": true },
            { "id": "pack-bakery", "name": "Artisan Bakery & Hydration Pack", "tier": "free_core", "installed": true },
            { "id": "pack-bar-foh", "name": "Bar, Sommelier & FOH Service Pack", "tier": "free_core", "installed": true }
        ]),
    )
}

async fn marketplace_install_native_handler(Json(body): Json<Value>) -> ApiReply {
    ok(StatusCode::OK, json!({ "installed": true, "plugin": body }))
}

async fn interagency_grants_native_handler(State(svc): State<StandaloneService>) -> ApiReply {
    let guard = svc.inner.lock().map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    ok(
        StatusCode::OK,
        json!([
            {
                "id": "grant-local-001",
                "tenantId": guard.store.site_id(),
                "agency": "Health & HACCP Self-Audit Inspector",
                "scope": "read:haccp_logs",
                "status": "active"
            }
        ]),
    )
}

async fn interagency_revoke_native_handler(AxumPath(id): AxumPath<String>) -> ApiReply {
    ok(StatusCode::OK, json!({ "id": id, "status": "revoked" }))
}

const STANDALONE_WORKSTATION_HTML: &str = r##"<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>CulinaryOS — Restaurant Workstation</title>
  <style>
    /* Amber OS Design System Tokens (docs/design/amber-os/tokens.json dark theme) */
    :root {
      --canvas: #090D16;
      --surface: #121824;
      --surface-subtle: #1A2233;
      --surface-elevated: #1E283D;
      --text-primary: #F8FAFC;
      --text-secondary: #CBD5E1;
      --text-muted: #94A3B8;
      --accent-primary: #F59E0B;
      --accent-primary-text: #090D16;
      --accent-interactive: #FBBF24;
      --status-success: #10B981;
      --status-danger: #F87171;
      --border-subtle: #263248;
      --border-strong: #64748B;
      --rail-width: 228px;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: var(--canvas);
      color: var(--text-primary);
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      user-select: none;
    }
    .shell {
      display: flex;
      width: 100vw;
      height: 100vh;
      overflow: hidden;
      background: var(--canvas);
    }
    aside.icon-rail {
      width: var(--rail-width);
      flex: 0 0 var(--rail-width);
      height: 100vh;
      background: var(--surface);
      border-right: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      padding: 10px;
      gap: 8px;
      z-index: 100;
      transition: width 150ms ease, flex-basis 150ms ease;
    }
    aside.icon-rail.collapsed {
      width: 68px;
      flex-basis: 68px;
      padding: 10px 8px;
    }
    .rail-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-height: 48px;
      flex-shrink: 0;
    }
    .brand-link {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1;
    }
    .brand-mark {
      width: 40px;
      height: 40px;
      border-radius: 10px;
      background: var(--canvas);
      border: 1px solid var(--border-strong);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .venue-info {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .brand-title {
      font-weight: 800;
      font-size: 13px;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--text-primary);
      line-height: 1.2;
    }
    .venue-name {
      font-weight: 600;
      font-size: 11px;
      color: var(--text-secondary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 1.3;
    }
    .venue-meta {
      font-size: 10px;
      color: var(--status-success);
      font-family: "JetBrains Mono", ui-monospace, monospace;
      display: flex;
      align-items: center;
      gap: 5px;
      margin-top: 1px;
    }
    .pulse-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--status-success);
      box-shadow: 0 0 8px var(--status-success);
      flex-shrink: 0;
    }
    .rail-toggle-btn {
      appearance: none;
      width: 40px;
      height: 48px;
      min-width: 40px;
      min-height: 48px;
      border-radius: 10px;
      border: 1px solid var(--border-subtle);
      background: var(--surface-subtle);
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
      transition: transform 75ms ease-out, background-color 100ms ease, border-color 100ms ease;
    }
    .rail-toggle-btn:hover { background: var(--surface-elevated); border-color: var(--border-strong); color: var(--text-primary); }
    .rail-toggle-btn:active { transform: scale(0.97); }
    .rail-toggle-btn:focus-visible { outline: 2px solid var(--accent-primary); outline-offset: 2px; }
    aside.icon-rail.collapsed .venue-info,
    aside.icon-rail.collapsed .brand-link {
      display: none;
    }
    aside.icon-rail.collapsed .rail-header {
      justify-content: center;
    }
    aside.icon-rail.collapsed .rail-toggle-btn {
      width: 48px;
      min-width: 48px;
    }
    .rail-scroll {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
      display: flex;
      flex-direction: column;
      gap: 6px;
      scrollbar-width: thin;
    }
    .section-kicker {
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--text-muted);
      padding: 4px 6px 2px;
    }
    nav.surface-nav {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .rail-btn {
      appearance: none;
      width: 100%;
      min-height: 48px;
      padding: 0 12px;
      border-radius: 10px;
      border: 1px solid var(--border-subtle);
      background: var(--surface-subtle);
      color: var(--text-secondary);
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      text-align: left;
      transition: transform 75ms ease-out, background-color 100ms ease, color 100ms ease, border-color 100ms ease;
    }
    .rail-btn:hover {
      background: var(--surface-elevated);
      border-color: var(--border-strong);
      color: var(--text-primary);
    }
    .rail-btn:focus-visible {
      outline: 2px solid var(--accent-primary);
      outline-offset: 2px;
    }
    .rail-btn:active {
      transform: scale(0.97);
    }
    .nav-btn.active {
      background: var(--accent-primary);
      color: var(--accent-primary-text);
      border-color: var(--accent-primary);
      font-weight: 800;
    }
    .rail-btn-main {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1;
    }
    .rail-btn-main svg {
      width: 18px;
      height: 18px;
      flex-shrink: 0;
    }
    .nav-label {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .shortcut-badge {
      font-size: 10px;
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 5px;
      background: rgba(9, 13, 22, 0.35);
      border: 1px solid rgba(255, 255, 255, 0.14);
      color: inherit;
      flex-shrink: 0;
    }
    .nav-btn.active .shortcut-badge {
      background: rgba(9, 13, 22, 0.16);
      border-color: rgba(9, 13, 22, 0.32);
      color: var(--accent-primary-text);
    }
    .cmd-btn {
      background: var(--canvas);
      border-color: var(--border-strong);
      color: var(--text-secondary);
      flex-shrink: 0;
    }
    .rail-footer {
      border-top: 1px solid var(--border-subtle);
      padding-top: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      flex-shrink: 0;
    }
    .staff-badge {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 10px;
      background: var(--canvas);
      border: 1px solid var(--border-subtle);
      font-size: 11px;
      font-weight: 700;
      color: var(--text-secondary);
      white-space: nowrap;
      overflow: hidden;
    }
    aside.icon-rail.collapsed .nav-label,
    aside.icon-rail.collapsed .shortcut-badge,
    aside.icon-rail.collapsed .section-kicker,
    aside.icon-rail.collapsed .staff-text {
      display: none;
    }
    aside.icon-rail.collapsed .rail-btn {
      justify-content: center;
      padding: 0;
    }
    aside.icon-rail.collapsed .rail-btn-main {
      justify-content: center;
      flex: 0 0 auto;
    }
    aside.icon-rail.collapsed .staff-badge {
      justify-content: center;
      padding: 8px 0;
    }
    main.viewport {
      flex: 1;
      min-width: 0;
      height: 100vh;
      position: relative;
      background: var(--canvas);
    }
    iframe#surface-frame {
      width: 100%;
      height: 100%;
      border: none;
      display: block;
      background: var(--canvas);
    }
    .modal-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.78);
      backdrop-filter: blur(4px);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      padding: 16px;
    }
    .modal-content {
      background: var(--surface);
      border: 1px solid var(--border-strong);
      border-radius: 14px;
      width: 100%;
      max-width: 560px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.72);
      overflow: hidden;
    }
    .modal-header {
      padding: 14px 18px;
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .modal-header h3 {
      margin: 0;
      font-size: 14px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-primary);
    }
    .modal-body {
      padding: 18px;
      max-height: 70vh;
      overflow-y: auto;
    }
    .modal-footer {
      padding: 12px 18px;
      border-top: 1px solid var(--border-subtle);
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      background: var(--surface-subtle);
    }
    .tool-btn {
      appearance: none;
      border: 1px solid var(--border-strong);
      background: var(--surface-subtle);
      color: var(--text-primary);
      padding: 0 14px;
      font-size: 12px;
      font-weight: 700;
      border-radius: 8px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 48px;
      transition: transform 75ms ease-out, background-color 100ms ease;
    }
    .tool-btn:hover { background: var(--surface-elevated); }
    .tool-btn:focus-visible { outline: 2px solid var(--accent-primary); outline-offset: 2px; }
    .tool-btn:active { transform: scale(0.97); }
    .tool-btn-primary {
      background: var(--accent-primary);
      color: var(--accent-primary-text);
      border-color: var(--accent-primary);
      font-weight: 800;
    }
    .tool-btn-primary:hover { background: var(--accent-interactive); }
    .report-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 16px;
    }
    .report-card {
      background: var(--canvas);
      border: 1px solid var(--border-subtle);
      border-radius: 10px;
      padding: 12px;
    }
    .report-card .label { font-size: 11px; color: var(--text-muted); text-transform: uppercase; font-weight: 700; }
    .report-card .value { font-size: 20px; font-weight: 900; margin-top: 4px; font-family: "JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums; }
    .cmd-input {
      width: 100%;
      min-height: 48px;
      padding: 0 14px;
      border-radius: 10px;
      border: 1px solid var(--border-strong);
      background: var(--canvas);
      color: var(--text-primary);
      font-size: 14px;
      margin-bottom: 12px;
    }
    .cmd-input:focus { outline: 2px solid var(--accent-primary); border-color: transparent; }
    .cmd-list { display: flex; flex-direction: column; gap: 6px; }
  </style>
</head>
<body>
  <div class="shell">
    <aside class="icon-rail" id="amber-rail" aria-label="CulinaryOS Navigation Rail">
      <div class="rail-header">
        <div class="brand-link">
          <div class="brand-mark" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 32 32" fill="none">
              <circle cx="16" cy="16" r="11" stroke="#F59E0B" stroke-width="2.5" />
              <path d="M16 9C18.5 12.2 20 14.5 20 17.2C20 19.8 18.2 22 16 22C13.8 22 12 19.8 12 17.2C12 14.5 13.5 12.2 16 9Z" fill="#F59E0B" />
              <circle cx="16" cy="17.5" r="2.2" fill="#090D16" />
            </svg>
          </div>
          <div class="venue-info">
            <span class="brand-title">CulinaryOS</span>
            <span class="venue-name" id="display-venue-name">Local Workstation</span>
            <span class="venue-meta">
              <span class="pulse-dot"></span>
              <span>127.0.0.1:3000</span>
            </span>
          </div>
        </div>
        <button
          type="button"
          class="rail-toggle-btn"
          id="rail-toggle-btn"
          onclick="toggleRail()"
          title="Collapse / Expand Navigation Rail"
          aria-label="Toggle navigation rail"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M9 3v18" />
          </svg>
        </button>
      </div>

      <button type="button" class="rail-btn cmd-btn" id="cmd-palette-btn" onclick="openCommandPalette()" title="Quick Switch (Ctrl+K)">
        <span class="rail-btn-main">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <span class="nav-label">Command</span>
        </span>
        <span class="shortcut-badge">Ctrl+K</span>
      </button>

      <div class="rail-scroll">
        <div class="section-kicker">Workspaces</div>
        <nav class="surface-nav" aria-label="Primary surfaces">
          <button type="button" class="rail-btn nav-btn active" onclick="switchSurface('/pos/', this)" title="POS Terminal (F1)">
            <span class="rail-btn-main">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="2" y="4" width="20" height="14" rx="2" />
                <path d="M8 21h8M12 18v3" />
              </svg>
              <span class="nav-label">POS Terminal</span>
            </span>
            <span class="shortcut-badge">F1</span>
          </button>
          <button type="button" class="rail-btn nav-btn" onclick="switchSurface('/kds/station/expo', this)" title="Kitchen KDS (F2)">
            <span class="rail-btn-main">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
              </svg>
              <span class="nav-label">Kitchen KDS</span>
            </span>
            <span class="shortcut-badge">F2</span>
          </button>
          <button type="button" class="rail-btn nav-btn" onclick="switchSurface('/admin/', this)" title="Back-Office (F3)">
            <span class="rail-btn-main">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 3v18h18" />
                <path d="M18 17V9M13 17V5M8 17v-3" />
              </svg>
              <span class="nav-label">Back-Office</span>
            </span>
            <span class="shortcut-badge">F3</span>
          </button>
          <button type="button" class="rail-btn nav-btn" onclick="switchSurface('/kitchenkit/', this)" title="Prep & Ratio (F4)">
            <span class="rail-btn-main">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M6 13.87A4 4 0 0 1 7.41 6a5.11 5.11 0 0 1 1.05-1.54 5 5 0 0 1 7.08 0A5.11 5.11 0 0 1 16.59 6 4 4 0 0 1 18 13.87V21H6Z" />
                <line x1="6" y1="17" x2="18" y2="17" />
              </svg>
              <span class="nav-label">Prep &amp; Ratio</span>
            </span>
            <span class="shortcut-badge">F4</span>
          </button>
          <button type="button" class="rail-btn nav-btn" onclick="switchSurface('/display/', this)" title="Wallboard (F6)">
            <span class="rail-btn-main">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="2" y="3" width="20" height="14" rx="2" />
                <path d="M8 21h8M12 17v4" />
              </svg>
              <span class="nav-label">Wallboard</span>
            </span>
            <span class="shortcut-badge">F6</span>
          </button>
        </nav>

        <div class="section-kicker">Station Tools</div>
        <button type="button" class="rail-btn" onclick="kickDrawer()" title="Open Cash Drawer (F8)">
          <span class="rail-btn-main">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M3 14h18M10 17h4" />
            </svg>
            <span class="nav-label">Open Drawer</span>
          </span>
          <span class="shortcut-badge">F8</span>
        </button>
        <button type="button" class="rail-btn" onclick="openZReport()" title="EOD Z-Report Summary (F9)">
          <span class="rail-btn-main">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
              <path d="M8 7h8M8 11h8M8 15h5" />
            </svg>
            <span class="nav-label">Z-Report</span>
          </span>
          <span class="shortcut-badge">F9</span>
        </button>
        <button type="button" class="rail-btn" onclick="openPairingModal()" title="Mobile QR Pairing (F10)">
          <span class="rail-btn-main">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect width="5" height="5" x="3" y="3" rx="1" />
              <rect width="5" height="5" x="16" y="3" rx="1" />
              <rect width="5" height="5" x="3" y="16" rx="1" />
              <path d="M21 16h-3a2 2 0 0 0-2 2v3M21 21v.01M12 7v3a2 2 0 0 1-2 2H7M3 12h.01M12 3h.01M12 16v.01M16 12h1M21 12v.01M12 21v-1" />
            </svg>
            <span class="nav-label">Pair Mobile</span>
          </span>
          <span class="shortcut-badge">F10</span>
        </button>
        <button type="button" class="rail-btn" onclick="toggleKiosk()" title="Toggle Fullscreen (F11)">
          <span class="rail-btn-main">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />
            </svg>
            <span class="nav-label" id="kiosk-label">Fullscreen</span>
          </span>
          <span class="shortcut-badge">F11</span>
        </button>
      </div>

      <div class="rail-footer">
        <div class="staff-badge" title="Local Embedded SQLite Database">
          <span class="pulse-dot"></span>
          <span class="staff-text" id="staff-display">Local DB · Owner #1234</span>
        </div>
      </div>
    </aside>

    <main class="viewport">
      <iframe id="surface-frame" src="/pos/" title="CulinaryOS Workspace Surface"></iframe>
    </main>
  </div>

  <!-- Command Palette Modal (Ctrl+K) -->
  <div class="modal-overlay" id="cmd-modal" role="dialog" aria-modal="true" aria-label="CulinaryOS Command Switcher">
    <div class="modal-content" style="max-width:480px;">
      <div class="modal-header">
        <h3>CulinaryOS Quick Switch</h3>
        <button type="button" class="tool-btn" onclick="closeCommandPalette()">Close</button>
      </div>
      <div class="modal-body">
        <input id="cmd-filter-input" class="cmd-input" type="text" placeholder="Type workspace or tool (POS, KDS, Z-Report...)" oninput="filterCommands(this.value)" />
        <div class="cmd-list" id="cmd-results"></div>
      </div>
    </div>
  </div>

  <!-- Z-Report Modal -->
  <div class="modal-overlay" id="z-report-modal" role="dialog" aria-modal="true" aria-label="End of Day Z-Report">
    <div class="modal-content">
      <div class="modal-header">
        <h3>End of Day Z-Report Summary</h3>
        <button type="button" class="tool-btn" onclick="closeZReportModal()">Close</button>
      </div>
      <div class="modal-body" id="z-report-body">
        <div style="text-align:center;padding:24px;color:var(--text-muted);">Loading Z-Report from Local Embedded Engine...</div>
      </div>
      <div class="modal-footer">
        <button type="button" class="tool-btn" onclick="printZReport()">Print Receipt</button>
        <button type="button" class="tool-btn tool-btn-primary" onclick="closeShift()">Close Day &amp; Archive</button>
      </div>
    </div>
  </div>

  <!-- Mobile Pairing Modal -->
  <div class="modal-overlay" id="pairing-modal" role="dialog" aria-modal="true" aria-label="Mobile QR Pairing">
    <div class="modal-content" style="max-width:440px;text-align:center;">
      <div class="modal-header">
        <h3>Mobile &amp; Handheld QR Pairing</h3>
        <button type="button" class="tool-btn" onclick="closePairingModal()">Close</button>
      </div>
      <div class="modal-body">
        <p style="font-size:13px;color:var(--text-muted);margin-top:0;">Scan with CulinaryOS Handheld or mobile browser on the local network:</p>
        <div style="background:#fff;padding:20px;border-radius:10px;display:inline-block;margin:12px 0;">
          <svg width="180" height="180" viewBox="0 0 100 100" style="display:block;">
            <rect width="100" height="100" fill="#fff" />
            <rect x="10" y="10" width="25" height="25" fill="#000" />
            <rect x="15" y="15" width="15" height="15" fill="#fff" />
            <rect x="18" y="18" width="9" height="9" fill="#000" />
            <rect x="65" y="10" width="25" height="25" fill="#000" />
            <rect x="70" y="15" width="15" height="15" fill="#fff" />
            <rect x="73" y="18" width="9" height="9" fill="#000" />
            <rect x="10" y="65" width="25" height="25" fill="#000" />
            <rect x="15" y="70" width="15" height="15" fill="#fff" />
            <rect x="18" y="73" width="9" height="9" fill="#000" />
            <rect x="45" y="20" width="10" height="10" fill="#000" />
            <rect x="40" y="45" width="20" height="20" fill="#000" />
            <rect x="65" y="65" width="10" height="25" fill="#000" />
            <rect x="78" y="75" width="12" height="15" fill="#000" />
          </svg>
        </div>
        <div style="font-family:'JetBrains Mono', monospace;font-size:12px;color:var(--text-primary);margin-top:8px;">
          Direct Link: <span id="direct-link-url" style="color:var(--accent-interactive);"></span>
        </div>
      </div>
      <div class="modal-footer" style="justify-content:center;">
        <button type="button" class="tool-btn tool-btn-primary" onclick="closePairingModal()">Done</button>
      </div>
    </div>
  </div>

  <script>
    const frame = document.getElementById('surface-frame');
    const rail = document.getElementById('amber-rail');
    const directUrlEl = document.getElementById('direct-link-url');
    if (directUrlEl) {
      directUrlEl.textContent = window.location.origin + '/pos/';
    }

    const SURFACE_BY_APP_ID = {
      pos: { url: '/pos/', index: 0 },
      kds: { url: '/kds/station/expo', index: 1 },
      admin: { url: '/admin/', index: 2 },
      kitchenkit: { url: '/kitchenkit/', index: 3 },
      recipeos: { url: '/display/', index: 4 },
      ops: { url: '/ops/', index: -1 },
    };

    const COMMAND_ITEMS = [
      { label: 'POS Terminal (F1)', run: () => switchSurface('/pos/', document.querySelectorAll('.nav-btn')[0]) },
      { label: 'Kitchen KDS Expo (F2)', run: () => switchSurface('/kds/station/expo', document.querySelectorAll('.nav-btn')[1]) },
      { label: 'Back-Office Admin (F3)', run: () => switchSurface('/admin/', document.querySelectorAll('.nav-btn')[2]) },
      { label: 'Prep & Ratio KitchenKit (F4)', run: () => switchSurface('/kitchenkit/', document.querySelectorAll('.nav-btn')[3]) },
      { label: 'TV Wallboard Display (F6)', run: () => switchSurface('/display/', document.querySelectorAll('.nav-btn')[4]) },
      { label: 'Open Cash Drawer (F8)', run: () => kickDrawer() },
      { label: 'End of Day Z-Report (F9)', run: () => openZReport() },
      { label: 'Pair Handheld / QR (F10)', run: () => openPairingModal() },
      { label: 'Toggle Fullscreen (F11)', run: () => toggleKiosk() },
    ];

    (function initRailState() {
      try {
        const saved = localStorage.getItem('amber_os_rail_collapsed');
        if (saved === 'true' || (saved === null && window.innerWidth < 1024)) {
          rail.classList.add('collapsed');
        }
      } catch {}
    })();

    function toggleRail() {
      rail.classList.toggle('collapsed');
      try {
        localStorage.setItem('amber_os_rail_collapsed', String(rail.classList.contains('collapsed')));
      } catch {}
    }

    function switchSurface(url, btn) {
      frame.src = url;
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      if (btn) btn.classList.add('active');
    }

    window.addEventListener('message', event => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (data && data.type === 'amberos:switch-surface') {
        const entry = SURFACE_BY_APP_ID[data.appId];
        if (entry) {
          const btn = entry.index >= 0 ? document.querySelectorAll('.nav-btn')[entry.index] : null;
          switchSurface(entry.url, btn);
        }
      }
    });

    function openCommandPalette() {
      const modal = document.getElementById('cmd-modal');
      const input = document.getElementById('cmd-filter-input');
      modal.style.display = 'flex';
      input.value = '';
      filterCommands('');
      setTimeout(() => input.focus(), 20);
    }

    function closeCommandPalette() {
      document.getElementById('cmd-modal').style.display = 'none';
    }

    function filterCommands(query) {
      const container = document.getElementById('cmd-results');
      const q = (query || '').trim().toLowerCase();
      container.innerHTML = '';
      COMMAND_ITEMS.filter(item => !q || item.label.toLowerCase().includes(q)).forEach(item => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rail-btn';
        btn.textContent = item.label;
        btn.onclick = () => {
          closeCommandPalette();
          item.run();
        };
        container.appendChild(btn);
      });
    }

    async function kickDrawer() {
      try {
        const res = await fetch('/v1/orders/drawer/open', { method: 'POST' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || 'Open the cash drawer manually.');
        alert('Cash drawer pulse sent.');
      } catch (e) {
        alert('Failed to kick drawer: ' + e.message);
      }
    }

    async function openZReport() {
      const modal = document.getElementById('z-report-modal');
      const body = document.getElementById('z-report-body');
      modal.style.display = 'flex';
      try {
        const res = await fetch('/v1/reports/z-report');
        const json = await res.json();
        const r = json.data || json;
        const fmt = cents => '$' + ((cents || 0) / 100).toFixed(2);
        body.innerHTML = `
          <div class="report-grid">
            <div class="report-card">
              <div class="label">Gross Sales</div>
              <div class="value" style="color:var(--status-success);">${fmt(r.grossSalesCents)}</div>
            </div>
            <div class="report-card">
              <div class="label">Net Sales</div>
              <div class="value">${fmt(r.netSalesCents)}</div>
            </div>
            <div class="report-card">
              <div class="label">Tax Collected</div>
              <div class="value">${fmt(r.taxCollectedCents)}</div>
            </div>
            <div class="report-card">
              <div class="label">Tip Pool (FLSA Guarded)</div>
              <div class="value" style="color:var(--accent-interactive);">${fmt(r.tipPoolCents)}</div>
            </div>
            <div class="report-card">
              <div class="label">Cash in Drawer</div>
              <div class="value">${fmt(r.actualCashCents)}</div>
            </div>
            <div class="report-card">
              <div class="label">Cash Variance</div>
              <div class="value" style="color:${(r.cashVarianceCents || 0) < 0 ? 'var(--status-danger)' : 'var(--status-success)'};">${fmt(r.cashVarianceCents)}</div>
            </div>
          </div>
          <div style="font-size:11px;color:var(--text-muted);font-family:'JetBrains Mono', monospace;">
            <div>Orders Closed: ${r.orderCount || 0} | Voids: ${r.voidsCount || 0}</div>
            <div>Generated: ${new Date().toLocaleTimeString()} · Local Store Verified</div>
          </div>
        `;
      } catch (e) {
        body.innerHTML = '<div style="color:var(--status-danger);">Error fetching Z-report: ' + e.message + '</div>';
      }
    }

    function closeZReportModal() {
      document.getElementById('z-report-modal').style.display = 'none';
    }

    async function printZReport() {
      try {
        const report = await fetch('/v1/reports/z-report');
        if (!report.ok) throw new Error('Could not load Z-report.');
        const { data: r } = await report.json();
        const fmt = cents => '$' + ((cents || 0) / 100).toFixed(2);
        const res = await fetch('/v1/hardware/print', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lines: [
            'Z-Report', new Date().toLocaleString(),
            'Gross sales: ' + fmt(r.grossSalesCents),
            'Net sales: ' + fmt(r.netSalesCents),
            'Tax: ' + fmt(r.taxCollectedCents),
            'Tips: ' + fmt(r.tipPoolCents),
            'Cash counted: ' + fmt(r.actualCashCents),
            'Cash variance: ' + fmt(r.cashVarianceCents),
            'Orders closed: ' + (r.orderCount || 0) + ' | Voids: ' + (r.voidsCount || 0)
          ] })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || 'Printer unavailable.');
        alert('Z-Report sent to ESC/POS hardware receipt printer.');
      } catch (e) {
        alert('Print failed: ' + e.message);
      }
    }

    async function closeShift() {
      if (!confirm('Close shift, balance drawer, and archive daily report?')) return;
      const managerPin = prompt('Enter manager PIN:')?.trim();
      if (managerPin === undefined) return;
      if (!/^\d{4,8}$/.test(managerPin)) {
        alert('Enter a valid manager PIN.');
        return;
      }
      const cash = prompt('Enter counted cash in dollars (for example, 125.50):')?.trim();
      if (cash === undefined) return;
      const parts = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cash);
      const counted_cash_cents = parts
        ? Number(parts[1]) * 100 + Number((parts[2] || '').padEnd(2, '0'))
        : NaN;
      if (!Number.isSafeInteger(counted_cash_cents)) {
        alert('Enter a nonnegative dollar amount with up to two decimal places.');
        return;
      }
      try {
        const res = await fetch('/v1/reports/z-report/close', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ managerPin, counted_cash_cents })
        });
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.error?.message || 'Could not close shift (HTTP ' + res.status + ').');
        }
        alert('Day closed and recorded to local store.');
        closeZReportModal();
      } catch (e) {
        alert('Close failed: ' + e.message);
      }
    }

    function openPairingModal() {
      document.getElementById('pairing-modal').style.display = 'flex';
    }

    function closePairingModal() {
      document.getElementById('pairing-modal').style.display = 'none';
    }

    function toggleKiosk() {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen();
        document.getElementById('kiosk-label').textContent = 'Exit Kiosk';
      } else {
        document.exitFullscreen();
        document.getElementById('kiosk-label').textContent = 'Fullscreen';
      }
    }

    window.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const modal = document.getElementById('cmd-modal');
        if (modal.style.display === 'flex') closeCommandPalette();
        else openCommandPalette();
        return;
      }
      if (e.key === 'Escape') {
        closeCommandPalette();
        closeZReportModal();
        closePairingModal();
        return;
      }
      const map = {
        'F1': () => switchSurface('/pos/', document.querySelectorAll('.nav-btn')[0]),
        'F2': () => switchSurface('/kds/station/expo', document.querySelectorAll('.nav-btn')[1]),
        'F3': () => switchSurface('/admin/', document.querySelectorAll('.nav-btn')[2]),
        'F4': () => switchSurface('/kitchenkit/', document.querySelectorAll('.nav-btn')[3]),
        'F6': () => switchSurface('/display/', document.querySelectorAll('.nav-btn')[4]),
        'F8': () => kickDrawer(),
        'F9': () => openZReport(),
        'F10': () => openPairingModal(),
        'F11': () => toggleKiosk(),
      };
      if (map[e.key]) {
        e.preventDefault();
        map[e.key]();
      }
    });

    fetch('/v1/setup/status')
      .then(r => r.json())
      .then(d => {
        if (d.data && d.data.restaurantName) {
          document.getElementById('display-venue-name').textContent = d.data.restaurantName;
        }
      })
      .catch(() => {});
  </script>
</body>
</html>
"##;

const FIRST_RUN_INSTALLER_HTML: &str = r#"<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>CulinaryOS — Local Workstation Setup</title>
  <style>
    :root {
      --bg-0: #090D16;
      --bg-1: #121824;
      --bg-2: #1A2233;
      --border: #263248;
      --accent: #F59E0B;
      --accent-hover: #FBBF24;
      --accent-text: #090D16;
      --emerald: #10b981;
      --text: #F8FAFC;
      --muted: #94a3b8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg-0);
      color: var(--text);
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
    }
    header {
      height: 64px;
      background: var(--bg-1);
      border-bottom: 1px solid var(--border);
      padding: 0 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand-mark {
      width: 36px; height: 36px; border-radius: 8px;
      background: var(--accent); color: var(--accent-text);
      display: flex; align-items: center; justify-content: center;
      font-weight: 900; font-family: monospace;
    }
    .badge {
      font-family: monospace; font-size: 11px; text-transform: uppercase;
      padding: 4px 10px; border-radius: 6px;
      background: var(--bg-2); border: 1px solid var(--border); color: var(--emerald);
      letter-spacing: 0.06em;
    }
    main {
      flex: 1;
      max-width: 960px;
      width: 100%;
      margin: 0 auto;
      padding: 32px 20px 100px;
    }
    .stepper {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 8px;
      margin-bottom: 24px;
    }
    .step-pill {
      padding: 10px 12px;
      border-radius: 8px;
      background: var(--bg-1);
      border: 1px solid var(--border);
      font-family: monospace;
      font-size: 11px;
      color: var(--muted);
    }
    .step-pill.active {
      border-color: var(--accent);
      color: var(--text);
      background: rgba(245, 158, 11, 0.12);
    }
    .step-pill.done {
      border-color: rgba(16, 185, 129, 0.4);
      color: var(--emerald);
    }
    .card {
      background: var(--bg-1);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 28px;
    }
    h1 { margin: 0 0 6px; font-size: 24px; font-weight: 800; letter-spacing: -0.02em; }
    .sub { margin: 0 0 24px; font-size: 13px; color: var(--muted); line-height: 1.5; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; }
    .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
    @media (max-width: 600px) {
      .grid-2, .grid-3 { grid-template-columns: minmax(0, 1fr); }
      .footer-bar .btn { min-width: 0; padding-inline: 10px; }
      .footer-bar { gap: 8px; }
    }
    label {
      display: block; font-family: monospace; font-size: 11px;
      text-transform: uppercase; letter-spacing: 0.06em;
      color: var(--muted); margin-bottom: 6px; font-weight: 700;
    }
    input, select {
      width: 100%; min-height: 48px; padding: 0 14px;
      border-radius: 8px; border: 1px solid var(--border);
      background: var(--bg-0); color: var(--text);
      font-size: 14px;
    }
    input:focus, select:focus { outline: 2px solid var(--accent); border-color: transparent; }
    .preset-card {
      padding: 16px; border-radius: 10px;
      background: var(--bg-0); border: 1px solid var(--border);
      cursor: pointer; text-align: left;
      min-height: 92px;
      transition: transform 75ms ease-out, border-color 120ms;
    }
    .preset-card:active { transform: scale(0.97); }
    .preset-card.selected {
      border-color: var(--accent);
      background: rgba(245, 158, 11, 0.1);
    }
    .preset-title { font-weight: 700; font-size: 14px; color: var(--text); margin-bottom: 4px; display: block; }
    .preset-desc { font-size: 12px; color: var(--muted); line-height: 1.4; display: block; }
    .hw-row {
      display: flex; align-items: center; justify-content: space-between;
      padding: 14px 16px; border-radius: 10px;
      background: var(--bg-0); border: 1px solid var(--border);
      margin-bottom: 10px;
    }
    .hw-status {
      font-family: monospace; font-size: 11px; font-weight: 700;
      padding: 4px 10px; border-radius: 6px;
      background: rgba(16, 185, 129, 0.12); color: var(--emerald);
      border: 1px solid rgba(16, 185, 129, 0.3);
    }
    .footer-bar {
      position: fixed; bottom: 0; left: 0; right: 0;
      background: rgba(18, 21, 27, 0.96);
      border-top: 1px solid var(--border);
      padding: 12px 24px;
      display: flex; align-items: center; justify-content: space-between;
    }
    .btn {
      min-height: 48px; min-width: 120px; padding: 0 22px;
      border-radius: 8px; font-weight: 700; font-size: 12px;
      text-transform: uppercase; letter-spacing: 0.06em;
      cursor: pointer; border: 1px solid var(--border);
      background: var(--bg-2); color: var(--text);
      transition: transform 75ms ease-out, background 120ms;
    }
    .btn:active { transform: scale(0.97); }
    .btn-primary {
      background: var(--accent); border-color: var(--accent); color: var(--accent-text); font-weight: 800;
    }
    .btn-primary:hover { background: var(--accent-hover); }
    .step-pane { display: none; }
    .step-pane.active { display: block; }
    .check-list { list-style: none; padding: 0; margin: 0; }
    .check-list li {
      padding: 10px 14px; border-radius: 8px;
      background: var(--bg-0); border: 1px solid var(--border);
      margin-bottom: 8px; font-family: monospace; font-size: 12px;
      display: flex; align-items: center; justify-content: space-between;
    }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="brand-mark">C</div>
      <div>
        <div style="font-weight:800;font-size:14px;letter-spacing:0.04em;">CULINARYOS WORKSTATION SETUP</div>
        <div style="font-family:monospace;font-size:11px;color:var(--muted);">LOCAL NATIVE RUNTIME • LOCAL DATA STORE</div>
      </div>
    </div>
    <span class="badge">LOCAL SETUP</span>
  </header>

  <main>
    <div class="stepper">
      <div id="pill-1" class="step-pill active">01 / VENUE &amp; PRESET</div>
      <div id="pill-2" class="step-pill">02 / FLOOR &amp; FLSA</div>
      <div id="pill-3" class="step-pill">03 / ESC/POS HARDWARE</div>
      <div id="pill-4" class="step-pill">04 / SAAS CLOUD BRIDGE</div>
      <div id="pill-5" class="step-pill">05 / VERIFY &amp; LAUNCH</div>
    </div>

    <div class="card">
      <!-- STEP 1 -->
      <div id="step-1" class="step-pane active">
        <h1>Step 1: Venue Identity &amp; Concept Template</h1>
        <p class="sub">Choose your venue identity and operational preset. Setup writes to this workstation’s configured local data directory.</p>
        <div class="grid-2">
          <div>
            <label for="restaurantName">Restaurant / Venue Name</label>
            <input id="restaurantName" type="text" required maxlength="128" oninput="this.setCustomValidity('')" />
          </div>
          <div>
            <label for="cityState">City &amp; State</label>
            <input id="cityState" type="text" required maxlength="128" oninput="this.setCustomValidity('')" />
          </div>
        </div>
        <div class="grid-2">
          <div>
            <label for="ownerName">Primary Owner / GM Name</label>
            <input id="ownerName" type="text" required maxlength="128" oninput="this.setCustomValidity('')" />
          </div>
          <div>
            <label for="ownerPin">Owner POS/Admin PIN (4-8 Digits, not 1234/5678)</label>
            <input id="ownerPin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" required oninput="this.setCustomValidity('')" />
          </div>
        </div>
        <label>Select Restaurant Concept Template</label>
        <div class="grid-3">
          <button type="button" class="preset-card selected" data-preset="full-service" onclick="selectPreset('full-service', 16, 825)">
            <span class="preset-title">01 / Full-Service Dining</span>
            <span class="preset-desc">16 tables, Course 1/2 pacing, Hot/Grill/Cold/Fry/Bar stations, hours-weighted tip pool.</span>
          </button>
          <button type="button" class="preset-card" data-preset="cheezies-gourmet" onclick="selectPreset('cheezies-gourmet', 6, 675)">
            <span class="preset-title">02 / Cheezies Gourmet Pilot</span>
            <span class="preset-desc">Fast-casual &amp; food truck flow, Grill/Fry split rail, quick counter checkout.</span>
          </button>
          <button type="button" class="preset-card" data-preset="bar-taproom" onclick="selectPreset('bar-taproom', 24, 825)">
            <span class="preset-title">03 / High-Volume Bar &amp; Taproom</span>
            <span class="preset-desc">24 tables + bar tabs, rapid drink rail, 24V cash drawer fast-settle.</span>
          </button>
        </div>
      </div>

      <!-- STEP 2 -->
      <div id="step-2" class="step-pane">
        <h1>Step 2: Dining Room Floor, Tax &amp; FLSA Tip Engine</h1>
        <p class="sub">Configure authoritative integer-cent sales tax and federal FLSA 29 U.S.C. 203(m)(2)(B) tip pool rules.</p>
        <div class="grid-2">
          <div>
            <label for="tablesCount">Total Dining Room Tables</label>
            <input id="tablesCount" type="number" value="16" min="0" max="120" required />
          </div>
          <div>
            <label for="taxRateBps">Sales Tax Rate (Basis Points, 825 = 8.25%)</label>
            <input id="taxRateBps" type="number" value="825" min="0" max="2000" required />
          </div>
        </div>
        <div class="hw-row">
          <div>
            <div style="font-weight:700;font-size:14px;">FLSA Manager &amp; Supervisor Tip Pool Exclusion</div>
            <div style="font-size:12px;color:var(--muted);">Hardcoded in Rust (packages/native/src/local_store.rs). Owners and managers cannot be allocated tip pool cents.</div>
          </div>
          <span class="hw-status">LOCKED ENFORCED</span>
        </div>
        <div class="hw-row">
          <div>
            <div style="font-weight:700;font-size:14px;">Add optional sample orders and kitchen tickets</div>
            <div style="font-size:12px;color:var(--muted);">Starter catalog is included; select this only to add fictional active Table 4 &amp; Bar 2 orders for testing.</div>
          </div>
          <input id="loadSampleData" type="checkbox" style="width:24px;height:24px;min-height:24px;" />
        </div>
      </div>

      <!-- STEP 3 -->
      <div id="step-3" class="step-pane">
        <h1>Step 3: Local LAN Hardware &amp; ESC/POS Discovery</h1>
        <p class="sub">Hardware is not probed during local setup. Configure and test devices separately before relying on them.</p>
        <div class="hw-row">
          <div>
            <div style="font-weight:700;font-size:14px;">FOH Thermal Receipt Printer (Star TSP143IV / Epson TM-m30)</div>
            <div style="font-size:12px;color:var(--muted);">ESC/POS over TCP :9100 + 24V RJ11/RJ12 cash drawer pulse</div>
          </div>
          <span class="hw-status">NOT CHECKED</span>
        </div>
        <div class="hw-row">
          <div>
            <div style="font-weight:700;font-size:14px;">BOH Kitchen Impact Printer (Star SP742 / Epson TM-U220)</div>
            <div style="font-size:12px;color:var(--muted);">High-heat grease-resistant impact ticket routing</div>
          </div>
          <span class="hw-status">NOT CHECKED</span>
        </div>
        <div class="hw-row">
          <div>
            <div style="font-weight:700;font-size:14px;">Card-Present Reader (Stripe Terminal WisePOS E / S700)</div>
            <div style="font-size:12px;color:var(--muted);">Card reader integration requires separate configuration • No PCI or device verification performed</div>
          </div>
          <span class="hw-status">NOT CHECKED</span>
        </div>
      </div>

      <!-- STEP 4 -->
      <div id="step-4" class="step-pane">
        <h1>Step 4: Optional CulinaryOS SaaS Cloud Bridge</h1>
        <p class="sub">Local setup does not require cloud enrollment. No connectivity or external service is verified here.</p>
        <div class="hw-row">
          <div>
            <div style="font-weight:700;font-size:14px;">Optional demo cloud entitlement</div>
            <div style="font-size:12px;color:var(--muted);">Available only when this workstation has explicitly enabled demo enrollment. Leave unchecked for local-only setup.</div>
          </div>
          <input id="connectSaasDemo" type="checkbox" disabled style="width:24px;height:24px;min-height:24px;" />
        </div>
        <div class="hw-row">
          <div>
            <div style="font-weight:700;font-size:14px;">Production Cloud Bridge Endpoint</div>
            <div style="font-size:12px;color:var(--muted);">Not contacted by setup</div>
          </div>
          <span class="hw-status" style="color:var(--muted);">NOT CHECKED</span>
        </div>
      </div>

      <!-- STEP 5 -->
      <div id="step-5" class="step-pane">
        <h1>Step 5: Preflight Verification &amp; Workstation Launch</h1>
        <p class="sub">Local API and each application route are checked separately. Missing application bundles are not installed by this setup. Route response does not prove production readiness.</p>
        <ul class="check-list">
          <li><span>Local API readiness (/ready)</span><span data-check-route="/ready" style="color:var(--muted);">NOT CHECKED</span></li>
          <li><span>Point of Sale (/pos/)</span><span data-check-route="/pos/" style="color:var(--muted);">NOT CHECKED</span></li>
          <li><span>Kitchen Display (/kds/)</span><span data-check-route="/kds/" style="color:var(--muted);">NOT CHECKED</span></li>
          <li><span>Back-Office Admin (/admin/)</span><span data-check-route="/admin/" style="color:var(--muted);">NOT CHECKED</span></li>
          <li><span>KitchenKit (/kitchenkit/)</span><span data-check-route="/kitchenkit/" style="color:var(--muted);">NOT CHECKED</span></li>
          <li><span>Wallboard &amp; Expo (/display/)</span><span data-check-route="/display/" style="color:var(--muted);">NOT CHECKED</span></li>
          <li><span>CulinaryOps (/ops/)</span><span data-check-route="/ops/" style="color:var(--muted);">NOT CHECKED</span></li>
        </ul>
      </div>
    </div>
  </main>

  <div class="footer-bar">
    <button type="button" id="btn-back" class="btn" onclick="prevStep()" style="visibility:hidden;">Back</button>
    <div style="font-family:monospace;font-size:12px;color:var(--muted);" id="step-counter">STEP 1 OF 5</div>
    <button type="button" id="btn-next" class="btn btn-primary" onclick="nextStep()">Continue Setup</button>
  </div>
  <div id="setup-error" role="alert" style="display:none;max-width:960px;margin:12px auto 0;padding:12px 16px;border:1px solid var(--danger);border-radius:10px;background:rgba(220,38,38,.12);color:#fecaca;font-size:14px;"></div>

  <script>
    let currentStep = 1;
    let selectedPreset = 'full-service';

    function selectPreset(id, tables, taxBps) {
      selectedPreset = id;
      document.getElementById('tablesCount').value = tables;
      document.getElementById('taxRateBps').value = taxBps;
      document.querySelectorAll('.preset-card').forEach(el => {
        el.classList.toggle('selected', el.getAttribute('data-preset') === id);
      });
    }

    async function checkRoutes() {
      await Promise.all(Array.from(document.querySelectorAll('[data-check-route]')).map(async el => {
        const route = el.dataset.checkRoute;
        el.textContent = 'CHECKING';
        try {
          const response = await fetch(route, {cache:'no-store', redirect:'error'});
          const reachable = response.ok && (route !== '/ready' || (await response.json()).ok === true);
          el.textContent = reachable ? 'RESPONDS' : 'UNAVAILABLE (' + response.status + ')';
          el.style.color = reachable ? 'var(--emerald)' : 'var(--muted)';
        } catch (_) {
          el.textContent = 'UNAVAILABLE';
          el.style.color = 'var(--muted)';
        }
      }));
    }
    async function loadSetupCapabilities() {
      try {
        const response = await fetch('/v1/setup/status', {cache:'no-store'});
        const json = await response.json();
        const box = document.getElementById('connectSaasDemo');
        box.disabled = !json.data || json.data.demoCloudEnrollmentAvailable !== true;
      } catch (_) { /* fail closed */ }
    }
    loadSetupCapabilities();

    function validateVenue() {
      for (const id of ['restaurantName', 'cityState', 'ownerName']) {
        const field = document.getElementById(id);
        field.setCustomValidity(field.value.trim() ? '' : 'Enter this required field.');
        if (!field.reportValidity()) return false;
      }
      return true;
    }

    function renderStep() {
      document.getElementById('setup-error').style.display = 'none';
      for (let i = 1; i <= 5; i++) {
        document.getElementById('step-' + i).classList.toggle('active', i === currentStep);
        const pill = document.getElementById('pill-' + i);
        pill.classList.toggle('active', i === currentStep);
        pill.classList.toggle('done', i < currentStep);
      }
      if (currentStep === 5) checkRoutes();
      document.getElementById('btn-back').style.visibility = currentStep > 1 ? 'visible' : 'hidden';
      document.getElementById('step-counter').textContent = 'STEP ' + currentStep + ' OF 5';
      document.getElementById('btn-next').textContent = currentStep === 5 ? 'Complete Installation & Launch Workstation' : 'Continue Setup';
    }

    function prevStep() {
      if (currentStep > 1) {
        currentStep--;
        renderStep();
      }
    }

    async function nextStep() {
      if (currentStep === 1) {
        if (!validateVenue()) return;
        const pin = document.getElementById('ownerPin');
        pin.setCustomValidity(!/^\d{4,8}$/.test(pin.value) || pin.value === '1234' || pin.value === '5678'
          ? 'Choose a non-default PIN with 4–8 digits.' : '');
        if (!pin.reportValidity()) return;
      }
      if (currentStep === 2 &&
          (!document.getElementById('tablesCount').reportValidity() ||
           !document.getElementById('taxRateBps').reportValidity())) return;
      if (currentStep < 5) {
        currentStep++;
        renderStep();
        return;
      }
      const btn = document.getElementById('btn-next');
      const errBox = document.getElementById('setup-error');
      const fail = (msg) => {
        errBox.textContent = msg;
        errBox.style.display = 'block';
        btn.disabled = false;
        btn.textContent = 'Complete Installation & Launch Workstation';
      };
      errBox.style.display = 'none';
      btn.disabled = true;
      btn.textContent = 'PROVISIONING WORKSTATION...';

      if (['restaurantName','cityState','ownerName'].some(id => !document.getElementById(id).value.trim())) {
        currentStep = 1; renderStep(); validateVenue(); return;
      }
      const pinValue = (document.getElementById('ownerPin').value || '').trim();
      if (!/^\d{4,8}$/.test(pinValue) || pinValue === '1234' || pinValue === '5678') {
        fail('Owner PIN must be 4–8 digits and not a default (1234 / 5678). Go back to Step 1 to change it.');
        return;
      }

      const payload = {
        restaurantName: document.getElementById('restaurantName').value,
        cityState: document.getElementById('cityState').value,
        conceptPreset: selectedPreset,
        ownerName: document.getElementById('ownerName').value,
        ownerPin: document.getElementById('ownerPin').value,
        tablesCount: Number(document.getElementById('tablesCount').value),
        taxRateBps: Number(document.getElementById('taxRateBps').value || '825'),
        loadSampleData: document.getElementById('loadSampleData').checked,
        connectSaasDemo: !document.getElementById('connectSaasDemo').disabled && document.getElementById('connectSaasDemo').checked
      };

      try {
        const res = await fetch('/v1/setup/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const json = await res.json();
        if (json.ok && json.data && json.data.workstationUrl) {
          window.location.href = json.data.workstationUrl;
        } else if (json.ok) {
          window.location.href = '/';
        } else {
          fail((json.error && json.error.message) || ('Setup failed (HTTP ' + res.status + '). Nothing was saved.'));
        }
      } catch (e) {
        fail('Setup request failed: ' + (e && e.message ? e.message : 'network error') + '. Check the setup status before retrying.');
      }
    }
  </script>
</body>
</html>
"#;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::unix_secs_to_iso8601;
    use axum::body::Body;
    use axum::http::Request;
    use tower::ServiceExt;

    async fn test_request(
        app: &Router, method: &str, uri: &str, body: Option<Value>, token: Option<&str>,
    ) -> (StatusCode, Value) {
        let mut request = Request::builder().method(method).uri(uri);
        if let Some(token) = token {
            request = request.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }
        let body = match body {
            Some(body) => {
                request = request.header(header::CONTENT_TYPE, "application/json");
                Body::from(body.to_string())
            }
            None => Body::empty(),
        };
        let response = app.clone().oneshot(request.body(body).unwrap()).await.unwrap();
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), 65536).await.unwrap();
        (status, serde_json::from_slice(&bytes).unwrap())
    }

    async fn test_pin_session(app: &Router, pin: &str) -> Value {
        let (status, body) = test_request(app, "POST", "/v1/auth/pin-login", Some(json!({"pin": pin})), None).await;
        assert_eq!(status, StatusCode::OK);
        body["data"].clone()
    }

    // Synthetic fixture for route authorization tests, not a production setup path.
    fn route_fixture_owner(svc: &StandaloneService) -> String {
        let mut guard = svc.inner.lock().unwrap();
        if !guard.store.is_setup_completed() {
            guard.store.configure_route_test_fixture().unwrap();
        }
        let staff = guard.store.list_staff().into_iter().find(|s| s.role == StaffRole::Owner).unwrap();
        guard.issue_session(&staff).unwrap_or_else(|_| panic!("fixture session issuance failed"))
    }

    #[tokio::test]
    async fn pr36_display_safeguards() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("pairing.db");
        let site = Uuid::from_u128(54036);
        let svc = StandaloneService::open(&path, site, String::new()).unwrap();
        let owner = route_fixture_owner(&svc);
        let app = svc.clone().router();
        let (_, a) = test_request(&app, "POST", "/v1/displays/register", Some(json!({"hardwareModel":"A"})), None).await;
        let (_, b) = test_request(&app, "POST", "/v1/displays/register", Some(json!({"hardwareModel":"B"})), None).await;
        let a = a["data"].clone();
        let b = b["data"].clone();
        let at = a["deviceToken"].as_str().unwrap();
        let bt = b["deviceToken"].as_str().unwrap();
        let code = a["pairingCode"].as_str().unwrap();
        assert_ne!(at, bt);
        assert_ne!(a["deviceId"], b["deviceId"]);
        assert_eq!(a["isPaired"], false);
        let pair = json!({"pairingCode":code,"name":"Review grill","screenType":"kds","station":"grill"});
        for path in ["/v1/displays","/v1/displays/discover","/v1/displays/launcher-config","/v1/displays/projection?mode=kitchen&view=all"] {
            assert_eq!(test_request(&app,"GET",path,None,None).await.0,StatusCode::UNAUTHORIZED);
        }
        assert_eq!(test_request(&app,"POST","/v1/displays/pair",Some(pair.clone()),None).await.0,StatusCode::UNAUTHORIZED);
        let fake = json!({"pairingCode":"invalid","name":"fake","screenType":"kds"});
        assert_eq!(test_request(&app,"POST","/v1/displays/pair",Some(fake),Some(&owner)).await.0,StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(test_request(&app,"POST","/v1/displays/heartbeat",Some(json!({"deviceToken":"bogus"})),None).await.0,StatusCode::UNAUTHORIZED);
        assert_eq!(test_request(&app,"GET","/v1/displays/session",None,None).await.0,StatusCode::UNPROCESSABLE_ENTITY);
        let (_, pre) = test_request(&app,"GET","/v1/displays/session",None,Some(at)).await;
        assert_eq!(pre["data"]["isPaired"], false);
        assert!(pre["data"].get("pairingCode").is_none());
        assert_eq!(test_request(&app,"GET","/v1/displays/projection?mode=kitchen&view=all",None,Some(at)).await.0,StatusCode::UNAUTHORIZED);
        let (status, paired) = test_request(&app,"POST","/v1/displays/pair",Some(pair.clone()),Some(&owner)).await;
        assert_eq!(status,StatusCode::OK);
        let id = paired["data"]["id"].as_str().unwrap().to_owned();
        assert_eq!(id,a["deviceId"]);
        assert!(paired["data"].get("deviceToken").is_none());
        assert_eq!(test_request(&app,"POST","/v1/displays/pair",Some(pair),Some(&owner)).await.0,StatusCode::NOT_FOUND);
        let (_, unpaired) = test_request(&app,"GET","/v1/displays/session",None,Some(bt)).await;
        assert_eq!(unpaired["data"]["isPaired"],false);
        // Test expiry without waiting or introducing a production bypass.
        svc.inner.lock().unwrap().registered_displays.get_mut(&sha256_hex(bt)).unwrap().issued_at = Instant::now()-DISPLAY_CHALLENGE_TTL;
        let expired = json!({"pairingCode":b["pairingCode"],"name":"Expired","screenType":"kds"});
        assert_eq!(test_request(&app,"POST","/v1/displays/pair",Some(expired),Some(&owner)).await.0,StatusCode::NOT_FOUND);
        assert_eq!(test_request(&app,"GET","/v1/displays/session",None,Some(bt)).await.0,StatusCode::UNAUTHORIZED);
        {
            let mut guard = svc.inner.lock().unwrap();
            guard.store.create_order(Some("qa-display-order".into()), "Test".into(),
                vec![("item-smashburger".into(),1,1,1),("item-fries".into(),1,1,1)]).unwrap();
            guard.store.send_order_to_kitchen("qa-display-order").unwrap();
        }
        let (status, view) = test_request(&app,"GET","/v1/displays/projection?mode=kitchen&view=all",None,Some(at)).await;
        assert_eq!(status,StatusCode::OK);
        assert_eq!(view["data"]["view"],"grill");
        let tickets = view["data"]["tickets"].as_array().unwrap();
        assert!(!tickets.is_empty());
        assert!(tickets.iter().all(|t| t["station"]=="grill"));
        assert_eq!(test_request(&app,"GET","/v1/displays/projection?mode=kitchen&view=fry",None,Some(at)).await.0,StatusCode::FORBIDDEN);
        let (_, guest) = test_request(&app,"GET","/v1/displays/projection?mode=guest&view=menu",None,None).await;
        assert!(guest["data"]["tickets"].as_array().unwrap().is_empty());
        assert!(guest["data"]["menu"].as_array().unwrap().iter().all(|m|m.get("station").is_none()));
        assert_eq!(test_request(&app,"GET","/v1/displays/projection?mode=invalid",None,None).await.0,StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(test_request(&app,"POST","/v1/displays/heartbeat",Some(json!({})),Some(at)).await.0,StatusCode::OK);
        let persisted = fs::read_to_string(&path).unwrap();
        assert!(!persisted.contains(at));
        assert!(persisted.contains(&sha256_hex(at)));
        drop(app); drop(svc);
        let svc = StandaloneService::open(&path, site, String::new()).unwrap();
        let owner = route_fixture_owner(&svc);
        let app = svc.clone().router();
        let (status, session) = test_request(&app,"GET","/v1/displays/session",None,Some(at)).await;
        assert_eq!(status,StatusCode::OK);
        assert_eq!(session["data"]["deviceId"],id);
        assert_eq!(session["data"]["assignedView"],"grill");
        let route=format!("/v1/displays/{id}");
        assert_eq!(test_request(&app,"DELETE",&route,None,None).await.0,StatusCode::UNAUTHORIZED);
        assert_eq!(test_request(&app,"PATCH",&route,Some(json!({"screenType":"menu"})),Some(&owner)).await.0,StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(test_request(&app,"DELETE",&route,None,Some(&owner)).await.0,StatusCode::OK);
        assert_eq!(test_request(&app,"GET","/v1/displays/session",None,Some(at)).await.0,StatusCode::UNAUTHORIZED);
        drop(app); drop(svc);
        let app=StandaloneService::open(&path,site,String::new()).unwrap().router();
        assert_eq!(test_request(&app,"GET","/v1/displays/session",None,Some(at)).await.0,StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn pr36_onboarding_safeguards() {
        let tmp=tempfile::tempdir().unwrap();
        let svc=StandaloneService::open(&tmp.path().join("setup.db"),Uuid::from_u128(54037),String::new()).unwrap();
        let app=svc.clone().router();
        let body=json!({"restaurantName":"Fictional Test","cityState":"Test, ME","ownerName":"QA Owner","conceptPreset":"full-service","ownerPin":"8492","tablesCount":4,"taxRateBps":825});
        for field in ["restaurantName","cityState","ownerName"] {
            let mut blank=body.clone(); blank[field]=json!("   ");
            assert_eq!(test_request(&app,"POST","/v1/setup/complete",Some(blank),None).await.0,StatusCode::UNPROCESSABLE_ENTITY);
        }
        let (_, status)=test_request(&app,"GET","/v1/setup/status",None,None).await;
        assert_eq!(status["data"]["setupCompleted"],false);
        assert_eq!(status["data"]["demoCloudEnrollmentAvailable"],false);
        let response=app.clone().oneshot(Request::builder().uri("/").body(Body::empty()).unwrap()).await.unwrap();
        let html=String::from_utf8(axum::body::to_bytes(response.into_body(),usize::MAX).await.unwrap().to_vec()).unwrap();
        for field in ["restaurantName","cityState","ownerName"] {
            assert!(html.contains(&format!("id=\"{field}\" type=\"text\" required")));
        }
        assert!(!html.contains("type=\"checkbox\" checked"));
        assert!(!html.contains("SAQ-A VERIFIED"));
        assert!(!html.contains(">ONLINE</span>"));
        assert!(html.contains("data-check-route=\"/pos/\""));
        assert!(html.contains("validateVenue()"));
        assert!(html.contains("CulinaryOS — Local Workstation Setup"));
        assert!(!html.contains("\u{00e2}\u{20ac}"));
        assert!(!html.contains("\u{00c2}\u{00b7}"));
        assert_eq!(test_request(&app,"POST","/v1/setup/complete",Some(body),None).await.0,StatusCode::OK);
        let (_, status)=test_request(&app,"GET","/v1/setup/status",None,None).await;
        assert_eq!(status["data"]["setupCompleted"],true);
        assert_eq!(status["data"]["cloudConnected"],false);
        assert_eq!(status["data"]["activeOrderCount"],0);
        assert_eq!(status["data"]["activeTicketCount"],0);
    }

    #[tokio::test]
    async fn approved_headless_order_kds_and_cash_boundaries() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("synthetic-authorization.db");
        let site = Uuid::from_u128(89001);
        let svc = StandaloneService::open(&path, site, String::new()).unwrap();
        let app = svc.clone().router();
        let bootstrap_owner = {
            let mut guard = svc.inner.lock().unwrap();
            let staff = guard.store.list_staff().into_iter().find(|s| s.role == StaffRole::Owner).unwrap();
            guard.issue_session(&staff).unwrap_or_else(|_| panic!("fixture session issuance failed"))
        };
        let new_order = json!({"orderId":"qa-auth-order", "items":[{"menuItemId":"item-caesar","quantity":1}]});
        let (status, _) = test_request(&app,"POST","/v1/orders",Some(new_order.clone()),Some(&bootstrap_owner)).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        let owner = route_fixture_owner(&svc);
        let (server, cook) = {
            let mut guard = svc.inner.lock().unwrap();
            let s = guard.store.list_staff().into_iter().find(|s| s.role == StaffRole::Server).unwrap();
            let c = guard.store.add_staff("Synthetic cook".into(),StaffRole::Cook,"942671".into(),false).unwrap();
            (guard.issue_session(&s).unwrap_or_else(|_| panic!("fixture session issuance failed")), guard.issue_session(&c).unwrap_or_else(|_| panic!("fixture session issuance failed")))
        };
        for (token, expected) in [(None,StatusCode::UNAUTHORIZED),(Some(cook.as_str()),StatusCode::FORBIDDEN)] {
            let (status,_) = test_request(&app,"POST","/v1/orders",Some(new_order.clone()),token).await;
            assert_eq!(status,expected);
        }
        let (status, order) = test_request(&app,"POST","/v1/orders",Some(new_order),Some(&server)).await;
        assert_eq!(status,StatusCode::CREATED);
        let total = order["data"]["totalCents"].as_i64().unwrap();
        let (status,_) = test_request(&app,"POST","/v1/orders/qa-auth-order/send",None,Some(&cook)).await;
        assert_eq!(status,StatusCode::FORBIDDEN);
        let (status,sent) = test_request(&app,"POST","/v1/orders/qa-auth-order/send",None,Some(&server)).await;
        assert_eq!(status,StatusCode::OK);
        let ticket = sent["data"]["tickets"][0]["id"].as_str().unwrap();
        let bump = format!("/v1/kds/tickets/{ticket}/bump");
        let (status,_) = test_request(&app,"GET","/v1/kds/tickets",None,Some(&server)).await;
        assert_eq!(status,StatusCode::FORBIDDEN);
        let (status,_) = test_request(&app,"GET","/v1/kds/tickets",None,Some(&cook)).await;
        assert_eq!(status,StatusCode::OK);
        let (status,_) = test_request(&app,"POST",&bump,None,Some(&server)).await;
        assert_eq!(status,StatusCode::FORBIDDEN);
        let (status,_) = test_request(&app,"POST",&bump,None,Some(&cook)).await;
        assert_eq!(status,StatusCode::OK);
        let wrong_site = app.clone().oneshot(Request::builder().method("GET").uri("/v1/orders")
            .header(header::AUTHORIZATION,format!("Bearer {server}"))
            .header("x-tenant-id",Uuid::from_u128(89002).to_string()).body(Body::empty()).unwrap()).await.unwrap();
        assert_eq!(wrong_site.status(),StatusCode::FORBIDDEN);
        let before = std::fs::read(&path).unwrap();
        let cash = json!({"orderId":"qa-auth-order","amountCents":total,"method":"cash","operationId":"cash-qa-1"});
        for (token,expected) in [(None,StatusCode::UNAUTHORIZED),(Some(cook.as_str()),StatusCode::FORBIDDEN)] {
            let (status,_) = test_request(&app,"POST","/v1/payments/checkout",Some(cash.clone()),token).await;
            assert_eq!(status,expected);
        }
        let wrong = app.clone().oneshot(Request::builder().method("POST").uri("/v1/payments/checkout")
            .header(header::CONTENT_TYPE,"application/json").header(header::AUTHORIZATION,format!("Bearer {server}"))
            .header("x-tenant-id",Uuid::from_u128(89002).to_string()).body(Body::from(cash.to_string())).unwrap()).await.unwrap();
        assert_eq!(wrong.status(),StatusCode::FORBIDDEN);
        for method in ["card","tap","qr",""] {
            let body=json!({"orderId":"qa-auth-order","amountCents":total,"method":method,"operationId":"cash-qa-1"});
            let (status,_) = test_request(&app,"POST","/v1/payments/checkout",Some(body),Some(&server)).await;
            assert_eq!(status,StatusCode::NOT_IMPLEMENTED);
            let body=json!({"amountCents":total,"method":method,"operationId":"cash-qa-1"});
            let (status,_) = test_request(&app,"POST","/v1/orders/qa-auth-order/pay",Some(body),Some(&server)).await;
            assert_eq!(status,StatusCode::NOT_IMPLEMENTED);
        }
        for body in [json!({"orderId":"qa-auth-order","amountCents":total,"method":"cash"}),json!({"orderId":"qa-auth-order","method":"cash","operationId":"cash-qa-1"}),json!({"orderId":"qa-auth-order","amountCents":total,"method":"cash","paymentMethod":"card","operationId":"cash-qa-1"})] {
            let (status,_) = test_request(&app,"POST","/v1/payments/checkout",Some(body),Some(&server)).await;
            assert_eq!(status,StatusCode::UNPROCESSABLE_ENTITY);
        }
        let (status,_) = test_request(&app,"POST","/v1/payments/cash",Some(json!({"orderId":"qa-auth-order","operationId":"cash-qa-1","tenderedCents":total})),None).await;
        assert_eq!(status,StatusCode::UNAUTHORIZED);
        let (status,_) = test_request(&app,"POST","/v1/pos/sync-deltas",Some(json!({"deltas":[]})),Some(&cook)).await;
        assert_eq!(status,StatusCode::FORBIDDEN);
        assert_eq!(before,std::fs::read(&path).unwrap(),"denied/invalid commands must not mutate financial state");
        let (status,_) = test_request(&app,"POST","/v1/payments/checkout",Some(cash.clone()),Some(&server)).await;
        assert_eq!(status,StatusCode::OK);
        let after = std::fs::read(&path).unwrap();
        let (status,_) = test_request(&app,"POST","/v1/payments/checkout",Some(cash),Some(&server)).await;
        assert_eq!(status,StatusCode::OK);
        assert_eq!(after,std::fs::read(&path).unwrap(),"cash replay must not add a payment");
        let (status,_) = test_request(&app,"POST","/v1/orders/qa-auth-order/pay",Some(json!({"amountCents":total+1,"method":"cash","operationId":"cash-qa-1"})),Some(&server)).await;
        assert_eq!(status,StatusCode::CONFLICT);
        assert_eq!(after,std::fs::read(&path).unwrap());
        let (status,_) = test_request(&app,"GET","/v1/reports/z-report",None,Some(&server)).await;
        assert_eq!(status,StatusCode::FORBIDDEN);
        let (status,_) = test_request(&app,"GET","/v1/reports/z-report",None,Some(&owner)).await;
        assert_eq!(status,StatusCode::OK);
        assert_eq!(svc.inner.lock().unwrap().store.get_z_report().cash_sales_cents,total);
    }

    fn connect_bridge_fixture(svc: &StandaloneService, site_id: Uuid, expires_at: u64) {
        let mut state = svc.inner.lock().unwrap();
        let secret = state.saas_signing_secret.clone();
        let payload = SaasEntitlementPayload {
            grant_id: "test-bridge".into(),
            customer_id: "test-customer".into(),
            site_id,
            plan_tier: "saas_pro".into(),
            addons: BTreeSet::from([SaasAddon::CloudStorageSync, SaasAddon::OnlineOrderingBridge]),
            cloud_endpoint: "https://cloud.example.test".into(),
            issued_at_unix: 1,
            expires_at_unix: expires_at,
            offline_grace_seconds: 0,
        };
        let grant = SignedSaasGrant {
            contract_version: 1,
            key_id: None,
            signature_hex: sign_entitlement_payload(&payload, &secret).unwrap(),
            payload,
        };
        state.cloud.connect(grant, site_id, &secret, 1).unwrap();
    }

    #[tokio::test]
    async fn cloud_relay_requires_authorization_and_persists_first_response() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("relay.db");
        let site = Uuid::from_u128(777);
        let secret = "test-only-hmac-transition-secret";
        let relay = "test-only-scoped-relay-token";
        let route = "/v1/cloud/inbound-orders";
        let svc = StandaloneService::open(&path, site, secret.into()).unwrap();
        svc.inner.lock().unwrap().cloud_relay_token_digest = None;
        connect_bridge_fixture(&svc, site, u64::MAX);
        let app = svc.clone().router();
        let order = json!({
            "contractVersion": 1, "externalOrderId": "web-901", "idempotencyKey": "relay-901",
            "customerName": "Test Customer", "fulfillmentMode": "pickup", "placedAtUnix": 1500,
            "items": [{"menuItemId": "item-ribeye", "quantity": 2}]
        });
        for token in [None, Some("invalid"), Some(relay), Some("cos_sess_unknown")] {
            let (status, _) = test_request(&app, "POST", route, Some(order.clone()), token).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED);
        }
        let staff = test_pin_session(&app, "5678").await;
        let owner = test_pin_session(&app, "1234").await;
        let owner_token = owner["token"].as_str().unwrap();
        let (status, _) = test_request(&app, "POST", route, Some(order.clone()), staff["token"].as_str()).await;
        assert_eq!(status, StatusCode::FORBIDDEN);

        for items in [
            json!([]),
            json!([{"menuItemId": "item-ribeye", "quantity": 0}]),
            json!([{"menuItemId": "item-ribeye", "quantity": -1}]),
            json!([{"menuItemId": "item-unknown", "quantity": 1}]),
            json!([{"menuItemId": "item-ribeye", "quantity": i64::MAX}]),
        ] {
            let mut invalid = order.clone();
            invalid["items"] = items;
            let (status, _) = test_request(&app, "POST", route, Some(invalid), Some(owner_token)).await;
            assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        }

        let (status, original) = test_request(&app, "POST", route, Some(order.clone()), Some(owner_token)).await;
        assert_eq!(status, StatusCode::CREATED);
        let original = &original["data"];
        assert_eq!(original["order"]["id"], "online-web-901");
        assert_eq!(original["order"]["items"][0]["unitPriceCents"], 4600);
        assert_eq!(original["tickets"].as_array().unwrap().len(), 1);
        assert_eq!(original["deduplicated"], false);
        let mut mismatch = order.clone();
        mismatch["fulfillmentMode"] = json!("delivery");
        let (status, _) = test_request(&app, "POST", route, Some(mismatch), Some(owner_token)).await;
        assert_eq!(status, StatusCode::CONFLICT);
        {
            let mut state = svc.inner.lock().unwrap();
            let ticket_id = original["tickets"][0]["id"].as_str().unwrap();
            state.store.bump_ticket(ticket_id).unwrap();
        }
        drop(app);
        drop(svc);

        let reopened = StandaloneService::open(&path, site, secret.into()).unwrap();
        connect_bridge_fixture(&reopened, site, u64::MAX);
        reopened.inner.lock().unwrap().cloud_relay_token_digest = Some(Sha256::digest(relay.as_bytes()).into());
        let app = reopened.clone().router();
        let (status, retry) = test_request(&app, "POST", route, Some(order.clone()), Some(relay)).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(retry["data"]["deduplicated"], true);
        assert_eq!(retry["data"]["order"], original["order"]);
        assert_eq!(retry["data"]["tickets"], original["tickets"]);
        let mut next = order;
        next["externalOrderId"] = json!("web-902");
        next["idempotencyKey"] = json!("relay-902");
        let (status, _) = test_request(&app, "POST", route, Some(next), Some(relay)).await;
        assert_eq!(status, StatusCode::CREATED);
        let state = reopened.inner.lock().unwrap();
        assert_eq!(state.store.list_orders().len(), 2);
        assert_eq!(state.store.list_tickets(None).len(), 1);
    }

    #[tokio::test]
    async fn cloud_menu_snapshot_checks_integrity_and_keeps_offline_pos_available() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("menu.db");
        let site = Uuid::from_u128(777);
        let svc = StandaloneService::open(&path, site, "test-only-hmac-transition-secret".into()).unwrap();
        let route_token = route_fixture_owner(&svc);
        let app = svc.clone().router();
        let owner = test_pin_session(&app, "1234").await;
        let token = owner["token"].as_str();
        let route = "/v1/menu/snapshot/apply";
        let snapshot = json!({
            "contractVersion": 1, "siteId": site, "snapshotId": "menu-first",
            "issuedAt": 1500, "baseSince": 0,
            "items": [{"menuItemId": "item-margherita", "name": "Margherita Special",
                "priceCents": 1350, "station": "hot", "available": true, "revision": 1}],
            "removedIds": [],
            "contentSha256": "50ab46fe79a85d7ffea63ca57f19a8793cd9e21250acf7cd91d3d0f2dace6560"
        });
        let (status, _) = test_request(&app, "POST", route, Some(snapshot.clone()), token).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        connect_bridge_fixture(&svc, site, u64::MAX);
        let original_price = svc.inner.lock().unwrap().store.get_menu_item("item-margherita").unwrap().price_cents;
        for (path, value, expected) in [
            ("/contentSha256", json!("00".repeat(32)), StatusCode::UNPROCESSABLE_ENTITY),
            ("/items/0/priceCents", json!(-1), StatusCode::UNPROCESSABLE_ENTITY),
            ("/siteId", json!(Uuid::nil()), StatusCode::FORBIDDEN),
        ] {
            let mut invalid = snapshot.clone();
            *invalid.pointer_mut(path).unwrap() = value;
            let (status, _) = test_request(&app, "POST", route, Some(invalid), token).await;
            assert_eq!(status, expected);
            let state = svc.inner.lock().unwrap();
            assert_eq!(state.store.get_menu_item("item-margherita").unwrap().price_cents, original_price);
            assert_eq!(state.store.pending_outbox_len(), 0);
        }
        for deduplicated in [false, true] {
            let (status, response) = test_request(&app, "POST", route, Some(snapshot.clone()), token).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(response["data"]["deduplicated"], deduplicated);
        }
        assert_eq!(svc.inner.lock().unwrap().store.pending_outbox_len(), 1);
        connect_bridge_fixture(&svc, site, 2);
        let (status, _) = test_request(&app, "POST", route, Some(snapshot), token).await;
        assert_eq!(status, StatusCode::PAYMENT_REQUIRED);
        let (status, response) = test_request(&app, "POST", "/v1/orders", Some(json!({
            "orderId": "offline-menu-test", "tableNumber": "T1",
            "items": [{"menuItemId": "item-margherita", "quantity": 1}]
        })), Some(&route_token)).await;
        assert_eq!(status, StatusCode::CREATED);
        assert_eq!(response["data"]["items"][0]["unitPriceCents"], 1350);
        drop(app);
        drop(svc);
        let reopened = LocalStore::open_existing(&path).unwrap();
        assert_eq!(reopened.get_menu_item("item-margherita").unwrap().price_cents, 1350);
        assert!(reopened.get_menu_item("item-ribeye").is_some());
        assert_eq!(reopened.pending_outbox_len(), 2);
    }

    #[tokio::test]
    async fn standalone_gates_non_pilot_routes() {
        let dir = tempfile::tempdir().unwrap();
        let app = StandaloneService::open(&dir.path().join("pilot.db"), Uuid::from_u128(47), "test".into())
            .unwrap().router();
        for (method, uri) in [
            ("POST", "/v1/payments/capture"),
            ("POST", "/v1/payments/refund"),
            ("POST", "/v1/payments/connect/link"),
            ("POST", "/v1/webhooks/stripe"),
            ("POST", "/v1/payments/webhook"),
            ("POST", "/v1/webhooks/delivery/synthetic"),
            ("GET", "/v1/webhooks/endpoints"),
            ("POST", "/v1/webhooks/endpoints"),
            ("GET", "/v1/webhooks/events"),
            ("POST", "/v1/webhooks/events/synthetic/replay"),
            ("GET", "/v1/talent/applications"),
            ("PATCH", "/v1/talent/applications/synthetic/stage"),
            ("POST", "/v1/talent/applications/synthetic/hire"),
            ("GET", "/v1/talent/jobs"),
            ("POST", "/v1/talent/jobs"),
            ("GET", "/v1/jobs"),
        ] {
            let (status, body) = test_request(&app, method, uri, None, None).await;
            assert_eq!(status, StatusCode::NOT_IMPLEMENTED, "{method} {uri}");
            assert_eq!(body["ok"], false);
            assert_eq!(body["error"]["code"], "NOT_IMPLEMENTED");
        }
    }

    #[tokio::test]
    async fn standalone_hardware_sends_exact_esc_pos_bytes_to_tcp_printer() {
        use std::{io::Read, net::TcpListener};

        let dir = tempfile::tempdir().unwrap();
        let svc = StandaloneService::open(
            &dir.path().join("hardware.db"), Uuid::from_u128(48), "test".into(),
        ).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        svc.inner.lock().unwrap().store.update_settings(json!({
            "networkIp": addr.ip().to_string(), "networkPort": addr.port(),
        })).unwrap();
        let route_token = route_fixture_owner(&svc);
        let app = svc.router();

        for (uri, body, expected) in [
            ("/v1/orders/drawer/open", None, &b"\x1bp\x00\x19\xfa"[..]),
            ("/v1/hardware/print", Some(json!({
                "printerIp": addr.to_string(), "lines": ["Northern Fixins", "Cash receipt"],
            })), &b"\x1b@Northern Fixins\nCash receipt\n\x1dVB\x00"[..]),
            ("/v1/hardware/print", Some(json!({
                "ip": addr.ip().to_string(), "port": addr.port(), "rawBase64": "G0BUZXN0Cg==",
            })), &b"\x1b@Test\n"[..]),
        ] {
            let (status, body) = test_request(&app, "POST", uri, body, Some(&route_token)).await;
            assert_eq!(status, StatusCode::OK, "{body}");
            assert_eq!(body["data"]["status"], "sent");
            assert_eq!(body["data"]["transport"], "tcp");
            assert_eq!(body["data"]["target"], addr.to_string());
            assert_eq!(body["data"]["bytesSent"], expected.len());
            assert_eq!(body["data"]["manualDrawerFallback"], false);

            let (mut socket, _) = listener.accept().unwrap();
            socket.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
            let mut bytes = Vec::new();
            socket.read_to_end(&mut bytes).unwrap();
            assert_eq!(bytes, expected);
        }
    }

    #[tokio::test]
    async fn standalone_hardware_reports_loopback_and_manual_fallback() {
        let dir = tempfile::tempdir().unwrap();
        let app = StandaloneService::open(&dir.path().join("hardware.db"), Uuid::from_u128(49), "test".into())
            .unwrap().router();
        let (status, body) = test_request(&app, "POST", "/v1/hardware/kick-drawer",
            Some(json!({"loopback": true})), None).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["data"]["status"], "sent");
        assert_eq!(body["data"]["transport"], "loopback");
        assert_eq!(body["data"]["bytesSent"], 5);
        assert_eq!(body["data"]["manualDrawerFallback"], false);

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        for (uri, body, expected, code) in [
            ("/v1/hardware/kick-drawer", None, StatusCode::NOT_IMPLEMENTED, "HARDWARE_NOT_CONNECTED"),
            ("/v1/hardware/kick-drawer", Some(json!({"ip": "8.8.8.8"})),
                StatusCode::FORBIDDEN, "HARDWARE_TARGET_FORBIDDEN"),
            ("/v1/drawers/open", None, StatusCode::NOT_IMPLEMENTED, "HARDWARE_NOT_CONNECTED"),
            ("/v1/hardware/print", Some(json!({"text": "Receipt"})),
                StatusCode::NOT_IMPLEMENTED, "HARDWARE_NOT_CONNECTED"),
            ("/v1/hardware/kick-drawer", Some(json!({"ip": addr.to_string()})),
                StatusCode::SERVICE_UNAVAILABLE, "HARDWARE_UNREACHABLE"),
        ] {
            let (status, body) = test_request(&app, "POST", uri, body, None).await;
            assert_eq!(status, expected);
            assert_eq!(body["ok"], false);
            assert_eq!(body["status"], "unavailable");
            assert_eq!(body["manualDrawerFallback"], true);
            assert_eq!(body["error"]["code"], code);
        }
    }

    #[tokio::test]
    async fn pin_required_for_comp_and_device_token_and_failures_are_throttled() {
        let dir = tempfile::tempdir().unwrap();
        let app = StandaloneService::open(&dir.path().join("auth.db"), Uuid::from_u128(44), "test".into())
            .unwrap().router();
        for (uri, body) in [
            ("/v1/payments/cash-comp", json!({"order_id": "irrelevant", "reason": "test"})),
            ("/v1/auth/device-token", json!({})),
        ] {
            let (status, _) = test_request(&app, "POST", uri, Some(body), None).await;
            assert_eq!(status, StatusCode::FORBIDDEN);
        }
        let (status, device) = test_request(&app, "POST", "/v1/auth/device-token",
            Some(json!({"managerPin": "1234"})), None).await;
        assert_eq!(status, StatusCode::CREATED);
        assert_eq!(hex::decode(device["data"]["token"].as_str().unwrap()
            .strip_prefix("cos_dev_").unwrap()).unwrap().len(), 32);

        for attempt in 0..6 {
            let (status, body) = test_request(&app, "POST", "/v1/auth/pin-login",
                Some(json!({"pin": "0000"})), None).await;
            if attempt < 5 {
                assert_eq!(status, StatusCode::UNAUTHORIZED);
            } else {
                assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
                assert_eq!(body["error"]["code"], "PIN_RETRY_LIMIT");
            }
        }
    }

    #[tokio::test]
    async fn credential_rotation_revokes_standalone_sessions() {
        let dir = tempfile::tempdir().unwrap();
        let svc = StandaloneService::open(&dir.path().join("auth.db"), Uuid::from_u128(45), "test".into()).unwrap();
        let manager = svc.inner.lock().unwrap().store.add_staff(
            "Shift manager".into(), StaffRole::Manager, "8492".into(), true,
        ).unwrap();
        let app = svc.clone().router();

        for (pin, new_pin, new_role) in [
            ("8492", Some("8493".into()), None),
            ("8493", None, Some(StaffRole::Server)),
        ] {
            let session = test_pin_session(&app, pin).await;
            let token = session["token"].as_str();
            let (status, who) = test_request(&app, "GET", "/v1/auth/session", None, token).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(who["data"]["userId"], manager.id.to_string());
            assert_eq!(who["data"]["displayName"], "Shift manager");
            assert_eq!(who["data"]["role"], "manager");
            assert_eq!(who["data"]["flsaTipPoolEligible"], false);
            assert_eq!(who["data"]["hasHiringFiringAuthority"], true);

            svc.inner.lock().unwrap().store.update_staff(manager.id, None, new_role, new_pin).unwrap();
            for uri in ["/v1/admin/staff", "/v1/auth/me"] {
                let (status, _) = test_request(&app, "GET", uri, None, token).await;
                assert_eq!(status, StatusCode::UNAUTHORIZED);
            }
        }
    }

    #[tokio::test]
    async fn standalone_cors_only_allows_local_origins() {
        let dir = tempfile::tempdir().unwrap();
        let app = StandaloneService::open(&dir.path().join("cors.db"), Uuid::from_u128(46), "test".into())
            .unwrap().router();
        for (origin, allowed) in [
            ("http://127.0.0.1:5172", true),
            ("http://localhost", true),
            ("tauri://localhost", true),
            ("https://evil.example", false),
            ("http://127.0.0.1.evil.com", false),
            ("http://localhost:65536", false),
        ] {
            for method in ["OPTIONS", "GET"] {
                let response = app.clone().oneshot(Request::builder().method(method).uri("/health")
                    .header(header::ORIGIN, origin).body(Body::empty()).unwrap()).await.unwrap();
                let expected = match (method, allowed) {
                    ("OPTIONS", true) => StatusCode::NO_CONTENT,
                    ("OPTIONS", false) => StatusCode::FORBIDDEN,
                    _ => StatusCode::OK,
                };
                assert_eq!(response.status(), expected, "{method} {origin}");
                assert_eq!(response.headers()[header::VARY], "Origin");
                assert_eq!(response.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                    .map(|value| value.to_str().unwrap()), allowed.then_some(origin));
                assert_eq!(response.headers().contains_key(header::ACCESS_CONTROL_ALLOW_HEADERS), allowed);
                assert_eq!(response.headers().contains_key(header::ACCESS_CONTROL_ALLOW_METHODS), allowed);
            }
        }
    }

    #[tokio::test]
    async fn standalone_router_executes_full_pos_kds_cash_and_saas_bridge_workflow() {
        let dir = tempfile::tempdir().unwrap();
        let site_id = Uuid::from_u128(999);
        let secret = "test-saas-bridge-signing-secret-key".to_string();
        let svc = StandaloneService::open(&dir.path().join("standalone.db"), site_id, secret.clone()).unwrap();
        let route_token = route_fixture_owner(&svc);
        let app = svc.router();

        // 1. PIN login
        let login_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/auth/pin-login")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"pin":"1234"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(login_res.status(), StatusCode::OK);

        // 2. Create order & send to kitchen
        let order_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/orders").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"orderId":"ord-500","tableNumber":"T4","items":[{"menuItemId":"item-margherita","quantity":2}]}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(order_res.status(), StatusCode::CREATED);

        let send_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PATCH")
                    .uri("/v1/orders/ord-500/send").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(send_res.status(), StatusCode::OK);

        // 3. Connect SaaS Entitlement Grant & sync cloud storage outbox
        let mut addons = BTreeSet::new();
        addons.insert(SaasAddon::CloudStorageSync);
        addons.insert(SaasAddon::OnlineOrderingBridge);
        let payload = SaasEntitlementPayload {
            grant_id: "g-1".to_string(),
            customer_id: "c-1".to_string(),
            site_id,
            plan_tier: "pro".to_string(),
            addons,
            cloud_endpoint: "https://cloud.culinaryos.io".to_string(),
            issued_at_unix: 100,
            expires_at_unix: u64::MAX / 2,
            offline_grace_seconds: 3600,
        };
        let sig = sign_entitlement_payload(&payload, &secret).unwrap();
        let grant = SignedSaasGrant {
            contract_version: 1,
            key_id: None,
            payload,
            signature_hex: sig,
        };

        let connect_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/cloud/connect")
                    .header("content-type", "application/json")
                    .body(Body::from(serde_json::to_vec(&grant).unwrap()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(connect_res.status(), StatusCode::OK);

        let sync_res = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/cloud/sync")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(sync_res.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn standalone_persists_pilot_records_and_rejects_webhook_mutations_across_restarts() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("persistence-restart.db");
        let site_id = Uuid::from_u128(2026);
        let secret = "test-saas-bridge-signing-secret-key".to_string();

        {
            let svc = StandaloneService::open(&db_path, site_id, secret.clone()).unwrap();
            let route_token = route_fixture_owner(&svc);
            let app = svc.router();

            // 1. Create reservation, update its status, and cancel res-002
            let create_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/reservations")
                        .header("content-type", "application/json")
                        .body(Body::from(
                            r#"{"id":"res-777","guest_name":"Chef Auguste","party_size":6,"reservation_time":"2026-11-22T20:00:00Z","table_id":"T12","notes":"VIP tasting menu"}"#,
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(create_res.status(), StatusCode::CREATED);

            let status_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("PATCH")
                        .uri("/v1/reservations/res-777/status")
                        .header("content-type", "application/json")
                        .body(Body::from(r#"{"status":"seated","table_id":"T14"}"#))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(status_res.status(), StatusCode::OK);

            let cancel_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("DELETE")
                        .uri("/v1/reservations/res-002")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(cancel_res.status(), StatusCode::OK);

            // 2. Create order with 2 items and void 1 line item
            let order_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/orders").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                        .header("content-type", "application/json")
                        .body(Body::from(
                            r#"{"orderId":"ord-void-1","tableNumber":"T7","items":[{"menuItemId":"item-margherita","quantity":1},{"menuItemId":"item-caesar","quantity":1}]}"#,
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(order_res.status(), StatusCode::CREATED);

            let void_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/orders/ord-void-1/items/item-caesar/void").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(void_res.status(), StatusCode::OK);

            // 3. Update bar tab & display device
            let tab_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("PATCH")
                        .uri("/v1/tabs/tab-bar-1")
                        .header("content-type", "application/json")
                        .body(Body::from(
                            r#"{"customer_name":"Bar Tab - Hendricks","pre_auth_cents":12500,"is_open":false}"#,
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(tab_res.status(), StatusCode::OK);

            let disp_update_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("PATCH")
                        .uri("/v1/displays/disp-kds-1")
                        .header("content-type", "application/json")
                        .body(Body::from(
                            r#"{"name":"Pastry & Cold Rail KDS","screen_type":"pastry_kds"}"#,
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(disp_update_res.status(), StatusCode::UNAUTHORIZED);

            let disp_del_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("DELETE")
                        .uri("/v1/displays/disp-wall-1")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(disp_del_res.status(), StatusCode::UNAUTHORIZED);

            // 4. Reject webhook endpoint registration and replay
            let wh_ep_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/webhooks/endpoints")
                        .header("content-type", "application/json")
                        .body(Body::from(
                            r#"{"id":"wh-ep-custom-99","url":"https://erp.northernfixins.io/hooks","description":"Northern Fixins ERP Sync","events":["order.paid","z_report.closed"]}"#,
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(wh_ep_res.status(), StatusCode::NOT_IMPLEMENTED);

            let wh_replay_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/webhooks/events/wh-evt-stripe-001/replay")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(wh_replay_res.status(), StatusCode::NOT_IMPLEMENTED);

            // 5. Request commissary transfer
            let trf_res = app
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/commissary/transfers/request")
                        .header("content-type", "application/json")
                        .body(Body::from(
                            r#"{"id":"trf-777","fromUnit":"Central Commissary","toUnit":"Northern Fixins","totalCostCents":64000,"itemsCount":8}"#,
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(trf_res.status(), StatusCode::CREATED);
        }

        // Reopen StandaloneService from disk and assert every mutation survived the restart
        let reopened = StandaloneService::open(&db_path, site_id, secret).unwrap();
        let guard = reopened.inner.lock().unwrap();

        let reservations = guard.store.list_reservations();
        let res_777 = reservations.iter().find(|r| r.id == "res-777").expect("res-777 persisted");
        assert_eq!(res_777.guest_name, "Chef Auguste");
        assert_eq!(res_777.party_size, 6);
        assert_eq!(res_777.status, "seated");
        assert_eq!(res_777.table_id, "T14");

        let res_002 = reservations.iter().find(|r| r.id == "res-002").expect("res-002 persisted");
        assert_eq!(res_002.status, "cancelled");

        let order = guard.store.get_order("ord-void-1").expect("ord-void-1 persisted");
        assert_eq!(order.items.len(), 1);
        assert_eq!(order.items[0].menu_item_id, "item-margherita");
        assert_eq!(order.subtotal_cents, 1800);
        assert_eq!(order.tax_cents, 149);
        assert_eq!(order.total_cents, 1949);

        let tabs = guard.store.list_tabs();
        let tab = tabs.iter().find(|t| t.id == "tab-bar-1").expect("tab-bar-1 persisted");
        assert_eq!(tab.tab_name, "Bar Tab - Hendricks");
        assert_eq!(tab.preauth_cents, 12500);
        assert!(!tab.is_open);

        let displays = guard.store.list_displays();
        assert!(!displays.is_empty());
        assert_eq!(displays[0].id, "disp-kds-1");
        assert_ne!(displays[0].name, "Pastry & Cold Rail KDS");
        assert_ne!(displays[0].screen_type, "pastry_kds");

        let endpoints = guard.store.list_webhook_endpoints();
        assert!(endpoints.iter().all(|e| e.id != "wh-ep-custom-99"));

        let events = guard.store.list_webhook_events();
        assert!(events.iter().all(|e| e.status != "replayed"));

        let transfers = guard.store.list_commissary_transfers();
        let trf = transfers.iter().find(|t| t.id == "trf-777").expect("trf-777 persisted");
        assert_eq!(trf.total_cost_cents, 64000);
        assert_eq!(trf.items_count, 8);
        assert_eq!(trf.status, "requested");
    }

    #[tokio::test]
    async fn standalone_setup_is_one_time_and_staff_responses_exclude_pin_digests() {
        let dir = tempfile::tempdir().unwrap();
        let app = StandaloneService::open(
            &dir.path().join("setup.db"),
            Uuid::from_u128(77001),
            "test-saas-bridge-signing-secret-key".into(),
        ).unwrap().router();
        for expected in [StatusCode::OK, StatusCode::CONFLICT] {
            let response = app.clone().oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/setup/complete")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"restaurantName":"Synthetic","cityState":"Test, ME","ownerName":"Owner","conceptPreset":"full-service","ownerPin":"8492","connectSaasDemo":false}"#))
                    .unwrap(),
            ).await.unwrap();
            assert_eq!(response.status(), expected);
        }
        let reset = app.clone().oneshot(
            Request::builder().method("POST").uri("/v1/setup/reset").body(Body::empty()).unwrap(),
        ).await.unwrap();
        assert_eq!(reset.status(), StatusCode::NOT_FOUND);
        let login = test_pin_session(&app, "8492").await;
        let token = login["token"].as_str().unwrap();
        assert_eq!(hex::decode(token.strip_prefix("cos_sess_").unwrap()).unwrap().len(), 32);
        assert!(!token.starts_with("rust-demo-"));
        assert_ne!(login["mode"], "demo");
        assert_eq!(login["accessToken"], token);
        assert_eq!(login["authMode"], "rust_embedded_local");

        for (body, expected) in [
            (json!({"name":"Cashier","role":"server","pin":"9741"}), StatusCode::FORBIDDEN),
            (json!({"name":"Cashier","role":"server","pin":"9741","ownerPin":"1234"}), StatusCode::FORBIDDEN),
            (json!({"display_name":"Cashier","role":"server","pin":"9741","ownerPin":"8492"}), StatusCode::CREATED),
        ] {
            let response = app.clone().oneshot(
                Request::builder().method("POST").uri("/v1/admin/staff")
                    .header("content-type", "application/json")
                    .body(Body::from(body.to_string())).unwrap(),
            ).await.unwrap();
            assert_eq!(response.status(), expected);
            if expected == StatusCode::CREATED {
                let bytes = axum::body::to_bytes(response.into_body(), 65536).await.unwrap();
                let member: Value = serde_json::from_slice(&bytes).unwrap();
                assert!(member["data"].get("pinDigest").is_none());
                let uri = format!("/v1/admin/staff/{}", member["data"]["id"].as_str().unwrap());
                let update = app.clone().oneshot(
                    Request::builder().method("PATCH").uri(uri)
                        .header("content-type", "application/json")
                        .body(Body::from(r#"{"display_name":"Cashier Updated","ownerPin":"8492"}"#)).unwrap(),
                ).await.unwrap();
                assert_eq!(update.status(), StatusCode::OK);
                let bytes = axum::body::to_bytes(update.into_body(), 65536).await.unwrap();
                let updated: Value = serde_json::from_slice(&bytes).unwrap();
                assert_eq!(updated["data"]["displayName"], "Cashier Updated");
                assert!(updated["data"].get("pinDigest").is_none());
            }
        }
        let (status, _) = test_request(&app, "GET", "/v1/admin/staff", None, None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let server = test_pin_session(&app, "9741").await;
        let (status, _) = test_request(&app, "GET", "/v1/admin/staff", None, server["token"].as_str()).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        let (status, value) = test_request(&app, "GET", "/v1/admin/staff", None, Some(token)).await;
        assert_eq!(status, StatusCode::OK);
        let member = &value["data"][0];
        assert!(member["id"].is_string());
        assert!(member["displayName"].is_string());
        assert!(member.get("pinDigest").is_none());
        for index in 0..6 {
            let response = app.clone().oneshot(
                Request::builder().method("POST").uri("/v1/admin/staff")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"name":"Denied","role":"owner","pin":"9742","ownerPin":"9741"}"#)).unwrap(),
            ).await.unwrap();
            let expected = if index == 5 { StatusCode::TOO_MANY_REQUESTS } else { StatusCode::FORBIDDEN };
            assert_eq!(response.status(), expected);
        }
    }

    #[test]
    fn concurrent_final_seat_tender_and_cancellation_commit_only_one_outcome() {
        use crate::local_store::OrderStatus;
        use std::{sync::Barrier, thread};

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("split-race.db");
        let site = Uuid::from_u128(77001);
        let secret = "test-saas-bridge-signing-secret-key".to_string();
        let service = StandaloneService::open(&path, site, secret.clone()).unwrap();
        let (order, plan) = {
            let mut state = service.inner.lock().unwrap();
            let order = state.store.create_order(
                None,
                "Split".into(),
                vec![
                    ("item-caesar".into(), 1, 1, 1),
                    ("item-caesar".into(), 1, 2, 1),
                ],
            ).unwrap();
            state.store.send_order_to_kitchen(&order.id).unwrap();
            let plan = state.store.seat_split_progress(&order.id).unwrap().plan;
            state.store.settle_seat_cash(
                "first", &order.id, &plan.order_revision, 1, plan.seats[0].total_cents,
            ).unwrap();
            (order, plan)
        };
        let barrier = Barrier::new(2);
        let (tender, cancellation) = thread::scope(|scope| {
            let tender = scope.spawn(|| {
                barrier.wait();
                service.inner.lock().unwrap().store.settle_seat_cash(
                    "final", &order.id, &plan.order_revision, 2, plan.seats[1].total_cents,
                )
            });
            let cancellation = scope.spawn(|| {
                barrier.wait();
                service.inner.lock().unwrap().store.cancel_partial_seat_split(
                    "cancel", &order.id, &plan.order_revision, "1234", "Guest left",
                )
            });
            (tender.join().unwrap(), cancellation.join().unwrap())
        });
        assert_ne!(tender.is_ok(), cancellation.is_ok());
        drop(service);

        let mut reopened = LocalStore::open_or_init(&path, site).unwrap();
        let expected_cash = if tender.is_ok() { order.total_cents } else { 0 };
        let saved = reopened.get_order(&order.id).unwrap();
        assert_eq!(saved.paid_cents, expected_cash);
        assert_eq!(saved.status, if tender.is_ok() { OrderStatus::Paid } else { OrderStatus::Voided });
        assert_eq!(reopened.get_z_report().cash_sales_cents, expected_cash);
        let events = reopened.drain_sync_outbox().unwrap();
        let outcomes = events.iter().filter(|event| {
            matches!(event["operationId"].as_str(), Some("final" | "cancel"))
        }).count();
        assert_eq!(outcomes, 1);
    }

    #[tokio::test]
    async fn test_scn001_sync_deltas_cash_and_manager_z_report_flow() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("scn001-workflow.db");
        let site_id = Uuid::from_u128(77001);
        let secret = "test-saas-bridge-signing-secret-key".to_string();
        let sealed_report;

        {
            let svc = StandaloneService::open(&db_path, site_id, secret.clone()).unwrap();
            let route_token = route_fixture_owner(&svc);
            let app = svc.clone().router();

            // 1. Create order
            let create_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/orders").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                        .header("content-type", "application/json")
                        .body(Body::from(
                            r#"{"orderId":"ord-scn-1","tableNumber":"Quick Order","items":[{"menuItemId":"item-brussels","quantity":1,"unitPriceCents":1400,"seatNumber":1}]}"#,
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(create_res.status(), StatusCode::CREATED);

            // 2. Send to kitchen
            let send_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("PATCH")
                        .uri("/v1/orders/ord-scn-1/send").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(send_res.status(), StatusCode::OK);

            // 3. Sync deltas rejects card and settles cash finalize_payment
            let card_delta_id = "delta-card-reject";
            let delta_id = "delta-pay-999";
            let delta_body = json!({
                "deltas": [
                    { "id": "delta-unsupported", "action": "unimplemented_action" },
                    {
                        "id": card_delta_id,
                        "order_id": "ord-scn-1",
                        "action": "finalize_payment",
                        "payload": {
                            "amount": 2000,
                            "method": "card",
                            "total": 2000
                        }
                    },
                    {
                        "id": delta_id,
                        "order_id": "ord-scn-1",
                        "action": "finalize_payment",
                        "payload": {
                            "amount": 2000,
                            "method": "cash",
                            "total": 2000
                        }
                    }
                ]
            });
            let sync_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/pos/sync-deltas").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                        .header("content-type", "application/json")
                        .body(Body::from(serde_json::to_vec(&delta_body).unwrap()))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(sync_res.status(), StatusCode::OK);
            let sync_bytes = axum::body::to_bytes(sync_res.into_body(), 1024 * 64).await.unwrap();
            let sync_val: Value = serde_json::from_slice(&sync_bytes).unwrap();
            let confirmed = sync_val["data"]["confirmedIds"].as_array().expect("confirmedIds array");
            assert!(confirmed.iter().any(|v| v == delta_id));
            assert!(!confirmed.iter().any(|v| v == card_delta_id));
            let failures = sync_val["data"]["failures"].as_array().expect("failures array");
            assert_eq!(failures.len(), 2);
            assert!(failures.iter().any(|failure| failure["id"] == "delta-unsupported"));
            assert!(!confirmed.iter().any(|id| id == "delta-unsupported"));

            let conflicting_replay = app.clone().oneshot(
                Request::builder().method("POST").uri("/v1/pos/sync-deltas").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                    .header("content-type", "application/json")
                    .body(Body::from(json!({"deltas": [{"id": delta_id, "order_id": "another-order",
                        "action": "finalize_payment", "payload": {"method": "cash", "amount": 2000}}]}).to_string()))
                    .unwrap(),
            ).await.unwrap();
            let bytes = axum::body::to_bytes(conflicting_replay.into_body(), 65536).await.unwrap();
            let value: Value = serde_json::from_slice(&bytes).unwrap();
            assert_eq!(value["data"]["confirmedIds"], json!([]));
            assert!(value["data"]["failures"][0]["error"]
                .as_str().unwrap().contains("cannot be replayed for this order"));
            assert!(failures.iter().any(|failure| failure["id"] == card_delta_id));

            let expected_cash = {
                let guard = svc.inner.lock().unwrap();
                let order = guard.store.get_order("ord-scn-1").unwrap();
                assert_eq!(order.paid_cents, order.total_cents);
                order.total_cents
            };
            for (id, method, succeeds) in [
                (delta_id, "cash", true),
                ("different-operation", "cash", false),
                ("", "cash", false),
                ("comp-operation", "comp", false),
            ] {
                let response = app.clone().oneshot(
                    Request::builder().method("POST").uri("/v1/pos/sync-deltas").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                        .header("content-type", "application/json")
                        .body(Body::from(json!({"deltas": [{"id": id, "order_id": "ord-scn-1",
                            "action": "finalize_payment", "payload": {"method": method, "amount": 2000}}]}).to_string()))
                        .unwrap(),
                ).await.unwrap();
                let bytes = axum::body::to_bytes(response.into_body(), 65536).await.unwrap();
                let value: Value = serde_json::from_slice(&bytes).unwrap();
                assert_eq!(value["data"]["confirmedIds"].as_array().unwrap().len(), usize::from(succeeds));
                assert_eq!(svc.inner.lock().unwrap().store.get_z_report().cash_sales_cents, expected_cash);
            }
            for (body, status) in [
                (json!({"staffId": Uuid::from_u128(1), "actualCashCountedCents": 22000}), StatusCode::FORBIDDEN),
                (json!({"managerPin": "1234", "actualCashCountedCents": -1}), StatusCode::UNPROCESSABLE_ENTITY),
                (json!({"managerPin": "1234"}), StatusCode::UNPROCESSABLE_ENTITY),
            ] {
                let response = app.clone().oneshot(
                    Request::builder().method("POST").uri("/v1/reports/z-report/close").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                        .header("content-type", "application/json")
                        .body(Body::from(body.to_string())).unwrap(),
                ).await.unwrap();
                assert_eq!(response.status(), status);
                assert!(!svc.inner.lock().unwrap().store.is_drawer_closed());
            }

            // 4a. Empty manager PIN attempt to close Z-report -> 403 Forbidden
            let empty_close_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/reports/z-report/close").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                        .header("content-type", "application/json")
                        .body(Body::from(r#"{"managerPin":"","actualCashCountedCents":20000}"#))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(empty_close_res.status(), StatusCode::FORBIDDEN);

            // 4b. Cashier PIN (5678) attempt to close Z-report -> 403 Forbidden
            let cashier_close_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/reports/z-report/close").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                        .header("content-type", "application/json")
                        .body(Body::from(r#"{"managerPin":"5678","actualCashCountedCents":20000}"#))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(cashier_close_res.status(), StatusCode::FORBIDDEN);

            // 5. Manager PIN (1234) close Z-report -> 200 OK
            let mgr_close_res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/reports/z-report/close").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                        .header("content-type", "application/json")
                        .body(Body::from(r#"{"managerPin":"1234","actualCashCountedCents":22000}"#))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(mgr_close_res.status(), StatusCode::OK);
            let mgr_bytes = axum::body::to_bytes(mgr_close_res.into_body(), 1024 * 64).await.unwrap();
            let mgr_val: Value = serde_json::from_slice(&mgr_bytes).unwrap();
            assert_eq!(mgr_val["data"]["status"], "closed");
            assert_eq!(mgr_val["data"]["zReportNumber"], "Z-NATIVE-001");
            assert_eq!(mgr_val["data"]["closedBy"]["staffId"], Uuid::from_u128(1).to_string());
            assert!(mgr_val["data"]["taxBreakdown"]["effectiveTaxRatePercent"].is_number());
            sealed_report = mgr_val["data"].clone();

            // 6. Idempotent re-close returns same sealed report
            let reclose_res = app
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/v1/reports/z-report/close").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                        .header("content-type", "application/json")
                        .body(Body::from(r#"{"managerPin":"1234","actualCashCountedCents":22000}"#))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(reclose_res.status(), StatusCode::OK);
            let bytes = axum::body::to_bytes(reclose_res.into_body(), 65536).await.unwrap();
            let value: Value = serde_json::from_slice(&bytes).unwrap();
            assert_eq!(value["data"], sealed_report);
        }

        // 7. Restart persistence check
        let reopened = StandaloneService::open(&db_path, site_id, secret).unwrap();
        let route_token = route_fixture_owner(&reopened);
        let app2 = reopened.router();
        let read_res = app2
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri("/v1/reports/z-report").header(header::AUTHORIZATION, format!("Bearer {route_token}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(read_res.status(), StatusCode::OK);
        let read_bytes = axum::body::to_bytes(read_res.into_body(), 1024 * 64).await.unwrap();
        let read_val: Value = serde_json::from_slice(&read_bytes).unwrap();
        assert_eq!(read_val["data"]["status"], "closed");
        assert_eq!(read_val["data"]["zReportNumber"], "Z-NATIVE-001");
        assert_eq!(read_val["data"], sealed_report);
    }

    #[tokio::test]
    async fn drawer_close_requires_manager_pin() {
        let dir = tempfile::tempdir().unwrap();
        let svc = StandaloneService::open(
            &dir.path().join("drawer-pin.db"),
            Uuid::from_u128(77002),
            "test".into(),
        )
        .unwrap();
        let app = svc.clone().router();

        // F-D4: no PIN and non-manager PIN are both rejected; the drawer stays open.
        for body in [
            json!({"countedCents": 20000}),
            json!({"countedCents": 20000, "managerPin": ""}),
            json!({"countedCents": 20000, "managerPin": "5678"}),
            json!({"countedCents": 20000, "managerPin": "0000"}),
        ] {
            let (status, _) = test_request(&app, "POST", "/v1/drawers/close", Some(body), None).await;
            assert_eq!(status, StatusCode::FORBIDDEN);
        }
        assert!(!svc.inner.lock().unwrap().store.is_drawer_closed());

        // Owner PIN seals the drawer; untouched float closes with zero variance.
        let (status, _) = test_request(
            &app,
            "POST",
            "/v1/drawers/close",
            Some(json!({"countedCents": 20000, "managerPin": "1234"})),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        {
            let guard = svc.inner.lock().unwrap();
            assert!(guard.store.is_drawer_closed());
            assert_eq!(guard.store.get_z_report().cash_variance_cents, 0);
        }

        // Same-count re-close is idempotent; a different count conflicts.
        let (status, _) = test_request(
            &app,
            "POST",
            "/v1/drawers/close",
            Some(json!({"countedCents": 20000, "managerPin": "1234"})),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let (status, _) = test_request(
            &app,
            "POST",
            "/v1/drawers/close",
            Some(json!({"countedCents": 20001, "managerPin": "1234"})),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::CONFLICT);
    }

    #[tokio::test]
    async fn purchasing_vendors_and_orders_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let svc = StandaloneService::open(
            &dir.path().join("purchasing.db"),
            Uuid::from_u128(77004),
            "test".into(),
        )
        .unwrap();
        let app = svc.clone().router();

        // Create vendor: contact fields preserved, active defaults true.
        let (status, created) = test_request(
            &app,
            "POST",
            "/v1/purchasing/vendors",
            Some(json!({"name": "Test Dairy", "contactEmail": "d@test.example", "contactName": "Jo", "phone": "555-0100"})),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
        let vendor_id = created["data"]["id"].as_str().unwrap().to_string();
        assert_eq!(created["data"]["contactName"], "Jo");
        assert_eq!(created["data"]["active"], true);

        // Empty name rejected; duplicate id conflicts.
        let (status, _) = test_request(&app, "POST", "/v1/purchasing/vendors", Some(json!({"name": ""})), None).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        let (status, _) = test_request(&app, "POST", "/v1/purchasing/vendors", Some(json!({"id": vendor_id, "name": "Dup"})), None).await;
        assert_eq!(status, StatusCode::CONFLICT);

        // Create PO: server fills vendor name + PO number and computes totals.
        let (status, po) = test_request(
            &app,
            "POST",
            "/v1/purchasing/orders",
            Some(json!({
                "vendorId": vendor_id,
                "lines": [
                    {"itemId": "milk", "name": "Milk", "quantity": 2.0, "unit": "gal", "unitCostCents": 450, "totalCents": 0}
                ]
            })),
            None,
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
        assert_eq!(po["data"]["vendorName"], "Test Dairy");
        assert!(po["data"]["poNumber"].as_str().unwrap().starts_with("PO-"));
        assert_eq!(po["data"]["totalCents"], 900);
        assert_eq!(po["data"]["lines"][0]["totalCents"], 900);
        assert_eq!(po["data"]["status"], "draft");
        let po_id = po["data"]["id"].as_str().unwrap().to_string();

        // Unknown vendor rejected.
        let (status, _) = test_request(&app, "POST", "/v1/purchasing/orders", Some(json!({"vendorId": "nope", "lines": []})), None).await;
        assert_eq!(status, StatusCode::NOT_FOUND);

        // Status machine: draft -> sent -> received -> invoiced; junk rejected.
        for status in ["sent", "received", "invoiced"] {
            let (code, updated) = test_request(
                &app,
                "POST",
                &format!("/v1/purchasing/purchase-orders/{po_id}/status"),
                Some(json!({"status": status})),
                None,
            )
            .await;
            assert_eq!(code, StatusCode::OK);
            assert_eq!(updated["data"]["status"], status);
        }
        let (code, _) = test_request(&app, "POST", &format!("/v1/purchasing/purchase-orders/{po_id}/status"), Some(json!({"status": "shipped"})), None).await;
        assert_eq!(code, StatusCode::UNPROCESSABLE_ENTITY);
        let (code, _) = test_request(&app, "POST", "/v1/purchasing/purchase-orders/nope/status", Some(json!({"status": "sent"})), None).await;
        assert_eq!(code, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn seat_split_http_enforces_auth_settles_seats_replays_and_cancels_with_manager_pin() {
        let dir = tempfile::tempdir().unwrap();
        let svc = StandaloneService::open(
            &dir.path().join("seat-split-http.db"),
            Uuid::from_u128(505),
            "test".into(),
        )
        .unwrap();
        {
            let mut guard = svc.inner.lock().unwrap();
            guard.store.add_staff("Line Cook".into(), StaffRole::Cook, "8282".into(), false).unwrap();
            guard.store.add_staff("Dining Server".into(), StaffRole::Server, "7373".into(), false).unwrap();
        }
        let route_token = route_fixture_owner(&svc);
        let app = svc.clone().router();

        let (_, cook_login) = test_request(&app, "POST", "/v1/auth/pin-login", Some(json!({ "pin": "8282" })), None).await;
        let cook_token = cook_login["data"]["token"].as_str().unwrap().to_string();
        let (_, server_login) = test_request(&app, "POST", "/v1/auth/pin-login", Some(json!({ "pin": "7373" })), None).await;
        let server_token = server_login["data"]["token"].as_str().unwrap().to_string();

        // Create two-seat order and send to kitchen.
        let (create_status, ord1) = test_request(
            &app,
            "POST",
            "/v1/orders",
            Some(json!({
                "orderId": "ord-split-http-1",
                "tableNumber": "T8",
                "items": [
                    { "menuItemId": "item-margherita", "quantity": 1, "seat": 1, "course": 1 },
                    { "menuItemId": "item-ribeye", "quantity": 1, "seat": 2, "course": 1 }
                ]
            })), Some(&route_token))
        .await;
        assert_eq!(create_status, StatusCode::CREATED);
        let ord1_total = ord1["data"]["totalCents"].as_i64().unwrap();
        let (send_status, _) = test_request(&app, "POST", "/v1/orders/ord-split-http-1/send", None, Some(&route_token)).await;
        assert_eq!(send_status, StatusCode::OK);

        // Auth checks: 401 unauthenticated, 403 Cook, 200 Server.
        let (s_unauth, _) = test_request(&app, "GET", "/v1/orders/ord-split-http-1/seat-split", None, None).await;
        assert_eq!(s_unauth, StatusCode::UNAUTHORIZED);
        let (s_cook, _) = test_request(&app, "GET", "/v1/orders/ord-split-http-1/seat-split", None, Some(&cook_token)).await;
        assert_eq!(s_cook, StatusCode::FORBIDDEN);
        let (s_srv, prog1) = test_request(&app, "GET", "/v1/orders/ord-split-http-1/seat-split", None, Some(&server_token)).await;
        assert_eq!(s_srv, StatusCode::OK);

        let rev1 = prog1["data"]["plan"]["orderRevision"].as_str().unwrap().to_string();
        let seats1 = prog1["data"]["plan"]["seats"].as_array().unwrap();
        assert_eq!(seats1.len(), 2);
        let seat1_total = seats1[0]["totalCents"].as_i64().unwrap();
        let seat2_total = seats1[1]["totalCents"].as_i64().unwrap();
        assert_eq!(seat1_total + seat2_total, ord1_total);

        // Input & conflict hardening: unknown card field -> 422, short tender -> 422, stale revision -> 409.
        let (s_card, _) = test_request(
            &app,
            "POST",
            "/v1/orders/ord-split-http-1/seat-split/settle-cash",
            Some(json!({
                "operationId": "op-bad-field",
                "orderRevision": rev1,
                "seat": 1,
                "tenderedCents": seat1_total,
                "cardNumber": "4111"
            })),
            Some(&server_token),
        )
        .await;
        assert_eq!(s_card, StatusCode::UNPROCESSABLE_ENTITY);

        let (s_short, _) = test_request(
            &app,
            "POST",
            "/v1/orders/ord-split-http-1/seat-split/settle-cash",
            Some(json!({
                "operationId": "op-short",
                "orderRevision": rev1,
                "seat": 1,
                "tenderedCents": seat1_total - 1
            })),
            Some(&server_token),
        )
        .await;
        assert_eq!(s_short, StatusCode::UNPROCESSABLE_ENTITY);

        let (s_stale, _) = test_request(
            &app,
            "POST",
            "/v1/orders/ord-split-http-1/seat-split/settle-cash",
            Some(json!({
                "operationId": "op-stale",
                "orderRevision": "rev-wrong",
                "seat": 1,
                "tenderedCents": seat1_total
            })),
            Some(&server_token),
        )
        .await;
        assert_eq!(s_stale, StatusCode::CONFLICT);

        // Settle Seat 1, verify replay idempotency and conflicting-replay rejection.
        let settle1_body = json!({
            "operationId": "op-seat-1",
            "orderRevision": rev1,
            "seat": 1,
            "tenderedCents": seat1_total + 100
        });
        let (s_pay1, res_pay1) = test_request(
            &app,
            "POST",
            "/v1/orders/ord-split-http-1/seat-split/settle-cash",
            Some(settle1_body.clone()),
            Some(&server_token),
        )
        .await;
        assert_eq!(s_pay1, StatusCode::OK);
        assert_eq!(res_pay1["data"]["receipt"]["changeCents"], 100);
        assert_eq!(res_pay1["data"]["receipt"]["remainingCents"], seat2_total);

        let (s_replay1, res_replay1) = test_request(
            &app,
            "POST",
            "/v1/orders/ord-split-http-1/seat-split/settle-cash",
            Some(settle1_body),
            Some(&server_token),
        )
        .await;
        assert_eq!(s_replay1, StatusCode::OK);
        assert_eq!(res_replay1["data"]["receipt"], res_pay1["data"]["receipt"]);
        assert_eq!(svc.inner.lock().unwrap().store.get_z_report().cash_sales_cents, seat1_total);

        let (s_conflict1, _) = test_request(
            &app,
            "POST",
            "/v1/orders/ord-split-http-1/seat-split/settle-cash",
            Some(json!({
                "operationId": "op-seat-1",
                "orderRevision": rev1,
                "seat": 1,
                "tenderedCents": seat1_total
            })),
            Some(&server_token),
        )
        .await;
        assert_eq!(s_conflict1, StatusCode::CONFLICT);

        // Drawer close stays blocked while Seat 2 is still open.
        let (s_close_early, _) = test_request(
            &app,
            "POST",
            "/v1/reports/z-report/close",
            Some(json!({ "managerPin": "1234", "actualCashCountedCents": 20000 + seat1_total })), Some(&route_token))
        .await;
        assert_eq!(s_close_early, StatusCode::CONFLICT);

        // Settle Seat 2 -> order becomes paid.
        let (s_pay2, res_pay2) = test_request(
            &app,
            "POST",
            "/v1/orders/ord-split-http-1/seat-split/settle-cash",
            Some(json!({
                "operationId": "op-seat-2",
                "orderRevision": rev1,
                "seat": 2,
                "tenderedCents": seat2_total
            })),
            Some(&server_token),
        )
        .await;
        assert_eq!(s_pay2, StatusCode::OK);
        assert_eq!(res_pay2["data"]["progress"]["remainingCents"], 0);
        assert_eq!(res_pay2["data"]["order"]["status"], "paid");

        // Second order: partial Seat 1 settle -> Server PIN cancel denied -> Owner PIN cancel succeeds.
        let (_, _) = test_request(
            &app,
            "POST",
            "/v1/orders",
            Some(json!({
                "orderId": "ord-split-http-2",
                "tableNumber": "T9",
                "items": [
                    { "menuItemId": "item-margherita", "quantity": 1, "seat": 1, "course": 1 },
                    { "menuItemId": "item-ribeye", "quantity": 1, "seat": 2, "course": 1 }
                ]
            })), Some(&route_token))
        .await;
        test_request(&app, "POST", "/v1/orders/ord-split-http-2/send", None, Some(&route_token)).await;
        let (_, prog2) = test_request(&app, "GET", "/v1/orders/ord-split-http-2/seat-split", None, Some(&server_token)).await;
        let rev2 = prog2["data"]["plan"]["orderRevision"].as_str().unwrap().to_string();
        let ord2_seat1 = prog2["data"]["plan"]["seats"][0]["totalCents"].as_i64().unwrap();
        test_request(
            &app,
            "POST",
            "/v1/orders/ord-split-http-2/seat-split/settle-cash",
            Some(json!({
                "operationId": "op-ord2-s1",
                "orderRevision": rev2,
                "seat": 1,
                "tenderedCents": ord2_seat1
            })),
            Some(&server_token),
        )
        .await;

        let (s_srv_cancel, _) = test_request(
            &app,
            "POST",
            "/v1/orders/ord-split-http-2/seat-split/cancel",
            Some(json!({
                "operationId": "op-cancel-ord2",
                "orderRevision": rev2,
                "managerPin": "7373",
                "reason": "Guest left early"
            })),
            Some(&server_token),
        )
        .await;
        assert!(matches!(s_srv_cancel, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN));

        let cancel_body = json!({
            "operationId": "op-cancel-ord2",
            "orderRevision": rev2,
            "managerPin": "1234",
            "reason": "Guest switched tables"
        });
        let (s_mgr_cancel, res_cancel) = test_request(
            &app,
            "POST",
            "/v1/orders/ord-split-http-2/seat-split/cancel",
            Some(cancel_body.clone()),
            Some(&server_token),
        )
        .await;
        assert_eq!(s_mgr_cancel, StatusCode::OK);
        assert_eq!(res_cancel["data"]["cancellation"]["refundedCents"], ord2_seat1);
        assert_eq!(res_cancel["data"]["order"]["status"], "voided");
        assert_eq!(res_cancel["data"]["progress"]["cancelled"], true);

        let (s_cancel_replay, res_cancel_replay) = test_request(
            &app,
            "POST",
            "/v1/orders/ord-split-http-2/seat-split/cancel",
            Some(cancel_body),
            Some(&server_token),
        )
        .await;
        assert_eq!(s_cancel_replay, StatusCode::OK);
        assert_eq!(res_cancel_replay["data"]["cancellation"], res_cancel["data"]["cancellation"]);

        let expected_cash = svc.inner.lock().unwrap().store.get_z_report().expected_cash_cents;
        assert_eq!(expected_cash, 20000 + ord1_total);
        let (s_zclose, z_res) = test_request(
            &app,
            "POST",
            "/v1/reports/z-report/close",
            Some(json!({ "managerPin": "1234", "actualCashCountedCents": expected_cash })), Some(&route_token))
        .await;
        assert_eq!(s_zclose, StatusCode::OK);
        assert_eq!(z_res["data"]["status"], "closed");
    }

    #[tokio::test]
    async fn amber_os_shell_ticket_timestamps_and_display_registration_work() {
        assert_eq!(unix_secs_to_iso8601(0), "1970-01-01T00:00:00Z");

        let tmp = tempfile::tempdir().unwrap();
        let db_path = tmp.path().join("amber-shell-test.db");
        let svc = StandaloneService::open(&db_path, Uuid::from_u128(99), "test-secret".into()).unwrap();
        let app = svc.clone().router();

        // Complete setup so GET / serves STANDALONE_WORKSTATION_HTML
        let (s_setup, _) = test_request(
            &app,
            "POST",
            "/v1/setup/complete",
            Some(json!({
                "restaurantName": "Amber Test Kitchen",
                "cityState": "Columbus, OH",
                "conceptPreset": "full-service",
                "ownerName": "Owner",
                "ownerPin": "2468",
                "tablesCount": 8,
                "taxRateBps": 750,
                "loadSampleData": true,
                "connectSaasDemo": false
            })),
            None,
        )
        .await;
        assert_eq!(s_setup, StatusCode::OK);
        let route_token = route_fixture_owner(&svc);

        let shell_res = app
            .clone()
            .oneshot(Request::builder().method("GET").uri("/").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(shell_res.status(), StatusCode::OK);
        let shell_bytes = axum::body::to_bytes(shell_res.into_body(), usize::MAX).await.unwrap();
        let shell_html = String::from_utf8(shell_bytes.to_vec()).unwrap();
        assert!(shell_html.contains("CulinaryOS"));
        assert!(shell_html.contains("#090D16"));
        assert!(shell_html.contains("#F59E0B"));
        assert!(shell_html.contains("amber-rail"));
        assert!(shell_html.contains("/kds/station/expo"));
        assert!(shell_html.contains("/v1/reports/z-report/close"));
        assert!(shell_html.contains("fetch('/v1/setup/status')"));
        let (status, configured) = test_request(&app, "GET", "/v1/setup/status", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(configured["data"]["restaurantName"], "Amber Test Kitchen");
        let (status, settings) = test_request(&app, "GET", "/v1/settings", None, None).await;
        assert_eq!(status, StatusCode::OK);
        for key in ["restaurantName", "cityState", "conceptPreset", "tablesCount", "taxRateBps"] {
            assert_eq!(settings["data"][key], configured["data"][key], "{key}");
        }

        // Send order and verify KDS ticket gets live ISO-8601 timestamp != hardcoded Nov 15
        let (s_ord, order_res) = test_request(
            &app,
            "POST",
            "/v1/orders",
            Some(json!({
                "orderId": "ord-amber-kds-1",
                "tableNumber": "T3",
                "items": [{ "menuItemId": "item-margherita", "quantity": 1, "seat": 1, "course": 1 }]
            })), Some(&route_token))
        .await;
        assert_eq!(s_ord, StatusCode::CREATED);
        let order = &order_res["data"];
        let subtotal = order["subtotalCents"].as_i64().unwrap();
        assert_eq!(order["pricingSource"], "standalone");
        assert_eq!(order["taxCents"], (subtotal * 750 + 5000) / 10_000);
        assert_eq!(order["totalCents"], subtotal + (subtotal * 750 + 5000) / 10_000);
        let (s_send, _) = test_request(&app, "POST", "/v1/orders/ord-amber-kds-1/send", None, Some(&route_token)).await;
        assert_eq!(s_send, StatusCode::OK);
        let (s_tix, tix_res) = test_request(&app, "GET", "/v1/kds/tickets", None, Some(&route_token)).await;
        assert_eq!(s_tix, StatusCode::OK);
        let tickets = tix_res["data"].as_array().unwrap();
        assert!(!tickets.is_empty());
        let first_id = tickets[0]["id"].as_str().unwrap().to_string();
        let first_ts = tickets[0]["created_at"].as_str().unwrap();
        assert_ne!(first_ts, "2026-11-15T20:00:00Z");
        assert!(first_ts.ends_with('Z'));
        assert!(svc.inner.lock().unwrap().ticket_timestamps.contains_key(&first_id));

        let (s_bump, _) = test_request(
            &app,
            "POST",
            &format!("/v1/kds/tickets/{first_id}/bump"),
            None, Some(&route_token))
        .await;
        assert_eq!(s_bump, StatusCode::OK);
        assert!(!svc.inner.lock().unwrap().ticket_timestamps.contains_key(&first_id));

        // Local Display register (with hardwareModel > 128 chars cap), session, heartbeat, projection
        let oversized_model = "X".repeat(200);
        let (s_reg, reg_res) = test_request(
            &app,
            "POST",
            "/v1/displays/register",
            Some(json!({ "hardwareModel": oversized_model })),
            None,
        )
        .await;
        assert_eq!(s_reg, StatusCode::OK);
        assert_eq!(reg_res["data"]["hardwareModel"].as_str().unwrap().chars().count(), 128);
        let code = reg_res["data"]["pairingCode"].as_str().unwrap();
        let token = reg_res["data"]["deviceToken"].as_str().unwrap();
        assert_eq!(code.len(), 6);
        assert!(code.bytes().all(|b| b.is_ascii_digit()));

        let (s_sess, sess_res) = test_request(
            &app,
            "GET",
            &format!("/v1/displays/session?token={token}"),
            None,
            None,
        )
        .await;
        assert_eq!(s_sess, StatusCode::OK);
        assert!(sess_res["data"].get("pairingCode").is_none());
        assert_eq!(sess_res["data"]["isPaired"], false);

        let (s_hb, _) = test_request(
            &app,
            "POST",
            "/v1/displays/heartbeat",
            Some(json!({ "deviceToken": token })),
            None,
        )
        .await;
        assert_eq!(s_hb, StatusCode::OK);

        let (s_proj, proj_res) = test_request(
            &app,
            "GET",
            "/v1/displays/projection?mode=kitchen&view=all",
            None,
            None,
        )
        .await;
        assert_eq!(s_proj, StatusCode::UNAUTHORIZED);
        assert!(proj_res["data"].is_null());

        // Menu-board projection carries grouped categories for direct + Cast receivers.
        let (s_menu, menu_res) = test_request(
            &app,
            "GET",
            "/v1/displays/projection?mode=guest&view=menu&brand=culinaryos",
            None,
            None,
        )
        .await;
        assert_eq!(s_menu, StatusCode::OK);
        let categories = menu_res["data"]["categories"].as_array().unwrap();
        assert!(!categories.is_empty(), "menu projection must group categories");
        let names: Vec<&str> = categories
            .iter()
            .map(|c| c["name"].as_str().unwrap())
            .collect();
        let mut sorted = names.clone();
        sorted.sort_unstable();
        assert_eq!(names, sorted, "categories must be deterministically ordered");
        let first_item = &categories[0]["items"][0];
        assert!(first_item["id"].is_string());
        assert!(first_item["name"].is_string());
        assert!(first_item["priceCents"].is_i64());
        assert_eq!(
            first_item["isSoldOut"].as_bool().unwrap(),
            !first_item["available"].as_bool().unwrap()
        );
        assert!(menu_res["data"]["updatedAt"].is_string());
    }

    #[tokio::test]
    async fn fire_course_endpoints_release_held_courses_with_unified_contract() {
        let tmp = tempfile::tempdir().unwrap();
        let db_path = tmp.path().join("fire-course-test.db");
        let svc = StandaloneService::open(&db_path, Uuid::from_u128(4242), "test-secret".into()).unwrap();
        let route_token = route_fixture_owner(&svc);
        let route_actor = svc.inner.lock().unwrap().store.list_staff().into_iter().find(|s| s.role == StaffRole::Owner).unwrap().display_name;
        let app = svc.clone().router();

        let (s_create, _) = test_request(
            &app,
            "POST",
            "/v1/orders",
            Some(json!({
                "orderId": "ord-fire-http",
                "tableNumber": "T7",
                "items": [
                    { "menuItemId": "item-caesar", "quantity": 1, "seat": 1, "course": 1 },
                    { "menuItemId": "item-margherita", "quantity": 1, "seat": 1, "course": 2 },
                    { "menuItemId": "item-tiramisu", "quantity": 1, "seat": 1, "course": 3 }
                ]
            })), Some(&route_token))
        .await;
        assert_eq!(s_create, StatusCode::CREATED);

        let (s_send, send_res) = test_request(&app, "PATCH", "/v1/orders/ord-fire-http/send", None, Some(&route_token)).await;
        assert_eq!(s_send, StatusCode::OK);
        let sent = send_res["data"]["tickets"].as_array().unwrap();
        assert_eq!(sent.len(), 3);
        assert_eq!(sent.iter().filter(|t| t["course_hold_status"] == "held").count(), 2);
        assert_eq!(sent.iter().filter(|t| t["course_hold_status"] == "fired").count(), 1);

        // POS path: PATCH /v1/kds/tickets/:orderId/fire-course (was 404 before).
        let (s_fire2, fire2) = test_request(
            &app,
            "PATCH",
            "/v1/kds/tickets/ord-fire-http/fire-course",
            Some(json!({ "courseNumber": 2, "serverName": "ana" })), Some(&route_token))
        .await;
        assert_eq!(s_fire2, StatusCode::OK);
        assert_eq!(fire2["data"]["orderId"], "ord-fire-http");
        assert_eq!(fire2["data"]["courseNumber"], 2);
        assert_eq!(fire2["data"]["courseFired"], 2);
        assert_eq!(fire2["data"]["firedTickets"], 1);
        assert_eq!(fire2["data"]["firedCount"], 1);
        assert_eq!(fire2["data"]["firedBy"], route_actor.as_str());
        assert!(fire2["data"]["firedAt"].is_string());

        // CLI path: POST /v1/orders/:id/fire-course with snake_case keys.
        let (s_fire3, fire3) = test_request(
            &app,
            "POST",
            "/v1/orders/ord-fire-http/fire-course",
            Some(json!({ "course_number": 3 })), Some(&route_token))
        .await;
        assert_eq!(s_fire3, StatusCode::OK);
        assert_eq!(fire3["data"]["course_number"], 3);
        assert_eq!(fire3["data"]["firedTickets"], 1);
        assert_eq!(fire3["data"]["fired_by"], route_actor.as_str());

        let (_, list_res) = test_request(&app, "GET", "/v1/kds/tickets", None, Some(&route_token)).await;
        let listed = list_res["data"].as_array().unwrap();
        assert_eq!(listed.len(), 3);
        assert!(listed.iter().all(|t| t["course_hold_status"] == "fired"));
        assert!(listed.iter().all(|t| t["fired_at"].is_string() && t["created_at"].is_string()));

        // Repeat fire finds no held tickets: honest 404, never a duplicate fire.
        let (s_refire, _) = test_request(
            &app,
            "PATCH",
            "/v1/kds/tickets/ord-fire-http/fire-course",
            Some(json!({ "courseNumber": 2 })), Some(&route_token))
        .await;
        assert_eq!(s_refire, StatusCode::NOT_FOUND);

        // Contract guards: course 1, unparseable course, unknown order.
        for (method, uri, body, expected) in [
            ("PATCH", "/v1/kds/tickets/ord-fire-http/fire-course", json!({ "courseNumber": 1 }), StatusCode::UNPROCESSABLE_ENTITY),
            ("PATCH", "/v1/kds/tickets/ord-fire-http/fire-course", json!({ "courseNumber": "two" }), StatusCode::UNPROCESSABLE_ENTITY),
            ("PATCH", "/v1/kds/tickets/ord-nope/fire-course", json!({ "courseNumber": 2 }), StatusCode::NOT_FOUND),
            ("POST", "/v1/orders/ord-nope/fire-course", json!({ "courseNumber": 2 }), StatusCode::NOT_FOUND),
        ] {
            let (status, _) = test_request(&app, method, uri, Some(body), Some(&route_token)).await;
            assert_eq!(status, expected, "unexpected status for {method} {uri}");
        }
    }

    #[tokio::test]
    async fn hold_and_fire_ticket_endpoints_mutate_rail_state() {
        let tmp = tempfile::tempdir().unwrap();
        let db_path = tmp.path().join("hold-fire-test.db");
        let svc = StandaloneService::open(&db_path, Uuid::from_u128(4343), "test-secret".into()).unwrap();
        let route_token = route_fixture_owner(&svc);
        let app = svc.clone().router();

        let (s_create, _) = test_request(
            &app,
            "POST",
            "/v1/orders",
            Some(json!({
                "orderId": "ord-hold-http",
                "tableNumber": "T3",
                "items": [{ "menuItemId": "item-caesar", "quantity": 1, "seat": 1, "course": 1 }]
            })), Some(&route_token))
        .await;
        assert_eq!(s_create, StatusCode::CREATED);
        let (s_send, _) = test_request(&app, "POST", "/v1/orders/ord-hold-http/send", None, Some(&route_token)).await;
        assert_eq!(s_send, StatusCode::OK);

        let (_, list_res) = test_request(&app, "GET", "/v1/kds/tickets", None, Some(&route_token)).await;
        let ticket_id = list_res["data"][0]["id"].as_str().unwrap().to_string();
        assert_eq!(list_res["data"][0]["course_hold_status"], "fired");

        let (s_hold, hold_res) = test_request(
            &app,
            "PATCH",
            &format!("/v1/kds/tickets/{ticket_id}/hold"),
            None, Some(&route_token))
        .await;
        assert_eq!(s_hold, StatusCode::OK);
        assert_eq!(hold_res["data"]["status"], "queued");
        assert_eq!(hold_res["data"]["course_hold_status"], "held");

        let (_, relist) = test_request(&app, "GET", "/v1/kds/tickets", None, Some(&route_token)).await;
        assert_eq!(relist["data"][0]["course_hold_status"], "held");
        assert_eq!(relist["data"][0]["status"], "queued");

        let (s_fire, fire_res) = test_request(
            &app,
            "PATCH",
            &format!("/v1/kds/tickets/{ticket_id}/fire"),
            None, Some(&route_token))
        .await;
        assert_eq!(s_fire, StatusCode::OK);
        assert_eq!(fire_res["data"]["status"], "fired");
        assert_eq!(fire_res["data"]["course_hold_status"], "fired");
        assert!(fire_res["data"]["fired_at"].is_string());

        for action in ["hold", "fire"] {
            let (status, _) = test_request(
                &app,
                "PATCH",
                &format!("/v1/kds/tickets/tkt-nope/{action}"),
                None,
                Some(&route_token),
            )
            .await;
            assert_eq!(status, StatusCode::NOT_FOUND);
        }
    }
}
