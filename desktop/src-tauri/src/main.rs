// Netvolution Studio desktop application (ADR-0028): starts the unchanged Studio server
// (apps/studio/server.ts) with a bundled Node on a free local port, then points the window at it.
// No IPC is exposed to the page. The server reaches the system keychain and the system file dialogs
// through this shell, over its own stdin/stdout (ADR-0029): the publishing secrets never touch a file,
// and the server only writes where the user chose.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, RunEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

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

/// System file dialogs (`save`, `open`) and showing a file in the Finder or Explorer (`reveal`). The
/// dialog answers the chosen path, or null when the user cancels.
fn files(app: &AppHandle, request: &serde_json::Value) -> serde_json::Value {
    let id = request["id"].clone();
    let text = |name: &str| request[name].as_str().unwrap_or_default().to_string();
    let filter = |dialog: tauri_plugin_dialog::FileDialogBuilder<tauri::Wry>| {
        let extensions: Vec<String> = request["extensions"]
            .as_array()
            .map(|a| a.iter().filter_map(|e| e.as_str().map(String::from)).collect())
            .unwrap_or_default();
        let refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        let dialog = match app.get_webview_window("main") {
            Some(window) => dialog.set_parent(&window),
            None => dialog,
        };
        if refs.is_empty() { dialog } else { dialog.add_filter(text("filter"), &refs) }
    };
    let chosen = |path: Option<tauri_plugin_dialog::FilePath>| match path.map(|p| p.into_path()) {
        Some(Ok(path)) => serde_json::Value::String(path.to_string_lossy().into_owned()),
        _ => serde_json::Value::Null,
    };
    match request["op"].as_str() {
        Some("save") => {
            let path = filter(app.dialog().file().set_file_name(text("name"))).blocking_save_file();
            serde_json::json!({ "id": id, "value": chosen(path) })
        }
        Some("open") => {
            let path = filter(app.dialog().file()).blocking_pick_file();
            serde_json::json!({ "id": id, "value": chosen(path) })
        }
        Some("reveal") => match app.opener().reveal_item_in_dir(text("path")) {
            Ok(_) => serde_json::json!({ "id": id, "value": null }),
            Err(e) => serde_json::json!({ "id": id, "error": e.to_string() }),
        },
        _ => serde_json::json!({ "id": id, "error": "unknown op" }),
    }
}

/// Answers the server's requests until it exits. A file dialog waits for the user: it runs on its own
/// thread, so that the keychain keeps answering meanwhile.
fn serve(app: AppHandle, requests: ChildStdout, replies: ChildStdin) {
    let replies = Arc::new(Mutex::new(replies));
    let send = |replies: &Arc<Mutex<ChildStdin>>, reply: serde_json::Value| {
        let mut out = replies.lock().unwrap();
        let _ = writeln!(out, "{reply}").and_then(|_| out.flush());
    };
    for line in BufReader::new(requests).lines().map_while(Result::ok) {
        let Ok(request) = serde_json::from_str::<serde_json::Value>(&line) else { continue };
        match request["op"].as_str() {
            Some("save" | "open" | "reveal") => {
                let (app, replies) = (app.clone(), replies.clone());
                std::thread::spawn(move || send(&replies, files(&app, &request)));
            }
            _ => send(&replies, keychain(&request)),
        }
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let started = Instant::now();
            let resources = app.path().resource_dir()?.join("app");
            let data = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data)?;
            // MCP enabled (ADR-0033): the fixed port of its settings, so that agents find the Studio
            // again; taken by another program, a free port and MCP stays off (the Studio says why).
            let mcp_port = std::fs::read_to_string(data.join("mcp.json"))
                .ok()
                .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
                .filter(|mcp| mcp["enabled"].as_bool() == Some(true))
                .and_then(|mcp| mcp["port"].as_u64())
                .and_then(|port| u16::try_from(port).ok());
            // ponytail: port picked then released; tiny race if another process grabs it first.
            let fixed = mcp_port.filter(|p| TcpListener::bind(("127.0.0.1", *p)).is_ok());
            let port = match fixed {
                Some(port) => port,
                None => TcpListener::bind("127.0.0.1:0")?.local_addr()?.port(),
            };
            let port_busy = mcp_port.is_some() && fixed.is_none();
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
                .env("NS_MCP_PORT_BUSY", if port_busy { "1" } else { "0" })
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .spawn()?;
            let (requests, replies) = (child.stdout.take(), child.stdin.take());
            if let (Some(requests), Some(replies)) = (requests, replies) {
                let handle = app.handle().clone();
                std::thread::spawn(move || serve(handle, requests, replies));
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
