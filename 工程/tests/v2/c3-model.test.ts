import { describe, expect, it } from "vitest";
import { buildIndex } from "../../src/core/v9/derive";
import { newEntry, newTask9 } from "../../src/core/v9/model9";
import { calendarEntries, gridPosition, placeEntries, visibleDays } from "../../src/v2/calendar/calendarModel";
import { demoData } from "../../src/v2/devData";
import { highlighted, searchTasks, searchTerms } from "../../src/v2/search/searchModel";
import { createStore9 } from "../../src/v2/store9";
import type { BatchAction } from "../../src/v2/select/Selection";

const now = new Date(2026, 11, 8, 12);
const fixture = demoData(now);
const task = (id: string, patch: Partial<ReturnType<typeof newTask9>> = {}) => newTask9({ id, title: id, ...patch });
const entries = (tasks: ReturnType<typeof newTask9>[], start: string, end: string) =>
  calendarEntries(tasks, buildIndex({ tasks }), start, end);

describe("C3 日历取数", () => {
  it("全天在先，显示已完成，过滤仅有截止日期、已放弃和已删除", () => {
    const byDay = entries([
      task("timed", { scheduledOn: "2026-12-08", scheduledTime: "09:00", status: "done" }),
      task("all", { scheduledOn: "2026-12-08" }),
      task("due", { due: "2026-12-08" }),
      task("dropped", { scheduledOn: "2026-12-08", status: "dropped" }),
      task("deleted", { scheduledOn: "2026-12-08", deletedAt: now.toISOString() }),
    ], "2026-12-08", "2026-12-08");
    expect(byDay.get("2026-12-08")?.map(e => e.task.id)).toEqual(["all", "timed"]);
  });

  it("展开周一三五、月末和隔天规则，保留实际安排为真块", () => {
    const byDay = entries([
      task("weekly", { scheduledOn: "2026-12-07", repeat: { kind: "weekly", days: [1, 3, 5] } }),
      task("every", { scheduledOn: "2026-12-06", repeat: { kind: "daily", every: 3 } }),
      task("end", { scheduledOn: "2027-01-31", repeat: { kind: "monthly", day: 31 } }),
    ], "2026-12-07", "2027-03-31");
    expect(byDay.get("2026-12-07")?.[0].ghost).toBe(false);
    expect(byDay.get("2026-12-09")?.map(e => e.task.id).sort()).toEqual(["every", "weekly"]);
    for (const day of ["2026-12-11", "2027-02-28", "2027-03-31"]) {
      expect(byDay.get(day)?.some(e => e.ghost)).toBe(true);
    }
  });

  it("按最大并发铺开，并在链式重叠里重新使用已空出的列", () => {
    const days = entries(["10:00", "10:15", "10:30", "11:15", "13:00", "13:15"].map((scheduledTime, i) =>
      task(String(i), { scheduledOn: "2026-12-08", scheduledTime, duration: 60 })), "2026-12-08", "2026-12-08");
    const placed = placeEntries(days.get("2026-12-08")!);
    expect(placed.map(row => [row.lane, row.lanes])).toEqual([[0, 3], [1, 3], [2, 3], [0, 3], [0, 2], [1, 2]]);
  });

  it("跨列换算及 15 分钟吸附", () => {
    const days = visibleDays("week", "2026-12-08");
    expect(gridPosition(days, 205, 8 * 48 + 14, 100)).toEqual({ day: "2026-12-09", minute: 495 });
    expect(gridPosition(days, -1, 0, 100)).toBeUndefined();
    expect(gridPosition(days, 0, 1200, 100)?.minute).toBe(1425);
  });

  it("200 个块取数与分栏低于 50ms", () => {
    const tasks = Array.from({ length: 200 }, (_, i) =>
      task(String(i), { scheduledOn: "2026-12-08", scheduledTime: "09:00", duration: 45 }));
    const start = performance.now();
    const placed = placeEntries(entries(tasks, "2026-12-07", "2026-12-13").get("2026-12-08")!);
    expect(placed).toHaveLength(200);
    expect(performance.now() - start).toBeLessThan(50);
  });
});

describe("C3 批量事务", () => {
  const actions: [BatchAction, string, unknown][] = [
    [{ type: "schedule", day: "2026-12-10", time: "12:00" }, "scheduledTime", "12:00"],
    [{ type: "plan" }, "scheduledOn", undefined],
    [{ type: "project", id: "acorn" }, "projectId", "acorn"],
    [{ type: "priority", priority: 3 }, "priority", 3],
    [{ type: "complete" }, "status", "done"],
    [{ type: "delete" }, "deletedAt", now.toISOString()],
  ];
  it.each(actions)("批量动作 %j 一次撤销", (action, field, value) => {
    const store = createStore9(fixture, { load: () => null, save() {} }, () => now);
    store.getState().selectTasks(["call", "study"]);
    store.getState().batch(action);
    const { data, past } = store.getState();
    expect(data.tasks.filter(t => ["call", "study"].includes(t.id)).map(t => t[field])).toEqual([value, value]);
    expect(past).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().data).toBe(fixture);
  });
  it("完成跳过等待及已完成，移动项目跳过子任务", () => {
    const store = createStore9(fixture, { load: () => null, save() {} }, () => now);
    store.getState().selectTasks(["call", "release", "done"]);
    store.getState().batch({ type: "complete" });
    expect(store.getState().toast).toEqual({ text: "已完成 1 项 · 1 项前置任务未完成", undo: true });
    expect(store.getState().nextUp).toBeUndefined();
    store.getState().selectTasks(["study", "report2"]);
    store.getState().batch({ type: "project", id: "acorn" });
    expect(store.getState().data.tasks.find(t => t.id === "report2")?.parentId).toBe("report");
    expect(store.getState().toast?.text).toBe("子任务跟随母任务的项目");
  });
});

describe("C3 搜索", () => {
  it("筛选、排序、宽度与大小写归一、多词跨字段和匹配片段", () => {
    const tasks = [
      task("recent", { title: "乙 ABC 汇总", updatedAt: "2026-12-08" }),
      task("prefix", { title: "ＡＢＣ 汇总", updatedAt: "2026-12-06" }),
      task("done", { title: "abc 汇总", status: "done", updatedAt: "2026-12-09" }),
      task("discussion", { title: "ABC", timeline: [newEntry("me", "comment", "核对汇总")] }),
      task("deleted", { title: "abc 汇总", deletedAt: now.toISOString() }),
    ];
    const data = { ...fixture, tasks };
    const terms = searchTerms("  Ａｂｃ  汇总  ");
    expect(searchTasks(data, terms).titles.map(r => r.task.id)).toEqual(["prefix", "recent", "done"]);
    expect(searchTasks(data, terms).comments.map(r => r.task.id)).toEqual(["discussion"]);
    expect(searchTasks(data, searchTerms(" "))).toEqual({ titles: [], comments: [] });
    expect(highlighted("ＡＢＣ 汇总", terms)).toEqual([
      { text: "ＡＢＣ", match: true }, { text: " ", match: false }, { text: "汇总", match: true },
    ]);
  });
  it("500 件低于 20ms，结果上限为 50", () => {
    const data = { ...fixture, tasks: Array.from({ length: 500 }, (_, i) =>
      task(String(i), { title: "图表汇总 " + i, timeline: [newEntry("me", "comment", "收益表已更新")] })) };
    const start = performance.now();
    const result = searchTasks(data, searchTerms("图表 收益"));
    expect(result.comments).toHaveLength(50);
    expect(performance.now() - start).toBeLessThan(20);
  });
});
