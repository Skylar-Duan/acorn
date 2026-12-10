// 2.0 正式入口：读账本（必要时转换）→ 新界面 → 落盘。
// 桌面与网页用电脑界面，安卓用手机界面——按构建目标定，不看窗口宽度（spec §2.1）。
import { createRoot } from "react-dom/client";
import { useState, useSyncExternalStore } from "react";
import { isDesktopShell, isMobile } from "../../core/platform";
import { initAiBridge9 } from "./aiBridge9";
import * as persist from "../../core/persist";
import { downloadTextFile } from "../../core/persist";
import { toJsonFile } from "../../core/transfer";
import { APP_VERSION } from "../../core/version";
import { Shell } from "../Shell";
import { MobileShell } from "../mobile/MobileShell";
import { createStore9, V2Store } from "../store9";
import { boot9, type Boot9 } from "./boot9";
import { createSaver9 } from "./storage9";
import { loadSession, type Session } from "../../core/cloud";
import { httpTransport } from "./cloud9";
import { createAccount9 } from "./account9";
import { App9Context, type App9, type Panel9 } from "./context9";
import { Panels9 } from "./Panels9";
import { applyTheme9 } from "./theme9";
import { checkUpdate9 } from "./update9";
import * as ops from "../../core/v9/ops";
import type { AppData9 } from "../../core/v9/model9";
import { createSync9, type Sync9 } from "./sync9";
import "../v2.css";
import "../c3.css";
import "./app9.css";

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="a9-screen"><div className="a9-card"><h2>{title}</h2>{children}</div></div>;
}

function Blocked({ result }: { result: Extract<Boot9, { kind: "blocked" }> }) {
  const exportCopy = () => downloadTextFile(`橡果-${new Date().toISOString().slice(0, 10)}.json`, toJsonFile(result.original, APP_VERSION));
  return <Notice title="暂时没能更新到新版">
    <p>原来的账本没有改动。</p>
    <div className="a9-actions">
      <button type="button" className="a9-primary" onClick={() => location.reload()}>重试</button>
      <button type="button" onClick={exportCopy}>导出一份</button>
    </div>
  </Notice>;
}

function Migrated({ onClose }: { onClose(): void }) {
  return <div className="a9-layer"><div className="a9-card" role="dialog" aria-label="已更新到新版">
    <h2>已更新到新版</h2>
    <p>数据已自动转换，转换前的副本在备份里</p>
    <div className="a9-actions"><button type="button" className="a9-primary" onClick={onClose}>知道了</button></div>
  </div></div>;
}

function App({ store, migrated, app, panels }: {
  store: ReturnType<typeof createStore9>; migrated: boolean; app: App9; panels: { subscribe(fn: () => void): () => void; get(): { panel: Panel9; section?: string } };
}) {
  const [card, setCard] = useState(migrated);
  const panel = useSyncExternalStore(panels.subscribe, panels.get);
  const View = isMobile ? MobileShell : Shell;
  return <V2Store.Provider value={store}><App9Context.Provider value={app}>
    <View />
    <Panels9 panel={panel.panel} section={panel.section} close={() => app.open(null)} />
    {card && <Migrated onClose={() => setCard(false)} />}
  </App9Context.Provider></V2Store.Provider>;
}

/** 回收站里放了 30 天以上的彻底删掉（同 1.x） */
export function purgeOldTrash(data: AppData9, now: Date): AppData9 {
  const cutoff = new Date(now.getTime() - 30 * 86400_000).toISOString();
  const roots = data.tasks.filter(t => t.deletedAt && t.deletedAt < cutoff && !(t.parentId && data.tasks.find(p => p.id === t.parentId)?.deletedAt));
  return roots.reduce((next, t) => ops.purge(next, t.id, { now: now.toISOString(), by: "me" }), data);
}

export async function mount9(root = createRoot(document.getElementById("root")!)) {
  applyTheme9();
  const result = await boot9({
    load: async () => {
      const got = await persist.loadData();
      return { data: got.readOnlyBook?.data ?? got.data, unreadable: got.unreadable };
    },
    snapshot: async () => {
      if (persist.inTauri) return persist.snapshotBackup("pre-v9");
      await persist.snapshotWebBackup();
      return null;
    },
    save: data => persist.saveData9(data),
    now: () => new Date(),
  });
  if (result.kind === "blocked") return root.render(<Blocked result={result} />);
  if (result.kind === "unreadable") {
    return root.render(<Notice title="账本打不开"><p>{result.error}</p>
      <div className="a9-actions"><button type="button" className="a9-primary" onClick={() => location.reload()}>重试</button></div>
    </Notice>);
  }
  let store: ReturnType<typeof createStore9>;
  const saver = createSaver9({
    save: data => persist.saveData9(data),
    dailyBackup: () => persist.ensureDailyBackup(),
    onError: () => store?.getState().notify("保存失败"),
    prefs: typeof localStorage === "undefined" ? undefined : localStorage,
  });
  let session: Session | null = await loadSession().catch(() => null);
  const sessionListeners = new Set<() => void>();
  let sync: Sync9 | undefined;
  let halted = false;
  const initial = purgeOldTrash(result.data, new Date());
  store = createStore9(initial, {
    load: () => null,
    save: data => { if (halted) return; saver.save(data); sync?.requestSync(); },
    loadPrefs: () => saver.loadPrefs({ dismissed: {} }),
    savePrefs: prefs => saver.savePrefs(prefs),
  });
  sync = createSync9({
    getData: () => store.getState().data,
    // 同步回来的整份：落盘但不再触发同步（否则会白推一轮）
    apply: data => { store.getState().replaceData(data, { persist: false }); if (!halted) saver.save(data); },
    transport: () => (session ? httpTransport(session) : null),
  });
  const setSession = (next: Session | null) => {
    session = next;
    sync?.reset();
    sessionListeners.forEach(fn => fn());
    if (next) void sync?.syncNow();
  };
  const account = createAccount9({
    getSession: () => session, setSession, sync,
    replaceData: data => { store.getState().replaceData(data, { persist: false }); saver.save(data); },
    halt: async () => { await saver.flush(); halted = true; sync?.stop(); },
  });
  // 登录过期（401）：断开登录态、提示重新登录，本机数据不动
  sync.state.subscribe((s, prev) => {
    if (s.phase === "expired" && prev.phase !== "expired") {
      void account.expire();
      store.getState().notify("登录已过期，请重新登录");
    }
  });
  let panel: { panel: Panel9; section?: string } = { panel: null };
  const panelListeners = new Set<() => void>();
  const app: App9 = {
    session: () => session,
    subscribeSession: fn => { sessionListeners.add(fn); return () => sessionListeners.delete(fn); },
    account, sync, saver,
    open: (next, section) => { panel = { panel: next, section }; panelListeners.forEach(fn => fn()); },
  };
  if (initial !== result.data || result.kind === "fresh") saver.save(initial);
  if (session) void sync.syncNow();
  // 本机 AI 读写只在电脑上（Rust 侧只在桌面编）
  if (isDesktopShell) {
    void initAiBridge9({ store, snapshot: () => persist.snapshotBackup("pre-ai") });
    void import("./desktop9").then(m => m.initDesktop9(store, () => saver.flush()));
  }
  window.setInterval(() => { if (session) void sync?.syncNow(); }, 5 * 60 * 1000);
  window.addEventListener("online", () => { if (session) void sync?.syncNow(); });
  // 查更新绝不挡启动；查不到不打扰
  window.setTimeout(() => void checkUpdate9({ quiet: true }), 3000);
  const flush = () => { void saver.flush(); };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  (window as unknown as { __acornFlush9?: () => Promise<void> }).__acornFlush9 = () => saver.flush();
  root.render(<App store={store} migrated={result.kind === "ready" && !!result.migrated} app={app}
    panels={{ subscribe: fn => { panelListeners.add(fn); return () => panelListeners.delete(fn); }, get: () => panel }} />);
  return { store, saver, sync, app };
}
