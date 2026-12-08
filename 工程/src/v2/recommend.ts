import { diffDays } from "../core/dates";
import { buildIndex } from "../core/v9/derive";
import type { AppData9, Task9 } from "../core/v9/model9";
import { openTasks } from "./select";

export const RULES = { dueSoonDays: 3, unlockedWithinHours: 24, maxItems: 5 };
export type NeedKind = "late" | "due" | "unlocked" | "review";
export type Need = { task: Task9; kind: NeedKind };
export type Dismissed = Record<string, string>;
export const dismissalKey = (kind: NeedKind, id: string) => kind + ":" + id;

export function needsAction(data: AppData9, today: string, now = new Date(), dismissed: Dismissed = {}, index = buildIndex(data)): Need[] {
  const open = openTasks(data, index);
  const cutoff = now.getTime() - RULES.unlockedWithinHours * 3_600_000;
  // 把窗口内完成的前置放回待办，比较同一组任务在窗口前后的可开始状态。
  const before = buildIndex({ tasks: data.tasks.map(t => {
    const at = t.doneAt ? Date.parse(t.doneAt) : NaN;
    return t.status === "done" && at >= cutoff && at <= now.getTime() ? { ...t, status: "todo" } : t;
  }) });
  const buckets: Record<NeedKind, Task9[]> = { late: [], due: [], unlocked: [], review: [] };
  for (const t of open) {
    if (t.scheduledOn && t.scheduledOn < today) buckets.late.push(t);
    if (!t.scheduledOn && t.due && diffDays(today, t.due) <= RULES.dueSoonDays) buckets.due.push(t);
    if (!t.scheduledOn && t.status === "todo" && index.available(t) && before.state(before.byId.get(t.id)!) === "waiting") {
      buckets.unlocked.push(t);
    }
    if (t.status === "review" && t.reviewer === "me") buckets.review.push(t);
  }
  const seen = new Set<string>();
  const result: Need[] = [];
  for (const kind of ["late", "due", "unlocked", "review"] as const) {
    for (const task of buckets[kind]) {
      if (seen.has(task.id) || dismissed[dismissalKey(kind, task.id)] === today) continue;
      seen.add(task.id);
      result.push({ task, kind });
      if (result.length === RULES.maxItems) return result;
    }
  }
  return result;
}
