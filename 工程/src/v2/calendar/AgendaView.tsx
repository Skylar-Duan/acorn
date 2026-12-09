import { addDays } from "../../core/dates";
import type { TaskIndex } from "../../core/v9/derive";
import { Row } from "../ui/Row";
import { dayTitle, type CalendarEntry } from "./calendarModel";

export function AgendaView({ days, byDay, today, index, more }: {
  days: string[]; byDay: Map<string, CalendarEntry[]>; today: string; index: TaskIndex; more(): void;
}) {
  const tomorrow = addDays(today, 1);
  return <div className="v2-body v2-agenda">
    {days.map(day => {
      const entries = byDay.get(day);
      if (!entries?.length) return null;
      return <section key={day}>
        <h2>{dayTitle(day)}{day === today ? " · 今天" : day === tomorrow ? " · 明天" : ""}</h2>
        {entries.map(({ task, time, ghost }) => <Row key={task.id} {...{ task, index, today }} time={time ?? "全天"}
          calendarCheck={{ ghost, ...(task.kind === "habit" ? { checked: !!task.checkIns?.includes(day), enabled: day === today } : {}) }} />)}
      </section>;
    })}
    <button type="button" className="v2-mini" onClick={more}>显示更多</button>
  </div>;
}
