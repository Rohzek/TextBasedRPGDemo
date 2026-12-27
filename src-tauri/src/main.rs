#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod narrator_native;

use tauri_plugin_dialog::DialogExt;

#[tauri::command]
fn narrator_prepare() -> bool { narrator_native::prepare() }

#[tauri::command]
fn narrator_generate(system: String, user: String) -> Option<String> {
    narrator_native::generate(&system, &user)
}

/// Native save picker for save export (0.7.1). The Tauri WebView
/// silently ignores anchor downloads, so Export did nothing in
/// standalone. Writes `contents` (the same save JSON bundle the
/// web export produces) to the chosen path. True when written,
/// false when the player cancels.
#[tauri::command]
async fn save_file_dialog(
    app: tauri::AppHandle,
    default_name: String,
    contents: String,
) -> bool {
    let picked = app
        .dialog()
        .file()
        .set_file_name(&default_name)
        .add_filter("Save bundle (JSON)", &["json"])
        .blocking_save_file();
    match picked.and_then(|path| path.into_path().ok()) {
        Some(path) => std::fs::write(path, contents).is_ok(),
        None => false,
    }
}

/// Native file picker for save import (0.7.1): returns the chosen
/// file's text (same save JSON bundle format as web), or None
/// when the player cancels.
#[tauri::command]
async fn open_file_dialog(app: tauri::AppHandle) -> Option<String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Save bundle (JSON)", &["json"])
        .blocking_pick_file();
    let path = picked.and_then(|path| path.into_path().ok())?;
    std::fs::read_to_string(path).ok()
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            narrator_prepare,
            narrator_generate,
            save_file_dialog,
            open_file_dialog
        ])
        .on_window_event(|_window, event| {
            // Closing the window is the standalone exit (the main
            // menu offers no quit): take llama-server with us.
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                narrator_native::shutdown();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Coin, Grave & Dungeon");
    app.run(|_app, event| {
        if let tauri::RunEvent::Exit = event {
            narrator_native::shutdown();
        }
    });
}
