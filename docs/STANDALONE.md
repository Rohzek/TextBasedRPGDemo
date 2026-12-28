# Standalone (Tauri) build

Same TypeScript game as rohzek.com/rpg/, wrapped in Tauri. The AI
narrator defaults ON here (the download size is the warning) and runs
natively: the Rust shell starts a local llama.cpp `llama-server`
(CUDA/Metal/CPU, direct GPU access, no WebGPU layer) serving a GGUF
model on 127.0.0.1:18080. If the model or server binary is missing,
or generation fails/times out, descriptions fall back to authored
text. The web build is unchanged: narrator opt-in, WebLLM in-browser.

## What goes where (not committed, too big for git)

- `src-tauri/models/` — Llama-3.2-3B-Instruct Q4_K_M GGUF (~2.0 GB),
  e.g. https://huggingface.co/lmstudio-community/Llama-3.2-3B-Instruct-GGUF
  Built with Llama (Llama 3.2 Community License: ship the license and
  attribution with any redistributed build).
- `src-tauri/bin/` — `llama-server` for the target OS. Windows: the
  CUDA release of llama.cpp (llama-server.exe + DLLs) so the narrator
  uses the NVIDIA card directly.
- Overrides: `RPG_NARRATOR_MODEL` / `RPG_LLAMA_SERVER` env vars, or a
  `models/` folder beside the installed exe.

## Build on Windows

Prereqs: Node, Rust (rustup, MSVC toolchain), Visual Studio Build
Tools with C++ workload, WebView2 (preinstalled on Windows 10/11).

From a full repo checkout on the `standalone-tauri` branch (the
overlay-only zip has no web source and will not build):

```powershell
powershell -ExecutionPolicy Bypass -File build-standalone.ps1
```

The script checks Node/Rust, adds `%USERPROFILE%\.cargo\bin` to PATH
for the session, installs tauri-cli if missing, and builds web +
installer. Prereqs it cannot install: Node.js LTS, Rust (rustup,
MSVC), Visual Studio Build Tools C++ workload.

Installer lands in `src-tauri/target/release/bundle/` (NSIS + MSI).
For a quick iterative test without packaging: `cargo tauri dev`.

## CI

`.github/workflows/standalone.yml` builds the Windows portable folder
on GitHub Actions (model/server fetched at build time from Hugging
Face and llama.cpp releases), so no local Rust setup is needed to get
an artifact: run the workflow, download the artifact.

## Releases

Pushing a version tag (`v*`, e.g. `v0.7.0-alpha`) builds and
publishes a GitHub Release automatically. A manual workflow run can
also publish one: tick `publish_release`, optionally set
`release_tag` (blank = `v<version>` from `web/package.json`) and
`prerelease`. Re-running for an existing tag replaces its assets and
notes.

GitHub caps each release asset at 2 GiB and the portable folder is
~3.5 GB, so a release carries two downloads: the portable zip (exe +
llama.cpp + empty `models/`) and the GGUF model itself, plus
`SHA256SUMS.txt`. Players unzip, drop the `.gguf` into `models\`, and
run `coin-grave-dungeon.exe`. Release notes and the zip's README carry
the "Built with Llama" attribution and license link.

## Saves

Standalone uses the same local save format (WebView localStorage) and
export/import. Account sync to rohzek.com is not wired in standalone
yet; export from web, import in standalone to carry a character over.

## 0.7.1 standalone polish

- No "make an account to sync" banner in standalone (web-only).
- `llama-server` starts with no console window on Windows.
- Model/server discovery is recursive and case-insensitive: beside
  the exe (even nested a folder deep from unzipping), the working
  directory, app-data `TextBasedRPG/`, LM Studio's models folder,
  and Downloads/Documents. A `Llama-3.2-3B` GGUF wins; otherwise
  the largest GGUF. Env overrides still work.
- Standalone detection uses Tauri's always-injected internals, so
  the native narrator is found instead of falling back to the
  WebLLM downloader; status text says "loading local model".
- The narrator warms up during prepare and the first generated
  tile gets a long grace (VRAM load), later tiles 30s.
- Export/Import use native save/file pickers (anchor downloads do
  nothing in the Tauri WebView). Same save JSON bundle as web.
- Narrator descriptions cache in the save itself (all builds), so
  places re-read in the same words across sessions; changing
  phase/date/weather/light still re-describes.
