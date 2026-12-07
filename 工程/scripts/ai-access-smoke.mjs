#!/usr/bin/env node
// AI 读写冒烟：对正在运行、开关已开的橡果走一遍本机连接。
//
//   node scripts/ai-access-smoke.mjs            # 只读：initialize → tools/list → overview → today → 一次故意不合法的写入（不会写进账本）
//   node scripts/ai-access-smoke.mjs --write    # 另外真的建一条「AI 读写自检」再提议删除它（会弹确认卡片）——只在开发数据或用户同意时用
//
// 端口和密钥从 %APPDATA%\com.cdpandas.acorn\ai-access.json 读（也可用 --port / --token 指定）。
import { readFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
let cfg = {};
try {
  cfg = JSON.parse(readFileSync(join(process.env.APPDATA ?? "", "com.cdpandas.acorn", "ai-access.json"), "utf8").replace(/^﻿/, ""));
} catch { /* 用参数 */ }
const port = Number(opt("--port") ?? cfg.port ?? 47011);
const token = opt("--token") ?? cfg.token;
const url = `http://127.0.0.1:${port}/mcp`;
let id = 0;

async function rpc(method, params) {
  const body = { jsonrpc: "2.0", id: ++id, method, ...(params ? { params } : {}) };
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} → HTTP ${r.status}：${text}`);
  return JSON.parse(text);
}
const call = async (name, a = {}) => {
  const r = await rpc("tools/call", { name, arguments: a });
  const t = r.result?.content?.[0]?.text ?? "";
  return { isError: !!r.result?.isError, text: t, data: r.result?.isError ? null : JSON.parse(t) };
};
const step = (n, ok, info = "") => console.log(`${ok ? "✓" : "✗"} ${n}${info ? " · " + info : ""}`);

try {
  // 门：错密钥必须被拒
  const bad = await fetch(url, { method: "POST", headers: { Authorization: "Bearer wrong", "Content-Type": "application/json" }, body: "{}" });
  step("错密钥被拒", bad.status === 401, `HTTP ${bad.status}`);
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "acorn-smoke" }, capabilities: {} });
  step("initialize", init.result?.serverInfo?.name === "acorn", `橡果 ${init.result?.serverInfo?.version}`);
  const list = await rpc("tools/list");
  step("tools/list", (list.result?.tools ?? []).length === 9, `${list.result?.tools?.length} 个工具`);
  const ov = await call("acorn_overview");
  step("acorn_overview", !ov.isError, ov.data ? `待办 ${ov.data.counts["待办"]} · 清单 ${ov.data.lists.length}` : ov.text);
  const td = await call("acorn_today");
  step("acorn_today", !td.isError, td.data ? `逾期 ${td.data.overdue.length} · 今天 ${td.data.todays.length}` : td.text);
  const lt = await call("acorn_list_tasks", { limit: 3 });
  step("acorn_list_tasks", !lt.isError && !lt.text.includes("base64"), lt.data ? `共 ${lt.data.total}，取 3` : lt.text);
  const badWrite = await call("acorn_create_tasks", { tasks: [{ title: "不该写进去", list: "这个清单不存在-冒烟" }] });
  step("不合法的写入整批拒绝", badWrite.isError && badWrite.text.includes("整批没有写入"));
  if (args.includes("--write")) {
    const c = await call("acorn_create_tasks", { tasks: [{ title: "AI 读写自检（可删）" }] });
    step("acorn_create_tasks", !c.isError, c.text.slice(0, 80));
    const tid = c.data?.created?.[0]?.id;
    const p = await call("acorn_propose_changes", { summary: "删除自检任务", changes: [{ op: "delete", id: tid, reason: "冒烟测试建的" }] });
    step("acorn_propose_changes", !p.isError, p.data?.proposalId);
  }
} catch (e) {
  console.error("✗", e.message);
  process.exitCode = 1;
}
