import { useEffect, useRef, useState, type PointerEvent } from "react";
import { addDays, weekStart } from "../../../core/dates";
import { calendarEntries, clockTime, dayTitle, minutes, placeEntries, snapMinutes, stepDate, visibleDays } from "../../calendar/calendarModel";
import { useV2 } from "../../store9";
import { Check } from "../../ui/Check";
import { useMobile } from "../context";
import { Header } from "../ui/Header";
import { useDrag } from "../ui/drag";

const HOUR = 56;
const atMinute = (pixels: number) => Math.max(0, Math.min(1425, snapMinutes(pixels * 60 / HOUR)));

export function Calendar() {
  const { today, now, index, show } = useMobile();
  const [day, setDay] = useState(today);
  const [month, setMonth] = useState(false);
  const data = useV2(s => s.data);
  const complete = useV2(s => s.complete);
  const open = useV2(s => s.openTask);
  const update = useV2(s => s.updateTask);
  const touchWeek = useRef<{ x: number; y: number }>();
  const scroll = useRef<HTMLDivElement>(null);
  const axis = useRef<HTMLDivElement>(null);
  const initialScroll = useRef(Math.max(0, HOUR * (now.getHours() - 1) - 10));
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = initialScroll.current; }, []);
  const dates = visibleDays(month ? "month" : "week", day);
  const byDay = calendarEntries(data.tasks, index, addDays(dates[0], -1), addDays(dates[dates.length - 1], 1));
  const entries = byDay.get(day) ?? [];
  const allDay = entries.filter(item => !item.time);
  const shift = (distance: number) => setDay(current => addDays(current, distance));
  const weekDrag = useDrag(({ axis, x }) => {
    if (axis !== "horizontal" || Math.abs(x) < 42) return;
    if (month) setDay(current => stepDate("month", current, x < 0 ? 1 : -1));
    else shift(x < 0 ? 7 : -7);
  });
  const grip = useDrag(({ axis, y }) => { if (axis === "vertical" && Math.abs(y) > 20) setMonth(y > 0); });
  const gridDrag = useDrag(({ axis, x }) => { if (axis === "horizontal" && Math.abs(x) > 42) shift(x < 0 ? 1 : -1); });
  const gesture = useRef<{ pointer: number; id: string; y: number; x: number; day: string; targetDay: string;
    value: number; duration: number; scrollTop: number; resize: boolean; active: boolean; held: ReturnType<typeof setTimeout>;
    edge?: ReturnType<typeof setTimeout>; side: number }>();
  const [preview, setPreview] = useState<{ id: string; y: number; resize: boolean }>();
  const suppressClick = useRef(false);
  const clearGesture = () => {
    clearTimeout(gesture.current?.held); clearTimeout(gesture.current?.edge);
    gesture.current = undefined; setPreview(undefined);
  };
  useEffect(() => () => { clearTimeout(gesture.current?.held); clearTimeout(gesture.current?.edge); }, []);
  function blockDown(event: PointerEvent<HTMLElement>, id: string, value: number, duration: number, resize: boolean) {
    if (event.button !== 0 || gesture.current) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    suppressClick.current = false;
    const held = setTimeout(() => {
      if (gesture.current) { gesture.current.active = true; setPreview({ id, y: 0, resize }); }
    }, 400);
    gesture.current = { pointer: event.pointerId, id, y: event.clientY, x: event.clientX,
      day, targetDay: day, value, duration, scrollTop: scroll.current?.scrollTop ?? 0, resize, active: resize, held, side: 0 };
  }
  function blockMove(event: PointerEvent<HTMLElement>) {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId) return;
    event.stopPropagation();
    if (!current.active && Math.hypot(event.clientX - current.x, event.clientY - current.y) > 10) {
      clearTimeout(current.held); suppressClick.current = true;
    }
    if (!current.active) {
      if (suppressClick.current && scroll.current && Math.abs(event.clientY - current.y) > Math.abs(event.clientX - current.x)) {
        scroll.current.scrollTop = current.scrollTop - (event.clientY - current.y);
      }
      return;
    }
    setPreview({ id: current.id, y: (event.clientY - current.y), resize: current.resize });
    if (current.resize) return;
    const width = document.documentElement.clientWidth;
    const side = event.clientX < 24 ? -1 : event.clientX > width - 24 ? 1 : 0;
    if (side === current.side) return;
    clearTimeout(current.edge);
    current.side = side;
    if (side) current.edge = setTimeout(() => {
      current.targetDay = addDays(current.day, side);
      setDay(current.targetDay);
    }, 500);
  }
  function blockUp(event: PointerEvent<HTMLElement>) {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId) return;
    event.stopPropagation();
    if (current.active) {
      suppressClick.current = true;
      const delta = (event.clientY - current.y) * 60 / HOUR;
      if (Math.abs(delta) > 3 || current.day !== current.targetDay) {
        if (current.resize) update(current.id, { duration: Math.max(15, Math.min(1440 - current.value, snapMinutes(current.duration + delta))) });
        else update(current.id, { scheduledOn: current.targetDay,
          scheduledTime: clockTime(Math.max(0, Math.min(1425, snapMinutes(current.value + delta)))) });
      }
    } else if (suppressClick.current && Math.abs(event.clientX - current.x) > 42 &&
      Math.abs(event.clientX - current.x) > Math.abs(event.clientY - current.y)) shift(event.clientX < current.x ? 1 : -1);
    clearGesture();
  }
  const dragHandlers = { onPointerMove: blockMove, onPointerUp: blockUp, onPointerCancel: clearGesture, onLostPointerCapture: clearGesture };
  return <>
    <Header title={Number(day.slice(5, 7)) + "月"} actions={weekStart(day) !== weekStart(today) &&
      <button type="button" onClick={() => { setDay(today); setMonth(false); }}>今天</button>} />
    <div className="m-calendar-strip" {...weekDrag.bind} onPointerDown={event => {
      weekDrag.bind.onPointerDown(event);
    }} onTouchStart={event => { touchWeek.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : undefined; }}
      onTouchEnd={event => {
        const start = touchWeek.current;
        touchWeek.current = undefined;
        if (start === undefined || !(event.target as Element).closest("button")) return;
        const x = event.changedTouches[0].clientX - start.x;
        if (Math.abs(x) > 45 && Math.abs(x) > Math.abs(event.changedTouches[0].clientY - start.y)) {
          weekDrag.skip.current = true;
          if (month) setDay(current => stepDate("month", current, x < 0 ? 1 : -1));
          else shift(x < 0 ? 7 : -7);
        }
      }}>
      <div className="m-week m-month-grid">
        {"一二三四五六日".split("").map(label => <small key={label}>{label}</small>)}
        {dates.map(value => <button key={value} type="button" aria-label={dayTitle(value)}
          aria-pressed={day === value} aria-current={today === value ? "date" : undefined}
          onPointerDown={() => { weekDrag.skip.current = false; }}
          onClick={() => { if (!weekDrag.skip.current) { setDay(value); setMonth(false); } }}>
          <span>{Number(value.slice(8))}</span>
          <span className="m-date-dots">{(byDay.get(value) ?? []).slice(0, 3).map(item => <i key={item.task.id} />)}</span>
        </button>)}
      </div>
      <div className="m-grab m-calendar-grab" onPointerDown={event => { event.stopPropagation(); grip.bind.onPointerDown(event); }}
        onPointerMove={grip.bind.onPointerMove} onPointerUp={grip.bind.onPointerUp} onPointerCancel={grip.bind.onPointerCancel}
        onClick={() => { if (!grip.skip.current) setMonth(!month); }}><i /></div>
    </div>
    <div className="m-all-day"><small>全天</small><div>
      {allDay.map(({ task, ghost }) => <div className="m-all-pill" key={task.id} data-ghost={ghost || undefined}>
        {task.kind === "habit" && (day === today ?
          <span className={task.checkIns?.includes(day) ? "m-checked" : ""}><Check title={task.title} state={index.state(task)}
            onClick={() => complete(task.id)} /></span> : <span aria-hidden>{task.checkIns?.includes(day) ? "✓" : "○"}</span>)}
        <button onClick={() => open(task.id)}>{task.title}</button>
      </div>)}
    </div></div>
    <div ref={scroll} className="m-calendar-scroll">
      <div className="m-axis" ref={axis} data-time-day={day} {...gridDrag.bind} onClick={event => {
        if (gridDrag.skip.current || (event.target as Element).closest("button,.m-time-block")) return;
        const rect = axis.current!.getBoundingClientRect();
        show({ kind: "add", initial: { scheduledOn: day, scheduledTime: clockTime(atMinute(event.clientY - rect.top)), duration: 60 } });
      }}>
        {Array.from({ length: 24 }, (_, hour) => <div key={hour} className="m-hour"><small>{clockTime(hour * 60)}</small></div>)}
        {day === today && <div className="m-calendar-now" style={{ top: (now.getHours() + now.getMinutes() / 60) * HOUR }} />}
        <div className="m-time-lanes">{placeEntries(gesture.current && day !== gesture.current.day ? [
          ...entries, ...(byDay.get(gesture.current.day) ?? []).filter(item => item.task.id === gesture.current?.id),
        ] : entries).map(({ entry, start, end, lane, lanes, cascade }) => {
          const project = data.projects.find(item => item.id === index.effectiveProject(entry.task));
          const drag = preview?.id === entry.task.id ? preview : undefined;
          const inset = cascade ? lane * 16 : 0;
          const key = entry.task.id;
          return <div key={key} data-block={key} data-compact={end - start <= 30 || undefined} data-ghost={entry.ghost || undefined} className={`m-time-block ${drag ? "m-drag-block" : ""}`}
            style={{ top: start * HOUR / 60 + (drag && !drag.resize ? drag.y : 0),
              height: Math.max(22, (end - start) * HOUR / 60 + (drag?.resize ? drag.y : 0)),
              left: cascade ? inset : `${lane * 100 / lanes}%`, right: cascade ? (lanes - lane - 1) * 9 : `${(lanes - lane - 1) * 100 / lanes}%`,
              "--project": project?.color ?? "var(--acc)",
            } as React.CSSProperties}
            onPointerDown={!entry.ghost ? event => blockDown(event, key, start, end - start, false) : undefined}
            {...(!entry.ghost ? dragHandlers : {})}
            onClick={event => { event.stopPropagation(); if (!suppressClick.current || entry.ghost) open(key); }} tabIndex={0}
            onKeyDown={event => { if (event.key === "Enter") open(key); }}>
            <strong>{entry.task.title}</strong><small>{entry.time}</small>
            {!entry.ghost && <i className="m-resize" data-resize={key} onPointerDown={event => blockDown(event, key, start, end - start, true)} />}
          </div>;
        })}</div>
      </div>
    </div>
  </>;

}
