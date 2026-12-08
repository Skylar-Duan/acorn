import { describe, expect, it } from "vitest";
import fixture from "../fixtures/v8-synthetic.json";
import type { AppData } from "../../src/core/model";
import { migrate8to9, type MigrationOptions } from "../../src/core/v9/migrate8to9";

const input = fixture as unknown as AppData;
const opts: MigrationOptions = { now: "2026-12-08T08:00:00.000Z", projectize: "numbered" };

describe("v8 到 v9", () => {
  it("结构变更、日期移至历史字段、优先级和循环保留，旧状态不补时间", () => {
    const { data, report } = migrate8to9(input, opts);
    const plain = data.tasks.find(t => t.id === "plain")!;
    const sub = data.tasks.find(t => t.id === "s-plain")!;
    expect(plain).toMatchObject({
      title: "原标题\n没有标记", priority: 2, postponeCount: 2,
      legacy: { v8: { due: "2026-12-06", dueTime: "08:00", reminder: "2026-12-06T07:30" }, tags: ["标签"], focusMinutes: 15, zzz: 1 },
      timeline: [{ kind: "comment", text: "原备注\n", migrated: true, at: plain.createdAt }],
    });
    expect(sub).toMatchObject({ parentId: "plain", priority: 0, status: "dropped", deletedAt: fixture.tasks[3].updatedAt });
    expect(sub.title).toBe("回复：从第一行开始\n补充：仍不切");
    expect(plain).not.toHaveProperty("due");
    expect(plain).not.toHaveProperty("scheduledOn");
    expect(plain).not.toHaveProperty("reminder");
    expect(data.tasks.find(t => t.id === "habit")?.checkIns).toEqual(["2026-12-05", "2026-12-06"]);
    const step = data.tasks.find(t => t.id === "step")!;
    expect(step).toMatchObject({ status: "done", repeat: { kind: "workday" }, legacy: { listIds: ["work"], zzz: 1 } });
    expect(step).not.toHaveProperty("doneAt");
    expect(step.scheduledOn).toBe("2026-12-08");
    expect(report.datesCleared).toEqual({ count: 1 });
    expect(report.datesKept.repeating).toMatchObject([{ id: "step", scheduledOn: "2026-12-08" }]);
    expect(report.warnings).toEqual([expect.stringContaining("id 冲突"), expect.stringContaining("第一行")]);
  });
  it("编号相同从有未完成子任务的母任务命名，消解母任务并保留顺序", () => {
    const tasks = input.tasks.map(t => ["company", "done11"].includes(t.id) ?
      { ...t, subtasks: [...t.subtasks, { ...input.tasks[0].subtasks[0], id: t.id + "-open", done: false }] } : t);
    const { data, report } = migrate8to9({ ...input, tasks }, opts);
    expect(data.projects.map(p => [p.code, p.name, p.order])).toEqual([[undefined, "工作", 1], ["11", "公司任务", 2], [undefined, "个人", 3]]);
    const project = data.projects[1];
    expect(project).toMatchObject({ color: "moss", legacy: { listId: "work", task: { id: "company", notes: "消解后的备注", who: ["Skylar", "Claude"] } } });
    expect(data.tasks.find(t => t.id === "company")).toBeUndefined();
    expect(data.tasks.find(t => t.id === "done11")).toMatchObject({ projectId: project.id, status: "done" });
    expect(data.tasks.find(t => t.id === "step")).toMatchObject({ projectId: project.id, order: 0 });
    expect(data.tasks.find(t => t.id === "step")).not.toHaveProperty("parentId");
    expect(report.projects[1]).toMatchObject({ fromTaskIds: ["company", "done11"], topLevelCount: 3 });
    expect(migrate8to9(input, { ...opts, projectize: ["98"] }).data.projects).toHaveLength(2);
    expect(data.tasks.find(t => t.id === "num98")).not.toHaveProperty("projectId");
  });
  it("人员映射、未知顶层字段、设置、专注、墓碑和图片状态原样保留", () => {
    const { data, report } = migrate8to9(input, opts);
    expect(data.people).toMatchObject([
      { id: "me", name: "Skylar" }, { id: "ai:claude" }, { id: "ai:codex" },
      { id: "person:李哥", color: "moss", icon: "person", order: 3 },
    ]);
    const step = data.tasks.find(t => t.id === "step");
    expect(step?.requester).toEqual(["person:李哥", "ai:codex"]);
    expect(step).not.toHaveProperty("owner");
    for (const key of ["sessions", "settings", "imageSync", "profiles", "graveyard"] as const) expect(data[key]).toEqual(input[key]);
    expect(data.futureEnvelope).toEqual(fixture.futureEnvelope);
    expect(report.before).toEqual(report.after);
    expect(report.counts.v9Tasks).toBe(report.counts.v8Tasks + report.counts.v8Subtasks);
  });
  it.each(["回复", "回應", "回应", "审核", "審核", "这一轮补充", "這一輪補充", "补充", "補充"])("完整识别标记 %s 和两种冒号", mark => {
    const title = "主标题\r\n   \r\n" + mark + ":保留这行\r\n续行\r\n" + mark + "：末尾\n";
    const withTitle = { ...input, tasks: [{ ...input.tasks[3], subtasks: [], title }] };
    const { data, report } = migrate8to9(withTitle, opts);
    const task = data.tasks[0];
    const replies = task.timeline!.slice(1);
    expect(task.title).toBe("主标题");
    expect(replies.map(e => e.text)).toEqual([mark + ":保留这行\r\n续行", mark + "：末尾\n"]);
    expect(Date.parse(replies[1].at) - Date.parse(replies[0].at)).toBe(1);
    expect(task.title + replies.map(e => String(e.v8Separator) + e.text).join("")).toBe(title);
    expect(report.before.chars).toBe(report.after.chars);
  });
  it("转换确定且幂等，重复转换也保留未来版本", () => {
    const a = migrate8to9(input, opts);
    expect(JSON.stringify(migrate8to9(input, opts))).toBe(JSON.stringify(a));
    expect(migrate8to9(a.data, opts).data).toBe(a.data);
    const future = { ...a.data, version: 11 };
    expect(migrate8to9(future, opts).data).toBe(future);
  });
});
