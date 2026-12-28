//! Native narrator: drives a local llama.cpp `llama-server` process
//! (CUDA/Metal/CPU build, direct GPU access, no WebGPU layer) serving
//! a GGUF model over localhost. Pure std so it unit-tests anywhere.
//!
//! Discovery (0.7.1, widened after a local GGUF beside the exe
//! was missed): recursive, case-insensitive search under the exe
//! folder and its parent, the working directory, the app-data
//! folders, LM Studio's model folder, and Downloads/Documents.
//! A Llama-3.2-3B file wins; otherwise the largest GGUF (the
//! model, not a small projector file). Overrides:
//! $RPG_NARRATOR_MODEL / $RPG_LLAMA_SERVER. If either is missing,
//! prepare() returns false and the game falls back to authored
//! text. Nothing here ever blocks gameplay.

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const PORT: u16 = 18080;
static SERVER: Mutex<Option<Child>> = Mutex::new(None);
#[cfg(windows)]
static JOB: Mutex<Option<isize>> = Mutex::new(None);

fn exe_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."))
}

/// Collect files under `root` (depth-limited, visit-capped) whose
/// name satisfies `want`. Symlinks are not followed.
fn collect_files(
    root: &PathBuf,
    depth: usize,
    want: &dyn Fn(&str) -> bool,
    out: &mut Vec<PathBuf>,
    budget: &mut usize,
) {
    if depth == 0 || *budget == 0 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(root) else { return };
    for entry in entries.flatten() {
        if *budget == 0 {
            return;
        }
        *budget -= 1;
        let path = entry.path();
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_dir() {
            collect_files(&path, depth - 1, want, out, budget);
        } else if kind.is_file() {
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                if want(&name.to_lowercase()) {
                    out.push(path);
                }
            }
        }
    }
}

/// Places a player plausibly put the model/server: beside the exe
/// (portable folder, possibly nested one level by unzipping), the
/// working directory, app data, LM Studio, Downloads/Documents.
fn search_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let exe = exe_dir();
    roots.push(exe.clone());
    if let Some(parent) = exe.parent() {
        roots.push(parent.to_path_buf());
    }
    if let Ok(cwd) = std::env::current_dir() {
        roots.push(cwd);
    }
    for var in ["APPDATA", "LOCALAPPDATA"] {
        if let Ok(base) = std::env::var(var) {
            roots.push(PathBuf::from(base).join("TextBasedRPG"));
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        roots.push(PathBuf::from(&home).join(".local/share/TextBasedRPG"));
        roots.push(PathBuf::from(&home).join(".lmstudio/models"));
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        roots.push(PathBuf::from(&profile).join(".lmstudio/models"));
        roots.push(PathBuf::from(&profile).join("Downloads"));
        roots.push(PathBuf::from(&profile).join("Documents"));
    }
    roots.dedup();
    roots
}

pub fn find_model() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("RPG_NARRATOR_MODEL") {
        let p = PathBuf::from(p);
        if p.exists() {
            return Some(p);
        }
    }
    let mut found = Vec::new();
    let mut budget = 20000usize;
    for root in search_roots() {
        collect_files(&root, 4, &|name| name.ends_with(".gguf"),
            &mut found, &mut budget);
    }
    if found.is_empty() {
        return None;
    }
    // Prefer the intended model by name; then the largest file
    // (a real model dwarfs projector/adapter GGUFs).
    let size = |p: &PathBuf| {
        std::fs::metadata(p).map(|m| m.len()).unwrap_or(0)
    };
    found.sort_by(|a, b| {
        let named = |p: &PathBuf| {
            p.file_name().and_then(|n| n.to_str())
                .map(|n| n.to_lowercase().contains("llama-3.2-3b"))
                .unwrap_or(false)
        };
        named(b).cmp(&named(a)).then(size(b).cmp(&size(a)))
    });
    found.into_iter().next()
}

pub fn find_server() -> PathBuf {
    if let Ok(p) = std::env::var("RPG_LLAMA_SERVER") {
        return PathBuf::from(p);
    }
    let mut found = Vec::new();
    let mut budget = 20000usize;
    for root in search_roots() {
        collect_files(&root, 4,
            &|name| name == "llama-server" || name == "llama-server.exe",
            &mut found, &mut budget);
        if !found.is_empty() {
            break;
        }
    }
    if let Some(server) = found.into_iter().next() {
        return server;
    }
    PathBuf::from(if cfg!(windows) { "llama-server.exe" } else { "llama-server" })
}

fn http(method: &str, path: &str, body: Option<&str>, timeout: Duration) -> Option<String> {
    let mut stream = TcpStream::connect(("127.0.0.1", PORT)).ok()?;
    stream.set_read_timeout(Some(timeout)).ok()?;
    stream.set_write_timeout(Some(timeout)).ok()?;
    let body = body.unwrap_or("");
    let req = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(req.as_bytes()).ok()?;
    let mut resp = String::new();
    stream.read_to_string(&mut resp).ok()?;
    let split = resp.find("\r\n\r\n")?;
    Some(resp[split + 4..].to_string())
}

pub fn healthy() -> bool {
    http("GET", "/health", None, Duration::from_secs(2))
        .map(|b| b.contains("ok") || b.contains("status"))
        .unwrap_or(false)
}


/// Windows job object with KILL_ON_JOB_CLOSE: llama-server is
/// assigned to a job whose only handle we hold, so Windows kills
/// it when this process exits for ANY reason (close button,
/// Quit, crash, Task Manager) -- cleanup code never has to run.
/// This is the fix for the orphaned server Erika kept finding;
/// relying on CloseRequested + Child::kill alone left one behind
/// whenever the child was adopted from an earlier run or the
/// close path did not run.
#[cfg(windows)]
mod job {
    use std::ffi::c_void;
    use std::os::windows::io::AsRawHandle;
    use std::process::Child;

    type Handle = *mut c_void;
    #[repr(C)]
    #[derive(Default)]
    struct BasicLimit {
        per_process_user_time: i64,
        per_job_user_time: i64,
        limit_flags: u32,
        minimum_working_set: usize,
        maximum_working_set: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }
    #[repr(C)]
    #[derive(Default)]
    struct IoCounters {
        read_ops: u64, write_ops: u64, other_ops: u64,
        read_bytes: u64, write_bytes: u64, other_bytes: u64,
    }
    #[repr(C)]
    #[derive(Default)]
    struct ExtendedLimit {
        basic: BasicLimit,
        io: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory: usize,
        peak_job_memory: usize,
    }
    extern "system" {
        fn CreateJobObjectW(attrs: *mut c_void, name: *const u16) -> Handle;
        fn SetInformationJobObject(job: Handle, class: i32,
            info: *mut c_void, len: u32) -> i32;
        fn AssignProcessToJobObject(job: Handle, process: Handle) -> i32;
        fn CloseHandle(handle: Handle) -> i32;
    }
    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION: i32 = 9;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x2000;

    /// Create the kill-on-close job and assign `child` to it.
    /// Returns the job handle as isize for storage, or None.
    pub fn contain(child: &Child) -> Option<isize> {
        unsafe {
            let job = CreateJobObjectW(std::ptr::null_mut(), std::ptr::null());
            if job.is_null() { return None; }
            let mut info = ExtendedLimit::default();
            info.basic.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = SetInformationJobObject(job,
                JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
                &mut info as *mut _ as *mut c_void,
                std::mem::size_of::<ExtendedLimit>() as u32);
            if ok == 0 { CloseHandle(job); return None; }
            let process = child.as_raw_handle() as Handle;
            if AssignProcessToJobObject(job, process) == 0 {
                CloseHandle(job);
                return None;
            }
            Some(job as isize)
        }
    }

    pub fn close(job: isize) {
        unsafe { CloseHandle(job as Handle); }
    }
}

/// Kill a stale bundled llama-server left by an earlier run
/// (pre-job-object builds orphaned one; prepare() then adopted
/// it as "already running" and shutdown had no child to kill,
/// so it survived every quit). Only processes whose executable
/// path is exactly our bundled server are touched; a player's
/// own llama-server elsewhere is left alone.
#[cfg(windows)]
fn reap_stale_bundled_server() {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let server = find_server();
    let Ok(server) = std::fs::canonicalize(&server) else { return };
    let path = server.to_string_lossy()
        .trim_start_matches(r"\\?\").replace('\'', "''");
    let script = format!(
        "Get-CimInstance Win32_Process -Filter \"Name='llama-server.exe'\" \
         | Where-Object {{ $_.ExecutablePath -eq '{path}' }} \
         | ForEach-Object {{ $_.ProcessId }}");
    let out = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let Ok(out) = out else { return };
    for line in String::from_utf8_lossy(&out.stdout).lines() {
        if let Ok(pid) = line.trim().parse::<u32>() {
            let _ = Command::new("taskkill")
                .args(["/PID", &pid.to_string(), "/T", "/F"])
                .creation_flags(CREATE_NO_WINDOW)
                .stdout(Stdio::null()).stderr(Stdio::null())
                .status();
        }
    }
    // Give the port a moment to free before respawning.
    let deadline = Instant::now() + Duration::from_secs(5);
    while healthy() && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(200));
    }
}
#[cfg(not(windows))]
fn reap_stale_bundled_server() {}

/// Kill the llama-server WE spawned (2026-12-26: exiting the
/// game left it running in the background holding GPU memory).
/// A server that was already running before us is not ours and
/// is left alone -- SERVER is only set when we spawn it.
pub fn shutdown() {
    if let Ok(mut guard) = SERVER.lock() {
        if let Some(mut child) = guard.take() {
            // Tree-kill on Windows in case llama-server spawned
            // helpers; plain kill elsewhere. Closing the job
            // handle afterwards is the backstop.
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                const CREATE_NO_WINDOW: u32 = 0x0800_0000;
                let _ = Command::new("taskkill")
                    .args(["/PID", &child.id().to_string(), "/T", "/F"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .stdout(Stdio::null()).stderr(Stdio::null())
                    .status();
            }
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    #[cfg(windows)]
    if let Ok(mut guard) = JOB.lock() {
        if let Some(job) = guard.take() {
            job::close(job);
        }
    }
}

/// Start llama-server if needed. True when it answers /health.
pub fn prepare() -> bool {
    if healthy() {
        let ours = SERVER.lock().map(|g| g.is_some()).unwrap_or(false);
        if ours { return true; }
        // Healthy but not spawned by this run: either a stale
        // bundled orphan (reap + respawn under the job object)
        // or the player's own server (reap touches only our
        // bundled path; if still healthy after, adopt as before).
        reap_stale_bundled_server();
        if healthy() { return true; }
    }
    let Some(model) = find_model() else { return false };
    let server = find_server();
    let mut command = Command::new(&server);
    // No console window flashing up beside the game on Windows.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let child = command
        .args([
            "--model", &model.to_string_lossy(),
            "--host", "127.0.0.1",
            "--port", &PORT.to_string(),
            "--n-gpu-layers", "999",
            "-c", "4096",
            "--temp", "0.8",
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    match child {
        Ok(c) => {
            #[cfg(windows)]
            {
                let contained = job::contain(&c);
                if let Ok(mut guard) = JOB.lock() {
                    *guard = contained;
                }
            }
            *SERVER.lock().unwrap() = Some(c);
        }
        Err(_) => return false,
    }
    let deadline = Instant::now() + Duration::from_secs(120);
    while Instant::now() < deadline {
        if healthy() { return true; }
        std::thread::sleep(Duration::from_millis(500));
    }
    false
}

pub fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 16);
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out
}

/// Extract choices[0].message.content from an OpenAI-style reply.
pub fn extract_content(json: &str) -> Option<String> {
    let key = "\"content\"";
    let start = json.find(key)? + key.len();
    let rest = json[start..].trim_start().strip_prefix(':')?.trim_start();
    let rest = rest.strip_prefix('"')?;
    let mut out = String::new();
    let mut chars = rest.chars();
    while let Some(c) = chars.next() {
        match c {
            '"' => return Some(out),
            '\\' => match chars.next()? {
                'n' => out.push('\n'),
                't' => out.push('\t'),
                'r' => out.push('\r'),
                '"' => out.push('"'),
                '\\' => out.push('\\'),
                '/' => out.push('/'),
                'u' => {
                    let hex: String = chars.by_ref().take(4).collect();
                    if let Some(ch) = u32::from_str_radix(&hex, 16).ok().and_then(char::from_u32) {
                        out.push(ch);
                    }
                }
                other => out.push(other),
            },
            c => out.push(c),
        }
    }
    None
}

pub fn generate(system: &str, user: &str) -> Option<String> {
    if !healthy() && !prepare() { return None; }
    let body = format!(
        "{{\"messages\":[{{\"role\":\"system\",\"content\":\"{}\"}},{{\"role\":\"user\",\"content\":\"{}\"}}],\"temperature\":0.8,\"top_p\":0.9,\"max_tokens\":220}}",
        json_escape(system),
        json_escape(user)
    );
    // First generation can wait on VRAM load; the TS side allows
    // the same long grace for its first tile, 30s after that.
    let resp = http("POST", "/v1/chat/completions", Some(&body), Duration::from_secs(180))?;
    extract_content(&resp)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn escapes_and_extracts() {
        assert_eq!(json_escape("a\"b\nc"), "a\\\"b\\nc");
        let j = r#"{"choices":[{"message":{"role":"assistant","content":"Dawn \"breaks\" over Velior.\nSecond line."}}]}"#;
        assert_eq!(extract_content(j).unwrap(), "Dawn \"breaks\" over Velior.\nSecond line.");
        assert!(extract_content("{}").is_none());
    }
    #[test]
    fn discovery_is_recursive_and_case_insensitive() {
        let base = std::env::temp_dir()
            .join(format!("rpg-discovery-test-{}", std::process::id()));
        let nested = base.join("portable").join("models");
        std::fs::create_dir_all(&nested).unwrap();
        std::fs::write(nested.join("Llama-3.2-3B-Instruct-Q4_K_M.GGUF"),
            b"model").unwrap();
        std::fs::write(base.join("notes.txt"), b"nope").unwrap();
        let mut found = Vec::new();
        let mut budget = 1000usize;
        collect_files(&base, 4, &|name| name.ends_with(".gguf"),
            &mut found, &mut budget);
        assert_eq!(found.len(), 1);
        assert!(found[0].to_string_lossy().contains("Llama-3.2-3B"));
        let _ = std::fs::remove_dir_all(&base);
    }
    #[test]
    fn missing_model_is_graceful() {
        std::env::set_var("RPG_NARRATOR_MODEL", "/nonexistent/model.gguf");
        // find_model may still find a bundled one; just must not panic.
        let _ = find_model();
        std::env::remove_var("RPG_NARRATOR_MODEL");
    }
}
