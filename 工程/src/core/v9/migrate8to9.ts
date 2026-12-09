import { LIST_COLORS, defaultSettings, migrate } from "../model.ts";
import type { AppData, Subtask, Task } from "../model.ts";
import { addDays, diffDays, isPlausibleYMD, todayYMD } from "../dates.ts";
import { firstOccurrence, isFixedRepeat } from "./repeat9.ts";
import { buildIndex } from "./derive.ts";
import { builtinPeople, DATA_VERSION_9, withPersonalProject } from "./model9.ts";
import type { AppData9, Entry, Person, Project, Task9 } from "./model9.ts";

export type MigrationOptions = { now: string; projectize: "numbered" | string[]; meName?: string };
type Totals = { done: number; dropped: number; deleted: number; habits: number; images: number; chars: number };
type ProjectRow = { code?: string; name: string; fromListId?: string; fromTaskIds: string[]; dissolvedTaskId?: string; topLevelCount: number };
export interface MigrationReport {
  counts: Totals & { v8Tasks: number; v8Subtasks: number; v9Tasks: number };
  before: Totals;
  after: Totals;
  projects: ProjectRow[];
  people: { id: string; name: string; fromWho: string[] }[];
  splits: { taskId: string; before: string; title: string; entries: string[] }[];
  datesCleared: { count: number };
  datesKept: { repeating: { id: string; title: string; scheduledOn: string }[] };
  warnings: string[];
}
const emptyTotals = (): Totals => ({ done: 0, dropped: 0, deleted: 0, habits: 0, images: 0, chars: 0 });
type OldRow = (Task | Subtask) & Record<string, unknown>;
const titleMarker = /^(?:回复|回應|回应|审核|審核|这一轮补充|這一輪補充|补充|補充)[：:]/;
const compare = (a: string, b: string) => a < b ? -1 : Number(a > b);
const epoch = "1970-01-01T00:00:00.000Z";
const countChars = (value: string) => [...value].length;
const assigned = (value: unknown) => value !== undefined && value !== null && value !== "";
function oldTotals(rows: OldRow[], deletedWithParent: ReadonlySet<string> = new Set()) {
  const totals = emptyTotals();
  for (const row of rows) {
    totals.done += Number(!!row.done);
    totals.dropped += Number(!!row.droppedAt);
    // v8 里母任务进回收站时，它下面没单独删的子任务也一起看不见；v9 用同一个 deletedAt 级联表达
    totals.deleted += Number(!!row.deletedAt || deletedWithParent.has(row.id));
    totals.habits += Number(row.kind === "habit");
    totals.images += row.images?.length ?? 0;
    totals.chars += countChars(row.title) + (typeof row.notes === "string" ? countChars(row.notes) : 0);
  }
  return totals;
}

function newTotals(tasks: Task9[], dissolved: Task[]) {
  const totals = oldTotals(dissolved as OldRow[]);
  for (const task of tasks) {
    totals.done += Number(task.status === "done");
    totals.dropped += Number(task.status === "dropped");
    totals.deleted += Number(!!task.deletedAt);
    totals.habits += Number(task.kind === "habit");
    totals.images += task.images?.length ?? 0;
    totals.chars += countChars(task.title);
    for (const entry of task.timeline ?? []) {
      totals.chars += countChars(entry.text);
      if (entry.migrated && typeof entry.v8Separator === "string") totals.chars += countChars(entry.v8Separator);
    }
  }
  return totals;
}
function emptyReport(v9Tasks = 0): MigrationReport {
  return {
    counts: { v8Tasks: 0, v8Subtasks: 0, v9Tasks, ...emptyTotals() },
    before: emptyTotals(), after: emptyTotals(), projects: [], people: [], splits: [],
    datesCleared: { count: 0 }, datesKept: { repeating: [] }, warnings: [],
  };
}

function normalize(source: AppData): AppData {
  // v8 的兜底工厂会产生随机清单和时间戳。先补稳定的旧字段，再原样保留原墓碑。
  const tasks = (source.tasks ?? []).map((t, i) => ({
    ...t, id: t.id || "v8-task:" + i, createdAt: t.createdAt || epoch, updatedAt: t.updatedAt || t.createdAt || epoch,
  }));
  const v8 = migrate({ ...source, tasks });
  if (!source.lists?.length) v8.lists = [];
  if (source.graveyard) v8.graveyard = source.graveyard;
  for (const [i, task] of v8.tasks.entries()) {
    const original = source.tasks[i] as OldRow;
    if (Object.prototype.hasOwnProperty.call(original, "someday")) Object.assign(task, { someday: original.someday });
  }
  return v8;
}

function splitTitle(before: string) {
  const starts = [...before.matchAll(/[^\r\n]*(?:\r\n|\n|\r|$)/g)]
    .filter(match => titleMarker.test(match[0]))
    .map(match => match.index!);
  if (starts[0] === 0 || !starts.length) return { title: before, segments: [], atStart: starts[0] === 0 };
  const segments: { text: string; separator?: string }[] = [];
  const trimBreaks = (text: string) => text.replace(/(?:[\r\n][ \t]*)+$/, "");
  const head = before.slice(0, starts[0]);
  const title = trimBreaks(head);
  let separator = head.slice(title.length);
  for (const [index, start] of starts.entries()) {
    const position = starts[index + 1] ?? before.length;
    const raw = before.slice(start, position);
    const text = index + 1 < starts.length ? trimBreaks(raw) : raw;
    segments.push({ text, ...(separator ? { separator } : {}) });
    separator = raw.slice(text.length);
  }
  return { title, segments, atStart: false };
}

function groupProjects(v8: AppData, opts: MigrationOptions, report: MigrationReport) {
  const projects: Project[] = v8.lists.map(list => ({ ...list }));
  report.projects = v8.lists.map(list => ({ name: list.name, fromListId: list.id, fromTaskIds: [], topLevelCount: 0 }));
  const listColors = new Map(v8.lists.map(list => [list.id, list.color]));
  const used = new Set([...projects.map(p => p.id), ...v8.tasks.flatMap(t => [t.id, ...t.subtasks.map(s => s.id)]), ...v8.graveyard.map(g => g.id)]);
  const groups = new Map<string, { task: Task; name: string }[]>();
  for (const task of v8.tasks) {
    const match = /^(\d{2})(?:\s+(.+))?$/.exec(task.title);
    if (task.deletedAt || !match || !task.subtasks.some(sub => !sub.done && !sub.droppedAt && !sub.deletedAt)) continue;
    const code = match[1];
    if (opts.projectize !== "numbered" && !opts.projectize.includes(code) && !opts.projectize.includes(task.id)) continue;
    const group = groups.get(code) ?? [];
    group.push({ task, name: match[2]?.trim() || code });
    groups.set(code, group);
  }
  const projectForTask = new Map<string, string>();
  const dissolved = new Set<string>();
  let order = Math.max(-1, ...projects.map(p => p.order)) + 1;
  let palette = 0;
  for (const [code, group] of [...groups].sort(([a], [b]) => compare(a, b))) {
    const [{ task, name }] = [...group].sort((a, b) =>
      Number(a.task.done || !!a.task.droppedAt) - Number(b.task.done || !!b.task.droppedAt) ||
      compare(b.task.updatedAt, a.task.updatedAt) || compare(a.task.id, b.task.id));
    let id = "project:" + code;
    while (used.has(id)) id = "p-" + id;
    used.add(id);
    const { subtasks: _, ...parent } = task;
    const legacy = { task: parent, ...(task.listId ? { listId: task.listId } : {}) };
    const color = listColors.get(task.listId ?? "") ?? LIST_COLORS[palette++ % LIST_COLORS.length];
    // 同编号的母任务都已完成 / 放弃（如「12 弘齐网站推进」）→ 项目归档，不在导航里占位
    const finished = group.every(item => item.task.done || !!item.task.droppedAt);
    projects.push({ id, name, code, color, order: order++, updatedAt: opts.now, legacy, ...(finished ? { archived: true } : {}) });
    const fromTaskIds = group.map(item => item.task.id);
    report.projects.push({ code, name, fromTaskIds, dissolvedTaskId: task.id, topLevelCount: 0, ...(task.listId ? { fromListId: task.listId } : {}) });
    for (const taskId of fromTaskIds) projectForTask.set(taskId, id);
    dissolved.add(task.id);
    if (task.notes) report.warnings.push("被消解的母任务有备注，已留在项目的原始记录中（" + task.id + "）。");
  }
  const withPersonal = withPersonalProject(projects, opts.now);
  if (withPersonal.length > projects.length) {
    report.projects.push({ name: "个人", fromTaskIds: [], topLevelCount: 0 });
  }
  return { projects: withPersonal, projectForTask, dissolved, used };
}

function peopleFrom(v8: AppData, rows: OldRow[], opts: MigrationOptions, report: MigrationReport) {
  const profileNames = Object.values(v8.profiles ?? {}).map(p => p?.name).filter(Boolean);
  const meName = opts.meName || v8.settings.profileName || (profileNames.length === 1 ? profileNames[0] : undefined);
  const people = builtinPeople(opts.now, meName);
  const names = new Set(rows.flatMap(row => Array.isArray(row.who) ? row.who as string[] : []));
  const byWho = new Map<string, string>();
  const order = v8.settings.whoOrder ?? [];
  let nextOrder = order.length + people.length;
  for (const name of [...names].sort(compare)) {
    const builtin = name === "Skylar" || name === opts.meName ? "me" : name === "Claude" ? "ai:claude" : name === "Codex" ? "ai:codex" : undefined;
    const id = builtin ?? "person:" + name;
    byWho.set(name, id);
    if (builtin) continue;
    const position = order.indexOf(name);
    people.push({
      id, name, kind: "person", order: position < 0 ? nextOrder++ : position + 3, updatedAt: opts.now,
      ...v8.settings.whoAppearance?.[name],
    });
  }
  people.sort((a, b) => a.order - b.order);
  report.people = people.map(p => ({ id: p.id, name: p.name, fromWho: [...byWho].filter(([, id]) => id === p.id).map(([name]) => name) }));
  return { people, byWho };
}

const parentFields = new Set([
  "id", "title", "kind", "notes", "listId", "tags", "who", "priority", "due", "dueTime", "reminder",
  "repeat", "subtasks", "images", "done", "doneAt", "droppedAt", "createdAt", "order", "postponeCount",
  "focusMinutes", "deletedAt", "updatedAt", "checkIns",
]);
const subtaskFields = new Set([
  "id", "title", "notes", "who", "priority", "due", "dueTime", "reminder",
  "repeat", "images", "done", "doneAt", "droppedAt", "deletedAt",
]);

export function migrate8to9(input: AppData | AppData9, opts: MigrationOptions): { data: AppData9; report: MigrationReport } {
  if (input.version >= DATA_VERSION_9) {
    const data = input as AppData9;
    const projects = data.version === DATA_VERSION_9 ? withPersonalProject(data.projects, opts.now) : data.projects;
    return { data: projects === data.projects ? data : { ...data, projects }, report: emptyReport(data.tasks.length) };
  }
  const v8 = normalize(input as AppData);
  const report = emptyReport();
  const rows = v8.tasks.flatMap(t => [t, ...t.subtasks]) as OldRow[];
  const { projects, projectForTask, dissolved, used } = groupProjects(v8, opts, report);
  const { people, byWho } = peopleFrom(v8, rows, opts, report);
  const seen = new Set(v8.tasks.map(t => t.id));
  const tasks: Task9[] = [];
  const today = todayYMD(new Date(opts.now));
  const dated = (row: OldRow) => Object.fromEntries(
    ["due", "dueTime", "reminder"].filter(field => assigned(row[field])).map(field => [field, row[field]]),
  );
  const deletedWithParent = new Set<string>();
  function convert(row: OldRow, parent: Task, id: string, order: number, parentId?: string, projectId?: string): Task9 {
    const nested = row !== parent;
    const inheritDelete = nested && !row.deletedAt && !!parent.deletedAt;
    if (inheritDelete) deletedWithParent.add(row.id);
    const mapped = nested ? subtaskFields : parentFields;
    const legacy = Object.fromEntries(Object.entries(row).filter(([key]) => !mapped.has(key)));
    const dates = dated(row);
    let scheduledOn: string | undefined;
    if (isFixedRepeat(row.repeat)) {
      try {
        if (row.repeat.kind === "monthly" && !Number.isFinite(row.repeat.day)) throw new Error("月份日期无效");
        if (row.repeat.kind === "daily" && row.due && isPlausibleYMD(row.due)) {
          const every = Math.max(1, row.repeat.every);
          scheduledOn = addDays(row.due, Math.max(0, Math.ceil(diffDays(row.due, today) / every)) * every);
        } else {
          scheduledOn = firstOccurrence(row.repeat, today);
        }
        if (!scheduledOn || !isPlausibleYMD(scheduledOn)) throw new Error("无法续排日期");
      } catch {
        scheduledOn = undefined;
        report.warnings.push("循环规则无法计算，已保留原值（" + id + "）。");
      }
      if (scheduledOn) report.datesKept.repeating.push({ id, title: row.title, scheduledOn });
    }
    if (Object.keys(dates).length) {
      if (!scheduledOn) report.datesCleared.count++;
      if (Object.prototype.hasOwnProperty.call(legacy, "v8")) legacy.v8 = { ...dates, original: legacy.v8 };
      else legacy.v8 = dates;
    }
    if (inheritDelete) legacy.v8DeletedWithParent = true;
    if (Array.isArray(row.tags) && row.tags.length) legacy.tags = row.tags;
    if (typeof row.focusMinutes === "number" && row.focusMinutes > 0) legacy.focusMinutes = row.focusMinutes;
    const { title, segments, atStart } = splitTitle(row.title);
    if (atStart) report.warnings.push("标题第一行就以回复标记开头，保留原标题（" + id + "）。");
    const timeline: Entry[] = [];
    if (typeof row.notes === "string" && row.notes.length) {
      timeline.push({ id: "v8:" + id + ":note", by: "me", kind: "comment", at: parent.createdAt, text: row.notes, migrated: true });
    }
    if (segments.length) {
      report.splits.push({ taskId: id, before: row.title, title, entries: segments.map(part => part.text) });
      const at = Date.parse(parent.updatedAt);
      segments.forEach(({ text, separator }, i) => timeline.push({
        id: "v8:" + id + ":reply:" + i, by: "me", kind: "comment", text, migrated: true,
        at: Number.isFinite(at) && i > 0 ? new Date(at + i).toISOString() : parent.updatedAt,
        ...(separator ? { v8Separator: separator } : {}),
      }));
    }
    const requester = [...new Set((Array.isArray(row.who) ? row.who as string[] : []).map(name => byWho.get(name)!))];
    const task: Task9 = {
      id, title, order, kind: !nested && row.kind === "habit" ? "habit" : "task",
      status: row.done ? "done" : row.droppedAt ? "dropped" : "todo",
      createdAt: parent.createdAt, updatedAt: parent.updatedAt,
      ...(parentId ? { parentId } : {}), ...(projectId ? { projectId } : {}),
      ...(assigned(row.priority) && (row.priority !== 0 || nested) ? { priority: row.priority as Task9["priority"] } : {}),
      ...(row.repeat ? { repeat: row.repeat } : {}), ...(row.images?.length ? { images: row.images } : {}),
      ...(scheduledOn ? { scheduledOn } : {}),
      ...(row.doneAt ? { doneAt: row.doneAt } : {}), ...(row.droppedAt ? { droppedAt: row.droppedAt } : {}),
      ...(row.deletedAt || inheritDelete ? { deletedAt: (row.deletedAt || parent.deletedAt) as string } : {}),
      ...(requester.length ? { requester } : {}),
      ...(!nested && typeof row.postponeCount === "number" && row.postponeCount > 0 ? { postponeCount: row.postponeCount } : {}),
      ...(!nested && Array.isArray(row.checkIns) && row.checkIns.length ? { checkIns: row.checkIns } : {}),
      ...(timeline.length ? { timeline } : {}), ...(Object.keys(legacy).length ? { legacy } : {}),
    };
    return task;
  }
  for (const task of v8.tasks) {
    const projectId = projectForTask.get(task.id) ?? task.listId ?? undefined;
    const removeParent = dissolved.has(task.id);
    if (!removeParent) tasks.push(convert(task as OldRow, task, task.id, task.order, undefined, projectId));
    else if (Object.keys(dated(task as OldRow)).length) report.datesCleared.count++;
    task.subtasks.forEach((subtask, order) => {
      let id = subtask.id;
      if (seen.has(id)) {
        id = "s-" + id;
        while (used.has(id) || seen.has(id)) id = "s-" + id;
        report.warnings.push("子任务 id 冲突（" + task.id + "），" + subtask.id + " 改为 " + id + "。");
      }
      seen.add(id);
      tasks.push(convert(subtask as OldRow, task, id, order, removeParent ? undefined : task.id, removeParent ? projectId : undefined));
    });
  }
  const { tasks: _, lists: _lists, ...remaining } = v8;
  const original = input as AppData & Record<string, unknown>;
  const data: AppData9 = {
    ...remaining,
    ...(original.projects !== undefined ? { v8Projects: original.projects } : {}),
    ...(original.people !== undefined ? { v8People: original.people } : {}),
    version: DATA_VERSION_9, projects, people, tasks,
    settings: original.settings ?? defaultSettings(),
  };
  const index = buildIndex(data);
  report.projects.forEach((project, i) => { project.topLevelCount = index.roots(projects[i].id).length; });
  report.before = oldTotals(rows, deletedWithParent);
  report.after = newTotals(tasks, v8.tasks.filter(t => dissolved.has(t.id)));
  report.counts = { v8Tasks: v8.tasks.length, v8Subtasks: rows.length - v8.tasks.length, v9Tasks: tasks.length, ...report.after };
  return { data, report };
}
