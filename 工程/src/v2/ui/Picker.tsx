import { useState, type ReactNode } from "react";
import { addDays, fromYMD, monthEnd, monthStart, toYMD, weekendOf, weekStart } from "../../core/dates";
import { dateOptions } from "../../core/options";
import { useV2 } from "../store9";

const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
export function dayLabel(date: string) {
  const day = fromYMD(date);
  return `${day.getMonth() + 1}月${day.getDate()}日`;
}
export const weekday = (date: string) => weekdays[fromYMD(date).getDay()];

export function Picker({ label, close, children, className = "" }: {
  label: string; close(): void; children: ReactNode; className?: string;
}) {
  return <div className={`v2-picker ${className}`} role="group" aria-label={label}
    onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
    {children}
  </div>;
}

export function DatePicker({ today, date, time, onPick, onClear, close, withTime = false }: {
  today: string; date?: string | null; time?: string | null; withTime?: boolean;
  onPick(day: string, time?: string): void; onClear?(): void; close(): void;
}) {
  const settings = useV2(s => s.data.settings);
  const [month, setMonth] = useState(monthStart(date || today));
  const [clock, setClock] = useState(time ?? "");
  const quick = settings.dateShortcuts === undefined
    ? [
      { key: "today", label: "今天", ymd: today },
      { key: "tomorrow", label: "明天", ymd: addDays(today, 1) },
      { key: "weekend", label: "周末", ymd: weekendOf(today, settings.weekendDay, 0) },
      { key: "nextMonday", label: "下周一", ymd: addDays(weekStart(today), 7) },
    ]
    : dateOptions(today, settings);
  const first = weekStart(month);
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  const dateHead = fromYMD(month);
  function pick(day: string) { onPick(day, withTime && clock ? clock : undefined); }
  return <Picker label="日期" close={close} className="v2-date-picker">
    <div className="v2-quickdates">
      {quick.map(item => <button type="button" className="v2-mini" key={item.key} onClick={() => pick(item.ymd)}>{item.label}</button>)}
    </div>
    <div className="v2-month">
      <button type="button" aria-label="上个月" onClick={() => setMonth(monthStart(addDays(month, -1)))}>‹</button>
      <b>{dateHead.getFullYear()}年{dateHead.getMonth() + 1}月</b>
      <button type="button" aria-label="下个月" onClick={() => setMonth(addDays(monthEnd(month), 1))}>›</button>
    </div>
    <div className="v2-month-grid">
      {[...weekdays.slice(1), weekdays[0]].map(label => <span key={label}>{label}</span>)}
      {days.map(day => <button type="button" key={day} aria-label={day} aria-pressed={day === date}
        className={day.slice(0, 7) === month.slice(0, 7) ? "" : "v2-muted"}
        onClick={() => pick(day)}>{fromYMD(day).getDate()}</button>)}
    </div>
    {(withTime || onClear) && <div className="v2-date-footer">
      {withTime && <label>时间 <input type="time" aria-label="时间" value={clock}
        onChange={e => setClock(e.target.value)} /></label>}
      {withTime && date && <button type="button" className="v2-mini" onClick={() => pick(date)}>安排</button>}
      {onClear && <button type="button" className="v2-mini" onClick={onClear}>清除日期</button>}
    </div>}
  </Picker>;
}

export const monthDay = (date: Date) => dayLabel(toYMD(date));
