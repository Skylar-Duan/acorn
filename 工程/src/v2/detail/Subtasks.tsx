import { Fragment, useState, type DragEvent } from "react";
import { type TaskIndex } from "../../core/v9/derive";
import type { Project, Task9 } from "../../core/v9/model9";
import { createTask, moveTask } from "../../core/v9/ops";
import { useV2 } from "../store9";
import { Row } from "../ui/Row";

type Placement = "before" | "after" | "inside";
type TreeProps = { rows: Task9[]; index: TaskIndex; today: string; projectId?: string; openByDefault?: boolean; onlyOpen?: boolean };

export function Subtasks({ task, index, today }: { task: Task9; index: TaskIndex; today: string }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const update = useV2(s => s.updateTask);
  const change = useV2(s => s.change);
  const progress = index.progress(task.id);
  return <section className="v2-detail-section">
    <h3>子任务 · {progress.done}/{progress.total}
      <button type="button" role="switch" aria-checked={!!task.sequential} className="v2-switch"
        onClick={() => update(task.id, { sequential: !task.sequential })}>按顺序 <i /></button>
      <button type="button" className="v2-section-action" onClick={() => setAdding(true)}>＋ 添加子任务</button>
    </h3>
    <TaskTree rows={index.children(task.id)} {...{ index, today }} openByDefault />
    {adding && <form onSubmit={e => {
      e.preventDefault();
      if (title.trim() && change((data, ctx) => createTask(data, { title: title.trim(), parentId: task.id }, ctx))) {
        setTitle("");
      }
    }}>
      <input autoFocus className="v2-detail-input" placeholder="添加子任务" value={title}
        onChange={e => setTitle(e.target.value)} onKeyDown={e => {
          if (e.key === "Escape") { e.stopPropagation(); setAdding(false); setTitle(""); }
        }} />
    </form>}
  </section>;
}

export function TaskTree({ rows, index, today, projectId, openByDefault = false, onlyOpen = false }: TreeProps) {
  const collapsed = useV2(s => s.prefs.collapsed);
  const toggle = useV2(s => s.toggleTree);
  const change = useV2(s => s.change);
  const notify = useV2(s => s.notify);
  const projects = useV2(s => s.data.projects);
  const [spot, setSpot] = useState<{ id: string; placement: Placement }>();
  const [dragId, setDragId] = useState<string>();

  function placement(event: DragEvent): Placement {
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientY - rect.top) / (rect.height || 1);
    return fraction < .28 ? "before" : fraction > .72 ? "after" : "inside";
  }

  function drop(source: string, target: Task9, where: Placement) {
    const parentId = where === "inside" ? target.id : index.parents.get(target.id) ?? null;
    const result = index.canMove(source, parentId ?? undefined);
    if (!result.ok) { notify(result.reason); return; }
    if (where === "inside") {
      change((data, ctx) => moveTask(data, source, { parentId }, ctx));
      return;
    }
    const project = index.effectiveProject(target) ?? null;
    const sourceTask = index.byId.get(source)!;
    if (!parentId && index.effectiveProject(sourceTask) !== (project ?? undefined)) return;
    const siblings = (parentId ? index.children(parentId) : index.roots(project)).filter(t => t.id !== source);
    const targetPosition = siblings.findIndex(t => t.id === target.id);
    const beforeId = siblings[targetPosition + Number(where === "after")]?.id;
    change((data, ctx) => {
      if (beforeId || index.parents.get(source) !== (parentId ?? undefined)) {
        return moveTask(data, source, { parentId, beforeId, ...(parentId ? {} : { projectId: project }) }, ctx);
      }
      // v9 uses an omitted beforeId as a no-op within an existing sibling group.
      const next = moveTask(data, source, { parentId, beforeId: target.id }, ctx);
      return moveTask(next, target.id, { parentId, beforeId: source }, ctx);
    });
  }

  function render(list: Task9[], depth: number) {
    return list.map((task, position) => {
      const parent = index.parents.get(task.id);
      const sequential = parent && index.byId.get(parent)?.sequential;
      const children = index.children(task.id);
      const visible = onlyOpen ? children.filter(child => child.status !== "done" && child.status !== "dropped") : children;
      const progress = index.progress(task.id);
      const folded = collapsed?.[task.id] ?? !openByDefault;
      const tag = projectId && <ProjectRole {...{ task, index, projectId, projects }} />;
      return <Fragment key={task.id}>
        <Row {...{ task, index, today }} compact style={{ marginLeft: depth * 20 - 10 }}
          prefix={<span className="v2-tree-prefix">
            {children.length > 0 && <button type="button" aria-label={task.title + " · 子任务"} aria-expanded={!folded}
              onClick={e => { e.stopPropagation(); toggle(task.id, !folded); }}>{folded ? "▸" : "▾"}</button>}
            {sequential && <span>{index.children(parent).indexOf(task) + 1 || position + 1}</span>}
          </span>}
          actions={<>
            {progress.total > 0 && <span className="v2-tree-progress">{task.sequential ? "按顺序 · " : "子任务 · "}{progress.done}/{progress.total}</span>}
            {tag}
          </>}
          drag={{
            marker: spot?.id === task.id ? spot.placement : undefined,
            onDragStart: e => {
              setDragId(task.id);
              e.dataTransfer.setData("text/plain", task.id);
              e.dataTransfer.effectAllowed = "move";
            },
            onDragEnd: () => { setDragId(undefined); setSpot(undefined); },
            onDragOver: e => {
              if (!dragId || dragId === task.id) return;
              e.preventDefault();
              setSpot({ id: task.id, placement: placement(e) });
            },
            onDrop: e => {
              e.preventDefault();
              if (dragId && dragId !== task.id) drop(dragId, task, placement(e));
              setDragId(undefined);
              setSpot(undefined);
            },
          }} />
        {!folded && render(visible, depth + 1)}
      </Fragment>;
    });
  }
  return <div className="v2-task-tree" onDragLeave={e => {
    if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setSpot(undefined);
  }}>{render(rows, 0)}</div>;
}

export function ProjectRole({ task, projectId, index, projects }: {
  task: Task9; projectId: string; index: TaskIndex; projects: Project[];
}) {
  const owner = index.effectiveProject(task);
  const responsible = owner !== projectId;
  const ids = responsible ? [owner] : index.effectiveCoProjects(task);
  const names = ids.flatMap(id => projects.find(p => p.id === id)?.name ?? []);
  if (!names.length) return null;
  const namesText = names.join("、");
  return <span className="v2-bd v2-co" title={namesText}>{responsible ? "负责方" : "协办方"} {namesText}</span>;
}
