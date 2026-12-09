import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import { useV2 } from "../store9";
import { Row } from "../ui/Row";
import { AgendaView } from "./AgendaView";
import { MonthView } from "./MonthView";
import { TimeGrid } from "./TimeGrid";
import { calendarEntries, clockTime, dayTitle, gridMinute, stepDate, visibleDays, type CalendarView } from "./calendarModel";

const views = [
  ["day", "日", "d"], ["week", "周", "w"], ["month", "月", "m"], ["agenda", "列表", "l"],
] as const;
type DropTarget = { day: string; area: "time" | "all-day" | "month"; minute?: number } | { area: "plan" };
type Dragged = { id: string; offset: number };
export type CalendarDrag = {
  start(event: DragEvent, id: string, offset?: number): void;
  end(): void;
  over(event: DragEvent, target: DropTarget): void;
  drop(event: DragEvent, target: DropTarget): void;
  minute(event: DragEvent): number;
  preview?: { day: string; minute: number; duration: number; id: string };
};

export function CalendarPage({ index, today, now, planning, modal }: {
  index: TaskIndex; today: string; now: Date; planning: ReturnType<typeof import("../select").plan>; modal: boolean;
}) {
  const data = useV2(s => s.data);
  const prefs = useV2(s => s.prefs.calendar);
  const updatePrefs = useV2(s => s.calendarPrefs);
  const update = useV2(s => s.updateTask);
  const openAdd = useV2(s => s.openAdd);
  const view = prefs?.view ?? "week";
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1100);
  const collapsed = prefs?.collapsed ?? narrow;
  const [date, setDate] = useState(today);
  const [agendaLength, setAgendaLength] = useState(30);
  const [preview, setPreview] = useState<CalendarDrag["preview"]>();
  const source = useRef<Dragged>();
  const clearDrag = () => { source.current = undefined; setPreview(undefined); };
  const days = useMemo(() => visibleDays(view, view === "agenda" ? today : date, agendaLength),
    [view, date, today, agendaLength]);
  const byDay = useMemo(() => calendarEntries(data.tasks, index, days[0], days[days.length - 1]), [data, index, days]);
  const backlog = useMemo(() => planning.filter(task => index.available(task)), [index, planning]);
  const selectView = (next: CalendarView) => updatePrefs({ view: next });
  const dayAdd = (day: string) => openAdd(today, { scheduledOn: day });
  const title = view === "day" ? dayTitle(date) : date.slice(0, 4) + "年" + Number(date.slice(5, 7)) + "月";

  useEffect(() => {
    const resize = () => setNarrow(window.innerWidth < 1100);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      const target = event.target;
      if (modal || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
        (target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable))) return;
      const k = event.key.toLowerCase();
      const next = views.find(value => value[2] === k);
      if (next) selectView(next[0]);
      else if (k === "t") setDate(today);
      else if (view !== "agenda" && (k === "arrowleft" || k === "arrowright")) {
        setDate(current => stepDate(view, current, k === "arrowleft" ? -1 : 1));
      } else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, today, view, updatePrefs]);

  const drag: CalendarDrag = {
    start(event, id, offset = 0) {
      source.current = { id, offset };
      event.dataTransfer.setData("text/plain", id);
      event.dataTransfer.effectAllowed = "move";
    },
    end: clearDrag,
    minute(event) {
      return gridMinute(event.clientY - event.currentTarget.getBoundingClientRect().top - (source.current?.offset ?? 0));
    },
    over(event, target) {
      const task = source.current && index.byId.get(source.current.id);
      if (!task) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (target.area !== "time") { setPreview(undefined); return; }
      const next = { day: target.day, minute: target.minute!, id: task.id,
        duration: task.duration ?? (task.scheduledOn ? 30 : 60) };
      setPreview(old => old?.day === next.day && old.minute === next.minute && old.id === next.id ? old : next);
    },
    drop(event, target) {
      const task = source.current && index.byId.get(source.current.id);
      clearDrag();
      if (!task) return;
      event.preventDefault();
      if (target.area === "plan") update(task.id, { scheduledOn: null, scheduledTime: null });
      else if (target.area === "time") update(task.id, {
        scheduledOn: target.day, scheduledTime: clockTime(target.minute!),
        ...(task.duration == null && !task.scheduledOn ? { duration: 60 } : {}),
      });
      else update(task.id, { scheduledOn: target.day, ...(target.area === "all-day" ? { scheduledTime: null } : {}) });
    },
    preview,
  };

  return <>
    <header className="v2-head v2-cal-head">
      <h1>{title}</h1>
      <div className="v2-cal-controls">
        {view !== "agenda" && collapsed && <button type="button" className="v2-mini v2-unscheduled-open"
          onClick={() => updatePrefs({ collapsed: false })}>未安排 · {backlog.length}</button>}
        {view !== "agenda" && <div className="v2-cal-nav">
          <button type="button" onClick={() => setDate(stepDate(view, date, -1))}>‹</button>
          <button type="button" onClick={() => setDate(today)}>今天</button>
          <button type="button" onClick={() => setDate(stepDate(view, date, 1))}>›</button>
        </div>}
        <div className="v2-seg">{views.map(([id, label]) => <button key={id} type="button"
          aria-pressed={id === view} onClick={() => selectView(id)}>{label}</button>)}</div>
      </div>
    </header>
    <div className="v2-calendar" onDragLeave={e => {
      if (e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) setPreview(undefined);
    }}>
      {view !== "agenda" && !collapsed && <aside className="v2-unscheduled"
        onDragOver={e => drag.over(e, { area: "plan" })} onDrop={e => drag.drop(e, { area: "plan" })}>
        <button type="button" className="v2-unscheduled-toggle" aria-expanded={!collapsed}
          onClick={() => updatePrefs({ collapsed: !collapsed })}>
          <span>▾</span> 未安排 <small>· {backlog.length}</small>
        </button>
        {<div className="v2-unscheduled-list">
          {backlog.length === 0 && <p className="v2-sub">没有未安排的任务</p>}
          {backlog.map(task => <div key={task.id} draggable onDragStart={e => drag.start(e, task.id)} onDragEnd={drag.end}>
            <Row {...{ task, index, today }} compact />
          </div>)}
        </div>}
      </aside>}
      {view === "month" ? <MonthView {...{ days, byDay, today, index, drag, dayAdd }} month={date.slice(0, 7)}
        showDay={day => { setDate(day); selectView("day"); }} />
        : view === "agenda" ? <AgendaView {...{ days, byDay, today, index }} more={() => setAgendaLength(n => n + 30)} />
        : <TimeGrid {...{ days, byDay, today, now, index, drag, dayAdd }} timedAdd={(day, minute, duration) =>
          openAdd(today, { scheduledOn: day, scheduledTime: clockTime(minute), duration })} />}
    </div>
  </>;
}
