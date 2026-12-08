import { Fragment, useState } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import { type Need } from "../recommend";
import type { todayLists } from "../select";
import { useV2 } from "../store9";
import { dayLabel, weekday } from "../ui/Picker";
import { actionButton, Row, useActions } from "../ui/Row";

export function Today({ index, today, clock, lists, needs, count }: {
  index: TaskIndex; today: string; clock: string; lists: ReturnType<typeof todayLists>; needs: Need[]; count: number;
}) {
  const [showDone, setShowDone] = useState(false);
  const { schedule, todo, done } = lists;
  let nowSlot = schedule.findIndex(t => t.scheduledTime! > clock);
  if (nowSlot < 0) nowSlot = schedule.length;
  const nowLine = <div className="v2-now" aria-label={`现在 ${clock}`} />;
  return <>
    <header className="v2-head"><h1>今天</h1><span className="v2-sub">{dayLabel(today)} {weekday(today)}</span></header>
    <div className="v2-body"><div className="v2-col">
      {needs.length > 0 && <section className="v2-need">
        <h2 className="v2-gh">需要处理 <span>{needs.length}</span></h2>
        {needs.map(need => <NeedRow key={need.task.id} {...{ need, index, today }} />)}
      </section>}
      {schedule.length > 0 && <section>
        <h2 className="v2-gh">日程 <span>{schedule.length}</span></h2>
        {schedule.map((task, i) => <Fragment key={task.id}>
          {i === nowSlot && nowLine}
          <Row {...{ task, index, today }} time={clockRange(task.scheduledTime!, task.duration)} />
        </Fragment>)}
        {nowSlot === schedule.length && nowLine}
      </section>}
      {todo.length > 0 && <section>
        <h2 className="v2-gh">待办 <span>{todo.length}</span></h2>
        {todo.map(task => <Row key={task.id} {...{ task, index, today }} />)}
      </section>}
      {done.length > 0 && <section>
        <button className="v2-gh v2-fold" type="button" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d={showDone ? "M2 4l4 4 4-4" : "M4 2l4 4-4 4"} fill="none" stroke="currentColor" /></svg>
          已完成 {done.length}
        </button>
        {showDone && done.map(task => <Row key={task.id} {...{ task, index, today }} />)}
      </section>}
      {count === 0 && !done.length && <p className="v2-sub">今天没有待办</p>}
    </div></div>
  </>;
}

function clockRange(start: string, duration?: number) {
  if (!duration) return start;
  const [hour, minute] = start.split(":").map(Number);
  const end = hour * 60 + minute + duration;
  const format = (n: number) => String(n).padStart(2, "0");
  return `${start}–${format(Math.floor(end / 60) % 24)}:${format(end % 60)}`;
}

function NeedRow({ need: { task, kind }, today, index }: { need: Need; today: string; index: TaskIndex }) {
  const { schedule } = useActions();
  const update = useV2(s => s.updateTask);
  const start = useV2(s => s.start);
  const dismiss = useV2(s => s.dismiss);
  const open = useV2(s => s.openTask);
  const labels = {
    late: task.scheduledOn ? `原定 ${dayLabel(task.scheduledOn)}` : "",
    due: task.due ? `截止 ${dayLabel(task.due)} · 未安排` : "",
    unlocked: "前置任务已完成",
    review: "待验收",
  };
  const todayAction = (label: string) => actionButton(label, () => update(task.id, { scheduledOn: today }), true);
  const arrange = (label: string) => actionButton(label, () => schedule(task));
  return <Row {...{ task, today, index }} actions={<>
    <span className={`v2-why${task.due && task.due < today && kind === "due" ? " v2-red" : ""}`}>{labels[kind]}</span>
    {kind === "late" && <>{todayAction("安排到今天")}{arrange("改期…")}
      {actionButton("放回规划", () => update(task.id, { scheduledOn: null, scheduledTime: null }))}</>}
    {kind === "due" && <>{todayAction("安排到今天")}{arrange("安排…")}</>}
    {kind === "unlocked" && <>{actionButton("开始", () => start(task.id), true)}{arrange("安排…")}
      {actionButton("稍后", () => dismiss("unlocked", task.id, today))}</>}
    {kind === "review" && actionButton("查看", () => open(task.id), true)}
  </>} />;
}
