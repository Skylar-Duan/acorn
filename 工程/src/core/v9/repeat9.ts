import { addDays, weekStart } from "../dates.ts";
import type { RepeatRule } from "../model.ts";
import { nextOccurrence as nextFixed, firstOccurrence as firstFixed } from "../recur.ts";
import type { RepeatRule9, Task9 } from "./model9.ts";

export function isFixedRepeat(rule?: RepeatRule9 | null): rule is RepeatRule {
  return !!rule && (rule.kind === "daily" || rule.kind === "weekly" || rule.kind === "monthly" || rule.kind === "workday");
}

export function nextOccurrence(rule: RepeatRule9, after: string) {
  return isFixedRepeat(rule) ? nextFixed(rule, after) : undefined;
}

export function firstOccurrence(rule: RepeatRule9, from: string) {
  return isFixedRepeat(rule) ? firstFixed(rule, from) : undefined;
}

export function weeklyProgress(task: Task9, day: string) {
  if (task.repeat?.kind !== "weeklyTimes") return;
  const start = weekStart(day);
  const end = addDays(start, 7);
  const count = new Set(task.checkIns?.filter(date => date >= start && date < end)).size;
  return { count, target: task.repeat.times, text: `本周 ${count}/${task.repeat.times}` };
}
