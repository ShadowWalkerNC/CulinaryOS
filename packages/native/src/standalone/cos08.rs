use super::*;

const KITCHEN: &str = "/v1/displays/projection?mode=kitchen&view=cold";
const PAIR: &str = "/v1/displays/pair";
const SITE: Uuid = Uuid::from_u128(108);

fn fixture() -> (tempfile::TempDir, StandaloneService, Router, String, String) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("station");
    LocalStore::seed_kds_test(&path, SITE);
    let mut store = LocalStore::open_existing(&path).unwrap();
    let manager = store
        .add_staff(
            "Test manager".into(),
            StaffRole::Manager,
            "6317".into(),
            false,
        )
        .unwrap();
    let cook = store
        .list_staff()
        .into_iter()
        .find(|s| matches!(s.role, StaffRole::Cook))
        .unwrap();
    for (id, item) in [("other", "item-fries"), ("void", "item-caesar")] {
        store
            .create_order(
                Some(id.into()),
                "fixture".into(),
                vec![(item.into(), 1, 1, 1)],
            )
            .unwrap();
        store.send_order_to_kitchen(id).unwrap();
    }
    store.void_order("void").unwrap();
    drop(store);
    let svc = StandaloneService::open(&path, SITE, "test".into()).unwrap();
    let manager = svc
        .inner
        .lock()
        .unwrap()
        .issue_session(&manager)
        .ok()
        .unwrap();
    let cook = svc.inner.lock().unwrap().issue_session(&cook).ok().unwrap();
    let app = svc.clone().router();
    (dir, svc, app, manager, cook)
}

async fn register(app: &Router) -> (String, Value) {
    let (status, body) = call(
        app,
        "POST",
        "/v1/displays/register",
        "",
        SITE,
        json!({"assignedView":"all","isPaired":true}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let data = &body["data"];
    let pair = json!({"pairingCode":data["pairingCode"],"name":"Test cold rail","assignedMode":"kitchen","assignedView":"cold","configuration":{"stationId":"cold"}});
    (data["deviceToken"].as_str().unwrap().to_owned(), pair)
}

#[tokio::test]
async fn anonymous_and_public_views_expose_no_tickets() {
    let (_dir, _svc, app, _, _) = fixture();
    let (status, body) = call(&app, "GET", KITCHEN, "", SITE, json!({})).await;
    assert_eq!(
        (status, body["data"]["tickets"].as_array().map(Vec::len)),
        (StatusCode::UNAUTHORIZED, None)
    );
    for view in ["guest", "pickup", "marketing", "staff", "manager"] {
        let url = format!("/v1/displays/projection?mode={view}&view=all");
        let (status, body) = call(&app, "GET", &url, "", Uuid::nil(), json!({})).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["data"]["tickets"], json!([]));
        assert!(!body.to_string().contains("test-check"));
        if view == "guest" {
            assert!(!body["data"]["categories"].as_array().unwrap().is_empty());
        }
    }
}

#[tokio::test]
async fn pairing_requires_manager_and_explicit_registered_station() {
    let (dir, _svc, app, manager, cook) = fixture();
    let (token, body) = register(&app).await;
    let path = dir.path().join("station");
    let before = fs::read(&path).unwrap();
    let legacy = json!({"pairing_code":body["pairingCode"],"name":"fixture","screen_type":"kds"});
    assert_eq!(
        call(&app, "POST", PAIR, "", SITE, legacy).await.0,
        StatusCode::UNAUTHORIZED
    );
    for (auth, site, expected) in [
        ("", SITE, StatusCode::UNAUTHORIZED),
        (&cook, SITE, StatusCode::FORBIDDEN),
        (&manager, Uuid::from_u128(109), StatusCode::FORBIDDEN),
    ] {
        assert_eq!(
            call(&app, "POST", PAIR, auth, site, body.clone()).await.0,
            expected
        );
    }
    for (key, value) in [
        ("pairingCode", "000000"),
        ("assignedView", "unknown"),
        ("assignedView", ""),
        ("assignedView", "all"),
    ] {
        let mut invalid = body.clone();
        invalid[key] = json!(value);
        assert!(call(&app, "POST", PAIR, &manager, SITE, invalid)
            .await
            .0
            .is_client_error());
    }
    assert_eq!(
        call(&app, "GET", KITCHEN, &token, SITE, json!({})).await.0,
        StatusCode::FORBIDDEN
    );
    assert!(fs::read(path).unwrap() == before);
}

#[tokio::test]
async fn one_bound_station_only_and_delete_revokes_without_touching_orders() {
    let (dir, svc, app, manager, cook) = fixture();
    let (token, body) = register(&app).await;
    let (status, paired) = call(&app, "POST", PAIR, &manager, SITE, body.clone()).await;
    assert_eq!(status, StatusCode::OK);
    let url = format!("/v1/displays/{}", paired["data"]["id"].as_str().unwrap());
    let path = dir.path().join("station");
    let before = fs::read(&path).unwrap();
    let pending = svc.inner.lock().unwrap().store.pending_outbox_len();
    let order = svc
        .inner
        .lock()
        .unwrap()
        .store
        .get_order("test-check")
        .unwrap();
    assert_eq!(
        call(&app, "POST", PAIR, &manager, SITE, body).await.0,
        StatusCode::CONFLICT
    );
    let (status, session) =
        call(&app, "GET", "/v1/displays/session", &token, SITE, json!({})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(session["data"]["assignedView"], "cold");
    let (status, projection) = call(&app, "GET", KITCHEN, &token, SITE, json!({})).await;
    assert_eq!(status, StatusCode::OK);
    let tickets = projection["data"]["tickets"].as_array().unwrap();
    assert_eq!(tickets.len(), 1);
    assert_eq!(tickets[0]["orderId"], "test-check");
    assert_eq!(tickets[0]["station"], "cold");
    let (status, live) = call(
        &app,
        "GET",
        "/v1/kds/tickets?station=cold",
        &cook,
        SITE,
        json!({}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let original = live["data"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["orderId"] == "test-check")
        .unwrap();
    assert!(original["fired_at"].is_string());
    assert_eq!(tickets[0]["fired_at"], original["fired_at"]);
    for (auth, site) in [
        ("forged", SITE),
        (&cook, SITE),
        (&manager, SITE),
        (&token, Uuid::nil()),
        (&token, Uuid::from_u128(109)),
    ] {
        let (status, denied) = call(&app, "GET", KITCHEN, auth, site, json!({})).await;
        assert!(matches!(
            status,
            StatusCode::FORBIDDEN | StatusCode::UNAUTHORIZED
        ));
        assert!(denied.get("data").is_none());
    }
    for view in [
        "fry",
        "all",
        "expo",
        "",
        "cold&tenantId=forged",
        "cold&view=expo",
    ] {
        let uri = format!("/v1/displays/projection?mode=kitchen&view={view}");
        let (status, data) = call(&app, "GET", &uri, &token, SITE, json!({})).await;
        assert!(status.is_client_error() && data.get("data").is_none());
    }
    for id in ["forged", "tkt-other-fry", "tkt-test-check-cold"] {
        assert!(call(
            &app,
            "POST",
            "/v1/displays/bump",
            &token,
            SITE,
            json!({"ticketId":id})
        )
        .await
        .0
        .is_client_error());
    }
    assert_eq!(
        call(
            &app,
            "PATCH",
            &url,
            &cook,
            SITE,
            json!({"assignedView":"all"})
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        call(&app, "DELETE", &url, "", SITE, json!({})).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert!(fs::read(&path).unwrap() == before);
    assert_eq!(
        svc.inner.lock().unwrap().store.pending_outbox_len(),
        pending
    );
    assert_eq!(
        call(&app, "DELETE", &url, &manager, SITE, json!({}))
            .await
            .0,
        StatusCode::OK
    );
    assert!(call(&app, "GET", KITCHEN, &token, SITE, json!({}))
        .await
        .0
        .is_client_error());
    let guard = svc.inner.lock().unwrap();
    assert_eq!(guard.store.pending_outbox_len(), pending + 1);
    assert_eq!(
        json!(guard.store.get_order("test-check").unwrap()),
        json!(order)
    );
    let report = guard.store.get_z_report();
    assert_eq!(
        (report.cash_sales_cents, report.expected_cash_cents),
        (0, 20_000)
    );
}
