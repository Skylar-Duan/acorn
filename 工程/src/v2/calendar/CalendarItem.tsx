import type { CSSProperties, DragEvent, ReactNode } from "react";
import { listColor } from "../../core/colors";
import type { TaskIndex } from "../../core/v9/derive";
import { useV2 } from "../store9";
import { Check } from "../ui/Check";
import { useActions } from "../ui/Row";
import type { CalendarDrag } from "./CalendarPage";
import type { CalendarEntry } from "./calendarModel";

export function CalendarItem({ entry, index, today, drag, style, timed, children }: {
  entry: CalendarEntry; index: TaskIndex; today: string; drag: CalendarDrag; style?: CSSProperties;
  timed?: boolean; children?: ReactNode;
}) {
  const { task, day, ghost, time } = entry;
  const { contextMenu, taskClick } = useActions();
  const complete = useV2(s => s.complete);
  const open = useV2(s => s.openTask);
  const selected = useV2(s => s.selection.ids.includes(task.id));
  const projects = useV2(s => s.data.projects);
  const project = projects.find(p => p.id === index.effectiveProject(task));
  const color = project && (/^var\(--p[0-4]\)$/.test(project.color) ? project.color : listColor(project.color));
  const habit = task.kind === "habit";
  const canDrag = !ghost && !habit;
  const checked = habit ? task.checkIns?.includes(day) : task.status === "done";
  const state = habit ? checked ? "done" : "todo" : index.state(task);
  const steps = state === "doing" ? task.timeline?.filter(e => e.kind === "progress" && e.by.startsWith("ai:"))
    .sort((a, b) => b.at.localeCompare(a.at))[0]?.steps : undefined;
  function start(event: DragEvent) {
    if (!canDrag) { event.preventDefault(); return; }
    drag.start(event, task.id, timed ? event.clientY - event.currentTarget.getBoundingClientRect().top : 0);
  }
  return <div className={["v2-cal-item", timed && "v2-cal-event", ghost && "v2-cal-ghost",
    checked && "v2-cal-checked", selected && !ghost && "v2-selected"].filter(Boolean).join(" ")}
    style={{ ...style, ...(color ? { "--event-color": color } : {}) } as CSSProperties}
    data-task={task.id} data-unselectable={ghost || undefined} data-ghost={ghost || undefined}
    draggable={canDrag} onDragStart={start} onDragEnd={drag.end}
    onContextMenu={e => { e.preventDefault(); if (!ghost) contextMenu(task, e.clientX, e.clientY); }}
    onClick={e => {
      if (ghost || !taskClick) open(task.id);
      else taskClick(task.id, e);
    }}>
    <div className="v2-cal-item-title">
      {!ghost && (habit ? day === today ?
        <button type="button" className={"v2-chk v2-" + state} aria-label={"完成 " + task.title}
          onClick={e => { e.stopPropagation(); complete(task.id); }} /> :
        <span className={"v2-chk v2-" + state} aria-hidden="true" />
        : <Check title={task.title} state={state} onClick={() => complete(task.id)}
          progress={steps?.length ? steps.filter(step => step.done).length / steps.length : undefined} />)}
      <button type="button" title={task.title + (time ? " · " + time : "")} onKeyDown={e => {
        if (!ghost && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          contextMenu(task, rect.left, rect.bottom);
        }
      }}>
        {!timed && time && <small>{time} </small>}{task.title}
      </button>
    </div>
    {children}
  </div>;
}
