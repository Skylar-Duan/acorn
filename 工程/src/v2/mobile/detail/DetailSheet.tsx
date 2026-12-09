import { useState, type ReactNode } from "react";
import type { Decision, Entry, Priority, Task9 } from "../../../core/v9/model9";
import { addAfter, addEntry, createTask, removeAfter, retitle, review } from "../../../core/v9/ops";
import { weeklyProgress } from "../../../core/v9/repeat9";
import { activeProjects, openTasks } from "../../select";
import { useV2 } from "../../store9";
import { Check } from "../../ui/Check";
import { dayLabel } from "../../ui/Picker";
import { useMobile } from "../context";
import { Chip } from "../ui/Chip";
import { localClock } from "../ui/DateFields";
import { ChoiceList, DateOption, priorityLabels, repeatLabel, RepeatOption, TaskPicker } from "../ui/FieldSheet";
import { Sheet } from "../ui/Sheet";
import { SlideToConfirm } from "../ui/SlideToConfirm";
import { SwipeRow } from "../ui/SwipeRow";

type Field = "日期" | "截止日期" | "项目" | "负责人" | "验收人" | "优先级" | "重复" | "协办方" | "提出人";
const decisions = { pass: "通过", pass_with_fix: "附条件通过", return: "退回" };
export function DetailSheet({ task, close }: { task: Task9; close(): void }) {
  const { index, today } = useMobile();
  const data = useV2(s => s.data);
  const change = useV2(s => s.change);
  const update = useV2(s => s.updateTask);
  const complete = useV2(s => s.complete);
  const drop = useV2(s => s.drop);
  const remove = useV2(s => s.softDelete);
  const [field, setField] = useState<Field | "＋" | "前置任务" | "添加子任务">();
  const [title, setTitle] = useState<string>();
  const [comment, setComment] = useState("");
  const [childTitle, setChildTitle] = useState("");
  const [decision, setDecision] = useState<Decision>("pass");
  const [reviewText, setReviewText] = useState("");
  const state = index.state(task);
  const children = index.children(task.id);
  const prerequisites = (task.after ?? []).map(id => index.byId.get(id)).filter((item): item is Task9 => !!item && index.isAlive(item));
  const followers = data.tasks.filter(item => item.after?.includes(task.id) && index.isAlive(item));
  const projectId = index.effectiveProject(task);
  const projects = activeProjects(data);
  const name = (id?: string) => data.people.find(person => person.id === id)?.name ?? id;
  const projectName = (id?: string) => data.projects.find(project => project.id === id)?.name;
  const closeField = () => setField(undefined);
  const owner = task.owner ?? index.ancestors(task.id).find(item => item.owner)?.owner;
  const values: [Field, string | undefined][] = [
    ["日期", task.scheduledOn && [dayLabel(task.scheduledOn), task.scheduledTime].filter(Boolean).join(" ")],
    ["截止日期", task.due && dayLabel(task.due)], ["项目", projectName(projectId)],
    ["负责人", name(owner)], ["验收人", name(task.reviewer)], ["优先级", task.priority ? priorityLabels[task.priority] : undefined],
    ["重复", task.repeat && (weeklyProgress(task, today)?.text ?? repeatLabel(task.repeat))],
    ["协办方", index.effectiveCoProjects(task).map(projectName).filter(Boolean).join("、")],
    ["提出人", task.requester?.map(name).join("、")],
  ];
  const first = { id: "", title: "无" };
  const pickList = (options: Parameters<typeof ChoiceList>[0]["options"], select: (id: string) => void, stay = false) =>
    <Sheet title={field} close={closeField} footer={stay && <button className="m-primary" onClick={closeField}>确定</button>}>
      <ChoiceList options={options} select={id => { select(id); if (!stay) closeField(); }} />
    </Sheet>;
  const locked = index.parents.has(task.id);
  const toggle = (ids: string[] = [], id: string) => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
  function editor(): ReactNode {
    switch (field) {
      case "＋": return <Sheet label="＋" close={closeField}><ChoiceList options={values.filter(([key, value]) =>
        !value && (!locked || (key !== "项目" && key !== "协办方"))).map(([key]) => ({ id: key, title: key }))}
        select={id => setField(id as Field)} /></Sheet>;
      case "日期":
      case "截止日期": {
        const date = field === "日期";
        return <DateOption key={field} label={field} close={closeField} date={date ? task.scheduledOn : task.due}
          withTime={date} time={task.scheduledTime} duration={task.duration}
          save={value => { update(task.id, date ? { ...value, scheduledTime: value.scheduledTime ?? null, duration: value.duration ?? null } :
            { due: value.scheduledOn }); closeField(); }}
          clear={() => { update(task.id, date ? { scheduledOn: null, scheduledTime: null } : { due: null }); closeField(); }} />;
      }
      case "项目": return pickList([first, ...projects.map(project => ({ id: project.id, title: project.name, color: project.color }))],
        id => update(task.id, { projectId: id || null }));
      case "负责人":
      case "验收人": return pickList([first, ...data.people.map(person => ({ id: person.id, title: person.name }))],
        id => update(task.id, field === "负责人" ? { owner: id || null } : { reviewer: id || null }));
      case "优先级": return pickList(priorityLabels.map((title, id) => ({ id: String(id), title })),
        id => update(task.id, { priority: Number(id) as Priority }));
      case "重复": return <RepeatOption value={task.repeat} day={task.scheduledOn ?? today} close={closeField}
        save={repeat => { update(task.id, { repeat }); closeField(); }} />;
      case "协办方": return pickList(projects.filter(project => project.id !== projectId).map(project => ({
        id: project.id, title: project.name, color: project.color, active: task.coProjects?.includes(project.id),
      })), id => update(task.id, { coProjects: toggle(task.coProjects, id) }), true);
      case "提出人": return pickList(data.people.map(person => ({ id: person.id, title: person.name, active: task.requester?.includes(person.id) })),
        id => update(task.id, { requester: toggle(task.requester, id) }), true);
      case "前置任务": return <Sheet title="添加前置任务" full close={closeField}>
        <TaskPicker tasks={openTasks(data, index).filter(item => index.canAddAfter(task.id, item.id).ok && !task.after?.includes(item.id))}
          pick={id => { change((current, ctx) => addAfter(current, task.id, id, ctx)); closeField(); }} />
      </Sheet>;
      case "添加子任务": return <Sheet title={field} close={closeField} footer={<button className="m-primary" disabled={!childTitle.trim()}
        onClick={() => {
          if (change((current, ctx) => createTask(current, { title: childTitle.trim(), parentId: task.id }, ctx))) {
            setChildTitle(""); closeField();
          }
        }}>添加子任务</button>}>
        <input autoFocus className="m-input" placeholder="添加子任务" value={childTitle} onChange={event => setChildTitle(event.target.value)} />
      </Sheet>;
    }
  }
  const finishTitle = () => {
    if (title?.trim()) change((current, ctx) => retitle(current, task.id, title, ctx));
    setTitle(undefined);
  };
  const canReview = task.status === "review" && task.reviewer === "me";
  const submit = [...(task.timeline ?? [])].reverse().find(entry => entry.kind === "system" && entry.text === "提交验收");
  const progress = [...(task.timeline ?? [])].reverse().find(entry => entry.kind === "progress" && entry.by.startsWith("ai:"));
  return <>
    <Sheet label={task.title} close={close} expandable footer={<form className="m-comment" onSubmit={event => {
      event.preventDefault();
      if (comment.trim() && change((current, ctx) => addEntry(current, task.id, { kind: "comment", text: comment.trim() }, ctx))) setComment("");
    }}>
      <textarea rows={1} aria-label="添加评论" placeholder="添加评论" value={comment} onChange={event => setComment(event.target.value)} />
      <button className="m-send" disabled={!comment.trim()} aria-label="发送">↑</button>
    </form>}>
      <div className="m-detail-title"><Check title={task.title} state={state} onClick={() => complete(task.id)} />
        {title === undefined ? <button onClick={() => setTitle(task.title)}>{task.title}</button> :
          <input autoFocus className="m-input" value={title} onChange={event => setTitle(event.target.value)} onBlur={finishTitle}
            onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />}</div>
      <div className="m-chips m-attributes">{values.filter(([, value]) => value).map(([key, value]) =>
        <Chip key={key} aria-label={key} disabled={locked && (key === "项目" || key === "协办方")}
          onClick={() => setField(key)}>{key === "日期" || key === "项目" || key === "重复" ? value : `${key} · ${value}`}</Chip>)}
        {values.some(([, value]) => !value) && <Chip onClick={() => setField("＋")}>＋</Chip>}</div>
      {canReview && <section className="m-review">
        <strong>{name(submit?.by ?? index.effectiveOwner(task))} 提交了验收</strong> · {localClock(new Date(submit?.at ?? task.updatedAt))}
        {progress && <p>{progress.text}</p>}
        <div className="m-chips m-decisions">{(Object.keys(decisions) as Decision[]).map(key =>
          <Chip key={key} aria-pressed={key === decision} onClick={() => { setDecision(key); setReviewText(""); }}>
            {decisions[key]}{key !== "pass" && "…"}</Chip>)}</div>
        {decision !== "pass" && <textarea className="m-input" placeholder={decision === "return" ? "退回原因" : "需要补的事项"}
          value={reviewText} onChange={event => setReviewText(event.target.value)} required />}
        <SlideToConfirm label={decisions[decision]} disabled={decision !== "pass" && !reviewText.trim()} onConfirm={() =>
          change((current, ctx) => review(current, task.id, { decision, text: reviewText.trim(),
            fix: decision === "pass_with_fix" ? { title: reviewText.trim() } : undefined }, ctx))} />
      </section>}
      <section className="m-detail-section"><h2>子任务 · {children.filter(child => child.status === "done").length}/{children.length}
        <label className="m-switch">按顺序 <input type="checkbox" checked={task.sequential ?? false} onChange={event => update(task.id, { sequential: event.target.checked })} /></label>
      </h2>
        {children.map(child => <SwipeRow key={child.id} task={child} />)}
        <button className="m-text-action" onClick={() => setField("添加子任务")}>＋ 添加子任务</button>
      </section>
      <section className="m-detail-section"><h2>前置任务</h2>
        {prerequisites.map(item => <SwipeRow key={item.id} task={item} extra={<button type="button" aria-label="✕"
          onClick={() => change((current, ctx) => removeAfter(current, task.id, item.id, ctx))}>✕</button>} />)}
        <button className="m-text-action" onClick={() => setField("前置任务")}>＋ 添加前置任务</button>
      </section>
      {followers.length > 0 && <section className="m-detail-section"><h2>后续任务</h2>
        {followers.map(item => <SwipeRow key={item.id} task={item} />)}</section>}
      <section className="m-detail-section"><h2>动态</h2><Timeline entries={task.timeline ?? []} name={name} /></section>
      <div className="m-danger"><button onClick={() => { if (drop(task.id)) close(); }}>放弃</button>
        <button onClick={() => { if (remove(task.id)) close(); }}>删除</button></div>
    </Sheet>
    {editor()}
  </>;
}
function Timeline({ entries, name }: { entries: Entry[]; name(id: string): string | undefined }) {
  const rows: Entry[][] = [];
  const [expanded, setExpanded] = useState<string[]>([]);
  for (const entry of [...entries].sort((a, b) => a.at.localeCompare(b.at))) {
    const last = rows[rows.length - 1];
    if (entry.kind === "system" && last?.[0].kind === "system") last.push(entry);
    else rows.push([entry]);
  }
  return <div className="m-timeline">{rows.map(([entry, ...rest]) => entry.kind === "system" ?
    rest.length ? <div className="m-system" key={entry.id}>
      <button onClick={() => setExpanded(expanded.includes(entry.id) ? expanded.filter(id => id !== entry.id) : [...expanded, entry.id])}>
        {rest.length + 1} 条记录</button>
      {expanded.includes(entry.id) && [entry, ...rest].map(item => <div key={item.id}>{item.text}</div>)}
    </div> : <div key={entry.id} className="m-system">{entry.text}</div> :
    <div key={entry.id} className={`m-message ${entry.by === "me" ? "m-me" : ""}`}>
      <small>{name(entry.by)} · {localClock(new Date(entry.at))}</small>
      <div data-decision={entry.decision}>{entry.decision && <b>{decisions[entry.decision]}</b>}{entry.text}
        {entry.steps?.map((step, i) => <div key={i}>{step.done ? "✓" : "○"} {step.text}</div>)}</div>
    </div>)}</div>;
}
