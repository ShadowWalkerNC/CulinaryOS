use super::{KitchenTicket, LocalStore, OrderStatus, TicketStatus};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};

// Matches STANDARD_PACING_CONFIG in packages/shared/src/course-engine.ts.
const TARGET_C2_SECONDS: u64 = 720;

pub(super) fn clock_seconds() -> Option<u64> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_secs())
        .filter(|&t| t > 0)
}

impl KitchenTicket {
    fn valid_fire(&self, now: Option<u64>) -> Option<u64> {
        let fire = self.fired_at_unix?;
        let now = now?;
        if fire == 0 || fire > now {
            return None;
        }
        match (&self.status, self.bumped_at_unix) {
            (TicketStatus::Fired, None) => Some(fire),
            (TicketStatus::Bumped, Some(end)) if (fire..=now).contains(&end) => Some(fire),
            _ => None,
        }
    }

    pub(crate) fn recorded_fire(&self) -> Option<u64> {
        self.valid_fire(clock_seconds())
    }
}

// Native routing groups by station. A course may span stations, and a single
// station ticket may carry multiple courses. Never infer a hold from a queue.
fn course_state<'a>(tickets: &[&'a KitchenTicket], course: u32) -> (&'static str, Option<&'a str>) {
    let mut matches = tickets
        .iter()
        .filter(|t| t.items.iter().any(|i| i.course == course));
    let Some(first) = matches.next() else {
        return ("none", None);
    };
    let mut id = Some(first.id.as_str());
    for other in matches {
        id = None;
        if other.status != first.status {
            return ("mixed", None);
        }
    }
    let status = match first.status {
        TicketStatus::Queued => "queued",
        TicketStatus::Fired => "fired",
        TicketStatus::Bumped => "bumped",
    };
    (status, id)
}

impl LocalStore {
    pub(crate) fn pacing(&self) -> Value {
        self.pacing_at(clock_seconds())
    }

    fn pacing_at(&self, now: Option<u64>) -> Value {
        let mut groups: BTreeMap<&str, Vec<&KitchenTicket>> = BTreeMap::new();
        let mut active = 0usize;
        let mut unknown_waits = 0usize;
        let mut longest = None;
        let mut prep_total = 0u128;
        let mut samples = 0usize;
        let mut unknown_prep = 0usize;
        for (key, ticket) in &self.state.tickets {
            let Some(order) = self.state.orders.get(&ticket.order_id) else {
                continue;
            };
            if key != &ticket.id
                || order.id != ticket.order_id
                || order.site_id != self.site_id()
                || !matches!(order.status, OrderStatus::Sent | OrderStatus::Paid)
            {
                continue;
            }
            let fire = ticket.valid_fire(now);
            if ticket.status != TicketStatus::Bumped {
                active += 1;
                match fire.zip(now) {
                    Some((start, end)) => longest = longest.max(Some(end - start)),
                    None => unknown_waits += 1,
                }
            } else if order.shift_id == self.state.drawer.id && !order.shift_id.is_empty() {
                match fire.zip(ticket.bumped_at_unix) {
                    Some((start, end)) => {
                        prep_total += u128::from(end - start);
                        samples += 1;
                    }
                    None => unknown_prep += 1,
                }
            }
            groups.entry(&order.id).or_default().push(ticket);
        }
        let mut rows = Vec::new();
        for (id, tickets) in groups {
            if tickets.iter().all(|t| t.status == TicketStatus::Bumped) {
                continue;
            }
            // Course pacing runs from first fire to observation while the order
            // remains active. A partial history cannot establish a first fire.
            // Option orders None before Some, so any invalid fire invalidates the minimum.
            let first_fire = tickets
                .iter()
                .filter(|t| t.items.iter().any(|i| i.course == 1))
                .map(|t| t.valid_fire(now))
                .min()
                .flatten();
            let elapsed = first_fire.zip(now).map(|(start, end)| end - start);
            let (c1, _) = course_state(&tickets, 1);
            let (c2, id2) = course_state(&tickets, 2);
            let (c3, id3) = course_state(&tickets, 3);
            rows.push(json!({
                "orderId": id, "tableNumber": self.state.orders[id].table_number,
                "c1Status": c1, "c1ElapsedSeconds": elapsed,
                "c2Status": c2, "c2TicketId": id2, "c3Status": c3, "c3TicketId": id3,
                "targetC2FireSeconds": TARGET_C2_SECONDS,
                "remainingToC2Seconds": elapsed.map(|s| TARGET_C2_SECONDS.saturating_sub(s)),
                "pacingAlert": if elapsed.is_some() { "normal" } else { "unknown" },
            }));
        }
        let average = prep_total.checked_div(samples as u128).map(|s| s as u64);
        json!({"ok": true, "data": rows, "summary": {
            "activeTickets": active, "unknownWaitTickets": unknown_waits,
            "longestWaitSeconds": if unknown_waits == 0 { longest } else { None },
            "averagePrepSeconds": average, "prepSamples": samples, "unknownPrepTickets": unknown_prep
        }})
    }
}

#[cfg(test)]
mod cos07;
