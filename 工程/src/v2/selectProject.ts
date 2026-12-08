import { cleared, type TaskIndex } from "../core/v9/derive";
import type { Task9 } from "../core/v9/model9";

export function projectRoots(id: string, index: TaskIndex) {
  return index.sortSiblings([...index.byId.values()].filter(task =>
    !index.parents.has(task.id) && index.isAlive(task) &&
    (task.projectId === id || index.effectiveCoProjects(task).includes(id))));
}

export const unfinished = (task: Task9) => !cleared(task);

export const STATUS_LABEL = {
  todo: "待办", doing: "进行中", waiting: "等待中", review: "待验收", done: "已完成", dropped: "已放弃",
};
