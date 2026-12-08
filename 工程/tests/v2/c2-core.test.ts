import { describe, expect, it } from "vitest";
import { buildIndex } from "../../src/core/v9/derive";
import { mergeData9 } from "../../src/core/v9/merge9";
import { defaultData9, newTask9 } from "../../src/core/v9/model9";
import { retitle, upsertProject } from "../../src/core/v9/ops";
import { graphLayout } from "../../src/v2/project/graphLayout";
import { createStore9, devStorage } from "../../src/v2/store9";

const ctx = { by: "me", now: "2026-12-08T10:42:00.000Z" };
const initial = defaultData9("2026-12-08T09:00:00.000Z");

describe("C2 数据", () => {
  it("标题拒绝空值及重复修改，保留未知字段并记一条动态", () => {
    const task = newTask9({ id: "a", title: "初稿", futureField: { value: 7 } });
    const data = { ...initial, tasks: [task] };
    expect(retitle(data, task.id, "   ", ctx)).toBe(data);
    expect(retitle(data, task.id, " 初稿 ", ctx)).toBe(data);
    const updated = retitle(data, task.id, " 定稿 ", ctx).tasks[0];
    expect(updated.title).toBe("定稿");
    expect(updated.futureField).toEqual(task.futureField);
    expect(updated.timeline).toMatchObject([{ kind: "system", text: "修改标题", at: ctx.now, by: "me" }]);
  });

  it("项目坐标保存、刷新和撤销，按项目改动时间整条合并", () => {
    localStorage.clear();
    const data = { ...initial, tasks: [newTask9({ id: "a", title: "初稿" })] };
    const project = data.projects[0];
    const storage = devStorage(localStorage, "demo");
    const store = createStore9(data, storage, () => new Date(ctx.now));
    const layout = { a: { x: 120, y: 80 }, removed: { x: -5, y: 3 } };
    expect(store.getState().change((current, context) => upsertProject(current, { ...project, layout }, context))).toBe(true);
    const moved = store.getState().data;
    expect(storage.load()?.projects[0].layout).toEqual(layout);
    expect(mergeData9(initial, moved).data.projects[0].layout).toEqual(layout);
    const later = upsertProject(moved, { ...moved.projects[0], layout: { a: { x: 2, y: 5 } } },
      { ...ctx, now: "2026-12-08T11:00:00.000Z" });
    expect(mergeData9(moved, later).data.projects[0].layout).toEqual({ a: { x: 2, y: 5 } });
    store.getState().undo();
    expect(storage.load()?.projects[0].layout).toBeUndefined();
    store.getState().redo();
    expect(storage.load()?.projects[0].layout).toEqual(layout);
  });

  it("前置与移动拒绝提示逐条符合规格", () => {
    const a = newTask9({ id: "a", title: "甲" });
    const b = newTask9({ id: "b", title: "乙", parentId: "a" });
    const c = newTask9({ id: "c", title: "丙", after: ["a"] });
    const index = buildIndex({ tasks: [a, b, c] });
    expect(index.canAddAfter("a", "a")).toMatchObject({ reason: "不能把任务设为自己的前置任务" });
    expect(index.canAddAfter("a", "b")).toMatchObject({ reason: "母任务与子任务之间不能设置前置任务" });
    expect(index.canAddAfter("a", "c")).toMatchObject({ reason: "会形成循环依赖" });
    expect(index.canMove("a", "b")).toMatchObject({ reason: "不能移到自己或自己的子任务下" });
  });
});

describe("C2 关系图布局", () => {
  it("使用最长链分列、孤立点另放、相同数据顺序打乱后位置一致", () => {
    const nodes = ["a", "b", "c", "d", "e"].map((id, order) => ({ id, order }));
    const edges = [{ from: "a", to: "b" }, { from: "a", to: "c" }, { from: "b", to: "c" }, { from: "d", to: "b" }];
    const positions = graphLayout(nodes, edges);
    expect(positions.a.x).toBe(positions.d.x);
    expect(positions.a.x).toBeLessThan(positions.b.x);
    expect(positions.b.x).toBeLessThan(positions.c.x);
    expect(positions.e.y).toBeGreaterThan(Math.max(positions.a.y, positions.d.y));
    expect(graphLayout([...nodes].reverse(), [...edges].reverse())).toEqual(positions);
  });

  it("200 节点布局在 50 毫秒内", () => {
    const nodes = Array.from({ length: 200 }, (_, order) => ({ id: String(order), order }));
    const edges = nodes.slice(20).flatMap((node, i) => [
      { from: String(i), to: node.id }, { from: String(Math.floor(i / 2)), to: node.id },
    ]);
    const start = performance.now();
    const positions = graphLayout(nodes, edges);
    expect(performance.now() - start).toBeLessThan(50);
    expect(Object.keys(positions)).toHaveLength(200);
  });
});
