import { useMemo, useState } from "react";
import { tagList } from "../detail/Props";
import type { TaskIndex } from "../../core/v9/derive";
import type { Project } from "../../core/v9/model9";
import { projectRoots } from "../selectProject";
import { useV2 } from "../store9";
import { ProjectDot } from "../ui/Row";
import { BoardView } from "./BoardView";
import { GraphView } from "./GraphView";
import { ListView } from "./ListView";

const tabs = [["list", "列表"], ["board", "看板"], ["graph", "关系图"]] as const;

export function ProjectPage({ project, index, today }: { project: Project; index: TaskIndex; today: string }) {
  const prefs = useV2(s => s.prefs.projects?.[project.id]);
  const save = useV2(s => s.projectPrefs);
  const view = prefs?.view ?? "list";
  const onlyOpen = !!prefs?.unfinished;
  const roots = useMemo(() => projectRoots(project.id, index), [index, project.id]);
  const [tag, setTag] = useState("");
  // 只列这个项目里用到的标签；选了标签，就只留自己或下面子任务挂了这个标签的顶层任务
  const tags = useMemo(() => tagList(roots.flatMap(t => [t, ...index.descendants(t.id)])), [roots, index]);
  const rows = useMemo(() => !tag || !tags.includes(tag) ? roots
    : roots.filter(t => [t, ...index.descendants(t.id)].some(x => x.tags?.includes(tag))), [roots, tag, tags, index]);
  const props = { rows, index, today, projectId: project.id };
  return <>
    <header className="v2-head v2-project-head">
      <h1><ProjectDot project={project} />{project.name}</h1>
      <div className="v2-tools">
      {!!tags.length && view !== "graph" && <select className="v2-mini v2-tag-filter" aria-label="按标签筛选" value={tags.includes(tag) ? tag : ""}
        onChange={e => setTag(e.target.value)}>
        <option value="">全部标签</option>
        {tags.map(t => <option key={t} value={t}>#{t}</option>)}
      </select>}
      {view !== "board" && <Unfinished {...{ onlyOpen }} toggle={() => save(project.id, { unfinished: !onlyOpen })} />}
      <div className="v2-seg" aria-label="项目">
        {tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={view === id}
          onClick={() => save(project.id, { view: id })}>{label}</button>)}
      </div>
      </div>
    </header>
    {view === "list" && <ListView {...{ ...props, onlyOpen }} />}
    {view === "board" && <BoardView {...props} />}
    {view === "graph" && <GraphView {...{ project, index, onlyOpen }} />}
  </>;
}

function Unfinished({ onlyOpen, toggle }: { onlyOpen: boolean; toggle(): void }) {
  return <button type="button" className="v2-mini" aria-pressed={onlyOpen} onClick={toggle}>隐藏已完成</button>;
}
