import { useState } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import type { Decision, Task9 } from "../../core/v9/model9";
import { review } from "../../core/v9/ops";
import { useV2 } from "../store9";
import { clockLabel } from "./Timeline";

export function ReviewBar({ task, index }: { task: Task9; index: TaskIndex }) {
  const people = useV2(s => s.data.people);
  const change = useV2(s => s.change);
  const [decision, setDecision] = useState<Exclude<Decision, "pass">>();
  const [text, setText] = useState("");
  if (task.status !== "review" || task.reviewer !== "me") return null;
  const latest = [...(task.timeline ?? [])].sort((a, b) => b.at.localeCompare(a.at));
  const submit = latest.find(e => e.kind === "system" && e.text === "提交验收");
  const progress = latest.find(e => e.kind === "progress" && (e.by.startsWith("ai:") || people.some(p => p.id === e.by && p.kind === "ai")));
  const submitter = submit?.by ?? index.effectiveOwner(task);
  const name = people.find(p => p.id === submitter)?.name ?? submitter;
  const cancel = () => { setDecision(undefined); setText(""); };
  function finish(result: Decision) {
    const comment = text.trim();
    if (result !== "pass" && !comment) return;
    if (change((data, ctx) => review(data, task.id, {
      decision: result, text: result === "pass" ? undefined : comment,
      fix: result === "pass_with_fix" ? { title: comment } : undefined,
    }, ctx))) cancel();
  }
  return <section className="v2-review-bar">
    <b>{name} 提交了验收</b> · {clockLabel(submit?.at ?? task.updatedAt)}
    {progress && <p>{progress.text}</p>}
    <div className="v2-review-actions">
      <button type="button" className="v2-mini v2-pri" onClick={() => finish("pass")}>通过</button>
      <button type="button" className="v2-mini" onClick={() => { setText(""); setDecision("pass_with_fix"); }}>附条件通过…</button>
      <button type="button" className="v2-mini" onClick={() => { setText(""); setDecision("return"); }}>退回…</button>
    </div>
    {decision && <form onSubmit={e => { e.preventDefault(); finish(decision); }}>
      <input autoFocus className="v2-detail-input" required placeholder={decision === "return" ? "退回原因" : "需要补的事项"}
        value={text} onChange={e => setText(e.target.value)} onKeyDown={e => {
          if (e.key === "Escape") { e.stopPropagation(); cancel(); }
        }} />
      <button className="v2-mini" disabled={!text.trim()}>{decision === "return" ? "退回" : "附条件通过"}</button>
    </form>}
  </section>;
}
