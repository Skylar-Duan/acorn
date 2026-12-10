// 2.0 桌面专属（C5 spec §2.7）：随手记浮窗的数据桥、全局快捷键、托盘「退出」前落盘。
// 托盘、单实例、开机自启在 Rust 侧，照旧。
import type { createStore9 } from "../store9";
import * as ops from "../../core/v9/ops";

type Store = ReturnType<typeof createStore9>;

/** 浮窗送来的一条：只写标题，没有项目也没有日期 → 进随手记。返回是否存下 */
export function captureFromQuickAdd(store: Store, title: string): boolean {
  const clean = title.trim();
  if (!clean) return false;
  const before = store.getState().data;
  const ok = store.getState().change((data, ctx) => ops.createTask(data, { title: clean }, ctx), "已添加到 随手记");
  return ok && store.getState().data !== before;
}

export async function initDesktop9(store: Store, flush: () => Promise<void>) {
  const { listen, emitTo } = await import("@tauri-apps/api/event");
  await listen<{ requestId?: string; title?: string }>("quickadd:submit", async e => {
    let saved = false;
    try { saved = captureFromQuickAdd(store, e.payload.title ?? ""); } catch { saved = false; }
    await emitTo("quickadd", "quickadd:result", { requestId: e.payload.requestId, saved }).catch(() => {});
  });
  // 1.x 浮窗还会来要补全候选；2.0 浮窗不用，回一个空的免得它等
  await listen("quickadd:pull", () => void emitTo("quickadd", "quickadd:context", {}).catch(() => {}));
  await listen("app:quit", async () => {
    await flush();
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("exit_app");
  });
  const { applyQuickAddShortcut } = await import("../../core/shortcutCtl");
  await applyQuickAddShortcut(store.getState().data.settings.quickAddShortcut || "Alt+Space");
}
