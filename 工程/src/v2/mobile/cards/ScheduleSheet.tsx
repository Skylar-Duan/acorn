import { useState } from "react";
import type { Task9 } from "../../../core/v9/model9";
import { dayTitle } from "../../calendar/calendarModel";
import { useV2 } from "../../store9";
import { useMobile, type ScheduleChoice } from "../context";
import { DateFields, TimeFields } from "../ui/DateFields";
import { Sheet } from "../ui/Sheet";
import { SlideToConfirm } from "../ui/SlideToConfirm";

export function ScheduleSheet({ task, close, save }: { task: Task9; close(): void; save?(choice: ScheduleChoice): void }) {
  const { today } = useMobile();
  const [day, setDay] = useState(task.scheduledOn && task.scheduledOn >= today ? task.scheduledOn : today);
  const [time, setTime] = useState<Pick<ScheduleChoice, "scheduledTime" | "duration">>({
    scheduledTime: task.scheduledTime, duration: task.duration,
  });
  const update = useV2(s => s.updateTask);
  return <Sheet title={task.title} close={close} footer={
    <SlideToConfirm label={`安排到 ${dayTitle(day)}`} onConfirm={() => {
      if (save) save({ scheduledOn: day, ...time });
      else update(task.id, { scheduledOn: day, scheduledTime: time.scheduledTime ?? null, duration: time.duration ?? null });
      close();
    }} />}>
    <DateFields day={day} today={today} onDay={setDay} />
    <TimeFields time={time.scheduledTime} duration={time.duration} onChange={patch => setTime(current => ({ ...current, ...patch }))} />
  </Sheet>;
}
