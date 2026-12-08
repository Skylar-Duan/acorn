// Claude 核查时补的刁钻用例（12-08）：标题切分的各种写法、完结项目归档、合并后的回收站级联、子任务未知字段
import { describe, expect, it } from "vitest";
import { migrate, newTask, type AppData } from "../../src/core/model";
import { migrate8to9 } from "../../src/core/v9/migrate8to9";
import { mergeData9 } from "../../src/core/v9/merge9";
import { buildIndex } from "../../src/core/v9/derive";
import { softDelete, createTask } from "../../src/core/v9/ops";

const opts = { now: "2026-12-08T00:00:00.000Z", projectize: "numbered" as const };
const T0 = "2026-10-01T00:00:00.000Z";
function v8(tasks: ReturnType<typeof newTask>[]): AppData {
  return migrate({ version: 8, lists: [{ id: "L", name: "产品", color: "moss", order: 0, updatedAt: T0 }], tasks, sessions: [], graveyard: [] });
}
function sub(id: string, title: string, extra: Record<string, unknown> = {}) {
  return { id, title, done: false, due: null, dueTime: null, priority: null, doneAt: null, droppedAt: null, ...extra };
}

describe("Claude 核查补充", () => {
  it("回复标记：半角冒号、繁体、补充都切；句中出现、首行出现不切；CRLF 原样可复原", () => {
    const mother = newTask({
      id: "m", title: "母", createdAt: T0, updatedAt: T0, listId: "L",
      subtasks: [
        sub("a", "改字体\n回复: 还是太小"),
        sub("b", "做图标\r\n補充：要圆角\r\n回应：已改"),
        sub("c", "我说回复：这不是标记"),
        sub("d", "回复：首行就是"),
        sub("e", "多行描述\n第二行没有标记"),
      ],
    });
    const { data, report } = migrate8to9(v8([mother]), opts);
    const by = new Map(data.tasks.map(t => [t.id, t]));
    expect(by.get("a")!.title).toBe("改字体");
    expect(by.get("a")!.timeline!.map(e => e.text)).toEqual(["回复: 还是太小"]);
    expect(by.get("b")!.title).toBe("做图标");
    expect(by.get("b")!.timeline!.map(e => e.text)).toEqual(["補充：要圆角", "回应：已改"]);
    expect(by.get("c")!.title).toBe("我说回复：这不是标记");
    expect(by.get("d")!.title).toBe("回复：首行就是");
    expect(by.get("e")!.title).toBe("多行描述\n第二行没有标记");
    expect(report.warnings.some(w => w.includes("d"))).toBe(true);
    for (const s of report.splits) {
      const t = by.get(s.taskId)!;
      const replies = t.timeline!.filter(e => e.id.includes(":reply:"));
      expect(t.title + replies.map(e => String(e.v8Separator ?? "") + e.text).join("")).toBe(s.before);
    }
    expect(report.before).toEqual(report.after);
  });

  it("没有未完成子任务保留母任务；有未完成子任务的完结项目归档", () => {
    const done = newTask({ id: "x", title: "12 弘齐网站", done: true, doneAt: T0, createdAt: T0, updatedAt: T0, subtasks: [sub("x1", "一步")] });
    const open = newTask({ id: "y", title: "16 橡果开发", createdAt: T0, updatedAt: T0, subtasks: [sub("y1", "下一步")] });
    const empty = newTask({ id: "z", title: "98", createdAt: T0, updatedAt: T0, subtasks: [sub("z1", "一步", { done: true })] });
    const { data } = migrate8to9(v8([done, open, empty]), opts);
    expect(data.projects.find(p => p.code === "12")?.archived).toBe(true);
    expect(data.projects.find(p => p.code === "16")?.archived).toBeUndefined();
    expect(data.tasks.find(t => t.id === "y1")?.projectId).toBe(data.projects.find(p => p.code === "16")?.id);
    expect(data.projects.find(p => p.code === "98")).toBeUndefined();
    expect(data.tasks.find(t => t.id === "z1")?.parentId).toBe("z");
  });

  it("子任务上的未知字段进 legacy，一个不丢", () => {
    const t = newTask({ id: "t", title: "普通", createdAt: T0, updatedAt: T0, subtasks: [sub("s", "子", { zzz: { deep: 1 }, listIds: ["L"] })] });
    const { data } = migrate8to9(v8([t]), opts);
    const s = data.tasks.find(x => x.id === "s")!;
    expect(s.legacy).toMatchObject({ zzz: { deep: 1 }, listIds: ["L"] });
  });

  it("一台删了母任务、另一台同时加了子任务：合并后新子任务不算活着，恢复母任务不会误带它", () => {
    const { data: base } = migrate8to9(v8([newTask({ id: "m", title: "母", createdAt: T0, updatedAt: T0, subtasks: [sub("c1", "旧子")] })]), opts);
    const a = softDelete(base, "m", { now: "2026-12-08T01:00:00.000Z", by: "me" });
    const b = createTask(base, { title: "新子", parentId: "m" }, { now: "2026-12-08T01:00:01.000Z", by: "me" });
    const { data: merged } = mergeData9(a, b, "2026-12-08T02:00:00.000Z");
    const ix = buildIndex(merged);
    const fresh = merged.tasks.find(t => t.title === "新子")!;
    expect(fresh.deletedAt).toBeUndefined();
    expect(ix.isAlive(fresh)).toBe(false);
    expect(ix.roots(null).map(t => t.id)).not.toContain("m");
  });
});
