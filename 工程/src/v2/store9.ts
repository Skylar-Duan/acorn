import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { addDays, todayYMD } from "../core/dates";
import { buildIndex, unlockedBy } from "../core/v9/derive";
import type { AppData9, Task9 } from "../core/v9/model9";
import * as ops from "../core/v9/ops";
import type { DevSource } from "./devData";
import { dismissalKey, type Dismissed, type NeedKind } from "./needs";
import { plan } from "./select";
import type { CalendarView } from "./calendar/calendarModel";
import { runBatch, type BatchAction } from "./select/Selection";

export type Page = "today" | "calendar" | "plan" | "capture" | { project: string };
export type AddTaskDraft = Parameters<typeof ops.createTask>[1];
export type Destination = "capture" | "plan" | "schedule";
export const DESTINATION_LABEL = { capture: "随手记", plan: "规划", schedule: "日程" };
export function destination(draft: AddTaskDraft): Destination {
  return draft.scheduledOn ? "schedule" : draft.projectId ? "plan" : "capture";
}
export function canSaveDraft(draft: AddTaskDraft) {
  return Boolean(draft.title.trim() && (!draft.parentId || draft.scheduledOn || draft.projectId));
}

export interface Storage9 {
  load(): AppData9 | null;
  save(data: AppData9): void;
}
export type ProjectView = "list" | "board" | "graph";
type ProjectPrefs = { view?: ProjectView; unfinished?: boolean };
type CalendarPrefs = { view?: CalendarView; collapsed?: boolean };
type Preferences = {
  calendar?: CalendarPrefs;
  dismissed: Dismissed;
  lastProject?: string;
  projects?: Record<string, ProjectPrefs>;
  collapsed?: Record<string, boolean>;
};
const EMPTY_PREFS: Preferences = { dismissed: {} };
export const STORAGE_KEY = "acorn-v2-dev";

export function devStorage(storage: Storage, source: DevSource, reset = false) {
  type Saved = { source: DevSource; data: AppData9; prefs: Preferences };
  if (reset) storage.removeItem(STORAGE_KEY);
  const read = (): Saved | null => {
    try {
      const item = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null") as Saved | null;
      return item?.source === source && Array.isArray(item.data?.tasks) ? item : null;
    } catch {
      return null;
    }
  };
  const write = (item: Saved) => storage.setItem(STORAGE_KEY, JSON.stringify(item));
  return {
    load: () => read()?.data ?? null,
    save: (data: AppData9) => write({ source, data, prefs: read()?.prefs ?? EMPTY_PREFS }),
    loadPrefs: () => read()?.prefs ?? EMPTY_PREFS,
    savePrefs: (prefs: Preferences, data: AppData9) => write({ source, data, prefs }),
  };
}

type TaskUpdate = ops.TaskPatch & { projectId?: string | null };
type State = {
  data: AppData9;
  now(): Date;
  view: { page: Page };
  openTaskId?: string;
  addTask?: AddTaskDraft;
  nextUp?: { doneId: string; ids: string[] };
  toast?: { text: string; undo: boolean };
  past: AppData9[];
  future: AppData9[];
  prefs: Preferences;
  navigate(page: Page): void;
  openTask(id?: string): void;
  openAdd(today: string, prefill?: Pick<AddTaskDraft, "scheduledOn" | "scheduledTime" | "duration">): void;
  calendarPrefs(patch: CalendarPrefs): void;
  selection: { ids: string[]; anchor?: string };
  selectTasks(ids: string[], anchor?: string): void;
  batch(action: BatchAction): void;
  changeDraft(patch?: Partial<AddTaskDraft>): void;
  createTask(): boolean;
  updateTask(id: string, patch: TaskUpdate): boolean;
  complete(id: string): void;
  start(id: string): boolean;
  drop(id: string): boolean;
  softDelete(id: string): boolean;
  undo(): void;
  redo(): void;
  movePlan(id: string, targetId: string, after: boolean, project?: string): boolean;
  change(operation: (data: AppData9, context: ops.Context) => AppData9, text?: string): boolean;
  notify(text: string): void;
  /** 同步 / 从云端覆盖回来的整份账本。整份换掉后撤销栈必须清空：不清的话一按撤销就把旧的整份写回去 */
  replaceData(data: AppData9, opts?: { persist?: boolean }): void;
  projectPrefs(id: string, patch: ProjectPrefs): void;
  toggleTree(id: string, collapsed: boolean): void;
  dismiss(kind: NeedKind, id: string, today: string, undoable?: boolean): void;
  closeNext(id?: string): void;
  clearToast(): void;
};

const RANK_STEP = 1024;
function reorder(data: AppData9, id: string, targetId: string, after: boolean, ctx: ops.Context, project?: string) {
  if (id === targetId) return data;
  const index = buildIndex(data);
  const rows = plan(data, index);
  const from = rows.findIndex(t => t.id === id);
  const to = rows.findIndex(t => t.id === targetId);
  if (from < 0 || to < 0) return data;
  const row = rows[from];
  const target = rows[to];
  if (index.available(row) !== index.available(target)) return data;
  if (project && [row, target].some(t => index.effectiveProject(t) !== project)) return data;
  rows.splice(from, 1);
  const position = rows.indexOf(target) + Number(after);
  if (position === from) return data;
  const sameBucket = (task: Task9 | undefined) => task && index.available(task) === index.available(row) ? task : undefined;
  const previous = sameBucket(rows[position - 1]);
  const following = sameBucket(rows[position]);
  const low = previous?.planRank;
  const high = following?.planRank;
  if (!previous || low !== undefined) {
    const rank = low === undefined ? (high ?? 2 * RANK_STEP) - RANK_STEP
      : high === undefined ? low + RANK_STEP : low + (high - low) / 2;
    if (Number.isFinite(rank) && (low === undefined || rank > low) && (high === undefined || rank < high)) {
      return ops.updateTask(data, id, { planRank: rank }, ctx);
    }
  }
  rows.splice(position, 0, row);
  return rows.reduce((next, t, i) => ops.updateTask(next, t.id, { planRank: (i + 1) * RANK_STEP }, ctx), data);
}

export function createStore9(
  initial: AppData9,
  storage: Storage9 & { loadPrefs?: () => Preferences; savePrefs?: (prefs: Preferences, data: AppData9) => void },
  now = () => new Date(),
) {
  return createStore<State>()((set, get) => {
    const context = () => ({ now: now().toISOString(), by: "me" });
    const persist = (data: AppData9) => {
      try {
        storage.save(JSON.parse(JSON.stringify(data)) as AppData9);
        return true;
      } catch {
        set({ toast: { text: "保存失败", undo: false } });
        return false;
      }
    };
    const commit = (data: AppData9, text?: string) => {
      const old = get();
      if (data === old.data || !persist(data)) return false;
      set({ data, past: [...old.past.slice(-99), old.data], future: [],
        toast: text ? { text, undo: true } : undefined });
      return true;
    };
    const prefHistory = new WeakMap<AppData9, { before: Dismissed; after: Dismissed }>();
    const savePrefs = (prefs: Preferences) => {
      try {
        storage.savePrefs?.(prefs, get().data);
      } catch {
        set({ toast: { text: "保存失败", undo: false } });
      }
      set({ prefs });
    };
    return {
      data: storage.load() ?? initial, view: { page: "today" }, past: [], future: [], prefs: storage.loadPrefs?.() ?? EMPTY_PREFS,
      now,
      selection: { ids: [] },
      navigate: page => set({ view: { page }, openTaskId: undefined, selection: { ids: [] } }),
      openTask: openTaskId => set({ openTaskId, selection: { ids: [], anchor: openTaskId } }),
      selectTasks: (ids, anchor) => set({ selection: { ids, anchor }, ...(ids.length ? { openTaskId: undefined } : {}) }),
      batch(action) {
        const { data, selection } = get();
        if (!selection.ids.length) return;
        const { next, message } = runBatch(data, selection.ids, action, context());
        if (next !== data && !commit(next, message)) return;
        if (next === data && message) set({ toast: { text: message, undo: false } });
        set({ selection: { ids: [] }, nextUp: undefined });
      },
      calendarPrefs(patch) {
        const { prefs } = get();
        savePrefs({ ...prefs, calendar: { ...prefs.calendar, ...patch } });
      },
      openAdd(today, prefill) {
        if (get().addTask) return;
        const { view, data, prefs } = get();
        const page = view.page;
        const projectId = typeof page === "object" ? page.project : page === "plan" ? prefs.lastProject : undefined;
        set({ addTask: {
          title: "",
          ...(projectId && data.projects.some(p => p.id === projectId && !p.archived) ? { projectId } : {}),
          ...(page === "today" ? { scheduledOn: today } : {}),
          ...prefill,
        } });
      },
      changeDraft: patch => set(state => ({ addTask: patch && state.addTask ? { ...state.addTask, ...patch } : undefined })),
      createTask() {
        const { data, addTask, prefs } = get();
        if (!addTask || !canSaveDraft(addTask)) return false;
        const next = ops.createTask(data, addTask, context());
        if (next === data) {
          set({ toast: { text: "不能创建该任务，请检查母任务与前置任务", undo: false } });
          return false;
        }
        if (!commit(next, "已添加到 " + DESTINATION_LABEL[destination(addTask)])) return false;
        if (addTask.projectId) savePrefs({ ...prefs, lastProject: addTask.projectId });
        set({ addTask: undefined });
        return true;
      },
      updateTask(id, { projectId, ...patch }) {
        const { data } = get();
        const ctx = context();
        const moved = projectId === undefined ? data : ops.moveTask(data, id, { projectId }, ctx);
        return commit(ops.updateTask(moved, id, patch, ctx));
      },
      complete(id) {
        const { data } = get();
        const index = buildIndex(data);
        const task = index.byId.get(id);
        if (!task || !index.isAlive(task)) return;
        if (index.state(task) === "waiting") {
          set({ toast: { text: "前置任务未完成", undo: false } });
          return;
        }
        const next = ops.complete(data, id, context());
        if (!commit(next, "已完成")) return;
        const ids = unlockedBy(id, index, buildIndex(next)).map(t => t.id);
        set({ nextUp: ids.length ? { doneId: id, ids } : undefined });
      },
      start: id => commit(ops.setStatus(get().data, id, "doing", context())),
      drop: id => commit(ops.drop(get().data, id, context()), "已放弃"),
      softDelete(id) {
        if (!commit(ops.softDelete(get().data, id, context()), "已移到回收站")) return false;
        const { data, openTaskId } = get();
        if (openTaskId && data.tasks.find(t => t.id === openTaskId)?.deletedAt) set({ openTaskId: undefined });
        return true;
      },
      undo() {
        const { data, past, future } = get();
        const previous = past[past.length - 1];
        if (!previous || !persist(previous)) return;
        set({
          data: previous, past: past.slice(0, -1), future: [data, ...future.slice(0, 99)],
          nextUp: undefined, toast: undefined,
        });
        const preference = prefHistory.get(data);
        if (preference) savePrefs({ ...get().prefs, dismissed: preference.before });
      },
      redo() {
        const { data, past, future } = get();
        const next = future[0];
        if (!next || !persist(next)) return;
        set({
          data: next, past: [...past.slice(-99), data], future: future.slice(1), nextUp: undefined, toast: undefined,
        });
        const preference = prefHistory.get(next);
        if (preference) savePrefs({ ...get().prefs, dismissed: preference.after });
      },
      movePlan: (id, target, after, project) => commit(reorder(get().data, id, target, after, context(), project)),
      change: (operation, text) => commit(operation(get().data, context()), text),
      notify: text => set({ toast: { text, undo: false } }),
      replaceData(data, opts) {
        if (data === get().data) return;
        if (opts?.persist !== false) persist(data);
        const { openTaskId } = get();
        const stillThere = openTaskId && data.tasks.some(t => t.id === openTaskId && !t.deletedAt);
        set({ data, past: [], future: [], nextUp: undefined, ...(stillThere ? {} : { openTaskId: undefined }) });
      },
      projectPrefs(id, patch) {
        const { prefs } = get();
        savePrefs({ ...prefs, projects: { ...prefs.projects, [id]: { ...prefs.projects?.[id], ...patch } } });
      },
      toggleTree(id, collapsed) {
        const { prefs } = get();
        savePrefs({ ...prefs, collapsed: { ...prefs.collapsed, [id]: collapsed } });
      },
      dismiss(kind, id, today = todayYMD(now()), undoable = false) {
        const prefs = get().prefs;
        const dismissed = Object.fromEntries(Object.entries(prefs.dismissed).filter(([, day]) => day > addDays(today, -2)));
        const next = { ...prefs, dismissed: { ...dismissed, [dismissalKey(kind, id)]: today } };
        if (undoable) {
          const current = get();
          const checkpoint = { ...current.data };
          if (!commit(checkpoint)) return;
          prefHistory.set(checkpoint, { before: prefs.dismissed, after: next.dismissed });
          set({ toast: { text: "稍后", undo: true } });
        }
        savePrefs(next);
      },
      closeNext(id) {
        const card = get().nextUp;
        const ids = id ? card?.ids.filter(value => value !== id) : undefined;
        set({ nextUp: card && ids?.length ? { ...card, ids } : undefined });
      },
      clearToast: () => set({ toast: undefined }),
    };
  });
}

export const V2Store = createContext<ReturnType<typeof createStore9> | null>(null);
export function useV2<T>(selector: (state: State) => T) {
  const store = useContext(V2Store);
  if (!store) throw new Error("缺少橡果开发账本");
  return useStore(store, selector);
}
