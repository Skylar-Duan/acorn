import { useState, type ReactNode } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import type { Priority } from "../../core/v9/model9";
import { activeProjects, openTasks } from "../select";
import { canSaveDraft, destination, DESTINATION_LABEL, useV2, type Destination } from "../store9";
import { DatePicker, dayLabel, Picker } from "./Picker";
import { ProjectDot } from "./Row";

type Field = "date" | "project" | "coProjects" | "priority" | "requester" | "after" | "parent";
const PRIORITY: Record<Priority, string> = { 0: "无", 1: "低", 2: "中", 3: "高" };

export function AddTask({ today, index }: { today: string; index: TaskIndex }) {
  const data = useV2(s => s.data);
  const draft = useV2(s => s.addTask)!;
  const change = useV2(s => s.changeDraft);
  const save = useV2(s => s.createTask);
  const [field, setField] = useState<Field>();
  const projects = activeProjects(data);
  const selected = data.projects.find(p => p.id === draft.projectId);
  const current = destination(draft);
  const options = openTasks(data, index);
  const closePicker = () => setField(undefined);
  const toggle = (id: Field) => setField(previous => previous === id ? undefined : id);
  const pick = (id: Field, text: ReactNode, more = false, disabled = false) =>
    <button type="button" className="v2-bd" aria-expanded={field === id}
      disabled={disabled} onClick={() => toggle(id)}>{text}{!more && " ▾"}</button>;
  const parent = draft.parentId ? index.byId.get(draft.parentId) : undefined;
  const validParents = options.filter(t => !draft.afterId || (draft.afterId !== t.id && !index.ancestors(t.id).some(a => a.id === draft.afterId)));
  const validPre = options.filter(t => !parent || (parent.id !== t.id && !index.ancestors(parent.id).some(a => a.id === t.id)));

  function moveTo(target: Destination) {
    if (target === "schedule") setField("date");
    if (target === "plan") {
      change({ scheduledOn: undefined, scheduledTime: undefined });
      setField(draft.projectId ? undefined : "project");
    }
    if (target === "capture") {
      change({ scheduledOn: undefined, scheduledTime: undefined, projectId: undefined, coProjects: undefined, parentId: undefined });
      closePicker();
    }
  }
  function projectOptions() {
    return <>
      <button type="button" onClick={() => { change({ projectId: undefined, coProjects: undefined, parentId: undefined }); closePicker(); }}>无</button>
      {projects.map(p => <button type="button" key={p.id} onClick={() => {
        change({ projectId: p.id, parentId: undefined, coProjects: draft.coProjects?.filter(id => id !== p.id) });
        closePicker();
      }}><ProjectDot project={p} />{p.name}</button>)}
    </>;
  }
  function taskOptions(key: "parent" | "after") {
    return <>
      <button type="button" onClick={() => {
        if (key === "parent") change({ parentId: undefined, projectId: undefined, coProjects: undefined });
        else change({ afterId: undefined });
        closePicker();
      }}>无</button>
      {(key === "parent" ? validParents : validPre).map(t => <button type="button" key={t.id} onClick={() => {
        if (key === "parent") {
          const projectId = index.effectiveProject(t);
          change({ parentId: t.id, projectId, coProjects: undefined });
          setField(projectId || draft.scheduledOn ? undefined : "date");
        } else {
          change({ afterId: t.id });
          closePicker();
        }
      }}>{t.title}</button>)}
    </>;
  }

  return <div className="v2-layer v2-add-layer" onMouseDown={e => { if (e.target === e.currentTarget) change(); }}>
    <form className="v2-addm" role="dialog" aria-modal="true" aria-label="添加任务"
      onSubmit={e => { e.preventDefault(); save(); }}
      onKeyDown={e => {
        if (e.key === "Escape") { e.stopPropagation(); if (field) closePicker(); else change(); }
        // 点过「会放到」后焦点落在按钮上，回车照样是保存，不是再点一次按钮
        else if (e.key === "Enter" && !field && (e.target as HTMLElement).closest(".v2-dest")) { e.preventDefault(); save(); }
      }}>
      <input className="v2-in" aria-label="添加任务" placeholder="添加任务" value={draft.title} autoFocus
        onChange={e => change({ title: e.target.value })} />
      <div className="v2-chipsr">
        {pick("date", draft.scheduledOn ? <>{dayLabel(draft.scheduledOn)} {weekdayText(draft.scheduledOn, draft.scheduledTime)}</> : "日期")}
        {pick("project", <>负责方 {selected && <><ProjectDot project={selected} />{selected.name}</>}</>)}
        {pick("coProjects", <>协办方 {projects.filter(p => draft.coProjects?.includes(p.id)).map(p =>
          <span key={p.id} className="v2-project-tag"><ProjectDot project={p} />{p.name}</span>)}</>,
          false, !draft.projectId || !!parent)}
        {pick("priority", `优先级${draft.priority ? " " + PRIORITY[draft.priority] : ""}`)}
        {pick("requester", draft.requester?.length ? "谁提的 " + data.people.find(p => p.id === draft.requester![0])?.name : "＋ 谁提的", !draft.requester?.length)}
        {pick("after", draft.afterId ? "在…之后 " + index.byId.get(draft.afterId)?.title : "＋ 在…之后", !draft.afterId)}
        {pick("parent", parent ? "母任务 " + parent.title : "＋ 放进母任务", !parent)}
      </div>
      {field === "date" && <DatePicker today={today} date={draft.scheduledOn} time={draft.scheduledTime} withTime close={closePicker}
        onPick={(day, time) => { change({ scheduledOn: day, scheduledTime: time }); closePicker(); }}
        onClear={draft.scheduledOn ? () => { change({ scheduledOn: undefined, scheduledTime: undefined }); closePicker(); } : undefined} />}
      {field === "project" && <Picker label="负责方" close={closePicker} className="v2-choice">{projectOptions()}</Picker>}
      {field === "coProjects" && <Picker label="协办方" close={closePicker} className="v2-choice">
        {projects.filter(p => p.id !== draft.projectId).map(p => <label key={p.id}>
          <input type="checkbox" checked={draft.coProjects?.includes(p.id) ?? false} onChange={e => {
            const old = draft.coProjects ?? [];
            change({ coProjects: e.target.checked ? [...old, p.id] : old.filter(id => id !== p.id) });
          }} /><ProjectDot project={p} />{p.name}
        </label>)}
        <button type="button" onClick={closePicker}>确定</button>
      </Picker>}
      {field === "priority" && <Picker label="优先级" close={closePicker} className="v2-choice">
        {([0, 1, 2, 3] as const).map(value => <button type="button" key={value} onClick={() => {
          change({ priority: value || undefined }); closePicker();
        }}>{PRIORITY[value]}</button>)}
      </Picker>}
      {field === "requester" && <Picker label="谁提的" close={closePicker} className="v2-choice">
        <button type="button" onClick={() => { change({ requester: undefined }); closePicker(); }}>无</button>
        {data.people.map(p => <button type="button" key={p.id} onClick={() => {
          change({ requester: [p.id] }); closePicker();
        }}>{p.name}</button>)}
      </Picker>}
      {(field === "after" || field === "parent") && <Picker label={field === "after" ? "在…之后" : "放进母任务"}
        close={closePicker} className="v2-choice">{taskOptions(field)}</Picker>}
      <div className="v2-dest">
        <span>会放到</span>
        <div className="v2-seg">
          {(["capture", "plan", "schedule"] as const).map(target =>
            <button type="button" key={target} aria-pressed={current === target} onClick={() => moveTo(target)}>
              {DESTINATION_LABEL[target]}{target === "schedule" && draft.scheduledOn && " · " + dayLabel(draft.scheduledOn)}
            </button>)}
        </div>
        <button type="submit" className="v2-kb" disabled={!canSaveDraft(draft)}>回车保存</button>
      </div>
      <div className="v2-rule">
        <span><b>日程</b>：填了日期</span><span><b>规划</b>：只填了项目</span>
        <span><b>随手记</b>：什么都没填</span><span>不属于哪个项目的事放<b>「个人」</b></span>
      </div>
    </form>
  </div>;
}

function weekdayText(day: string, time?: string | null) {
  if (time) return time;
  const weekday = new Date(day + "T12:00:00").getDay();
  return "周" + "日一二三四五六"[weekday];
}
