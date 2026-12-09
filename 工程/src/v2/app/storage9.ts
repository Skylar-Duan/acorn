// 2.0 账本的落盘器：store9 每改一次就交一份过来，这里防抖 400 毫秒再写（同 1.x）。
//
//   · 写入串行：上一次还没写完，下一份排队，永远只排最新的一份
//   · 写失败：最新那份留着不丢，报给界面（常驻「保存失败 · 重试」），重试或下一次改动时再写
//   · 本次启动第一次写成之后做一次每日备份（滚动 30 份，Rust 侧管）
//   · flush()：退出、切后台前把待写的立刻写掉
//
// 界面偏好（日历看法、项目看法、稍后处理的记录）只跟这台设备走，存 localStorage，
// 名字以 `acorn-` 开头，「清空本机」照这个前缀一起清掉。
import type { AppData9 } from "../../core/v9/model9";

export const PREFS_KEY = "acorn-v2-prefs";

export interface Saver9Deps {
  save(data: AppData9): Promise<void>;
  dailyBackup(): Promise<unknown>;
  onError(error: unknown): void;
  onSaved?(): void;
  prefs?: Pick<Storage, "getItem" | "setItem">;
  delay?: number;
}

export function createSaver9(deps: Saver9Deps) {
  const delay = deps.delay ?? 400;
  let pending: AppData9 | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inflight: Promise<void> | null = null;
  let backedUp = false;
  let failed = false;

  async function writeOnce(): Promise<void> {
    while (pending) {
      const data = pending;
      pending = null;
      try {
        await deps.save(data);
        if (failed) failed = false;
        deps.onSaved?.();
        if (!backedUp) {
          backedUp = true;
          await deps.dailyBackup().catch(() => undefined);
        }
      } catch (e) {
        // 没写进去：如果这期间没有更新的一份，就把这份放回去，下次接着写
        if (!pending) pending = data;
        failed = true;
        deps.onError(e);
        return;
      }
    }
  }

  function run(): Promise<void> {
    if (!inflight) inflight = writeOnce().finally(() => { inflight = null; });
    else inflight = inflight.then(() => (pending ? writeOnce() : undefined));
    return inflight;
  }

  function readPrefs<T>(fallback: T): T {
    try {
      return { ...fallback, ...(JSON.parse(deps.prefs?.getItem(PREFS_KEY) ?? "null") ?? {}) };
    } catch {
      return fallback;
    }
  }

  return {
    load: () => null,
    save(data: AppData9) {
      pending = data;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; void run(); }, delay);
    },
    async flush() {
      if (timer) { clearTimeout(timer); timer = null; }
      if (pending || inflight) await run();
    },
    /** 「重试」按钮：立即再写一次待写的那份 */
    retry: () => run(),
    get failed() { return failed; },
    get dirty() { return !!pending || !!timer || !!inflight; },
    loadPrefs<T>(fallback: T): T { return readPrefs(fallback); },
    savePrefs(prefs: unknown) {
      try { deps.prefs?.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* 偏好存不下不影响账本 */ }
    },
  };
}
export type Saver9 = ReturnType<typeof createSaver9>;
