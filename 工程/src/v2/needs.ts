import { addDays, diffDays, todayYMD } from "../core/dates";
import { buildIndex } from "../core/v9/derive";
import type { AppData9, Proposal9, Task9 } from "../core/v9/model9";
import { openTasks } from "./select";
const dayLabel = (day: string) => Number(day.slice(5, 7)) + "月" + Number(day.slice(8)) + "日";

export const RULES = { dueSoonDays: 3, unlockedWithinHours: 24, staleDays: 30 };
export type TaskNeedKind = "late" | "due" | "unlocked" | "review" | "stale";
export type NeedKind = TaskNeedKind | "approval";
export type Need = { task: Task9; kind: TaskNeedKind } | { proposal: Proposal9; kind: "approval" };
export type Dismissed = Record<string, string>;
export const dismissalKey = (kind: NeedKind, id: string) => kind + ":" + id;
export const needId = (need: Need) => need.kind === "approval" ? need.proposal.id : need.task.id;

export function needsAction(data: AppData9, today: string, now = new Date(), dismissed: Dismissed = {}, index = buildIndex(data)): Need[] {
  const cutoff = now.getTime() - RULES.unlockedWithinHours * 3_600_000;
  const before = buildIndex({ tasks: data.tasks.map(task => {
    const at = Date.parse(task.doneAt ?? "");
    return task.status === "done" && at >= cutoff && at <= now.getTime() ? { ...task, status: "todo" } : task;
  }) });
  const buckets: Record<TaskNeedKind, Task9[]> = { review: [], due: [], late: [], unlocked: [], stale: [] };
  for (const task of openTasks(data, index)) {
    if (task.status === "review" && task.reviewer === "me") buckets.review.push(task);
    else if (!task.scheduledOn && task.due && diffDays(today, task.due) <= RULES.dueSoonDays) buckets.due.push(task);
    else if (task.scheduledOn && task.scheduledOn < today) buckets.late.push(task);
    else if (!task.scheduledOn && task.status === "todo" && index.available(task) &&
      before.state(before.byId.get(task.id)!) === "waiting") buckets.unlocked.push(task);
    else if (!task.scheduledOn && !index.effectiveProject(task) && !index.parents.has(task.id) &&
      todayYMD(new Date(task.updatedAt)) <= addDays(today, -RULES.staleDays)) buckets.stale.push(task);
  }
  buckets.due.sort((a, b) => a.due!.localeCompare(b.due!));
  const result: Need[] = (data.proposals ?? []).filter(item => item.status === "待确认")
    .map(proposal => ({ proposal, kind: "approval" }));
  for (const [kind, tasks] of Object.entries(buckets) as [TaskNeedKind, Task9[]][]) {
    result.push(...tasks.map(task => ({ task, kind })));
  }
  return result.filter(need => {
    const since = dismissed[dismissalKey(need.kind, needId(need))];
    return !since || since <= addDays(today, -2);
  });
}

export function needReason(need: Need, now: Date, people: AppData9["people"]) {
  if (need.kind === "approval") {
    const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(need.proposal.at)) / 60_000));
    const name = people.find(person => person.id === need.proposal.by)?.name ?? need.proposal.by;
    return `${name} · ${minutes < 60 ? minutes + " 分钟前" : dayLabel(todayYMD(new Date(need.proposal.at)))}`;
  }
  switch (need.kind) {
    case "review": return "待验收";
    case "due": return `截止 ${dayLabel(need.task.due!)} · 未安排`;
    case "late": return `原定 ${dayLabel(need.task.scheduledOn!)}`;
    case "unlocked": return "前置任务已完成";
    case "stale": return "30 天未更新";
  }
}
