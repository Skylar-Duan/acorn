import { todayYMD } from "../dates.ts";
import { isFixedRepeat, nextOccurrence } from "./repeat9.ts";
import { pruneGraveyard } from "../model.ts";
import { buildIndex, cleared } from "./derive.ts";
import { newEntry, newProject, newTask9 } from "./model9.ts";
import type { AppData9, Decision, Entry, Person, Project, ProjectPatch9, ProposalChange9, Task9 } from "./model9.ts";

export type Context = { now: string; by: string };
type Location = { parentId?: string | null; projectId?: string | null; beforeId?: string };
export const editableFields = [
  "title", "scheduledOn", "scheduledTime", "duration", "due", "reminder", "priority", "repeat",
  "requester", "owner", "reviewer", "section", "tags", "sequential", "images", "planRank", "coProjects",
] as const;
export type TaskPatch = { [K in typeof editableFields[number]]?: Task9[K] | null };
type NewTask = TaskPatch & Location & { title: string; afterId?: string; kind?: Task9["kind"] };
type EntryInput = Pick<Entry, "kind" | "text" | "steps" | "images">;

const set = (data: AppData9, tasks: Task9[]): AppData9 => ({ ...data, tasks });
function edit(data: AppData9, id: string, ctx: Context, change: (task: Task9) => Task9) {
  const task = data.tasks.find(t => t.id === id);
  if (!task) return data;
  const next = change(task);
  return next === task ? data : set(data, data.tasks.map(t => t === task ? { ...next, updatedAt: ctx.now } : t));
}
function append(task: Task9, entry: Entry): Task9 {
  return { ...task, timeline: [...(task.timeline ?? []), entry] };
}
function system(task: Task9, ctx: Context, text: string): Task9 {
  return append(task, newEntry(ctx.by, "system", text, { at: ctx.now }));
}
function withGraves(data: AppData9, ids: string[], now: string): AppData9 {
  return { ...data, graveyard: pruneGraveyard([...data.graveyard, ...ids.map(id => ({ id, at: now }))], Date.parse(now)) };
}
const sameValue = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

function coProjectsFor(ids: string[] | null | undefined, project: string | undefined, nested: boolean) {
  const others = nested ? [] : [...new Set(ids ?? [])].filter(id => id !== project);
  return others.length ? others : null;
}

function patchTask(task: Task9, patch: TaskPatch, ctx: Context): Task9 {
  const next = { ...task };
  let changed = false;
  for (const key of editableFields) {
    const value = key === "coProjects" && patch.coProjects !== undefined
      ? coProjectsFor(patch.coProjects, task.projectId, !!task.parentId)
      : patch[key];
    if (key === "planRank" && typeof value === "number" && !Number.isFinite(value)) continue;
    if (value === undefined || sameValue(value ?? undefined, task[key])) continue;
    changed = true;
    if (value === null) {
      if (key !== "title") delete next[key];
    } else {
      Object.assign(next, { [key]: value });
    }
  }
  if (!changed || sameValue(next, task)) return task;
  if (task.scheduledOn && next.scheduledOn && next.scheduledOn > task.scheduledOn) {
    next.postponeCount = (task.postponeCount ?? 0) + 1;
  }
  let result = next;
  if (next.owner !== task.owner) result = system(result, ctx, "更改负责人");
  if (next.reviewer !== task.reviewer) result = system(result, ctx, "更改验收人");
  if (next.planRank !== task.planRank) result = append(result, newEntry(ctx.by, "system", "调整规划顺序", {
    at: ctx.now, field: "planRank",
  }));
  return result;
}

export function createTask(data: AppData9, args: NewTask, ctx: Context): AppData9 {
  const index = buildIndex(data);
  const { title, parentId, projectId, afterId, kind } = args;
  if (parentId && !index.byId.has(parentId)) return data;
  const siblings = parentId ? index.allChildren(parentId) : index.roots(projectId ?? null);
  const order = siblings.length ? siblings[siblings.length - 1].order + 1 : 0;
  const base = newTask9({
    title, kind, order, createdAt: ctx.now, updatedAt: ctx.now,
    parentId: parentId ?? undefined, projectId: parentId ? undefined : projectId ?? undefined,
  });
  const task = patchTask(base, args, ctx);
  const next = set(data, [...data.tasks, task]);
  if (!afterId) return next;
  const linked = addAfter(next, task.id, afterId, ctx);
  return linked === next ? data : linked;
}

export function updateTask(data: AppData9, id: string, patch: TaskPatch, ctx: Context): AppData9 {
  return edit(data, id, ctx, task => patchTask(task, patch, ctx));
}

export function retitle(data: AppData9, id: string, title: string, ctx: Context): AppData9 {
  title = title.trim();
  if (!title) return data;
  const index = buildIndex(data);
  return edit(data, id, ctx, task => !index.isAlive(task) || task.title === title ? task :
    system({ ...task, title }, ctx, "修改标题"));
}

export function moveTask(data: AppData9, id: string, args: Location, ctx: Context): AppData9 {
  const index = buildIndex(data);
  const task = index.byId.get(id);
  if (!task || !index.isAlive(task)) return data;
  const oldParent = index.parents.get(id);
  const oldProject = index.effectiveProject(task);
  const parent = args.parentId === undefined
    ? (args.projectId === undefined ? oldParent : undefined)
    : args.parentId ?? undefined;
  if (!index.canMove(id, parent).ok || (parent && !index.byId.has(parent))) return data;
  const project = parent
    ? index.effectiveProject(index.byId.get(parent)!)
    : args.projectId === undefined ? oldProject : args.projectId ?? undefined;
  const sameGroup = parent === oldParent && project === oldProject;
  if (sameGroup && !args.beforeId) return data;
  const oldGroup = oldParent ? index.children(oldParent) : index.roots(oldProject ?? null);
  const group = (parent ? index.children(parent) : index.roots(project ?? null)).filter(t => t.id !== id);
  const before = args.beforeId === undefined ? group.length : group.findIndex(t => t.id === args.beforeId);
  if (before < 0) return data;
  const next = { ...task };
  delete next.parentId;
  delete next.projectId;
  if (parent) next.parentId = parent;
  else if (project) next.projectId = project;
  const coProjects = coProjectsFor(task.coProjects, project, !!parent);
  if (coProjects) next.coProjects = coProjects;
  else delete next.coProjects;
  group.splice(before, 0, project === oldProject ? next : system(next, ctx, "移动项目"));
  const orders = new Map<string, Task9>();
  const renumber = (siblings: Task9[]) => siblings.forEach((t, order) => {
    if (t.order !== order || (t.id === id && (t.parentId !== task.parentId || t.projectId !== task.projectId))) {
      orders.set(t.id, { ...t, order, updatedAt: ctx.now });
    }
  });
  if (!sameGroup) renumber(oldGroup.filter(t => t.id !== id));
  renumber(group);
  return orders.size ? set(data, data.tasks.map(t => orders.get(t.id) ?? t)) : data;
}

export function addAfter(data: AppData9, id: string, prerequisite: string, ctx: Context): AppData9 {
  if (!buildIndex(data).canAddAfter(id, prerequisite).ok) return data;
  return edit(data, id, ctx, t => t.after?.includes(prerequisite) ? t : { ...t, after: [...(t.after ?? []), prerequisite] });
}

export function removeAfter(data: AppData9, id: string, prerequisite: string, ctx: Context): AppData9 {
  return edit(data, id, ctx, t => {
    if (!t.after?.includes(prerequisite)) return t;
    const { after, ...rest } = t;
    const remaining = after.filter(item => item !== prerequisite);
    return remaining.length ? { ...rest, after: remaining } : rest;
  });
}

function transition(task: Task9, status: Task9["status"], ctx: Context): Task9 {
  const next = { ...task, status };
  delete next.doneAt;
  delete next.droppedAt;
  if (status === "done") next.doneAt = ctx.now;
  if (status === "dropped") next.droppedAt = ctx.now;
  return next;
}

export function setStatus(data: AppData9, id: string, status: "doing" | "todo", ctx: Context) {
  return edit(data, id, ctx, t => cleared(t) || t.status === status ? t :
    system(transition(t, status, ctx), ctx, status === "doing" ? "开始处理" : "移回待办"));
}

export function complete(data: AppData9, id: string, ctx: Context): AppData9 {
  const task = data.tasks.find(t => t.id === id);
  if (!task || cleared(task) || !buildIndex(data).isAlive(task)) return data;
  const today = todayYMD(new Date(ctx.now));
  if (task.kind === "habit" || task.repeat?.kind === "weeklyTimes") {
    const days = new Set(task.checkIns);
    if (!days.delete(today)) days.add(today);
    return edit(data, id, ctx, t => {
      const { checkIns: _, ...rest } = t;
      return days.size ? { ...rest, checkIns: [...days].sort() } : rest;
    });
  }
  if (isFixedRepeat(task.repeat) && task.scheduledOn) {
    const { id: _, repeat, timeline: _history, ...fields } = task;
    const copy = system(transition(newTask9({ ...fields, updatedAt: ctx.now }), "done", ctx), ctx, "本轮完成");
    const next = nextOccurrence(repeat, task.scheduledOn > today ? task.scheduledOn : today);
    const advanced = edit(data, id, ctx, t => ({
      ...transition(t, "todo", ctx), scheduledOn: next!, postponeCount: 0,
    }));
    return set(advanced, [...advanced.tasks, copy]);
  }
  return edit(data, id, ctx, t => system(transition(t, "done", ctx), ctx, "完成"));
}

export function drop(data: AppData9, id: string, ctx: Context) {
  const live = buildIndex(data).isAlive;
  return edit(data, id, ctx, t => !live(t) || t.status === "dropped" ? t : system(transition(t, "dropped", ctx), ctx, "放弃"));
}

/** 把提议里的项目属性改动合到项目上；null 表示清掉这一项 */
export function patchProject(project: Project, patch: ProjectPatch9 = {}): Project {
  const next: Project = { ...project };
  if ("code" in patch) {
    if (patch.code) next.code = patch.code;
    else delete next.code;
  }
  if (patch.color) next.color = patch.color;
  if (typeof patch.order === "number") next.order = patch.order;
  if ("workspace" in patch) {
    const workspace = { ...(patch.workspace === null ? {} : project.workspace) };
    for (const key of ["folder", "ai"] as const) {
      if (!patch.workspace || !(key in patch.workspace)) continue;
      const value = patch.workspace[key];
      if (value == null) delete workspace[key];
      else (workspace as Record<string, unknown>)[key] = value;
    }
    if (Object.keys(workspace).length) next.workspace = workspace;
    else delete next.workspace;
  }
  return next;
}

function replaceProject(data: AppData9, id: string, next: Project, ctx: Context): AppData9 {
  const old = data.projects.find(project => project.id === id)!;
  if (sameValue(old, { ...next, updatedAt: old.updatedAt })) return data;
  return { ...data, projects: data.projects.map(project => project === old ? { ...next, updatedAt: ctx.now } : project) };
}

function applyProposalChange(data: AppData9, item: ProposalChange9, ctx: Context): AppData9 {
  const index = buildIndex(data);
  const sameName = (name: string, except?: string) =>
    data.projects.some(project => project.id !== except && project.name.trim().toLowerCase() === name.toLowerCase());
  if (item.op === "create_project") {
    const name = item.value?.trim();
    if (!name || sameName(name)) throw new Error("项目名无效或已有同名项目");
    if (item.ids?.some(id => {
      const task = index.byId.get(id);
      return !task || !index.isAlive(task);
    })) throw new Error("找不到可移动的任务");
    const project = patchProject({ ...newProject(name, "var(--p0)", ctx.now), order: data.projects.length }, item.project);
    const next = upsertProject(data, project, ctx);
    // 子任务也可以直接带进新项目：自动从母任务下移出来（98 12-11）
    return (item.ids ?? []).reduce((current, id) =>
      moveTask(current, id, index.parents.has(id) ? { parentId: null, projectId: project.id } : { projectId: project.id }, ctx), next);
  }
  if (item.op === "rename_project" || item.op === "archive_project" || item.op === "update_project") {
    const project = data.projects.find(p => p.id === item.id);
    if (!project) throw new Error("找不到项目");
    if (item.op === "archive_project") return archiveProject(data, project.id, true, ctx);
    if (item.op === "update_project") return replaceProject(data, project.id, patchProject(project, item.project), ctx);
    const name = item.value?.trim();
    if (!name || sameName(name, project.id)) throw new Error("项目名无效或已有同名项目");
    return replaceProject(data, project.id, { ...project, name }, ctx);
  }
  const task = item.id ? index.byId.get(item.id) : undefined;
  if (!task || !index.isAlive(task)) throw new Error("找不到任务");
  switch (item.op) {
    case "complete":
      if (!index.available(task)) throw new Error("前置任务未完成");
      return complete(data, task.id, ctx);
    case "drop": return drop(data, task.id, ctx);
    case "delete": return softDelete(data, task.id, ctx);
    case "retitle": return retitle(data, task.id, item.value ?? "", ctx);
  }
}

export function decideProposal(data: AppData9, id: string, approvedIndexes: readonly number[], ctx: Context) {
  const proposal = data.proposals?.find(item => item.id === id && item.status === "待确认");
  const failures: { index: number; reason: string }[] = [];
  if (!proposal) return { data, failures };
  const selected = new Set(approvedIndexes);
  let next = data;
  const changes = proposal.changes.map((item, index): ProposalChange9 => {
    if (!selected.has(index)) return { ...item, decision: "rejected" };
    try {
      const changed = applyProposalChange(next, item, ctx);
      if (changed === next) throw new Error("无法应用修改");
      next = changed;
      return { ...item, decision: "approved" };
    } catch (error) {
      failures.push({ index, reason: error instanceof Error ? error.message : String(error) });
      return { ...item, decision: "rejected" };
    }
  });
  return {
    data: { ...next, proposals: next.proposals!.map(item => item === proposal
      ? { ...item, changes, status: "已处理" as const, decidedAt: ctx.now, decidedBy: ctx.by } : item) },
    failures,
  };
}

export function restore(data: AppData9, id: string, ctx: Context) {
  const live = buildIndex(data).isAlive;
  return edit(data, id, ctx, t => !live(t) || t.status === "todo" ? t : system(transition(t, "todo", ctx), ctx, "恢复"));
}

export function softDelete(data: AppData9, id: string, ctx: Context): AppData9 {
  const index = buildIndex(data);
  const task = index.byId.get(id);
  if (!task || !index.isAlive(task)) return data;
  const ids = new Set([id, ...index.descendants(id).map(t => t.id)]);
  return set(data, data.tasks.map(t => ids.has(t.id) ? { ...t, deletedAt: ctx.now, updatedAt: ctx.now } : t));
}

export function restoreDeleted(data: AppData9, id: string, ctx: Context): AppData9 {
  const index = buildIndex(data);
  const deletedAt = index.byId.get(id)?.deletedAt;
  if (!deletedAt) return data;
  const ids = new Set([id, ...index.descendants(id, true).map(t => t.id)]);
  return set(data, data.tasks.map(t => {
    if (!ids.has(t.id) || t.deletedAt !== deletedAt) return t;
    const { deletedAt: _, ...rest } = t;
    return system({ ...rest, updatedAt: ctx.now }, ctx, "从回收站恢复");
  }));
}

export function purge(data: AppData9, id: string, ctx: Context): AppData9 {
  const index = buildIndex(data);
  if (!index.byId.has(id)) return data;
  const removed = [index.byId.get(id)!, ...index.descendants(id, true)];
  const ids = new Set(removed.map(t => t.id));
  const tasks = data.tasks.filter(t => !ids.has(t.id)).map(t => {
    if (!t.after?.some(pre => ids.has(pre))) return t;
    const { after, ...rest } = t;
    const remaining = after.filter(pre => !ids.has(pre));
    return { ...rest, ...(remaining.length ? { after: remaining } : {}), updatedAt: ctx.now };
  });
  return withGraves(set(data, tasks), [...ids, ...removed.flatMap(t => (t.timeline ?? []).map(e => "entry:" + e.id))], ctx.now);
}

export function addEntry(data: AppData9, id: string, input: EntryInput, ctx: Context) {
  return edit(data, id, ctx, t => append(t, newEntry(ctx.by, input.kind, input.text, {
    at: ctx.now, steps: input.steps, images: input.images,
  })));
}

export function editEntry(data: AppData9, id: string, entryId: string, text: string, ctx: Context) {
  return edit(data, id, ctx, t => {
    if (!t.timeline?.some(e => e.id === entryId && e.by === ctx.by && e.text !== text)) return t;
    return { ...t, timeline: t.timeline.map(e => e.id === entryId ? { ...e, text, editedAt: ctx.now } : e) };
  });
}

export function deleteEntry(data: AppData9, id: string, entryId: string, ctx: Context) {
  const next = edit(data, id, ctx, t => {
    if (!t.timeline?.some(e => e.id === entryId && e.by === ctx.by)) return t;
    const { timeline, ...rest } = t;
    const remaining = timeline.filter(e => e.id !== entryId);
    return remaining.length ? { ...rest, timeline: remaining } : rest;
  });
  return next === data ? data : withGraves(next, ["entry:" + entryId], ctx.now);
}

export function submitForReview(data: AppData9, id: string, ctx: Context) {
  return edit(data, id, ctx, t => !t.reviewer || cleared(t) || t.status === "review" ? t :
    system(transition(t, "review", ctx), ctx, "提交验收"));
}

export function review(data: AppData9, id: string, args: {
  decision: Decision; text?: string; fix?: { title: string; due?: string };
}, ctx: Context): AppData9 {
  const index = buildIndex(data);
  const task = index.byId.get(id);
  if (!task || !index.isAlive(task) || task.status !== "review" || task.reviewer !== ctx.by) return data;
  if ((ctx.by.startsWith("ai:") || data.people.some(p => p.id === ctx.by && p.kind === "ai")) &&
      index.effectiveOwner(task) === ctx.by) return data;
  if (args.decision === "return" && !args.text?.trim()) return data;
  let next = data;
  let fixTaskId: string | undefined;
  if (args.decision === "pass_with_fix") {
    if (!args.fix?.title.trim()) return data;
    next = createTask(data, {
      title: "待补：" + args.fix.title, due: args.fix.due, parentId: index.parents.get(id),
      projectId: index.effectiveProject(task), owner: index.effectiveOwner(task),
    }, ctx);
    fixTaskId = next.tasks[next.tasks.length - 1].id;
  }
  return edit(next, id, ctx, t => append(transition(t, args.decision === "return" ? "todo" : "done", ctx),
    newEntry(ctx.by, "review", args.text ?? "", { at: ctx.now, decision: args.decision, fixTaskId })));
}

function upsert<T extends { id: string; updatedAt: string }>(items: T[], item: T, ctx: Context): T[] {
  const old = items.find(x => x.id === item.id);
  const next = { ...old, ...item, updatedAt: ctx.now };
  if (!old) return [...items, next];
  if (sameValue(old, { ...next, updatedAt: old.updatedAt })) return items;
  return items.map(x => x === old ? next : x);
}
export function upsertProject(data: AppData9, item: Project, ctx: Context): AppData9 {
  const projects = upsert(data.projects, item, ctx);
  return projects === data.projects ? data : { ...data, projects };
}
export function archiveProject(data: AppData9, id: string, archived: boolean, ctx: Context): AppData9 {
  const project = data.projects.find(p => p.id === id);
  if (!project || !!project.archived === archived) return data;
  if (archived) return upsertProject(data, { ...project, archived: true }, ctx);
  const { archived: _, ...rest } = project;
  return { ...data, projects: data.projects.map(p => p === project ? { ...rest, updatedAt: ctx.now } : p) };
}
export function deleteProject(data: AppData9, id: string, ctx: Context): AppData9 {
  if (!data.projects.some(p => p.id === id)) return data;
  const index = buildIndex(data);
  const tasks = data.tasks.map(t => {
    const losesProject = !index.parents.has(t.id) && t.projectId === id;
    const losesCoProject = t.coProjects?.includes(id);
    if (!losesProject && !losesCoProject) return t;
    const next = { ...t, updatedAt: ctx.now };
    if (losesCoProject) {
      const remaining = t.coProjects!.filter(project => project !== id);
      if (remaining.length) next.coProjects = remaining;
      else delete next.coProjects;
    }
    if (!losesProject) return next;
    delete next.projectId;
    // 负责方项目没了：有协办方就让第一个协办方接手，免得留下没有负责方的协办
    const heir = next.coProjects?.[0];
    if (heir) {
      next.projectId = heir;
      const rest = next.coProjects!.slice(1);
      if (rest.length) next.coProjects = rest; else delete next.coProjects;
      return system(next, ctx, "负责方改为协办方");
    }
    return system(next, ctx, "移回随手记");
  });
  return withGraves({ ...data, tasks, projects: data.projects.filter(p => p.id !== id) }, [id], ctx.now);
}
export function upsertPerson(data: AppData9, item: Person, ctx: Context): AppData9 {
  const people = upsert(data.people, item, ctx);
  return people === data.people ? data : { ...data, people };
}
export function deletePerson(data: AppData9, id: string, ctx: Context): AppData9 {
  if (["me", "ai:claude", "ai:codex"].includes(id) || !data.people.some(p => p.id === id)) return data;
  const tasks = data.tasks.map(t => {
    const patch: TaskPatch = {};
    if (t.owner === id) patch.owner = null;
    if (t.reviewer === id) patch.reviewer = null;
    if (t.requester?.includes(id)) {
      const others = t.requester.filter(person => person !== id);
      patch.requester = others.length ? others : null;
    }
    const next = patchTask(t, patch, ctx);
    return next === t ? t : { ...next, updatedAt: ctx.now };
  });
  return withGraves({ ...data, tasks, people: data.people.filter(p => p.id !== id) }, [id], ctx.now);
}
