import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadDevData } from "../../src/v2/devData";
import { MobileShell } from "../../src/v2/mobile/MobileShell";
import { createStore9, devStorage, V2Store } from "../../src/v2/store9";

const now = new Date(2026, 11, 9, 11, 20);
let root: Root;
let host: HTMLElement;
let store: ReturnType<typeof createStore9>;
const state = () => store.getState();
const task = (id: string) => state().data.tasks.find(item => item.id === id)!;
const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
function element(selector: string) {
  const items = all(selector);
  const item = items[items.length - 1];
  if (!item) throw Error("缺少 " + selector);
  return item;
}
function button(label: string, selector = "button") {
  const item = all(selector).reverse().find(item => item.textContent?.trim() === label || item.getAttribute("aria-label") === label);
  if (!item) throw Error("缺少 " + label);
  return item;
}
const click = (item: HTMLElement) => act(() => item.click());
function pointer(item: HTMLElement, type: string, x: number, y: number) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperty(event, "pointerId", { value: 1 });
  act(() => item.dispatchEvent(event));
}
function drag(item: HTMLElement, x: number, y: number, dx: number, dy: number, hold = false) {
  Object.defineProperty(item, "clientWidth", { configurable: true, value: 300 });
  pointer(item, "pointerdown", x, y);
  if (hold) act(() => { vi.advanceTimersByTime(420); });
  pointer(item, "pointermove", x + dx, y + dy);
  pointer(item, "pointerup", x + dx, y + dy);
  act(() => { vi.advanceTimersByTime(130); });
}
function fill(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const row = (id: string) => element(`[data-task="${id}"] .m-row`);
const tab = (label: string) => click(button(label, ".m-nav button"));
const slide = (label?: string) => drag(element(label ? `.m-slide[aria-label="${label}"]` : ".m-slide"), 20, 20, 260, 0);
function dismissApprovalsAndReview() {
  for (let i = 0; i < 5; i++) drag(element(".m-decision"), 220, 20, -180, 0);
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const initial = await loadDevData("demo", now, true);
  vi.useFakeTimers();
  vi.setSystemTime(now);
  host = document.body.appendChild(document.createElement("div"));
  store = createStore9(initial, devStorage(localStorage, "demo", true), () => now);
  root = createRoot(host);
  act(() => root.render(h(V2Store.Provider, { value: store }, h(MobileShell))));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("行右滑完成一步撤销，等待中拒绝，纵向滚动不触发，左滑露出操作", () => {
  drag(row("home"), 30, 30, 160, 250);
  expect(task("home").status).toBe("todo");
  drag(row("home"), 30, 30, 160, 0);
  expect(task("home").status).toBe("done");
  expect(state().past).toHaveLength(1);
  click(button("撤销"));
  expect(task("home").status).toBe("todo");
  tab("规划");
  drag(row("release"), 30, 30, 160, 0);
  expect(state().toast?.text).toBe("前置任务未完成");
  expect(state().past).toHaveLength(0);
  drag(row("patch"), 220, 30, -160, 0);
  expect(button("移到项目…", ".m-row-actions button")).toBeTruthy();
});

it("安排先选后滑，日期在面板滑动确认才保存", () => {
  dismissApprovalsAndReview();
  const before = state().past.length;
  click(button("安排…", ".m-decision button"));
  expect(state().past).toHaveLength(before);
  slide("安排…");
  click(button("明天", ".m-sheet button"));
  expect(task("due").scheduledOn).toBeUndefined();
  slide("安排到 12月10日 周四");
  expect(task("due").scheduledOn).toBe("2026-12-10");
  expect(state().past).toHaveLength(before + 1);
  act(() => state().undo());
  expect(task("due").scheduledOn).toBeUndefined();
});

it("批准只执行勾选项，整条提议一步撤销", () => {
  click(element(".m-approval label:nth-child(3) input"));
  expect(state().data.proposals![0].status).toBe("待确认");
  slide("批准 2 项 · 拒绝 1 项");
  expect(state().past).toHaveLength(1);
  expect(state().data.proposals![0].changes.map(item => item.decision)).toEqual(["approved", "approved", "rejected"]);
  act(() => state().undo());
  expect(state().data.proposals![0].status).toBe("待确认");
});

it("规划长按再拖动，排序能撤销", () => {
  tab("规划");
  const target = row("due");
  const restore = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => target });
  try {
    drag(row("patch"), 90, 50, 0, 100, true);
    expect(task("patch").planRank).toBeGreaterThan(task("due").planRank!);
    expect(state().past).toHaveLength(1);
    act(() => state().undo());
    expect(task("patch").planRank).toBe(1024);
    drag(row("patch"), 90, 50, 0, 0, true);
    expect(button("移到项目…", ".m-sheet button")).toBeTruthy();
  } finally {
    if (restore) Object.defineProperty(document, "elementFromPoint", restore);
    else Reflect.deleteProperty(document, "elementFromPoint");
  }
});

it("日历空白预填，长按时间块改时间一次撤销", () => {
  tab("日历");
  const axis = element(".m-axis");
  act(() => axis.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: 13 * 56 })));
  expect(button("日期", ".m-sheet button").textContent).toContain("13:00");
  click(element(".m-backdrop"));
  act(() => { vi.advanceTimersByTime(200); });
  drag(element('[data-block="call"]'), 150, 300, 0, 56, true);
  expect(task("call").scheduledTime).toBe("15:00");
  expect(state().past).toHaveLength(1);
  act(() => state().undo());
  expect(task("call").scheduledTime).toBe("14:00");
});

it("详情属性各一步撤销，做完之后默认稍后", () => {
  click(row("phone"));
  click(button("＋", ".m-sheet .m-chip"));
  click(button("优先级", ".m-sheet .m-choice button"));
  click(button("高", ".m-sheet .m-choice button"));
  expect(task("phone").priority).toBe(3);
  expect(state().past).toHaveLength(1);
  act(() => state().undo());
  expect(task("phone").priority).toBeUndefined();
  click(element(".m-backdrop"));
  act(() => { vi.advanceTimersByTime(200); });
  drag(row("phone"), 30, 30, 160, 0);
  expect(all('.m-next-row .m-chip[aria-pressed="true"]').map(item => item.textContent)).toEqual(["稍后", "稍后"]);
  slide("确定");
  expect(state().past).toHaveLength(1);
});

it("添加到日程、规划、随手记，保存清空标题并保留面板", () => {
  click(element(".m-nav-plus"));
  const add = (title: string) => {
    const input = element(".m-add-input") as HTMLInputElement;
    fill(input, title);
    act(() => element("#m-add-task").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(input.value).toBe("");
    return state().data.tasks.find(item => item.title === title)!;
  };
  expect(add("C4 日程").scheduledOn).toBe("2026-12-09");
  click(button("规划", ".m-dest button"));
  click(button("16 橡果", ".m-choice button"));
  expect(add("C4 规划")).toMatchObject({ projectId: "acorn" });
  click(button("随手记", ".m-dest button"));
  expect(add("C4 随手记").scheduledOn).toBeUndefined();
  expect(state().past).toHaveLength(3);
});
