import { useRef, useState } from "react";
import type { Priority } from "../../core/v9/model9";
import { createTask } from "../../core/v9/ops";
import { activeProjects, openTasks } from "../select";
import { destination, DESTINATION_LABEL, useV2, type AddTaskDraft, type Destination } from "../store9";
import { dayLabel } from "../ui/Picker";
import { useMobile } from "./context";
import { Chip } from "./ui/Chip";
import { ChoiceList, DateOption, priorityLabels, TaskPicker } from "./ui/FieldSheet";
import { Sheet } from "./ui/Sheet";

type Field = "日期" | "项目" | "协办方" | "提出人" | "优先级" | "前置任务";
export function AddTaskSheet({ initial, close }: { initial: Partial<AddTaskDraft>; close(): void }) {
  const [draft, setDraft] = useState<AddTaskDraft>({ title: "", ...initial });
  const [field, setField] = useState<Field>();
  const input = useRef<HTMLInputElement>(null);
  const data = useV2(s => s.data);
  const change = useV2(s => s.change);
  const { index } = useMobile();
  const projects = activeProjects(data);
  const project = projects.find(item => item.id === draft.projectId);
  const patch = (values: Partial<AddTaskDraft>) => setDraft(value => ({ ...value, ...values }));
  const closeField = () => setField(undefined);
  const picked = [project?.name, draft.coProjects?.map(id => projects.find(project => project.id === id)?.name).join("、"),
    draft.requester?.map(id => data.people.find(person => person.id === id)?.name).join("、"),
    draft.priority && priorityLabels[draft.priority], draft.afterId && index.byId.get(draft.afterId)?.title];
  const values: [Field, string | undefined][] = [
    ["日期", draft.scheduledOn ? [dayLabel(draft.scheduledOn), draft.scheduledTime].filter(Boolean).join(" ") : undefined],
    ["项目", picked[0] || undefined], ["协办方", picked[1] || undefined], ["提出人", picked[2] || undefined],
    ["优先级", picked[3] || undefined], ["前置任务", picked[4] || undefined],
  ];
  const target = destination(draft);
  const selectDestination = (value: Destination) => {
    if (value === "capture") patch({ projectId: undefined, coProjects: undefined, scheduledOn: undefined, scheduledTime: undefined, duration: undefined });
    if (value === "plan") {
      patch({ scheduledOn: undefined, scheduledTime: undefined, duration: undefined });
      if (!draft.projectId) setField("项目");
    }
    if (value === "schedule" && !draft.scheduledOn) setField("日期");
  };
  const save = () => {
    if (!draft.title.trim()) return;
    const saved = change((current, ctx) => createTask(current, { ...draft, title: draft.title.trim() }, ctx));
    if (!saved) return;
    patch({ title: "" });
    input.current?.focus();
  };
  const clear = { id: "", title: "无" };
  const toggle = (ids: string[] = [], id: string) => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
  return <>
    <Sheet label="添加任务" close={close} footer={<button type="submit" form="m-add-task" className="m-primary" disabled={!draft.title.trim()}>添加任务</button>}>
      <form id="m-add-task" onSubmit={event => { event.preventDefault(); save(); }}>
        <input className="m-input m-add-input" ref={input} autoFocus aria-label="添加任务" placeholder="添加任务"
          value={draft.title} onChange={event => patch({ title: event.target.value })} />
        <div className="m-chips m-add-fields">{values.map(([key, value]) =>
          <Chip key={key} aria-label={key} onClick={() => setField(key)}>{value || (key === "协办方" ? "＋ " : "") + key}</Chip>)}</div>
        <div className="m-dest"><small>添加到</small><div className="m-chips m-decisions">
          {(["capture", "plan", "schedule"] as const).map(value => <Chip key={value} aria-pressed={target === value}
            onClick={() => selectDestination(value)}>{DESTINATION_LABEL[value]}{value === "plan" && project && ` · ${project.name}`}</Chip>)}</div>
        </div>
      </form>
    </Sheet>
    {field === "日期" ? <DateOption label={field} close={closeField} withTime date={draft.scheduledOn ?? undefined}
      time={draft.scheduledTime ?? undefined} duration={draft.duration ?? undefined}
      save={value => { patch(value); closeField(); }}
      clear={() => { patch({ scheduledOn: undefined, scheduledTime: undefined, duration: undefined }); closeField(); }} /> :
      field && <Sheet title={field} close={closeField} full={field === "前置任务"} footer={
        (field === "协办方" || field === "提出人") && <button className="m-primary" onClick={closeField}>确定</button>
      }>
        {field === "项目" && <ChoiceList options={[clear, ...projects.map(item => ({ id: item.id, title: item.name, color: item.color }))]}
          select={id => { patch({ projectId: id || undefined, coProjects: draft.coProjects?.filter(value => value !== id) }); closeField(); }} />}
        {field === "协办方" && <ChoiceList options={projects.filter(item => item.id !== draft.projectId)
          .map(item => ({ id: item.id, title: item.name, color: item.color, active: draft.coProjects?.includes(item.id) }))}
          select={id => patch({ coProjects: toggle(draft.coProjects ?? undefined, id) })} />}
        {field === "提出人" && <ChoiceList options={data.people.map(item => ({ id: item.id, title: item.name, active: draft.requester?.includes(item.id) }))}
          select={id => patch({ requester: toggle(draft.requester ?? undefined, id) })} />}
        {field === "优先级" && <ChoiceList options={priorityLabels.map((title, i) => ({ id: String(i), title }))}
          select={id => { patch({ priority: Number(id) as Priority }); closeField(); }} />}
        {field === "前置任务" && <><Chip onClick={() => { patch({ afterId: undefined }); closeField(); }}>无</Chip>
          <TaskPicker tasks={openTasks(data, index)} pick={id => { patch({ afterId: id }); closeField(); }} /></>}
      </Sheet>}
  </>;
}
