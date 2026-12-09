import { useState } from "react";
import type { Proposal9 } from "../../../core/v9/model9";
import { decideProposal } from "../../../core/v9/ops";
import { proposalText } from "../../proposalText";
import { useV2 } from "../../store9";
import { SlideToConfirm } from "../ui/SlideToConfirm";
import { useDrag } from "../ui/drag";
import { cardTransform } from "./DecisionCard";

export function ApprovalCard({ proposal, reason, later }: { proposal: Proposal9; reason: string; later(): void }) {
  const data = useV2(s => s.data);
  const change = useV2(s => s.change);
  const [approved, setApproved] = useState(() => proposal.changes.map((_, i) => i));
  const rejected = proposal.changes.length - approved.length;
  const label = [approved.length && `批准 ${approved.length} 项`, rejected && `拒绝 ${rejected} 项`].filter(Boolean).join(" · ");
  const confirm = () => change((current, ctx) => decideProposal(current, proposal.id, approved, ctx).data);
  const drag = useDrag(({ axis, x }) => {
    if (axis !== "horizontal") return;
    if (x < -64) later();
    if (x > 86) confirm();
  });
  return <div className="m-decision m-approval" {...drag.bind} style={{ transform: cardTransform(drag.offset) }}>
    <small>{reason}</small><h3>{proposal.summary}</h3>
    <div className="m-approval-rows">
      {proposal.changes.map((item, i) => <label key={i}>
        <input type="checkbox" checked={approved.includes(i)} onChange={e => setApproved(
          e.target.checked ? [...approved, i] : approved.filter(n => n !== i))} />
        <span>{proposalText(item, data)}{item.reason && <small>{item.reason}</small>}</span>
      </label>)}
    </div>
    <div onPointerDown={e => e.stopPropagation()}><SlideToConfirm label={label} onConfirm={confirm} onLater={later} /></div>
  </div>;
}
