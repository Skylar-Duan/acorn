import { todayYMD } from "../core/dates";
import { buildIndex, cleared } from "../core/v9/derive";
import { PERSONAL_PROJECT_ID, type AppData9, type Task9 } from "../core/v9/model9";

import { weeklyProgress } from "../core/v9/repeat9";

export function openTasks(data: AppData9, index = buildIndex(data)) {
  return data.tasks.filter(t => index.isAlive(t) && !cleared(t));
}

export function todayLists(data: AppData9, day: string, index = buildIndex(data)) {
  const open = openTasks(data, index).filter(task => {
    const progress = weeklyProgress(task, day);
    return !progress || progress.count < progress.target;
  });
  const schedule = open.filter(t => t.scheduledOn === day && t.scheduledTime)
    .sort((a, b) => a.scheduledTime!.localeCompare(b.scheduledTime!));
  // 往天安排了没做完的，不管带不带钟点都留在待办里，不能从今天消失
  const todo = open.filter(t => t.scheduledOn ? (t.scheduledOn < day || (t.scheduledOn === day && !t.scheduledTime)) :
    t.repeat?.kind === "weeklyTimes" && index.available(t));
  const done = data.tasks.filter(t => index.isAlive(t) && t.status === "done" &&
    t.doneAt && todayYMD(new Date(t.doneAt)) === day)
    .sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));
  return { schedule, todo, done };
}

export const comparePlanRank = (a: Task9, b: Task9) =>
  ((a.planRank ?? Infinity) - (b.planRank ?? Infinity)) || a.createdAt.localeCompare(b.createdAt);

export function plan(data: AppData9, index = buildIndex(data)) {
  const candidates = openTasks(data, index).filter(t => !t.scheduledOn && index.effectiveProject(t));
  const ids = new Set(candidates.map(t => t.id));
  return candidates.filter(t => !index.ancestors(t.id).some(parent => ids.has(parent.id)))
    .sort((a, b) => Number(!index.available(a)) - Number(!index.available(b)) || comparePlanRank(a, b));
}

export function capture(data: AppData9, index = buildIndex(data)) {
  return openTasks(data, index).filter(t => !t.parentId && !t.scheduledOn && !index.effectiveProject(t))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function activeProjects(data: AppData9) {
  return data.projects.filter(p => !p.archived).sort((a, b) =>
    Number(a.id === PERSONAL_PROJECT_ID) - Number(b.id === PERSONAL_PROJECT_ID) || a.order - b.order);
}

export function latestRankEdit(tasks: Task9[]) {
  return tasks.flatMap(t => t.timeline ?? []).filter(e => e.kind === "system" && e.field === "planRank")
    .sort((a, b) => b.at.localeCompare(a.at))[0];
}
