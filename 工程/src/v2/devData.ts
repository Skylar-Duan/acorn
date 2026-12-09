import { addDays, todayYMD, weekStart } from "../core/dates";
import type { AppData } from "../core/model";
import { migrate8to9 } from "../core/v9/migrate8to9";
import { defaultData9, newEntry, newTask9, type AppData9, type Project, type Task9 } from "../core/v9/model9";

import { extendDemoC4 } from "./demoC4";

export type DevSource = "demo" | "synthetic";

export function demoData(now = new Date()): AppData9 {
  const at = now.toISOString();
  const today = todayYMD(now);
  const day = (offset: number) => addDays(today, offset);
  const clock = (hour: number, minute: number, offset = 0) => {
    const date = new Date(now);
    date.setDate(date.getDate() + offset);
    date.setHours(hour, minute, 0, 0);
    return date.toISOString();
  };
  const data = defaultData9(at, "Skylar");
  const projects: Project[] = [
    { id: "acorn", name: "16 橡果", color: "var(--p0)", order: 0, updatedAt: at },
    { id: "company", name: "11 公司任务", color: "var(--p1)", order: 1, updatedAt: at },
    { id: "writing", name: "03 写作", color: "var(--p2)", order: 2, updatedAt: at },
    { id: "personal98", name: "98 个人事务", color: "var(--p3)", order: 3, updatedAt: at },
  ];
  const rows: (Partial<Task9> & { title: string })[] = [
    { id: "late", title: "确认活动场地", projectId: "company", scheduledOn: day(-1) },
    { id: "due", title: "官网法律文本复核", projectId: "company", due: day(2), planRank: 2048 },
    { id: "handoff", title: "核对布置清单", projectId: "company", after: ["done"] },
    { id: "review", title: "周报图表待验收", projectId: "writing", scheduledOn: today, status: "review",
      owner: "ai:claude", reviewer: "me", timeline: [
        newEntry("ai:claude", "progress", "已复核图表和正文引用。", { at: clock(10, 35) }),
        newEntry("ai:claude", "system", "提交验收", { at: clock(10, 42) }),
      ] },
    { id: "call", title: "客户电话", projectId: "company", scheduledOn: today, scheduledTime: "14:00", duration: 30 },
    { id: "study", title: "刑法 第 5 章 刷题", projectId: "personal98", scheduledOn: today, scheduledTime: "20:00", duration: 90 },
    { id: "design", title: "C 期设计稿", projectId: "acorn", scheduledOn: today, status: "doing", owner: "ai:claude",
      timeline: [newEntry("ai:claude", "progress", "设计进度", { at, steps: ["今天", "规划", "随手记", "添加任务"].map((text, i) => ({ text, done: i < 3 })) })] },
    { id: "home", title: "首页文案定稿", projectId: "company", scheduledOn: today, due: day(-2), priority: 3 },
    { id: "report", title: "写周报", projectId: "writing", scheduledOn: today, sequential: true },
    { id: "report1", title: "收集素材", parentId: "report", status: "done", doneAt: new Date(now.getTime() - 30 * 3_600_000).toISOString() },
    { id: "report2", title: "完成初稿", parentId: "report", status: "review", owner: "ai:claude", reviewer: "me",
      due: day(12), timeline: [
        newEntry("me", "comment", "两版收益表使用同一统计区间。", { at: clock(16, 24, -1) }),
        newEntry("ai:claude", "progress", "已对齐统计区间，补了收益表的来源。", { at: clock(10, 36),
          steps: [{ text: "核对统计区间", done: true }, { text: "补充图表来源", done: true }, { text: "核对最终排版", done: false }] }),
        newEntry("me", "review", "上一稿漏了一处图表来源。", { at: clock(10, 5), decision: "return" }),
        newEntry("ai:claude", "system", "更改负责人", { at: clock(10, 38) }),
        newEntry("ai:claude", "system", "更改验收人", { at: clock(10, 40) }),
        newEntry("ai:claude", "system", "提交验收", { at: clock(10, 42) }),
      ] },
    { id: "report3", title: "图表复查", parentId: "report" },
    { id: "report4", title: "校对最终排版", parentId: "report" },
    { id: "report2a", title: "整理数据", parentId: "report2" },
    { id: "report2a1", title: "对照上期数据", parentId: "report2a" },
    { id: "patch", title: "数据底座补丁", projectId: "acorn", coProjects: ["personal98"], due: day(12), planRank: 1024,
      timeline: [
        newEntry("ai:claude", "system", "调整规划顺序", { at, field: "planRank" }),
        newEntry("me", "review", "旧账本转换样本已核对。", { at: clock(9, 12, -1), decision: "pass" }),
        newEntry("me", "review", "补上空项目转换样本。", { at: clock(9, 32, -1), decision: "pass_with_fix", fixTaskId: "patch-fix" }),
      ] },
    { id: "patch-fix", title: "待补：空项目转换样本", parentId: "patch" },
    { id: "climate", title: "知更鸟 气候 02 篇", projectId: "writing", planRank: 3072 },
    { id: "courses", title: "UNSW 选课确认", projectId: "personal98", planRank: 4096 },
    { id: "budget", title: "项目记账", projectId: "acorn" },
    { id: "reading", title: "整理阅读清单", projectId: "project:personal" },
    { id: "prototype", title: "确认原型", projectId: "acorn", status: "done", doneAt: clock(15, 0, -3) },
    { id: "foundation", title: "B 期数据底座", projectId: "acorn", status: "done", doneAt: clock(15, 0, -2), after: ["prototype"] },
    { id: "phone", title: "手机问题修完", projectId: "acorn", scheduledOn: today, after: ["foundation"] },
    { id: "layout-review", title: "检查新列表的交互", projectId: "acorn", status: "review", reviewer: "ai:claude", after: ["foundation"] },
    { id: "mobile", title: "C 期新界面", projectId: "acorn", after: ["phone"] },
    { id: "regression", title: "安卓真机回归", projectId: "acorn", after: ["phone"] },
    { id: "release", title: "2.0 发布准备", projectId: "acorn", after: ["mobile", "regression", "done"] },
    { id: "done", title: "周会", projectId: "company", scheduledOn: today, scheduledTime: "10:00", status: "done", doneAt: at },
    { id: "done2", title: "确认周会议程", projectId: "company", scheduledOn: today, status: "done", doneAt: at },
    { id: "tomorrow", title: "季度复盘", projectId: "company", scheduledOn: day(1), scheduledTime: "10:00" },
    { id: "dentist", title: "看牙医", projectId: "project:personal", scheduledOn: day(2), scheduledTime: "15:00" },
    { id: "winter", title: "换季衣物整理", projectId: "project:personal", scheduledOn: day(5) },
    { id: "note3", title: "整理书桌上的资料" },
    { id: "note2", title: "试一个更简单的周报结构" },
    { id: "note1", title: "查一下社区图书馆的开放时间" },
    { id: "dropped", title: "旧活动方案", status: "dropped", droppedAt: at },
  ];
  return {
    ...data, projects: [...projects, { ...data.projects[0], order: projects.length }],
    tasks: rows.map((row, i) => newTask9({ order: i, createdAt: new Date(now.getTime() - (rows.length - i) * 60_000).toISOString(), ...row })),
  };
}

export async function loadDevData(source: DevSource, now = new Date(), c4 = false) {
  if (source === "demo") {
    const data = demoData(now);
    const today = todayYMD(now);
    const monday = weekStart(today);
    const at = now.toISOString();
    const monthEnd = todayYMD(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    const rows: (Partial<Task9> & { title: string })[] = [
      ...["整理项目进度", "联系展会场地", "更新资料目录"].map(title => ({ title, projectId: "acorn" })),
      ...["产品例会", "外部沟通", "图表校核"].map((title, i) => ({
        title, projectId: ["acorn", "company", "writing"][i], scheduledOn: today,
        scheduledTime: ["10:45", "11:00", "11:15"][i], duration: 60,
      })),
      ...["检查收件", "读书笔记", "各端测试", "核对合同", "散步", "每周回顾", "整理桌面"].map((title, i) =>
        ({ title, projectId: i % 2 ? "personal98" : "company", scheduledOn: addDays(monday, i),
          scheduledTime: i === 6 ? "22:00" : "12:00", duration: i === 6 ? 90 : 60 })),
      { title: "行业资讯", projectId: "writing", scheduledOn: monday, scheduledTime: "12:30",
        duration: 45, repeat: { kind: "weekly", days: [1, 3, 5] } },
      { title: "阅读", kind: "habit", projectId: "personal98", scheduledOn: monday,
        repeat: { kind: "weekly", days: [1, 2, 3, 5] }, checkIns: [monday, addDays(monday, 1)] },
      { title: "整理图表来源", projectId: "writing", timeline: [
        newEntry("me", "comment", "周报已补充两版收益表，待核对统计区间。", { at }),
      ] },
      { title: "月末归档", projectId: "company", scheduledOn: monthEnd },
      { title: "整理月初行程", projectId: "acorn", scheduledOn: addDays(monthEnd, 1), scheduledTime: "09:00" },
    ];
    const demo: AppData9 = { ...data, tasks: [...data.tasks, ...rows.map((row, i) => newTask9({
      id: "calendar-" + i, order: data.tasks.length + i, createdAt: at, updatedAt: at, ...row,
    }))] };
    return c4 ? extendDemoC4(demo, now) : demo;
  }
  const { default: synthetic } = await import("../../tests/fixtures/v8-synthetic.json");
  return migrate8to9(synthetic as unknown as AppData, { now: now.toISOString(), projectize: "numbered" }).data;
}
