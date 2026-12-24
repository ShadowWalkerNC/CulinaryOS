#![forbid(unsafe_code)]

use culinaryos_native::standalone::{spa_router, StandaloneService};
use std::{
    env,
    net::SocketAddr,
    path::PathBuf,
};
use uuid::Uuid;

fn default_data_dir() -> PathBuf {
    if let Ok(custom) = env::var("CULINARYOS_DATA_DIR") {
        if !custom.is_empty() {
            return PathBuf::from(custom);
        }
    }
    if let Ok(appdata) = env::var("APPDATA") {
        return PathBuf::from(appdata).join("CulinaryOS");
    }
    if let Ok(home) = env::var("HOME") {
        return PathBuf::from(home).join(".culinaryos");
    }
    env::temp_dir().join("CulinaryOS")
}

fn explicit_env<T: std::str::FromStr>(name: &str, default: T, description: &str) -> Result<T, String> {
    match env::var(name) {
        Ok(value) => value.parse().map_err(|_| format!("Invalid {name}: {description}")),
        Err(env::VarError::NotPresent) => Ok(default),
        Err(_) => Err(format!("Invalid {name}: {description}")),
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Retain loopback default; this review does not expose networking.
    let host = env::var("HOST").unwrap_or_else(|_| "127.0.0.1".to_string());
    let port = explicit_env("PORT", 3000u16, "provide a numeric port from 0 to 65535")?;
    let site_id = explicit_env("CULINARYOS_SITE_ID", Uuid::from_u128(1), "provide a valid UUID")?;
    if site_id.is_nil() {
        return Err("Invalid CULINARYOS_SITE_ID: nil UUID is not a site identity".into());
    }
    let addr: SocketAddr = format!("{}:{}", host, port).parse()
        .map_err(|_| "Invalid HOST: provide a valid numeric address")?;
    // Bind before initializing the store, so a port conflict cannot create a database.
    let listener = tokio::net::TcpListener::bind(addr).await
        .map_err(|err| format!("Cannot start CulinaryOS at {addr}: {err}. Choose an available PORT or stop the other instance."))?;
    let addr = listener.local_addr()?;
    let data_dir = default_data_dir();
    std::fs::create_dir_all(&data_dir)
        .map_err(|err| format!("Cannot create data directory {}: {err}. Choose a writable directory.", data_dir.display()))?;
    let db_path = data_dir.join("culinaryos.sqlite");
    let signing_secret = env::var("CULINARYOS_SAAS_SIGNING_SECRET").unwrap_or_default();
    println!("Starting CulinaryOS Native Unified Server (Rust/Axum)...");
    println!("  Data directory: {}", data_dir.display());
    println!("  Site ID:        {}", site_id);
    println!("  Binding on:     http://{}", addr);

    let standalone = StandaloneService::open(&db_path, site_id, signing_secret)
        .map_err(|e| format!("Failed to open local store: {:?}. Check the data directory and whether another instance owns the store.", e))?;

    let api_router = standalone.router();

    // Check if client SPAs exist to serve
    let mut app = api_router;

    if let Ok(apps_dir) = env::var("CULINARYOS_APPS_DIR") {
        let p = PathBuf::from(apps_dir);
        if p.is_dir() {
            let pos_dist = p.join("pos").join("dist");
            if pos_dist.is_dir() {
                println!("  Mounting POS SPA from {}", pos_dist.display());
                app = app.nest("/pos", spa_router(pos_dist));
            }
            let kds_dist = p.join("kds").join("dist");
            if kds_dist.is_dir() {
                println!("  Mounting KDS SPA from {}", kds_dist.display());
                app = app.nest("/kds", spa_router(kds_dist));
            }
            let admin_dist = p.join("admin").join("dist");
            if admin_dist.is_dir() {
                println!("  Mounting Admin SPA from {}", admin_dist.display());
                app = app.nest("/admin", spa_router(admin_dist));
            }
        }
    }

    println!("CulinaryOS Native Server ready. Listening on http://{}", addr);

    axum::serve(listener, app.into_make_service()).await?;

    Ok(())
}
