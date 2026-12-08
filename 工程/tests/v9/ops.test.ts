import { describe, expect, it } from "vitest";
import * as ops from "../../src/core/v9/ops";
import { defaultData9, newPerson, newProject, newTask9, type Task9 } from "../../src/core/v9/model9";
import { todayYMD } from "../../src/core/dates";

const ctx = { now: "2026-12-08T08:00:00.000Z", by: "me" };
function task(id: string, extra: Partial<Task9> = {}) {
  return newTask9({ id, title: id, createdAt: "2026-12-07T08:00:00.000Z", ...extra });
}
function withTasks(...tasks: Task9[]) { return { ...defaultData9(ctx.now), tasks }; }

describe("v9 改动", () => {
  it("创建放末尾，子任务继承项目和可选前置，非法前置使整笔无效", () => {
    const original = withTasks(task("p"), task("x"), task("a", { parentId: "p", order: 2 }));
    const next = ops.createTask(original, { title: "子", parentId: "p", projectId: "q", afterId: "x" }, ctx);
    expect(next.tasks[3]).toMatchObject({ title: "子", parentId: "p", order: 3, after: ["x"], updatedAt: ctx.now });
    expect(next.tasks[3]).not.toHaveProperty("projectId");
    expect(original.tasks).toHaveLength(3);
    expect(ops.createTask(original, { title: "不建", parentId: "p", afterId: "p" }, ctx)).toBe(original);
  });
  it("白名单、null、延期次数、负责人动态和空改动", () => {
    const base = withTasks(task("a", { scheduledOn: "2026-12-07", due: "2026-12-20" }));
    const change = { scheduledOn: "2026-12-08", due: null, owner: "ai:codex", reviewer: "me", id: "ignored" };
    const next = ops.updateTask(base, "a", change, ctx);
    expect(next.tasks[0]).toMatchObject({ id: "a", postponeCount: 1, updatedAt: ctx.now });
    expect(next.tasks[0]).not.toHaveProperty("due");
    expect(next.tasks[0].timeline?.map(e => e.text)).toEqual(["更改负责人", "更改验收人"]);
    expect(ops.updateTask(next, "a", change, ctx)).toBe(next);
  });
  it("移动重排目标与原同级，拒绝树环", () => {
    const base = withTasks(task("p", { projectId: "from", order: 0 }), task("x", { parentId: "p", order: 4 }),
      task("y", { parentId: "p", order: 6 }), task("q", { projectId: "to", order: 0 }));
    expect(ops.moveTask(base, "p", { parentId: "x" }, ctx)).toBe(base);
    const next = ops.moveTask(base, "x", { parentId: "q" }, ctx);
    expect(next.tasks[1]).toMatchObject({ parentId: "q", order: 0, timeline: [{ text: "移动项目" }] });
    expect(next.tasks[2].order).toBe(0);
    expect(next.tasks[3]).toBe(base.tasks[3]);
  });
  it("加前置去重，移除清空的键，拒绝反向成环", () => {
    const base = withTasks(task("a"), task("b"));
    const next = ops.addAfter(base, "a", "b", ctx);
    expect(ops.addAfter(next, "a", "b", ctx)).toBe(next);
    expect(ops.addAfter(next, "b", "a", ctx)).toBe(next);
    expect(ops.removeAfter(next, "a", "b", ctx).tasks[0]).not.toHaveProperty("after");
  });
  it("开始、完成、放弃、恢复分别记动态，无子任务级联", () => {
    const base = withTasks(task("a"), task("b", { parentId: "a" }));
    const doing = ops.setStatus(base, "a", "doing", ctx);
    const done = ops.complete(doing, "a", ctx);
    expect(done.tasks[0]).toMatchObject({ status: "done", doneAt: ctx.now });
    expect(done.tasks[1]).toBe(base.tasks[1]);
    expect(ops.setStatus(done, "a", "todo", ctx)).toBe(done);
    const dropped = ops.drop(done, "a", ctx);
    expect(dropped.tasks[0]).toMatchObject({ status: "dropped", droppedAt: ctx.now });
    expect(dropped.tasks[0]).not.toHaveProperty("doneAt");
    expect(ops.restore(dropped, "a", ctx).tasks[0]).toMatchObject({ status: "todo" });
  });
  it("习惯按当天切换，重复任务留一条历史并推进日期", () => {
    const base = withTasks(task("habit", { kind: "habit" }),
      task("repeat", { repeat: { kind: "daily", every: 2 }, scheduledOn: "2026-12-10", postponeCount: 2 }),
      task("child", { parentId: "repeat" }));
    const checked = ops.complete(base, "habit", ctx);
    expect(checked.tasks[0].checkIns).toEqual([todayYMD(new Date(ctx.now))]);
    expect(ops.complete(checked, "habit", ctx).tasks[0]).not.toHaveProperty("checkIns");
    const next = ops.complete(base, "repeat", ctx);
    expect(next.tasks[1]).toMatchObject({ status: "todo", scheduledOn: "2026-12-12", postponeCount: 0 });
    expect(next.tasks[3]).toMatchObject({ status: "done", timeline: [{ kind: "system", text: "本轮完成" }] });
    expect(next.tasks[3].id).not.toBe("repeat");
    expect(next.tasks[3]).not.toHaveProperty("repeat");
    expect(next.tasks[2]).toBe(base.tasks[2]);
  });
  it("只恢复同批删除，永久删除清除子孙及其他前置引用", () => {
    const base = withTasks(task("p"), task("a", { parentId: "p" }),
      task("b", { parentId: "a", deletedAt: "2026-12-07T08:00:00.000Z" }),
      task("c", { after: ["p", "b", "other"] }));
    const soft = ops.softDelete(base, "p", ctx);
    expect(soft.tasks[1].deletedAt).toBe(ctx.now);
    const restored = ops.restoreDeleted(soft, "p", ctx);
    expect(restored.tasks[0]).not.toHaveProperty("deletedAt");
    expect(restored.tasks[1]).not.toHaveProperty("deletedAt");
    expect(restored.tasks[2].deletedAt).toBe(base.tasks[2].deletedAt);
    const purged = ops.purge(soft, "p", ctx);
    expect(purged.tasks).toMatchObject([{ id: "c", after: ["other"], updatedAt: ctx.now }]);
    expect(purged.graveyard.map(g => g.id)).toEqual(["p", "a", "b"]);
  });
  it("动态只有作者能改删，删除产生独立墓碑", () => {
    const added = ops.addEntry(withTasks(task("a")), "a", { kind: "progress", text: "进展", steps: [{ text: "核对", done: true }] }, ctx);
    const id = added.tasks[0].timeline![0].id;
    const other = { ...ctx, by: "ai:codex" };
    expect(ops.editEntry(added, "a", id, "不能改", other)).toBe(added);
    expect(ops.deleteEntry(added, "a", id, other)).toBe(added);
    const edited = ops.editEntry(added, "a", id, "能改", ctx);
    expect(edited.tasks[0].timeline?.[0]).toMatchObject({ text: "能改", editedAt: ctx.now });
    const deleted = ops.deleteEntry(edited, "a", id, ctx);
    expect(deleted.tasks[0]).not.toHaveProperty("timeline");
    expect(deleted.graveyard[0]).toEqual({ id: "entry:" + id, at: ctx.now });
  });
  it("验收三种决定、权限、必填项与待补位置", () => {
    const base = withTasks(task("p"), task("a", { parentId: "p", owner: "ai:codex", reviewer: "me" }), task("no"));
    expect(ops.submitForReview(base, "no", ctx)).toBe(base);
    const review = ops.submitForReview(base, "a", { ...ctx, by: "ai:codex" });
    expect(review.tasks[1]).toMatchObject({ status: "review", timeline: [{ text: "提交验收" }] });
    expect(ops.review(review, "a", { decision: "return" }, ctx)).toBe(review);
    expect(ops.review(review, "a", { decision: "pass" }, { ...ctx, by: "ai:codex" })).toBe(review);
    const accepted = ops.review(review, "a", { decision: "pass" }, ctx);
    expect(accepted.tasks[1]).toMatchObject({ status: "done", doneAt: ctx.now });
    const returned = ops.review(review, "a", { decision: "return", text: "请重查" }, ctx);
    expect(returned.tasks[1].timeline?.[1]).toMatchObject({ kind: "review", decision: "return", text: "请重查" });
    expect(returned.tasks[1].status).toBe("todo");
    const withFix = ops.review(review, "a", { decision: "pass_with_fix", fix: { title: "补图", due: "2026-12-10" } }, ctx);
    expect(withFix.tasks[3]).toMatchObject({ parentId: "p", owner: "ai:codex", due: "2026-12-10", title: "待补：补图" });
    expect(withFix.tasks[1].timeline?.[1].fixTaskId).toBe(withFix.tasks[3].id);
    const self = ops.updateTask(review, "a", { reviewer: "ai:codex" }, ctx);
    expect(ops.review(self, "a", { decision: "pass" }, { ...ctx, by: "ai:codex" })).toBe(self);
  });
  it("项目和人员可改删，清引用并留下墓碑", () => {
    const p = newProject("工作", "moss", ctx.now);
    const person = newPerson("同事", "person", ctx.now);
    const base = withTasks(task("a", { projectId: p.id, owner: person.id, reviewer: person.id, requester: [person.id] }));
    const created = ops.upsertPerson(ops.upsertProject(base, p, ctx), person, ctx);
    const archived = ops.archiveProject(created, p.id, true, ctx);
    expect(archived.projects.find(project => project.id === p.id)?.archived).toBe(true);
    expect(ops.archiveProject(archived, p.id, false, ctx).projects.find(project => project.id === p.id)).not.toHaveProperty("archived");
    expect(ops.deletePerson(archived, "me", ctx)).toBe(archived);
    const deleted = ops.deletePerson(ops.deleteProject(archived, p.id, ctx), person.id, ctx);
    expect(deleted.graveyard.map(g => g.id)).toEqual([p.id, person.id]);
    for (const key of ["projectId", "owner", "reviewer", "requester"]) expect(deleted.tasks[0]).not.toHaveProperty(key);
    expect(deleted.projects.map(project => project.id)).toEqual(["project:personal"]);
  });
});
