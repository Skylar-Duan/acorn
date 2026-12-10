import { describe, expect, it } from "vitest";
import { createStore } from "zustand/vanilla";
import { pack } from "../../src/core/transfer";
import { defaultData9, newTask9, type AppData9 } from "../../src/core/v9/model9";
import { AccountBlocked, createAccount9 } from "../../src/v2/app/account9";
import type { SyncState9 } from "../../src/v2/app/sync9";

const session = { token: "t", email: "a@b.c" } as never;
function setup(opts: { phase?: SyncState9["phase"]; remote?: AppData9 | null; signedIn?: boolean } = {}) {
  const calls: string[] = [];
  let current: unknown = opts.signedIn === false ? null : session;
  const state = createStore<SyncState9>(() => ({ phase: "idle" }));
  let replaced: AppData9 | undefined;
  const account = createAccount9({
    getSession: () => current as never,
    setSession: s => { current = s; calls.push(s ? "session:on" : "session:off"); },
    sync: { state, syncNow: async () => { calls.push("sync"); state.setState(opts.phase === undefined ? { phase: "idle", lastAt: 1 } : { phase: opts.phase }); } },
    replaceData: d => { replaced = d; calls.push("replace"); },
    halt: async () => { calls.push("halt"); },
    transport: () => ({ pull: async () => ({ rev: 3, data: opts.remote ? pack(opts.remote, "2.0.0") : null }), push: async () => ({ rev: 4 }) }),
    io: {
      saveSession: async s => { calls.push(s ? "save:on" : "save:off"); },
      purge: async () => { calls.push("purge"); },
      clearPrefs: () => { calls.push("prefs"); },
      snapshot: async p => { calls.push("snap:" + p); },
      webSnapshot: async () => { calls.push("snap:web"); },
    },
  });
  return { account, calls, replaced: () => replaced };
}

describe("2.0 账号动作", () => {
  it("只退出登录：不碰本机数据", async () => {
    const { account, calls } = setup();
    await account.signOut();
    expect(calls).toEqual(["save:off", "session:off"]);
  });

  it("清空本机：先同步成功，再停写、删、断开、清偏好，顺序不能乱", async () => {
    const { account, calls } = setup();
    await account.signOutAndWipe();
    expect(calls).toEqual(["sync", "halt", "purge", "save:off", "session:off", "prefs"]);
  });

  it("同步不上（离线 / 过期 / 失败）：不删，说清楚原因", async () => {
    for (const phase of ["offline", "expired", "error"] as const) {
      const { account, calls } = setup({ phase });
      await expect(account.signOutAndWipe()).rejects.toBeInstanceOf(AccountBlocked);
      expect(calls).not.toContain("purge");
    }
  });

  it("没登录过：清空这条路不可达", async () => {
    const { account, calls } = setup({ signedIn: false });
    await expect(account.signOutAndWipe()).rejects.toThrow("从来没上过云");
    expect(calls).toEqual([]);
  });

  it("从云端覆盖：先留备份，再换成云端原样", async () => {
    const remote = { ...defaultData9("2026-12-16T00:00:00Z"), tasks: [newTask9({ id: "r", title: "云端的" })] };
    const { account, calls, replaced } = setup({ remote });
    await account.restoreFromCloud();
    expect(calls[0]).toMatch(/^snap:/);
    expect(calls).toContain("replace");
    expect(replaced()?.tasks.map(t => t.id)).toEqual(["r"]);
  });

  it("云端没有数据：中止，绝不拿空的盖本机", async () => {
    const { account, calls } = setup({ remote: null });
    await expect(account.restoreFromCloud()).rejects.toThrow("云端还没有数据");
    expect(calls).not.toContain("replace");
  });
});
