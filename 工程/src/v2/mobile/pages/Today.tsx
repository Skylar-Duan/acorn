import { useState } from "react";
import { dayTitle } from "../../calendar/calendarModel";
import { needsAction } from "../../needs";
import { openTasks, todayLists } from "../../select";
import { useV2 } from "../../store9";
import { CardStack } from "../cards/CardStack";
import { useMobile } from "../context";
import { Header } from "../ui/Header";
import { SwipeRow } from "../ui/SwipeRow";

export function Today() {
  const { today, now, index } = useMobile();
  const data = useV2(s => s.data);
  const dismissed = useV2(s => s.prefs.dismissed);
  const [doneOpen, showDone] = useState(false);
  const lists = todayLists(data, today, index);
  const needs = needsAction(data, today, now, dismissed, index);
  const ready = new Set(needs.flatMap(need => need.kind === "unlocked" ? [need.task.id] : []));
  const visible = new Set(lists.todo.map(task => task.id));
  const todo = [...lists.todo, ...openTasks(data, index).filter(task => !task.scheduledOn && !visible.has(task.id) &&
    (task.due === today || ready.has(task.id) || (task.status === "doing" && index.available(task))))];
  return <>
    <Header title="今天" sub={dayTitle(today)} />
    <main className="m-page"><CardStack needs={needs} />
      {lists.schedule.length > 0 && <section><h2>日程</h2>{lists.schedule.map(task =>
        <SwipeRow key={task.id} task={task} prefix={task.scheduledTime} mode="today" />)}</section>}
      {todo.length > 0 && <section><h2>待办 · {todo.length}</h2>{todo.map(task => {
        const progress = [...(task.timeline ?? [])].reverse().find(entry => entry.kind === "progress" && entry.steps?.length && entry.by.startsWith("ai:"));
        const steps = progress?.steps;
        return <SwipeRow key={task.id} task={task} mode="today" meta={task.status === "doing" && steps ?
          `${data.people.find(person => person.id === progress.by)?.name ?? progress.by} · ${steps.filter(step => step.done).length}/${steps.length}` : undefined} />;
      })}</section>}
      {lists.done.length > 0 && <section><button type="button" className="m-section-control" aria-expanded={doneOpen}
        onClick={() => showDone(!doneOpen)}>{doneOpen ? "⌄" : "›"} 已完成 · {lists.done.length}</button>
        {doneOpen && lists.done.map(task => <SwipeRow key={task.id} task={task} mode="today" />)}</section>}
      {!todo.length && !lists.schedule.length && !lists.done.length && !needs.length && <small>今天没有待办</small>}
    </main>
  </>;
}
