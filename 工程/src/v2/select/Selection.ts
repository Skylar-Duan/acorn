import { todayYMD } from "../../core/dates";
import { buildIndex, cleared } from "../../core/v9/derive";
import type { AppData9, Priority } from "../../core/v9/model9";
import { complete, moveTask, softDelete, updateTask, type Context } from "../../core/v9/ops";

export type BatchAction =
  | { type: "schedule"; day: string; time?: string }
  | { type: "plan" }
  | { type: "project"; id: string | null }
  | { type: "priority"; priority: Priority }
  | { type: "complete" }
  | { type: "delete" };

export function visibleTaskIds(main: HTMLElement) {
  return [...new Set(Array.from(main.querySelectorAll<HTMLElement>("[data-task]:not([data-unselectable], [data-graph-task])"))
    .filter(row => !row.closest("[hidden]")).map(row => row.dataset.task!))];
}

export function runBatch(data: AppData9, ids: string[], action: BatchAction, ctx: Context) {
  const index = buildIndex(data);
  let next = data;
  let applied = 0;
  let skipped = 0;
  for (const id of new Set(ids)) {
    const task = index.byId.get(id);
    if (!task || !index.isAlive(task)) continue;
    const previous = next;
    switch (action.type) {
      case "schedule":
        next = updateTask(next, id, { scheduledOn: action.day, ...(action.time ? { scheduledTime: action.time } : {}) }, ctx);
        break;
      case "plan":
        next = updateTask(next, id, { scheduledOn: null, scheduledTime: null }, ctx);
        break;
      case "project":
        if (index.parents.has(id)) skipped++;
        else next = moveTask(next, id, { projectId: action.id }, ctx);
        break;
      case "priority":
        next = updateTask(next, id, { priority: action.priority }, ctx);
        break;
      case "complete":
        if (cleared(task) || (task.kind === "habit" && task.checkIns?.includes(todayYMD(new Date(ctx.now))))) break;
        if (index.state(task) === "waiting") skipped++;
        else next = complete(next, id, ctx);
        break;
      case "delete":
        next = softDelete(next, id, ctx);
        if (next === previous && next.tasks.some(t => t.id === id && t.deletedAt)) applied++;
        break;
    }
    if (next !== previous) applied++;
  }
  const message = action.type === "complete"
    ? "已完成 " + applied + " 项" + (skipped ? " · " + skipped + " 项前置任务未完成" : "")
    : action.type === "delete" ? "已删除 " + applied + " 项"
    : action.type === "project" && skipped ? "子任务跟随母任务的项目" : undefined;
  return { next, message };
}
