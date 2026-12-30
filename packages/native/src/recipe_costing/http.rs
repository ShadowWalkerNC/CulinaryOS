//! Shared Axum surface for both service modes. No book storage or background work.
use super::{conversion, preview};
use axum::{
    body::to_bytes,
    extract::{Request, State},
    http::{header, HeaderMap, StatusCode as Status},
    response::{IntoResponse, Response},
    routing::{get, post},
    Extension, Json, Router,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    future::Future,
    pin::Pin,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::sync::Semaphore;
use uuid::Uuid;

type Identity = (Uuid, Uuid);
type Auth = Pin<Box<dyn Future<Output = Result<Identity, Status>> + Send>>;
type Reply = Result<Json<Value>, Status>;
#[derive(Clone, Copy, PartialEq)]
enum Action {
    Grant,
    Convert,
    Cost,
}
struct Grant {
    parent: String,
    expires: Instant,
    nonce: [u8; 32],
}
#[derive(Default)]
struct Limits {
    grants: HashMap<String, Grant>,
    calls: HashMap<Identity, (Instant, u32)>,
}
struct Gate {
    verify: Box<dyn Fn(String) -> Auth + Send + Sync>,
    permits: Semaphore,
    limits: Mutex<Limits>,
}
const TTL: Duration = Duration::from_secs(600);
const MAX_BODY: usize = 65_536;
const TIMEOUT: Duration = Duration::from_secs(3);

#[cfg(test)]
#[tokio::test]
async fn cancelling_an_inflight_lookup_releases_capacity() {
    let gate = Gate {
        verify: Box::new(|_| Box::pin(std::future::pending())),
        limits: Mutex::new(Limits::default()),
        permits: Semaphore::new(1),
    };
    let req = Request::post("/")
        .header("authorization", format!("Bearer {}", Uuid::new_v4()))
        .header("x-tenant-id", Uuid::new_v4().to_string())
        .body(axum::body::Body::empty())
        .unwrap();
    let deadline = tokio::time::Instant::now() + Duration::from_millis(10);
    assert!(
        tokio::time::timeout_at(deadline, dispatch(&gate, Action::Convert, req, deadline))
            .await
            .is_err()
    );
    assert_eq!(gate.permits.available_permits(), 1);
}

#[cfg(test)]
#[tokio::test]
async fn expired_grants_and_concurrency_fail_closed() {
    let mut limits = Limits::default();
    let session = Uuid::new_v4().to_string();
    let first = limits.issue(&session, digest(&session)).unwrap();
    let old = digest(first.0["data"]["token"].as_str().unwrap());
    limits.grants.get_mut(&old).unwrap().expires = Instant::now();
    let gate = Gate {
        verify: Box::new(|_| panic!("should not authorize")),
        limits: Mutex::new(limits),
        permits: Semaphore::new(1),
    };
    let call = || {
        let req = Request::post("/")
            .header(
                "authorization",
                format!("Bearer {}", first.0["data"]["token"].as_str().unwrap()),
            )
            .header("x-tenant-id", Uuid::new_v4().to_string())
            .body(axum::body::Body::empty())
            .unwrap();
        dispatch(
            &gate,
            Action::Convert,
            req,
            tokio::time::Instant::now() + TIMEOUT,
        )
    };
    assert_eq!(call().await.unwrap_err(), Status::UNAUTHORIZED);
    let _busy = gate.permits.try_acquire().unwrap();
    assert_eq!(call().await.unwrap_err(), Status::TOO_MANY_REQUESTS);
}

pub(crate) fn router<F, T>(verify: F) -> Router
where
    F: Fn(String) -> T + Send + Sync + 'static,
    T: Future<Output = Result<Identity, Status>> + Send + 'static,
{
    let state = Arc::new(Gate {
        verify: Box::new(move |hash| Box::pin(verify(hash))),
        permits: Semaphore::new(8),
        limits: Mutex::new(Limits::default()),
    });
    Router::new()
        .route("/recipe-cost", get(|| async {
            (
                [(header::CACHE_CONTROL, "no-store"),
                 (header::CONTENT_SECURITY_POLICY, "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'self'; form-action 'none'; base-uri 'none'")],
                axum::response::Html(include_str!("preview.html")),
            )
        }))
        .route("/recipe-cost/preview.js", get(|| async {
            ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8")], include_str!("preview.js"))
        }))
        .route("/recipe-cost/preview.css", get(|| async {
            ([(header::CONTENT_TYPE, "text/css; charset=utf-8")], include_str!("preview.css"))
        }))
        .route(
            "/v1/kitchenkit/recipes/preview-grant",
            post(handle).layer(Extension(Action::Grant)),
        )
        .route(
            "/v1/kitchenkit/recipes/convert",
            post(handle).layer(Extension(Action::Convert)),
        )
        .route(
            "/v1/kitchenkit/recipes/cost-preview",
            post(handle).layer(Extension(Action::Cost)),
        )
        .with_state(state)
}

fn digest(s: &str) -> String {
    hex::encode(Sha256::digest(s.as_bytes()))
}
fn single<'a>(h: &'a HeaderMap, name: &str) -> Result<&'a str, Status> {
    let mut values = h.get_all(name).iter();
    let value = values
        .next()
        .and_then(|v| v.to_str().ok())
        .ok_or(Status::BAD_REQUEST)?;
    if values.next().is_some() {
        return Err(Status::BAD_REQUEST);
    }
    Ok(value)
}

impl Limits {
    fn count(&mut self, user: Identity) -> Result<(), Status> {
        self.calls
            .retain(|_, (start, _)| start.elapsed() < Duration::from_secs(60));
        if self.calls.len() >= 1024 && !self.calls.contains_key(&user) {
            return Err(Status::TOO_MANY_REQUESTS);
        }
        let (_, n) = self
            .calls
            .entry(user)
            .or_insert_with(|| (Instant::now(), 0));
        if *n >= 60 {
            return Err(Status::TOO_MANY_REQUESTS);
        }
        *n += 1;
        Ok(())
    }
    // One live grant per parent. A retry returns the same credential without extending it.
    fn issue(&mut self, session: &str, parent: String) -> Reply {
        let now = Instant::now();
        self.grants.retain(|_, g| g.expires > now);
        let existing = self.grants.values().find(|g| g.parent == parent);
        let (nonce, expires) = if let Some(g) = existing {
            (g.nonce, g.expires)
        } else {
            if self.grants.len() >= 128 {
                return Err(Status::TOO_MANY_REQUESTS);
            }
            let mut nonce = [0; 32];
            getrandom::fill(&mut nonce).map_err(|_| Status::SERVICE_UNAVAILABLE)?;
            (nonce, now + TTL)
        };
        let key = ring::hmac::Key::new(ring::hmac::HMAC_SHA256, &nonce);
        let token = format!(
            "rcp_{}",
            hex::encode(ring::hmac::sign(&key, session.as_bytes()).as_ref())
        );
        self.grants.insert(
            digest(&token),
            Grant {
                parent,
                nonce,
                expires,
            },
        );
        Ok(Json(
            json!({"ok":true,"data":{"token":token,"expiresIn":expires.duration_since(now).as_secs(),"scope":"recipes:preview"}}),
        ))
    }
}

async fn handle(
    State(gate): State<Arc<Gate>>,
    Extension(action): Extension<Action>,
    req: Request,
) -> Response {
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    let mut response = tokio::time::timeout_at(deadline, dispatch(&gate, action, req, deadline))
        .await
        .unwrap_or(Err(Status::REQUEST_TIMEOUT))
        .into_response();
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    response
}

async fn dispatch(
    gate: &Gate,
    action: Action,
    req: Request,
    deadline: tokio::time::Instant,
) -> Reply {
    let _permit = gate
        .permits
        .try_acquire()
        .map_err(|_| Status::TOO_MANY_REQUESTS)?;
    let (parts, body) = req.into_parts();
    if parts.uri.query().is_some() || parts.headers.contains_key("x-site-id") {
        return Err(Status::BAD_REQUEST);
    }
    let token = single(&parts.headers, "authorization")
        .ok()
        .and_then(|s| s.strip_prefix("Bearer "))
        .filter(|s| s.len() <= 128 && !s.is_empty())
        .ok_or(Status::UNAUTHORIZED)?;
    let site = single(&parts.headers, "x-tenant-id")?
        .parse::<Uuid>()
        .map_err(|_| Status::BAD_REQUEST)?;
    let hash = digest(token);
    let delegated = token.starts_with("rcp_");
    let parent = if delegated {
        if action == Action::Grant {
            return Err(Status::FORBIDDEN);
        }
        gate.limits
            .lock()
            .map_err(|_| Status::SERVICE_UNAVAILABLE)?
            .grants
            .get(&hash)
            .filter(|g| g.expires > Instant::now())
            .ok_or(Status::UNAUTHORIZED)?
            .parent
            .clone()
    } else {
        hash
    };
    let user = (gate.verify)(parent.clone()).await?;
    if user.0 != site || site.is_nil() || user.1.is_nil() {
        return Err(Status::FORBIDDEN);
    }
    gate.limits
        .lock()
        .map_err(|_| Status::SERVICE_UNAVAILABLE)?
        .count(user)?;
    if action != Action::Grant
        && !single(&parts.headers, "content-type")?
            .split(';')
            .next()
            .is_some_and(|v| v.trim().eq_ignore_ascii_case("application/json"))
    {
        return Err(Status::UNSUPPORTED_MEDIA_TYPE);
    }
    let bytes = to_bytes(body, MAX_BODY)
        .await
        .map_err(|_| Status::PAYLOAD_TOO_LARGE)?;
    // A slow upload must not outlive the session or its delegated grant.
    if (gate.verify)(parent.clone()).await? != user {
        return Err(Status::FORBIDDEN);
    }
    if delegated
        && !gate
            .limits
            .lock()
            .map_err(|_| Status::SERVICE_UNAVAILABLE)?
            .grants
            .get(&digest(token))
            .is_some_and(|g| g.expires > Instant::now())
    {
        return Err(Status::UNAUTHORIZED);
    }
    let data = match action {
        Action::Grant => {
            if !bytes.is_empty() {
                return Err(Status::BAD_REQUEST);
            }
            return gate
                .limits
                .lock()
                .map_err(|_| Status::SERVICE_UNAVAILABLE)?
                .issue(token, parent);
        }
        Action::Convert => {
            conversion(serde_json::from_slice(&bytes).map_err(|_| Status::BAD_REQUEST)?)
        }
        Action::Cost => preview(serde_json::from_slice(&bytes).map_err(|_| Status::BAD_REQUEST)?),
    }
    .map_err(|_| Status::UNPROCESSABLE_ENTITY)?;
    if tokio::time::Instant::now() >= deadline {
        return Err(Status::REQUEST_TIMEOUT);
    }
    Ok(Json(json!({"ok":true,"data":data})))
}
