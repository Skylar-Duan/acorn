import { activeProjects } from "../../select";
import { projectRoots, unfinished } from "../../selectProject";
import { useV2 } from "../../store9";
import { useMobile } from "../context";
import { Header } from "../ui/Header";
import { SwipeRow } from "../ui/SwipeRow";

export function Projects({ open }: { open(id: string): void }) {
  const { index, show } = useMobile();
  const data = useV2(s => s.data);
  return <><Header title="项目" /><main className="m-page m-projects">
    {activeProjects(data).map(project => {
      const tasks = projectRoots(project.id, index);
      const pending = tasks.filter(unfinished);
      const next = pending[0];
      const primary = next && data.projects.find(item => item.id === next.projectId && item.id !== project.id);
      return <article className="m-project-card" key={project.id} style={{ "--project": project.color } as React.CSSProperties}
        onClick={event => { if (!(event.target as Element).closest(".m-row-wrap,button")) open(project.id); }}>
        <button type="button" onClick={() => open(project.id)} className="m-project-name">
          <i />{project.name}<small>{pending.length}</small>
        </button>
        <div className="m-project-progress"><i style={{ width: (tasks.length ? tasks.filter(task => task.status === "done").length / tasks.length * 100 : 0) + "%" }} /></div>
        {next && <SwipeRow task={next} meta={primary ? `负责方 ${primary.name}` : undefined} />}
      </article>;
    })}
    <button type="button" className="m-project-new" onClick={() => show({ kind: "project" })}>＋ 添加项目</button>
  </main></>;
}
