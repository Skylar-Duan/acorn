import { describe, expect, it } from "vitest";
import { defaultData, newTask } from "../../src/core/model";
import { todayYMD } from "../../src/core/dates";
import { INSTRUCTIONS_9, runTool9 } from "../../src/core/v9/aiTools9";
import { buildIndex } from "../../src/core/v9/derive";
import { mergeData9 } from "../../src/core/v9/merge9";
import { migrate8to9 } from "../../src/core/v9/migrate8to9";
import { defaultData9, newTask9, PERSONAL_PROJECT_ID } from "../../src/core/v9/model9";
import * as ops from "../../src/core/v9/ops";

const now = new Date(2026, 11, 8, 12).toISOString();
const ctx = { now, by: "ai:codex" };
const opts = { now, projectize: "numbered" as const };
const row = (id: string, fields = {}) => newTask9({ id, title: id, ...fields });

describe("C1 数据补丁", () => {
  it("规划顺序单独更新、合并，空改动和无效数字不写动态", () => {
    const base = { ...defaultData9(now), tasks: [row("rank", { updatedAt: "2026-12-01T00:00:00Z", order: 7 }), row("plain")] };
    const next = ops.updateTask(base, "rank", { planRank: 5 }, ctx);
    expect(mergeData9(base, next).data.tasks[0]).toMatchObject({
      order: 7, planRank: 5, timeline: [{ by: ctx.by, kind: "system", at: now, field: "planRank" }],
    });
    expect(ops.updateTask(next, "rank", { planRank: 5 }, ctx)).toBe(next);
    expect(ops.updateTask(next, "rank", { planRank: NaN }, ctx)).toBe(next);
    expect(next.tasks[1]).not.toHaveProperty("planRank");
  });

  it("最高母任务记录协办，去重、排除负责方、移动和删除清理引用", () => {
    const projects = ["p", "co", "other"].map((id, order) => ({ id, name: id, order, color: "", updatedAt: now }));
    let data = { ...defaultData9(now), projects, tasks: [row("root", { projectId: "p" }), row("child", { parentId: "root" }), row("nested", { parentId: "child" })] };
    data = ops.updateTask(data, "root", { coProjects: ["p", "co", "co", "other"] }, ctx);
    expect(data.tasks[0].coProjects).toEqual(["co", "other"]);
    expect(ops.updateTask(data, "child", { coProjects: ["other"] }, ctx)).toBe(data);
    expect(buildIndex(data).effectiveCoProjects(data.tasks[2])).toEqual(["co", "other"]);
    data = ops.moveTask(data, "root", { projectId: "co" }, ctx);
    expect(data.tasks[0].coProjects).toEqual(["other"]);
    data = ops.deleteProject(data, "other", ctx);
    expect(data.tasks[0]).not.toHaveProperty("coProjects");
    expect(buildIndex(data).effectiveCoProjects(data.tasks[2])).toEqual([]);
  });

  it("协办方只放行相关任务及其子任务，工作区允许多个项目共用文件夹", () => {
    const tasks = [row("shared", { projectId: "closed", coProjects: ["assist"] }),
      row("child", { parentId: "shared" }), row("private", { projectId: "closed" }), row("shared-folder", { projectId: "open" })];
    const projects = ["closed", "assist", "open"].map((id, order) => ({
      id, name: id, order, color: "", updatedAt: now,
      workspace: { ai: id === "closed" ? ["ai:claude"] : ["ai:codex"], folder: id === "closed" ? "S:/closed" : "S:/common" },
    }));
    const base = { ...defaultData9(now), tasks, projects };
    const result = runTool9(base, "acorn_list_tasks", { workspace: "S:/common" }, ctx).result;
    expect(result).toMatchObject({ total: 3, tasks: expect.arrayContaining([
      expect.objectContaining({ id: "shared", coProjects: ["assist"] }),
      expect.objectContaining({ id: "child", coProjects: ["assist"] }),
      expect.objectContaining({ id: "shared-folder" }),
    ]) });
    expect(runTool9(base, "acorn_list_tasks", { workspace: "S:/closed" }, ctx).result.total).toBe(0);
    expect(runTool9(base, "acorn_update_tasks", { updates: [{ id: "shared", planRank: 1234 }] }, ctx).data?.tasks[0].planRank).toBe(1234);
    expect(runTool9(base, "acorn_update_tasks", { updates: [{ id: "private", planRank: 1234 }] }, ctx).result).toHaveProperty("error");
  });

  it("缺省项目追加一次且不自动归入任务", () => {
    const old = defaultData();
    const task = newTask({ title: "随手记", listId: null });
    const { data } = migrate8to9({ ...old, lists: [], tasks: [task] }, opts);
    const personal = data.projects[data.projects.length - 1];
    expect(personal).toMatchObject({ id: PERSONAL_PROJECT_ID, name: "个人", color: "#9A9A96" });
    expect(data.tasks[0]).not.toHaveProperty("projectId");
    expect(defaultData9(now).projects).toHaveLength(1);
    expect(migrate8to9(data, opts).data).toBe(data);
    const old9 = { ...data, projects: [{ ...personal, order: 0 }, { ...personal, id: "work", order: 2 }] };
    expect(migrate8to9(old9, opts).data.projects.find(p => p.id === PERSONAL_PROJECT_ID)?.order).toBe(3);
    expect(migrate8to9(old9, opts).data.projects).toHaveLength(2);
  });

  it("重复日期从原锚点续排，非重复和未排钟点的旧数据继续保留", () => {
    const old = defaultData();
    const due = "2026-12-06";
    const { data, report } = migrate8to9({ ...old, tasks: [
      newTask({ title: "重复", due, dueTime: "09:00", repeat: { kind: "daily", every: 3 } }),
      newTask({ title: "普通", due }),
      newTask({ title: "未排日期的重复", repeat: { kind: "workday" } }),
    ] }, opts);
    expect(data.tasks[0]).toMatchObject({ scheduledOn: "2026-12-09", legacy: { v8: { due, dueTime: "09:00" } } });
    expect(data.tasks[1]).not.toHaveProperty("scheduledOn");
    expect(data.tasks[2].scheduledOn).toBe(todayYMD(new Date(now)));
    expect(report.datesKept.repeating).toHaveLength(2);
    expect(report.datesCleared.count).toBe(1);
  });

  it("来由写进动态的指引随新建说明提供，普通编辑不凭空生成来由", () => {
    expect(INSTRUCTIONS_9).toContain("新建任务时，在这件任务的动态里记一条来由，说明为什么建、从哪来");
    const base = defaultData9(now);
    const next = runTool9(base, "acorn_create_tasks", { tasks: [{ title: "准备材料", notes: "来自会前清单，供会议审阅" }] }, ctx).data!;
    expect(next.tasks[0].timeline).toMatchObject([{ kind: "comment", by: ctx.by, text: "来自会前清单，供会议审阅" }]);
    expect(ops.updateTask(next, next.tasks[0].id, { priority: 1 }, ctx).tasks[0].timeline).toHaveLength(1);
  });
});

describe("C1 核查补充（Claude）", () => {
  const projects = ["p", "co", "co2"].map((id, order) => ({ id, name: id, order, color: "", updatedAt: now }));
  it("删掉负责方项目时，第一个协办方接手负责，其余仍是协办", () => {
    const data = { ...defaultData9(now), projects, tasks: [row("t", { projectId: "p", coProjects: ["co", "co2"] }), row("solo", { projectId: "p" })] };
    const next = ops.deleteProject(data, "p", ctx);
    expect(next.tasks.find(t => t.id === "t")).toMatchObject({ projectId: "co", coProjects: ["co2"] });
    const solo = next.tasks.find(t => t.id === "solo")!;
    expect(solo.projectId).toBeUndefined();
    expect(solo.timeline?.[solo.timeline.length - 1]?.text).toBe("移回随手记");
  });
  it("AI 把任务移到「随手记」等同不放项目", () => {
    const data = { ...defaultData9(now), projects, tasks: [row("t", { projectId: "p" })] };
    const result = runTool9(data, "acorn_update_tasks", { updates: [{ id: "t", project: "随手记" }] }, ctx);
    expect(result.result).not.toHaveProperty("error");
    expect(result.data?.tasks[0].projectId).toBeUndefined();
  });
});
