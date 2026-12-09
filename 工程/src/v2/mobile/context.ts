import { createContext, useContext } from "react";
import type { TaskIndex } from "../../core/v9/derive";
import type { Task9 } from "../../core/v9/model9";
import type { AddTaskDraft } from "../store9";

export type ScheduleChoice = { scheduledOn: string; scheduledTime?: string; duration?: number };
export type Overlay =
  | { kind: "account" | "project" }
  | { kind: "schedule"; task: Task9; save?(choice: ScheduleChoice): void }
  | { kind: "actions" | "move"; task: Task9 }
  | { kind: "add"; initial: Partial<AddTaskDraft> };

export const MobileContext = createContext<{
  today: string; now: Date; index: TaskIndex; show(overlay: Overlay): void;
  account(): void;
} | null>(null);

export function useMobile() {
  const context = useContext(MobileContext);
  if (!context) throw new Error("缺少手机界面");
  return context;
}
