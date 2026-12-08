import { useState } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import type { Project, Task9 } from "../../core/v9/model9";
import { useV2 } from "../store9";
import { Picker } from "../ui/Picker";
import { actionButton, ProjectDot, Row, useActions } from "../ui/Row";

export function Capture({ rows, today, index, projects }: {
  rows: Task9[]; today: string; index: TaskIndex; projects: Project[];
}) {
  const [choose, setChoose] = useState<string>();
  const { schedule } = useActions();
  const update = useV2(s => s.updateTask);
  return <>
    <header className="v2-head"><h1>随手记</h1></header>
    <div className="v2-body"><div className="v2-col">
      <p className="v2-capture-intro">还没想清楚的念头先放这里，想清楚了再放进项目或排上日子。</p>
      {rows.map(task => <Row key={task.id} {...{ task, today, index }} actions={<>
        {actionButton("放进项目…", () => setChoose(choose === task.id ? undefined : task.id))}
        {actionButton("安排…", () => { setChoose(undefined); schedule(task); })}
        {choose === task.id && <Picker label="放进项目" close={() => setChoose(undefined)} className="v2-choice v2-inline-picker">
          {projects.map(p => <button type="button" key={p.id} onClick={() => {
            update(task.id, { projectId: p.id }); setChoose(undefined);
          }}><ProjectDot project={p} />{p.name}</button>)}
        </Picker>}
      </>} />)}
    </div></div>
  </>;
}
