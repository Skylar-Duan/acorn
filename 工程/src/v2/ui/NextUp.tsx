import { useEffect } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import { useV2 } from "../store9";
import { actionButton, useActions } from "./Row";

export function NextUp({ today, index, picking }: { today: string; index: TaskIndex; picking: boolean }) {
  const card = useV2(s => s.nextUp);
  const start = useV2(s => s.start);
  const close = useV2(s => s.closeNext);
  const dismiss = useV2(s => s.dismiss);
  const open = useV2(s => s.openTask);
  const { schedule, contextMenu } = useActions();
  useEffect(() => {
    if (!card || picking) return;
    const timeout = window.setTimeout(() => close(), 10_000);
    return () => clearTimeout(timeout);
  }, [card, close, picking]);
  if (!card) return null;
  const tasks = card.ids.flatMap(id => {
    const task = index.byId.get(id);
    return task && index.available(task) ? [task] : [];
  });
  if (!tasks.length) return null;
  return <section className="v2-pop" aria-label="后续任务">
    <h2><i className="v2-chk v2-done" />已完成「{index.byId.get(card.doneId)?.title}」</h2>
    <p>后续任务 · {tasks.length}</p>
    {tasks.map((task, i) => <div className="v2-row" key={task.id}
      onContextMenu={e => { e.preventDefault(); contextMenu(task, e.clientX, e.clientY); }}>
      <i className="v2-chk" />
      <button type="button" className="v2-tt" onClick={() => open(task.id)}>{task.title}</button>
      {actionButton("开始", () => { start(task.id); close(task.id); }, i === 0)}
      {actionButton("安排…", () => schedule(task, () => close(task.id)))}
      {actionButton("稍后", () => { dismiss("unlocked", task.id, today); close(task.id); })}
    </div>)}
  </section>;
}
