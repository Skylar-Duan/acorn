import { diffDays, todayYMD } from "../../../core/dates";
import { capture, latestRankEdit, plan } from "../../select";
import { useV2 } from "../../store9";
import { dayLabel } from "../../ui/Picker";
import { useMobile } from "../context";
import { Header } from "../ui/Header";
import { SwipeRow } from "../ui/SwipeRow";

export function Plan({ openCapture }: { openCapture(): void }) {
  const { today, index } = useMobile();
  const data = useV2(s => s.data);
  const tasks = plan(data, index);
  const waiting = tasks.filter(task => index.state(task) === "waiting");
  const ready = tasks.filter(task => index.state(task) !== "waiting");
  const latest = latestRankEdit(tasks);
  const author = latest && data.people.find(person => person.id === latest.by && person.kind === "ai");
  return <><Header title="规划" /><main className="m-page">
    <button className="m-capture-link" onClick={openCapture}><span>随手记 · {capture(data, index).length}</span><small>›</small></button>
    {ready.length > 0 && <section><h2>接下来 · {ready.length}{latest && author &&
      <small>由 {author.name} 排序 · {dayLabel(todayYMD(new Date(latest.at)))}</small>}</h2>
      <div className="m-reorder-list">{ready.map(task => {
        const children = index.children(task.id);
        const project = data.projects.find(item => item.id === index.effectiveProject(task));
        return <SwipeRow key={task.id} task={task} reorder meta={task.due && task.due < today ?
          `已逾期 · ${diffDays(task.due, today)} 天` : children.length ?
            `子任务 ${children.filter(child => child.status === "done").length}/${children.length}` : project?.name} />;
      })}</div>
    </section>}
    {waiting.length > 0 && <section><h2>等待中 · {waiting.length}</h2>{waiting.map(task => {
      const blocked = index.blockers(task).length;
      const total = Math.max(blocked, new Set(task.after).size);
      return <SwipeRow key={task.id} task={task} meta={`前置任务 ${total - blocked}/${total}`} />;
    })}</section>}
  </main></>;
}
