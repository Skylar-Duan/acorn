// AI 读写执行层（core/aiBridge.ts）：spec _work/261204-A期-AI读写-执行spec.md §6 列的那些情况
import { beforeEach, describe, expect, it, vi } from "vitest";

const snap = vi.hoisted(() => ({ fail: false, calls: 0 }));
vi.mock("../src/core/persist", async (orig) => {
  const real = await orig<typeof import("../src/core/persist")>();
  return {
    ...real,
    snapshotBackup: vi.fn(async (prefix: string) => {
      snap.calls++;
      if (snap.fail) throw new Error("磁盘只读");
      return `${prefix}-x.json`;
    }),
  };
});

import { appStore, clearUndo, undo } from "../src/core/store";
import { defaultData, newTask, type AppData } from "../src/core/model";
import { _resetAiSnapshot, aiStore, applyProposal, rejectProposal, runTool, TOOLS } from "../src/core/aiBridge";

function load(extra: Partial<AppData> = {}) {
  const d = defaultData();
  const work = { id: "L1", name: "工作", color: "moss", order: 0, updatedAt: "2026-12-01T00:00:00Z" };
  const t1 = { ...newTask({ title: "写周报", listId: "L1", due: "2026-12-01" }), id: "T1" };
  const t2 = { ...newTask({ title: "读书", notes: "x".repeat(800) }), id: "T2", images: [{ id: "img1", data: "data:image/png;base64,AAAA" } as never] };
  const t3 = { ...newTask({ title: "旧事" }), id: "T3", done: true, doneAt: "2026-11-01T00:00:00Z" };
  const data = { ...d, lists: [work], tasks: [t1, t2, t3], ...extra } as AppData;
  appStore.setState({ data, loaded: true, wiped: false, rescue: null, undoDepth: 0 });
  return data;
}

beforeEach(() => {
  snap.fail = false;
  snap.calls = 0;
  _resetAiSnapshot();
  aiStore.setState({ proposals: [], log: [] });
  clearUndo();
  load();
});

describe("读", () => {
  it("工具清单齐全，没加载完时拒绝", async () => {
    const list = await runTool("__list");
    expect((list.data as typeof TOOLS).map((t) => t.name)).toEqual([
      "acorn_overview", "acorn_list_tasks", "acorn_get_task", "acorn_today",
      "acorn_create_tasks", "acorn_update_tasks", "acorn_add_subtasks", "acorn_propose_changes", "acorn_proposal_status",
    ]);
    appStore.setState({ loaded: false });
    expect((await runTool("acorn_overview")).error).toContain("还在加载");
  });

  it("概况：件数、清单、收件箱", async () => {
    const o = (await runTool("acorn_overview")).data as { counts: Record<string, number>; lists: { name: string; 待办数: number }[]; inbox: number };
    expect(o.counts).toMatchObject({ 待办: 2, 已完成: 1 });
    expect(o.lists).toEqual([{ id: "L1", name: "工作", 待办数: 1 }]);
    expect(o.inbox).toBe(1);
  });

  it("列表默认只列待办；不返回图片数据；长备注截断、get_task 不截断", async () => {
    const r = (await runTool("acorn_list_tasks")).data as { total: number; tasks: Record<string, unknown>[] };
    expect(r.total).toBe(2);
    const reading = r.tasks.find((t) => t.id === "T2")!;
    expect(reading.images).toBe(1);
    expect(JSON.stringify(r)).not.toContain("base64");
    expect(String(reading.notes)).toContain("已截断");
    const full = (await runTool("acorn_get_task", { id: "T2" })).data as { notes: string };
    expect(full.notes.length).toBe(800);
    const byList = (await runTool("acorn_list_tasks", { list: "工作" })).data as { total: number };
    expect(byList.total).toBe(1);
    expect((await runTool("acorn_list_tasks", { list: "没有的" })).error).toContain("现有清单：工作");
  });
});

describe("直接写：一次调用 = 撤销一步", () => {
  it("新建：清单按名字找，子任务一起建；整批只压一格撤销栈", async () => {
    const r = await runTool("acorn_create_tasks", {
      tasks: [
        { title: "整理报销", list: "工作", priority: "高", due: "2026-12-10", dueTime: "09:30", subtasks: [{ title: "找发票" }] },
        { title: "买菜" },
      ],
    }, "Claude");
    expect(r.error).toBeUndefined();
    const d = appStore.getState().data;
    const t = d.tasks.find((x) => x.title === "整理报销")!;
    expect(t).toMatchObject({ listId: "L1", priority: 3, due: "2026-12-10", dueTime: "09:30" });
    expect(t.reminder).toBe("2026-12-10T09:30");
    expect(t.subtasks.map((s) => s.title)).toEqual(["找发票"]);
    expect(appStore.getState().undoDepth).toBe(1);
    expect(appStore.getState().ui.toast?.msg).toBe("Claude 新建了 2 件任务");
    undo();
    expect(appStore.getState().data.tasks.some((x) => x.title === "整理报销" || x.title === "买菜")).toBe(false);
    expect(snap.calls).toBe(1);
  });

  it("任何一条不合法，整批不写", async () => {
    const before = appStore.getState().data;
    const r = await runTool("acorn_create_tasks", { tasks: [{ title: "好的" }, { title: "坏的", list: "不存在" }, { title: "钟点", dueTime: "09:00" }] });
    expect(r.error).toContain("整批没有写入");
    expect(r.error).toContain("第 2 件");
    expect(r.error).toContain("第 3 件");
    expect(appStore.getState().data).toBe(before);
  });

  it("改日期不算顺延；追加备注带署名；不许改标题；已完成的不能改", async () => {
    const r = await runTool("acorn_update_tasks", { updates: [{ id: "T1", due: "2026-12-20", appendNote: "推到月底，等发票" }, { id: "T2", priority: "中" }] }, "Claude");
    expect(r.error).toBeUndefined();
    const t1 = appStore.getState().data.tasks.find((x) => x.id === "T1")!;
    expect(t1.due).toBe("2026-12-20");
    expect(t1.postponeCount).toBe(0);
    expect(t1.notes).toMatch(/— Claude · \d\d-\d\d \d\d:\d\d：推到月底，等发票$/);
    expect(appStore.getState().undoDepth).toBe(1);
    expect((await runTool("acorn_update_tasks", { updates: [{ id: "T1", title: "改名" }] })).error).toContain("不能改「title」");
    expect((await runTool("acorn_update_tasks", { updates: [{ id: "T3", due: "2026-12-20" }] })).error).toContain("已完成");
  });

  it("不认识的字段原样保留（约定第八节）", async () => {
    const data = appStore.getState().data;
    appStore.setState({ data: { ...data, tasks: data.tasks.map((t) => (t.id === "T1" ? { ...t, futureField: { a: 1 } } as never : t)) } });
    await runTool("acorn_update_tasks", { updates: [{ id: "T1", priority: "低" }] });
    const t1 = appStore.getState().data.tasks.find((x) => x.id === "T1") as unknown as Record<string, unknown>;
    expect(t1.futureField).toEqual({ a: 1 });
    expect(t1.priority).toBe(1);
  });

  it("快照存不下来就拒写", async () => {
    snap.fail = true;
    const before = appStore.getState().data;
    const r = await runTool("acorn_create_tasks", { tasks: [{ title: "x" }] });
    expect(r.error).toContain("没能存下账本快照");
    expect(appStore.getState().data).toBe(before);
  });

  it("加子任务", async () => {
    const r = await runTool("acorn_add_subtasks", { items: [{ taskId: "T1", title: "列提纲" }, { taskId: "T1", title: "发出去", due: "2026-12-05" }] });
    expect(r.error).toBeUndefined();
    expect(appStore.getState().data.tasks.find((x) => x.id === "T1")!.subtasks.map((s) => s.title)).toEqual(["列提纲", "发出去"]);
    expect(appStore.getState().undoDepth).toBe(1);
  });
});

describe("需用户确认", () => {
  it("提议进队列；同意所选只做勾了的，一步撤销；中途被删的跳过", async () => {
    const r = await runTool("acorn_propose_changes", {
      summary: "清理过期的",
      changes: [
        { op: "drop", id: "T2", reason: "很久没动" },
        { op: "retitle", id: "T1", value: "写本周周报" },
        { op: "create_list", value: "家务", ids: ["T2"] },
        { op: "complete", id: "T1" },
      ],
    }, "Claude");
    const { proposalId } = r.data as { proposalId: string };
    expect((await runTool("acorn_proposal_status", { proposalId })).data).toMatchObject({ status: "待确认" });
    expect(appStore.getState().data.tasks.find((x) => x.id === "T2")!.droppedAt).toBeNull();

    // 用户在确认前自己把 T1 删了：complete 那条要跳过
    const d = appStore.getState().data;
    appStore.setState({ data: { ...d, tasks: d.tasks.map((t) => (t.id === "T1" ? { ...t, deletedAt: "2026-12-04T00:00:00Z" } : t)) } });
    applyProposal(proposalId, [0, 2, 3]);
    const after = appStore.getState().data;
    expect(after.tasks.find((x) => x.id === "T2")!.droppedAt).not.toBeNull();
    const home = after.lists.find((l) => l.name === "家务")!;
    expect(after.tasks.find((x) => x.id === "T2")!.listId).toBe(home.id);
    expect(after.tasks.find((x) => x.id === "T1")!.title).toBe("写周报");
    const st = (await runTool("acorn_proposal_status", { proposalId })).data as { status: string; applied: number[]; rejected: number[]; skipped: { index: number }[] };
    expect(st.status).toBe("已处理");
    expect(st.applied).toEqual([0, 2]);
    expect(st.rejected).toEqual([1]);
    expect(st.skipped.map((s) => s.index)).toEqual([3]);
    expect(appStore.getState().undoDepth).toBe(1);
    undo();
    expect(appStore.getState().data.lists.some((l) => l.name === "家务")).toBe(false);
    expect(appStore.getState().data.tasks.find((x) => x.id === "T2")!.droppedAt).toBeNull();
  });

  it("提议里有不合法的条目整张不提交；全部拒绝什么都不改", async () => {
    expect((await runTool("acorn_propose_changes", { summary: "x", changes: [{ op: "drop", id: "NOPE" }] })).error).toContain("第 1 条");
    expect((await runTool("acorn_propose_changes", { summary: "x", changes: [{ op: "create_list", value: "工作" }] })).error).toContain("已经有");
    const { proposalId } = (await runTool("acorn_propose_changes", { summary: "x", changes: [{ op: "delete", id: "T2" }] })).data as { proposalId: string };
    const before = appStore.getState().data;
    rejectProposal(proposalId);
    expect(appStore.getState().data).toBe(before);
    expect(aiStore.getState().proposals[0].status).toBe("已拒绝");
    expect((await runTool("acorn_proposal_status", { proposalId: "不存在" })).data).toMatchObject({ status: "已过期" });
  });
});
