import { describe, expect, it } from "vitest";
import { buildIndex, unlockedBy } from "../../src/core/v9/derive";
import { newTask9, type Task9 } from "../../src/core/v9/model9";

const at = "2026-12-08T08:00:00.000Z";
function task(id: string, fields: Partial<Task9> = {}) {
  return newTask9({ id, title: id, createdAt: at, ...fields });
}

describe("任务派生", () => {
  it("继承项目、安排、优先级和负责人，排除截止日和子任务的项目", () => {
    const root = task("a", { projectId: "p", priority: 3, due: "2026-12-12", scheduledOn: "2026-12-10", owner: "claude" });
    const mid = task("b", { parentId: "a", priority: 0, projectId: "x", scheduledOn: "2026-12-11", scheduledTime: "14:00" });
    const child = task("c", { parentId: "b" });
    const ix = buildIndex({ tasks: [root, mid, child] });
    expect(ix.ancestors("c").map(t => t.id)).toEqual(["b", "a"]);
    expect(ix.descendants("a")).toEqual([mid, child]);
    expect(ix.roots("p")).toEqual([root]);
    expect(ix.effectiveProject(child)).toBe("p");
    expect(ix.effectiveScheduled(child)).toEqual({ scheduledOn: "2026-12-11", scheduledTime: "14:00" });
    expect(ix.effectivePriority(child)).toBe(0);
    expect(ix.effectiveOwner(child)).toBe("claude");
    expect(child.due).toBeUndefined();
  });
  it("孤儿和坏树有稳定顶层，无限循环不会发生", () => {
    const tasks = [task("c", { parentId: "a" }), task("a", { parentId: "b" }), task("b", { parentId: "c" }), task("orphan", { parentId: "gone" })];
    const ix = buildIndex({ tasks });
    expect(ix.roots(null).map(t => t.id)).toEqual(["a", "orphan"]);
    expect(ix.validateTree()).toEqual(expect.arrayContaining([
      { id: "a", parentId: "b", reason: "cycle" }, { id: "orphan", parentId: "gone", reason: "missing" },
    ]));
    expect(tasks[1].parentId).toBe("b");
  });
  it("显式前置、兄弟、祖先均可阻塞，前置放弃或删除后解锁", () => {
    const p = task("p", { sequential: true, after: ["x", "missing"] });
    const first = task("a", { parentId: "p", order: 0 });
    const second = task("b", { parentId: "p", order: 1 });
    const leaf = task("leaf", { parentId: "b" });
    const x = task("x");
    const before = buildIndex({ tasks: [p, first, second, leaf, x] });
    expect(before.blockers(second).map(t => t.id)).toEqual(["a", "p"]);
    expect(before.state(leaf)).toBe("waiting");
    const next = buildIndex({ tasks: [p, first, second, leaf, { ...x, status: "dropped" }] });
    expect(unlockedBy("x", before, next).map(t => t.id)).toEqual(["p", "a"]);
    const after = buildIndex({ tasks: [p, { ...first, deletedAt: at }, second, leaf, { ...x, status: "done" }] });
    expect(unlockedBy("a", next, after).map(t => t.id)).toEqual(["b", "leaf"]);
    expect(after.children("p")).toEqual([second]);
  });
  it("拒绝自己、亲缘及混合成环，排序和进度按手排及实际状态", () => {
    const p = task("p", { sequential: true });
    const a = task("a", { parentId: "p", order: 1 });
    const b = task("b", { parentId: "p", order: 2 });
    const done = task("done", { parentId: "p", status: "done", order: 0, priority: 3 });
    const drop = task("drop", { parentId: "p", status: "dropped", order: 3 });
    const ix = buildIndex({ tasks: [p, a, b, done, drop] });
    expect(ix.canAddAfter("a", "a")).toEqual({ ok: false, reason: "不能把任务设为自己的前置任务" });
    expect(ix.canAddAfter("p", "b")).toMatchObject({ ok: false, reason: expect.stringContaining("母任务") });
    expect(ix.canAddAfter("a", "b")).toEqual({ ok: false, reason: "会形成循环依赖" });
    expect(ix.canMove("p", "b").ok).toBe(false);
    expect(ix.progress("p")).toEqual({ done: 1, total: 3 });
    expect(ix.sortSiblings([done, b, a, drop])).toEqual([a, done, b, drop]);
  });
  it("派生 600 条任务小于 5 毫秒", () => {
    const tasks = Array.from({ length: 600 }, (_, i) => task(String(i), i % 6 ? {
      parentId: String(i - i % 6), after: i > 10 ? [String(i - 7)] : [], order: i % 6,
    } : { sequential: true, owner: "me", scheduledOn: "2026-12-08" }));
    // 预热引擎，取三次中位数，隔离其他测试工作线程的偶发调度延迟。
    function derive() {
      const ix = buildIndex({ tasks });
      for (const t of tasks) {
        ix.state(t); ix.effectiveProject(t); ix.effectiveScheduled(t); ix.effectivePriority(t);
        ix.effectiveOwner(t); ix.progress(t.id);
      }
    }
    for (let i = 0; i < 4; i++) derive();
    const times = Array.from({ length: 3 }, () => {
      const start = performance.now();
      derive();
      return performance.now() - start;
    }).sort((a, b) => a - b);
    expect(times[1]).toBeLessThan(5);
  });
  it("母任务在回收站时，没单独删的子孙也不算活着（合并后可能出现）", () => {
    const parent = task("p", { deletedAt: at });
    const child = task("c", { parentId: "p" });
    const grand = task("g", { parentId: "c" });
    const other = task("o");
    const ix = buildIndex({ tasks: [parent, child, grand, other] });
    expect(ix.isAlive(child)).toBe(false);
    expect(ix.isAlive(grand)).toBe(false);
    expect(ix.isAlive(other)).toBe(true);
    expect(ix.descendants("p")).toEqual([]);
    expect(ix.descendants("p", true)).toEqual([child, grand]);
    expect(ix.roots(null)).toEqual([other]);
  });
});
