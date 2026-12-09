import { useEffect, useMemo, useRef, useState } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import { useV2 } from "../store9";
import { ProjectDot } from "../ui/Row";
import { excerpt, highlighted, searchTasks, searchTerms, type SearchResult } from "./searchModel";

export function SearchLayer({ index, close }: { index: TaskIndex; close(): void }) {
  const data = useV2(s => s.data);
  const openTask = useV2(s => s.openTask);
  const [query, setQuery] = useState("");
  const [settled, setSettled] = useState("");
  const [active, setActive] = useState(0);
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => { setSettled(query); setActive(0); }, 100);
    return () => window.clearTimeout(timer);
  }, [query]);
  const effectiveQuery = query.trim() ? settled : "";
  const terms = useMemo(() => searchTerms(effectiveQuery), [effectiveQuery]);
  const { titles, comments } = useMemo(() => searchTasks(data, terms, index), [data, terms, index]);
  const results = [...titles, ...comments];

  useEffect(() => { current.current?.scrollIntoView?.({ block: "nearest" }); }, [active]);
  function choose(result?: SearchResult) {
    if (!result) return;
    openTask(result.task.id);
    close();
  }
  const emphasize = (value: string) => highlighted(value, terms).map((part, i) =>
    part.match ? <strong key={i}>{part.text}</strong> : part.text);
  function group(label: string, rows: SearchResult[], offset: number) {
    if (!rows.length) return null;
    return <section><h3>{label}</h3>{rows.map(({ task, entry }, i) => {
      const n = offset + i;
      const project = data.projects.find(p => p.id === index.effectiveProject(task));
      const archived = task.status === "done" || task.status === "dropped";
      const ancestors = index.ancestors(task.id).slice().reverse();
      return <button type="button" key={task.id + ":" + (entry?.id ?? "")} ref={n === active ? current : undefined}
        className={"v2-search-result" + (n === active ? " v2-selected" : "") + (archived ? " v2-search-dim" : "")}
        onMouseMove={() => setActive(n)} onClick={() => choose({ task, entry })}>
        <span aria-hidden="true" className={"v2-chk" + (archived ? " v2-done" : "")} />
        <span className="v2-search-text">
          <span>{ancestors.length > 0 && <small>{ancestors.map(t => t.title).join(" › ")} › </small>}{emphasize(task.title)}</span>
          {entry && <small>{emphasize(excerpt(entry.text, terms))}</small>}
        </span>
        {project && <span className="v2-project-tag"><ProjectDot project={project} />{project.name}</span>}
      </button>;
    })}</section>;
  }

  return <div className="v2-layer v2-add-layer v2-search-layer" onMouseDown={e => {
    if (e.target === e.currentTarget) close();
  }}>
    <div className="v2-addm v2-search-dialog" role="dialog" aria-modal="true" aria-label="搜索"
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") { e.preventDefault(); close(); }
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) { e.preventDefault(); choose(results[active] ?? results[0]); }
        if (results.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          e.preventDefault();
          setActive(i => (i + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
        }
      }}>
      <input type="search" aria-label="搜索" placeholder="搜索" autoFocus value={query}
        onChange={e => setQuery(e.currentTarget.value)} />
      {terms.length > 0 && <div className="v2-search-results">
        {results.length ? <>{group("任务", titles, 0)}{group("评论", comments, titles.length)}</> :
          <p className="v2-sub">无结果</p>}
      </div>}
    </div>
  </div>;
}
