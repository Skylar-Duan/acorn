import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AppData } from "../../src/core/model";
import { migrate8to9 } from "../../src/core/v9/migrate8to9";

const fixture = "tests/fixtures/v8-real.json";
const exists = existsSync(fixture);
if (!exists) console.info("真实快照样本缺失，跳过该组。可在工程目录运行 npx vite-node scripts/make-v8-fixture.ts 生成。");

describe.skipIf(!exists)("真实账本对账", () => {
  const load = () => JSON.parse(readFileSync(fixture, "utf8")) as AppData;
  const opts = { now: "2026-12-08T00:00:00.000Z", projectize: "numbered" as const };

  it("逐项对账，体积低于 5 MiB，迁移两次结果相同", () => {
    const source = load();
    const run = migrate8to9(source, opts);
    const { data, report } = run;
    const dissolved = report.projects.filter(p => p.dissolvedTaskId).length;
    expect(report.counts).toMatchObject({ v8Tasks: 86, v8Subtasks: 516, v9Tasks: 602 - dissolved });
    // 有效删除 = 13 条自己进回收站 + 1 条母任务在回收站、自己没单独删的子任务（v9 按同一 deletedAt 级联）
    expect(report.before).toEqual({ done: 248, dropped: 8, deleted: 14, habits: 2, images: 22, chars: 20171 });
    const inherited = data.tasks.filter(t => t.legacy?.v8DeletedWithParent);
    expect(inherited).toHaveLength(1);
    expect(inherited[0].deletedAt).toBe(data.tasks.find(t => t.id === inherited[0].parentId)?.deletedAt);
    expect(report.before).toEqual(report.after);
    expect(new TextEncoder().encode(JSON.stringify(data)).byteLength).toBeLessThan(5 * 1024 * 1024);
    expect(JSON.stringify(run)).toBe(JSON.stringify(migrate8to9(source, opts)));
  });
  it("符合条件的编号母任务归入项目，19 条活跃记录和 1 条回收站记录切分", () => {
    const source = load();
    const { data, report } = migrate8to9(source, opts);
    const projects = report.projects.filter(p => p.code);
    const numbered = source.tasks.filter(t => !t.deletedAt && /^\d{2}(?:\s+.+)?$/.test(t.title));
    const eligible = numbered.filter(t => t.subtasks.some(s => !s.done && !s.droppedAt && !s.deletedAt));
    expect(projects.map(p => p.code)).toEqual([...new Set(eligible.map(t => t.title.slice(0, 2)))].sort());
    expect(projects.flatMap(p => p.fromTaskIds).sort()).toEqual(eligible.map(t => t.id).sort());
    for (const task of numbered.filter(t => !eligible.includes(t))) expect(data.tasks.some(t => t.id === task.id)).toBe(true);
    const split = new Map(report.splits.map(s => [s.taskId, s]));
    const recycled = data.tasks.filter(t => t.deletedAt && split.has(t.id));
    expect(recycled.map(t => t.id)).toEqual(["mvg5bkf7-h9-ox8"]);
    expect(report.splits.length - recycled.length).toBe(19);
    for (const task of data.tasks) {
      const item = split.get(task.id);
      if (!item) continue;
      const replies = task.timeline!.filter(e => e.id.startsWith("v8:" + task.id + ":reply:"));
      expect(task.title + replies.map(e => String(e.v8Separator) + e.text).join("")).toBe(item.before);
    }
  });
});
