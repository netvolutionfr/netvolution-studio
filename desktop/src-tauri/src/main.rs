// Netvolution Studio desktop application (ADR-0028): starts the unchanged Studio server
// (apps/studio/server.ts) with a bundled Node on a free local port, then points the window at it.
// No IPC is exposed to the page. The server reaches the system keychain through this shell, over its
// own stdin/stdout (ADR-0029): the publishing secrets never touch a file.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{Manager, RunEvent};

struct Server(Mutex<Option<Child>>);

const KEYCHAIN_SERVICE: &str = "Netvolution Studio";

/// One request of the server: `{"id", "op": "get"|"set"|"delete", "key", "value"?}`. Only the keychain
/// of this application's service is reachable; no other logic lives here (ADR-0028).
fn keychain(request: &serde_json::Value) -> serde_json::Value {
    let id = request["id"].clone();
    let key = request["key"].as_str().unwrap_or_default();
    if key.is_empty() || key.len() > 200 {
        return serde_json::json!({ "id": id, "error": "invalid key" });
    }
    let result = keyring::Entry::new(KEYCHAIN_SERVICE, key).and_then(|entry| {
        match request["op"].as_str() {
            Some("get") => match entry.get_password() {
                Ok(value) => Ok(serde_json::Value::String(value)),
                Err(keyring::Error::NoEntry) => Ok(serde_json::Value::Null),
                Err(e) => Err(e),
            },
            Some("set") => entry
                .set_password(request["value"].as_str().unwrap_or_default())
                .map(|_| serde_json::Value::Null),
            Some("delete") => match entry.delete_credential() {
                Ok(_) | Err(keyring::Error::NoEntry) => Ok(serde_json::Value::Null),
                Err(e) => Err(e),
            },
            _ => Err(keyring::Error::Invalid("op".into(), "unknown".into())),
        }
    });
    match result {
        Ok(value) => serde_json::json!({ "id": id, "value": value }),
        Err(e) => serde_json::json!({ "id": id, "error": e.to_string() }),
    }
}

/// Answers the server's keychain requests until it exits.
fn serve_keychain(requests: ChildStdout, mut replies: ChildStdin) {
    for line in BufReader::new(requests).lines().map_while(Result::ok) {
        let Ok(request) = serde_json::from_str::<serde_json::Value>(&line) else { continue };
        let reply = keychain(&request);
        if writeln!(replies, "{reply}").and_then(|_| replies.flush()).is_err() {
            return;
        }
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let started = Instant::now();
            let resources = app.path().resource_dir()?.join("app");
            let data = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data)?;
            // ponytail: free port picked then released; tiny race if another process grabs it first.
            let port = TcpListener::bind("127.0.0.1:0")?.local_addr()?.port();
            let node = std::env::current_exe()?.with_file_name(if cfg!(windows) { "node.exe" } else { "node" });
            // `--import` takes a URL: an absolute Windows path (C:\…) would read as a URL scheme.
            let hook = tauri::Url::from_file_path(resources.join("resolve-ns.mjs"))
                .map_err(|_| "resource path is not absolute")?;
            let mut command = Command::new(node);
            // Windows: no console window for the server.
            #[cfg(windows)]
            std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000);
            let mut child = command
                .arg("--import")
                .arg(hook.as_str())
                .arg(resources.join("apps/studio/server.ts"))
                .env("NODE_ENV", "production")
                .env("HOST", "127.0.0.1")
                .env("PORT", port.to_string())
                .env("NS_DATA_DIR", &data)
                .env("NS_LAN_PREVIEW", "1")
                .env("NS_SECRETS", "stdio")
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .spawn()?;
            let (requests, replies) = (child.stdout.take(), child.stdin.take());
            if let (Some(requests), Some(replies)) = (requests, replies) {
                std::thread::spawn(move || serve_keychain(requests, replies));
            }
            app.manage(Server(Mutex::new(Some(child))));

            let handle = app.handle().clone();
            std::thread::spawn(move || {
                while TcpStream::connect(("127.0.0.1", port)).is_err() {
                    if started.elapsed() > Duration::from_secs(20) {
                        eprintln!("Studio server did not start");
                        return handle.exit(1);
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                eprintln!("Studio server ready in {} ms", started.elapsed().as_millis());
                let url = format!("http://127.0.0.1:{port}/").parse().expect("local URL");
                if let Some(window) = handle.get_webview_window("main") {
                    let _ = window.navigate(url);
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(mut child) = app.state::<Server>().0.lock().unwrap().take() {
                    let _ = child.kill();
                }
            }
        });
}
