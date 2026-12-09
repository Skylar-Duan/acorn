import { useRef, useState } from "react";
import type { Project, Task9 } from "../../../core/v9/model9";
import { GRAPH_HEIGHT, GRAPH_WIDTH, graphLayout } from "../../project/graphLayout";
import { projectRoots } from "../../selectProject";
import { useV2 } from "../../store9";
import { useMobile } from "../context";
import { Header } from "../ui/Header";
import { SwipeRow } from "../ui/SwipeRow";

export function ProjectList({ project, back }: { project: Project; back(): void }) {
  const { index } = useMobile();
  const [graph, setGraph] = useState(false);
  return <><Header title={project.name} back={graph ? () => setGraph(false) : back} avatar={false}
    actions={!graph && <button onClick={() => setGraph(true)}>关系图</button>} />
    {graph ? <Graph project={project} /> : <main className="m-page">
      {projectRoots(project.id, index).map(task => <Branch key={task.id} task={task} depth={0} />)}
    </main>}
  </>;
}
function Branch({ task, depth }: { task: Task9; depth: number }) {
  const { index } = useMobile();
  const children = index.children(task.id);
  const [shown, setShown] = useState(false);
  return <><SwipeRow task={task} indent={Math.min(depth * 16, 128)} extra={children.length > 0 &&
    <button aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? "⌄" : "›"}</button>} />
    {shown && children.map(child => <Branch key={child.id} task={child} depth={depth + 1} />)}
  </>;
}
function Graph({ project }: { project: Project }) {
  const { index } = useMobile();
  const open = useV2(s => s.openTask);
  const roots = projectRoots(project.id, index);
  const allTasks = [...roots, ...roots.flatMap(root => index.descendants(root.id))];
  const ids = new Set(allTasks.map(task => task.id));
  const edges = allTasks.flatMap(task => (task.after ?? []).filter(id => ids.has(id)).map(from => ({ from, to: task.id })));
  const linked = new Set(edges.flatMap(edge => [edge.from, edge.to]));
  const tasks = allTasks.filter(task => !task.parentId || linked.has(task.id));
  const automatic = graphLayout(tasks, edges);
  const position = (id: string) => project.layout?.[id] ?? automatic[id];
  const [view, setView] = useState({ x: 0, y: 0, scale: .65 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  return <main className="m-graph" onPointerDown={event => {
    if (!pointers.current.size) moved.current = false;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
  }} onPointerMove={event => {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    if (Math.abs(dx) + Math.abs(dy) < 3 && !moved.current) return;
    moved.current = true;
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    const bounds = event.currentTarget.getBoundingClientRect();
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    setView(current => {
      if (!other) return { ...current, x: current.x + dx, y: current.y + dy };
      const scale = Math.max(.35, Math.min(2, current.scale *
        Math.hypot(event.clientX - other.x, event.clientY - other.y) / Math.max(1, Math.hypot(previous.x - other.x, previous.y - other.y))));
      const x = (previous.x + other.x) / 2 - bounds.left;
      const y = (previous.y + other.y) / 2 - bounds.top;
      return { scale, x: x - (x - current.x) * scale / current.scale + dx / 2,
        y: y - (y - current.y) * scale / current.scale + dy / 2 };
    });
  }} onPointerUp={event => pointers.current.delete(event.pointerId)} onPointerCancel={event => pointers.current.delete(event.pointerId)}>
    <div className="m-graph-plane" style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.scale})` }}>
      <svg aria-hidden="true" className="m-graph-edges"><defs><marker id="m-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
        <path d="M0 0 L8 4 L0 8 Z" />
      </marker></defs>{edges.map(({ from, to }) => {
        const a = position(from), b = position(to);
        const x = a.x + GRAPH_WIDTH, y = a.y + GRAPH_HEIGHT / 2, end = b.y + GRAPH_HEIGHT / 2;
        return <path key={from + ":" + to} d={`M${x} ${y} C${x + 30} ${y} ${b.x - 30} ${end} ${b.x} ${end}`} markerEnd="url(#m-arrow)" />;
      })}</svg>
      {tasks.map(task => <button type="button" key={task.id} style={{ left: position(task.id).x, top: position(task.id).y,
        width: GRAPH_WIDTH, height: GRAPH_HEIGHT }} onClick={() => { if (!moved.current) open(task.id); }}>{task.title}</button>)}
    </div>
  </main>;
}
