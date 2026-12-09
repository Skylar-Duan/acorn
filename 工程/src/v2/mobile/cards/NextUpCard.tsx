import { useState } from "react";
import type { Task9 } from "../../../core/v9/model9";
import { setStatus, updateTask } from "../../../core/v9/ops";
import { useV2 } from "../../store9";
import { useMobile, type ScheduleChoice } from "../context";
import { Chip } from "../ui/Chip";
import { Sheet } from "../ui/Sheet";
import { SlideToConfirm } from "../ui/SlideToConfirm";

const options = ["开始", "安排…", "稍后"] as const;
type Option = typeof options[number];

export function NextUpCard({ done, tasks, close }: { done: Task9; tasks: Task9[]; close(): void }) {
  const [choices, setChoices] = useState<Record<string, { option: Option; time?: ScheduleChoice }>>({});
  const change = useV2(s => s.change);
  const { show } = useMobile();
  const choose = (task: Task9, option: Option) => setChoices(current => ({
    ...current, [task.id]: { option, time: option === "安排…" ? current[task.id]?.time : undefined },
  }));
  const confirm = () => {
    const pending = tasks.find(task => choices[task.id]?.option === "安排…" && !choices[task.id].time);
    if (pending) {
      show({ kind: "schedule", task: pending, save: time => setChoices(current => ({
        ...current, [pending.id]: { option: "安排…", time },
      })) });
      return;
    }
    change((data, ctx) => tasks.reduce((current, task) => {
      const choice = choices[task.id];
      if (choice?.option === "开始") return setStatus(current, task.id, "doing", ctx);
      if (choice?.time) return updateTask(current, task.id, { ...choice.time,
        scheduledTime: choice.time.scheduledTime ?? null, duration: choice.time.duration ?? null }, ctx);
      return current;
    }, data));
    close();
  };
  return <Sheet title={`已完成「${done.title}」· 后续任务 · ${tasks.length}`} close={close}
    footer={<SlideToConfirm label="确定" onConfirm={confirm} onLater={close} />}>
    {tasks.map(task => <div className="m-next-row" key={task.id}>
      <strong>{task.title}</strong><div className="m-chips m-decisions">{options.map(option =>
        <Chip key={option} aria-pressed={(choices[task.id]?.option ?? "稍后") === option}
          onClick={() => choose(task, option)}>{option}</Chip>)}</div>
    </div>)}
  </Sheet>;
}
