import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildIndex } from "../../src/core/v9/derive";
import { newEntry } from "../../src/core/v9/model9";
import { demoData } from "../../src/v2/devData";
import { Shell } from "../../src/v2/Shell";
import { createStore9, devStorage, V2Store } from "../../src/v2/store9";

const now = new Date(2026, 11, 8, 12);
const fixture = demoData(now);
let host: HTMLDivElement;
let root: Root;
let store: ReturnType<typeof createStore9>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  store = createStore9(fixture, devStorage(localStorage, "demo"), () => now);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount() { act(() => root.render(h(V2Store.Provider, { value: store }, h(Shell)))); }
function show(id: string) { act(() => store.getState().openTask(id)); }
function navigate(project: string) { act(() => store.getState().navigate({ project })); }
function get(id: string) { return store.getState().data.tasks.find(task => task.id === id)!; }
function detail() { return host.querySelector<HTMLElement>(".v2-detail")!; }
function find<T extends Element = HTMLElement>(selector: string, scope: ParentNode = host) {
  const element = scope.querySelector<T>(selector);
  if (!element) throw new Error("找不到 " + selector);
  return element;
}
function button(label: string, scope: ParentNode = host) {
  const element = [...scope.querySelectorAll("button")].find(node =>
    node.getAttribute("aria-label") === label || node.textContent?.trim() === label);
  if (!element) throw new Error("找不到按钮 " + label);
  return element;
}
function click(label: string, scope?: ParentNode) { act(() => button(label, scope).click()); }
function key(element: EventTarget, name: string, ctrlKey = false) {
  act(() => element.dispatchEvent(new KeyboardEvent("keydown", { key: name, ctrlKey, bubbles: true, cancelable: true })));
}
function fill(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function gesture(type: string, element: Element, x = 0, y = 0) {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });
  Object.assign(event, { dataTransfer: { setData() {}, effectAllowed: "" }, pointerId: 1 });
  act(() => element.dispatchEvent(event));
}
function dragTask(id: string, target: string, y = 50) {
  const row = find('[data-task="' + target + '"]', detail());
  vi.spyOn(row, "getBoundingClientRect").mockReturnValue({ top: 0, height: 100 } as DOMRect);
  gesture("dragstart", find('[data-task="' + id + '"] .v2-grip', detail()));
  gesture("dragover", row, 0, y);
  gesture("drop", row, 0, y);
}
function undo() { act(() => store.getState().undo()); }

describe("C2 详情", () => {
  it("各项属性各入一步历史，母子项目继承并拒绝直接修改", () => {
    mount();
    show("phone");
    const cases = [
      ["负责人", "Claude", "owner", "ai:claude"],
      ["验收人", "Skylar", "reviewer", "me"],
      ["优先级", "高", "priority", 3],
      ["项目", "11 公司任务", "projectId", "company"],
      ["日期", "明天", "scheduledOn", "2026-12-09"],
      ["截止日期", "今天", "due", "2026-12-08"],
    ] as const;
    for (const [label, choice, field, value] of cases) {
      click(label, detail());
      click(choice, find(".v2-attribute-picker", detail()));
      expect(get("phone")[field]).toBe(value);
      expect(store.getState().past).toHaveLength(1);
      undo();
    }
    for (const [label, selector, field, value] of [
      ["协办方", 0, "coProjects", "company"],
      ["提出人", 0, "requester", "me"],
    ] as const) {
      click(label, detail());
      act(() => detail().querySelectorAll<HTMLInputElement>(".v2-attribute-picker input[type=checkbox]")[selector].click());
      expect(get("phone")[field]).toEqual([value]);
      expect(store.getState().past).toHaveLength(1);
      key(find(".v2-attribute > button[aria-expanded=true]", detail()), "Escape");
      undo();
    }
    click("重复", detail());
    click("每天", find(".v2-attribute-picker", detail()));
    act(() => find<HTMLFormElement>(".v2-repeat", detail()).requestSubmit());
    expect(get("phone").repeat).toEqual({ kind: "daily", every: 1 });
    expect(store.getState().past).toHaveLength(1);
    undo();
    show("patch-fix");
    click("协办方", detail());
    expect(store.getState().toast?.text).toBe("子任务跟随母任务的项目");
    expect(detail().querySelector(".v2-attribute-picker")).toBeNull();
  });

  it("任务标题可提交、可撤销，Esc 结束编辑后再关闭详情，箭头在当前页换任务", () => {
    mount();
    navigate("acorn");
    click("C 期设计稿", find("main"));
    click("C 期设计稿", detail());
    const input = find<HTMLInputElement>('[aria-label="修改标题"]', detail());
    fill(input, "新的设计稿");
    key(input, "ArrowDown");
    expect(store.getState().openTaskId).toBe("design");
    key(input, "Enter");
    expect(get("design").title).toBe("新的设计稿");
    undo();
    click("C 期设计稿", detail());
    key(find('[aria-label="修改标题"]', detail()), "Escape");
    expect(get("design").title).toBe("C 期设计稿");
    expect(store.getState().openTaskId).toBe("design");
    key(window, "ArrowDown");
    expect(store.getState().openTaskId).toBe("patch");
    key(window, "Escape");
    expect(host.querySelector(".v2-detail")).toBeNull();
  });

  it("按顺序拦截第二步，子任务可移入与排序，拒绝移入后代，可连续添加", () => {
    mount();
    show("report");
    act(() => store.getState().updateTask("report1", { priority: 1 }));
    const first = get("report1");
    act(() => store.getState().change(data => ({
      ...data, tasks: data.tasks.map(task => task.id === first.id ? { ...task, status: "todo" } : task),
    })));
    click("完成 完成初稿", detail());
    expect(store.getState().toast?.text).toBe("前置任务未完成");
    expect(get("report2").status).toBe("review");
    dragTask("report2", "report2a");
    expect(store.getState().toast?.text).toBe("不能移到自己或自己的子任务下");
    dragTask("report3", "report2");
    expect(get("report3").parentId).toBe("report2");
    undo();
    dragTask("report2", "report4", 95);
    expect(buildIndex(store.getState().data).children("report").slice(-1)[0]?.id).toBe("report2");
    undo();
    click("＋ 添加子任务", detail());
    const input = find<HTMLInputElement>('input[placeholder="添加子任务"]', detail());
    for (const title of ["初审", "校对"]) {
      fill(input, title);
      act(() => input.form!.requestSubmit());
      expect(input.value).toBe("");
    }
    expect(buildIndex(store.getState().data).children("report").slice(-2).map(task => task.title)).toEqual(["初审", "校对"]);
    key(input, "Escape");
    expect(detail().querySelector('input[placeholder="添加子任务"]')).toBeNull();
  });

  it("前置选择中成环的候选不可用，可添加后续再删除", () => {
    mount();
    show("phone");
    click("＋ 添加前置任务", detail());
    const choice = [...detail().querySelectorAll("button")].find(node => node.textContent?.includes("C 期新界面会形成循环依赖"))!;
    expect(choice.disabled).toBe(true);
    const search = find<HTMLInputElement>('input[placeholder="添加前置任务"]', detail());
    fill(search, "确认活动");
    click("确认活动场地", find(".v2-relation-choices", detail()));
    expect(get("phone").after).toEqual(["foundation", "late"]);
    click("删除 前置任务 · 确认活动场地", detail());
    expect(get("phone").after).toEqual(["foundation"]);
    click("＋ 添加后续任务", detail());
    click("项目记账", find(".v2-relation-choices", detail()));
    expect(get("budget").after).toEqual(["phone"]);
  });

  it.each(["通过", "附条件通过", "退回"] as const)("验收「%s」结果正确且可撤销", decision => {
    mount();
    show("report2");
    const review = find(".v2-review-bar", detail());
    click(decision === "通过" ? decision : decision + "…", review);
    if (decision !== "通过") {
      expect(button(decision, review).disabled).toBe(true);
      fill(find<HTMLInputElement>("input", review), "核对来源");
      click(decision, review);
    }
    const task = get("report2");
    expect(task.status).toBe(decision === "退回" ? "todo" : "done");
    expect(task.owner).toBe("ai:claude");
    if (decision === "附条件通过") {
      const fix = task.timeline?.slice(-1)[0]?.fixTaskId;
      expect(fix && get(fix)).toMatchObject({ title: "待补：核对来源", parentId: "report" });
      click("待补：核对来源", detail());
      expect(store.getState().openTaskId).toBe(fix);
    }
    undo();
    expect(get("report2").status).toBe("review");
  });

  it("Ctrl+Enter 发评论，自有评论能编辑和删除，其他人的评论只读", () => {
    act(() => store.getState().change(data => ({
      ...data, tasks: data.tasks.map(task => task.id === "phone" ? {
        ...task, timeline: [newEntry("ai:claude", "comment", "另一位的评论")],
      } : task),
    })));
    mount();
    show("phone");
    const input = find<HTMLTextAreaElement>(".v2-composer textarea", detail());
    fill(input, "第一行\n第二行");
    key(input, "Enter");
    expect(get("phone").timeline).toHaveLength(1);
    key(input, "Enter", true);
    expect(input.value).toBe("");
    expect(get("phone").timeline?.find(entry => entry.by === "me")?.text).toBe("第一行\n第二行");
    const articles = [...detail().querySelectorAll("article")];
    expect(articles.find(article => article.textContent?.includes("另一位的评论"))?.querySelectorAll("button")).toHaveLength(0);
    click("编辑", detail());
    const edit = find<HTMLTextAreaElement>('textarea[aria-label="编辑"]', detail());
    fill(edit, "已更新");
    key(edit, "Enter", true);
    expect(get("phone").timeline?.find(entry => entry.by === "me")?.text).toBe("已更新");
    click("删除", find(".v2-entry-actions", detail()));
    expect(get("phone").timeline?.map(entry => entry.by)).toEqual(["ai:claude"]);
  });
});

describe("C2 项目页", () => {
  it("协办双方显示同一棵树，负责人标签反转，视图偏好按项目保存", () => {
    mount();
    navigate("acorn");
    expect(find('[data-task="patch"]').textContent).toContain("协办方 98 个人事务");
    click("数据底座补丁 · 子任务");
    expect(find('[data-task="patch-fix"]').textContent).toContain("协办方 98 个人事务");
    navigate("personal98");
    expect(find('[data-task="patch"]').textContent).toContain("负责方 16 橡果");
    expect(find('[data-task="patch-fix"]').textContent).toContain("负责方 16 橡果");
    click("看板");
    expect(devStorage(localStorage, "demo").loadPrefs().projects?.personal98?.view).toBe("board");
    navigate("acorn");
    expect(button("列表").getAttribute("aria-pressed")).toBe("true");
  });

  it("看板四列可流转，等待中及缺验收人会拦截", () => {
    mount();
    navigate("acorn");
    click("看板");
    const drop = (id: string, column: string) => {
      gesture("dragstart", find('[data-task="' + id + '"]'));
      gesture("drop", find('[data-column="' + column + '"]'));
    };
    drop("mobile", "doing");
    expect(store.getState().toast?.text).toBe("前置任务未完成");
    drop("mobile", "done");
    expect(get("mobile").status).toBe("todo");
    drop("phone", "review");
    expect(store.getState().toast?.text).toBe("请先设置验收人");
    drop("phone", "doing");
    expect(get("phone").status).toBe("doing");
    drop("phone", "todo");
    act(() => store.getState().updateTask("phone", { reviewer: "me" }));
    drop("phone", "review");
    expect(get("phone").status).toBe("review");
    drop("phone", "done");
    expect(get("phone").status).toBe("done");
    expect(store.getState().nextUp?.ids).toEqual(["mobile", "regression"]);
  });

  it("关系图加线与键盘删线，手动位置落盘并可以自动排列或撤销", () => {
    mount();
    navigate("acorn");
    click("关系图");
    const canvas = find(".v2-graph");
    Object.assign(canvas, { setPointerCapture() {} });
    const target = find('[data-graph-task="budget"] .v2-node-title');
    const original = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => target });
    try {
      gesture("pointerdown", find('[data-graph-task="phone"] .v2-line-port'), 50, 30);
      gesture("pointermove", canvas, 150, 132);
      gesture("pointerup", canvas, 150, 132);
      expect(get("budget").after).toEqual(["phone"]);
    } finally {
      if (original) Object.defineProperty(document, "elementFromPoint", original);
      else Reflect.deleteProperty(document, "elementFromPoint");
    }
    const addedEdge = [...canvas.querySelectorAll<SVGGElement>("[data-edge]")]
      .find(edge => edge.dataset.edge === JSON.stringify(["phone", "budget"]))!;
    gesture("click", addedEdge);
    key(window, "Delete");
    expect(get("budget").after).toBeUndefined();
    gesture("pointerdown", target, 50, 30);
    gesture("pointermove", canvas, 100, 90);
    gesture("pointerup", canvas, 100, 90);
    const position = devStorage(localStorage, "demo").load()?.projects.find(p => p.id === "acorn")?.layout?.budget;
    expect(position?.x).toBeGreaterThan(50);
    click("自动排列");
    expect(store.getState().data.projects.find(p => p.id === "acorn")?.layout).toEqual({});
    undo();
    expect(store.getState().data.projects.find(p => p.id === "acorn")?.layout?.budget).toEqual(position);
  });
});
