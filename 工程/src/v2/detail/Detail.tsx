import { Fragment, useState } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import type { Task9 } from "../../core/v9/model9";
import { retitle } from "../../core/v9/ops";
import { useV2 } from "../store9";
import { Check } from "../ui/Check";
import { ProjectDot } from "../ui/Row";
import { Props } from "./Props";
import { Relations } from "./Relations";
import { ReviewBar } from "./ReviewBar";
import { Subtasks } from "./Subtasks";
import { Composer, Timeline } from "./Timeline";

type DetailProps = { task: Task9; index: TaskIndex; today: string };

export function Detail(props: DetailProps) {
  return <aside className="v2-detail" aria-label={props.task.title}>
    <Contents key={props.task.id} {...props} />
  </aside>;
}

function Contents({ task, index, today }: DetailProps) {
  const projects = useV2(s => s.data.projects);
  const navigate = useV2(s => s.navigate);
  const open = useV2(s => s.openTask);
  const complete = useV2(s => s.complete);
  const drop = useV2(s => s.drop);
  const remove = useV2(s => s.softDelete);
  const change = useV2(s => s.change);
  const [title, setTitle] = useState<string>();
  const project = projects.find(p => p.id === index.effectiveProject(task));
  const save = (value: string) => {
    if (value.trim()) change((data, ctx) => retitle(data, task.id, value, ctx));
    setTitle(undefined);
  };
  return <>
    <header className="v2-detail-head">
      <nav>
        {project ? <button type="button" onClick={() => { navigate({ project: project.id }); open(task.id); }}>
          <ProjectDot project={project} />{project.name}</button> : <span>随手记</span>}
        {index.ancestors(task.id).reverse().map(parent => <Fragment key={parent.id}>
          <span aria-hidden="true">›</span><button type="button" title={parent.title} onClick={() => open(parent.id)}>{parent.title}</button>
        </Fragment>)}
      </nav>
      <button type="button" className="v2-detail-close" aria-label="关闭" onClick={() => open()}>×</button>
    </header>
    <div className="v2-detail-scroll">
      <ReviewBar {...{ task, index }} />
      <div className="v2-detail-title">
        <Check title={task.title} state={index.state(task)} onClick={() => complete(task.id)} />
        {title === undefined ? <h2><button type="button" onClick={() => setTitle(task.title)}>{task.title}</button></h2>
          : <input autoFocus aria-label="修改标题" value={title} onChange={e => setTitle(e.target.value)}
            onBlur={e => save(e.currentTarget.value)} onKeyDown={e => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") { e.preventDefault(); save(title); }
              if (e.key === "Escape") { e.stopPropagation(); setTitle(undefined); }
            }} />}
      </div>
      <Props {...{ task, index, today }} />
      <Subtasks {...{ task, index, today }} />
      <Relations {...{ task, index, today }} />
      <Timeline {...{ task, index, today }} />
    </div>
    <Composer id={task.id} />
    <footer className="v2-detail-footer">
      <button type="button" onClick={() => drop(task.id)}>放弃</button>
      <button type="button" onClick={() => remove(task.id)}>删除</button>
    </footer>
  </>;
}
