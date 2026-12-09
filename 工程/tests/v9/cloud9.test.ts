import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../src/core/cloud";
import { migrate, type AppData } from "../../src/core/model";
import { pack } from "../../src/core/transfer";
import { migrate8to9 } from "../../src/core/v9/migrate8to9";
import { newTask9, type AppData9 } from "../../src/core/v9/model9";
import { pullOnly9, syncOnce9, toCloudData9, type Transport9 } from "../../src/v2/app/cloud9";

const NOW = "2026-12-16T09:00:00.000Z";
const v8 = () => migrate(JSON.parse(readFileSync("tests/fixtures/v8-synthetic.json", "utf8"))) as AppData;
const v9 = () => migrate8to9(v8(), { now: NOW, projectize: "numbered" }).data;

/** 跟正式服务器一样：base_rev 不对回 409；schema 只升不降；旧 schema 想盖新库回 409 */
function fakeServer(initial: unknown = null, schema = 0) {
  const state = { rev: initial ? 1 : 0, data: initial as unknown, schema, pushes: 0, beforePush: undefined as undefined | (() => void) };
  const t: Transport9 = {
    pull: async () => ({ rev: state.rev, data: state.data }),
    push: async (base, env) => {
      state.beforePush?.();
      state.beforePush = undefined;
      const e = env as { schema: number };
      if (base !== state.rev) throw new ApiError(409, "conflict", "有更新");
      if (e.schema < state.schema) throw new ApiError(409, "schema", "旧版");
      state.pushes++;
      state.rev++;
      state.data = env;
      state.schema = Math.max(state.schema, e.schema);
      return { rev: state.rev };
    },
  };
  return { t, state };
}

describe("2.0 云同步", () => {
  it("云端空：直接推，报 schema 9", async () => {
    const { t, state } = fakeServer();
    const out = await syncOnce9(t, v9(), () => NOW);
    expect(out.rev).toBe(1);
    expect(state.schema).toBe(9);
    expect((state.data as { data: AppData9 }).data.version).toBe(9);
  });

  it("云端还是 v8（另一台没升级）：先转再合，同一件事不会多一份", async () => {
    const { t } = fakeServer(pack(v8(), "1.17.5"), 8);
    const local = v9();
    const out = await syncOnce9(t, local, () => NOW);
    expect(out.data.tasks.length).toBe(local.tasks.length);
    expect(new Set(out.data.tasks.map(x => x.id)).size).toBe(out.data.tasks.length);
  });

  it("云端 v8 多了一件：合进来", async () => {
    const remote = v8();
    remote.tasks.push({ ...remote.tasks[0], id: "only-remote", title: "只在另一台", subtasks: [], updatedAt: NOW } as AppData["tasks"][number]);
    const { t } = fakeServer(pack(remote, "1.17.5"), 8);
    const out = await syncOnce9(t, v9(), () => NOW);
    expect(out.data.tasks.some(x => x.title === "只在另一台")).toBe(true);
    expect(out.changed).toBe(true);
  });

  it("推的时候被抢先（409）：把对方那版合进来再推", async () => {
    const start = v9();
    const { t, state } = fakeServer(pack(start, "2.0.0"), 9);
    const other = { ...start, tasks: [...start.tasks, newTask9({ id: "from-other", title: "另一台刚加的", updatedAt: NOW })] };
    state.beforePush = () => { state.rev++; state.data = pack(other, "2.0.0"); };
    const mine = { ...start, tasks: [...start.tasks, newTask9({ id: "from-me", title: "我刚加的", updatedAt: NOW })] };
    const out = await syncOnce9(t, mine, () => NOW);
    const ids = out.data.tasks.map(x => x.id);
    expect(ids).toContain("from-other");
    expect(ids).toContain("from-me");
    expect(state.pushes).toBe(1);
    expect((state.data as { data: AppData9 }).data.tasks.map(x => x.id)).toContain("from-other");
  });

  it("推上去以后 1.x 再推会被服务器挡住", async () => {
    const { t } = fakeServer();
    await syncOnce9(t, v9(), () => NOW);
    await expect(t.push(1, pack(v8(), "1.17.5"))).rejects.toMatchObject({ status: 409 });
  });

  it("401 原样抛出，不改本机", async () => {
    const t: Transport9 = { pull: async () => { throw new ApiError(401, "auth", "请重新登录"); }, push: async () => ({ rev: 0 }) };
    await expect(syncOnce9(t, v9(), () => NOW)).rejects.toMatchObject({ needsLogin: true });
  });

  it("没开云同步的图片不上传，本机那份留着", () => {
    const data = v9();
    const img = { id: "img-1", dataUrl: "data:image/png;base64,AAAA", name: "a.png", addedAt: NOW };
    const withImg = { ...data, tasks: [{ ...data.tasks[0], images: [img] }, ...data.tasks.slice(1)], imageSync: { "img-1": { sync: false, updatedAt: NOW } } } as unknown as AppData9;
    const cloud = toCloudData9(withImg);
    expect(cloud.tasks[0].images).toEqual([]);
    expect(withImg.tasks[0].images).toHaveLength(1);
  });

  it("从云端覆盖：云端没有数据返回 null，有就原样转成 v9", async () => {
    expect((await pullOnly9(fakeServer().t, () => NOW)).data).toBeNull();
    const got = await pullOnly9(fakeServer(pack(v8(), "1.17.5"), 8).t, () => NOW);
    expect(got.data?.version).toBe(9);
    expect(got.data?.tasks.map(x => x.id).sort()).toEqual(v9().tasks.map(x => x.id).sort());
  });
});
