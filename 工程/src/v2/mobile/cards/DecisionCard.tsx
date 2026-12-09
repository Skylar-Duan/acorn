import { useState } from "react";
import type { Need } from "../../needs";
import { useV2 } from "../../store9";
import { useMobile } from "../context";
import { Chip } from "../ui/Chip";
import { durationLabel } from "../ui/DateFields";
import { SlideToConfirm } from "../ui/SlideToConfirm";
import { useDrag } from "../ui/drag";

const options = {
  late: ["安排到今天", "安排…", "放回规划"],
  due: ["安排到今天", "安排…"],
  unlocked: ["开始", "安排…"],
  review: ["查看"],
  stale: ["安排…", "放回规划"],
};
export function DecisionCard({ need, reason, later }: { need: Exclude<Need, { kind: "approval" }>; reason: string; later(): void }) {
  const { task, kind } = need;
  const { index, today, show } = useMobile();
  const projects = useV2(s => s.data.projects);
  const update = useV2(s => s.updateTask);
  const start = useV2(s => s.start);
  const open = useV2(s => s.openTask);
  const [choice, select] = useState(options[kind][0]);
  const confirm = () => {
    switch (choice) {
      case "安排到今天": update(task.id, { scheduledOn: today }); break;
      case "安排…": show({ kind: "schedule", task }); break;
      case "放回规划": update(task.id, { scheduledOn: null, scheduledTime: null,
        ...(kind === "stale" ? { projectId: "project:personal" } : {}) }); break;
      case "开始": start(task.id); break;
      case "查看": open(task.id); break;
    }
  };
  const drag = useDrag(({ axis, x }) => {
    if (axis !== "horizontal") return;
    if (x < -64) later();
    if (x > 86) confirm();
  });
  const project = projects.find(item => item.id === index.effectiveProject(task));
  return <div className="m-decision" {...drag.bind} style={{ transform: cardTransform(drag.offset) }}>
    <small className={kind === "due" ? "m-red" : ""}>{reason}</small>
    <h3>{task.title}</h3>
    {(project || task.duration) && <small>{[project?.name, task.duration && durationLabel(task.duration)].filter(Boolean).join(" · ")}</small>}
    <div className="m-chips m-decisions">{options[kind].map(option =>
      <Chip key={option} aria-pressed={choice === option} onClick={() => select(option)}>{option}</Chip>)}</div>
    <div onPointerDown={e => e.stopPropagation()}>
      <SlideToConfirm label={choice} onConfirm={confirm} onLater={later} />
    </div>
  </div>;
}
export function cardTransform(offset: number) {
  return offset ? `translateX(${offset * 0.55}px) rotate(${Math.max(-6, Math.min(6, offset / 22))}deg)` : undefined;
}
