import { addDays, dayOfWeek, diffDays, fromYMD, pad2, toYMD, weekStart } from "../../core/dates";
import { firstOccurrence, isFixedRepeat, nextOccurrence } from "../../core/v9/repeat9";
import type { TaskIndex } from "../../core/v9/derive";
import type { Task9 } from "../../core/v9/model9";

export type CalendarView = "day" | "week" | "month" | "agenda";
export type CalendarEntry = { task: Task9; day: string; time?: string; ghost: boolean };
export const HOUR_HEIGHT = 48;
export const DAY_MINUTES = 1440;
export const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
export const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const clockTime = (m: number) => pad2(Math.floor(m / 60)) + ":" + pad2(m % 60);
export const snapMinutes = (m: number) => Math.round(m / 15) * 15;
export const gridMinute = (y: number) => Math.max(0, Math.min(1425, snapMinutes(y * 60 / HOUR_HEIGHT)));
export const dayTitle = (day: string) => Number(day.slice(5, 7)) + "月" + Number(day.slice(8)) + "日 周" + weekdays[dayOfWeek(day)];

export function visibleDays(view: CalendarView, date: string, agendaLength = 30) {
  const start = view === "month" ? weekStart(date.slice(0, 8) + "01") : view === "week" ? weekStart(date) : date;
  const count = { day: 1, week: 7, month: 42, agenda: agendaLength }[view];
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

export function stepDate(view: CalendarView, date: string, step: number) {
  if (view !== "month") return addDays(date, step * (view === "week" ? 7 : 1));
  const current = fromYMD(date);
  return toYMD(new Date(current.getFullYear(), current.getMonth() + step, 1));
}

export function gridPosition(days: string[], x: number, y: number, columnWidth: number) {
  const day = days[Math.floor(x / columnWidth)];
  return day ? { day, minute: gridMinute(y) } : undefined;
}

export function calendarEntries(tasks: Task9[], index: TaskIndex, start: string, end: string) {
  const byDay = new Map<string, CalendarEntry[]>();
  for (const task of tasks) {
    const anchor = task.scheduledOn;
    const habit = task.kind === "habit";
    if (!index.isAlive(task) || task.status === "dropped" || (!habit && !anchor)) continue;
    const rule = task.status === "done" ? undefined : task.repeat;
    const add = (day: string) => {
      if (day < start || day > end) return;
      const entries = byDay.get(day) ?? [];
      entries.push({ task, day, time: habit ? undefined : task.scheduledTime, ghost: !habit && day !== anchor });
      byDay.set(day, entries);
    };
    if (anchor) add(anchor);
    if (rule && !isFixedRepeat(rule)) continue;
    if (!rule) {
      if (habit) for (let day = anchor && anchor > start ? anchor : start; day <= end; day = addDays(day, 1)) {
        if (day !== anchor) add(day);
      }
      continue;
    }
    if (anchor && anchor >= end) continue;
    let day: string | undefined;
    if (anchor && rule.kind === "daily") {
      const every = Math.max(1, rule.every);
      day = addDays(anchor, Math.max(1, Math.ceil(diffDays(anchor, start) / every)) * every);
    } else {
      day = anchor && anchor >= start ? nextOccurrence(rule, anchor) : firstOccurrence(rule, start);
    }
    while (day && day <= end) {
      add(day);
      day = nextOccurrence(rule, day);
    }
  }
  for (const entries of byDay.values()) entries.sort((a, b) =>
    (a.time ?? "").localeCompare(b.time ?? "") || a.task.order - b.task.order);
  return byDay;
}

export function placeEntries(entries: CalendarEntry[]) {
  const timed = entries.filter(entry => entry.time).map(entry => {
    const start = minutes(entry.time!);
    return { entry, start, end: Math.min(DAY_MINUTES, start + (entry.task.duration ?? 30)), lane: 0, lanes: 1, cascade: false };
  }).sort((a, b) => a.start - b.start || b.end - a.end);
  const ends: number[] = [];
  let groupStart = 0;
  let groupEnd = 0;
  for (const [i, item] of timed.entries()) {
    if (item.start >= groupEnd) {
      for (let j = groupStart; j < i; j++) timed[j].lanes = ends.length;
      groupStart = i;
      groupEnd = 0;
      ends.length = 0;
    }
    const free = ends.findIndex(end => end <= item.start);
    item.lane = free < 0 ? ends.length : free;
    ends[item.lane] = item.end;
    groupEnd = Math.max(groupEnd, item.end);
  }
  for (let j = groupStart; j < timed.length; j++) timed[j].lanes = ends.length;
  // 开始时间彼此错开 ≥ 30 分钟的一组改为错开叠放（像 Google 日历），每块标题都露在上沿；同时开始的仍并排分栏
  for (let i = 0; i < timed.length;) {
    let j = i + 1;
    let end = timed[i].end;
    while (j < timed.length && timed[j].start < end) { end = Math.max(end, timed[j].end); j++; }
    const group = timed.slice(i, j);
    if (group.length > 1 && group.every((item, k) => k === 0 || item.start - group[k - 1].start >= 30)) {
      group.forEach((item, k) => { item.cascade = true; item.lane = k; item.lanes = group.length; });
    }
    i = j;
  }
  return timed;
}
