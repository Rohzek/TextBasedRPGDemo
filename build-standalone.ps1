# Windows one-shot: build web game, then the portable Tauri app.
# Run from anywhere: powershell -ExecutionPolicy Bypass -File build-standalone.ps1
# Place model in src-tauri\models\ and llama-server.exe (+DLLs) in
# src-tauri\bin\ first (see docs\STANDALONE.md). Without them the app
# still builds; the narrator just falls back to authored text.
#
# Build from an up-to-date main checkout. Merging a PR on GitHub does
# not update this folder: git checkout main, then git pull, then run
# this. A partial or hand-copied tree fails in tsc with "Cannot find
# module" errors (PartyWorld, 2026-12-25) that look like a Tauri or
# Node problem but are just missing files.
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
if (-not $root) { $root = (Get-Location).Path }
Set-Location $root

function Invoke-Step {
    param([string]$Name, [scriptblock]$Body)
    Write-Host "==> $Name"
    $global:LASTEXITCODE = 0
    & $Body
    if ($LASTEXITCODE -ne 0) { throw "$Name failed (exit $LASTEXITCODE) - the real error is above this line" }
}

if (-not (Test-Path (Join-Path $root "web\package.json"))) {
    throw "web\package.json not found under $root - run this from the full repo checkout (the standalone overlay zip alone has no web source). Clone the repo, check out main, and copy src-tauri\models\ and src-tauri\bin\ over from your old folder."
}
# Sentinel for the 0.9 multiplayer tree: Game.ts imports PartyWorld, so
# a checkout with new Game.ts but no PartyWorld.ts is partial/mixed and
# tsc will fail. Say so up front instead of after a wall of errors.
if (-not (Test-Path (Join-Path $root "web\src\multiplayer\PartyWorld.ts"))) {
    throw "web\src\multiplayer\PartyWorld.ts is missing - this checkout is partial or older than the 0.9 multiplayer merge. Update the whole tree: git checkout main, then git pull. If this folder is not a git clone, clone the repo fresh and copy src-tauri\models\ and src-tauri\bin\ over (do not delete them, the model is ~2 GB). Do not hand-copy individual changed files; new files are the ones that get missed."
}
foreach ($tool in "node", "npm") {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool not found on PATH. Install Node.js LTS from https://nodejs.org then reopen PowerShell."
    }
}
Write-Host "node $(node --version), npm $(npm --version)"
if ((Test-Path (Join-Path $root ".git")) -and (Get-Command git -ErrorAction SilentlyContinue)) {
    try {
        $branch = (git -C $root rev-parse --abbrev-ref HEAD)
        if ($branch -and $branch -ne "main") {
            Write-Warning "This checkout is on branch '$branch', not main. Merged PRs land on main; if the build looks stale, run: git checkout main; git pull"
        }
        $dirty = (git -C $root status --porcelain)
        if ($dirty) {
            Write-Warning "This checkout has uncommitted changes. If tsc reports missing modules or exports, the tree is probably mixed between versions: git checkout main; git pull"
        }
    } catch {
        Write-Warning "Could not read git state for this checkout; continuing. If the build looks stale: git checkout main; git pull"
    }
    $global:LASTEXITCODE = 0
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

# npm ci installs exactly the committed lockfile and wipes any stale or
# half-installed web\node_modules first, so dependency versions match
# what CI built with. It only touches web\node_modules.
if (Test-Path (Join-Path $root "web\package-lock.json")) {
    Invoke-Step "Installing web dependencies (npm ci, exact lockfile)" { npm --prefix web ci }
} else {
    Invoke-Step "Installing web dependencies" { npm --prefix web install }
}
Invoke-Step "Building web game" { npm --prefix web run build }
Invoke-Step "Generating Tauri icons" { cargo tauri icon web\icons\icon-512.png }
# NSIS caps at 2 GB and the model alone is ~2 GB: portable folder instead.
Invoke-Step "Building Tauri app" { cargo tauri build --no-bundle }
New-Item -ItemType Directory -Force portable | Out-Null
Copy-Item src-tauri\target\release\coin-grave-dungeon.exe portable\ -Force
Copy-Item src-tauri\models portable\models -Recurse -Force
Copy-Item src-tauri\bin portable\bin -Recurse -Force
Write-Host "Portable build: portable\coin-grave-dungeon.exe (models + llama-server beside it)"
