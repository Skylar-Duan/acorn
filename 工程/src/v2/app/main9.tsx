// 2.0 正式入口：读账本（必要时转换）→ 新界面 → 落盘。
// 桌面与网页用电脑界面，安卓用手机界面——按构建目标定，不看窗口宽度（spec §2.1）。
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { isMobile } from "../../core/platform";
import * as persist from "../../core/persist";
import { downloadTextFile } from "../../core/persist";
import { toJsonFile } from "../../core/transfer";
import { APP_VERSION } from "../../core/version";
import { Shell } from "../Shell";
import { MobileShell } from "../mobile/MobileShell";
import { createStore9, V2Store } from "../store9";
import { boot9, type Boot9 } from "./boot9";
import { createSaver9 } from "./storage9";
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

function App({ store, migrated }: { store: ReturnType<typeof createStore9>; migrated: boolean }) {
  const [card, setCard] = useState(migrated);
  const View = isMobile ? MobileShell : Shell;
  return <V2Store.Provider value={store}>
    <View />
    {card && <Migrated onClose={() => setCard(false)} />}
  </V2Store.Provider>;
}

export async function mount9(root = createRoot(document.getElementById("root")!)) {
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
  store = createStore9(result.data, {
    load: () => null,
    save: data => saver.save(data),
    loadPrefs: () => saver.loadPrefs({ dismissed: {} }),
    savePrefs: prefs => saver.savePrefs(prefs),
  });
  // 新账本（本机原来没有）也落一次盘，免得下次启动又当成新设备
  if (result.kind === "fresh") saver.save(result.data);
  const flush = () => { void saver.flush(); };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  (window as unknown as { __acornFlush9?: () => Promise<void> }).__acornFlush9 = () => saver.flush();
  root.render(<App store={store} migrated={result.kind === "ready" && !!result.migrated} />);
  return { store, saver };
}
