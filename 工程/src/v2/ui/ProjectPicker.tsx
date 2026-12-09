import { buildIndex } from "../../core/v9/derive";
import type { Task9 } from "../../core/v9/model9";
import { activeProjects } from "../select";
import { useV2 } from "../store9";
import { Picker } from "./Picker";
import { ProjectDot } from "./Row";

export function ProjectPicker({ task, close, onPick }: {
  task?: Task9; close(): void; onPick?(id: string | null): void;
}) {
  const data = useV2(s => s.data);
  const update = useV2(s => s.updateTask);
  const index = buildIndex(data);
  const choose = (projectId: string | null) => {
    if (onPick) onPick(projectId);
    else if (task) update(task.id, { projectId });
    close();
  };
  return <Picker label="项目" close={close} className="v2-choice">
    <button type="button" onClick={() => choose(null)}>无</button>
    {activeProjects(data).map(project => <button key={project.id} type="button"
      aria-pressed={task ? index.effectiveProject(task) === project.id : undefined} onClick={() => choose(project.id)}>
      <ProjectDot project={project} />{project.name}
    </button>)}
  </Picker>;
}
