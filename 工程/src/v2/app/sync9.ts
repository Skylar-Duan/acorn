// 2.0 同步调度（C5 spec §2.4）：什么时候同步、界面显示什么、同步途中又改了怎么办。
//
//   · 登录着才同步；改动后 3 秒同步一次，每 5 分钟拉一次，联网恢复时补一次
//   · 同一时刻只跑一轮；跑的时候又被叫，跑完再补一轮
//   · 同步途中用户又改了：把回来的那份和现在这份再合一次（各条按修改时间取新的），本机新改的不丢
//   · 401：登录过期，停下、提示重新登录，**本机数据一个字不动**
//   · 断网：显示「离线」，不算错误，恢复后自动补
//   · 状态文字只用术语表的：已同步 · 12:30 / 同步中 / 离线
import { createStore } from "zustand/vanilla";
import { ApiError } from "../../core/cloud";
import { mergeData9 } from "../../core/v9/merge9";
import type { AppData9 } from "../../core/v9/model9";
import { syncOnce9, type Transport9 } from "./cloud9";

export type SyncPhase9 = "off" | "idle" | "syncing" | "offline" | "error" | "expired";
export interface SyncState9 { phase: SyncPhase9; lastAt?: number; error?: string; rev?: number }

export interface Sync9Deps {
  getData(): AppData9;
  /** 同步回来的整份（已经和期间的新改动合过） */
  apply(data: AppData9): void;
  transport(): Transport9 | null;
  now?: () => Date;
  online?: () => boolean;
  debounceMs?: number;
}

const pad = (n: number) => String(n).padStart(2, "0");
export function syncText(s: SyncState9, at = s.lastAt): string {
  if (s.phase === "syncing") return "同步中";
  if (s.phase === "offline") return "离线";
  if (s.phase === "expired") return "登录已过期";
  if (s.phase === "error") return "同步失败";
  if (s.phase === "off") return "未登录";
  if (!at) return "已同步";
  const d = new Date(at);
  return `已同步 · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function createSync9(deps: Sync9Deps) {
  const now = deps.now ?? (() => new Date());
  const online = deps.online ?? (() => typeof navigator === "undefined" || navigator.onLine !== false);
  const state = createStore<SyncState9>(() => ({ phase: deps.transport() ? "idle" : "off" }));
  let running: Promise<void> | null = null;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  async function once(): Promise<void> {
    const transport = deps.transport();
    if (!transport) { state.setState({ phase: "off", error: undefined }); return; }
    if (state.getState().phase === "expired") return;
    if (!online()) { state.setState({ phase: "offline" }); return; }
    state.setState({ phase: "syncing", error: undefined });
    const sent = deps.getData();
    try {
      const out = await syncOnce9(transport, sent, () => now().toISOString());
      const current = deps.getData();
      // 同步期间本机又改了：回来的那份 + 现在这份再合一次，新改的按修改时间胜出
      const result = current === sent ? out.data : mergeData9(current, out.data, now().toISOString()).data;
      if (result !== current) deps.apply(result);
      if (current !== sent) again = true;
      state.setState({ phase: "idle", lastAt: now().getTime(), rev: out.rev });
    } catch (e) {
      if (e instanceof ApiError && e.needsLogin) state.setState({ phase: "expired", error: e.message });
      else if (!online() || e instanceof TypeError) state.setState({ phase: "offline" });
      else state.setState({ phase: "error", error: (e as Error)?.message ?? String(e) });
    }
  }

  function syncNow(): Promise<void> {
    if (running) { again = true; return running; }
    running = (async () => {
      do { again = false; await once(); } while (again && state.getState().phase === "idle");
    })().finally(() => { running = null; });
    return running;
  }

  return {
    state,
    syncNow,
    /** 本机改了：防抖后同步 */
    requestSync() {
      if (!deps.transport()) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; void syncNow(); }, deps.debounceMs ?? 3000);
    },
    /** 重新登录或退出登录之后 */
    reset() { state.setState({ phase: deps.transport() ? "idle" : "off", error: undefined }); },
    stop() { if (timer) clearTimeout(timer); timer = null; },
  };
}
export type Sync9 = ReturnType<typeof createSync9>;
