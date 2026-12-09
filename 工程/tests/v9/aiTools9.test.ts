import { describe, expect, it } from "vitest";
import { runTool9 } from "../../src/core/v9/aiTools9";
import { defaultData9, newEntry, newTask9, type AppData9 } from "../../src/core/v9/model9";

const ctx = { now: "2026-12-08T08:00:00.000Z", by: "ai:codex" };
function book(): AppData9 {
  const data = defaultData9(ctx.now);
  const timeline = Array.from({ length: 23 }, (_, i) => newEntry("me", "comment", "动态" + i, {
    at: new Date(Date.parse(ctx.now) + i).toISOString(), id: "e" + i,
  }));
  return {
    ...data,
    projects: [
      { id: "private", name: "只读项目", code: "01", color: "clay", order: 0, updatedAt: ctx.now,
        workspace: { ai: ["ai:claude"], folder: "S:/private" } },
      { id: "work", name: "工作", code: "02", color: "moss", order: 1, updatedAt: ctx.now,
        workspace: { ai: ["ai:codex"], folder: "S:/work" } },
    ],
    tasks: [
      newTask9({ id: "p", title: "母任务", projectId: "work", timeline, createdAt: ctx.now }),
      newTask9({ id: "a", title: "子任务", parentId: "p", owner: "ai:codex", reviewer: "me", createdAt: ctx.now }),
      newTask9({ id: "locked", title: "项目内", projectId: "private", createdAt: ctx.now }),
      ...Array.from({ length: 35 }, (_, i) => newTask9({ id: "extra" + i, title: "多一条", after: ["p"], createdAt: ctx.now })),
    ],
  };
}
const done = (tool: string, args: unknown, data = book()) => runTool9(data, "acorn_" + tool, args, ctx);

describe("v9 AI 工具", () => {
  it.each([
    ["overview", {}, { extra: 1 }],
    ["list_tasks", { owner: "ai:codex", reviewer: "me", project: "02", parentId: "p", waiting: false }, { limit: -1 }],
    ["get_task", { id: "p" }, { id: "missing" }],
    ["today", {}, { extra: true }],
    ["create_tasks", { tasks: [{ title: "新子任务", parentId: "p" }] }, { tasks: [{ title: "新任务", project: "missing" }] }],
    ["update_tasks", { updates: [{ id: "a", scheduledOn: "2026-12-12" }] }, { updates: [{ id: "a", title: "直接改名" }] }],
    ["add_comment", { taskId: "a", kind: "progress", text: "进行中", steps: [{ text: "起步", done: true }] }, { taskId: "a", kind: "system", text: "冒充系统" }],
    ["submit_for_review", { id: "a" }, { id: "p" }],
    ["propose_changes", { changes: [{ op: "complete", id: "a" }] }, { changes: [{ op: "complete_sub", id: "a" }] }],
  ])("%s 有成功与参数拒绝", (tool, valid, invalid) => {
    expect(done(tool, valid).result).not.toHaveProperty("error");
    const result = done(tool, invalid);
    expect(result.result).toHaveProperty("error");
    expect(result).not.toHaveProperty("data");
    expect(result).not.toHaveProperty("proposal");
  });
  it("默认 30 条且精简，详情带最近 20 条动态和子任务、前置", () => {
    const list = done("list_tasks", {}).result;
    expect(list.total).toBe(38);
    expect(list.tasks).toHaveLength(30);
    expect((list.tasks as Record<string, unknown>[])[0]).not.toHaveProperty("timeline");
    expect(done("get_task", { id: "p" }).result.timeline).toHaveLength(20);
    expect(done("get_task", { id: "p" }).result.children).toMatchObject([{ id: "a" }]);
    expect(done("get_task", { id: "extra0" }).result.blockers).toMatchObject([{ id: "p" }]);
    expect(done("list_tasks", { waiting: true }).result.total).toBe(35);
  });
  it("只在工作区筛选授权项目，未开放项目可读但不能直接改、搬入或提案", () => {
    expect(done("list_tasks", { workspace: true }).result.total).toBe(2);
    expect(done("list_tasks", { workspace: "S:/private" }).result.total).toBe(0);
    expect(done("get_task", { id: "locked" }).result.title).toBe("项目内");
    for (const call of [
      done("update_tasks", { updates: [{ id: "locked", due: "2026-12-09" }] }),
      done("update_tasks", { updates: [{ id: "a", parent: "locked" }] }),
      done("create_tasks", { tasks: [{ title: "不能新增", project: "private" }] }),
      done("propose_changes", { changes: [{ op: "delete", id: "locked" }] }),
    ]) expect(call.result.error).toBe("这个项目没开放给 Codex");
  });
  it("批量更新子任务的日期、关系、评论，整批任一无效则无结果", () => {
    const data = book();
    const { data: changed, result } = done("update_tasks", { updates: [
      { id: "a", scheduledOn: "2026-12-12", appendNote: "已调整", after: ["locked"] },
    ] }, data);
    expect(changed?.tasks[1]).toMatchObject({ scheduledOn: "2026-12-12", after: ["locked"], timeline: [{ by: ctx.by, text: "已调整" }] });
    expect(result.tasks).toMatchObject([{ id: "a", scheduledOn: "2026-12-12" }]);
    expect(done("update_tasks", { updates: [{ id: "a", due: "2026-12-20" }, { id: "a", parent: "a" }] }, data)).not.toHaveProperty("data");
    expect(done("update_tasks", { updates: [{ id: "a", after: ["p"] }] }, data).result.error).toContain("母任务");
    expect(data.tasks[1].scheduledOn).toBeUndefined();
  });
  it("提案入账，新建项目和任务改名等待确认，AI 无法调用验收", () => {
    const base = book();
    const result = done("propose_changes", { changes: [{ op: "create_project", value: "新项目", ids: ["p"] }, { op: "retitle", id: "a", value: "新标题" }] }, base);
    expect(result.proposal?.status).toBe("待确认");
    expect(result.proposal?.changes).toHaveLength(2);
    expect(result.data?.proposals).toEqual([result.proposal]);
    expect(result.data?.tasks).toBe(base.tasks);
    expect(done("review", { id: "a" }).result).toHaveProperty("error");
  });
});
