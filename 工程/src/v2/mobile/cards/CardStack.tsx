import { useEffect, useRef, useState } from "react";
import { needId, needReason, type Need } from "../../needs";
import { useV2 } from "../../store9";
import { useMobile } from "../context";
import { Sheet } from "../ui/Sheet";
import { ApprovalCard } from "./ApprovalCard";
import { DecisionCard } from "./DecisionCard";

export function CardStack({ needs }: { needs: Need[] }) {
  const { today, now } = useMobile();
  const data = useV2(s => s.data);
  const dismiss = useV2(s => s.dismiss);
  const notify = useV2(s => s.notify);
  const [expanded, setExpanded] = useState(false);
  const firstCount = useRef(0);
  const previous = useRef(0);
  useEffect(() => {
    if (previous.current && !needs.length) {
      const timer = setTimeout(() => notify("需要处理的都处理好了"), 1600);
      previous.current = 0;
      setExpanded(false);
      return () => clearTimeout(timer);
    }
    previous.current = needs.length;
  }, [needs.length, notify]);
  const need = needs[0];
  if (!need) return null;
  const key = needId(need);
  const reason = needReason(need, now, data.people);
  const later = () => dismiss(need.kind, key, today, true);
  const start = () => { firstCount.current = needs.length; setExpanded(true); };
  const card = need.kind === "approval" ? <ApprovalCard key={key} proposal={need.proposal} {...{ reason, later }} />
    : <DecisionCard key={key + need.kind} {...{ need, reason, later }} />;
  return <section className="m-needs">
    <button type="button" className="m-section-control" onClick={start}>需要处理 · {needs.length}</button>
    <div className="m-stack" data-depth={Math.min(3, needs.length)}>
      {expanded ? <button type="button" className="m-decision m-stack-preview" onClick={start}>
        <small>{reason}</small><strong>{need.kind === "approval" ? need.proposal.summary : need.task.title}</strong>
      </button> : card}
    </div>
    {expanded && <Sheet label="需要处理" full variant="decision" close={() => setExpanded(false)}>
      <div className="m-card-counter"><div><h2>需要处理</h2><small>{Math.max(1, firstCount.current - needs.length + 1)} / {Math.max(firstCount.current, needs.length)}</small></div>
        <button onClick={() => setExpanded(false)}>✕</button></div>
      <div className="m-stack" data-depth={Math.min(3, needs.length)}>{card}</div>
    </Sheet>}
  </section>;
}
