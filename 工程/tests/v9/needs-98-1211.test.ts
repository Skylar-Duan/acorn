// 98 12-11 需求汇总里不用讨论、直接做的几项：标签、添加日期、提出人随手建、导出表格、MCP 两处小毛病、用法约定核对
import { describe, expect, it } from "vitest";
import { runTool9 } from "../../src/core/v9/aiTools9";
import { CSV_COLUMNS, exportCsv9 } from "../../src/core/v9/exportCsv9";
import { defaultData9, newEntry, newTask9, type AppData9 } from "../../src/core/v9/model9";
import { decideProposal, updateTask } from "../../src/core/v9/ops";
import { searchTasks, searchTerms } from "../../src/v2/search/searchModel";
import { mergeData9 } from "../../src/core/v9/merge9";

const ctx = { now: "2026-12-11T08:00:00.000Z", by: "ai:claude" };
const me = { now: "2026-12-11T09:00:00.000Z", by: "me" };
function book(): AppData9 {
  const data = defaultData9(ctx.now);
  return {
    ...data,
    projects: [
      { id: "unsw", name: "UNSW", color: "sea", order: 0, updatedAt: ctx.now, workspace: { folder: "S:/98", ai: ["ai:claude"] } },
      { id: "law", name: "法考", color: "clay", order: 1, updatedAt: ctx.now, workspace: { folder: "S:/98", ai: ["ai:claude"] } },
      { id: "acorn", name: "橡果开发", color: "moss", order: 2, updatedAt: ctx.now, workspace: { folder: "S:/16", ai: ["ai:codex"] } },
    ],
    tasks: [
      newTask9({ id: "crim", title: "刑法学", projectId: "law", createdAt: "2026-11-01T02:00:00.000Z" }),
      newTask9({ id: "c1", title: "第一讲, \"总论\"", parentId: "crim", tags: ["法律"], createdAt: ctx.now,
        timeline: [newEntry("me", "comment", "先看讲义", { at: ctx.now, id: "e1" })] }),
      newTask9({ id: "visa", title: "签证材料", projectId: "unsw", createdAt: ctx.now }),
      newTask9({ id: "pet", title: "宠物牧场", projectId: "acorn", tags: ["产品"], createdAt: ctx.now }),
      ...Array.from({ length: 241 }, (_, i) => newTask9({ id: "k" + i, title: "知识点 " + i, parentId: "crim", createdAt: ctx.now })),
    ],
  };
}
const run = (tool: string, args: unknown, data = book()) => runTool9(data, "acorn_" + tool, args, ctx);

describe("标签", () => {
  it("MCP 能写、能清、能按标签筛，概况里列出已用标签", () => {
    const { data, result } = run("update_tasks", { updates: [{ id: "visa", tags: ["#杂项", "杂项", " 产品 "] }] });
    expect(result).not.toHaveProperty("error");
    expect(data!.tasks.find(t => t.id === "visa")!.tags).toEqual(["杂项", "产品"]);
    const list = run("list_tasks", { tag: "产品", status: "全部" }, data!).result.tasks as { id: string; tags?: string[] }[];
    expect(list.map(t => t.id).sort()).toEqual(["pet", "visa"]);
    expect(list[0].tags).toBeDefined();
    const tags = run("overview", {}, data!).result.tags as { name: string; count: number }[];
    expect(tags).toContainEqual({ name: "产品", count: 2 });
    const cleared = run("update_tasks", { updates: [{ id: "visa", tags: null }] }, data!).data!;
    expect(cleared.tasks.find(t => t.id === "visa")).not.toHaveProperty("tags");
  });

  it("新建任务时带标签", () => {
    const { data } = run("create_tasks", { tasks: [{ title: "看判例", project: "法考", tags: ["法律"] }] });
    expect(data!.tasks[data!.tasks.length - 1].tags).toEqual(["法律"]);
  });

  it("搜索：#标签 只按标签筛，普通词也能命中标签", () => {
    const data = book();
    expect(searchTasks(data, searchTerms("#法律")).titles.map(r => r.task.id)).toEqual(["c1"]);
    expect(searchTasks(data, searchTerms("#法律 总论")).titles.map(r => r.task.id)).toEqual(["c1"]);
    expect(searchTasks(data, searchTerms("#金融")).titles).toEqual([]);
    expect(searchTasks(data, searchTerms("产品")).titles.map(r => r.task.id)).toEqual(["pet"]);
  });

  it("旧版没有 tags 字段也照样合并，不丢", () => {
    const local = updateTask(book(), "visa", { tags: ["杂项"] }, me);
    const merged = mergeData9(local, book(), me.now).data;
    expect(merged.tasks.find(t => t.id === "visa")!.tags).toEqual(["杂项"]);
  });
});

describe("添加日期与提出人", () => {
  it("get_task 带出添加日期、提出人名字、分组", () => {
    const withReq = run("update_tasks", { updates: [{ id: "c1", requester: ["98", "Claude"], section: "第1讲" }] });
    expect(withReq.result).not.toHaveProperty("error");
    const person = withReq.data!.people.find(p => p.name === "98")!;
    expect(person).toMatchObject({ id: "person:98", kind: "person" });
    const detail = run("get_task", { id: "c1" }, withReq.data!).result;
    expect(detail).toMatchObject({ createdAt: ctx.now, requester: ["98", "Claude"], section: "第1讲" });
    // 再用同一个名字不会重复建
    const again = run("update_tasks", { updates: [{ id: "visa", requester: ["98"] }] }, withReq.data!);
    expect(again.data!.people.filter(p => p.name === "98")).toHaveLength(1);
  });

  it("出错的那批不会留下新建的人", () => {
    const out = run("update_tasks", { updates: [{ id: "c1", requester: ["新工程"] }, { id: "missing" }] });
    expect(out.result.error).toBeDefined();
    expect(out.data).toBeUndefined();
  });

  it("新建的项目记添加日期", () => {
    const out = run("propose_changes", { changes: [{ op: "create_project", value: "个人公司" }] });
    const { data } = decideProposal(out.data!, out.proposal!.id, [0], me);
    expect(data.projects.find(p => p.name === "个人公司")!.createdAt).toBe(me.now);
  });
});

describe("MCP 两处小毛病", () => {
  it("update_tasks 一次能写 241 条", () => {
    const updates = Array.from({ length: 241 }, (_, i) => ({ id: "k" + i, section: `第${Math.floor(i / 20) + 1}讲` }));
    const out = run("update_tasks", { updates });
    expect(out.result).not.toHaveProperty("error");
    expect((out.result.tasks as unknown[]).length).toBe(241);
    expect(run("update_tasks", { updates: Array.from({ length: 501 }, () => ({ id: "c1" })) }).result.error).toContain("500");
  });

  it("create_project 的 ids 能直接带子任务，批准后自动移出母任务", () => {
    const out = run("propose_changes", { changes: [{ op: "create_project", value: "刑法总论", ids: ["c1", "visa"] }] });
    expect(out.result).not.toHaveProperty("error");
    const { data, failures } = decideProposal(out.data!, out.proposal!.id, [0], me);
    expect(failures).toEqual([]);
    const created = data.projects.find(p => p.name === "刑法总论")!;
    const c1 = data.tasks.find(t => t.id === "c1")!;
    expect(c1.parentId).toBeUndefined();
    expect(c1.projectId).toBe(created.id);
    expect(data.tasks.find(t => t.id === "visa")!.projectId).toBe(created.id);
  });
});

describe("用法约定：多个项目绑同一个文件夹", () => {
  it("按文件夹筛能同时看到这几个项目的任务，别的文件夹看不到", () => {
    const rows = run("list_tasks", { workspace: "S:/98", status: "全部", limit: 500 }).result.tasks as { project?: string }[];
    expect(new Set(rows.map(r => r.project))).toEqual(new Set(["UNSW", "法考"]));
  });
  it("开放给 Claude 的几个项目都能写，没开放的项目写不了；提议照常进账本", () => {
    expect(run("update_tasks", { updates: [{ id: "visa", due: "2026-12-30" }, { id: "crim", due: "2026-12-30" }] }).result).not.toHaveProperty("error");
    expect(run("update_tasks", { updates: [{ id: "pet", due: "2026-12-30" }] }).result.error).toContain("没开放");
    const out = run("propose_changes", { changes: [{ op: "complete", id: "visa" }, { op: "retitle", id: "crim", value: "刑法学（2027）" }] });
    expect(out.proposal?.changes).toHaveLength(2);
  });
});

describe("导出表格", () => {
  it("一件一行、全部字段，带 BOM，逗号和引号转义，子任务紧跟母任务", () => {
    const data = book();
    const csv = exportCsv9(data);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).trim().split("\r\n");
    expect(lines[0]).toBe(CSV_COLUMNS.join(","));
    expect(lines).toHaveLength(1 + data.tasks.length);
    const crim = lines.findIndex(l => l.startsWith("crim,"));
    expect(lines[crim + 1]).toContain('"第一讲, ""总论"""');
    expect(lines[crim + 1]).toContain("法律");
    expect(lines[crim + 1]).toContain("先看讲义");
    expect(lines[crim]).toContain("2026-11-01");
  });
});
