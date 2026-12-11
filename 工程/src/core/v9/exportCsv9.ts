// 导出表格（98 12-11）：全部任务、全部字段，一件一行，给用户在 Excel 里查看和核对。
// 只导出、不导回——改东西在 App 里改，免得跟云同步打架。
import { buildIndex } from "./derive.ts";
import type { AppData9, RepeatRule9, Task9 } from "./model9.ts";

const STATUS: Record<string, string> = { todo: "待办", doing: "进行中", review: "待验收", waiting: "等待中", done: "已完成", dropped: "已放弃", deleted: "已删除" };
const PRIORITY = ["", "低", "中", "高"];
const WEEK = ["日", "一", "二", "三", "四", "五", "六"];

function repeatText(rule?: RepeatRule9) {
  if (!rule) return "";
  switch (rule.kind) {
    case "daily": return rule.every > 1 ? `每 ${rule.every} 天` : "每天";
    case "weekly": return "每周" + rule.days.map(d => WEEK[d]).join("、");
    case "monthly": return `每月 ${rule.day} 日`;
    case "workday": return "工作日";
    case "weeklyTimes": return `每周 ${rule.times} 次`;
    default: return "";
  }
}

const day = (iso?: string) => iso ? iso.slice(0, 10) : "";
function cell(value: unknown) {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const CSV_COLUMNS = [
  "id", "标题", "种类", "状态", "项目", "协办方", "母任务", "层级", "分组", "标签",
  "负责人", "验收人", "提出人", "安排日期", "时间", "时长（分钟）", "截止日期", "优先级", "重复",
  "前置任务", "子任务按顺序", "手动排序", "添加日期", "最后修改", "完成日期", "放弃日期", "删除日期",
  "动态条数", "最近一条动态",
] as const;

/** 返回带 BOM 的 CSV 文字（Excel 直接双击能正确显示中文） */
export function exportCsv9(data: AppData9): string {
  const index = buildIndex(data);
  const project = (id?: string) => id ? data.projects.find(p => p.id === id)?.name ?? id : "";
  const person = (id?: string) => id ? data.people.find(p => p.id === id)?.name ?? id : "";
  const title = (id?: string) => id ? index.byId.get(id)?.title ?? id : "";
  const row = (t: Task9) => {
    const alive = index.isAlive(t);
    const timeline = [...(t.timeline ?? [])].sort((a, b) => a.at.localeCompare(b.at));
    const last = timeline.filter(e => e.kind !== "system").pop();
    return [
      t.id, t.title, t.kind === "habit" ? "习惯" : "任务", STATUS[alive ? index.state(t) : "deleted"] ?? t.status,
      project(index.effectiveProject(t)), index.effectiveCoProjects(t).map(project).join("、"),
      title(index.parents.get(t.id)), index.ancestors(t.id).length + 1, t.section ?? "", (t.tags ?? []).join("、"),
      person(index.effectiveOwner(t)), person(t.reviewer), (t.requester ?? []).map(person).join("、"),
      t.scheduledOn ?? "", t.scheduledTime ?? "", t.duration ?? "", t.due ?? "", PRIORITY[t.priority ?? 0] ?? "", repeatText(t.repeat),
      (t.after ?? []).map(title).join("、"), t.sequential ? "是" : "", t.planRank ?? "",
      day(t.createdAt), day(t.updatedAt), day(t.doneAt), day(t.droppedAt), day(t.deletedAt),
      timeline.length, last ? `${day(last.at)} ${person(last.by)}：${last.text}` : "",
    ];
  };
  // 按项目、再按树的先后排，母任务后面紧跟它的子任务
  const ordered: Task9[] = [];
  const walk = (tasks: Task9[]) => {
    for (const t of index.sortSiblings(tasks)) { ordered.push(t); walk(index.allChildren(t.id)); }
  };
  walk(data.tasks.filter(t => !index.parents.has(t.id)));
  const seen = new Set(ordered.map(t => t.id));
  for (const t of data.tasks) if (!seen.has(t.id)) ordered.push(t);
  const lines = [CSV_COLUMNS.join(","), ...ordered.map(t => row(t).map(cell).join(","))];
  return "﻿" + lines.join("\r\n") + "\r\n";
}
