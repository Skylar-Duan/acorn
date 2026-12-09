import { createContext, useContext, type CSSProperties, type DragEvent, type MouseEvent, type ReactNode } from "react";
import { listColor } from "../../core/colors";
import type { TaskIndex } from "../../core/v9/derive";
import type { Project, Task9 } from "../../core/v9/model9";
import { useV2 } from "../store9";
import { Check } from "./Check";
import { weeklyProgress } from "../../core/v9/repeat9";
import { dayLabel } from "./Picker";

type UIActions = {
  taskClick?(id: string, event: MouseEvent): void;
  schedule(task: Task9, saved?: () => void): void;
  contextMenu(task: Task9, x: number, y: number): void;
};
export const V2Actions = createContext<UIActions | null>(null);
export function useActions() {
  return useContext(V2Actions)!;
}

export function ProjectDot({ project }: { project: Project }) {
  const color = /^var\(--p[0-4]\)$/.test(project.color) ? project.color : listColor(project.color);
  return <i className="v2-pd" style={{ background: color }} />;
}

export function Row({ task, index, today, time, actions, drag, prefix, compact, card, style, calendarCheck }: {
  task: Task9; index: TaskIndex; today: string; time?: string; actions?: ReactNode;
  prefix?: ReactNode; compact?: boolean; card?: boolean; style?: CSSProperties;
  calendarCheck?: { ghost: boolean; checked?: boolean; enabled?: boolean };
  drag?: {
    onDragStart(event: DragEvent): void;
    onDragEnd(): void;
    onDragOver(event: DragEvent): void;
    onDrop(event: DragEvent): void;
    marker?: "before" | "after" | "inside";
  };
}) {
  const { contextMenu, taskClick } = useActions();
  const data = useV2(s => s.data);
  const complete = useV2(s => s.complete);
  const open = useV2(s => s.openTask);
  const active = useV2(s => s.openTaskId === task.id || s.selection.ids.includes(task.id));
  const click = (event: MouseEvent) => {
    if (taskClick && !calendarCheck?.ghost) taskClick(task.id, event);
    else open(task.id);
  };
  const project = data.projects.find(p => p.id === index.effectiveProject(task));
  const coProjects = index.effectiveCoProjects(task).flatMap(id => {
    const name = data.projects.find(p => p.id === id)?.name;
    return name ? [name] : [];
  });
  const state = index.state(task);
  const blockers = index.blockers(task);
  const prerequisites = new Set([...(task.after ?? []).filter(id => index.byId.has(id)), ...blockers.map(t => t.id)]);
  const progress = index.progress(task.id);
  const ai = state === "doing" ? task.timeline?.filter(e => e.kind === "progress" && e.by.startsWith("ai:"))
    .sort((a, b) => b.at.localeCompare(a.at))[0] : undefined;
  const steps = ai?.steps;
  const finished = steps?.filter(step => step.done).length ?? 0;
  const aiName = data.people.find(p => p.id === ai?.by)?.name ?? ai?.by.slice(3);
  const weekly = weeklyProgress(task, today);
  const overdue = !!task.due && task.due < today && state !== "done";
  return <div className={`v2-row v2-${state}${drag?.marker ? " v2-drop-" + drag.marker : ""}${card ? " v2-board-card" : ""}${active ? " v2-selected" : ""}`}
    style={style} data-unselectable={calendarCheck?.ghost || undefined} data-ghost={calendarCheck?.ghost || undefined} data-task={task.id} onClick={click}
    draggable={card && !!drag} onDragStart={card ? drag?.onDragStart : undefined} onDragEnd={card ? drag?.onDragEnd : undefined}
    onContextMenu={event => { event.preventDefault(); if (!calendarCheck?.ghost) contextMenu(task, event.clientX, event.clientY); }}
    onDragOver={drag?.onDragOver} onDrop={drag?.onDrop}>
    {drag && !card && <span aria-hidden="true" className="v2-grip" draggable
      onDragStart={drag.onDragStart} onDragEnd={drag.onDragEnd}>⋮⋮</span>}
    {time && <span className="v2-tm">{time}</span>}
    {prefix}
    {calendarCheck?.ghost ? <span className="v2-chk" aria-hidden="true" /> :
      calendarCheck?.checked !== undefined ? (calendarCheck.enabled ?
        <button type="button" className={"v2-chk" + (calendarCheck.checked ? " v2-done" : "")}
          aria-label={"完成 " + task.title} onClick={e => { e.stopPropagation(); complete(task.id); }} /> :
        <span className={"v2-chk" + (calendarCheck.checked ? " v2-done" : "")} aria-hidden="true" />) :
      <Check title={task.title} state={overdue && state === "todo" ? "hi" : state}
        progress={steps?.length ? finished / steps.length : undefined} onClick={() => complete(task.id)} />}
    <button type="button" className="v2-tt" title={task.title}
      onClick={e => { e.stopPropagation(); click(e); }}
      onKeyDown={e => {
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          if (!calendarCheck?.ghost) contextMenu(task, rect.left, rect.bottom);
        }
      }}>
      {task.title}{!compact && progress.total > 0 && <small>子任务 {progress.done}/{progress.total}</small>}
    </button>
    {actions ? <div className="v2-row-actions" onClick={event => event.stopPropagation()}>{actions}</div> :
      <div className="v2-props">
        {weekly && <span className="v2-bd">{weekly.text}</span>}
        {!compact && <>{task.due && <span className={`v2-bd ${overdue ? "v2-red" : ""}`}>截止 {dayLabel(task.due)}</span>}
        {blockers.length > 0 && <span className="v2-bd">等待中 · 前置任务 {prerequisites.size - blockers.length}/{prerequisites.size}</span>}
        {ai && <span className="v2-bd v2-ai">{aiName}{steps?.length ? ` · ${finished}/${steps.length}` : ""}</span>}
        {project && <span className="v2-project-tag"><ProjectDot project={project} />{project.name}</span>}
        {coProjects.length > 0 && <span className="v2-bd v2-co" title={coProjects.join("、")}>协办方 {coProjects.join("、")}</span>}</>}
      </div>}
  </div>;
}

export function actionButton(label: string, action: () => void, primary = false) {
  return <button type="button" className={`v2-mini${primary ? " v2-pri" : ""}`} onClick={action}>{label}</button>;
}

export function clampPosition(x: number, y: number): CSSProperties {
  return { left: Math.max(8, Math.min(window.innerWidth - 180, x)), top: Math.max(8, Math.min(window.innerHeight - 165, y)) };
}
