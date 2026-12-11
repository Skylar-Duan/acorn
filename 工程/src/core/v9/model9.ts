import { defaultSettings, newId } from "../model.ts";
import type { FocusSession, ImageSyncState, Profile, RepeatRule, Settings, TaskImage, Tombstone } from "../model.ts";

export const DATA_VERSION_9 = 9;
export type RepeatRule9 = RepeatRule | { kind: "weeklyTimes"; times: number };
export type Priority = 0 | 1 | 2 | 3;
export type Status = "todo" | "doing" | "review" | "done" | "dropped";

export interface Task9 {
  id: string;
  title: string;
  kind: "task" | "habit";
  status: Status;
  order: number;
  createdAt: string;
  updatedAt: string;
  parentId?: string;
  projectId?: string;
  coProjects?: string[];
  planRank?: number;
  section?: string;
  /** 标签：普通标签，可挂多个，不当分类主轴（98 12-11） */
  tags?: string[];
  scheduledOn?: string;
  scheduledTime?: string;
  duration?: number;
  due?: string;
  reminder?: string;
  priority?: Priority;
  repeat?: RepeatRule9;
  checkIns?: string[];
  requester?: string[];
  owner?: string;
  reviewer?: string;
  after?: string[];
  sequential?: boolean;
  timeline?: Entry[];
  images?: TaskImage[];
  doneAt?: string;
  droppedAt?: string;
  deletedAt?: string;
  postponeCount?: number;
  legacy?: Record<string, unknown>;
  [unknown: string]: unknown;
}

export type EntryKind = "comment" | "progress" | "review" | "system";
export type Decision = "pass" | "pass_with_fix" | "return";
export interface Entry {
  id: string;
  at: string;
  by: string;
  kind: EntryKind;
  text: string;
  steps?: { text: string; done: boolean }[];
  decision?: Decision;
  fixTaskId?: string;
  images?: TaskImage[];
  editedAt?: string;
  migrated?: boolean;
  [unknown: string]: unknown;
}

export interface Person {
  id: string;
  name: string;
  kind: "me" | "ai" | "person";
  color?: string;
  icon?: string;
  order: number;
  updatedAt: string;
  [unknown: string]: unknown;
}

export interface Project {
  id: string;
  name: string;
  code?: string;
  color: string;
  icon?: string;
  order: number;
  archived?: boolean;
  /** 添加日期；2.0.2 之前建的项目没有 */
  createdAt?: string;
  layout?: Record<string, { x: number; y: number }>;
  updatedAt: string;
  workspace?: { folder?: string; ai?: string[] | "all" };
  legacy?: Record<string, unknown>;
  [unknown: string]: unknown;
}

/** AI 提议里对项目属性的修改；null = 清掉这一项 */
export type ProjectPatch9 = {
  code?: string | null;
  color?: string;
  order?: number;
  workspace?: { folder?: string | null; ai?: string[] | "all" | null } | null;
};

export type ProposalChange9 = {
  op: "complete" | "drop" | "delete" | "retitle" | "create_project" | "rename_project" | "archive_project" | "update_project";
  /** 任务 id；项目类操作（create_project 除外）是项目 id */
  id?: string;
  /** 提议时的任务标题 / 项目名，留给确认界面显示 */
  title?: string;
  value?: string;
  ids?: string[];
  project?: ProjectPatch9;
  reason?: string;
  decision?: "approved" | "rejected";
};

export type Proposal9 = {
  id: string;
  by: string;
  at: string;
  summary: string;
  changes: ProposalChange9[];
  status: "待确认" | "已处理";
  decidedAt?: string;
  decidedBy?: string;
};

export interface AppData9 {
  // 合并也接受未来格式，保留其版本号。
  version: number;
  projects: Project[];
  people: Person[];
  tasks: Task9[];
  sessions: FocusSession[];
  settings: Settings;
  graveyard: Tombstone[];
  proposals?: Proposal9[];
  profiles?: Record<string, Profile>;
  imageSync?: Record<string, ImageSyncState>;
  [unknown: string]: unknown;
}

export function builtinPeople(at: string, meName = "我"): Person[] {
  return [
    { id: "me", name: meName, kind: "me", order: 0, updatedAt: at },
    { id: "ai:claude", name: "Claude", kind: "ai", order: 1, updatedAt: at },
    { id: "ai:codex", name: "Codex", kind: "ai", order: 2, updatedAt: at },
  ];
}

export function defaultData9(at = new Date().toISOString(), meName = "我"): AppData9 {
  return {
    version: DATA_VERSION_9, projects: withPersonalProject([], at), people: builtinPeople(at, meName),
    tasks: [], sessions: [], settings: defaultSettings(), graveyard: [],
  };
}

export const PERSONAL_PROJECT_ID = "project:personal";

export function withPersonalProject(projects: Project[], at: string): Project[] {
  const personal = projects.find(p => p.id === PERSONAL_PROJECT_ID);
  const others = projects.filter(p => p.id !== PERSONAL_PROJECT_ID);
  const last = Math.max(-1, ...others.map(p => p.order));
  if (personal && personal.order > last) return projects;
  if (personal) return projects.map(p => p === personal ? { ...p, order: last + 1 } : p);
  return [...others, {
    id: PERSONAL_PROJECT_ID, name: "个人", color: "#9A9A96", updatedAt: at,
    order: last + 1,
  }];
}

function defined<T extends object>(fields: T): Partial<T> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<T>;
}

export function newTask9(partial: Partial<Task9> & { title: string }): Task9 {
  const at = partial.createdAt ?? new Date().toISOString();
  return {
    ...defined(partial), id: partial.id ?? newId(), title: partial.title,
    kind: partial.kind ?? "task", status: partial.status ?? "todo", order: partial.order ?? 0,
    createdAt: at, updatedAt: partial.updatedAt ?? at,
  };
}

export function newEntry(by: string, kind: EntryKind, text: string, extra: Partial<Entry> = {}): Entry {
  return { ...defined(extra), id: extra.id ?? newId(), at: extra.at ?? new Date().toISOString(), by, kind, text };
}

export function newProject(name: string, color: string, at = new Date().toISOString()): Project {
  return { id: newId(), name, color, order: 0, createdAt: at, updatedAt: at };
}

export function newPerson(name: string, kind: Person["kind"], at = new Date().toISOString()): Person {
  return { id: newId(), name, kind, order: 0, updatedAt: at };
}
