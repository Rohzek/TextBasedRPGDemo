# Windows one-shot: build web game, then Tauri installer.
# Place model in src-tauri\models\ and llama-server.exe (+DLLs) in
# src-tauri\bin\ first (see docs\STANDALONE.md).
$ErrorActionPreference = "Stop"
Push-Location web; npm install; npm run build; Pop-Location
cargo tauri build
Write-Host "Installer: src-tauri\target\release\bundle\"
