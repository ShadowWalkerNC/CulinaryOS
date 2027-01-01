use super::*;

impl LocalStore {
    // Test-only initialized kitchen. No owner account or manager setup flow.
    pub(crate) fn seed_kds_test(path: &Path, site: Uuid) {
        let mut store = Self::open_or_init(path, site).unwrap();
        store.state.staff.clear();
        store.state.setup_completed = true;
        store.state.restaurant_name = "Synthetic Kitchen".into();
        store
            .add_staff("Kitchen".into(), StaffRole::Cook, "8282".into(), false)
            .unwrap();
        store
            .add_staff("Counter".into(), StaffRole::Server, "7373".into(), false)
            .unwrap();
        store.set_item_available("item-margherita", false).unwrap();
        let order = store
            .create_order(
                Some("test-check".into()),
                "Fixture".into(),
                vec![("item-caesar".into(), 1, 1, 1)],
            )
            .unwrap();
        store.send_order_to_kitchen(&order.id).unwrap();
    }
}

fn fixture() -> (tempfile::TempDir, LocalStore) {
    let dir = tempfile::tempdir().unwrap();
    let mut s = LocalStore::open_or_init(&dir.path().join("store"), Uuid::from_u128(99)).unwrap();
    s.create_order(
        Some("a".into()),
        "1".into(),
        vec![("item-margherita".into(), 1, 1, 1)],
    )
    .unwrap();
    (dir, s)
}

#[test]
fn changed_tender_conflicts_after_restart() {
    let (dir, mut s) = fixture();
    let paid = s.settle_cash_order("sale", "a", 5000).unwrap();
    s.drain_sync_outbox().unwrap();
    drop(s);
    let mut s = LocalStore::open_existing(&dir.path().join("store")).unwrap();
    let before = serde_json::to_value(&s.state).unwrap();
    assert!(matches!(
        s.settle_cash_order("sale", "a", 5001),
        Err(LocalStoreError::Conflict(_))
    ));
    assert_eq!(
        s.settle_cash_order("sale", "a", 5000).unwrap().paid_cents,
        paid.total_cents
    );
    assert_eq!(before, serde_json::to_value(&s.state).unwrap());
}

#[test]
fn send_and_bump_replays_preserve_stock_status_and_outbox() {
    let (dir, mut s) = fixture();
    let t = s.send_order_to_kitchen("a").unwrap().remove(0);
    s.bump_ticket(&t.id).unwrap();
    drop(s);
    let mut s = LocalStore::open_existing(&dir.path().join("store")).unwrap();
    let before = serde_json::to_value(&s.state).unwrap();
    s.bump_ticket(&t.id).unwrap();
    s.send_order_to_kitchen("a").unwrap();
    assert!(s.list_tickets(None).is_empty());
    assert_eq!(before, serde_json::to_value(&s.state).unwrap());
}

#[test]
fn terminal_orders_cannot_reopen_or_charge_again() {
    for paid in [true, false] {
        let (_dir, mut s) = fixture();
        s.send_order_to_kitchen("a").unwrap();
        if paid {
            s.settle_cash_order("sale", "a", 5000).unwrap();
        } else {
            s.void_order("a").unwrap();
        }
        let before = serde_json::to_value(&s.state).unwrap();
        assert!(s.send_order_to_kitchen("a").is_err());
        assert!(s.settle_cash_order("second", "a", 5000).is_err());
        assert!(s
            .add_line_item("a", "item-caesar".into(), None, None, 1, None, 1, 1)
            .is_err());
        assert!(s.void_order_item("a", "a-line-1").is_err());
        if paid {
            assert!(s.void_order("a").is_err());
        }
        assert_eq!(before, serde_json::to_value(&s.state).unwrap());
    }
}

#[test]
fn failed_persistence_rolls_back_order_send_stock_and_bump() {
    for stage in 0..4 {
        let (dir, mut s) = fixture();
        if stage == 3 {
            s.send_order_to_kitchen("a").unwrap();
        }
        let before = serde_json::to_value(&s.state).unwrap();
        s.path = dir.path().to_owned();
        let err = match stage {
            0 => s
                .create_order(Some("b".into()), "2".into(), vec![])
                .unwrap_err(),
            1 => s
                .add_line_item("a", "item-caesar".into(), None, None, 1, None, 1, 1)
                .unwrap_err(),
            2 => s.send_order_to_kitchen("a").unwrap_err(),
            _ => s.bump_ticket(&s.list_tickets(None)[0].id).unwrap_err(),
        };
        assert!(matches!(err, LocalStoreError::Storage));
        assert!(
            before == serde_json::to_value(&s.state).unwrap(),
            "memory changed at stage {stage}"
        );
    }
}

#[test]
fn shift_excludes_unpaid_and_void_and_separates_movements() {
    let (_dir, mut s) = fixture();
    let order = s
        .create_order(
            Some("b".into()),
            "2".into(),
            vec![("item-caesar".into(), 1, 1, 1)],
        )
        .unwrap();
    s.void_order(&order.id).unwrap();
    let preview = s.get_z_report();
    assert_eq!(
        (
            preview.order_count,
            preview.gross_sales_cents,
            preview.tax_collected_cents,
            preview.voids_count
        ),
        (0, 0, 0, 1)
    );
    s.settle_cash_order("sale", "a", 2500).unwrap();
    s.drawer_movement("in", 10, "test").unwrap();
    s.drawer_movement("out", -3, "test").unwrap();
    let z = s.close_z_report("manager", 21956).unwrap();
    assert_eq!(
        (
            z.cash_sales_cents,
            z.expected_cash_cents,
            z.cash_variance_cents
        ),
        (1949, 21956, 0)
    );
    assert!(s.drawer_movement("closed", 1, "test").is_err());
    assert!(s
        .create_order(Some("closed".into()), "2".into(), vec![])
        .is_err());
}
