//! AI 读写（2026-12-04，spec：_work/261204-A期-AI读写-执行spec.md）
//!
//! 电脑上的橡果开一个**只认本机**的连接（MCP 的 Streamable HTTP，只用单次 JSON 响应），
//! Claude、Codex 等 AI 经它读写橡果。Rust 这里只做三件事：
//!   1. 守门：只绑 127.0.0.1、校验 Host（防 DNS rebinding）、拒绝浏览器（带 Origin 的一律 403）、
//!      Bearer 密钥常量时间比对、开关关着就 403；
//!   2. JSON-RPC 分派：initialize / ping / tools/list / tools/call；
//!   3. 把 tools/list、tools/call 原样转给前端（emit "ai:request"），等前端 invoke("ai_respond") 回结果。
//! **所有读写都经前端 store**（撤销、落盘、云同步、updatedAt 盖戳都在那儿），这里一个字节都不碰 data.json。
//!
//! 另外给只认 stdio 的客户端（Codex 等）一个桥：`acorn.exe --mcp-stdio --port N --token T`，
//! 逐行把 stdin 的 JSON-RPC 转成上面的 HTTP。它在 main.rs 里、进 tauri::Builder 之前就分走，
//! 否则单实例插件会把参数转给已开的橡果然后自己退出。

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

pub const DEFAULT_PORT: u16 = 47011;
const PORT_TRIES: u16 = 10;
const CALL_TIMEOUT: Duration = Duration::from_secs(20);
const MAX_BODY: usize = 2 * 1024 * 1024;
const SUPPORTED_PROTOCOLS: [&str; 2] = ["2025-06-18", "2025-03-26"];
const FILE_NAME: &str = "ai-access.json";

// 2.0：与 src/core/v9/aiTools9.ts 的 INSTRUCTIONS_9 逐字一致（tests/v9/ai-bridge9.test.ts 钉着）
const INSTRUCTIONS: &str = "这是用户在「橡果」里的个人待办账本。读取随意；新建任务、改日期 / 优先级 / 项目 / 前后关系、加子任务、写评论和进度可以直接做，每次调用在橡果里算一步、用户可撤销。新建任务时，在这件任务的动态里记一条来由，说明为什么建、从哪来。完成、放弃、删除、改标题，以及新建项目、项目改名 / 归档 / 改属性（编号、颜色、顺序、绑定文件夹、开放给哪些 AI），必须用 acorn_propose_changes 交用户确认。**收尾规则**：只要你为某件任务读了内容、动手做了事，结束前必须写回——用 acorn_add_comment 记下做了什么、结果、还差什么；有验收人就用 acorn_submit_for_review 提交验收，没有就提议完成。没写回，这件事就不算处理完。日期一律 YYYY-MM-DD，钟点 HH:mm。";

/// 本机设置：开关、密钥、端口。存在 app config 目录（跟 config.json 同一处），**不进 data.json**——
/// 这是这台电脑的设置，不该跟着云同步到别的设备
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct AiCfg {
    pub enabled: bool,
    pub token: String,
    pub port: u16,
}

#[derive(Default)]
pub struct AiState {
    cfg: Mutex<Option<AiCfg>>,
    pending: Mutex<HashMap<u64, mpsc::Sender<Value>>>,
    seq: AtomicU64,
    server: Mutex<Option<Arc<tiny_http::Server>>>,
    running_port: Mutex<Option<u16>>,
    /// 最近一次 initialize 的客户端名 + ISO 时刻，设置页显示「已连接 · Claude（3 分钟前）」
    last_client: Mutex<Option<(String, String)>>,
}

pub struct AiShared(pub Arc<AiState>);

// ---------- 设置文件 ----------

/// 没有 AppHandle 时（stdio 桥）用的路径：Tauri 在 Windows 上的 app config 目录就是 %APPDATA%\<identifier>
pub fn cfg_path_from_env() -> Option<PathBuf> {
    std::env::var("APPDATA").ok().map(|a| PathBuf::from(a).join(crate::APP_ID).join(FILE_NAME))
}

fn cfg_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join(FILE_NAME))
}

pub fn parse_cfg(s: &str) -> Option<AiCfg> {
    serde_json::from_str::<AiCfg>(s.trim_start_matches('\u{feff}').trim()).ok().filter(|c| c.token.len() >= 32)
}

/// 64 位十六进制密钥。std 的 RandomState 每个实例都带操作系统给的随机种子，
/// 再混进时间与进程号；本机连接用，够了，不为它多拉一个依赖
pub fn new_token() -> String {
    use std::hash::{BuildHasher, Hasher};
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    (0..4u64)
        .map(|i| {
            let mut h = std::collections::hash_map::RandomState::new().build_hasher();
            h.write_u64(i);
            h.write_u128(nanos);
            h.write_u32(std::process::id());
            format!("{:016x}", h.finish())
        })
        .collect()
}

fn load_cfg(app: &AppHandle, st: &AiState) -> AiCfg {
    let mut slot = st.cfg.lock().unwrap();
    if let Some(c) = slot.as_ref() {
        return c.clone();
    }
    let path = cfg_path(app);
    let c = path
        .as_ref()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| parse_cfg(&s))
        .unwrap_or_else(|| AiCfg { enabled: false, token: new_token(), port: DEFAULT_PORT });
    if let Some(p) = &path {
        let _ = write_cfg(p, &c);
    }
    *slot = Some(c.clone());
    c
}

fn write_cfg(path: &PathBuf, c: &AiCfg) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(path, serde_json::to_string_pretty(c).unwrap()).map_err(|e| e.to_string())
}

fn save_cfg(app: &AppHandle, st: &AiState, c: AiCfg) -> Result<(), String> {
    if let Some(p) = cfg_path(app) {
        write_cfg(&p, &c)?;
    }
    *st.cfg.lock().unwrap() = Some(c);
    Ok(())
}

// ---------- 守门（纯函数，单测覆盖） ----------

/// 请求能不能进门。Err((HTTP 状态码, 说明))
pub fn check_request(
    method: &str,
    path: &str,
    headers: &[(String, String)],
    body_len: usize,
    port: u16,
    cfg: &AiCfg,
) -> Result<(), (u16, String)> {
    let path = path.split('?').next().unwrap_or("");
    if path != "/mcp" {
        return Err((404, "not found".into()));
    }
    if method != "POST" {
        return Err((405, "只接受 POST".into()));
    }
    let get = |name: &str| headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str());
    let host_ok = matches!(get("Host"), Some(h) if h == format!("127.0.0.1:{port}") || h == format!("localhost:{port}"));
    if !host_ok {
        return Err((403, "Host 不对".into()));
    }
    if get("Origin").is_some() {
        return Err((403, "不接受浏览器页面的请求".into()));
    }
    let want = format!("Bearer {}", cfg.token);
    if !const_eq(get("Authorization").unwrap_or("").as_bytes(), want.as_bytes()) {
        return Err((401, "连接密钥不对，请在橡果设置 → AI 读写里重新连接".into()));
    }
    if !cfg.enabled {
        return Err((403, "橡果里没有允许 AI 读写".into()));
    }
    if body_len > MAX_BODY {
        return Err((413, "请求太大".into()));
    }
    Ok(())
}

fn const_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

// ---------- JSON-RPC（纯函数，单测覆盖） ----------

fn rpc_ok(id: Value, result: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "result": result})
}
fn rpc_err(id: Value, code: i64, msg: &str) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": msg}})
}

/// 处理一条 JSON-RPC 消息；通知（没有 id）返回 None。
/// `call(tool, args)`：转给前端执行；`"__list"` 取工具清单。Ok = 结果数据，Err = 人话错误
pub fn dispatch(
    msg: &Value,
    version: &str,
    call: &dyn Fn(&str, &Value) -> Result<Value, String>,
    on_init: &dyn Fn(&str),
) -> Option<Value> {
    if msg.is_array() {
        return Some(rpc_err(Value::Null, -32600, "不支持批量请求"));
    }
    let id = msg.get("id").cloned()?;
    let method = msg.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let params = msg.get("params").cloned().unwrap_or(Value::Null);
    Some(match method {
        "initialize" => {
            let asked = params["protocolVersion"].as_str().unwrap_or("");
            let pv = if SUPPORTED_PROTOCOLS.contains(&asked) { asked } else { SUPPORTED_PROTOCOLS[0] };
            on_init(params["clientInfo"]["name"].as_str().unwrap_or("AI"));
            rpc_ok(
                id,
                json!({
                    "protocolVersion": pv,
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "acorn", "version": version},
                    "instructions": INSTRUCTIONS,
                }),
            )
        }
        "ping" => rpc_ok(id, json!({})),
        "tools/list" => match call("__list", &Value::Null) {
            Ok(tools) => rpc_ok(id, json!({"tools": tools})),
            Err(e) => rpc_err(id, -32000, &e),
        },
        "tools/call" => {
            let name = params["name"].as_str().unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or(json!({}));
            match call(name, &args) {
                Ok(data) => rpc_ok(
                    id,
                    json!({"content": [{"type": "text", "text": serde_json::to_string_pretty(&data).unwrap_or_default()}]}),
                ),
                Err(e) => rpc_ok(id, json!({"content": [{"type": "text", "text": e}], "isError": true})),
            }
        }
        _ => rpc_err(id, -32601, "不支持的方法"),
    })
}

// ---------- 转给前端执行 ----------

fn client_label(name: &str) -> String {
    let n = name.to_lowercase();
    if n.contains("claude") {
        "Claude".into()
    } else if n.contains("codex") {
        "Codex".into()
    } else if name.is_empty() {
        "AI".into()
    } else {
        name.into()
    }
}

fn call_front(app: &AppHandle, st: &AiState, tool: &str, args: &Value) -> Result<Value, String> {
    let id = st.seq.fetch_add(1, Ordering::SeqCst) + 1;
    let (tx, rx) = mpsc::channel();
    st.pending.lock().unwrap().insert(id, tx);
    let client = st.last_client.lock().unwrap().as_ref().map(|c| c.0.clone()).unwrap_or_else(|| "AI".into());
    let sent = app.emit_to("main", "ai:request", json!({"reqId": id, "tool": tool, "args": args, "client": client}));
    let got = if sent.is_ok() { rx.recv_timeout(CALL_TIMEOUT).ok() } else { None };
    st.pending.lock().unwrap().remove(&id);
    let v = got.ok_or_else(|| "橡果没有响应，可能正在加载，或有弹窗没关".to_string())?;
    if let Some(e) = v.get("error").and_then(|e| e.as_str()) {
        return Err(e.to_string());
    }
    Ok(v.get("data").cloned().unwrap_or(Value::Null))
}

fn handle(app: &AppHandle, st: &AiState, port: u16, mut req: tiny_http::Request) {
    let headers: Vec<(String, String)> =
        req.headers().iter().map(|h| (h.field.as_str().as_str().to_string(), h.value.as_str().to_string())).collect();
    let len = req.body_length().unwrap_or(0);
    let cfg = load_cfg(app, st);
    let reply = |status: u16, body: String, json_body: bool| {
        let mut r = tiny_http::Response::from_string(body).with_status_code(status);
        let ct = if json_body { "application/json; charset=utf-8" } else { "text/plain; charset=utf-8" };
        if let Ok(h) = tiny_http::Header::from_bytes("Content-Type", ct) {
            r = r.with_header(h);
        }
        r
    };
    if let Err((code, msg)) = check_request(req.method().as_str(), req.url(), &headers, len, port, &cfg) {
        let _ = req.respond(reply(code, msg, false));
        return;
    }
    let mut body = String::new();
    if req.as_reader().take(MAX_BODY as u64 + 1).read_to_string(&mut body).is_err() || body.len() > MAX_BODY {
        let _ = req.respond(reply(400, "请求读不了".into(), false));
        return;
    }
    let msg: Value = match serde_json::from_str(&body) {
        Ok(v) => v,
        Err(_) => {
            let _ = req.respond(reply(400, rpc_err(Value::Null, -32700, "不是合法的 JSON").to_string(), true));
            return;
        }
    };
    let version = app.package_info().version.to_string();
    let out = dispatch(
        &msg,
        &version,
        &|tool, args| call_front(app, st, tool, args),
        &|name| {
            *st.last_client.lock().unwrap() = Some((client_label(name), chrono::Local::now().to_rfc3339()));
            let _ = app.emit_to("main", "ai:client", ());
        },
    );
    let _ = match out {
        Some(v) => req.respond(reply(200, v.to_string(), true)),
        None => req.respond(reply(202, String::new(), false)),
    };
}

// ---------- 起停 ----------

fn start(app: &AppHandle, shared: &Arc<AiState>) -> Result<u16, String> {
    if let Some(p) = *shared.running_port.lock().unwrap() {
        return Ok(p);
    }
    let mut cfg = load_cfg(app, shared);
    let mut bound = None;
    for p in cfg.port..cfg.port.saturating_add(PORT_TRIES) {
        if let Ok(s) = tiny_http::Server::http(("127.0.0.1", p)) {
            bound = Some((p, Arc::new(s)));
            break;
        }
    }
    // 记下的端口一直被占用时，从默认端口重新试一轮
    if bound.is_none() && cfg.port != DEFAULT_PORT {
        for p in DEFAULT_PORT..DEFAULT_PORT + PORT_TRIES {
            if let Ok(s) = tiny_http::Server::http(("127.0.0.1", p)) {
                bound = Some((p, Arc::new(s)));
                break;
            }
        }
    }
    let (port, server) = bound.ok_or_else(|| format!("本机端口 {}–{} 都被占用", DEFAULT_PORT, DEFAULT_PORT + PORT_TRIES - 1))?;
    if cfg.port != port {
        cfg.port = port;
        save_cfg(app, shared, cfg)?;
    }
    *shared.server.lock().unwrap() = Some(server.clone());
    *shared.running_port.lock().unwrap() = Some(port);
    let app2 = app.clone();
    let st2 = shared.clone();
    std::thread::spawn(move || {
        for req in server.incoming_requests() {
            let app3 = app2.clone();
            let st3 = st2.clone();
            // 一个请求一条线程：tools/call 要等前端最多 20 秒，不能堵住别的请求
            std::thread::spawn(move || handle(&app3, &st3, port, req));
        }
    });
    Ok(port)
}

fn stop(shared: &Arc<AiState>) {
    if let Some(s) = shared.server.lock().unwrap().take() {
        s.unblock();
    }
    *shared.running_port.lock().unwrap() = None;
}

/// 启动时：开关开着就起服务。只起线程、不碰窗口 API（setup 里调窗口 API 会卡死事件循环）
pub fn autostart(app: &AppHandle) {
    let shared: State<AiShared> = app.state();
    let cfg = load_cfg(app, &shared.0);
    if cfg.enabled {
        let _ = start(app, &shared.0);
    }
}

// ---------- 命令 ----------

fn status_json(app: &AppHandle, st: &Arc<AiState>) -> Value {
    let cfg = load_cfg(app, st);
    let running = *st.running_port.lock().unwrap();
    let last = st.last_client.lock().unwrap().clone();
    json!({
        "enabled": cfg.enabled,
        "port": running.unwrap_or(cfg.port),
        "running": running.is_some(),
        "lastClient": last.map(|(name, at)| json!({"name": name, "at": at})),
    })
}

#[tauri::command]
pub fn ai_access_get(app: AppHandle, shared: State<AiShared>) -> Value {
    status_json(&app, &shared.0)
}

#[tauri::command]
pub fn ai_access_set(app: AppHandle, shared: State<AiShared>, enabled: bool) -> Result<Value, String> {
    let mut cfg = load_cfg(&app, &shared.0);
    cfg.enabled = enabled;
    save_cfg(&app, &shared.0, cfg)?;
    if enabled {
        start(&app, &shared.0)?;
    } else {
        stop(&shared.0);
    }
    Ok(status_json(&app, &shared.0))
}

#[tauri::command]
pub fn ai_respond(shared: State<AiShared>, req_id: u64, result: Value) {
    if let Some(tx) = shared.0.pending.lock().unwrap().remove(&req_id) {
        let _ = tx.send(result);
    }
}

/// 连接某个 AI 工具。能直接配好就配好（done = true）；配不了就把要粘贴的内容交给前端复制（done = false）
#[tauri::command]
pub async fn ai_connect(app: AppHandle, shared: State<'_, AiShared>, target: String, renew: Option<bool>) -> Result<Value, String> {
    let st = shared.0.clone();
    let mut cfg = load_cfg(&app, &st);
    if renew.unwrap_or(false) {
        cfg.token = new_token();
        save_cfg(&app, &st, cfg.clone())?;
    }
    if !cfg.enabled {
        cfg.enabled = true;
        save_cfg(&app, &st, cfg.clone())?;
    }
    let port = start(&app, &st)?;
    let url = format!("http://127.0.0.1:{port}/mcp");
    match target.as_str() {
        "claude" => {
            let snippet = format!(
                "claude mcp add --scope user --transport http acorn {url} --header \"Authorization: Bearer {}\"",
                cfg.token
            );
            let done = connect_claude(&url, &cfg.token);
            Ok(json!({"done": done, "snippet": snippet}))
        }
        "codex" => {
            let exe = std::env::current_exe().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
            let snippet = codex_section(&exe, port, &cfg.token);
            let done = connect_codex(&snippet).is_ok();
            Ok(json!({"done": done, "snippet": snippet}))
        }
        _ => Err("不认识的 AI 工具".into()),
    }
}

fn hidden_cmd(args: &[&str]) -> std::process::Command {
    let mut c = std::process::Command::new("cmd");
    c.arg("/C").args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c
}

/// 先走官方命令行 `claude mcp add`；这台电脑没装命令行（只装了 Claude 桌面版）时，
/// 直接把连接写进 Claude Code 的用户配置 ~/.claude.json 的 mcpServers（写前备份一份）
fn connect_claude(url: &str, token: &str) -> bool {
    let _ = hidden_cmd(&["claude", "mcp", "remove", "acorn", "--scope", "user"]).output();
    let header = format!("Authorization: Bearer {token}");
    let by_cli = hidden_cmd(&["claude", "mcp", "add", "--scope", "user", "--transport", "http", "acorn", url, "--header", &header])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);
    by_cli || connect_claude_json(url, token).is_ok()
}

pub fn merge_claude_json(existing: &str, url: &str, token: &str) -> Result<String, String> {
    let mut root: Value = if existing.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(existing.trim_start_matches('\u{feff}')).map_err(|e| format!("~/.claude.json 读不懂：{e}"))?
    };
    let obj = root.as_object_mut().ok_or("~/.claude.json 不是对象")?;
    let servers = obj.entry("mcpServers").or_insert_with(|| json!({}));
    let servers = servers.as_object_mut().ok_or("mcpServers 不是对象")?;
    servers.insert(
        "acorn".into(),
        json!({"type": "http", "url": url, "headers": {"Authorization": format!("Bearer {token}")}}),
    );
    serde_json::to_string_pretty(&root).map_err(|e| e.to_string())
}

fn connect_claude_json(url: &str, token: &str) -> Result<(), String> {
    let home = std::env::var("USERPROFILE").map_err(|e| e.to_string())?;
    let file = PathBuf::from(home).join(".claude.json");
    if !file.exists() {
        return Err("没有装 Claude Code".into());
    }
    let old = fs::read_to_string(&file).map_err(|e| e.to_string())?;
    let new = merge_claude_json(&old, url, token)?;
    fs::write(file.with_file_name(".claude.json.bak-acorn"), &old).map_err(|e| e.to_string())?;
    fs::write(&file, new).map_err(|e| e.to_string())
}

pub fn codex_section(exe: &str, port: u16, token: &str) -> String {
    format!(
        "[mcp_servers.acorn]\ncommand = {}\nargs = [\"--mcp-stdio\", \"--port\", \"{port}\", \"--token\", \"{token}\"]\n",
        serde_json::to_string(exe).unwrap_or_else(|_| "\"\"".into())
    )
}

/// 把 config.toml 里旧的 [mcp_servers.acorn] 段换成新的，其余原样保留
pub fn replace_codex_section(existing: &str, section: &str) -> String {
    let mut out: Vec<&str> = Vec::new();
    let mut skipping = false;
    for line in existing.lines() {
        let t = line.trim();
        if t.starts_with('[') {
            skipping = t == "[mcp_servers.acorn]";
        }
        if !skipping {
            out.push(line);
        }
    }
    let mut s = out.join("\n").trim_end().to_string();
    if !s.is_empty() {
        s.push_str("\n\n");
    }
    s.push_str(section);
    s
}

fn connect_codex(section: &str) -> Result<(), String> {
    let home = std::env::var("USERPROFILE").map_err(|e| e.to_string())?;
    let dir = PathBuf::from(home).join(".codex");
    if !dir.is_dir() {
        return Err("没有装 Codex".into());
    }
    let file = dir.join("config.toml");
    let old = fs::read_to_string(&file).unwrap_or_default();
    if !old.is_empty() {
        fs::write(dir.join("config.toml.bak-acorn"), &old).map_err(|e| e.to_string())?;
    }
    fs::write(&file, replace_codex_section(&old, section)).map_err(|e| e.to_string())
}

// ---------- stdio 桥 ----------

fn post(port: u16, token: &str, body: &str) -> std::io::Result<(u16, String)> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_secs(2))?;
    s.set_read_timeout(Some(Duration::from_secs(30)))?;
    let req = format!(
        "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    s.write_all(req.as_bytes())?;
    let mut raw = Vec::new();
    s.read_to_end(&mut raw)?;
    let text = String::from_utf8_lossy(&raw).to_string();
    let status = text.split_whitespace().nth(1).and_then(|c| c.parse().ok()).unwrap_or(0);
    let body = text.split_once("\r\n\r\n").map(|(_, b)| b.to_string()).unwrap_or_default();
    Ok((status, body))
}

pub fn stdio_bridge() {
    let args: Vec<String> = std::env::args().collect();
    let arg = |k: &str| args.iter().position(|a| a == k).and_then(|i| args.get(i + 1)).cloned();
    let file_cfg = cfg_path_from_env().and_then(|p| fs::read_to_string(p).ok()).and_then(|s| parse_cfg(&s));
    let port = arg("--port").and_then(|p| p.parse().ok()).or(file_cfg.as_ref().map(|c| c.port)).unwrap_or(DEFAULT_PORT);
    let token = arg("--token").or(file_cfg.map(|c| c.token)).unwrap_or_default();
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let id = serde_json::from_str::<Value>(line).ok().and_then(|v| v.get("id").cloned());
        let reply = match post(port, &token, line) {
            Ok((200, body)) if !body.trim().is_empty() => Some(body.trim().to_string()),
            Ok((code, body)) if code >= 400 => id.map(|id| rpc_err(id, -32000, body.trim()).to_string()),
            Ok(_) => None,
            Err(_) => id.map(|id| rpc_err(id, -32000, "请先打开橡果，并在设置 → AI 读写里打开开关").to_string()),
        };
        if let Some(r) = reply {
            let _ = writeln!(out, "{r}");
            let _ = out.flush();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg(enabled: bool) -> AiCfg {
        AiCfg { enabled, token: "a".repeat(64), port: 47011 }
    }
    fn hdrs(host: &str, auth: &str, origin: Option<&str>) -> Vec<(String, String)> {
        let mut v = vec![("Host".to_string(), host.to_string()), ("Authorization".to_string(), auth.to_string())];
        if let Some(o) = origin {
            v.push(("Origin".to_string(), o.to_string()));
        }
        v
    }
    fn good() -> String {
        format!("Bearer {}", "a".repeat(64))
    }

    #[test]
    fn gate_accepts_only_local_authorized_posts() {
        let c = cfg(true);
        assert!(check_request("POST", "/mcp", &hdrs("127.0.0.1:47011", &good(), None), 10, 47011, &c).is_ok());
        assert!(check_request("POST", "/mcp", &hdrs("localhost:47011", &good(), None), 10, 47011, &c).is_ok());
        assert_eq!(check_request("GET", "/mcp", &hdrs("127.0.0.1:47011", &good(), None), 0, 47011, &c).unwrap_err().0, 405);
        assert_eq!(check_request("POST", "/x", &hdrs("127.0.0.1:47011", &good(), None), 0, 47011, &c).unwrap_err().0, 404);
        // DNS rebinding：Host 是别的域名
        assert_eq!(check_request("POST", "/mcp", &hdrs("evil.com:47011", &good(), None), 0, 47011, &c).unwrap_err().0, 403);
        // 浏览器页面
        assert_eq!(check_request("POST", "/mcp", &hdrs("127.0.0.1:47011", &good(), Some("https://x.com")), 0, 47011, &c).unwrap_err().0, 403);
        // 密钥不对 / 缺
        assert_eq!(check_request("POST", "/mcp", &hdrs("127.0.0.1:47011", "Bearer nope", None), 0, 47011, &c).unwrap_err().0, 401);
        assert_eq!(check_request("POST", "/mcp", &[("Host".into(), "127.0.0.1:47011".into())], 0, 47011, &c).unwrap_err().0, 401);
        // 开关关着
        assert_eq!(check_request("POST", "/mcp", &hdrs("127.0.0.1:47011", &good(), None), 0, 47011, &cfg(false)).unwrap_err().0, 403);
        // 太大
        assert_eq!(check_request("POST", "/mcp", &hdrs("127.0.0.1:47011", &good(), None), MAX_BODY + 1, 47011, &c).unwrap_err().0, 413);
    }

    #[test]
    fn rpc_dispatch() {
        let call = |tool: &str, _a: &Value| -> Result<Value, String> {
            match tool {
                "__list" => Ok(json!([{"name": "acorn_overview"}])),
                "acorn_overview" => Ok(json!({"今天": "2026-12-04"})),
                _ => Err("没有这个工具".into()),
            }
        };
        let seen = std::cell::RefCell::new(String::new());
        let init = |n: &str| *seen.borrow_mut() = n.to_string();
        let r = dispatch(&json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","clientInfo":{"name":"claude-code"}}}), "1.17.3", &call, &init).unwrap();
        assert_eq!(r["result"]["protocolVersion"], "2025-03-26");
        assert_eq!(r["result"]["serverInfo"]["name"], "acorn");
        assert_eq!(*seen.borrow(), "claude-code");
        let r = dispatch(&json!({"jsonrpc":"2.0","id":2,"method":"initialize","params":{"protocolVersion":"1999-01-01"}}), "x", &call, &init).unwrap();
        assert_eq!(r["result"]["protocolVersion"], "2025-06-18");
        assert!(dispatch(&json!({"jsonrpc":"2.0","method":"notifications/initialized"}), "x", &call, &init).is_none());
        let r = dispatch(&json!({"jsonrpc":"2.0","id":3,"method":"tools/list"}), "x", &call, &init).unwrap();
        assert_eq!(r["result"]["tools"][0]["name"], "acorn_overview");
        let r = dispatch(&json!({"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"acorn_overview","arguments":{}}}), "x", &call, &init).unwrap();
        assert!(r["result"]["content"][0]["text"].as_str().unwrap().contains("2026-12-04"));
        assert!(r["result"].get("isError").is_none());
        let r = dispatch(&json!({"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"nope"}}), "x", &call, &init).unwrap();
        assert_eq!(r["result"]["isError"], true);
        let r = dispatch(&json!({"jsonrpc":"2.0","id":6,"method":"resources/list"}), "x", &call, &init).unwrap();
        assert_eq!(r["error"]["code"], -32601);
        let r = dispatch(&json!([{"jsonrpc":"2.0","id":7,"method":"ping"}]), "x", &call, &init).unwrap();
        assert_eq!(r["error"]["code"], -32600);
    }

    #[test]
    fn token_and_cfg() {
        let t = new_token();
        assert_eq!(t.len(), 64);
        assert_ne!(t, new_token());
        let c = AiCfg { enabled: true, token: t.clone(), port: 47012 };
        let s = serde_json::to_string(&c).unwrap();
        assert_eq!(parse_cfg(&format!("\u{feff}{s}")), Some(c));
        assert_eq!(parse_cfg(r#"{"enabled":true,"token":"short","port":1}"#), None);
    }

    #[test]
    fn codex_section_is_replaced_not_duplicated() {
        let sec = codex_section("D:\\Program Files\\Acorn\\acorn.exe", 47011, "t");
        assert!(sec.contains("command = \"D:\\\\Program Files\\\\Acorn\\\\acorn.exe\""));
        let old = "model = \"o3\"\n\n[mcp_servers.acorn]\ncommand = \"old\"\nargs = []\n\n[mcp_servers.other]\ncommand = \"x\"\n";
        let new = replace_codex_section(old, &sec);
        assert_eq!(new.matches("[mcp_servers.acorn]").count(), 1);
        assert!(new.contains("[mcp_servers.other]") && new.contains("model = \"o3\""));
        assert!(!new.contains("\"old\""));
        assert_eq!(replace_codex_section("", &sec), sec);
    }

    #[test]
    fn claude_json_merge_keeps_everything_else() {
        let old = r#"{"numStartups": 3, "mcpServers": {"chrome": {"command": "x"}, "acorn": {"url": "old"}}, "zzz": true}"#;
        let new = merge_claude_json(old, "http://127.0.0.1:47011/mcp", "tok").unwrap();
        let v: Value = serde_json::from_str(&new).unwrap();
        assert_eq!(v["numStartups"], 3);
        assert_eq!(v["zzz"], true);
        assert_eq!(v["mcpServers"]["chrome"]["command"], "x");
        assert_eq!(v["mcpServers"]["acorn"]["type"], "http");
        assert_eq!(v["mcpServers"]["acorn"]["headers"]["Authorization"], "Bearer tok");
        // 键顺序不被打乱
        assert!(new.find("numStartups").unwrap() < new.find("mcpServers").unwrap());
        assert!(new.find("mcpServers").unwrap() < new.find("zzz").unwrap());
        assert!(merge_claude_json("不是 JSON", "u", "t").is_err());
        assert!(merge_claude_json("", "u", "t").unwrap().contains("acorn"));
    }

    #[test]
    fn bridge_reports_closed_app_as_rpc_error() {
        // 没有服务在听的端口：post 失败，桥要给带 id 的请求回一条 JSON-RPC 错误（这里只验 post 失败这一半）
        assert!(post(1, "t", "{}").is_err());
    }
}
