use crate::{
    enrollment::{Registry, RegistryError, Secret},
    local_store::{LocalStore, StaffRole},
    Operation, Site,
};
use std::collections::BTreeMap;
use subtle::ConstantTimeEq;
use uuid::Uuid;

const SESSION_LIFETIME_SECONDS: u64 = 15 * 60;

#[derive(Debug, Eq, PartialEq)]
pub enum PaymentSessionError {
    Device(RegistryError),
    StaffDenied,
    InvalidSession,
    InvalidClock,
}

struct Session {
    site: Site,
    staff_id: Uuid,
    role: StaffRole,
    pin_digest: String,
    token_digest: String,
    issued_at: u64,
    expires_at: u64,
}

/// In-process sessions expire on restart. The caller must serialize these
/// checks with registry changes and order writes, and rate-limit PIN entry.
#[derive(Default)]
pub struct PaymentSessions {
    by_device: BTreeMap<String, Session>,
}

impl PaymentSessions {
    pub fn issue(
        &mut self,
        registry: &Registry,
        store: &LocalStore,
        site: Site,
        device: &Secret,
        pin: &str,
        now: u64,
    ) -> Result<Secret, PaymentSessionError> {
        let device_id = authorized_device(registry, store, site, device)?;
        if matches!(pin, "1234" | "5678") {
            return Err(PaymentSessionError::StaffDenied);
        }
        let staff = store
            .authenticate_pin(pin)
            .map_err(|_| PaymentSessionError::StaffDenied)?;
        if !can_take_payment(&staff.role) {
            return Err(PaymentSessionError::StaffDenied);
        }
        let expires_at = now
            .checked_add(SESSION_LIFETIME_SECONDS)
            .ok_or(PaymentSessionError::InvalidClock)?;
        let token = Secret::generate().map_err(PaymentSessionError::Device)?;
        self.by_device.retain(|_, session| session.expires_at > now);
        self.by_device.insert(
            device_id.to_string(),
            Session {
                site,
                staff_id: staff.id,
                role: staff.role,
                pin_digest: staff.pin_digest,
                token_digest: token.digest(),
                issued_at: now,
                expires_at,
            },
        );
        Ok(token)
    }

    pub fn authorize(
        &self,
        registry: &Registry,
        store: &LocalStore,
        site: Site,
        device: &Secret,
        token: &Secret,
        now: u64,
    ) -> Result<(Uuid, StaffRole), PaymentSessionError> {
        let device_id = authorized_device(registry, store, site, device)?;
        let session = self
            .by_device
            .get(device_id)
            .ok_or(PaymentSessionError::InvalidSession)?;
        if session.site != site
            || now < session.issued_at
            || now >= session.expires_at
            || !bool::from(
                session
                    .token_digest
                    .as_bytes()
                    .ct_eq(token.digest().as_bytes()),
            )
        {
            return Err(PaymentSessionError::InvalidSession);
        }
        let staff = store
            .staff_by_id(session.staff_id)
            .ok_or(PaymentSessionError::StaffDenied)?;
        if staff.pin_digest != session.pin_digest || staff.role != session.role {
            return Err(PaymentSessionError::StaffDenied);
        }
        Ok((staff.id, staff.role.clone()))
    }
}

fn authorized_device<'a>(
    registry: &'a Registry,
    store: &LocalStore,
    site: Site,
    device: &Secret,
) -> Result<&'a str, PaymentSessionError> {
    if store.site_id().as_u128() != site.site_id {
        return Err(PaymentSessionError::Device(RegistryError::WrongSite));
    }
    registry
        .authorized_device_id(device, site, Operation::TakePayment)
        .map_err(PaymentSessionError::Device)
}

fn can_take_payment(role: &StaffRole) -> bool {
    role.is_management_or_supervisor() || matches!(role, StaffRole::Server | StaffRole::Bartender)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::DeviceRole;

    #[test]
    fn payment_session_rechecks_staff_device_site_and_expiry() {
        let dir = tempfile::tempdir().unwrap();
        let site = Site {
            company_id: 1,
            site_id: 42,
        };
        let mut store =
            LocalStore::open_or_init(&dir.path().join("orders.db"), Uuid::from_u128(42)).unwrap();
        let server = store
            .add_staff("Cashier".into(), StaffRole::Server, "8417".into(), false)
            .unwrap();
        store
            .add_staff("Cook".into(), StaffRole::Cook, "9462".into(), false)
            .unwrap();
        let mut registry = Registry::create(dir.path(), site).unwrap();
        let mut enroll = |role| {
            let code = registry.issue_pairing(role, 100).unwrap();
            registry.redeem(&code, 100).unwrap()
        };
        let pos = enroll(DeviceRole::Pos);
        let other = enroll(DeviceRole::Pos);
        let kds = enroll(DeviceRole::Kds { station_id: 7 });
        let mut sessions = PaymentSessions::default();
        assert!(sessions
            .issue(&registry, &store, site, &pos.credential, "1234", 100)
            .is_err());
        assert!(sessions
            .issue(&registry, &store, site, &pos.credential, "9462", 100)
            .is_err());
        assert!(sessions
            .issue(&registry, &store, site, &kds.credential, "8417", 100)
            .is_err());

        let token = sessions
            .issue(&registry, &store, site, &pos.credential, "8417", 100)
            .unwrap();
        assert_eq!(
            sessions.authorize(&registry, &store, site, &pos.credential, &token, 101),
            Ok((server.id, StaffRole::Server))
        );
        assert!(sessions
            .authorize(&registry, &store, site, &other.credential, &token, 101)
            .is_err());
        let wrong_site = Site {
            company_id: 2,
            ..site
        };
        assert!(sessions
            .authorize(&registry, &store, wrong_site, &pos.credential, &token, 101)
            .is_err());
        assert!(sessions
            .authorize(&registry, &store, site, &pos.credential, &token, 1000)
            .is_err());
        assert!(PaymentSessions::default()
            .authorize(&registry, &store, site, &pos.credential, &token, 101)
            .is_err());
        store
            .update_staff(server.id, None, Some(StaffRole::Manager), None)
            .unwrap();
        assert!(sessions
            .authorize(&registry, &store, site, &pos.credential, &token, 101)
            .is_err());
        let token = sessions
            .issue(&registry, &store, site, &pos.credential, "8417", 102)
            .unwrap();
        store
            .update_staff(server.id, None, None, Some("8418".into()))
            .unwrap();
        assert!(sessions
            .authorize(&registry, &store, site, &pos.credential, &token, 103)
            .is_err());
        let token = sessions
            .issue(&registry, &store, site, &pos.credential, "8418", 104)
            .unwrap();
        registry.revoke(&pos.device_id).unwrap();
        assert!(sessions
            .authorize(&registry, &store, site, &pos.credential, &token, 105)
            .is_err());
    }
}
