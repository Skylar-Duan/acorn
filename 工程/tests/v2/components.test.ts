import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildIndex } from "../../src/core/v9/derive";
import { demoData } from "../../src/v2/devData";
import { createStore9, useV2, V2Store } from "../../src/v2/store9";
import { AddTask } from "../../src/v2/ui/AddTask";
import { NextUp } from "../../src/v2/ui/NextUp";
import { Row, V2Actions } from "../../src/v2/ui/Row";

const today = "2026-12-08";
const now = new Date(2026, 11, 8, 12);
const data = demoData(now);
const index = buildIndex(data);
let root: Root;
let container: HTMLDivElement;
let store: ReturnType<typeof createStore9>;
const actions = { schedule: vi.fn(), contextMenu: vi.fn() };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  store = createStore9(data, { load: () => null, save: () => {} }, () => now);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function render(...children: React.ReactNode[]) {
  act(() => root.render(h(V2Store.Provider, { value: store }, h(V2Actions.Provider, { value: actions }, ...children))));
}
function button(label: string) {
  return Array.from(container.querySelectorAll("button")).find(node =>
    node.getAttribute("aria-label") === label || node.textContent?.trim() === label)!;
}
function click(label: string) { act(() => button(label).click()); }
function Draft() {
  return useV2(s => s.addTask) ? h(AddTask, { today, index }) : null;
}

describe("C1 交互", () => {
  it("添加任务实时显示去向，手改去向清理相应字段，标题按原样保存", () => {
    store.getState().openAdd(today);
    store.getState().changeDraft({ title: "~明天 /16", scheduledTime: "08:00", projectId: "acorn", coProjects: ["personal98"] });
    render(h(Draft));
    expect(button("日程 · 12月8日").getAttribute("aria-pressed")).toBe("true");
    click("规划");
    expect(button("规划").getAttribute("aria-pressed")).toBe("true");
    expect(store.getState().addTask?.scheduledTime).toBeUndefined();
    click("随手记");
    expect(button("随手记").getAttribute("aria-pressed")).toBe("true");
    expect(store.getState().addTask?.projectId).toBeUndefined();
    expect(store.getState().addTask?.coProjects).toBeUndefined();
    click("回车保存");
    expect(store.getState().data.tasks.slice(-1)[0]).toMatchObject({ title: "~明天 /16" });
    expect(store.getState().data.tasks.slice(-1)[0]).not.toHaveProperty("scheduledOn");
  });

  it("等待中的圈不会完成，勾掉前置才显示做完之后，超时不记稍后", () => {
    vi.useFakeTimers();
    const mobile = index.byId.get("mobile")!;
    const phone = index.byId.get("phone")!;
    render(h(Row, { task: mobile, index, today }), h(Row, { task: phone, index, today }));
    click("完成 " + mobile.title);
    expect(store.getState().data).toBe(data);
    expect(store.getState().toast?.text).toBe("还有前置没做完");
    click("完成 " + phone.title);
    render(h(NextUp, { today, index: buildIndex(store.getState().data), picking: false }));
    expect(container.textContent).toContain("因为它完成了，这 2 件现在可以开始");
    act(() => vi.advanceTimersByTime(10_000));
    expect(container.textContent).toBe("");
    expect(store.getState().prefs.dismissed).toEqual({});
  });
});
