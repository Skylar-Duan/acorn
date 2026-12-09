import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../src/core/cloud";
import { migrate, type AppData } from "../../src/core/model";
import { pack } from "../../src/core/transfer";
import { migrate8to9 } from "../../src/core/v9/migrate8to9";
import { newTask9, type AppData9 } from "../../src/core/v9/model9";
import type { Transport9 } from "../../src/v2/app/cloud9";
import { createSync9, syncText } from "../../src/v2/app/sync9";

const NOW = "2026-12-16T09:00:00.000Z";
const base = () => migrate8to9(migrate(JSON.parse(readFileSync("tests/fixtures/v8-synthetic.json", "utf8"))) as AppData, { now: NOW, projectize: "numbered" }).data;

function server(initial: AppData9 | null = null) {
  const s = { rev: initial ? 1 : 0, data: initial ? pack(initial, "2.0.0") as unknown : null, hold: undefined as undefined | Promise<void> };
  const t: Transport9 = {
    pull: async () => { await s.hold; return { rev: s.rev, data: s.data }; },
    push: async (b, env) => { if (b !== s.rev) throw new ApiError(409, "c", "c"); s.rev++; s.data = env; return { rev: s.rev }; },
  };
  return { s, t };
}

describe("2.0 同步调度", () => {
  it("没登录：不同步，显示未登录", async () => {
    let data = base();
    const sync = createSync9({ getData: () => data, apply: d => { data = d; }, transport: () => null });
    await sync.syncNow();
    expect(sync.state.getState().phase).toBe("off");
  });

  it("同步成功：状态变已同步 · 时刻", async () => {
    let data = base();
    const { t } = server();
    const sync = createSync9({ getData: () => data, apply: d => { data = d; }, transport: () => t, now: () => new Date(2026, 11, 16, 12, 30) });
    await sync.syncNow();
    expect(syncText(sync.state.getState())).toBe("已同步 · 12:30");
  });

  it("同步途中本机又改了：新改的不丢，并且补推一轮", async () => {
    let data = base();
    const { s, t } = server(base());
    let release!: () => void;
    s.hold = new Promise(r => { release = r; });
    const sync = createSync9({ getData: () => data, apply: d => { data = d; }, transport: () => t });
    const running = sync.syncNow();
    data = { ...data, tasks: [...data.tasks, newTask9({ id: "typed-during-sync", title: "同步时刚记的", updatedAt: "2026-12-16T09:05:00.000Z" })] };
    release();
    s.hold = undefined;
    await running;
    expect(data.tasks.some(x => x.id === "typed-during-sync")).toBe(true);
    expect((s.data as { data: AppData9 }).data.tasks.some(x => x.id === "typed-during-sync")).toBe(true);
  });

  it("登录过期：停下，本机数据不动", async () => {
    const data = base();
    let applied = false;
    const t: Transport9 = { pull: async () => { throw new ApiError(401, "a", "请重新登录"); }, push: async () => ({ rev: 0 }) };
    const sync = createSync9({ getData: () => data, apply: () => { applied = true; }, transport: () => t });
    await sync.syncNow();
    expect(sync.state.getState().phase).toBe("expired");
    expect(applied).toBe(false);
    await sync.syncNow();
    expect(sync.state.getState().phase).toBe("expired");
  });

  it("断网：显示离线，不算错误", async () => {
    const data = base();
    const sync = createSync9({ getData: () => data, apply: () => {}, transport: () => server().t, online: () => false });
    await sync.syncNow();
    expect(syncText(sync.state.getState())).toBe("离线");
  });

  it("同时叫两次只跑一轮，跑完补一轮", async () => {
    let data = base();
    let pulls = 0;
    const { t } = server();
    const counted: Transport9 = { pull: async () => { pulls++; return t.pull(); }, push: t.push };
    const sync = createSync9({ getData: () => data, apply: d => { data = d; }, transport: () => counted });
    await Promise.all([sync.syncNow(), sync.syncNow()]);
    expect(pulls).toBe(2);
  });
});
