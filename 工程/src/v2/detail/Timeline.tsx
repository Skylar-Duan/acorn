import { useState, type KeyboardEvent } from "react";
import { todayYMD } from "../../core/dates";
import type { TaskIndex } from "../../core/v9/derive";
import type { Entry, Task9 } from "../../core/v9/model9";
import { addEntry, deleteEntry, editEntry } from "../../core/v9/ops";
import { useV2 } from "../store9";
import { dayLabel } from "../ui/Picker";

const verdicts = { pass: "通过", pass_with_fix: "附条件通过", return: "退回" };
export function clockLabel(at: string) {
  return new Date(at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function timeLabel(at: string, today: string) {
  const day = todayYMD(new Date(at));
  return (day === today ? "" : dayLabel(day) + " ") + clockLabel(at);
}

function groupEntries(entries: Entry[]) {
  const groups: Entry[][] = [];
  for (const entry of [...entries].sort((a, b) => a.at.localeCompare(b.at))) {
    const previous = groups[groups.length - 1];
    if (entry.kind === "system" && previous?.[0].kind === "system" &&
      todayYMD(new Date(previous[0].at)) === todayYMD(new Date(entry.at))) previous.push(entry);
    else groups.push([entry]);
  }
  return groups;
}

export function Timeline({ task, index, today }: { task: Task9; index: TaskIndex; today: string }) {
  const people = useV2(s => s.data.people);
  const change = useV2(s => s.change);
  const open = useV2(s => s.openTask);
  const [editing, setEditing] = useState<string>();
  const [draft, setDraft] = useState("");
  const name = (id: string) => people.find(p => p.id === id)?.name ?? id;
  return <section className="v2-detail-section v2-timeline">
    <h3>动态</h3>
    {groupEntries(task.timeline ?? []).map(group => {
      const entry = group[0];
      if (entry.kind === "system") {
        const records = group.map(record => <div className="v2-system" key={record.id}>
          {name(record.by)} · {record.text} · {timeLabel(record.at, today)}
        </div>);
        return group.length === 1 ? records : <details key={entry.id}>
          <summary className="v2-system">{group.length} 条记录</summary>{records}
        </details>;
      }
      const author = name(entry.by);
      const fix = entry.fixTaskId ? index.byId.get(entry.fixTaskId) : undefined;
      const ai = people.some(p => p.id === entry.by && p.kind === "ai") || entry.by.startsWith("ai:");
      const saveEdit = () => {
        const text = draft.trim();
        if (text && (text === entry.text || change((data, ctx) => editEntry(data, task.id, entry.id, text, ctx)))) {
          setEditing(undefined);
        }
      };
      return <article key={entry.id} className="v2-entry">
        <span className={"v2-av" + (ai ? " v2-av-ai" : "")} aria-hidden="true">{Array.from(author)[0]}</span>
        <div className="v2-entry-body">
          <div className="v2-entry-head">
            <b>{author}{entry.kind === "progress" ? " · 进度" : ""}</b><time dateTime={entry.at}>{timeLabel(entry.at, today)}</time>
            {entry.decision && <span className={"v2-verdict v2-verdict-" + entry.decision}>{verdicts[entry.decision]}</span>}
            {entry.kind === "comment" && entry.by === "me" && <div className="v2-entry-actions">
              <button type="button" onClick={() => { setEditing(entry.id); setDraft(entry.text); }}>编辑</button>
              <button type="button" onClick={() => change((data, ctx) => deleteEntry(data, task.id, entry.id, ctx))}>删除</button>
            </div>}
          </div>
          {editing === entry.id ? <form className="v2-comment-edit" onSubmit={e => { e.preventDefault(); saveEdit(); }}>
            <textarea autoFocus className="v2-detail-input" aria-label="编辑" value={draft}
              onChange={e => setDraft(e.target.value)} onKeyDown={e => {
                if (e.key === "Escape") { e.stopPropagation(); setEditing(undefined); }
                sendOnShortcut(e, saveEdit);
              }} />
            <button type="submit" className="v2-mini" aria-label="编辑" disabled={!draft.trim()}>✓</button>
          </form> : entry.text && <div className="v2-entry-text">{entry.text}</div>}
          {entry.kind === "progress" && !!entry.steps?.length && <ul className="v2-steps">
            {entry.steps.map((step, i) => <li key={i} className={step.done ? "v2-step-done" : ""}>
              <span aria-hidden="true">{step.done ? "✓" : "○"}</span> {step.text}</li>)}
          </ul>}
          {fix && index.isAlive(fix) && <button type="button" className="v2-fix-link" onClick={() => open(fix.id)}>{fix.title}</button>}
        </div>
      </article>;
    })}
  </section>;
}

function sendOnShortcut(event: KeyboardEvent<HTMLTextAreaElement>, send: () => void) {
  if (event.key !== "Enter" || !event.ctrlKey || event.nativeEvent.isComposing) return;
  event.preventDefault();
  send();
}

export function Composer({ id }: { id: string }) {
  const change = useV2(s => s.change);
  const [draft, setDraft] = useState("");
  const send = () => {
    if (draft.trim() && change((data, ctx) => addEntry(data, id, { kind: "comment", text: draft.trim() }, ctx))) setDraft("");
  };
  return <form className="v2-composer" onSubmit={e => { e.preventDefault(); send(); }}>
    <textarea className="v2-detail-input" rows={2} placeholder="添加评论" aria-label="添加评论" value={draft}
      onChange={e => setDraft(e.target.value)} onKeyDown={e => sendOnShortcut(e, send)} />
    <button type="submit" className="v2-mini" aria-label="添加评论" disabled={!draft.trim()}>↑</button>
  </form>;
}
