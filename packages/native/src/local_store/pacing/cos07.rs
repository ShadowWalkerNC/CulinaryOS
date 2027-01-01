use super::*;
use serde_json::json;
use uuid::Uuid;

fn fixture() -> (tempfile::TempDir, LocalStore) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("station");
    LocalStore::seed_kds_test(&path, Uuid::from_u128(107));
    (dir, LocalStore::open_existing(&path).unwrap())
}

#[test]
fn persisted_multi_station_elapsed_and_prep_survive_replay() {
    let (dir, mut store) = fixture();
    let path = dir.path().join("station");
    let ticket = store.list_tickets(None).pop().unwrap();
    assert!(ticket.recorded_fire().is_some());
    store
        .state
        .tickets
        .get_mut(&ticket.id)
        .unwrap()
        .fired_at_unix = Some(1000);
    store.set_item_available("item-margherita", true).unwrap();
    let order = store
        .create_order(
            Some("second".into()),
            "B".into(),
            vec![
                ("item-caesar".into(), 1, 1, 1),
                ("item-margherita".into(), 1, 1, 1),
                ("item-caesar".into(), 1, 1, 2),
            ],
        )
        .unwrap();
    let sent = store.send_order_to_kitchen(&order.id).unwrap();
    assert_eq!(sent.len(), 2);
    assert_eq!(sent[0].fired_at_unix, sent[1].fired_at_unix);
    for t in &sent {
        store.state.tickets.get_mut(&t.id).unwrap().fired_at_unix = Some(1100);
    }
    store.save().unwrap();
    drop(store);
    let mut store = LocalStore::open_existing(&path).unwrap();
    assert_eq!(
        store.send_order_to_kitchen("test-check").unwrap()[0].fired_at_unix,
        Some(1000)
    );
    let snapshot = store.pacing_at(Some(1234));
    assert_eq!(snapshot["summary"]["activeTickets"], 3);
    assert_eq!(snapshot["summary"]["longestWaitSeconds"], 234);
    assert_eq!(snapshot["summary"]["averagePrepSeconds"], Value::Null);
    let rows = snapshot["data"].as_array().unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0]["orderId"], "second");
    assert_eq!(rows[0]["c1ElapsedSeconds"], 134);
    assert_eq!(rows[0]["c2Status"], "fired");
    assert_eq!(rows[1]["remainingToC2Seconds"], 486);
    assert_eq!(
        store.pacing_at(Some(1000))["data"][1]["c1ElapsedSeconds"],
        0
    );
    for (id, end) in [(&ticket.id, 1130), (&sent[0].id, 1180)] {
        assert!(store.bump_ticket(id).unwrap().bumped_at_unix.is_some());
        store.state.tickets.get_mut(id).unwrap().bumped_at_unix = Some(end);
    }
    store.save().unwrap();
    drop(store);
    let mut store = LocalStore::open_existing(&path).unwrap();
    let pending = store.pending_outbox_len();
    assert_eq!(
        store.bump_ticket(&ticket.id).unwrap().bumped_at_unix,
        Some(1130)
    );
    assert_eq!(store.pending_outbox_len(), pending);
    let report = store.pacing_at(Some(2000));
    assert_eq!(report["data"].as_array().unwrap().len(), 1);
    assert_eq!(report["data"][0]["remainingToC2Seconds"], 0);
    assert_eq!(report["data"][0]["pacingAlert"], "normal");
    assert_eq!(
        report["summary"],
        json!({"activeTickets":1,"unknownWaitTickets":0,
        "longestWaitSeconds":900,"averagePrepSeconds":105,"prepSamples":2,"unknownPrepTickets":0})
    );
    store.state.orders.get_mut("test-check").unwrap().shift_id = "previous".into();
    let summary = &store.pacing_at(Some(2000))["summary"];
    assert_eq!(summary["averagePrepSeconds"], 80);
    assert_eq!(summary["prepSamples"], 1);
}

#[test]
fn missing_legacy_invalid_and_absent_course_are_unknown() {
    let (dir, mut store) = fixture();
    let path = dir.path().join("station");
    let id = store.list_tickets(None).pop().unwrap().id;
    store.state.tickets.get_mut(&id).unwrap().fired_at_unix = None;
    store.save().unwrap();
    drop(store);
    let mut store = LocalStore::open_existing(&path).unwrap();
    let legacy = json!(store.state.tickets[&id]);
    assert!(legacy.get("firedAtUnix").is_none() && legacy.get("bumpedAtUnix").is_none());
    for (start, end, now) in [
        (None, None, Some(100)),
        (Some(0), None, Some(100)),
        (Some(101), None, Some(100)),
        (Some(50), None, None),
        (Some(50), Some(90), Some(100)),
    ] {
        let ticket = store.state.tickets.get_mut(&id).unwrap();
        ticket.fired_at_unix = start;
        ticket.bumped_at_unix = end;
        let report = store.pacing_at(now);
        assert_eq!(report["summary"]["unknownWaitTickets"], 1);
        assert_eq!(report["summary"]["longestWaitSeconds"], Value::Null);
        assert_eq!(report["data"][0]["c1ElapsedSeconds"], Value::Null);
        assert_eq!(report["data"][0]["remainingToC2Seconds"], Value::Null);
        assert_eq!(report["data"][0]["pacingAlert"], "unknown");
    }
    let ticket = store.state.tickets.get_mut(&id).unwrap();
    ticket.bumped_at_unix = None;
    ticket.items[0].course = 2;
    let report = store.pacing_at(Some(100));
    assert_eq!(report["data"][0]["c1Status"], "none");
    assert_eq!(report["data"][0]["pacingAlert"], "unknown");
    assert_eq!(report["summary"]["longestWaitSeconds"], 50);
    store.bump_ticket(&id).unwrap();
    for end in [None, Some(40), Some(101)] {
        store.state.tickets.get_mut(&id).unwrap().bumped_at_unix = end;
        let report = store.pacing_at(Some(100));
        assert_eq!(report["data"], json!([]));
        assert_eq!(report["summary"]["unknownPrepTickets"], 1);
        assert_eq!(report["summary"]["prepSamples"], 0);
        assert_eq!(report["summary"]["averagePrepSeconds"], Value::Null);
    }
}

#[test]
fn foreign_void_and_orphan_records_never_contribute() {
    let (_dir, mut store) = fixture();
    let id = store.list_tickets(None).pop().unwrap().id;
    let empty = json!({"ok":true,"data":[],"summary":{"activeTickets":0,"unknownWaitTickets":0,
        "longestWaitSeconds":null,"averagePrepSeconds":null,"prepSamples":0,"unknownPrepTickets":0}});
    let site = store.site_id();
    store.state.orders.get_mut("test-check").unwrap().site_id = Uuid::from_u128(108);
    assert_eq!(store.pacing(), empty);
    store.bump_ticket(&id).unwrap();
    assert_eq!(store.pacing(), empty);
    let order = store.state.orders.get_mut("test-check").unwrap();
    order.site_id = site;
    order.status = OrderStatus::Voided;
    assert_eq!(store.pacing(), empty);
    store.state.orders.clear();
    assert_eq!(store.pacing(), empty);
}
