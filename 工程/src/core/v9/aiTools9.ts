import { isPlausibleYMD, todayYMD } from "../dates.ts";
import { newId } from "../model.ts";
import { buildIndex, cleared } from "./derive.ts";
import type { AppData9, ProjectPatch9, Proposal9, ProposalChange9, RepeatRule9, Task9 } from "./model9.ts";
import { addAfter, addEntry, createTask, moveTask, removeAfter, submitForReview, updateTask } from "./ops.ts";
import type { Context, TaskPatch } from "./ops.ts";

/** C 期接上 AI 读写时用的说明（对应 1.x 的 ai_access.rs INSTRUCTIONS）。
 *  收尾规则是用户 12-08 定的：读了、做了，就必须写回才算结束。 */
export const INSTRUCTIONS_9 = "这是用户在「橡果」里的个人待办账本。读取随意；新建任务、改日期 / 优先级 / 项目 / 前后关系、加子任务、写评论和进度可以直接做，每次调用在橡果里算一步、用户可撤销。新建任务时，在这件任务的动态里记一条来由，说明为什么建、从哪来。完成、放弃、删除、改标题，以及新建项目、项目改名 / 归档 / 改属性（编号、颜色、顺序、绑定文件夹、开放给哪些 AI），必须用 acorn_propose_changes 交用户确认。**收尾规则**：只要你为某件任务读了内容、动手做了事，结束前必须写回——用 acorn_add_comment 记下做了什么、结果、还差什么；有验收人就用 acorn_submit_for_review 提交验收，没有就提议完成。没写回，这件事就不算处理完。日期一律 YYYY-MM-DD，钟点 HH:mm。";

type Args = Record<string, unknown>;
export type { Proposal9 } from "./model9.ts";
type ToolResult = { data?: AppData9; result: Record<string, unknown>; proposal?: Proposal9 };

function invalid(message: string): never { throw new Error(message); }
function object(value: unknown): Args {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("参数必须是对象");
  return value as Args;
}
function string(value: unknown, name: string): string {
  if (typeof value !== "string" || !value.trim()) invalid(name + " 必须是非空文字");
  return value;
}
function optionalString(value: unknown, name: string): string | null | undefined {
  return value == null ? value : string(value, name);
}
function items(value: unknown, key: string, max: number): Args[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > max) invalid(key + " 需要 1 至 " + max + " 条");
  return value.map(object);
}
function strings(value: unknown, name: string): string[] {
  if (!Array.isArray(value)) invalid(name + " 必须是文字数组");
  return [...new Set(value.map(item => string(item, name)))];
}
function date(value: unknown, name: string) {
  const parsed = optionalString(value, name);
  if (parsed && !isPlausibleYMD(parsed)) invalid(name + " 需要 YYYY-MM-DD");
  return parsed;
}
function count(value: unknown, defaults: number, min: number, max: number) {
  if (value === undefined) return defaults;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) invalid("分页参数需要有效整数");
  return Math.min(max, value);
}

function repeat(value: unknown): RepeatRule9 | null {
  if (value === null) return null;
  const rule = object(value);
  const inRange = (n: unknown, min: number, max: number): n is number =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
  if (rule.kind === "weeklyTimes" && inRange(rule.times, 1, 7)) return { kind: rule.kind, times: rule.times };
  if (rule.kind === "daily" && inRange(rule.every, 1, Number.MAX_SAFE_INTEGER)) return { kind: rule.kind, every: rule.every };
  if (rule.kind === "monthly" && inRange(rule.day, 1, 31)) return { kind: rule.kind, day: rule.day };
  if (rule.kind === "weekly" && Array.isArray(rule.days) && rule.days.length && rule.days.every(n => inRange(n, 0, 6))) {
    return { kind: rule.kind, days: [...new Set<number>(rule.days)] };
  }
  if (rule.kind === "workday") return { kind: rule.kind };
  return invalid("repeat 规则无效");
}

export function runTool9(data: AppData9, tool: string, args: unknown, ctx: Context): ToolResult {
  try {
    const a = object(args);
    const index = buildIndex(data);
    const projects = new Map(data.projects.map(p => [p.id, p]));
    const caller = data.people.find(p => p.id === ctx.by)?.name ?? ctx.by;
    const permits = (id?: string) => {
      const ai = (id ? projects.get(id) : undefined)?.workspace?.ai;
      return ai === undefined || ai === "all" || ai.includes(ctx.by);
    };
    const allowed = (id?: string) => {
      if (!permits(id)) invalid("这个项目没开放给 " + caller);
    };
    const coProjectIds = (task: Task9, ix = index) => ix.effectiveCoProjects(task).filter(id => projects.has(id));
    const project = (value: unknown): string | null | undefined => {
      const ref = optionalString(value, "project");
      if (!ref || ref === "收件箱" || ref === "随手记") return ref ? null : ref;
      return (projects.get(ref) ?? data.projects.find(p => p.code === ref || p.name === ref))?.id ?? invalid("找不到已有项目");
    };
    const person = (value: unknown, field: string) => {
      const ref = optionalString(value, field);
      if (!ref) return ref;
      return data.people.find(p => p.id === ref || p.name === ref)?.id ?? invalid("找不到人员");
    };
    // 提出人可以是人，也可以是工程（98、11……）：没见过的名字当场建成人员，写入时一起进账本
    const pendingPeople = new Map<string, string>();
    const requesterId = (value: string) => {
      const ref = value.trim();
      const known = data.people.find(p => p.id === ref || p.name === ref);
      if (known) return known.id;
      const id = "person:" + ref;
      pendingPeople.set(id, ref);
      return id;
    };
    const withPeople = (next: AppData9): AppData9 => {
      const missing = [...pendingPeople].filter(([id]) => !next.people.some(p => p.id === id));
      if (!missing.length) return next;
      const last = Math.max(0, ...next.people.map(p => p.order));
      return { ...next, people: [...next.people, ...missing.map(([id, name], i) => ({ id, name, kind: "person" as const, order: last + 1 + i, updatedAt: ctx.now }))] };
    };
    const find = (current: AppData9, id: unknown, write = false) => {
      const key = string(id, "id");
      const ix = current === data ? index : buildIndex(current);
      const task = ix.byId.get(key);
      if (!task || (write && !ix.isAlive(task))) invalid("找不到任务");
      if (write && !coProjectIds(task, ix).some(permits)) allowed(ix.effectiveProject(task));
      return task;
    };
    const brief = (task: Task9, ix = index) => {
      const parentId = ix.parents.get(task.id);
      const projectId = ix.effectiveProject(task);
      const coProjects = coProjectIds(task, ix).map(id => projects.get(id)!.name);
      const scheduledOn = ix.effectiveScheduled(task)?.scheduledOn;
      return {
        id: task.id, title: task.title, status: ix.isAlive(task) ? ix.state(task) : "deleted",
        ...(parentId ? { parentId } : {}),
        ...(projectId ? { project: projects.get(projectId)?.name ?? projectId } : {}),
        ...(coProjects.length ? { coProjects } : {}),
        ...(scheduledOn ? { scheduledOn } : {}), ...(task.due ? { due: task.due } : {}),
        ...(task.tags?.length ? { tags: task.tags } : {}),
        progress: ix.progress(task.id),
      };
    };
    const outcome = (written: AppData9, ids: string[]): ToolResult => {
      const next = written === data ? data : withPeople(written);
      const ix = buildIndex(next);
      return {
        ...(next === data ? {} : { data: next }),
        result: { tasks: [...new Set(ids)].filter(id => ix.byId.get(id) !== index.byId.get(id)).map(id => brief(ix.byId.get(id)!, ix)) },
      };
    };
    const patchFor = (row: Args): TaskPatch => {
      const patch: TaskPatch = {};
      for (const key of ["scheduledOn", "due"] as const) {
        if (key in row) patch[key] = date(row[key], key);
      }
      if ("scheduledTime" in row) {
        const time = optionalString(row.scheduledTime, "scheduledTime");
        if (time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) invalid("scheduledTime 需要 HH:mm");
        patch.scheduledTime = time;
      }
      if ("priority" in row) {
        if (row.priority !== null && row.priority !== 0 && row.priority !== 1 && row.priority !== 2 && row.priority !== 3) invalid("priority 需要 0 至 3");
        patch.priority = row.priority;
      }
      if ("planRank" in row) {
        if (row.planRank !== null && (typeof row.planRank !== "number" || !Number.isFinite(row.planRank))) invalid("planRank 需要有效数字");
        patch.planRank = row.planRank;
      }
      for (const key of ["owner", "reviewer"] as const) if (key in row) patch[key] = person(row[key], key);
      if ("requester" in row) {
        patch.requester = row.requester === null ? null : strings(row.requester, "requester").map(requesterId);
      }
      if ("tags" in row) {
        const list = row.tags === null ? [] : [...new Set(strings(row.tags, "tags").map(tag => tag.trim().replace(/^#/, "")).filter(Boolean))];
        patch.tags = list.length ? list : null;
      }
      for (const key of ["section", "reminder"] as const) if (key in row) patch[key] = optionalString(row[key], key);
      if ("duration" in row) patch.duration = row.duration === null ? null : count(row.duration, 0, 1, Number.MAX_SAFE_INTEGER);
      if ("sequential" in row) {
        if (row.sequential !== null && typeof row.sequential !== "boolean") invalid("sequential 需要布尔值");
        patch.sequential = row.sequential;
      }
      if ("repeat" in row) patch.repeat = repeat(row.repeat);
      return patch;
    };
    const visible = (workspace: unknown) => {
      if (workspace !== undefined && typeof workspace !== "boolean" && typeof workspace !== "string") invalid("workspace 需要布尔值或文件夹路径");
      if (!workspace) return data.tasks;
      return data.tasks.filter(t => [index.effectiveProject(t), ...coProjectIds(t)].some(id =>
        id && permits(id) && (typeof workspace !== "string" || projects.get(id)?.workspace?.folder === workspace),
      ));
    };

    switch (tool) {
      case "acorn_overview":
        if (Object.keys(a).length) invalid("概况不接受筛选参数");
        return { result: {
          today: todayYMD(new Date(ctx.now)),
          projects: data.projects.map(({ id, name, code, color, order, archived, createdAt, workspace }) => ({ id, name, ...(code ? { code } : {}), color, order, ...(archived ? { archived } : {}), ...(createdAt ? { createdAt } : {}), ...(workspace ? { workspace } : {}) })),
          people: data.people.map(({ id, name, kind }) => ({ id, name, kind })),
          tags: Object.entries(data.tasks.reduce<Record<string, number>>((all, task) => {
            if (index.isAlive(task)) for (const tag of task.tags ?? []) all[tag] = (all[tag] ?? 0) + 1;
            return all;
          }, {})).map(([name, count]) => ({ name, count })),
          counts: data.tasks.reduce<Record<string, number>>((counts, task) => {
            const status = index.isAlive(task) ? index.state(task) : "deleted";
            counts[status] = (counts[status] ?? 0) + 1;
            return counts;
          }, {}),
        } };
      case "acorn_list_tasks": {
        const location = project(a.project);
        const parent = optionalString(a.parentId, "parentId");
        const owner = person(a.owner, "owner");
        const reviewer = person(a.reviewer, "reviewer");
        const limit = count(a.limit, 30, 1, 500);
        const offset = count(a.offset, 0, 0, Number.MAX_SAFE_INTEGER);
        const st = a.status ?? (a.waiting === true ? "waiting" : "待办");
        const aliases: Record<string, string> = { 已完成: "done", 已放弃: "dropped", 回收站: "deleted", 全部: "all" };
        if (typeof st !== "string") invalid("状态需要文字");
        const status = aliases[st] ?? st;
        if (!["待办", "todo", "doing", "review", "waiting", "done", "dropped", "deleted", "all"].includes(status)) invalid("不认识这个状态");
        if (a.waiting !== undefined && typeof a.waiting !== "boolean") invalid("waiting 需要布尔值");
        const from = date(a.dueFrom, "dueFrom");
        const to = date(a.dueTo, "dueTo");
        const needle = optionalString(a.text, "text")?.toLowerCase();
        const tag = optionalString(a.tag, "tag")?.replace(/^#/, "");
        const today = todayYMD(new Date(ctx.now));
        const rows = visible(a.workspace).filter(t => {
          const state = index.isAlive(t) ? index.state(t) : "deleted";
          return (status === "all" || (status === "待办" ? !cleared(t) : state === status))
            && (location === undefined || (index.effectiveProject(t) ?? null) === location)
            && (parent === undefined || (index.parents.get(t.id) ?? null) === parent)
            && (owner === undefined || index.effectiveOwner(t) === owner)
            && (reviewer === undefined || (t.reviewer ?? null) === reviewer)
            && (a.waiting === undefined || (state === "waiting") === a.waiting)
            && (a.kind === undefined || t.kind === a.kind)
            && (a.hasDue === undefined || !!t.due === a.hasDue)
            && (!from || !!t.due && t.due >= from) && (!to || !!t.due && t.due <= to)
            && (!tag || !!t.tags?.includes(tag))
            && (a.overdue !== true || !cleared(t) && !!t.due && t.due < today)
            && (!needle || t.title.toLowerCase().includes(needle) || (t.timeline ?? []).some(e => e.text.toLowerCase().includes(needle)));
        });
        return { result: { total: rows.length, offset, tasks: index.sortSiblings(rows).slice(offset, offset + limit).map(t => brief(t)) } };
      }
      case "acorn_get_task": {
        const task = find(data, a.id);
        return { result: {
          ...brief(task), createdAt: task.createdAt, owner: index.effectiveOwner(task), ...(task.reviewer ? { reviewer: task.reviewer } : {}),
          ...(task.requester?.length ? { requester: task.requester.map(id => data.people.find(p => p.id === id)?.name ?? id) } : {}),
          ...(task.section ? { section: task.section } : {}),
          children: index.children(task.id).map(t => brief(t)), blockers: index.blockers(task).map(t => brief(t)),
          timeline: [...(task.timeline ?? [])].sort((a, b) => a.at.localeCompare(b.at)).slice(-20).map(({ images: _, ...entry }) => entry),
        } };
      }
      case "acorn_today": {
        if (Object.keys(a).length) invalid("今天不接受筛选参数");
        const today = todayYMD(new Date(ctx.now));
        return { result: {
          today,
          tasks: data.tasks.filter(t => !cleared(t) && t.kind === "task" &&
            (index.effectiveScheduled(t)?.scheduledOn === today || (!!t.due && t.due < today))).map(t => brief(t)),
          habits: data.tasks.filter(t => !cleared(t) && t.kind === "habit").map(t => brief(t)),
        } };
      }
      case "acorn_create_tasks": {
        let next = data;
        const ids = [];
        // 同一批里后面的任务可以用前面任务的 ref 当母任务 / 前置任务，建前后链不用分几次调
        const refs = new Map<string, string>();
        const resolve = (value: string | null | undefined) => value ? refs.get(value) ?? value : value;
        for (const row of items(a.tasks, "tasks", 50)) {
          const ref = optionalString(row.ref, "ref");
          if (ref && refs.has(ref)) invalid("ref 在这一批里重复了");
          const parentId = resolve(optionalString(row.parentId, "parentId"));
          const afterId = resolve(optionalString(row.afterId, "afterId"));
          const projectId = project(row.project);
          if (parentId) find(next, parentId, true);
          else allowed(projectId ?? undefined);
          if (afterId) find(next, afterId);
          const created = createTask(next, { ...patchFor(row), title: string(row.title, "title"), parentId, projectId, afterId: afterId ?? undefined }, ctx);
          if (created === next) invalid("不能创建该任务，请检查母任务与前置关系");
          const id = created.tasks[created.tasks.length - 1].id;
          const notes = optionalString(row.notes, "notes");
          next = notes ? addEntry(created, id, { kind: "comment", text: notes }, ctx) : created;
          ids.push(id);
          if (ref) refs.set(ref, id);
        }
        const out = outcome(next, ids);
        return refs.size ? { ...out, result: { ...out.result, refs: Object.fromEntries(refs) } } : out;
      }
      case "acorn_update_tasks": {
        let next = data;
        const ids = [];
        for (const row of items(a.updates, "updates", 500)) {
          const task = find(next, row.id, true);
          if (["title", "status", "done", "droppedAt", "deletedAt"].some(key => key in row)) invalid("这项改动需要先提交确认");
          if ("parent" in row || "parentId" in row || "project" in row) {
            const parent = optionalString("parent" in row ? row.parent : row.parentId, "parent");
            const destination = project(row.project);
            if (parent) find(next, parent, true);
            allowed(destination ?? undefined);
            const valid = buildIndex(next).canMove(task.id, parent ?? undefined);
            if (!valid.ok) invalid(valid.reason);
            next = moveTask(next, task.id, { parentId: parent, projectId: destination }, ctx);
          }
          next = updateTask(next, task.id, patchFor(row), ctx);
          if ("after" in row) {
            const nextIds = row.after === null ? [] : strings(row.after, "after");
            for (const old of task.after ?? []) if (!nextIds.includes(old)) next = removeAfter(next, task.id, old, ctx);
            for (const id of nextIds) {
              if (task.after?.includes(id)) continue;
              const valid = buildIndex(next).canAddAfter(task.id, id);
              if (!valid.ok) invalid(valid.reason);
              next = addAfter(next, task.id, id, ctx);
            }
          }
          const note = optionalString(row.appendNote, "appendNote");
          if (note) next = addEntry(next, task.id, { kind: "comment", text: note }, ctx);
          ids.push(task.id);
        }
        return outcome(next, ids);
      }
      case "acorn_add_comment": {
        const task = find(data, a.taskId ?? a.id, true);
        const kind = a.kind ?? "comment";
        if (kind !== "comment" && kind !== "progress") invalid("只能写评论或进展");
        if (a.steps !== undefined && kind !== "progress") invalid("只有进展可以包含步骤");
        const steps = a.steps === undefined ? undefined : items(a.steps, "steps", 200).map(step => {
          if (typeof step.done !== "boolean") invalid("步骤的 done 需要布尔值");
          return { text: string(step.text, "text"), done: step.done };
        });
        return outcome(addEntry(data, task.id, { kind, text: string(a.text, "text"), steps }, ctx), [task.id]);
      }
      case "acorn_submit_for_review": {
        const task = find(data, a.taskId ?? a.id, true);
        const next = submitForReview(data, task.id, ctx);
        if (next === data) invalid("任务需要指定验收人，且尚未完成、放弃或提交验收");
        return outcome(next, [task.id]);
      }
      case "acorn_proposal_status": {
        const id = string(a.proposalId ?? a.id, "proposalId");
        const proposal = data.proposals?.find(item => item.id === id && item.by === ctx.by);
        if (!proposal) return invalid("找不到提议");
        return { result: { ...proposal, proposalId: id } };
      }
      case "acorn_propose_changes": {
        const projectPatch = (value: unknown): ProjectPatch9 | undefined => {
          if (value === undefined) return undefined;
          const row = object(value);
          const patch: ProjectPatch9 = {};
          if ("code" in row) patch.code = optionalString(row.code, "code") ?? null;
          if ("color" in row) patch.color = string(row.color, "color");
          if ("order" in row) {
            if (typeof row.order !== "number" || !Number.isFinite(row.order)) invalid("order 需要有效数字");
            patch.order = row.order;
          }
          if ("workspace" in row) {
            if (row.workspace === null) patch.workspace = null;
            else {
              const ws = object(row.workspace);
              const next: NonNullable<ProjectPatch9["workspace"]> = {};
              if ("folder" in ws) next.folder = optionalString(ws.folder, "folder") ?? null;
              if ("ai" in ws) next.ai = ws.ai === null || ws.ai === "all" ? ws.ai : strings(ws.ai, "ai").map(id => person(id, "ai")!);
              patch.workspace = next;
            }
          }
          if (!Object.keys(patch).length) invalid("project 里没有可改的属性（code / color / order / workspace）");
          return patch;
        };
        const projectRef = (value: unknown) => {
          const id = project(value);
          return id ? projects.get(id)! : invalid("需要指定项目");
        };
        const changes = items(a.changes, "changes", 200).map((row): ProposalChange9 => {
          const op = row.op;
          const reason = optionalString(row.reason, "reason") ?? undefined;
          if (op === "create_project") {
            const value = string(row.value, "项目名").trim();
            if (data.projects.some(p => p.name.trim().toLowerCase() === value.toLowerCase())) invalid("已经有同名项目");
            const ids = row.ids === undefined ? [] : strings(row.ids, "ids");
            for (const id of ids) find(data, id, true);
            const patch = projectPatch(row.project);
            return { op, value, ...(ids.length ? { ids } : {}), ...(patch ? { project: patch } : {}), ...(reason ? { reason } : {}) };
          }
          if (op === "rename_project" || op === "archive_project" || op === "update_project") {
            const target = projectRef(row.id ?? row.project_id ?? row.projectId);
            const base: ProposalChange9 = { op, id: target.id, title: target.name, ...(reason ? { reason } : {}) };
            if (op === "archive_project") {
              if (target.archived) invalid("项目已经归档");
              return base;
            }
            if (op === "update_project") return { ...base, project: projectPatch(row.project) ?? invalid("update_project 需要 project") };
            const value = string(row.value, "新项目名").trim();
            if (data.projects.some(p => p.id !== target.id && p.name.trim().toLowerCase() === value.toLowerCase())) invalid("已经有同名项目");
            return { ...base, value };
          }
          if (op !== "complete" && op !== "drop" && op !== "delete" && op !== "retitle") invalid("不认识这个确认操作");
          const task = find(data, row.id, true);
          return { op, id: task.id, title: task.title, ...(op === "retitle" ? { value: string(row.value, "新标题") } : {}), ...(reason ? { reason } : {}) };
        });
        const proposal: Proposal9 = {
          id: newId(), by: ctx.by, at: ctx.now, summary: optionalString(a.summary, "summary") ?? "整理任务", changes, status: "待确认",
        };
        return { proposal, data: { ...data, proposals: [...(data.proposals ?? []), proposal] }, result: { proposalId: proposal.id, status: proposal.status } };
      }
      default:
        return { result: { error: "不支持该工具" } };
    }
  } catch (error) {
    return { result: { error: error instanceof Error ? error.message : String(error) } };
  }
}
