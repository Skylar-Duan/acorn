import { addDays, todayYMD, weekStart } from "../core/dates";
import { newEntry, newTask9, type AppData9, type Task9 } from "../core/v9/model9";

export function extendDemoC4(data: AppData9, now: Date): AppData9 {
  const today = todayYMD(now);
  const monday = weekStart(today);
  const at = now.toISOString();
  const before = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  const by = "ai:claude";
  const rows: (Partial<Task9> & { title: string })[] = [
    { id: "weekly-four", title: "复习课堂笔记", projectId: "personal98", repeat: { kind: "weeklyTimes", times: 4 }, checkIns: [monday, addDays(monday, 1)] },
    { id: "weekly-two", title: "练习口语", projectId: "personal98", repeat: { kind: "weeklyTimes", times: 2 }, checkIns: [monday, addDays(monday, 1)] },
    { id: "stale-paper", title: "整理旧合同", updatedAt: before(36) },
    { id: "merge-spec", title: "导入按条合并", projectId: "acorn", status: "review", owner: by, reviewer: "me",
      due: addDays(today, 4), sequential: true, after: ["foundation"], timeline: [
        newEntry("me", "review", "保留旧数据的未知字段。", { at: before(4), decision: "return" }),
        newEntry("me", "review", "补一组重复任务的记录。", { at: before(3), decision: "pass_with_fix" }),
        newEntry("me", "review", "旧账本样本已核对。", { at: before(2), decision: "pass" }),
        newEntry("me", "comment", "合并后再跑一遍旧账本。", { at }),
        newEntry(by, "progress", "两份账本已逐项对照。", { at, steps: [
          { text: "核对刷题记录", done: true }, { text: "保留上传图片", done: true }, { text: "处理重复记录", done: false },
        ] }),
        ...["更改负责人", "更改验收人", "提交验收"].map(text => newEntry(by, "system", text, { at })),
      ] },
    ...["核对旧日期", "验证图片记录", "逐条复查合并结果"].map((title, i): Partial<Task9> & { title: string } =>
      ({ title, parentId: "merge-spec", status: i < 2 ? "done" : "todo" })),
    ...["核对窄屏布局", "检查通知样式", "核对字体大小", "确认日期字段", "验证本机恢复", "整理验收截图"].map(title =>
      ({ title, projectId: "acorn" })),
  ];
  const earlier = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();
  return { ...data, tasks: [...data.tasks, ...rows.map((row, i) => newTask9({
    id: "mobile-" + i, order: data.tasks.length + i, createdAt: at, updatedAt: at, ...row,
  }))], proposals: [
    { id: "demo-proposal-1", by, at: earlier(2), status: "待确认", summary: "整理本周项目任务", changes: [
      { op: "complete", id: "home", reason: "首页文案已通过复核。" },
      { op: "retitle", id: "budget", value: "汇总 12 月项目支出", reason: "标题补上了所属月份。" },
      { op: "delete", id: "winter", reason: "已合并到年末整理清单。" },
    ] },
    { id: "demo-proposal-2", by, at: earlier(5), status: "待确认", summary: "归档复盘准备", changes: [
      { op: "create_project", value: "季度复盘", reason: "复盘资料集中放在一个项目。" },
    ] },
  ] };
}
