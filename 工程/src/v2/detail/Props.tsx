import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { upsertPerson } from "../../core/v9/ops";
import { weeklyProgress } from "../../core/v9/repeat9";
import { fromYMD } from "../../core/dates";
import type { RepeatRule9 } from "../../core/v9/model9";
import type { TaskIndex } from "../../core/v9/derive";
import type { Task9 } from "../../core/v9/model9";
import { activeProjects } from "../select";
import { STATUS_LABEL } from "../selectProject";
import { useV2 } from "../store9";
import { DatePicker, dayLabel, Picker } from "../ui/Picker";
import { ProjectPicker } from "../ui/ProjectPicker";
import { ProjectDot } from "../ui/Row";

const priorities = ["无", "低", "中", "高"];
const repeatLabels = { daily: "每天", weekly: "每周", monthly: "每月", workday: "工作日", weeklyTimes: "每周 N 次" };
const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const EMPTY = "无";

export function Props({ task, index, today }: { task: Task9; index: TaskIndex; today: string }) {
  const data = useV2(s => s.data);
  const update = useV2(s => s.updateTask);
  const change = useV2(s => s.change);
  const notify = useV2(s => s.notify);
  const [shown, setShown] = useState<string>();
  const project = data.projects.find(p => p.id === index.effectiveProject(task));
  const co = index.effectiveCoProjects(task);
  const inherited = index.parents.has(task.id);
  const close = () => setShown(undefined);
  const name = (id: string) => data.people.find(person => person.id === id)?.name ?? id;
  const names = (ids: string[]) => ids.map(name).join("、");
  const dateText = (date?: string, time?: string) => date ? [dayLabel(date), time].filter(Boolean).join(" ") : undefined;
  const allTags = useMemo(() => tagList(data.tasks), [data.tasks]);
  const toggle = (ids: string[], id: string) => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];

  function field(label: string, value: ReactNode, picker: ReactNode, empty = EMPTY, locked = false) {
    return <div className="v2-attribute" onBlur={e => {
      if (shown === label && (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))) close();
    }}>
      <button type="button" aria-label={label} aria-expanded={locked ? undefined : shown === label}
        className={!value || locked ? "v2-muted" : ""}
        onClick={() => locked ? notify("子任务跟随母任务的项目") : setShown(shown === label ? undefined : label)}>
        <span>{label}</span><span>{value || empty}</span>
      </button>
      {shown === label && <div className="v2-attribute-picker">{picker}</div>}
    </div>;
  }
  function choices(label: string, options: ReactNode) {
    return <Picker label={label} close={close} className="v2-choice">{options}</Picker>;
  }
  function personField(key: "owner" | "reviewer", label: string) {
    const id = key === "owner" ? task.owner ?? index.ancestors(task.id).find(parent => parent.owner)?.owner : task.reviewer;
    const choose = (value: string | null) => { update(task.id, { [key]: value }); close(); };
    const person = data.people.find(p => p.id === id);
    return field(label, id && <span className="v2-project-tag">
      <span className={"v2-av" + (person?.kind === "ai" ? " v2-av-ai" : "")} aria-hidden="true">{Array.from(name(id))[0]}</span>{name(id)}
    </span>, choices(label, <>
      <button type="button" onClick={() => choose(null)}>无</button>
      {data.people.map(person => <button key={person.id} type="button" aria-pressed={person.id === id}
        onClick={() => choose(person.id)}>{person.name}</button>)}
    </>));
  }
  return <div className="v2-attributes" onKeyDown={e => {
    if (e.key === "Escape" && shown) { e.stopPropagation(); close(); }
  }}>
    <div className="v2-attribute-read"><span>状态</span><span className={"v2-status v2-status-" + index.state(task)}>{STATUS_LABEL[index.state(task)]}</span></div>
    {personField("owner", "负责人")}
    {personField("reviewer", "验收人")}
    {field("日期", dateText(task.scheduledOn, task.scheduledTime), <DatePicker {...{ today, close }}
      date={task.scheduledOn} time={task.scheduledTime} withTime onPick={(scheduledOn, scheduledTime) => {
        update(task.id, { scheduledOn, scheduledTime: scheduledTime ?? null }); close();
      }} onClear={() => { update(task.id, { scheduledOn: null, scheduledTime: null }); close(); }} />, "未安排")}
    {field("截止日期", dateText(task.due), <DatePicker {...{ today, close }} date={task.due}
      onPick={due => { update(task.id, { due }); close(); }}
      onClear={() => { update(task.id, { due: null }); close(); }} />, "未安排")}
    {field("优先级", index.effectivePriority(task) ? priorities[index.effectivePriority(task)] : undefined, choices("优先级",
      ([0, 1, 2, 3] as const).map(priority => <button key={priority} type="button" onClick={() => {
        update(task.id, { priority }); close();
      }}>{priorities[priority]}</button>)))}
    {field("项目", project && <span className="v2-project-tag"><ProjectDot project={project} />{project.name}</span>,
      <ProjectPicker {...{ task, close }} />, EMPTY, inherited)}
    {field("协办方", co.map(id => data.projects.find(p => p.id === id)?.name ?? id).join("、"),
      choices("协办方", activeProjects(data).filter(p => p.id !== project?.id).map(p =>
        <label key={p.id}><input type="checkbox" checked={co.includes(p.id)}
          onChange={() => update(task.id, { coProjects: toggle(co, p.id) })} /><ProjectDot project={p} />{p.name}</label>)), EMPTY, inherited)}
    {field("提出人", names(task.requester ?? []), choices("提出人", <>
      {data.people.map(person =>
        <label key={person.id}><input type="checkbox" checked={task.requester?.includes(person.id) ?? false}
          onChange={() => {
            const requester = toggle(task.requester ?? [], person.id);
            update(task.id, { requester: requester.length ? requester : null });
          }} />{person.name}</label>)}
      <AddName label="新提出人" placeholder="输入名字，回车添加" onAdd={value => {
        const known = data.people.find(p => p.name === value);
        const id = known?.id ?? "person:" + value;
        if (!known) change((d, ctx) => upsertPerson(d, {
          id, name: value, kind: "person", order: Math.max(0, ...d.people.map(p => p.order)) + 1, updatedAt: ctx.now,
        }, ctx));
        if (!task.requester?.includes(id)) update(task.id, { requester: [...(task.requester ?? []), id] });
      }} />
    </>))}
    {field("标签", task.tags?.join("、"), choices("标签", <TagChoices task={task} allTags={allTags}
      save={tags => update(task.id, { tags: tags.length ? tags : null })} />))}
    <div className="v2-attribute-read"><span>添加于</span><span>{createdText(task.createdAt)}</span></div>
    {field("重复", task.repeat && (weeklyProgress(task, today)?.text ?? repeatText(task.repeat)), <RepeatPicker current={task.repeat} close={close}
      day={task.scheduledOn ?? today} save={repeat => { update(task.id, { repeat }); close(); }} />)}
  </div>;
}

/** 账本里用过的标签，用得多的在前 */
export function tagList(tasks: Task9[]) {
  const count = new Map<string, number>();
  for (const task of tasks) if (!task.deletedAt) for (const tag of task.tags ?? []) count.set(tag, (count.get(tag) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh")).map(([tag]) => tag);
}

function createdText(at: string) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function AddName({ label, placeholder, onAdd }: { label: string; placeholder: string; onAdd(value: string): void }) {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim().replace(/^#/, "");
    if (!value) return;
    onAdd(value);
    setText("");
  };
  return <form className="v2-add-name" onSubmit={submit}>
    <input aria-label={label} placeholder={placeholder} value={text} onChange={e => setText(e.target.value)} />
  </form>;
}

function TagChoices({ task, allTags, save }: { task: Task9; allTags: string[]; save(tags: string[]): void }) {
  const mine = task.tags ?? [];
  return <>
    {allTags.map(tag => <label key={tag}><input type="checkbox" checked={mine.includes(tag)}
      onChange={() => save(mine.includes(tag) ? mine.filter(t => t !== tag) : [...mine, tag])} />{tag}</label>)}
    <AddName label="新标签" placeholder="输入标签，回车添加" onAdd={tag => { if (!mine.includes(tag)) save([...mine, tag]); }} />
  </>;
}

function repeatText(rule: RepeatRule9) {
  if (rule.kind === "weeklyTimes") return `每周 ${rule.times} 次`;
  if (rule.kind === "weekly") return "每周" + rule.days.map(day => weekdays[day]?.slice(1)).join("、");
  if (rule.kind === "monthly") return "每月 " + rule.day + " 日";
  if (rule.kind === "daily" && rule.every > 1) return "每 " + rule.every + " 天";
  return repeatLabels[rule.kind];
}

function RepeatPicker({ current, day, close, save }: {
  current?: RepeatRule9; day: string; close(): void; save(rule: RepeatRule9 | null): void;
}) {
  const [draft, setDraft] = useState(current);
  const base = fromYMD(day);
  const rules: RepeatRule9[] = [
    { kind: "daily", every: 1 }, { kind: "weekly", days: [base.getDay()] },
    { kind: "monthly", day: base.getDate() }, { kind: "workday" }, { kind: "weeklyTimes", times: 1 },
  ];
  return <Picker label="重复" close={close}>
    <div className="v2-quickdates">
      <button type="button" className="v2-mini" onClick={() => save(null)}>无</button>
      {rules.map(rule => <button type="button" className="v2-mini" key={rule.kind} aria-pressed={rule.kind === draft?.kind}
        onClick={() => setDraft(current?.kind === rule.kind ? current : rule)}>{repeatLabels[rule.kind]}</button>)}
    </div>
    {draft && <form className="v2-repeat" onSubmit={e => { e.preventDefault(); save(draft); }}>
      {draft.kind === "weeklyTimes" && <select aria-label="每周 N 次" value={draft.times} onChange={e => setDraft({ ...draft, times: Number(e.target.value) })}>
        {[1, 2, 3, 4, 5, 6, 7].map(n => <option key={n}>{n}</option>)}
      </select>}
      {draft.kind === "daily" && <label>每 <input type="number" aria-label="每天" min={1} required value={draft.every || ""}
        onChange={e => setDraft({ ...draft, every: Number(e.target.value) })} /> 天</label>}
      {draft.kind === "monthly" && <label>每月 <input type="number" aria-label="每月" min={1} max={31} required value={draft.day || ""}
        onChange={e => setDraft({ ...draft, day: Number(e.target.value) })} /> 日</label>}
      {draft.kind === "weekly" && <div className="v2-repeat-days">{[1, 2, 3, 4, 5, 6, 0].map(i =>
        <button type="button" key={i} className="v2-mini" aria-pressed={draft.days.includes(i)} onClick={() => {
          const days = draft.days.includes(i) ? draft.days.filter(d => d !== i) : [...draft.days, i].sort((a, b) => a - b);
          setDraft({ ...draft, days });
        }}>{weekdays[i]}</button>)}</div>}
      <button type="submit" className="v2-mini v2-pri" disabled={draft.kind === "weekly" && !draft.days.length}>重复</button>
    </form>}
  </Picker>;
}
