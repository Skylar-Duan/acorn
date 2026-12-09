import { describe, expect, it } from "vitest";
import { runTool9 } from "../../src/core/v9/aiTools9";
import { buildIndex } from "../../src/core/v9/derive";
import { mergeData9 } from "../../src/core/v9/merge9";
import { migrate8to9 } from "../../src/core/v9/migrate8to9";
import { defaultData9, newTask9, type AppData9, type RepeatRule9 } from "../../src/core/v9/model9";
import { complete, decideProposal } from "../../src/core/v9/ops";
import { nextOccurrence, weeklyProgress } from "../../src/core/v9/repeat9";
import { calendarEntries } from "../../src/v2/calendar/calendarModel";
import { todayLists } from "../../src/v2/select";
import { createStore9, devStorage } from "../../src/v2/store9";

const day = "2026-12-09";
const human = { by: "me", now: day + "T12:00:00" };
const ai = { ...human, by: "ai:claude" };
const rule: RepeatRule9 = { kind: "weeklyTimes", times: 2 };
const weekly = newTask9({ id: "weekly", title: "复习", repeat: rule, checkIns: ["2026-12-06", "2026-12-07"] });
const base: AppData9 = { ...defaultData9(human.now), tasks: [weekly, newTask9({ id: "task", title: "报告" })] };
const propose = () => runTool9(base, "acorn_propose_changes", { summary: "整理待办", changes: [
  { op: "retitle", id: "task", value: "新标题", reason: "范围已经调整" },
  { op: "drop", id: "task" },
  { op: "create_project", value: "新项目" },
] }, ai);

describe("每周次数", () => {
  it("以周一为界，同日再点取消，达标后下周重现", () => {
    expect(weeklyProgress(weekly, day)?.text).toBe("本周 1/2");
    const checked = complete(base, weekly.id, human);
    expect(checked.tasks).toHaveLength(2);
    expect(checked.tasks[0]).toMatchObject({ status: "todo", checkIns: ["2026-12-06", "2026-12-07", day] });
    expect(todayLists(checked, day).todo).toEqual([]);
    expect(todayLists(checked, "2026-12-14").todo).toHaveLength(1);
    expect(complete(checked, weekly.id, human).tasks[0].checkIns).toEqual(weekly.checkIns);
  });

  it("重复规则不生成日期，用户主动安排时日历只显示一次", () => {
    const scheduled = { ...weekly, scheduledOn: day };
    const rows = [scheduled];
    expect(nextOccurrence(rule, day)).toBeUndefined();
    const entries = calendarEntries(rows, buildIndex({ tasks: rows }), "2026-12-01", "2026-12-31");
    expect([...entries.keys()]).toEqual([day]);
  });

  it("转换保留未知规则，合并取打卡日期并集", () => {
    const unknown = { kind: "未来规则", setting: [1, 2] } as unknown as RepeatRule9;
    const future = { ...base, tasks: [{ ...weekly, repeat: unknown }] };
    const { data } = migrate8to9(future, { now: human.now, projectize: "numbered" });
    expect(data.tasks[0].repeat).toEqual(unknown);
    const remote = { ...base, tasks: [{ ...weekly, checkIns: ["2026-12-08", "2026-12-07"] }] };
    expect(mergeData9(base, remote).data.tasks[0].checkIns).toEqual(["2026-12-06", "2026-12-07", "2026-12-08"]);
  });

  it("AI 接收 1–7 次，拒绝非法次数", () => {
    const update = (times: number) => runTool9(base, "acorn_update_tasks", {
      updates: [{ id: weekly.id, repeat: { kind: "weeklyTimes", times } }],
    }, ai);
    expect(update(4).data?.tasks[0].repeat).toEqual({ kind: "weeklyTimes", times: 4 });
    for (const n of [0, 8, 1.5]) expect(update(n).result).toHaveProperty("error");
  });
});

describe("提议的账本记录", () => {
  it("保存往返并读取处理结果，只执行勾选项，一步撤销", () => {
    const drafted = propose();
    const id = drafted.proposal!.id;
    const storage = devStorage(localStorage, "demo", true);
    const store = createStore9(drafted.data!, storage, () => new Date(human.now));
    store.getState().change((data, ctx) => decideProposal(data, id, [0, 2], ctx).data);
    const saved = storage.load()!;
    const status = runTool9(saved, "acorn_proposal_status", { proposalId: id }, ai);
    expect(status.result).toMatchObject({ status: "已处理", decidedBy: "me", changes: [
      { decision: "approved", reason: "范围已经调整" }, { decision: "rejected" }, { decision: "approved" },
    ] });
    expect(saved.tasks[1]).toMatchObject({ title: "新标题", status: "todo" });
    expect(saved.projects.some(project => project.name === "新项目")).toBeTruthy();
    expect(store.getState().past).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().data).toEqual(drafted.data);
  });

  it("允许全部拒绝，失败的单项返回原因，其余继续，重复处理无效", () => {
    const { data, proposal } = propose();
    const id = proposal!.id;
    const rejected = decideProposal(data!, id, [], human);
    expect(rejected.data.tasks).toBe(base.tasks);
    expect(rejected.data.proposals![0].changes.every(item => item.decision === "rejected")).toBe(true);
    const missing = { ...data!, tasks: [weekly] };
    const mixed = decideProposal(missing, id, [0, 2], human);
    expect(mixed.failures).toEqual([{ index: 0, reason: "找不到任务" }]);
    expect(mixed.data.proposals![0].changes.map(item => item.decision)).toEqual(["rejected", "rejected", "approved"]);
    expect(decideProposal(mixed.data, id, [0], human).data).toBe(mixed.data);
  });

  it("两种合并方向都采用最早处理的提议", () => {
    const { data, proposal } = propose();
    const id = proposal!.id;
    const first = decideProposal(data!, id, [], human).data;
    const later = decideProposal(data!, id, [0], { ...human, now: day + "T14:00:00" }).data;
    for (const [a, b] of [[first, later], [later, first], [data!, first], [first, data!]]) {
      expect(mergeData9(a, b).data.proposals).toEqual(first.proposals);
    }
  });
});
