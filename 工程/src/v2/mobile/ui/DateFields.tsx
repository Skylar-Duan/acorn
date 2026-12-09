import { useState } from "react";
import { addDays, dayOfWeek, pad2, weekStart } from "../../../core/dates";
import { dayTitle, stepDate, visibleDays } from "../../calendar/calendarModel";
import { Chip } from "./Chip";

export function DateFields({ day, today, onDay }: { day?: string; today: string; onDay(day: string): void }) {
  const [month, setMonth] = useState(day ?? today);
  const pick = (value: string) => { onDay(value); setMonth(value); };
  const nextMonday = addDays(weekStart(today), 7);
  const shortcuts = [["今天", today], ["明天", addDays(today, 1)],
    ["周末", addDays(today, (6 - dayOfWeek(today) + 7) % 7)], ["下周一", nextMonday]];
  return <>
    <div className="m-chips">{shortcuts.map(([label, value]) =>
      <Chip key={label} aria-pressed={value === day} onClick={() => pick(value)}>{label}</Chip>)}</div>
    <div className="m-month-heading"><button aria-label="‹" onClick={() => setMonth(stepDate("month", month, -1))}>‹</button>
      <strong>{Number(month.slice(5, 7))}月</strong><button aria-label="›" onClick={() => setMonth(stepDate("month", month, 1))}>›</button></div>
    <div className="m-month-grid">
      {"一二三四五六日".split("").map(weekday => <small key={weekday}>{weekday}</small>)}
      {visibleDays("month", month).map(value => <button key={value} type="button" aria-label={dayTitle(value)}
        data-day={value} aria-pressed={day === value} className={value.slice(0, 7) === month.slice(0, 7) ? "" : "m-muted"}
        onClick={() => pick(value)}>{Number(value.slice(8))}</button>)}
    </div>
  </>;
}

export function TimeFields({ time, duration, onChange }: { time?: string; duration?: number; onChange(value: { scheduledTime?: string; duration?: number }): void }) {
  const [edit, setEdit] = useState<"时间" | "时长">();
  return <div className="m-time-fields">
    <button type="button" onClick={() => setEdit(edit === "时间" ? undefined : "时间")}>时间 <small>{time || "无"}</small></button>
    {edit === "时间" && <div className="m-inline"><input aria-label="时间" type="time" value={time ?? ""}
      onChange={e => onChange({ scheduledTime: e.target.value || undefined })} />
      <Chip onClick={() => { onChange({ scheduledTime: undefined }); setEdit(undefined); }}>无</Chip></div>}
    <button type="button" onClick={() => setEdit(edit === "时长" ? undefined : "时长")}>时长 <small>{duration ? durationLabel(duration) : "无"}</small></button>
    {edit === "时长" && <div className="m-inline"><input aria-label="时长" type="number" min={1} value={duration ?? ""}
      onChange={e => onChange({ duration: Math.max(1, Math.round(Number(e.target.value))) })} />
      <Chip onClick={() => { onChange({ duration: undefined }); setEdit(undefined); }}>无</Chip></div>}
  </div>;
}
export const durationLabel = (duration: number) => duration >= 60 ? `${Math.round(duration / 0.6) / 100} 小时` : `${duration} 分钟`;
export const localClock = (date: Date) => `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
