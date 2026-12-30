use super::*;
use axum::{
    body::{to_bytes, Body},
    http::{Request, StatusCode},
};
use tower::ServiceExt;
use uuid::Uuid;

// Arithmetic vectors from formula-v1, in cents. No supplier or menu records.
fn vector() -> Value {
    json!({"schemaVersion":1,"recipeId":"menu","serving":{"quantity":1,"unit":"each"},
    "scenario":{"fixedPerDayCents":10000,"feeBps":500,"volume":50},
    "book":{"packs":[
        {"id":"p","ingredientId":"brisket","selected":true,"priceCents":480,"quantity":1,"unit":"lb","yieldDecimal":null,"provenance":"proposed"},
        {"id":"t","ingredientId":"tray","selected":true,"priceCents":1000,"quantity":100,"unit":"each","provenance":"verified"}],
    "recipes":[
        {"id":"brisket","provenance":"verified","output":{"quantity":8,"unit":"oz","provenance":"verified"},
          "lines":[{"key":"raw","kind":"ingredient","refId":"brisket","quantity":1,"unit":"lb","basis":"AP"}]},
        {"id":"menu","provenance":"observed","output":{"quantity":1,"unit":"each","provenance":"verified"},
          "lines":[{"key":"meat","kind":"component","refId":"brisket","quantity":4,"unit":"oz"},
                   {"key":"pkg","kind":"packaging","refId":"tray","quantity":1,"unit":"each","basis":"AP"}]}]}})
}
fn run(v: &Value) -> Result<Value> {
    preview(serde_json::from_value(v.clone()).map_err(|_| "schema")?)
}

#[test]
fn conversions() {
    for (n, from, to, expected) in [
        (16, "oz", "lb", 1),
        (1, "cup", "tsp", 48),
        (1, "gal", "fl oz", 128),
        (1, "kg", "g", 1000),
        (1, "set", "ea", 1),
    ] {
        assert_eq!(
            convert(Ratio::int(n).unwrap(), from, to, &Bridges::default()).unwrap(),
            Ratio::int(expected).unwrap()
        );
    }
    assert!(convert(Ratio::ONE, "oz", "fl oz", &Bridges::default()).is_err());
    let b = Bridges {
        density_g_per_ml: Some(2.into()),
        grams_per_each: Some(50.into()),
        ml_per_each: Some(25.into()),
    };
    for (a, z, n) in [("ml", "g", 2), ("each", "g", 50), ("each", "ml", 25)] {
        let q = convert(Ratio::ONE, a, z, &b).unwrap();
        assert_eq!(q, Ratio::int(n).unwrap());
        assert_eq!(convert(q, z, a, &b).unwrap(), Ratio::ONE);
    }
}

#[test]
fn nested_portion_and_daily() {
    let mut v = vector();
    let r = run(&v).unwrap();
    assert_eq!(r["batches"][0]["lines"][0]["packPriceCents"], 480);
    assert_eq!(r["batches"][1]["lines"][0]["foodCents"], 240);
    assert_eq!(r["batches"][1]["lines"][1]["packagingCents"], 10);
    assert_eq!(
        r["portion"],
        json!({"foodCents":240,"packagingCents":10,"totalCents":250,"targetPriceCents":800,"provenance":"proposed","issues":[]})
    );
    assert_eq!(
        r["scenario"],
        json!({"floorPriceCents":474,"foodTargetCents":800,"suggestedPriceCents":800,"dailyAfterFixedCents":15500,"contributionCents":510,"breakEvenUnits":20,"issues":[]})
    );
    v["book"]["packs"][0]["priceCents"] = json!(960);
    assert_eq!(run(&v).unwrap()["portion"]["foodCents"], 480);
    v["scenario"]["menuPriceCents"] = json!(100);
    let s = &run(&v).unwrap()["scenario"];
    assert!(s["breakEvenUnits"].is_null());
    assert_eq!(s["dailyAfterFixedCents"], -29750);
}

#[test]
fn menu_budget_is_not_a_quote_or_approval() {
    let mut v = vector();
    v["scenario"] = json!({"menuPriceCents": 1599});
    v["book"]["packs"][0]["priceCents"] = Value::Null;
    v["book"]["packs"][0]["quantity"] = Value::Null;
    let result = run(&v).unwrap();
    let s = &result["scenario"];
    assert_eq!(s["foodBudgetCents"], 479);
    assert_eq!(s["menuPriceCents"], 1599);
    assert!(s["withinFoodTarget"].is_null());
    assert!(s["suggestedPriceCents"].is_null());
    assert!(s["dailyAfterFixedCents"].is_null());
    assert!(result["portion"]["foodCents"].is_null());
    assert_eq!(
        result["batches"][0]["issues"],
        json!(["raw: brisket missing pack price, pack quantity"])
    );
    v["book"]["recipes"][0]["lines"][0]["basis"] = json!("EP");
    assert!(run(&v).unwrap()["batches"][0]["issues"][0]
        .as_str()
        .unwrap()
        .contains("usable yield"));
    v["approved"] = json!(true);
    assert!(run(&v).is_err());
}

#[test]
fn incomplete_book_does_not_bypass_price_validation() {
    for (key, value) in [
        ("menuPriceCents", -1i64),
        ("fixedPerDayCents", -1),
        ("profitPerDayCents", -1),
        ("volume", 0),
        ("feeBps", 10000),
        ("menuPriceCents", 9_007_199_254_740_992),
    ] {
        let mut v = vector();
        v["book"]["packs"][0]["priceCents"] = Value::Null;
        v["scenario"] = json!({(key): value});
        assert!(run(&v).is_err(), "{key}");
    }
}

#[test]
fn menu_target_uses_fractional_cost_before_rounding() {
    let mut v = vector();
    // Half of a 5-cent batch is 2.5 cents. At 30% the minimum menu price is 9 cents.
    v["book"]["packs"][0]["priceCents"] = json!(5);
    for (menu, within) in [(8, false), (9, true)] {
        v["scenario"]["menuPriceCents"] = json!(menu);
        let result = run(&v).unwrap();
        assert_eq!(result["portion"]["targetPriceCents"], 9);
        assert_eq!(result["scenario"]["foodTargetCents"], 9);
        assert_eq!(result["scenario"]["withinFoodTarget"], within);
    }
    v["scenario"]["menuPriceCents"] = json!(0);
    assert!(run(&v).unwrap()["scenario"]["withinFoodTarget"].is_null());
    v["scenario"] = json!({"menuPriceCents":10});
    v["targetBps"] = json!(2500);
    v["book"]["packs"][1]["priceCents"] = Value::Null;
    let s = &run(&v).unwrap()["scenario"];
    assert_eq!(s["foodBudgetCents"], 2);
    assert_eq!(s["withinFoodTarget"], true);
    assert!(s["suggestedPriceCents"].is_null());
}

#[test]
fn pack_ratios_and_yield() {
    let mut v = vector();
    for (size, unit, used, expected) in [(0.25, "oz", 8.0, 960), (0.25, "lb", 0.5, 60)] {
        let p = &mut v["book"]["packs"][0];
        p["priceCents"] = json!(30);
        p["quantity"] = json!(size);
        p["unit"] = json!(unit);
        let l = &mut v["book"]["recipes"][0]["lines"][0];
        l["quantity"] = json!(used);
        l["unit"] = json!(unit);
        assert_eq!(run(&v).unwrap()["batches"][0]["foodCents"], expected);
    }
    let mut v = vector();
    v["book"]["recipes"][0]["lines"][0]["basis"] = json!("EP");
    assert!(run(&v).unwrap()["portion"]["foodCents"].is_null());
    v["book"]["packs"][0]["yieldDecimal"] = json!(0.8);
    assert_eq!(run(&v).unwrap()["portion"]["foodCents"], 300);
    v["book"]["recipes"][0]["lines"][0]["basis"] = json!("AP");
    assert_eq!(run(&v).unwrap()["portion"]["foodCents"], 240);
    v["book"]["packs"][0]["priceCents"] = json!(1);
    let r = run(&v).unwrap();
    assert_eq!(r["portion"]["foodCents"], 1);
    assert_eq!(r["portion"]["targetPriceCents"], 2);
}

#[test]
fn partial_and_optional() {
    let mut v = vector();
    v["book"]["packs"][0]["priceCents"] = Value::Null;
    let mut draft = v.clone();
    draft["book"]["recipes"][1]["lines"][0]["unit"] = json!("cup");
    let portion = &run(&draft).unwrap()["portion"];
    assert!(portion["totalCents"].is_null());
    assert!(portion["issues"]
        .to_string()
        .contains("missing dimension bridge"));
    assert!(run(&v).unwrap()["portion"]["foodCents"].is_null());
    v["book"]["packs"][0]["priceCents"] = json!(0);
    assert_eq!(run(&v).unwrap()["portion"]["foodCents"], 0);
    v["book"]["recipes"][0]["lines"][0]["optional"] = json!(true);
    assert!(run(&v).unwrap()["portion"]["foodCents"].is_null());
    v["book"]["decisions"] = json!({"brisket:raw":true});
    assert_eq!(run(&v).unwrap()["portion"]["foodCents"], 0);
    v["book"]["packs"][0]["priceCents"] = json!(480);
    v["book"]["decisions"]["brisket:raw"] = json!(false);
    assert_eq!(run(&v).unwrap()["portion"]["foodCents"], 0);
    let mut v = vector();
    v["book"]["packs"].as_array_mut().unwrap().pop();
    let r = run(&v).unwrap();
    assert_eq!(r["portion"]["foodCents"], 240);
    assert!(r["portion"]["totalCents"].is_null());
    assert!(r["scenario"]["suggestedPriceCents"].is_null());
    v["book"]["recipes"][0]["output"] = Value::Null;
    let r = run(&v).unwrap();
    assert_eq!(r["batches"][0]["foodCents"], 480);
    assert!(r["portion"]["foodCents"].is_null());
}

#[test]
fn invalid_books_fail_closed() {
    for (path, value) in [
        ("/book/recipes/1/lines/0/refId", json!("menu")),
        ("/book/recipes/1/lines/0/refId", json!("unknown")),
        ("/book/recipes/1/lines/0/unit", json!("ml")),
        ("/book/recipes/1/lines/0/key", json!("pkg")),
        ("/book/packs/1/ingredientId", json!("brisket")),
        ("/book/packs/1/id", json!("p")),
        ("/book/packs/0/priceCents", json!(-1)),
        ("/book/packs/0/priceCents", json!(0.1)),
        ("/book/packs/0/provenance", json!("unknown")),
        ("/schemaVersion", json!(2)),
        ("/serving/quantity", json!(1e30)),
    ] {
        let mut v = vector();
        *v.pointer_mut(path).unwrap() = value;
        assert!(run(&v).is_err(), "{path}");
    }
    let mut v = vector();
    v["book"]["packs"][0]["tenantId"] = json!(Uuid::new_v4());
    assert!(run(&v).is_err());
}

async fn request(
    app: &axum::Router,
    site: Uuid,
    token: &str,
    path: &str,
    body: String,
) -> (StatusCode, Value) {
    let req = Request::post(format!("/v1/kitchenkit/recipes/{path}"))
        .header("x-tenant-id", site.to_string())
        .header("authorization", format!("Bearer {token}"))
        .header("content-type", "application/json")
        .body(Body::from(body))
        .unwrap();
    let res = app.clone().oneshot(req).await.unwrap();
    assert_eq!(res.headers()["cache-control"], "no-store");
    let status = res.status();
    let bytes = to_bytes(res.into_body(), 65536).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap_or_default())
}

#[tokio::test]
async fn grant_is_scoped_rechecked_and_bounded() {
    use sha2::{Digest, Sha256};
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    };
    let site = Uuid::new_v4();
    let user = Uuid::new_v4();
    let session = Uuid::new_v4().to_string();
    let hash = hex::encode(Sha256::digest(&session));
    let live = Arc::new(AtomicBool::new(true));
    let auth = live.clone();
    let app = router(move |h| {
        let valid = h == hash && auth.load(Ordering::SeqCst);
        async move {
            if valid {
                Ok((site, user))
            } else {
                Err(StatusCode::FORBIDDEN)
            }
        }
    });
    let grant = "preview-grant";
    let cost = "cost-preview";
    assert_eq!(request(&app, site, "", cost, String::new()).await.0, 401);
    assert_eq!(
        request(&app, Uuid::new_v4(), &session, grant, String::new())
            .await
            .0,
        403
    );
    let token = request(&app, site, &session, grant, String::new()).await.1["data"]["token"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_eq!(
        request(&app, site, &session, grant, String::new()).await.1["data"]["token"],
        token
    );
    assert_eq!(
        request(&app, site, &token, grant, String::new()).await.0,
        403
    );
    assert_eq!(
        request(&app, site, &token, cost, vector().to_string())
            .await
            .1["data"],
        run(&vector()).unwrap()
    );
    assert_eq!(
        request(&app, site, &token, cost, " ".repeat(65537)).await.0,
        413
    );
    assert_eq!(
        request(&app, site, &token, cost, r#"{"tenantId":"other"}"#.into())
            .await
            .0,
        400
    );
    live.store(false, Ordering::SeqCst);
    assert_eq!(
        request(&app, site, &token, cost, vector().to_string())
            .await
            .0,
        403
    );
    live.store(true, Ordering::SeqCst);
    for _ in 0..55 {
        assert_eq!(
            request(&app, site, &session, cost, "{}".into()).await.0,
            400
        )
    }
    assert_eq!(
        request(&app, site, &token, cost, vector().to_string())
            .await
            .0,
        429
    );
}
