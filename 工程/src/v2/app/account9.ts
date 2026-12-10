// 2.0 账号动作（C5 spec §2.4、§2.6，规矩照 README「登出 / 卸载会留下什么」）。
//
//   · 只退出登录：断开登录态，本机数据一个字不动
//   · 退出登录并清空本机：先当场同步一轮，成功了才删；同步不上就不删、说清楚原因。没登录过的这条路不可达
//   · 从云端覆盖到这台设备：先留 pre-restore 备份，再拉云端原样；云端没有数据就中止，绝不拿空的盖本机
//   · 登录过期（401）走 expire：断开登录态，本机数据不动
import * as cloud from "../../core/cloud";
import * as persist from "../../core/persist";
import type { AppData9 } from "../../core/v9/model9";
import { httpTransport, pullOnly9, type Transport9 } from "./cloud9";
import type { Sync9 } from "./sync9";

export interface AccountDeps {
  getSession(): cloud.Session | null;
  setSession(next: cloud.Session | null): void;
  sync: Pick<Sync9, "syncNow" | "state">;
  replaceData(data: AppData9): void;
  /** 删本机前停掉所有会写盘的东西（防抖落盘、自动同步） */
  halt(): Promise<void>;
  transport?: (s: cloud.Session) => Transport9;
  io?: {
    saveSession: typeof cloud.saveSession;
    purge: () => Promise<unknown>;
    clearPrefs: () => void;
    snapshot: (prefix: string) => Promise<unknown>;
    webSnapshot: () => Promise<unknown>;
  };
}

const realIo = {
  saveSession: cloud.saveSession,
  purge: () => persist.purgeLocalFiles(),
  clearPrefs: () => persist.clearLocalPrefs(),
  snapshot: (prefix: string) => persist.snapshotBackup(prefix),
  webSnapshot: () => persist.snapshotWebBackup(),
};

export class AccountBlocked extends Error {}

export function createAccount9(deps: AccountDeps) {
  const io = deps.io ?? realIo;
  return {
    async signIn(session: cloud.Session) {
      await io.saveSession(session);
      deps.setSession(session);
    },
    /** 只退出登录，保留本机 */
    async signOut() {
      await io.saveSession(null);
      deps.setSession(null);
    },
    /** 令牌不认了：断开登录态，本机数据不动 */
    async expire() {
      await io.saveSession(null);
      deps.setSession(null);
    },
    /** 退出登录并清空本机。返回后界面负责重新加载 */
    async signOutAndWipe() {
      if (!deps.getSession()) throw new AccountBlocked("这台设备没有登录账号，数据从来没上过云，不能清空");
      await deps.sync.syncNow();
      const s = deps.sync.state.getState();
      if (s.phase !== "idle" || !s.lastAt) {
        throw new AccountBlocked(s.phase === "offline" ? "现在离线，本机的改动还没同步到云端，暂时不能清空"
          : s.phase === "expired" ? "登录已过期，请重新登录后再清空"
          : "本机的改动还没同步到云端，暂时不能清空" + (s.error ? `（${s.error}）` : ""));
      }
      await deps.halt();
      await io.purge();
      await io.saveSession(null);
      deps.setSession(null);
      io.clearPrefs();
    },
    /** 从云端覆盖到这台设备 */
    async restoreFromCloud() {
      const session = deps.getSession();
      if (!session) throw new AccountBlocked("请先登录");
      if (persist.inTauri) await io.snapshot("pre-restore");
      else await io.webSnapshot();
      const got = await pullOnly9((deps.transport ?? httpTransport)(session));
      if (!got.data) throw new AccountBlocked("云端还没有数据，没有覆盖");
      deps.replaceData(got.data);
      return got.data;
    },
    async deleteAccount() {
      const session = deps.getSession();
      if (!session) throw new AccountBlocked("请先登录");
      const out = await cloud.deleteAccount(session.token);
      await io.saveSession(null);
      deps.setSession(null);
      return out;
    },
  };
}
export type Account9 = ReturnType<typeof createAccount9>;
