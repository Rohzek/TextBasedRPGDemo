//! Native narrator: drives a local llama.cpp `llama-server` process
//! (CUDA/Metal/CPU build, direct GPU access, no WebGPU layer) serving
//! a GGUF model over localhost. Pure std so it unit-tests anywhere.
//!
//! Discovery order:
//!   model:  $RPG_NARRATOR_MODEL, <exe>/models/*.gguf, <exe>/*.gguf,
//!           %APPDATA%/TextBasedRPG/models/*.gguf (and ~/.local/share)
//!   server: $RPG_LLAMA_SERVER, <exe>/bin/llama-server[.exe],
//!           <exe>/llama-server[.exe], then PATH lookup by spawn.
//! If either is missing, prepare() returns false and the game falls
//! back to authored text. Nothing here ever blocks gameplay.

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const PORT: u16 = 18080;
static SERVER: Mutex<Option<Child>> = Mutex::new(None);

fn exe_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."))
}

fn first_gguf(dir: &PathBuf) -> Option<PathBuf> {
    let mut found: Vec<PathBuf> = std::fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().map(|x| x == "gguf").unwrap_or(false))
        .collect();
    found.sort();
    found.into_iter().next()
}

pub fn find_model() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("RPG_NARRATOR_MODEL") {
        let p = PathBuf::from(p);
        if p.exists() { return Some(p); }
    }
    let exe = exe_dir();
    if let Some(m) = first_gguf(&exe.join("models")) { return Some(m); }
    if let Some(m) = first_gguf(&exe) { return Some(m); }
    for var in ["APPDATA", "HOME"] {
        if let Ok(base) = std::env::var(var) {
            let d = PathBuf::from(base).join("TextBasedRPG").join("models");
            if let Some(m) = first_gguf(&d) { return Some(m); }
            let d2 = PathBuf::from(std::env::var(var).unwrap_or_default())
                .join(".local/share/TextBasedRPG/models");
            if let Some(m) = first_gguf(&d2) { return Some(m); }
        }
    }
    None
}

pub fn find_server() -> PathBuf {
    if let Ok(p) = std::env::var("RPG_LLAMA_SERVER") { return PathBuf::from(p); }
    let exe = exe_dir();
    for cand in [
        exe.join("bin").join("llama-server.exe"),
        exe.join("bin").join("llama-server"),
        exe.join("llama-server.exe"),
        exe.join("llama-server"),
    ] {
        if cand.exists() { return cand; }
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

/// Start llama-server if needed. True when it answers /health.
pub fn prepare() -> bool {
    if healthy() { return true; }
    let Some(model) = find_model() else { return false };
    let server = find_server();
    let child = Command::new(&server)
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
        Ok(c) => { *SERVER.lock().unwrap() = Some(c); }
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
    let resp = http("POST", "/v1/chat/completions", Some(&body), Duration::from_secs(60))?;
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
    fn missing_model_is_graceful() {
        std::env::set_var("RPG_NARRATOR_MODEL", "/nonexistent/model.gguf");
        // find_model may still find a bundled one; just must not panic.
        let _ = find_model();
        std::env::remove_var("RPG_NARRATOR_MODEL");
    }
}
