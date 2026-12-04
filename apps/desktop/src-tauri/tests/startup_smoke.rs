//! Exercise the actual Rust desktop launcher, not a server binary or UI mock.

use serde_json::Value;
use std::{
    env,
    fs::{self, File},
    io::{Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream},
    path::Path,
    process::{self, Child, Command, Stdio},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

const LAUNCHER: &str = env!("CARGO_BIN_EXE_culinaryos-desktop");
const STARTUP_LIMIT: Duration = Duration::from_secs(30);
const REQUEST_LIMIT: Duration = Duration::from_secs(1);

struct Launcher(Child);

impl Drop for Launcher {
    fn drop(&mut self) {
        if !matches!(self.0.try_wait(), Ok(Some(_))) {
            let _ = self.0.kill();
        }
        let _ = self.0.wait();
    }
}

fn launch(directory: &Path, arguments: &[&str], site_id: Uuid) -> Launcher {
    let mut command = Command::new(LAUNCHER);
    // Don't allow a caller's project settings to select an existing profile,
    // legacy ports, assets, or credentials when the smoke test runs.
    for (key, _) in env::vars_os() {
        if key.to_string_lossy().to_ascii_uppercase().starts_with("CULINARYOS_") {
            command.env_remove(key);
        }
    }
    Launcher(
        command
            .args(arguments)
            .current_dir(directory)
            .env("CULINARYOS_DATA_DIR", directory.join("profile"))
            .env("CULINARYOS_SITE_ID", site_id.to_string())
            .stdin(Stdio::null())
            .stdout(File::create(directory.join("stdout.log")).expect("create stdout log"))
            .stderr(File::create(directory.join("stderr.log")).expect("create stderr log"))
            .spawn()
            .expect("start the Cargo-built desktop launcher"),
    )
}

fn logs(directory: &Path) -> String {
    let stdout = fs::read_to_string(directory.join("stdout.log")).unwrap_or_default();
    let stderr = fs::read_to_string(directory.join("stderr.log")).unwrap_or_default();
    format!("\nstdout:\n{stdout}\nstderr:\n{stderr}")
}

fn probe(addr: SocketAddr, path: &str, site_id: Uuid, status: &str) -> Result<(), String> {
    let mut stream = TcpStream::connect_timeout(&addr, REQUEST_LIMIT).map_err(|e| e.to_string())?;
    stream.set_read_timeout(Some(REQUEST_LIMIT)).map_err(|e| e.to_string())?;
    stream.set_write_timeout(Some(REQUEST_LIMIT)).map_err(|e| e.to_string())?;
    // HTTP/1.0 requests a close-framed response without chunked transfer.
    write!(stream, "GET {path} HTTP/1.0\r\nHost: {addr}\r\nConnection: close\r\n\r\n")
        .map_err(|e| e.to_string())?;
    let mut response = String::new();
    stream
        .take(64 * 1024)
        .read_to_string(&mut response)
        .map_err(|e| e.to_string())?;
    let (headers, body) = response.split_once("\r\n\r\n").ok_or("incomplete HTTP response")?;
    let status_line = headers.lines().next().unwrap_or_default();
    if status_line.split_ascii_whitespace().nth(1) != Some("200") {
        return Err(format!("expected HTTP 200, got {status_line}"));
    }
    let value: Value = serde_json::from_str(body).map_err(|e| e.to_string())?;
    let data = &value["data"];
    let expected_id = site_id.to_string();
    if value["ok"].as_bool() != Some(true)
        || data["status"].as_str() != Some(status)
        || data["siteId"].as_str() != Some(expected_id.as_str())
        || (path == "/ready" && data["database"].as_str() != Some("embedded"))
    {
        return Err(format!("{path} returned an unexpected status, site, or database"));
    }
    Ok(())
}

#[test]
fn desktop_self_test_exits_successfully() {
    let directory = tempfile::tempdir().expect("create isolated work directory");
    let mut app = launch(directory.path(), &["--self-test"], Uuid::nil());
    let deadline = Instant::now() + STARTUP_LIMIT;
    loop {
        if let Some(status) = app.0.try_wait().expect("check self-test process") {
            assert!(status.success(), "desktop self-test exited with {status}{}", logs(directory.path()));
            return;
        }
        assert!(Instant::now() < deadline, "desktop self-test timed out{}", logs(directory.path()));
        thread::sleep(Duration::from_millis(100));
    }
}

#[test]
fn headless_launcher_reports_health_and_embedded_readiness_on_a_fresh_profile() {
    let directory = tempfile::tempdir().expect("create isolated work directory");
    let reservation = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("reserve loopback port");
    let addr = reservation.local_addr().expect("read allocated loopback port");
    let port = addr.port().to_string();
    let nonce = SystemTime::now().duration_since(UNIX_EPOCH).expect("system time").as_nanos();
    // Check the launched profile's site ID so another process on this port
    // cannot accidentally satisfy the test after the reservation is released.
    let site_id = Uuid::from_u128((nonce << 32) | u128::from(process::id()));
    drop(reservation);

    let mut app = launch(directory.path(), &["--headless", "--port", &port], site_id);
    let deadline = Instant::now() + STARTUP_LIMIT;
    loop {
        if let Some(status) = app.0.try_wait().expect("check launcher process") {
            panic!("desktop stopped early with {status}{}", logs(directory.path()));
        }
        match probe(addr, "/health", site_id, "healthy")
            .and_then(|()| probe(addr, "/ready", site_id, "ready"))
        {
            Ok(()) => break,
            Err(error) if Instant::now() >= deadline => {
                panic!("desktop did not become ready: {error}{}", logs(directory.path()));
            }
            Err(_) => thread::sleep(Duration::from_millis(150)),
        }
    }
    assert!(app.0.try_wait().expect("verify live launcher").is_none(), "desktop exited after the probes");
    assert!(directory.path().join("profile").join("culinaryos.db").is_file());
}
