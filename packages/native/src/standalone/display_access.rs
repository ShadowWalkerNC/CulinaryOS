use super::*;
use crate::local_store::OrderStatus;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PairDisplay {
    #[serde(alias = "pairing_code")]
    pairing_code: String,
    name: String,
    assigned_mode: String,
    assigned_view: String,
    #[serde(default)]
    configuration: Value,
}

pub(super) async fn pair_display_handler(
    State(svc): State<StandaloneService>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiReply {
    let mut state = svc
        .inner
        .lock()
        .map_err(|_| ApiError::from(LocalStoreError::Storage))?;
    authorize_station(&mut state, &headers, Access::Manager)?;
    let request: PairDisplay = serde_json::from_value(body)
        .map_err(|_| LocalStoreError::InvalidInput("Explicit display assignment required"))?;
    let mode = request.assigned_mode.as_str();
    let view = request.assigned_view.as_str();
    let code = request.pairing_code.as_str();
    let valid_view = match mode {
        "kitchen" => matches!(view, "hot" | "grill" | "fry" | "cold" | "all" | "expo"),
        "guest" | "pickup" | "marketing" | "staff" | "manager" => {
            !view.is_empty()
                && view.len() <= 64
                && view
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        }
        _ => false,
    };
    if !valid_view
        || request
            .configuration
            .get("stationId")
            .is_some_and(|id| id.as_str() != Some(view))
        || request.name.trim().is_empty()
        || request.name.len() > 128
        || code.len() != 6
        || !code.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(LocalStoreError::InvalidInput("Invalid display assignment").into());
    }

    // Registration is transient. A stored six-digit code alone never grants access.
    let key = state
        .registered_displays
        .iter()
        .find(|(_, d)| d["pairingCode"].as_str() == Some(code))
        .map(|(key, _)| key.clone())
        .ok_or(LocalStoreError::NotFound("No pending display"))?;
    let pending = &state.registered_displays[&key];
    if pending["isPaired"] != false
        || pending["siteId"] != json!(state.store.site_id())
        || state
            .store
            .list_displays()
            .iter()
            .any(|d| d.pairing_code == code)
    {
        return Err(LocalStoreError::Conflict("Display registration already used").into());
    }
    let display = state.store.pair_display(code, request.name.trim(), mode)?;
    let session = state
        .registered_displays
        .get_mut(&key)
        .ok_or(LocalStoreError::Unauthorized)?;
    session["isPaired"] = json!(true);
    session["pairedId"] = json!(display.id);
    session["deviceName"] = json!(display.name);
    session["assignedMode"] = json!(mode);
    session["assignedView"] = json!(view);
    let mut result = json!(display);
    result["assignedMode"] = json!(mode);
    result["assignedView"] = json!(view);
    ok(StatusCode::OK, result)
}

pub(super) fn session<'a>(
    state: &'a InnerState,
    headers: &HeaderMap,
) -> Result<&'a Value, ApiError> {
    if headers.get_all(header::AUTHORIZATION).iter().count() != 1 {
        return Err(LocalStoreError::Unauthorized.into());
    }
    let entry = state
        .registered_displays
        .get(&InnerState::bearer_key(headers)?)
        .ok_or(LocalStoreError::Unauthorized)?;
    require_station_site(state, headers)?;
    if entry["siteId"] != json!(state.store.site_id()) {
        return Err(LocalStoreError::Forbidden("Wrong display site").into());
    }
    if entry["isPaired"] == true
        && !state.store.list_displays().iter().any(|d| {
            d.is_paired
                && entry["pairedId"] == d.id
                && entry["pairingCode"] == d.pairing_code
                && entry["assignedMode"] == d.screen_type
        })
    {
        return Err(LocalStoreError::Forbidden("Display assignment revoked").into());
    }
    Ok(entry)
}

pub(super) fn kitchen_tickets(
    state: &InnerState,
    headers: &HeaderMap,
    view: Option<&str>,
) -> Result<Vec<Value>, ApiError> {
    let entry = session(state, headers)?;
    let view = view
        .filter(|v| !v.is_empty())
        .ok_or(LocalStoreError::Forbidden("Station required"))?;
    if entry["isPaired"] != true
        || entry["assignedMode"] != "kitchen"
        || entry["assignedView"] != view
    {
        return Err(LocalStoreError::Forbidden("Display station denied").into());
    }
    // Only an explicit all-stations or expo assignment can span stations.
    let filter = (!matches!(view, "all" | "expo")).then_some(view);
    let site = state.store.site_id();
    let mut rows = Vec::new();
    for ticket in state.store.list_tickets(filter) {
        let Some(order) = state.store.get_order(&ticket.order_id) else {
            continue;
        };
        if order.site_id != site
            || order.id != ticket.order_id
            || !matches!(order.status, OrderStatus::Sent | OrderStatus::Paid)
            || ticket.id != format!("tkt-{}-{}", order.id, ticket.station)
            || ticket.items.is_empty()
            || ticket.items.iter().any(|line| {
                line.station != ticket.station
                    || !order.items.iter().any(|i| {
                        i.id == line.id
                            && i.station == ticket.station
                            && i.menu_item_id == line.menu_item_id
                    })
            })
        {
            continue;
        }
        let mut row = serialize_ticket_for_ui(site, &ticket);
        row["orderNumber"] = json!(order.id);
        row["elapsedSeconds"] = json!(ticket.recorded_fire().and_then(|start| SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .ok()?
            .as_secs()
            .checked_sub(start)));
        rows.push(row);
    }
    Ok(rows)
}
