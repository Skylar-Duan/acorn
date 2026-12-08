import { useState, type DragEvent } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import type { Task9 } from "../../core/v9/model9";
import { setStatus, submitForReview } from "../../core/v9/ops";
import { ProjectRole } from "../detail/Subtasks";
import { STATUS_LABEL } from "../selectProject";
import { useV2 } from "../store9";
import { Row } from "../ui/Row";

const columns = ["todo", "doing", "review", "done"] as const;
type Column = typeof columns[number];

export function BoardView({ rows, index, today, projectId }: {
  rows: Task9[]; index: TaskIndex; today: string; projectId: string;
}) {
  const projects = useV2(s => s.data.projects);
  const change = useV2(s => s.change);
  const complete = useV2(s => s.complete);
  const notify = useV2(s => s.notify);
  const [source, setSource] = useState<string>();
  const [over, setOver] = useState<Column>();
  const [expanded, setExpanded] = useState(false);
  function move(e: DragEvent, column: Column) {
    e.preventDefault();
    const task = source ? index.byId.get(source) : undefined;
    setOver(undefined);
    setSource(undefined);
    if (!task || task.status === column || task.status === "done") return;
    if ((column === "doing" || column === "done") && index.state(task) === "waiting") {
      notify("前置任务未完成"); return;
    }
    if (column === "review" && !task.reviewer) {
      notify("请先设置验收人"); return;
    }
    if (column === "done") complete(task.id);
    else change((data, ctx) => column === "review" ? submitForReview(data, task.id, ctx) : setStatus(data, task.id, column, ctx));
  }
  return <div className="v2-body v2-board-body"><div className="v2-board">
    {columns.map(column => {
      const cards = rows.filter(task => column === "todo" ? index.state(task) === "waiting" || task.status === "todo"
        : task.status === column && index.state(task) !== "waiting");
      const fold = column === "done" && !expanded;
      return <section key={column} className={"v2-board-column" + (fold ? " v2-board-fold" : "") + (over === column ? " v2-over" : "")}
        data-column={column} onDragOver={e => { if (source) { e.preventDefault(); setOver(column); } }}
        onDragLeave={e => {
          if (over === column && (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))) setOver(undefined);
        }} onDrop={e => move(e, column)}>
        {column === "done" ? <button type="button" className="v2-board-heading" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}><span>{fold ? "▸" : "▾"}</span><b>{STATUS_LABEL[column]}</b><span>{cards.length}</span></button>
          : <h2 className="v2-board-heading">{STATUS_LABEL[column]} <span>{cards.length}</span></h2>}
        {!fold && cards.map(task => <Row key={task.id} {...{ task, index, today }} card compact
          actions={<>{index.state(task) === "waiting" && <span>{STATUS_LABEL.waiting}</span>}<ProjectRole {...{ task, projectId, index, projects }} /></>}
          drag={column === "done" ? undefined : {
            onDragStart: e => {
              setSource(task.id);
              e.dataTransfer.setData("text/plain", task.id);
              e.dataTransfer.effectAllowed = "move";
            },
            onDragEnd: () => { setSource(undefined); setOver(undefined); },
            onDragOver: () => {}, onDrop: () => {},
          }} />)}
      </section>;
    })}
  </div></div>;
}
