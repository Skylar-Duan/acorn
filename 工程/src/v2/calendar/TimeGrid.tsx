import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent } from "react";
import { dayOfWeek } from "../../core/dates";
import type { TaskIndex } from "../../core/v9/derive";
import { useV2 } from "../store9";
import { dayLabel } from "../ui/Picker";
import { CalendarItem } from "./CalendarItem";
import type { CalendarDrag } from "./CalendarPage";
import { clockTime, DAY_MINUTES, gridMinute, HOUR_HEIGHT, placeEntries, snapMinutes, weekdays, type CalendarEntry } from "./calendarModel";

const pixels = (minute: number) => minute * HOUR_HEIGHT / 60;
type Gesture = { day: string; start: number; current: number; resizeId?: string; eventStart?: number; origin: number };
export function TimeGrid({ days, byDay, today, now, index, drag, dayAdd, timedAdd }: {
  days: string[]; byDay: Map<string, CalendarEntry[]>; today: string; now: Date; index: TaskIndex; drag: CalendarDrag;
  dayAdd(day: string): void; timedAdd(day: string, minute: number, duration: number): void;
}) {
  const update = useV2(s => s.updateTask);
  const readClock = useV2(s => s.now);
  const scroll = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<string>();
  const [gesture, setGesture] = useState<Gesture>();
  const clock = now.getHours() * 60 + now.getMinutes();
  const containsToday = days.includes(today);
  const timed = useMemo(() => new Map(days.map(day => [day, placeEntries(byDay.get(day) ?? [])])), [days, byDay]);
  const firstDay = days[0];
  const lastDay = days[days.length - 1];
  useEffect(() => {
    const current = readClock();
    if (scroll.current) scroll.current.scrollTop = pixels(containsToday
      ? Math.max(0, (current.getHours() - 1) * 60) : 480);
    setExpanded(undefined);
  }, [firstDay, lastDay, containsToday, readClock]);
  const columns = { "--day-columns": days.length } as CSSProperties;
  function dragTime(e: DragEvent, day: string, commit: boolean) {
    const target = { area: "time", day, minute: drag.minute(e) } as const;
    if (commit) drag.drop(e, target);
    else drag.over(e, target);
  }
  function startBlank(e: PointerEvent<HTMLDivElement>, day: string) {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    const minute = gridMinute(e.clientY - e.currentTarget.getBoundingClientRect().top);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setGesture({ day, start: minute, current: minute, origin: e.clientY });
  }
  function move(e: PointerEvent<HTMLElement>) {
    if (!gesture) return;
    const delta = snapMinutes((e.clientY - gesture.origin) * 60 / HOUR_HEIGHT);
    const current = Math.max(0, Math.min(DAY_MINUTES, gesture.start + delta));
    setGesture({ ...gesture, current });
  }
  function finish(e: PointerEvent<HTMLElement>) {
    if (!gesture) return;
    setGesture(undefined);
    if (gesture.resizeId) {
      if (gesture.start !== gesture.current) update(gesture.resizeId, { duration: gesture.current - gesture.eventStart! });
    } else {
      const start = Math.min(gesture.start, gesture.current);
      const duration = Math.abs(gesture.current - gesture.start);
      timedAdd(gesture.day, Math.min(start, DAY_MINUTES - 15), duration || 60);
    }
    e.stopPropagation();
  }
  return <div className="v2-timegrid" style={columns}>
    <div className="v2-cal-columns v2-cal-weekdays">
      <div />
      {days.map(day => <div key={day} className={day === today ? "v2-cal-today" : ""}>
        {weekdays[dayOfWeek(day)]} <b>{Number(day.slice(8))}</b>
      </div>)}
    </div>
    <div className="v2-cal-columns v2-cal-alldays">
      <small>全天</small>
      {days.map(day => {
        const entries = (byDay.get(day) ?? []).filter(entry => !entry.time);
        return <div className={day === today ? "v2-cal-today" : ""} data-all-day={day} key={day}
          onClick={e => { if (e.target === e.currentTarget) dayAdd(day); }}
          onDragOver={e => drag.over(e, { area: "all-day", day })} onDrop={e => drag.drop(e, { area: "all-day", day })}>
          {entries.slice(0, expanded === day ? entries.length : 3).map(entry =>
            <CalendarItem key={entry.task.id} {...{ entry, index, today, drag }} />)}
          {entries.length > 3 && <button type="button" className="v2-cal-more" aria-expanded={expanded === day}
            onClick={() => setExpanded(expanded === day ? undefined : day)}>+{entries.length - 3}</button>}
        </div>;
      })}
    </div>
    <div className="v2-cal-scroll" ref={scroll}>
      <div className="v2-cal-columns v2-cal-hours">
        <div className="v2-cal-clock">{Array.from({ length: 24 }, (_, i) =>
          <span key={i} style={{ top: i * HOUR_HEIGHT }}>{clockTime(i * 60)}</span>)}</div>
        {days.map(day => <div key={day} data-time-day={day} className={"v2-cal-lane" + (day === today ? " v2-cal-today" : "")}
          onPointerDown={e => startBlank(e, day)} onPointerMove={move} onPointerUp={finish}
          onPointerCancel={() => setGesture(undefined)}
          onDragOver={e => dragTime(e, day, false)} onDrop={e => dragTime(e, day, true)}>
          {timed.get(day)?.map(({ entry, start, end, lane, lanes, cascade }) => {
            const resizing = gesture?.resizeId === entry.task.id && gesture.day === day;
            const edge = resizing && gesture.current !== gesture.start ? gesture.current : end;
            const height = pixels(edge - start);
            return <CalendarItem key={entry.task.id} {...{ entry, index, today, drag }} timed style={{
              top: pixels(start), height: Math.max(12, height),
              ...(cascade ? {
                left: "calc(min(14px, 50% / " + Math.max(1, lanes - 1) + ") * " + lane + " + 2px)",
                width: "calc(100% - min(14px, 50% / " + Math.max(1, lanes - 1) + ") * " + lane + " - 4px)",
                zIndex: lane + 1, boxShadow: "0 0 0 1px var(--surface)",
              } : {
                left: "calc(" + lane / lanes * 100 + "% + 2px)",
                width: "calc(" + 100 / lanes + "% - 4px)",
              }),
            }}>
              <small className={height < 34 ? "v2-event-short" : undefined}>
                {entry.time}{height >= 34 ? "–" + clockTime(edge) : ""}
              </small>
              {entry.task.due && height >= 60 && <small>截止 {dayLabel(entry.task.due)}</small>}
              {!entry.ghost && <span className="v2-cal-resize" data-resize={entry.task.id}
                onPointerDown={e => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  setGesture({ day, resizeId: entry.task.id, eventStart: start, start: end, current: end, origin: e.clientY });
                }} onPointerMove={e => {
                  e.stopPropagation();
                  if (gesture?.resizeId === entry.task.id) {
                    const duration = Math.min(DAY_MINUTES - start, Math.max(15,
                      snapMinutes(end - start + (e.clientY - gesture.origin) * 60 / HOUR_HEIGHT)));
                    setGesture({ ...gesture, current: start + duration });
                  }
                }} onPointerUp={finish} onPointerCancel={() => setGesture(undefined)} onClick={e => e.stopPropagation()} />}
            </CalendarItem>;
          })}
          {day === today && <i className="v2-cal-now" style={{ top: pixels(clock) }} />}
          {drag.preview?.day === day && <div className="v2-cal-preview" style={{
            top: pixels(drag.preview.minute), height: pixels(Math.min(drag.preview.duration, DAY_MINUTES - drag.preview.minute)),
          }}>{clockTime(drag.preview.minute)}–{clockTime(Math.min(DAY_MINUTES, drag.preview.minute + drag.preview.duration))}</div>}
          {gesture?.day === day && !gesture.resizeId && <div className="v2-cal-preview" style={{
            top: pixels(Math.min(gesture.start, gesture.current)),
            height: pixels(Math.max(15, Math.abs(gesture.current - gesture.start))),
          }} />}
        </div>)}
      </div>
    </div>
  </div>;
}
