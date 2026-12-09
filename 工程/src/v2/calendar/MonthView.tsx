import { useState } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import type { CalendarDrag } from "./CalendarPage";
import { CalendarItem } from "./CalendarItem";
import { weekdays, type CalendarEntry } from "./calendarModel";

export function MonthView({ days, byDay, today, index, drag, dayAdd, showDay, month }: {
  days: string[]; byDay: Map<string, CalendarEntry[]>; today: string; index: TaskIndex; drag: CalendarDrag;
  dayAdd(day: string): void; showDay(day: string): void; month: string;
}) {
  const [expanded, setExpanded] = useState<string>();
  return <div className="v2-cal-month">
    <div className="v2-cal-month-week">{[...weekdays.slice(1), weekdays[0]].map(day => <span key={day}>{day}</span>)}</div>
    <div className="v2-cal-month-grid">{days.map(day => {
      const entries = byDay.get(day) ?? [];
      return <div key={day} data-month-day={day} className={day === today ? "v2-cal-today" : ""}
        onClick={e => { if (e.target === e.currentTarget) dayAdd(day); }}
        onDragOver={e => drag.over(e, { area: "month", day })} onDrop={e => drag.drop(e, { area: "month", day })}>
        <button className={"v2-cal-month-date" + (day.startsWith(month) ? "" : " v2-sub")}
          type="button" onClick={() => showDay(day)}>{Number(day.slice(8))}</button>
        {entries.slice(0, expanded === day ? entries.length : 3).map(entry =>
          <CalendarItem key={entry.task.id} {...{ entry, index, today, drag }} />)}
        {entries.length > 3 && <button type="button" className="v2-cal-more" aria-expanded={expanded === day}
          onClick={() => setExpanded(expanded === day ? undefined : day)}>+{entries.length - 3}</button>}
      </div>;
    })}</div>
  </div>;
}
