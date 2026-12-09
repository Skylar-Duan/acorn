// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // AI 读写的 stdio 桥（Codex 等只认 stdio 的客户端用）：必须在进 tauri::Builder 之前分走，
    // 否则单实例插件会把参数转给已开的橡果、自己当场退出
    #[cfg(desktop)]
    if std::env::args().any(|a| a == "--mcp-stdio") {
        acorn_lib::ai_access::stdio_bridge();
        return;
    }
    acorn_lib::run()
}
