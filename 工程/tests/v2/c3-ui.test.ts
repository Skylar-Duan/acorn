import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadDevData } from "../../src/v2/devData";
import { Shell } from "../../src/v2/Shell";
import { createStore9, devStorage, V2Store } from "../../src/v2/store9";

const now = new Date(2026, 11, 8, 11, 20);
let host: HTMLDivElement;
let root: Root;
let store: ReturnType<typeof createStore9>;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.setSystemTime(now);
  localStorage.clear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  store = createStore9(await loadDevData("demo", now), devStorage(localStorage, "demo"), () => now);
  act(() => root.render(h(V2Store.Provider, { value: store }, h(Shell))));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function find(selector: string, scope: ParentNode = host) {
  const node = scope.querySelector<HTMLElement>(selector);
  if (!node) throw new Error("缺少 " + selector);
  return node;
}
function button(text: string, scope: ParentNode = host) {
  const node = [...scope.querySelectorAll("button")].find(b => b.textContent?.trim() === text);
  if (!node) throw new Error("缺少 " + text);
  return node;
}
const get = (id: string) => store.getState().data.tasks.find(t => t.id === id)!;
const row = (id: string, scope?: ParentNode) => find('[data-task="' + id + '"]', scope);
function event(target: EventTarget, name: string, init: MouseEventInit = {}) {
  const ev = new MouseEvent(name, { bubbles: true, cancelable: true, ...init });
  Object.assign(ev, { dataTransfer: { setData() {}, effectAllowed: "" }, pointerId: 1 });
  act(() => target.dispatchEvent(ev));
}
const click = (target: EventTarget, init?: MouseEventInit) => event(target, "click", init);
function key(name: string, ctrlKey = false, target: EventTarget = window) {
  act(() => target.dispatchEvent(new KeyboardEvent("keydown", { key: name, ctrlKey, bubbles: true, cancelable: true })));
}
function drag(source: HTMLElement, target: HTMLElement, y = 0) {
  event(source, "dragstart");
  event(target, "dragover", { clientY: y });
  event(target, "drop", { clientY: y });
}
function undo() {
  expect(store.getState().past).toHaveLength(1);
  key("z", true);
  expect(store.getState().past).toHaveLength(0);
}
const wed = '[data-time-day="2026-12-09"]';
const tue = '[data-time-day="2026-12-08"]';
const allDay = '[data-all-day="2026-12-09"]';
const backlog = () => find(".v2-unscheduled-list");
function calendar() {
  click(button("日历"));
  const open = host.querySelector<HTMLElement>(".v2-unscheduled-open");
  if (open) click(open);
}

it("未安排拖入时刻、全天、月格，各自一步撤销", () => {
  calendar();
  drag(row("patch", backlog()).parentElement!, find(wed), 8 * 48 + 14);
  expect(get("patch")).toMatchObject({ scheduledOn: "2026-12-09", scheduledTime: "08:15", duration: 60 });
  undo();
  expect(get("patch").scheduledOn).toBeUndefined();
  drag(row("patch", backlog()).parentElement!, find(allDay));
  expect(get("patch")).toMatchObject({ scheduledOn: "2026-12-09" });
  expect(get("patch").scheduledTime).toBeUndefined();
  undo();
  key("m");
  drag(row("patch", backlog()).parentElement!, find('[data-month-day="2026-12-10"]'));
  expect(get("patch").scheduledOn).toBe("2026-12-10");
  undo();
  expect(get("patch").scheduledOn).toBeUndefined();
});

it("时间块跨列、月格改期、转全天、转回时刻、回规划和拉长，各自一步撤销", () => {
  calendar();
  drag(row("call", find(tue)), find(wed), 7 * 48 + 13);
  expect(get("call")).toMatchObject({ scheduledOn: "2026-12-09", scheduledTime: "07:15", duration: 30 });
  undo();
  drag(row("call", find(tue)), find(allDay));
  expect(get("call")).toMatchObject({ scheduledOn: "2026-12-09", duration: 30 });
  expect(get("call").scheduledTime).toBeUndefined();
  undo();
  drag(row("late", find('[data-all-day="2026-12-07"]')), find(wed), 48 * 9);
  expect(get("late").scheduledTime).toBe("09:00");
  undo();
  drag(row("call", find(tue)), backlog());
  expect(get("call").scheduledOn).toBeUndefined();
  undo();
  const grip = find('[data-resize="call"]');
  event(grip, "pointerdown", { clientY: 48 });
  event(grip, "pointermove", { clientY: 72 });
  event(grip, "pointerup", { clientY: 72 });
  expect(get("call").duration).toBe(60);
  undo();
  key("m");
  drag(row("dentist", find('[data-month-day="2026-12-10"]')), find('[data-month-day="2026-12-11"]'));
  expect(get("dentist")).toMatchObject({ scheduledOn: "2026-12-11", scheduledTime: "15:00" });
  undo();
  expect(get("call")).toMatchObject({ scheduledOn: "2026-12-08", scheduledTime: "14:00", duration: 30 });
});

it("空白预填、虚影不可拖、只有今天能切换习惯打卡、看法持久化", () => {
  calendar();
  const lane = find(wed);
  event(lane, "pointerdown", { clientY: 48 * 8 });
  event(lane, "pointerup", { clientY: 48 * 8 });
  expect(store.getState().addTask).toMatchObject({ scheduledOn: "2026-12-09", scheduledTime: "08:00", duration: 60 });
  key("Escape");
  event(lane, "pointerdown", { clientY: 48 * 8 });
  event(lane, "pointermove", { clientY: 48 * 9.5 });
  event(lane, "pointerup", { clientY: 48 * 9.5 });
  expect(store.getState().addTask?.duration).toBe(90);
  key("Escape");
  const ghost = find("[data-ghost]", lane);
  drag(ghost, find(tue), 50);
  expect(store.getState().past).toHaveLength(0);
  click(ghost);
  expect(store.getState().openTaskId).toBe(ghost.dataset.task);
  const yesterday = find('[data-all-day="2026-12-07"]');
  expect(yesterday.querySelector(".v2-cal-checked span.v2-chk")).toBeTruthy();
  const today = find('[data-all-day="2026-12-08"]');
  const habit = store.getState().data.tasks.find(t => t.kind === "habit")!;
  if (!today.querySelector('[data-task="' + habit.id + '"]')) click(find(".v2-cal-more", today));
  click(find('[data-task="' + habit.id + '"] button.v2-chk', today));
  expect(get(habit.id).checkIns).not.toContain("2026-12-08");
  key("l");
  expect(devStorage(localStorage, "demo").loadPrefs().calendar?.view).toBe("agenda");
  expect(host.querySelector(".v2-unscheduled")).toBeNull();
  click(button("显示更多"));
  expect(find(".v2-agenda").textContent).toContain("12月31日");
});

it("Ctrl、Shift、Ctrl+A、右键批量菜单、普通点击和 Esc", () => {
  calendar();
  click(row("patch", backlog()), { ctrlKey: true });
  click(row("climate", backlog()), { shiftKey: true });
  expect(store.getState().selection.ids).toEqual(["patch", "due", "climate"]);
  event(row("due", backlog()), "contextmenu", { button: 2 });
  click(button("优先级", find(".v2-menu")));
  click(button("高", find("[data-batch-popup]")));
  expect(get("due").priority).toBe(3);
  expect(get("climate").priority).toBe(3);
  undo();
  key("a", true);
  expect(store.getState().selection.ids.length).toBeGreaterThan(3);
  expect(store.getState().selection.ids).not.toContain(get("dropped").id);
  key("Escape");
  expect(store.getState().selection.ids).toEqual([]);
  click(row("patch", backlog()), { ctrlKey: true });
  click(row("climate", backlog()));
  expect(store.getState().selection.ids).toEqual([]);
  expect(store.getState().openTaskId).toBe("climate");
});

it("搜索防抖后分组，键盘打开详情并保留日历", async () => {
  calendar();
  key("k", true);
  const input = find('input[type="search"]') as HTMLInputElement;
  expect(document.activeElement).toBe(input);
  expect(host.querySelector(".v2-search-results")).toBeNull();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "收益表");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(host.querySelector(".v2-search-results")).toBeNull();
  await act(() => new Promise(resolve => setTimeout(resolve, 110)));
  expect(find(".v2-search-results").textContent).toContain("评论");
  key("ArrowDown", false, input);
  key("Enter", false, input);
  expect(store.getState().openTaskId).toBeTruthy();
  expect(store.getState().view.page).toBe("calendar");
  expect(host.querySelector('input[type="search"]')).toBeNull();
});
