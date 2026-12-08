// 设置 · AI 读写（只在电脑 App）。开关 + 连接 Claude / Codex + 最近的读写。
// 用户全程看不到连接密钥：点「连接」时橡果直接替你配好；配不了就把要粘贴的那段复制到剪贴板
import { useEffect, useState } from "react";
import { useAi } from "../core/aiBridge";
import { showToast } from "../core/store";

interface AiStatus { enabled: boolean; port: number; running: boolean; lastClient: { name: string; at: string } | null }

async function inv<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

function ago(iso: string): string {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} 小时前` : `${Math.round(h / 24)} 天前`;
}

function hm(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export default function AiAccessSettings() {
  const [st, setSt] = useState<AiStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const log = useAi((s) => s.log);

  const refresh = () => void inv<AiStatus>("ai_access_get").then(setSt).catch(() => {});
  useEffect(() => {
    refresh();
    let off: (() => void) | undefined;
    // 不在 Tauri 里（网页版、测试）时没有事件通道：只靠下面的定时刷新，不留未处理的异常
    void import("@tauri-apps/api/event")
      .then(({ listen }) => listen("ai:client", refresh))
      .then((u) => { off = u; })
      .catch(() => {});
    const t = setInterval(refresh, 30000);
    return () => { off?.(); clearInterval(t); };
  }, []);

  async function toggle() {
    if (!st) return;
    try {
      setSt(await inv<AiStatus>("ai_access_set", { enabled: !st.enabled }));
    } catch (e) {
      showToast(`没能${st.enabled ? "关闭" : "打开"}：${String(e)}`, false);
    }
  }

  async function connect(target: "claude" | "codex", renew = false) {
    setBusy(target);
    try {
      const r = await inv<{ done: boolean; snippet: string }>("ai_connect", { target, renew });
      const name = target === "claude" ? "Claude" : "Codex";
      if (r.done) {
        showToast(`已连接到 ${name}，重新打开 ${name} 后生效`, false);
      } else {
        await navigator.clipboard.writeText(r.snippet).catch(() => {});
        showToast(target === "claude" ? "已复制，在终端里粘贴运行即可" : "已复制，粘贴到 Codex 的设置文件 config.toml", false);
      }
    } catch (e) {
      showToast(`没能连接：${String(e)}`, false);
    } finally {
      setBusy(null);
      refresh();
    }
  }

  async function renewAll() {
    if (!window.confirm("换一把新的连接钥匙？已连接的 AI 需要重新连接。")) return;
    await connect("claude", true);
    await connect("codex");
  }

  const on = !!st?.enabled;
  const last = st?.lastClient ?? null;
  const row = (target: "claude" | "codex", name: string, logo: string) => {
    const connected = on && last?.name === name;
    return (
      <div className={`ai-conn${on ? "" : " off"}`}>
        <span className={`ai-logo ${target}`}>{logo}</span>
        <div>
          <div className="ai-conn-name">{name}</div>
          <div className="ai-conn-st">{connected ? <><i />已连接 · {ago(last!.at)}</> : "未连接"}</div>
        </div>
        <button type="button" className="btn" disabled={busy !== null} onClick={() => void connect(target)}>
          {busy === target ? "正在连接…" : connected ? "重新连接" : `连接 ${name}`}
        </button>
      </div>
    );
  };

  return (
    <>
      <div className="set-desc">允许电脑上的 AI 助手读取和整理你的任务。完成、放弃、删除前会先问你。</div>
      <div className="set-row">
        <div className="set-row-label">允许 AI 读写<span className="set-hint">关闭后，已连接的 AI 都无法读写</span></div>
        <div className="set-ctl">
          <button type="button" className={`set-switch${on ? " on" : ""}`} role="switch" aria-label="允许 AI 读写" aria-checked={on} disabled={!st} onClick={() => void toggle()} />
        </div>
      </div>
      {row("claude", "Claude", "C")}
      {row("codex", "Codex", "Cx")}
      {log.length > 0 && (
        <>
          <div className="ai-log-h">最近的读写</div>
          <div className="ai-log">
            {log.slice(0, 8).map((l, i) => <div key={i}><span>{hm(l.at)}</span>{l.client} {l.text}</div>)}
          </div>
        </>
      )}
      {on && <div className="ai-renew"><button type="button" onClick={() => void renewAll()}>重新连接全部</button>（怀疑有别的程序在连时用）</div>}
    </>
  );
}
