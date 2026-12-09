import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { migrate, type AppData } from "../../src/core/model";
import { boot9, type BootDeps } from "../../src/v2/app/boot9";
import { migrate8to9 } from "../../src/core/v9/migrate8to9";
import type { AppData9 } from "../../src/core/v9/model9";

const synthetic = () => migrate(JSON.parse(readFileSync("tests/fixtures/v8-synthetic.json", "utf8"))) as AppData;
const NOW = new Date("2026-12-16T09:00:00.000Z");

function deps(over: Partial<BootDeps> & { data?: AppData | AppData9 | null } = {}) {
  const saved: AppData9[] = [];
  const snaps: string[] = [];
  const d: BootDeps = {
    load: async () => ({ data: over.data === undefined ? synthetic() : over.data }),
    snapshot: async () => { snaps.push("pre-v9"); return "pre-v9-x.json"; },
    save: async data => { saved.push(data); },
    now: () => NOW,
    ...over,
  };
  return { d, saved, snaps };
}

describe("2.0 启动读账本", () => {
  it("v8：先快照、再转换、对账、写回", async () => {
    const { d, saved, snaps } = deps();
    const out = await boot9(d);
    expect(out.kind).toBe("ready");
    if (out.kind !== "ready") return;
    expect(snaps).toEqual(["pre-v9"]);
    expect(saved).toHaveLength(1);
    expect(saved[0].version).toBe(9);
    expect(out.migrated?.snapshot).toBe("pre-v9-x.json");
    expect(out.data.tasks.length).toBe(out.migrated?.report.counts.v9Tasks);
  });

  it("快照写不成：中止，不转换、不写回", async () => {
    const { d, saved } = deps({ snapshot: async () => { throw new Error("磁盘满"); } });
    const out = await boot9(d);
    expect(out).toMatchObject({ kind: "blocked", reason: "snapshot" });
    expect(saved).toHaveLength(0);
  });

  it("写回失败：报出来，原件留在结果里", async () => {
    const { d } = deps({ save: async () => { throw new Error("写不进去"); } });
    const out = await boot9(d);
    expect(out).toMatchObject({ kind: "blocked", reason: "save" });
    if (out.kind === "blocked") expect(out.original.version).toBe(8);
  });

  it("已经是 v9：不快照、不写回，原样进", async () => {
    const v9 = migrate8to9(synthetic(), { now: NOW.toISOString(), projectize: "numbered" }).data;
    const { d, saved, snaps } = deps({ data: v9 });
    const out = await boot9(d);
    expect(out.kind).toBe("ready");
    expect(snaps).toHaveLength(0);
    expect(saved).toHaveLength(0);
    if (out.kind === "ready") expect(out.data.tasks).toEqual(v9.tasks);
  });

  it("v9 里不认识的字段原样留着", async () => {
    const v9 = { ...migrate8to9(synthetic(), { now: NOW.toISOString(), projectize: "numbered" }).data, futureField: { a: 1 } };
    const out = await boot9(deps({ data: v9 }).d);
    if (out.kind === "ready") expect(out.data.futureField).toEqual({ a: 1 });
    else throw new Error(out.kind);
  });

  it("本机没有账本：新账本，不写快照", async () => {
    const { d, snaps } = deps({ data: null });
    const out = await boot9(d);
    expect(out.kind).toBe("fresh");
    expect(snaps).toHaveLength(0);
    if (out.kind === "fresh") expect(out.data.version).toBe(9);
  });

  it("空的 v8 账本也能转", async () => {
    const out = await boot9(deps({ data: migrate({ version: 8, tasks: [] }) }).d);
    expect(out.kind).toBe("ready");
  });

  it("文件损坏：不转换，交给找回数据", async () => {
    const { d, saved, snaps } = deps({ load: async () => ({ data: null, unreadable: true }) });
    expect((await boot9(d)).kind).toBe("unreadable");
    expect(saved).toHaveLength(0);
    expect(snaps).toHaveLength(0);
  });

  it("读的时候抛错：同样按读不出来处理", async () => {
    const out = await boot9(deps({ load: async () => { throw new Error("打不开"); } }).d);
    expect(out).toMatchObject({ kind: "unreadable", error: "打不开" });
  });

  it("两台设备不同时刻转换同一份 v8：任务、项目、动态的 id 完全一样", async () => {
    const a = await boot9(deps({ now: () => new Date("2026-12-16T09:00:00Z") }).d);
    const b = await boot9(deps({ now: () => new Date("2026-12-17T21:30:00Z") }).d);
    if (a.kind !== "ready" || b.kind !== "ready") throw new Error("没转成");
    const ids = (x: AppData9) => ({
      tasks: x.tasks.map(t => t.id).sort(),
      projects: x.projects.map(p => p.id).sort(),
      people: x.people.map(p => p.id).sort(),
      entries: x.tasks.flatMap(t => (t.timeline ?? []).map(e => e.id)).sort(),
    });
    expect(ids(a.data)).toEqual(ids(b.data));
  });

  it("同一时刻转两次逐字节相同", async () => {
    const a = await boot9(deps().d);
    const b = await boot9(deps().d);
    if (a.kind !== "ready" || b.kind !== "ready") throw new Error("没转成");
    expect(JSON.stringify(a.data)).toBe(JSON.stringify(b.data));
  });
});
