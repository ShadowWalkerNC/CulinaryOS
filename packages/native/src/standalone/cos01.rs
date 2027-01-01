use super::*;
use axum::body::Body;
use tower::ServiceExt;

async fn call(
    app: &Router,
    method: &str,
    path: &str,
    token: &str,
    site: Uuid,
    data: Value,
) -> (StatusCode, Value) {
    let mut req = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json");
    if !token.is_empty() {
        req = req.header("authorization", format!("Bearer {token}"));
    }
    if !site.is_nil() {
        req = req.header("x-tenant-id", site.to_string());
    }
    let res = app
        .clone()
        .oneshot(req.body(Body::from(data.to_string())).unwrap())
        .await
        .unwrap();
    let status = res.status();
    let bytes = axum::body::to_bytes(res.into_body(), 65536).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

#[path = "cos07.rs"]
mod cos07;

#[path = "cos08.rs"]
mod cos08;

async fn setup(svc: &StandaloneService) -> (Router, String, String) {
    let app = svc.clone().router();
    assert_eq!(call(&app,"POST","/v1/setup/complete","",Uuid::nil(),json!({"restaurantName":"Synthetic","ownerPin":"8492","loadSampleData":false,"connectSaasDemo":false})).await.0,StatusCode::OK);
    let mut state = svc.inner.lock().unwrap();
    let staff = state.store.list_staff();
    let owner = state.issue_session(&staff[0]).ok().unwrap();
    let server = state.issue_session(&staff[1]).ok().unwrap();
    (app, owner, server)
}

#[tokio::test]
async fn aliases_deny_without_writing() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("station");
    let site = Uuid::from_u128(105);
    let svc = StandaloneService::open(&path, site, "test".into()).unwrap();
    let (app, owner, server) = setup(&svc).await;
    let cook = {
        let mut g = svc.inner.lock().unwrap();
        g.store
            .create_order(
                Some("a".into()),
                "1".into(),
                vec![("item-caesar".into(), 1, 1, 1)],
            )
            .unwrap();
        let staff = g
            .store
            .add_staff("Kitchen".into(), StaffRole::Cook, "8282".into(), false)
            .unwrap();
        g.issue_session(&staff).ok().unwrap()
    };
    let before = fs::read(&path).unwrap();
    let pending = svc.inner.lock().unwrap().store.pending_outbox_len();
    let mut failures = vec![];
    for (method, url, data, denied) in [
        (
            "POST",
            "/v1/orders",
            json!({"orderId":"new","items":[]}),
            &cook,
        ),
        ("PATCH", "/v1/orders/a/send", json!({}), &cook),
        ("POST", "/v1/orders/a/send", json!({}), &cook),
        ("GET", "/v1/kds/tickets", json!({}), &server),
        ("PATCH", "/v1/kds/tickets/x/bump", json!({}), &server),
        ("POST", "/v1/kds/tickets/x/bump", json!({}), &server),
        (
            "POST",
            "/v1/payments/cash",
            json!({"orderId":"a","operationId":"p","tenderedCents":5000}),
            &cook,
        ),
        (
            "POST",
            "/v1/payments/checkout",
            json!({"order_id":"a","amount_cents":5000}),
            &cook,
        ),
        (
            "POST",
            "/v1/orders/a/pay",
            json!({"amountCents":5000}),
            &cook,
        ),
        ("POST", "/v1/pos/sync-deltas", json!({"deltas":[]}), &cook),
        ("POST", "/v1/orders/a/void", json!({}), &server),
        (
            "POST",
            "/v1/drawers/movement",
            json!({"amount_cents":100}),
            &server,
        ),
        (
            "POST",
            "/v1/drawers/close",
            json!({"countedCents":20000}),
            &server,
        ),
        (
            "POST",
            "/v1/hardware/kick-drawer",
            json!({"loopback":true}),
            &cook,
        ),
        (
            "POST",
            "/v1/orders/drawer/open",
            json!({"loopback":true}),
            &cook,
        ),
        ("POST", "/v1/drawers/open", json!({"loopback":true}), &cook),
        ("GET", "/v1/reports/sales-summary", json!({}), &server),
        ("GET", "/v1/reports/pantry-usage", json!({}), &server),
        (
            "POST",
            "/v1/drawers/shifts",
            json!({"shiftId":"two","openingCents":1500}),
            &server,
        ),
        ("GET", "/v1/reports/z-report", json!({}), &server),
        (
            "POST",
            "/v1/reports/z-report/close",
            json!({"managerPin":"8492","actualCashCountedCents":20000}),
            &server,
        ),
    ] {
        for (token, tenant, status) in [
            ("", site, 401),
            ("invalid", site, 401),
            (&owner, Uuid::nil(), 403),
            (&owner, Uuid::from_u128(999), 403),
            (denied, site, 403),
        ] {
            let actual = call(&app, method, url, token, tenant, data.clone()).await.0;
            if actual.as_u16() != status {
                failures.push((method, url, status, actual.as_u16()));
            }
        }
    }
    assert!(failures.is_empty(), "{failures:?}");
    assert_eq!(
        pending,
        svc.inner.lock().unwrap().store.pending_outbox_len()
    );
    assert!(before == fs::read(path).unwrap());
    assert_eq!(
        call(&app, "GET", "/v1/kds/tickets", &cook, site, json!({}))
            .await
            .0,
        StatusCode::OK
    );
    assert_eq!(
        call(&app, "GET", "/v1/reports/z-report", &owner, site, json!({}))
            .await
            .0,
        StatusCode::OK
    );
    svc.inner.lock().unwrap().sessions.clear();
    assert_eq!(
        call(&app, "GET", "/v1/reports/z-report", &owner, site, json!({}))
            .await
            .0,
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn two_cash_shifts_reconcile_independently() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("store");
    let site = Uuid::from_u128(110);
    let mut reports = vec![];
    for (id, item, subtotal, tax, count) in [
        ("one", "item-caesar", 1400, 116, 21516),
        ("two", "item-margherita", 1800, 149, 3449),
    ] {
        let svc = StandaloneService::open(&path, site, "test".into()).unwrap();
        let (app, owner) = if reports.is_empty() {
            let (app, token, _) = setup(&svc).await;
            (app, token)
        } else {
            let app = svc.clone().router();
            let login = call(
                &app,
                "POST",
                "/v1/auth/pin-login",
                "",
                site,
                json!({"pin":"8492"}),
            )
            .await
            .1;
            (app, login["data"]["token"].as_str().unwrap().to_string())
        };
        if id == "two" {
            assert_eq!(
                call(&app, "GET", "/v1/reports/z-report", &owner, site, json!({}))
                    .await
                    .1["data"],
                reports[0]
            );
            let open = json!({"shiftId":"two","openingCents":1500});
            assert_eq!(
                call(
                    &app,
                    "POST",
                    "/v1/drawers/shifts",
                    &owner,
                    site,
                    open.clone()
                )
                .await
                .0,
                StatusCode::OK
            );
            assert_eq!(
                call(&app, "POST", "/v1/drawers/shifts", &owner, site, open)
                    .await
                    .0,
                StatusCode::OK
            );
        }
        if id == "two" {
            let before = fs::read(&path).unwrap();
            for (route, payload) in [
                (
                    "/v1/reports/z-report/close",
                    json!({"managerPin":"8492","actualCashCountedCents":21516,"shiftId":"drawer-default"}),
                ),
                ("/v1/drawers/close", json!({"countedCents":21516})),
                (
                    "/v1/drawers/movement",
                    json!({"amount_cents":5,"shiftId":"drawer-default","operationId":"stale"}),
                ),
            ] {
                assert_eq!(
                    call(&app, "POST", route, &owner, site, payload).await.0,
                    StatusCode::CONFLICT,
                    "{route}"
                );
            }
            assert!(before == fs::read(&path).unwrap());
        }
        let sale = json!({"orderId":id,"items":[{"menuItemId":item,"quantity":1}]});
        assert_eq!(
            call(&app, "POST", "/v1/orders", &owner, site, sale).await.0,
            StatusCode::CREATED
        );
        let (status, t) = call(
            &app,
            "PATCH",
            &format!("/v1/orders/{id}/send"),
            &owner,
            site,
            json!({}),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let ticket = t["data"]["tickets"][0]["id"].as_str().unwrap();
        assert_eq!(
            call(
                &app,
                "PATCH",
                &format!("/v1/kds/tickets/{ticket}/bump"),
                &owner,
                site,
                json!({})
            )
            .await
            .0,
            StatusCode::OK
        );
        let payment = json!({"orderId":id,"operationId":id,"tenderedCents":2500});
        for _ in 0..2 {
            assert_eq!(
                call(
                    &app,
                    "POST",
                    "/v1/payments/cash",
                    &owner,
                    site,
                    payment.clone()
                )
                .await
                .0,
                StatusCode::OK
            );
        }
        let shift = if id == "one" { "drawer-default" } else { "two" };
        let close = json!({"managerPin":"8492","actualCashCountedCents":count,"shiftId":shift});
        let (status, z) = call(
            &app,
            "POST",
            "/v1/reports/z-report/close",
            &owner,
            site,
            close.clone(),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let report = &z["data"];
        assert_eq!(report["grossSalesCents"], subtotal);
        assert_eq!(report["taxCollectedCents"], tax);
        assert_eq!(report["cashVarianceCents"], 0);
        assert_eq!(report["expectedCashCents"], count);
        assert_eq!(report["orderCount"], 1);
        assert_eq!(
            call(
                &app,
                "POST",
                "/v1/reports/z-report/close",
                &owner,
                site,
                close
            )
            .await
            .1,
            z
        );
        reports.push(report.clone());
    }
    assert_ne!(reports[0]["zReportNumber"], reports[1]["zReportNumber"]);
    let store = LocalStore::open_existing(&path).unwrap();
    assert!(store.list_tickets(None).is_empty());
    assert_eq!(store.get_z_report().cash_variance_cents, 0);
}

#[tokio::test]
async fn mismatch_visible_and_changed_reclose_denied() {
    let dir = tempfile::tempdir().unwrap();
    let site = Uuid::from_u128(100);
    let svc = StandaloneService::open(&dir.path().join("db"), site, "test".into()).unwrap();
    let (app, owner, _) = setup(&svc).await;
    for (count, expected) in [(19993, 200), (20000, 409)] {
        let (status, r) = call(
            &app,
            "POST",
            "/v1/reports/z-report/close",
            &owner,
            site,
            json!({"managerPin":"8492","actualCashCountedCents":count}),
        )
        .await;
        assert_eq!(status.as_u16(), expected);
        if expected == 200 {
            assert_eq!(r["data"]["cashVarianceCents"], -7);
        }
    }
}

#[tokio::test]
async fn cash_aliases_require_explicit_keys_and_cash() {
    let dir = tempfile::tempdir().unwrap();
    let site = Uuid::from_u128(101);
    let svc = StandaloneService::open(&dir.path().join("db"), site, "test".into()).unwrap();
    let (app, owner, _) = setup(&svc).await;
    svc.inner
        .lock()
        .unwrap()
        .store
        .create_order(
            Some("a".into()),
            "1".into(),
            vec![("item-caesar".into(), 1, 1, 1)],
        )
        .unwrap();
    for path in ["/v1/orders/a/pay", "/v1/payments/checkout"] {
        for data in [
            json!({"order_id":"a","amount_cents":5000}),
            json!({"order_id":"a","amount_cents":5000,"operationId":"op","payment_method":"card"}),
        ] {
            assert_eq!(
                call(&app, "POST", path, &owner, site, data).await.0,
                StatusCode::UNPROCESSABLE_ENTITY
            );
        }
    }
    assert_eq!(
        svc.inner
            .lock()
            .unwrap()
            .store
            .get_z_report()
            .cash_sales_cents,
        0
    );
}

#[tokio::test]
async fn inventory_aliases_deny_without_side_effects() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("store");
    let site = Uuid::from_u128(112);
    let svc = StandaloneService::open(&path, site, "test".into()).unwrap();
    let (app, owner, server) = setup(&svc).await;
    let po = json!({"id":"test","poNumber":"test","vendorId":"v","vendorName":"test","status":"draft","totalCents":0,"lines":[],"createdAt":""});
    let before = fs::read(&path).unwrap();
    let pending = svc.inner.lock().unwrap().store.pending_outbox_len();
    let mut failed = vec![];
    for (method, url, data) in [
        ("GET", "/v1/pantry", json!({})),
        ("GET", "/v1/pantry/par-levels", json!({})),
        ("GET", "/v1/purchasing/items", json!({})),
        ("GET", "/v1/purchasing/vendors", json!({})),
        ("GET", "/v1/purchasing/order-guide", json!({})),
        ("GET", "/v1/pantry/purchase-orders", json!({})),
        ("GET", "/v1/purchasing/orders", json!({})),
        ("GET", "/v1/purchasing/purchase-orders", json!({})),
        ("POST", "/v1/pantry/purchase-orders", po.clone()),
        ("POST", "/v1/purchasing/orders", po.clone()),
        ("POST", "/v1/purchasing/purchase-orders", po),
        (
            "PATCH",
            "/v1/pantry/purchase-orders/test/approve",
            json!({}),
        ),
        ("PATCH", "/v1/pantry/purchase-orders/test/send", json!({})),
        (
            "POST",
            "/v1/purchasing/purchase-orders/test/receive",
            json!({}),
        ),
        ("DELETE", "/v1/pantry/purchase-orders/test", json!({})),
        (
            "POST",
            "/v1/pantry/purchase-orders/auto-generate",
            json!({}),
        ),
        ("POST", "/v1/purchasing/suggested-order", json!({})),
        ("POST", "/v1/purchasing/split-mrp-optimizer", json!({})),
        ("GET", "/v1/ops/food-cost", json!({})),
        ("GET", "/v1/ops/food-cost/variance", json!({})),
        ("POST", "/v1/kds/86", json!({"itemId":"item-caesar"})),
        ("POST", "/v1/kds/86-items/item-caesar/toggle-86", json!({})),
        (
            "POST",
            "/v1/kds/86-items/item-caesar/set-count",
            json!({"count":0}),
        ),
    ] {
        for (key, tenant, want) in [
            ("", site, 401),
            ("bad", site, 401),
            (&owner, Uuid::nil(), 403),
            (&owner, Uuid::from_u128(222), 403),
            (&server, site, 403),
        ] {
            let status = call(&app, method, url, key, tenant, data.clone()).await.0;
            if status.as_u16() != want {
                failed.push((url, status));
            }
        }
    }
    assert!(failed.is_empty(), "{} incorrect denials", failed.len());
    assert!(before == fs::read(&path).unwrap());
    assert_eq!(
        pending,
        svc.inner.lock().unwrap().store.pending_outbox_len()
    );
    assert_eq!(
        call(&app, "GET", "/v1/purchasing/items", &owner, site, json!({}))
            .await
            .0,
        StatusCode::OK
    );
}

#[tokio::test]
async fn movement_retries_only_post_once() {
    let dir = tempfile::tempdir().unwrap();
    let site = Uuid::from_u128(100);
    let svc = StandaloneService::open(&dir.path().join("db"), site, "test".into()).unwrap();
    let (app, owner, _) = setup(&svc).await;
    for (amount, want) in [(12, 200), (12, 200), (13, 409)] {
        let r = call(
            &app,
            "POST",
            "/v1/drawers/movement",
            &owner,
            site,
            json!({"amount_cents":amount,"operationId":"in","reason":"float"}),
        )
        .await;
        assert_eq!(r.0.as_u16(), want);
    }
    let z = svc.inner.lock().unwrap().store.get_z_report();
    assert_eq!((z.expected_cash_cents, z.cash_sales_cents), (20012, 0));
}

#[tokio::test]
async fn unfinished_checks_do_not_lock_the_next_shift() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("store");
    let site = Uuid::from_u128(115);
    let svc = StandaloneService::open(&path, site, "test".into()).unwrap();
    let (app, owner, _) = setup(&svc).await;
    svc.inner
        .lock()
        .unwrap()
        .store
        .create_order(
            Some("pending".into()),
            "1".into(),
            vec![("item-caesar".into(), 1, 1, 1)],
        )
        .unwrap();
    for sent in [false, true] {
        if sent {
            svc.inner
                .lock()
                .unwrap()
                .store
                .send_order_to_kitchen("pending")
                .unwrap();
        }
        let before = fs::read(&path).unwrap();
        for (url, body) in [
            ("/v1/drawers/close", json!({"countedCents":20000})),
            (
                "/v1/reports/z-report/close",
                json!({"managerPin":"8492","actualCashCountedCents":20000}),
            ),
        ] {
            assert_eq!(
                call(&app, "POST", url, &owner, site, body).await.0,
                StatusCode::CONFLICT
            );
        }
        assert!(before == fs::read(&path).unwrap());
    }
}
