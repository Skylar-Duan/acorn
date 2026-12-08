import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import type { Project, Task9 } from "../../core/v9/model9";
import { addAfter, removeAfter, upsertProject } from "../../core/v9/ops";
import { ProjectRole } from "../detail/Subtasks";
import { projectRoots, unfinished } from "../selectProject";
import { useV2 } from "../store9";
import { Check } from "../ui/Check";
import { clampPosition, useActions } from "../ui/Row";
import { GRAPH_HEIGHT, GRAPH_WIDTH, graphLayout, type GraphEdge, type Position } from "./graphLayout";

type Gesture = { kind: "pan" | "node" | "link"; id?: string; start: Position; origin: Position; pointer: number };
const zero = { x: 0, y: 0 };
const edgeKey = (edge: GraphEdge) => JSON.stringify([edge.from, edge.to]);

function graphItems(project: string, index: TaskIndex, onlyOpen: boolean) {
  const roots = projectRoots(project, index);
  const allEdges: GraphEdge[] = [];
  const linked = new Set<string>();
  for (const task of index.byId.values()) {
    if (!index.isAlive(task)) continue;
    for (const from of new Set(task.after)) {
      const source = index.byId.get(from);
      if (!source || !index.isAlive(source)) continue;
      allEdges.push({ from, to: task.id });
      linked.add(from);
      linked.add(task.id);
    }
  }
  const tasks = [...roots, ...roots.flatMap(root => index.descendants(root.id).filter(t => linked.has(t.id)))]
    .filter(task => !onlyOpen || unfinished(task));
  const ids = new Set(tasks.map(task => task.id));
  const edges = allEdges.filter(({ from, to }) => ids.has(from) && ids.has(to));
  const connected = new Set(edges.flatMap(({ from, to }) => [from, to]));
  return { tasks, edges, connected, automatic: graphLayout(tasks, edges) };
}

export function GraphView({ project, index, onlyOpen }: {
  project: Project; index: TaskIndex; onlyOpen: boolean;
}) {
  const projects = useV2(s => s.data.projects);
  const change = useV2(s => s.change);
  const notify = useV2(s => s.notify);
  const open = useV2(s => s.openTask);
  const complete = useV2(s => s.complete);
  const active = useV2(s => s.openTaskId);
  const { contextMenu } = useActions();
  const { tasks, edges, connected, automatic } = useMemo(
    () => graphItems(project.id, index, onlyOpen), [project.id, index, onlyOpen],
  );
  const [pan, setPan] = useState(zero);
  const [scale, setScale] = useState(1);
  const [preview, setPreview] = useState<Position>();
  const [selected, setSelected] = useState<GraphEdge>();
  const [menu, setMenu] = useState<Position>();
  const canvas = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture>();
  const marker = useId();
  const selectedKey = selected && edgeKey(selected);
  const position = (id: string) => gesture.current?.kind === "node" && gesture.current.id === id && preview
    ? preview : project.layout?.[id] ?? automatic[id];

  function clearLine() { setMenu(undefined); setSelected(undefined); }
  function removeLine(edge: GraphEdge) {
    change((data, ctx) => removeAfter(data, edge.to, edge.from, ctx));
    clearLine();
  }
  function fit() {
    const width = canvas.current?.clientWidth ?? 0;
    const right = Math.max(0, ...tasks.map(task => (project.layout?.[task.id] ?? automatic[task.id]).x + GRAPH_WIDTH)) + 24;
    const next = width && right > width ? Math.max(.6, width / right) : 1;
    setScale(next); setPan(zero);
  }
  const shape = tasks.map(task => task.id).join();
  useEffect(fit, [project.id, shape]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const element = canvas.current!;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const next = Math.min(1.5, Math.max(.5, scale * Math.exp(-event.deltaY * .002)));
      const rect = element.getBoundingClientRect();
      const x = event.clientX - rect.left, y = event.clientY - rect.top;
      setPan({ x: x - (x - pan.x) * next / scale, y: y - (y - pan.y) * next / scale });
      setScale(next);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [pan, scale]);
  useEffect(() => {
    if (!selected) return;
    const keyboard = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== "Delete" || (event.target instanceof HTMLElement &&
        (event.target.matches("input, textarea, select") || event.target.isContentEditable))) return;
      event.preventDefault();
      change((data, ctx) => removeAfter(data, selected.to, selected.from, ctx));
      clearLine();
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [change, selected]);

  function saveLayout(layout: Project["layout"]) {
    change((data, ctx) => {
      const current = data.projects.find(p => p.id === project.id);
      return current ? upsertProject(data, { ...current, layout }, ctx) : data;
    });
  }
  function begin(event: ReactPointerEvent, kind: Gesture["kind"], id?: string) {
    if (event.button !== 0) return;
    if (kind === "pan" && (event.target as Element).closest("button,[data-edge]")) return;
    event.stopPropagation();
    clearLine();
    gesture.current = {
      kind, id, pointer: event.pointerId, start: { x: event.clientX, y: event.clientY },
      origin: id ? position(id) : pan,
    };
    canvas.current?.setPointerCapture(event.pointerId);
  }
  function delta(event: ReactPointerEvent, drag: Gesture) {
    return { x: event.clientX - drag.start.x, y: event.clientY - drag.start.y };
  }
  function moved(event: ReactPointerEvent) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    const d = delta(event, drag);
    if (drag.kind === "pan") {
      setPan({ x: drag.origin.x + d.x, y: drag.origin.y + d.y });
    } else if (drag.kind === "node") {
      if (Math.hypot(d.x, d.y) < 4 && !preview) return;
      setPreview({ x: drag.origin.x + d.x / scale, y: drag.origin.y + d.y / scale });
    } else {
      const rect = canvas.current!.getBoundingClientRect();
      setPreview({ x: (event.clientX - rect.left - pan.x) / scale, y: (event.clientY - rect.top - pan.y) / scale });
    }
  }
  function end(event: ReactPointerEvent) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    gesture.current = undefined;
    setPreview(undefined);
    if (!drag.id || event.type === "pointercancel") return;
    if (drag.kind === "node") {
      const { x, y } = delta(event, drag);
      if (Math.hypot(x, y) >= 4) {
        saveLayout({ ...project.layout, [drag.id]: { x: drag.origin.x + x / scale, y: drag.origin.y + y / scale } });
      } else open(drag.id);
    } else {
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-graph-task]");
      const id = target?.dataset.graphTask;
      if (!id || !canvas.current?.contains(target!)) return;
      const validation = index.canAddAfter(id, drag.id);
      if (!validation.ok) { notify(validation.reason); return; }
      const source = drag.id;
      change((data, ctx) => addAfter(data, id, source, ctx));
    }
  }
  function line(from: Position, to: Position) {
    const offset = Math.max(28, Math.abs(to.x - from.x) * .45);
    return "M " + from.x + " " + from.y + " C " + (from.x + offset) + " " + from.y + ", " +
      (to.x - offset) + " " + to.y + ", " + to.x + " " + to.y;
  }
  function from(id: string) {
    const p = position(id);
    return { x: p.x + GRAPH_WIDTH, y: p.y + GRAPH_HEIGHT / 2 };
  }
  function to(id: string) {
    const p = position(id);
    return { x: p.x, y: p.y + GRAPH_HEIGHT / 2 };
  }
  function node(task: Task9) {
    const parent = index.parents.get(task.id);
    const state = index.state(task);
    const lone = !connected.has(task.id);
    const { x, y } = position(task.id);
    const name = parent && index.byId.get(parent)?.title;
    const progress = index.progress(task.id);
    return <div key={task.id} data-task={task.id} data-graph-task={task.id}
      className={"v2-graph-node v2-graph-" + state + (lone ? " v2-graph-lone" : "") + (active === task.id ? " v2-graph-active" : "")}
      style={{ left: x, top: y, width: GRAPH_WIDTH, minHeight: GRAPH_HEIGHT }}
      onPointerDown={e => begin(e, "node", task.id)}
      onContextMenu={event => { event.preventDefault(); clearLine(); contextMenu(task, event.clientX, event.clientY); }}>
      <span className="v2-node-check" onPointerDown={e => e.stopPropagation()}>
        <Check title={task.title} state={state} onClick={() => complete(task.id)} />
      </span>
      <div className="v2-node-main">
      <button type="button" className="v2-node-title"
        onClick={e => { if (e.detail === 0) open(task.id); }} title={task.title}
        onKeyDown={e => {
          if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          contextMenu(task, rect.left, rect.bottom);
        }}>
        {name && <small>{name}</small>}<span>{task.title}</span>
      </button>
      {progress.total > 0 && <small className="v2-node-meta">子任务 {progress.done}/{progress.total}</small>}
      <ProjectRole {...{ task, index, projects }} projectId={project.id} />
      </div>
      <button type="button" className="v2-line-port" aria-label="添加后续任务" onPointerDown={e => begin(e, "link", task.id)} />
    </div>;
  }
  const arranged = Object.keys(project.layout ?? {}).length > 0;
  const loose = tasks.filter(task => !connected.has(task.id) && !project.layout?.[task.id]);
  const looseTop = loose.length && edges.length ? Math.min(...loose.map(task => automatic[task.id].y)) : undefined;
  return <div className="v2-body v2-graph-body">
    <div className="v2-graph" ref={canvas}
    onPointerDown={e => begin(e, "pan")} onPointerMove={moved} onPointerUp={end} onPointerCancel={end}
    onKeyDown={e => { if (e.key === "Escape" && (menu || selected)) { e.stopPropagation(); clearLine(); } }}>
    <div className="v2-graph-plane" style={{ transform: "translate(" + pan.x + "px," + pan.y + "px) scale(" + scale + ")" }}>
      <svg className="v2-graph-lines" width="1" height="1">
        <defs><marker id={marker} viewBox="0 0 8 8" markerWidth="6" markerHeight="6" refX="7" refY="4" orient="auto">
          <path d="M0 0L8 4L0 8z" fill="#c4c4bf" />
        </marker></defs>
        {edges.map(edge => {
          const key = edgeKey(edge);
          const d = line(from(edge.from), to(edge.to));
          return <g key={key} data-edge={key} className={selectedKey === key ? "v2-edge-active" : ""}
            onClick={() => { setSelected(edge); setMenu(undefined); }} onContextMenu={e => {
              e.preventDefault(); setSelected(edge); setMenu({ x: e.clientX, y: e.clientY });
            }}>
            <path className="v2-edge-hit" d={d} /><path className="v2-edge" d={d} markerEnd={"url(#" + marker + ")"} />
          </g>;
        })}
        {gesture.current?.kind === "link" && gesture.current.id && preview &&
          <path className="v2-edge v2-edge-preview" d={line(from(gesture.current.id), preview)} />}
      </svg>
      {looseTop !== undefined && <div className="v2-graph-group" style={{ top: looseTop - 30 }}>其他任务 · {loose.length}</div>}
      {tasks.map(node)}
    </div>
    {arranged && <div className="v2-graph-tools"><button type="button" className="v2-mini" onClick={() => {
      saveLayout({}); fit(); clearLine();
    }}>自动排列</button></div>}
    {selected && menu && <div className="v2-menu-layer" onPointerDown={clearLine} onContextMenu={e => { e.preventDefault(); clearLine(); }}>
      <div className="v2-picker v2-choice v2-graph-menu" style={clampPosition(menu.x, menu.y)} onPointerDown={e => e.stopPropagation()}>
        <button type="button" autoFocus onClick={() => removeLine(selected)}>删除连线</button>
      </div>
    </div>}
  </div></div>;
}
