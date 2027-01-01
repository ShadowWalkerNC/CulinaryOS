//! Opt-in browser contract. No installed station, production store or device.
use super::*;
use std::{
    io::{BufRead, BufReader},
    process::{Command, Stdio},
};

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
#[ignore = "requires local Chromium, Playwright, and cached workspace modules"]
async fn cos02_operator_boundary() {
    run_operator("whole", 1516).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
#[ignore = "requires local Chromium, Playwright, and cached workspace modules"]
async fn cos03_seat_boundary() {
    run_operator("seats", 3031).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
#[ignore = "requires local Chromium, Playwright, and cached workspace modules"]
async fn cos04_station_analytics() {
    run_operator("analytics", 0).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
#[ignore = "requires local Chromium, Playwright, and cached workspace modules"]
async fn cos05_independent_kitchen() {
    run_operator("kitchen", 0).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
#[ignore = "requires local Chromium, Playwright, and cached workspace modules"]
async fn cos06_scoped_kitchen_lock() {
    run_operator("lock", 0).await;
}

async fn serve_fixture(svc: &StandaloneService) -> (String, tokio::task::JoinHandle<()>) {
    let app = svc.clone().router();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (url, task)
}

async fn run_operator(scenario: &str, sales: i64) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("operator.store");
    let site = Uuid::new_v4();
    if matches!(scenario, "kitchen" | "lock") {
        LocalStore::seed_kds_test(&path, site);
    }
    let svc = StandaloneService::open(&path, site, "test".into()).unwrap();
    let (url, task) = serve_fixture(&svc).await;
    let mut command = Command::new("node");
    let second = if scenario == "lock" {
        let path = dir.path().join("second.store");
        let site = Uuid::new_v4();
        LocalStore::seed_kds_test(&path, site);
        let other = StandaloneService::open(&path, site, "test".into()).unwrap();
        let (url, task) = serve_fixture(&other).await;
        command.env("COS06_SECOND_ORIGIN", url);
        Some((task, fs::read(&path).unwrap(), path))
    } else {
        None
    };
    let script = match scenario {
        "kitchen" => Path::new("tests/server/cos05-kds.mjs"),
        "lock" => Path::new("tests/server/cos06-lock.mjs"),
        _ => Path::new("tests/server/cos02-operator.mjs"),
    };
    let mut child = command
        .arg(if script.exists() {
            script.to_owned()
        } else {
            Path::new("../..").join(script)
        })
        .arg(url)
        .arg(site.to_string())
        .arg(scenario)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut snapshot = None;
    let mut count = 0;
    for line in BufReader::new(child.stdout.take().unwrap()).lines() {
        let line = line.unwrap();
        match line.as_str() {
            "snapshot" => {
                snapshot = Some((
                    fs::read(&path).unwrap(),
                    svc.inner.lock().unwrap().store.pending_outbox_len(),
                ));
            }
            "unchanged" => {
                let (bytes, pending) = snapshot.take().unwrap();
                assert!(bytes == fs::read(&path).unwrap());
                assert_eq!(
                    pending,
                    svc.inner.lock().unwrap().store.pending_outbox_len()
                );
                count += 1;
            }
            "revoke" if scenario != "lock" => svc.inner.lock().unwrap().sessions.clear(),
            _ => {
                println!("{line}");
                continue;
            }
        }
        writeln!(child.stdin.as_mut().unwrap(), "ok").unwrap();
    }
    assert!(child.wait().unwrap().success());
    assert!(count >= 2);
    task.abort();
    let _ = task.await;
    drop(svc);
    if let Some((task, original, other_path)) = second {
        task.abort();
        let _ = task.await;
        assert!(original == fs::read(other_path).unwrap());
        let reopened = StandaloneService::open(&path, site, "test".into()).unwrap();
        let state = reopened.inner.lock().unwrap();
        assert!(state.sessions.is_empty());
        let order = state.store.get_order("test-check").unwrap();
        assert_eq!((order.total_cents, order.paid_cents), (1516, 0));
        assert_eq!(state.store.get_z_report().expected_cash_cents, 20_000);
    }
    let mut store = LocalStore::open_existing(&path).unwrap();
    assert!(store.list_tickets(None).is_empty());
    let report = store.get_z_report();
    if matches!(scenario, "kitchen" | "lock") {
        assert_eq!(report.cash_sales_cents, 0);
        let events = store.drain_sync_outbox().unwrap();
        assert_eq!(
            events
                .iter()
                .filter(|e| e["type"] == "kds.ticket.bumped")
                .count(),
            1
        );
        assert_eq!(report.shift_id, "drawer-default");
        return;
    }
    if scenario == "analytics" {
        assert_eq!((report.order_count, report.cash_sales_cents), (0, 0));
        assert_eq!(report.shift_id, "drawer-default");
        return;
    }
    assert_eq!(report.shift_id, "qa-second");
    assert_eq!((report.order_count, report.cash_sales_cents), (1, sales));
    assert_eq!(report.expected_cash_cents, 1500 + sales);
}
