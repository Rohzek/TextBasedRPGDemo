# Windows one-shot: build web game, then Tauri installer.
# Run from anywhere: powershell -ExecutionPolicy Bypass -File build-standalone.ps1
# Place model in src-tauri\models\ and llama-server.exe (+DLLs) in
# src-tauri\bin\ first (see docs\STANDALONE.md). Without them the app
# still builds; the narrator just falls back to authored text.
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
if (-not $root) { $root = (Get-Location).Path }
Set-Location $root

function Invoke-Step {
    param([string]$Name, [scriptblock]$Body)
    Write-Host "==> $Name"
    & $Body
    if ($LASTEXITCODE -ne 0) { throw "$Name failed (exit $LASTEXITCODE)" }
}

if (-not (Test-Path (Join-Path $root "web\package.json"))) {
    throw "web\package.json not found under $root - run this from the full repo checkout (the standalone overlay zip alone has no web source). Clone the repo and check out the standalone-tauri branch, or use the full source zip."
}
foreach ($tool in "node", "npm") {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool not found on PATH. Install Node.js LTS from https://nodejs.org then reopen PowerShell."
    }
}
# Rust installs cargo to %USERPROFILE%\.cargo\bin, often not on PATH
# in shells opened before rustup ran.
$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
if (Test-Path (Join-Path $cargoBin "cargo.exe")) { $env:PATH = "$cargoBin;$env:PATH" }
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    throw "cargo not found. Install Rust from https://rustup.rs (MSVC toolchain), then reopen PowerShell. Also needs Visual Studio Build Tools with the C++ workload."
}
cargo tauri --version *> $null
if ($LASTEXITCODE -ne 0) {
    Invoke-Step "Installing tauri-cli (one time, takes a few minutes)" {
        cargo install tauri-cli --version '^2' --locked
    }
}

if (-not (Get-ChildItem "src-tauri\models\*.gguf" -ErrorAction SilentlyContinue)) {
    Write-Warning "No GGUF model in src-tauri\models\ - narrator will fall back to authored text."
}
if (-not (Test-Path "src-tauri\bin\llama-server.exe")) {
    Write-Warning "No llama-server.exe in src-tauri\bin\ - narrator will fall back to authored text."
}

Invoke-Step "Installing web dependencies" { npm --prefix web install }
Invoke-Step "Building web game" { npm --prefix web run build }
Invoke-Step "Generating Tauri icons" { cargo tauri icon web\icons\icon-512.png }
# NSIS caps at 2 GB and the model alone is ~2 GB: portable folder instead.
Invoke-Step "Building Tauri app" { cargo tauri build --no-bundle }
New-Item -ItemType Directory -Force portable | Out-Null
Copy-Item src-tauri\target\release\text-based-rpg.exe portable\ -Force
Copy-Item src-tauri\models portable\models -Recurse -Force
Copy-Item src-tauri\bin portable\bin -Recurse -Force
Write-Host "Portable build: portable\text-based-rpg.exe (models + llama-server beside it)"
