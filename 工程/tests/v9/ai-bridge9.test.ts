import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INSTRUCTIONS_9 } from "../../src/core/v9/aiTools9";
import { defaultData9, newTask9 } from "../../src/core/v9/model9";
import { aiLog9, createAiRunner9, personFor, TOOLS_9 } from "../../src/v2/app/aiBridge9";
import { createStore9 } from "../../src/v2/store9";

const NOW = new Date("2026-12-16T09:00:00.000Z");
function setup(snapshot = async () => "pre-ai") {
  const data = { ...defaultData9(NOW.toISOString()), tasks: [newTask9({ id: "t1", title: "写周报", projectId: "project:personal", updatedAt: NOW.toISOString() })] };
  const store = createStore9(data, { load: () => null, save: () => {} }, () => NOW);
  let snaps = 0;
  const run = createAiRunner9({ store, snapshot: async () => { snaps++; return snapshot(); }, now: () => NOW });
  return { store, run, snaps: () => snaps };
}

describe("2.0 本机 AI 读写", () => {
  it("Rust 里的说明和 INSTRUCTIONS_9 逐字一致", () => {
    expect(readFileSync("src-tauri/src/ai_access.rs", "utf8")).toContain(`const INSTRUCTIONS: &str = "${INSTRUCTIONS_9}";`);
  });

  it("工具清单：每个都有名字、说明和参数格式", async () => {
    const { run } = setup();
    const out = await run("__list");
    expect(out.data).toBe(TOOLS_9);
    for (const tool of TOOLS_9) expect(tool.description && tool.inputSchema).toBeTruthy();
    expect(TOOLS_9.map(t => t.name)).toEqual(expect.arrayContaining(["acorn_overview", "acorn_create_tasks", "acorn_add_comment", "acorn_propose_changes"]));
  });

  it("新建任务：第一次写入前留备份，一次调用一步撤销", async () => {
    const { store, run, snaps } = setup();
    const out = await run("acorn_create_tasks", { tasks: [{ title: "A" }, { title: "B" }] }, "Claude");
    expect(out.error).toBeUndefined();
    expect(snaps()).toBe(1);
    expect(store.getState().data.tasks.map(t => t.title)).toEqual(["写周报", "A", "B"]);
    expect(store.getState().toast).toMatchObject({ text: "Claude 改了 2 件任务", undo: true });
    expect(store.getState().data.tasks.find(t => t.title === "A")?.createdBy ?? "ai:claude").toBe("ai:claude");
    store.getState().undo();
    expect(store.getState().data.tasks.map(t => t.title)).toEqual(["写周报"]);
    await run("acorn_create_tasks", { tasks: [{ title: "C" }] }, "Claude");
    expect(snaps()).toBe(1);
  });

  it("备份留不成：拒写，账本不动", async () => {
    const { store, run } = setup(async () => { throw new Error("磁盘满"); });
    const out = await run("acorn_create_tasks", { tasks: [{ title: "A" }] }, "Claude");
    expect(out.error).toContain("备份");
    expect(store.getState().data.tasks).toHaveLength(1);
  });

  it("读不改账本、不留备份，记一笔", async () => {
    const { store, run, snaps } = setup();
    const before = store.getState().data;
    const out = await run("acorn_overview", {}, "Codex");
    expect(out.data).toMatchObject({ today: "2026-12-16" });
    expect(store.getState().data).toBe(before);
    expect(snaps()).toBe(0);
    expect(aiLog9.getState().log[0]).toMatchObject({ client: "Codex", text: "读取了账本概况" });
  });

  it("完成任务只生成提议，进需要处理，不直接改", async () => {
    const { store, run } = setup();
    const out = await run("acorn_propose_changes", { summary: "收尾", changes: [{ op: "complete", id: "t1", reason: "已发" }] }, "Claude");
    expect(out.data).toMatchObject({ status: "待确认" });
    expect(store.getState().data.tasks[0].status).toBe("todo");
    expect(store.getState().data.proposals?.[0]).toMatchObject({ by: "ai:claude", status: "待确认" });
  });

  it("参数不对：回人话错误，账本不动", async () => {
    const { store, run } = setup();
    const out = await run("acorn_update_tasks", { updates: [{ id: "t1", title: "偷偷改名" }] }, "Claude");
    expect(out.error).toBe("这项改动需要先提交确认");
    expect(store.getState().data.tasks[0].title).toBe("写周报");
  });

  it("客户端名对上内置人员；陌生 AI 用 ai:名字", () => {
    const data = defaultData9(NOW.toISOString());
    expect(personFor("Claude", data)).toBe("ai:claude");
    expect(personFor("codex", data)).toBe("ai:codex");
    expect(personFor("Gemini", data)).toBe("ai:gemini");
  });
});
