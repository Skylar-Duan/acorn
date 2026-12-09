import { useState } from "react";
import type { RepeatRule9, Task9 } from "../../../core/v9/model9";
import { fromYMD } from "../../../core/dates";
import { isFixedRepeat } from "../../../core/v9/repeat9";
import { describeRepeat } from "../../../core/recur";
import { dayTitle, weekdays } from "../../calendar/calendarModel";
import { searchTerms, searchTasks } from "../../search/searchModel";
import { useV2 } from "../../store9";
import { useMobile, type ScheduleChoice } from "../context";
import { Chip } from "./Chip";
import { DateFields, TimeFields } from "./DateFields";
import { Sheet } from "./Sheet";

export const priorityLabels = ["无", "低", "中", "高"];
export function ChoiceList({ options, select }: { options: { id: string; title: string; color?: string; active?: boolean }[];
  select(id: string): void }) {
  return <div className="m-choice">{options.map(option => <button key={option.id} type="button" aria-pressed={option.active}
    onClick={() => select(option.id)}>{option.color && <i style={{ background: option.color }} />}{option.title}{option.active && <span>✓</span>}</button>)}</div>;
}

export function TaskPicker({ tasks, pick }: { tasks: Task9[]; pick(id: string): void }) {
  const data = useV2(s => s.data);
  const [query, setQuery] = useState("");
  const terms = searchTerms(query);
  const options = terms.length ? searchTasks({ ...data, tasks }, terms).titles.map(result => result.task) : tasks;
  return <><input type="search" className="m-input" placeholder="搜索" aria-label="搜索" value={query}
    onChange={event => setQuery(event.target.value)} />
    <ChoiceList options={options.map(task => ({ id: task.id, title: task.title }))} select={pick} />
    {query.trim() && !options.length && <small>无结果</small>}</>;
}

export function DateOption({ label, close, date, time, duration, save, clear, withTime }: {
  label: string; close(): void; date?: string; time?: string; duration?: number; withTime?: boolean;
  save(value: ScheduleChoice): void; clear(): void;
}) {
  const { today } = useMobile();
  const [day, setDay] = useState(date ?? today);
  const [details, setDetails] = useState({ scheduledTime: time, duration });
  return <Sheet title={label} close={close} footer={<div className="m-inline">
    <Chip onClick={clear}>无</Chip>
    <button className="m-primary" onClick={() => save({ scheduledOn: day, ...details })} aria-label="确定">{dayTitle(day)} · 确定</button>
  </div>}>
    <DateFields day={day} today={today} onDay={setDay} />
    {withTime && <TimeFields time={details.scheduledTime} duration={details.duration} onChange={patch => setDetails(value => ({ ...value, ...patch }))} />}
  </Sheet>;
}

export function repeatLabel(rule: RepeatRule9) {
  if (rule.kind === "weeklyTimes") return `每周 ${rule.times} 次`;
  if (rule.kind === "workday") return "工作日";
  return isFixedRepeat(rule) ? describeRepeat(rule) : "重复";
}

export function RepeatOption({ value, day, close, save }: { value?: RepeatRule9; day: string; close(): void; save(rule: RepeatRule9 | null): void }) {
  const date = fromYMD(day);
  const [rule, setRule] = useState(value);
  const rules: { label: string; rule: RepeatRule9 }[] = [
    { label: "每天", rule: { kind: "daily", every: 1 } },
    { label: "每周", rule: { kind: "weekly", days: [date.getDay()] } },
    { label: "每月", rule: { kind: "monthly", day: date.getDate() } },
    { label: "工作日", rule: { kind: "workday" } },
    { label: "每周 N 次", rule: { kind: "weeklyTimes", times: 1 } },
  ];
  return <Sheet title="重复" close={close} footer={<button className="m-primary" disabled={!rule ||
    (rule.kind === "weekly" && !rule.days.length)} onClick={() => rule && save(rule)}>确定</button>}>
    <div className="m-chips"><Chip onClick={() => save(null)}>无</Chip>{rules.map(item =>
      <Chip key={item.label} aria-pressed={item.rule.kind === rule?.kind} onClick={() => setRule(value?.kind === item.rule.kind ? value : item.rule)}>{item.label}</Chip>)}</div>
    {rule?.kind === "weeklyTimes" && <select className="m-input" aria-label="每周 N 次" value={rule.times}
      onChange={event => setRule({ ...rule, times: Number(event.target.value) })}>
      {[1, 2, 3, 4, 5, 6, 7].map(count => <option key={count}>{count}</option>)}</select>}
    {rule?.kind === "weekly" && <div className="m-chips">{[1, 2, 3, 4, 5, 6, 0].map(n =>
      <Chip key={n} aria-pressed={rule.days.includes(n)} onClick={() => setRule({ ...rule, days: rule.days.includes(n) ?
        rule.days.filter(day => day !== n) : [...rule.days, n] })}>周{weekdays[n]}</Chip>)}</div>}
    {rule?.kind === "daily" && <input className="m-input" aria-label="每天" type="number" min={1} value={rule.every}
      onChange={event => setRule({ ...rule, every: Math.max(1, Number(event.target.value)) })} />}
    {rule?.kind === "monthly" && <input className="m-input" aria-label="每月" type="number" min={1} max={31} value={rule.day}
      onChange={event => setRule({ ...rule, day: Math.min(31, Math.max(1, Number(event.target.value))) })} />}
  </Sheet>;
}
