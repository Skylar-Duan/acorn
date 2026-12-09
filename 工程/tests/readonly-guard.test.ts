import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReadOnlyLedger, READ_ONLY_NOTICE } from "../src/components/ReadOnlyLedger";
import { DATA_VERSION, defaultData, READ_ONLY_FROM, READ_ONLY_MESSAGE } from "../src/core/model";
import { addTask, appStore, flushSave, initStore, isReadOnly, requestSave, undo } from "../src/core/store";
import { restoreFromCloud } from "../src/core/wipe";
import { syncNow, syncNowChecked, syncStore } from "../src/core/syncCtl";
import { readOnlyJsonFile } from "../src/core/transfer";

const DISK = "acorn-data";
const v9 = {
  version: READ_ONLY_FROM,
  projects: [{ id: "p1", name: "测试项目" }],
  tasks: [
    { id: "parent", projectId: "p1", title: "整理计划", scheduledOn: "2026-12-09" },
    { id: "child", projectId: "p1", parentId: "parent", title: "核对日期", due: "2026-12-11" },
    { id: "deleted", title: "已删除的测试任务", deletedAt: "2020-01-01" },
    { id: "inbox", title: "记录想法" },
  ],
  graveyard: [{ id: "expired-tombstone", at: "2020-01-01" }],
  futureField: { nested: [null, 23] },
};

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status });
}

function connect() {
  syncStore.setState({
    session: { email: "test@example.test", token: "test-token", rev: 1, syncedAt: null },
    phase: "idle", needsUpgrade: false, dirty: false,
  });
}

function vault(data: unknown) {
  return response({ data, rev: 2, updatedAt: null });
}

describe("1.x 的新版账本只读保护", () => {
  beforeEach(() => {
    appStore.setState({ ...appStore.getInitialState(), data: defaultData() }, true);
    syncStore.setState(syncStore.getInitialState(), true);
    localStorage.clear();
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  it("从本机打开新版账本，只展示按项目分组的标题与日期，导出原封不动", async () => {
    const original = JSON.stringify(v9);
    localStorage.setItem(DISK, original);
    await initStore();
    const book = appStore.getState().dataFromNewer?.book;
    expect(book).toBeDefined();
    const screen = renderToStaticMarkup(createElement(ReadOnlyLedger, { book: book! }));
    expect(screen).toContain(READ_ONLY_NOTICE);
    expect(screen).toContain("检查更新");
    expect(screen).toContain("导出");
    expect(screen).toMatch(/测试项目.*整理计划.*2026-12-09.*核对日期.*2026-12-11/u);
    expect(screen).not.toContain("已删除的测试任务");
    expect(JSON.parse(readOnlyJsonFile(book!, "1.x")).data).toEqual(v9);

    addTask({ title: "拦下" });
    undo();
    requestSave();
    await flushSave();
    expect(appStore.getState().ui.toast?.msg).toBe(READ_ONLY_MESSAGE);
    expect(localStorage.getItem(DISK)).toBe(original);

    connect();
    const fetch = vi.fn(async () => vault(defaultData()));
    vi.stubGlobal("fetch", fetch);
    await syncNow();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/api/sync"), expect.objectContaining({ method: "GET" }));
    expect(appStore.getState().dataFromNewer?.book?.data).toEqual(v9);
  });

  it("同步拉到新版时跳过旧版合并和 PUT，保留本机文件和原样导出", async () => {
    const original = JSON.stringify(defaultData());
    localStorage.setItem(DISK, original);
    await initStore();
    connect();
    const fetch = vi.fn(async () => vault({ app: "acorn", schema: 8, data: v9 }));
    vi.stubGlobal("fetch", fetch);

    await syncNow();
    expect(isReadOnly()).toBe(true);
    addTask({ title: "不允许保存" });
    await flushSave();
    expect(await syncNowChecked()).toEqual({ ok: false, why: READ_ONLY_MESSAGE });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ method: "GET" }));
    expect(localStorage.getItem(DISK)).toBe(original);
    expect(JSON.parse(readOnlyJsonFile(appStore.getState().dataFromNewer!.book!, "1.x")).data).toEqual(v9);
  });

  it("旧版 PUT 碰到版本冲突后，如果重拉发现新版就立即停推", async () => {
    appStore.setState({ loaded: true });
    connect();
    const fetch = vi.fn()
      .mockResolvedValueOnce(vault(defaultData()))
      .mockResolvedValueOnce(response({ error: "conflict" }, 409))
      .mockResolvedValueOnce(vault(v9));
    vi.stubGlobal("fetch", fetch);
    await syncNow();
    expect(fetch.mock.calls.map(([, options]) => options.method)).toEqual(["GET", "PUT", "GET"]);
    expect(isReadOnly()).toBe(true);
    expect(localStorage.getItem(DISK)).toBeNull();
  });

  it("从云端覆盖接到新版只改变当前显示，不动本机原账本", async () => {
    const original = JSON.stringify(defaultData());
    localStorage.setItem(DISK, original);
    await initStore();
    connect();
    vi.stubGlobal("fetch", vi.fn(async () => vault(v9)));
    await restoreFromCloud();
    expect(appStore.getState().dataFromNewer?.book?.data).toEqual(v9);
    expect(localStorage.getItem(DISK)).toBe(original);
  });

  it("切成只读前已在 v8 记下的改动仍留在本机，未与 v9 混存", async () => {
    await initStore();
    addTask({ title: "旧账本里的待存任务" });
    connect();
    vi.stubGlobal("fetch", vi.fn(async () => vault(v9)));
    await syncNow();
    addTask({ title: "只读后尝试添加" });
    await flushSave();
    const local = JSON.parse(localStorage.getItem(DISK)!);
    expect(local.version).toBe(DATA_VERSION);
    expect(local.tasks.map((task: { title: string }) => task.title)).toEqual(["旧账本里的待存任务"]);
    expect(appStore.getState().dataFromNewer?.book?.data).toEqual(v9);
  });

  it.each([7, DATA_VERSION])("本机 v%i 照常写盘与推送", async (version) => {
    localStorage.setItem(DISK, JSON.stringify({ ...defaultData(), version }));
    await initStore();
    expect(isReadOnly()).toBe(false);
    addTask({ title: "继续使用" });
    await flushSave();
    expect(localStorage.getItem(DISK)).toContain("继续使用");
    connect();
    const fetch = vi.fn().mockResolvedValueOnce(vault(null)).mockResolvedValueOnce(response({ rev: 3 }));
    vi.stubGlobal("fetch", fetch);
    await syncNow();
    expect(fetch.mock.calls.map(([, options]) => options.method)).toEqual(["GET", "PUT"]);
  });
});
