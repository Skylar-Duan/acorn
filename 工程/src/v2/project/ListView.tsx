import { useState } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import type { Task9 } from "../../core/v9/model9";
import { TaskTree } from "../detail/Subtasks";
import { unfinished } from "../selectProject";

export function ListView({ rows, index, today, projectId, onlyOpen }: {
  rows: Task9[]; index: TaskIndex; today: string; projectId: string; onlyOpen: boolean;
}) {
  const [completed, setCompleted] = useState(false);
  const done = rows.filter(t => t.status === "done");
  const shown = onlyOpen ? rows.filter(unfinished) : completed ? rows : rows.filter(t => t.status !== "done");
  return <div className="v2-body">
    <TaskTree {...{ index, today, projectId, onlyOpen }} rows={shown} />
    {!onlyOpen && !!done.length && <button className="v2-gh v2-fold" type="button"
      aria-expanded={completed} onClick={() => setCompleted(!completed)}>{completed ? "▾" : "▸"} 已完成 {done.length}</button>}
  </div>;
}
