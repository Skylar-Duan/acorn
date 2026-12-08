import { beforeEach, describe, expect, it } from "vitest";
import { addDays, todayYMD } from "../../src/core/dates";
import { newTask9 } from "../../src/core/v9/model9";
import { demoData, loadDevData } from "../../src/v2/devData";
import { needsAction, RULES } from "../../src/v2/recommend";
import { capture, plan, todayLists } from "../../src/v2/select";
import { createStore9, devStorage, STORAGE_KEY } from "../../src/v2/store9";

const now = new Date(2026, 11, 8, 12);
const today = todayYMD(now);
const base = demoData(now);
const ids = (rows: { id: string }[]) => rows.map(t => t.id);
const memory = () => ({ load: () => null, save: () => {} });
const store9 = (data = base) => createStore9(data, memory(), () => now);

describe("C1 列表", () => {
  it("今天按日程、待办、已完成分组，需要处理另行建议", () => {
    const lists = todayLists(base, today);
    expect(ids(lists.schedule)).toEqual(["call", "study"]);
    expect(ids(lists.todo)).toContain("late");
    expect(ids(lists.todo)).toContain("home");
    expect(ids(lists.todo)).not.toContain("due");
    expect(ids(lists.done).sort()).toEqual(["done", "done2"]);
    expect(needsAction(base, today, now).map(n => n.task.id)).toContain("late");
  });

  it("规划包含继承项目的子任务，母任务也在时只列母任务，等待中排最后", () => {
    const rows = ids(plan(base));
    expect(rows.slice(0, 4)).toEqual(["patch", "due", "climate", "courses"]);
    expect(rows).toContain("report2");
    expect(rows).not.toContain("report2a");
    expect(rows.slice(-3)).toEqual(["mobile", "regression", "release"]);
    const withoutSchedule = { ...base, tasks: base.tasks.map(t => t.id === "report" ? { ...t, scheduledOn: undefined } : t) };
    expect(ids(plan(withoutSchedule))).toContain("report");
    expect(ids(plan(withoutSchedule))).not.toContain("report2");
  });

  it("随手记只含无母任务、无项目、无日期的未清理任务，新建在前", () => {
    const withNested = { ...base, tasks: [...base.tasks,
      newTask9({ id: "nested", title: "子任务", parentId: "note1" }),
      newTask9({ id: "deleted", title: "回收站", deletedAt: now.toISOString() }),
    ] };
    expect(ids(capture(withNested))).toEqual(["note1", "note2", "note3"]);
  });
});

describe("C1 需要处理", () => {
  it("四类按优先级出现，跨类重叠只显示优先的一项", () => {
    const result = needsAction(base, today, now);
    expect(result.map(n => [n.kind, n.task.id])).toEqual([
      ["late", "late"], ["due", "due"], ["unlocked", "handoff"], ["review", "review"], ["review", "report2"],
    ]);
    const deny = { ...base, tasks: base.tasks.map(t => {
      if (t.id === "late") return { ...t, scheduledOn: today };
      if (t.id === "due") return { ...t, due: addDays(today, RULES.dueSoonDays + 1) };
      if (t.id === "done") return { ...t, doneAt: new Date(now.getTime() - 25 * 3_600_000).toISOString() };
      if (t.id === "review" || t.id === "report2") return { ...t, reviewer: "ai:claude" };
      return t;
    }) };
    expect(needsAction(deny, today, now)).toEqual([]);
  });

  it("数量封顶，稍后只影响此任务此类型当天的推荐", () => {
    const large = { ...base, tasks: [...base.tasks, ...Array.from({ length: 8 }, (_, i) =>
      newTask9({ id: "late" + i, title: "昨天", scheduledOn: addDays(today, -1) }))] };
    expect(needsAction(large, today, now)).toHaveLength(RULES.maxItems);
    expect(needsAction(base, today, now, { "unlocked:handoff": today }).map(n => n.kind)).not.toContain("unlocked");
    expect(needsAction(base, today, now, { "unlocked:handoff": addDays(today, -1) }).map(n => n.kind)).toContain("unlocked");
  });
});

describe("C1 本地账本", () => {
  beforeEach(() => localStorage.clear());
  it.each(["createTask", "updateTask", "complete", "start", "drop", "softDelete"] as const)("%s 一步撤销并重做", action => {
    const state = store9().getState;
    if (action === "createTask") {
      state().openAdd(today);
      state().changeDraft({ title: "新任务" });
      state().createTask();
    } else if (action === "updateTask") state().updateTask("note1", { projectId: "acorn", planRank: 3, priority: 1 });
    else state()[action]("phone");
    const after = state().data;
    expect(state().past).toEqual([base]);
    state().undo();
    expect(state().data).toBe(base);
    state().redo();
    expect(state().data).toBe(after);
  });

  it("完成带动两件后续，等待中的完成不入栈", () => {
    const state = store9().getState;
    state().complete("mobile");
    expect(state().past).toHaveLength(0);
    expect(state().toast?.text).toBe("前置任务未完成");
    state().complete("phone");
    expect(state().nextUp).toEqual({ doneId: "phone", ids: ["mobile", "regression"] });
  });

  it("保存无项目的子任务前先安排日期", () => {
    const state = store9().getState;
    state().navigate("capture");
    state().openAdd(today);
    state().changeDraft({ title: "待整理的子任务", parentId: "note1" });
    expect(state().createTask()).toBe(false);
    state().changeDraft({ scheduledOn: today });
    expect(state().createTask()).toBe(true);
    expect(state().data.tasks.slice(-1)[0]).toMatchObject({ parentId: "note1", scheduledOn: today });
  });

  it("拖动优先用中间值，只调整被拖任务；无间隙则一次重排全列", () => {
    const state = store9().getState;
    expect(state().movePlan("climate", "due", false)).toBe(true);
    expect(state().data.tasks.find(t => t.id === "climate")?.planRank).toBe(1536);
    expect(state().data.tasks.find(t => t.id === "due")).toBe(base.tasks.find(t => t.id === "due"));
    expect(state().movePlan("due", "patch", false, "acorn")).toBe(false);
    expect(state().movePlan("mobile", "patch", false)).toBe(false);
    const equal = { ...base, tasks: base.tasks.map(t => t.id === "due" ? { ...t, planRank: 1024 } : t) };
    const narrow = store9(equal).getState;
    expect(narrow().movePlan("climate", "patch", false)).toBe(true);
    expect(plan(narrow().data).map(t => t.planRank)).toEqual(plan(equal).map((_, i) => (i + 1) * 1024));
    expect(narrow().past).toEqual([equal]);
  });

  it("撤销最多 100 步，分叉编辑清空重做", () => {
    const state = store9().getState;
    for (let i = 1; i <= 105; i++) state().updateTask("phone", { planRank: i });
    expect(state().past).toHaveLength(100);
    for (let i = 0; i < 100; i++) state().undo();
    expect(state().future).toHaveLength(100);
    state().updateTask("phone", { planRank: 205 });
    expect(state().future).toEqual([]);
  });

  it("一个本地键保留未知字段和当天稍后状态，切换来源不沿用旧账本", async () => {
    const storage = devStorage(localStorage, "demo");
    const initial = { ...base, futureEnvelope: { value: 1 }, tasks: base.tasks.map(t => ({ ...t, futureField: ["保留"] })) };
    const state = createStore9(initial, storage).getState;
    state().dismiss("unlocked", "handoff", today);
    expect(storage.loadPrefs().dismissed).toEqual({ "unlocked:handoff": today });
    state().updateTask("phone", { planRank: 2 });
    expect(storage.load()).toEqual(state().data);
    expect(localStorage.key(0)).toBe(STORAGE_KEY);
    expect(devStorage(localStorage, "synthetic").load()).toBeNull();
    expect((await loadDevData("synthetic", now)).futureEnvelope).toEqual({ value: 7 });
    expect(devStorage(localStorage, "demo", true).load()).toBeNull();
  });
});

describe("C1 核查补充（Claude）", () => {
  it("往天带钟点没做完的也留在今天待办，不从今天消失", () => {
    const data = { ...base, tasks: [...base.tasks, newTask9({ id: "lateTimed", title: "昨天下午的会", projectId: base.projects[0].id,
      scheduledOn: addDays(today, -1), scheduledTime: "15:00" })] };
    const lists = todayLists(data, today);
    expect(ids(lists.todo)).toContain("lateTimed");
    expect(ids(lists.schedule)).not.toContain("lateTimed");
  });
});
