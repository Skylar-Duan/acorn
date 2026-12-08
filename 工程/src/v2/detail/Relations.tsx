import { useState } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import type { Task9 } from "../../core/v9/model9";
import { addAfter, removeAfter } from "../../core/v9/ops";
import { STATUS_LABEL } from "../selectProject";
import { useV2 } from "../store9";
import { Picker } from "../ui/Picker";
import { Row } from "../ui/Row";

export function Relations({ task, index, today }: { task: Task9; index: TaskIndex; today: string }) {
  const [mode, setMode] = useState<"before" | "after">();
  const [query, setQuery] = useState("");
  const change = useV2(s => s.change);
  const alive = [...index.byId.values()].filter(index.isAlive);
  const before = alive.filter(t => task.after?.includes(t.id));
  const explicit = alive.filter(t => t.after?.includes(task.id));
  const parent = index.parents.get(task.id);
  const followers = parent && index.byId.get(parent)?.sequential
    ? index.children(parent).filter(t => t.order > task.order) : [];
  const sequential = new Set(followers.map(t => t.id));
  const after = [...explicit, ...followers.filter(t => !explicit.includes(t))];
  const close = () => { setMode(undefined); setQuery(""); };
  const project = index.effectiveProject(task);
  const matches = mode ? alive.filter(t => t.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .sort((a, b) => Number(index.effectiveProject(b) === project) - Number(index.effectiveProject(a) === project)) : [];
  function section(which: "before" | "after", label: string, rows: Task9[]) {
    return <section className="v2-detail-section v2-relations">
      <h3>{label}<button className="v2-section-action" type="button" aria-expanded={mode === which}
        onClick={() => { setQuery(""); setMode(mode === which ? undefined : which); }}>＋ 添加{label}</button></h3>
      {rows.map(item => <Row key={item.id} task={item} {...{ index, today }} compact actions={<>
        <span>{STATUS_LABEL[index.state(item)]}</span>
        {(which === "before" || (explicit.includes(item) && !sequential.has(item.id))) &&
          <button type="button" className="v2-relation-remove" aria-label={"删除 " + label + " · " + item.title}
            onClick={() => change((data, ctx) => which === "before"
              ? removeAfter(data, task.id, item.id, ctx) : removeAfter(data, item.id, task.id, ctx))}>×</button>}
      </>} />)}
      {mode === which && <Picker label={"添加" + label} close={close}>
        <input autoFocus value={query} aria-label={"添加" + label} placeholder={"添加" + label}
          className="v2-detail-input" onChange={e => setQuery(e.target.value)} />
        <div className="v2-choice v2-relation-choices">
          {matches.map(item => {
            const [target, source] = which === "before" ? [task, item] : [item, task];
            const check = index.canAddAfter(target.id, source.id);
            const exists = target.after?.includes(source.id) || (which === "after" && sequential.has(target.id));
            return <button type="button" key={item.id} disabled={!check.ok || exists} onClick={() => {
              if (change((data, ctx) => addAfter(data, target.id, source.id, ctx))) close();
            }}><span>{item.title}</span>{!check.ok && <small>{check.reason}</small>}</button>;
          })}
        </div>
      </Picker>}
    </section>;
  }
  return <>{section("before", "前置任务", before)}{section("after", "后续任务", after)}</>;
}
