// 新界面里用到「账号 / 同步 / 存盘 / 更新」的地方，从这里拿。开发入口（v2.html）不提供，
// 那时这些入口只显示不可用，不会去碰真实账号。
import { createContext, useContext, useSyncExternalStore } from "react";
import type { Session } from "../../core/cloud";
import type { Account9 } from "./account9";
import type { Saver9 } from "./storage9";
import type { Sync9 } from "./sync9";

export type Panel9 = "settings" | "trash" | "feedback" | "login" | null;
export interface App9 {
  session(): Session | null;
  subscribeSession(fn: () => void): () => void;
  account: Account9;
  sync: Sync9;
  saver: Saver9;
  /** 打开设置 / 回收站 / 反馈 / 登录 */
  open(panel: Panel9, section?: string): void;
}
export const App9Context = createContext<App9 | null>(null);
export function useApp9() { return useContext(App9Context); }
export function useSession9(app: App9 | null) {
  return useSyncExternalStore(app ? app.subscribeSession : () => () => {}, () => app?.session() ?? null);
}
