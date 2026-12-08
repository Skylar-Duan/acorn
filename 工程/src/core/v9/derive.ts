import type { AppData9, Task9 } from "./model9.ts";

export const alive = (task: Task9) => !task.deletedAt;
export const cleared = (task: Task9) => !alive(task) || task.status === "done" || task.status === "dropped";

type TreeIssue = { id: string; parentId: string; reason: "missing" | "cycle" };
type Validation = { ok: true } | { ok: false; reason: string };
const byOrder = (a: Task9, b: Task9) => a.order - b.order || a.createdAt.localeCompare(b.createdAt);
const ok: Validation = { ok: true };
const reject = (reason: string): Validation => ({ ok: false, reason });

export function buildIndex(data: Pick<AppData9, "tasks">) {
  const byId = new Map(data.tasks.map(task => [task.id, task]));
  const parents = new Map<string, string>();
  const issues: TreeIssue[] = [];
  for (const task of data.tasks) {
    if (!task.parentId) continue;
    if (byId.has(task.parentId)) parents.set(task.id, task.parentId);
    else issues.push({ id: task.id, parentId: task.parentId, reason: "missing" });
  }
  const visited = new Set<string>();
  for (const task of data.tasks) {
    const path = new Set<string>();
    let id: string | undefined = task.id;
    while (id !== undefined && !visited.has(id) && !path.has(id)) {
      path.add(id);
      id = parents.get(id);
    }
    if (id !== undefined && path.has(id)) {
      let root = id;
      for (let member = parents.get(id)!; member !== id; member = parents.get(member)!) {
        if (member < root) root = member;
      }
      issues.push({ id: root, parentId: parents.get(root)!, reason: "cycle" });
      parents.delete(root);
    }
    for (const member of path) visited.add(member);
  }

  // 活着 = 自己和所有祖先都不在回收站（软删除按同一个 deletedAt 级联，但合并后可能出现
  // 「母任务已删、另一台设备新加的子任务没删」这种情况，派生时一律按祖先判）
  const deadMemo = new Map<string, boolean>();
  function isDead(task: Task9): boolean {
    const known = deadMemo.get(task.id);
    if (known !== undefined) return known;
    const parent = parents.get(task.id);
    const dead = !alive(task) || (parent !== undefined && isDead(byId.get(parent)!));
    deadMemo.set(task.id, dead);
    return dead;
  }
  const isAlive = (task: Task9) => !isDead(task);

  const childGroups = new Map<string, Task9[]>();
  const rootGroups = new Map<string | null, Task9[]>();
  function put<K>(map: Map<K, Task9[]>, key: K, task: Task9) {
    const group = map.get(key);
    if (group) group.push(task);
    else map.set(key, [task]);
  }
  for (const task of data.tasks) {
    const parent = parents.get(task.id);
    if (parent !== undefined) put(childGroups, parent, task);
    else if (isAlive(task)) put(rootGroups, task.projectId ?? null, task);
  }
  for (const group of [...childGroups.values(), ...rootGroups.values()]) group.sort(byOrder);
  const liveChildren = new Map([...childGroups].map(([id, group]) => [id, group.filter(isAlive)]));
  const children = (id: string) => liveChildren.get(id) ?? [];
  const allChildren = (id: string) => childGroups.get(id) ?? [];
  const roots = (projectId: string | null) => rootGroups.get(projectId) ?? [];

  function ancestors(id: string): Task9[] {
    const result: Task9[] = [];
    for (let parent = parents.get(id); parent !== undefined; parent = parents.get(parent)) {
      result.push(byId.get(parent)!);
    }
    return result;
  }
  function descendants(id: string, includeDeleted = false): Task9[] {
    const result: Task9[] = [];
    const pending = [...allChildren(id)].reverse();
    while (pending.length) {
      const task = pending.pop()!;
      if (includeDeleted || isAlive(task)) result.push(task);
      const group = allChildren(task.id);
      for (let i = group.length - 1; i >= 0; i--) pending.push(group[i]);
    }
    return result;
  }
  function effectiveProject(task: Task9) {
    const lineage = ancestors(task.id);
    return (lineage[lineage.length - 1] ?? task).projectId;
  }
  function effectiveCoProjects(task: Task9): string[] {
    const lineage = ancestors(task.id);
    const root = lineage[lineage.length - 1] ?? task;
    return [...new Set(root.coProjects)].filter(id => id !== root.projectId);
  }
  function effectiveScheduled(task: Task9) {
    const source = task.scheduledOn ? task : ancestors(task.id).find(parent => parent.scheduledOn);
    return source?.scheduledOn ? {
      scheduledOn: source.scheduledOn,
      ...(source.scheduledTime ? { scheduledTime: source.scheduledTime } : {}),
    } : undefined;
  }
  const effectivePriority = (task: Task9) => task.priority ?? ancestors(task.id).find(p => p.priority != null)?.priority ?? 0;
  const effectiveOwner = (task: Task9) => task.owner ?? ancestors(task.id).find(p => p.owner != null)?.owner ?? "me";

  const previousOpen = new Map<string, Task9>();
  for (const [id, group] of liveChildren) {
    if (!byId.get(id)?.sequential) continue;
    let previous: Task9 | undefined;
    for (let i = 0; i < group.length;) {
      let end = i + 1;
      while (group[end]?.order === group[i].order) end++;
      for (let j = i; j < end; j++) if (previous) previousOpen.set(group[j].id, previous);
      for (; i < end; i++) if (!cleared(group[i])) previous = group[i];
    }
  }
  function directBlockers(task: Task9): Task9[] {
    const result: Task9[] = [];
    for (const id of task.after ?? []) {
      const prerequisite = byId.get(id);
      if (prerequisite && !cleared(prerequisite)) result.push(prerequisite);
    }
    const previous = previousOpen.get(task.id);
    if (previous) result.push(previous);
    return result;
  }
  function blockers(task: Task9): Task9[] {
    if (cleared(task)) return [];
    const result = directBlockers(task);
    // 每条祖先的等待只可能来自自己的直接前置，或链上更高的祖先。
    let waitingAbove = false;
    for (const ancestor of ancestors(task.id).reverse()) {
      if (!cleared(ancestor) && (waitingAbove || directBlockers(ancestor).length > 0)) {
        result.push(ancestor);
        waitingAbove = true;
      }
    }
    return [...new Set(result)];
  }
  const available = (task: Task9) => !cleared(task) && blockers(task).length === 0;
  const state = (task: Task9) => blockers(task).length ? "waiting" as const : task.status;

  function canAddAfter(task: string, prereq: string): Validation {
    if (task === prereq) return reject("不能把任务设为自己的前置任务");
    if (!byId.has(task) || !byId.has(prereq)) return reject("找不到任务");
    if (ancestors(task).some(p => p.id === prereq) || ancestors(prereq).some(p => p.id === task)) {
      return reject("母任务与子任务之间不能设置前置任务");
    }
    const seen = new Set<string>();
    const pending = [prereq];
    while (pending.length) {
      const id = pending.pop()!;
      if (id === task) return reject("会形成循环依赖");
      if (seen.has(id)) continue;
      seen.add(id);
      const node = byId.get(id);
      if (!node) continue;
      for (const other of node.after ?? []) pending.push(other);
      const parent = parents.get(id);
      if (parent && byId.get(parent)?.sequential) {
        for (const sibling of allChildren(parent)) if (sibling.order < node.order) pending.push(sibling.id);
      }
    }
    return ok;
  }
  function canMove(task: string, parent?: string): Validation {
    if (parent === task || (parent && ancestors(parent).some(p => p.id === task))) {
      return reject("不能移到自己或自己的子任务下");
    }
    return ok;
  }
  function progress(id: string) {
    const group = children(id).filter(task => task.status !== "dropped");
    return { done: group.filter(task => task.status === "done").length, total: group.length };
  }
  function sortSiblings(list: readonly Task9[]) {
    const canStart = new Set(list.filter(available));
    return [...list].sort((a, b) => Number(canStart.has(b)) - Number(canStart.has(a)) || byOrder(a, b));
  }

  return {
    byId, parents, isAlive, children, childrenOf: children, allChildren, roots, ancestors, descendants,
    effectiveProject, effectiveCoProjects, effectiveScheduled, effectivePriority, effectiveOwner,
    state, available, blockers, canAddAfter, canMove, progress, sortSiblings, validateTree: () => [...issues],
  };
}

export type TaskIndex = ReturnType<typeof buildIndex>;

export function unlockedBy(id: string, before: TaskIndex, after: TaskIndex): Task9[] {
  if (!before.byId.has(id)) return [];
  return [...after.byId.values()].filter(task => {
    const old = before.byId.get(task.id);
    return old && before.state(old) === "waiting" && after.available(task);
  });
}
