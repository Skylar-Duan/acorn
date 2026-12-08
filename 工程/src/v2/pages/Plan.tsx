import { Fragment, useState, type DragEvent } from "react";
import { addDays } from "../../core/dates";
import type { TaskIndex } from "../../core/v9/derive";
import type { Project, Task9 } from "../../core/v9/model9";
import { latestRankEdit, openTasks } from "../select";
import { useV2 } from "../store9";
import { dayLabel, monthDay, weekday } from "../ui/Picker";
import { ProjectDot, Row, useActions } from "../ui/Row";

export function Plan({ rows, today, index, projects }: { rows: Task9[]; today: string; index: TaskIndex; projects: Project[] }) {
  const data = useV2(s => s.data);
  const update = useV2(s => s.updateTask);
  const move = useV2(s => s.movePlan);
  const open = useV2(s => s.openTask);
  const { contextMenu } = useActions();
  const [grouped, setGrouped] = useState(false);
  const [weekOpen, setWeekOpen] = useState(false);
  const [dragId, setDragId] = useState<string>();
  const [spot, setSpot] = useState<{ id: string; after: boolean }>();
  const [dayTarget, setDayTarget] = useState<string>();
  const latest = latestRankEdit(rows);
  const author = latest && (data.people.find(p => p.id === latest.by)?.name ?? latest.by);
  const scheduled = openTasks(data, index).filter(t => t.scheduledOn);
  const visibleIds = new Set(projects.map(p => p.id));
  const otherRows = rows.filter(t => !visibleIds.has(index.effectiveProject(t) ?? ""));
  const resetDrag = () => { setDragId(undefined); setSpot(undefined); setDayTarget(undefined); };
  function endOfRow(event: DragEvent) {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientY >= rect.top + rect.height / 2;
  }
  function renderRow(task: Task9, project?: string) {
    const source = dragId ? index.byId.get(dragId) : undefined;
    const canDrop = source && source.id !== task.id && index.available(source) === index.available(task)
      && (!grouped || index.effectiveProject(source) === index.effectiveProject(task));
    return <Row key={task.id} {...{ task, index, today }} drag={{
      marker: spot?.id === task.id ? (spot.after ? "after" : "before") : undefined,
      onDragStart: e => {
        setDragId(task.id);
        e.dataTransfer.setData("text/plain", task.id);
        e.dataTransfer.effectAllowed = "move";
      },
      onDragEnd: resetDrag,
      onDragOver: e => {
        if (!canDrop) return;
        e.preventDefault();
        setDayTarget(undefined);
        setSpot({ id: task.id, after: endOfRow(e) });
      },
      onDrop: e => {
        if (!canDrop || !dragId) return;
        e.preventDefault();
        move(dragId, task.id, endOfRow(e), project);
        resetDrag();
      },
    }} />;
  }

  return <>
    <header className="v2-head">
      <h1>规划</h1>
      <div className="v2-tools">
        <button type="button" className="v2-mini v2-week-toggle" aria-expanded={weekOpen} onClick={() => setWeekOpen(!weekOpen)}>即将到来</button>
        <div className="v2-seg" aria-label="规划">
          <button type="button" aria-pressed={!grouped} onClick={() => setGrouped(false)}>全部</button>
          <button type="button" aria-pressed={grouped} onClick={() => setGrouped(true)}>按项目</button>
        </div>
      </div>
    </header>
    <div className="v2-body"><div className="v2-plan">
      <div className="v2-plan-list">
        <h2 className="v2-gh">接下来 <span>{rows.filter(t => index.available(t)).length}</span>
          {latest && <small>由 {author} 排序 · {monthDay(new Date(latest.at))}</small>}
        </h2>
        {grouped ? <>
          {projects.map(project => {
            const group = rows.filter(t => index.effectiveProject(t) === project.id);
            return group.length > 0 && <section key={project.id} className="v2-plan-group"><h3><ProjectDot project={project} />{project.name}</h3>
              {group.map(task => renderRow(task, project.id))}
            </section>;
          })}
          {otherRows.map(task => renderRow(task, index.effectiveProject(task)))}
        </> : rows.map((task, i) => <Fragment key={task.id}>
          {!index.available(task) && (i === 0 || index.available(rows[i - 1])) &&
            <h2 className="v2-gh">等待中 <span>{rows.filter(t => !index.available(t)).length}</span></h2>}
          {renderRow(task)}
        </Fragment>)}
      </div>
      <aside className={`v2-week${weekOpen ? " v2-week-open" : ""}`}>
        <h2>即将到来</h2>
        {Array.from({ length: 7 }, (_, i) => {
          const day = addDays(today, i);
          const items = scheduled.filter(t => t.scheduledOn === day).sort((a, b) =>
            (a.scheduledTime ?? "99").localeCompare(b.scheduledTime ?? "99"));
          return <div key={day} data-day={day} className={`v2-day${dayTarget === day ? " v2-over" : ""}`}
            onDragOver={e => {
              if (!dragId) return;
              e.preventDefault();
              setSpot(undefined);
              setDayTarget(day);
            }}
            onDrop={e => {
              if (!dragId) return;
              e.preventDefault();
              update(dragId, { scheduledOn: day });
              resetDrag();
            }}>
            <div className="v2-dh"><b>{i === 0 ? "今天" : weekday(day) + " " + dayLabel(day)}</b>
              <span>{items.length || ""}</span></div>
            {items.slice(0, 3).map(t => <button type="button" key={t.id} className="v2-it v2-upcoming-task"
              data-task={t.id} onClick={() => open(t.id)} onContextMenu={e => {
                e.preventDefault(); contextMenu(t, e.clientX, e.clientY);
              }}>{t.title} {t.scheduledTime}</button>)}
            {items.length > 3 && <div className="v2-it v2-sub">+{items.length - 3}</div>}
          </div>;
        })}
      </aside>
    </div></div>
  </>;
}
