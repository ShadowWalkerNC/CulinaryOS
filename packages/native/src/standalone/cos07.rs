use super::*;

async fn login(app: &Router, pin: &str) -> String {
    let (status, response) = call(
        app,
        "POST",
        "/v1/auth/pin-login",
        "",
        Uuid::nil(),
        json!({"pin":pin}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    response["data"]["token"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn independent_sessions_read_only_pacing_after_restart() {
    const API: &str = "/v1/kds/pacing";
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("station");
    let site = Uuid::from_u128(107);
    LocalStore::seed_kds_test(&path, site);
    let original = LocalStore::open_existing(&path)
        .unwrap()
        .list_tickets(None)
        .pop()
        .unwrap();
    let fire = unix_secs_to_iso8601(original.recorded_fire().unwrap());
    let svc = StandaloneService::open(&path, site, "test".into()).unwrap();
    let app = svc.clone().router();
    let cashier = login(&app, "7373").await;
    let cook = login(&app, "8282").await;
    let second = login(&app, "8282").await;
    assert!(cook != second);
    let before = fs::read(&path).unwrap();
    let pending = svc.inner.lock().unwrap().store.pending_outbox_len();
    let (status, projection) = call(
        &app,
        "GET",
        "/v1/displays/projection?mode=kitchen&view=all",
        "",
        Uuid::nil(),
        json!({}),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(projection.get("data").is_none());
    for (token, tenant, expected) in [
        ("", site, StatusCode::UNAUTHORIZED),
        (cashier.as_str(), site, StatusCode::FORBIDDEN),
        (&cook, Uuid::from_u128(108), StatusCode::FORBIDDEN),
        (&cook, Uuid::nil(), StatusCode::FORBIDDEN),
    ] {
        let (status, body) = call(&app, "GET", API, token, tenant, json!({})).await;
        assert_eq!(status, expected);
        assert!(body.get("data").is_none() && body.get("summary").is_none());
    }
    for token in [&cook, &second] {
        let (status, body) = call(&app, "GET", API, token, site, json!({})).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["ok"], true);
        assert_eq!(body["data"].as_array().unwrap().len(), 1);
        assert_eq!(body["data"][0]["orderId"], "test-check");
        assert!(body["data"][0]["c1ElapsedSeconds"].is_u64());
        assert_eq!(
            body["data"][0]["c1ElapsedSeconds"],
            body["summary"]["longestWaitSeconds"]
        );
        assert_eq!(body["summary"]["activeTickets"], 1);
        assert!(body["summary"]["averagePrepSeconds"].is_null());
        let (status, tickets) = call(&app, "GET", "/v1/kds/tickets", token, site, json!({})).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(tickets["data"][0]["fired_at"], fire);
    }
    assert_eq!(
        call(
            &app,
            "POST",
            "/v1/kds/session/revoke",
            &cook,
            site,
            json!({})
        )
        .await
        .0,
        StatusCode::OK
    );
    assert_eq!(
        call(&app, "GET", API, &cook, site, json!({})).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        call(&app, "GET", API, &second, site, json!({})).await.0,
        StatusCode::OK
    );
    assert_eq!(
        call(&app, "GET", API, &cashier, site, json!({})).await.0,
        StatusCode::FORBIDDEN
    );
    assert!(before == fs::read(&path).unwrap());
    assert_eq!(
        pending,
        svc.inner.lock().unwrap().store.pending_outbox_len()
    );
    let bump = format!("/v1/kds/tickets/{}/bump", original.id);
    assert_eq!(
        call(&app, "POST", &bump, &cook, site, json!({})).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        call(&app, "POST", &bump, &second, site, json!({})).await.0,
        StatusCode::OK
    );
    drop(app);
    drop(svc);
    let restarted = LocalStore::open_existing(&path).unwrap();
    assert_eq!(restarted.pending_outbox_len(), pending + 1);
    assert!(restarted.list_tickets(None).is_empty());
    let check = restarted.get_order("test-check").unwrap();
    assert_eq!((check.total_cents, check.paid_cents), (1516, 0));
    let z = restarted.get_z_report();
    assert_eq!(
        (
            z.cash_sales_cents,
            z.expected_cash_cents,
            z.cash_variance_cents
        ),
        (0, 20_000, 0)
    );
    drop(restarted);
    let app = StandaloneService::open(&path, site, "test".into())
        .unwrap()
        .router();
    assert_eq!(
        call(&app, "GET", API, &second, site, json!({})).await.0,
        StatusCode::UNAUTHORIZED
    );
    let fresh = login(&app, "8282").await;
    let (status, report) = call(&app, "GET", API, &fresh, site, json!({})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(report["data"], json!([]));
    assert_eq!(report["summary"]["prepSamples"], 1);
    assert!(report["summary"]["averagePrepSeconds"].is_u64());
    assert!(report["summary"]["longestWaitSeconds"].is_null());
}
