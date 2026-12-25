#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod narrator_native;

#[tauri::command]
fn narrator_prepare() -> bool { narrator_native::prepare() }

#[tauri::command]
fn narrator_generate(system: String, user: String) -> Option<String> {
    narrator_native::generate(&system, &user)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![narrator_prepare, narrator_generate])
        .run(tauri::generate_context!())
        .expect("error while running Text Based RPG");
}
