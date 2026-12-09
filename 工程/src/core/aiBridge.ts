// AI 读写的执行层（2026-12-04，spec：_work/261204-A期-AI读写-执行spec.md §3–4）。
//
// Rust 那边（src-tauri/src/ai_access.rs）只守门、转发：每个 tools/list、tools/call 都 emit 成
// "ai:request" 送到这儿，执行完 invoke("ai_respond") 回去。**所有读写都走 store**——
// 撤销、落盘、云同步、updatedAt 盖戳全在那儿，外部程序直接改 data.json 会被开着的橡果覆盖。
//
// 写操作三条规矩：
//   · 一次工具调用 = runBatch = 撤销栈一步，提示「Claude 新建了 3 件任务 · 撤销」
//   · 本次启动后**第一次**写入前存一份账本快照（backups/pre-ai-*.json），存不了就拒写
//   · AI 改日期不算「顺延」（postponeCount 记的是用户自己往后推）
// 完成、放弃、删除、改标题、新建清单不直接做：进「待你确认」队列，用户在橡果里勾选同意才生效。

import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import type { AppData, List, Priority, Subtask, Task } from "./model";
import { DATA_VERSION, LIST_COLORS, READ_ONLY_MESSAGE } from "./model";
import {
  addList, addSubtask, addTask, aliveSubtasks, aliveTasks, allTags, allWho, appStore, completeTasks,
  deleteTasks, dropSubtask, dropTasks, habitsForToday, isReadOnly, removeSubtask, runBatch, sortTasks, tasksForToday,
  toggleSubtask, updateTask,
} from "./store";
import { describeRepeat } from "./recur";
import { todayYMD } from "./dates";
import { snapshotBackup } from "./persist";

// ---------- 状态：提议队列、最近读写 ----------

export type ProposalOp =
  | "complete" | "drop" | "delete" | "retitle" | "create_list" | "complete_sub" | "drop_sub" | "delete_sub";

export interface ProposalChange {
  op: ProposalOp;
  id?: string;
  subId?: string;
  value?: string;
  /** create_list：建好后把这些任务移进去 */
  ids?: string[];
  reason?: string;
}

export interface Proposal {
  id: string;
  client: string;
  summary: string;
  changes: ProposalChange[];
  status: "待确认" | "已处理" | "已拒绝" | "已过期";
  applied: number[];
  rejected: number[];
  skipped: { index: number; why: string }[];
}

export interface AiLogEntry { at: string; client: string; text: string }

interface AiUiState {
  proposals: Proposal[];
  log: AiLogEntry[];
}

export const aiStore = createStore<AiUiState>(() => ({ proposals: [], log: [] }));
export function useAi<T>(sel: (s: AiUiState) => T): T {
  return useStore(aiStore, sel);
}

function logEntry(client: string, text: string) {
  const at = new Date().toISOString();
  aiStore.setState((s) => ({ log: [{ at, client, text }, ...s.log].slice(0, 20) }));
}

// ---------- 小工具 ----------

const PRIO_LABEL = ["无", "低", "中", "高"] as const;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

function parsePriority(v: unknown): Priority | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === "number" && [0, 1, 2, 3].includes(v)) return v as Priority;
  const i = PRIO_LABEL.indexOf(String(v) as (typeof PRIO_LABEL)[number]);
  if (i >= 0) return i as Priority;
  throw new Error(`优先级只能是 高 / 中 / 低 / 无，收到「${String(v)}」`);
}

function checkDate(v: unknown, field: string): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string" || !YMD.test(v)) throw new Error(`${field} 要写成 YYYY-MM-DD，收到「${String(v)}」`);
  return v;
}

function checkTime(v: unknown, field: string): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string" || !HM.test(v)) throw new Error(`${field} 要写成 HH:mm，收到「${String(v)}」`);
  return v;
}

function strList(v: unknown, field: string): string[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new Error(`${field} 要是文字列表`);
  return (v as string[]).map((x) => x.trim()).filter(Boolean);
}

/** 按 id 或名字（不分大小写）找清单；没有就抛错并列出现有清单名 */
function resolveList(d: AppData, ref: unknown): string | null | undefined {
  if (ref === undefined) return undefined;
  if (ref === null || ref === "" || ref === "收件箱") return null;
  const key = String(ref).trim();
  const hit = d.lists.find((l) => l.id === key) ?? d.lists.find((l) => l.name.trim().toLowerCase() === key.toLowerCase());
  if (hit) return hit.id;
  throw new Error(`没有叫「${key}」的清单。现有清单：${d.lists.map((l) => l.name).join("、") || "（无）"}。要新建清单请用 acorn_propose_changes 的 create_list`);
}

function status(t: Task): string {
  if (t.deletedAt) return "回收站";
  if (t.droppedAt) return "已放弃";
  if (t.done) return "已完成";
  return "待办";
}

function subStatus(s: Subtask): string {
  if (s.deletedAt) return "回收站";
  if (s.droppedAt) return "已放弃";
  if (s.done) return "已完成";
  return "待办";
}

const NOTE_MAX = 500;

/** 给 AI 看的精简任务。**不带图片数据**，只给张数 */
export function brief(d: AppData, t: Task, full = false) {
  const list = t.listId ? d.lists.find((l) => l.id === t.listId) : undefined;
  const notes = t.notes ?? "";
  return {
    id: t.id,
    title: t.title,
    kind: t.kind,
    list: list ? list.name : null,
    listId: t.listId,
    who: t.who,
    tags: t.tags,
    priority: PRIO_LABEL[t.priority ?? 0],
    due: t.due,
    dueTime: t.dueTime,
    repeat: t.repeat ? describeRepeat(t.repeat) : null,
    status: status(t),
    doneAt: t.doneAt,
    droppedAt: t.droppedAt,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    postponeCount: t.postponeCount,
    notes: full || notes.length <= NOTE_MAX ? notes : `${notes.slice(0, NOTE_MAX)}…（已截断，共 ${notes.length} 字，用 acorn_get_task 看全文）`,
    images: (t.images ?? []).length,
    subtasks: aliveSubtasks(t).map((s) => ({
      id: s.id, title: s.title, status: subStatus(s), due: s.due ?? null, dueTime: s.dueTime ?? null,
      priority: s.priority == null ? null : PRIO_LABEL[s.priority],
    })),
  };
}

function findTask(d: AppData, id: unknown): Task {
  const t = d.tasks.find((x) => x.id === id);
  if (!t) throw new Error(`没有 id 为「${String(id)}」的任务`);
  return t;
}

function stamp(client: string): string {
  const n = new Date();
  const p = (x: number) => String(x).padStart(2, "0");
  return `— ${client} · ${p(n.getMonth() + 1)}-${p(n.getDate())} ${p(n.getHours())}:${p(n.getMinutes())}：`;
}

// ---------- 工具清单（Rust 转来的 tools/list 用这一份） ----------

const S = (description: string, properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object", description, properties, required, additionalProperties: false,
});
const str = (description: string) => ({ type: "string", description });
const strOrNull = (description: string) => ({ type: ["string", "null"], description });
const prio = { type: ["string", "integer"], description: "优先级：高 / 中 / 低 / 无（或 3/2/1/0）" };
const strArr = (description: string) => ({ type: "array", items: { type: "string" }, description });

export const TOOLS = [
  {
    name: "acorn_overview",
    description: "账本概况：今天日期、各状态件数、清单（项目）、需求方、标签。动手前先看这个。",
    inputSchema: S("无参数", {}),
  },
  {
    name: "acorn_list_tasks",
    description: "按条件列任务（精简信息，不含图片）。默认只列待办。",
    inputSchema: S("筛选条件，全部可选", {
      status: { type: "string", enum: ["待办", "已完成", "已放弃", "回收站", "全部"], description: "默认 待办" },
      list: str("清单名或 id；「收件箱」= 没有清单的"),
      who: str("需求方"),
      tag: str("标签"),
      dueFrom: str("日期 ≥ YYYY-MM-DD"),
      dueTo: str("日期 ≤ YYYY-MM-DD"),
      hasDue: { type: "boolean", description: "true 只要有日期的，false 只要没日期的" },
      overdue: { type: "boolean", description: "true 只要已逾期的" },
      text: str("在标题、备注、子任务标题里模糊搜"),
      kind: { type: "string", enum: ["task", "habit"] },
      limit: { type: "integer", description: "默认 100，最大 500" },
      offset: { type: "integer", description: "分页起点，默认 0" },
    }),
  },
  {
    name: "acorn_get_task",
    description: "看一件任务的全部信息（备注不截断）。处理完这件事后记得写回：追加备注说明做了什么，做完了提议完成。",
    inputSchema: S("", { id: str("任务 id") }, ["id"]),
  },
  {
    name: "acorn_today",
    description: "今天要做的（含逾期）和今天的习惯。",
    inputSchema: S("无参数", {}),
  },
  {
    name: "acorn_create_tasks",
    description: "新建任务（最多 50 件，一次调用在橡果里算一步、可撤销）。清单必须是已有的。",
    inputSchema: S("", {
      tasks: {
        type: "array", maxItems: 50,
        items: S("一件任务", {
          title: str("标题"), notes: str("备注"), list: strOrNull("清单名或 id；不填或 null = 收件箱"),
          who: strArr("需求方"), tags: strArr("标签"), priority: prio,
          due: strOrNull("日期 YYYY-MM-DD"), dueTime: strOrNull("钟点 HH:mm（需要先有日期）"),
          subtasks: { type: "array", items: S("子任务", { title: str("标题"), due: strOrNull("YYYY-MM-DD"), dueTime: strOrNull("HH:mm") }, ["title"]) },
        }, ["title"]),
      },
    }, ["tasks"]),
  },
  {
    name: "acorn_update_tasks",
    description: "改任务的日期、钟点、优先级、清单、需求方、标签，或在备注末尾追加一段（最多 200 条，一次算一步、可撤销）。不能改标题、不能完成 / 放弃 / 删除——那些用 acorn_propose_changes。",
    inputSchema: S("", {
      updates: {
        type: "array", maxItems: 200,
        items: S("一条改动", {
          id: str("任务 id"), due: strOrNull("日期 YYYY-MM-DD；null = 清掉日期"), dueTime: strOrNull("钟点 HH:mm；null = 清掉"),
          priority: prio, list: strOrNull("清单名或 id；null = 收件箱"), who: strArr("需求方（整体替换）"), tags: strArr("标签（整体替换）"),
          appendNote: str("追加到备注末尾的一段话，会自动署名和时间"),
        }, ["id"]),
      },
    }, ["updates"]),
  },
  {
    name: "acorn_add_subtasks",
    description: "给已有任务加子任务（最多 100 条，一次算一步、可撤销）。",
    inputSchema: S("", {
      items: {
        type: "array", maxItems: 100,
        items: S("一条子任务", { taskId: str("母任务 id"), title: str("标题"), due: strOrNull("YYYY-MM-DD"), dueTime: strOrNull("HH:mm"), priority: prio }, ["taskId", "title"]),
      },
    }, ["items"]),
  },
  {
    name: "acorn_propose_changes",
    description: "提出需要用户确认的改动：完成、放弃、删除（进回收站）、改标题、新建清单（可顺带把任务移进去）、子任务的完成 / 放弃 / 删除。橡果里会弹出一张确认卡片，用户逐条勾选同意后才生效；用 acorn_proposal_status 查结果。",
    inputSchema: S("", {
      summary: str("一句话说明这批改动，显示在确认卡片顶部"),
      changes: {
        type: "array", maxItems: 200,
        items: S("一条改动", {
          op: { type: "string", enum: ["complete", "drop", "delete", "retitle", "create_list", "complete_sub", "drop_sub", "delete_sub"] },
          id: str("任务 id（create_list 不用）"), subId: str("子任务 id（*_sub 用）"),
          value: str("retitle 的新标题；create_list 的清单名"), ids: strArr("create_list：建好后移进去的任务 id"),
          reason: str("为什么这么改，显示给用户看"),
        }, ["op"]),
      },
    }, ["summary", "changes"]),
  },
  {
    name: "acorn_proposal_status",
    description: "查一张确认卡片的处理结果。",
    inputSchema: S("", { proposalId: str("acorn_propose_changes 返回的 id") }, ["proposalId"]),
  },
];

// ---------- 读 ----------

type Args = Record<string, unknown>;

function overview(d: AppData) {
  const tasks = d.tasks;
  const count = (st: string) => tasks.filter((t) => status(t) === st).length;
  const alive = aliveTasks(d);
  return {
    today: todayYMD(),
    dataVersion: d.version ?? DATA_VERSION,
    counts: { 待办: count("待办"), 已完成: count("已完成"), 已放弃: count("已放弃"), 回收站: count("回收站") },
    lists: [...d.lists].sort((a, b) => a.order - b.order).map((l: List) => ({
      id: l.id, name: l.name, 待办数: alive.filter((t) => t.listId === l.id && !t.done && !t.droppedAt).length,
    })),
    inbox: alive.filter((t) => !t.listId && !t.done && !t.droppedAt).length,
    who: allWho(d).map((w) => w.who),
    tags: allTags(d).map((t) => t.tag),
  };
}

function listTasks(d: AppData, a: Args) {
  const st = (a.status as string | undefined) ?? "待办";
  const listRef = a.list as string | undefined;
  const listId = listRef === undefined ? undefined : resolveList(d, listRef);
  const dueFrom = checkDate(a.dueFrom, "dueFrom");
  const dueTo = checkDate(a.dueTo, "dueTo");
  const text = typeof a.text === "string" ? a.text.trim().toLowerCase() : "";
  const today = todayYMD();
  const limit = Math.max(1, Math.min(500, Number(a.limit ?? 100) || 100));
  const offset = Math.max(0, Number(a.offset ?? 0) || 0);
  let rows = d.tasks.filter((t) => (st === "全部" ? true : status(t) === st));
  if (listId !== undefined) rows = rows.filter((t) => t.listId === listId);
  if (typeof a.who === "string") rows = rows.filter((t) => t.who.includes(a.who as string));
  if (typeof a.tag === "string") rows = rows.filter((t) => t.tags.includes(a.tag as string));
  if (dueFrom) rows = rows.filter((t) => !!t.due && t.due >= dueFrom);
  if (dueTo) rows = rows.filter((t) => !!t.due && t.due <= dueTo);
  if (a.hasDue === true) rows = rows.filter((t) => !!t.due);
  if (a.hasDue === false) rows = rows.filter((t) => !t.due);
  if (a.overdue === true) rows = rows.filter((t) => !!t.due && t.due < today && !t.done && !t.droppedAt);
  if (a.kind === "task" || a.kind === "habit") rows = rows.filter((t) => t.kind === a.kind);
  if (text) rows = rows.filter((t) =>
    t.title.toLowerCase().includes(text) || (t.notes ?? "").toLowerCase().includes(text)
    || t.subtasks.some((s) => s.title.toLowerCase().includes(text)));
  const sorted = sortTasks(rows, "time");
  return { total: sorted.length, offset, tasks: sorted.slice(offset, offset + limit).map((t) => brief(d, t)) };
}

function today(d: AppData) {
  const { overdue, todays } = tasksForToday(d);
  const row = (r: { task: Task; sub: Subtask | null }) => ({
    task: brief(d, r.task), sub: r.sub ? { id: r.sub.id, title: r.sub.title } : null,
  });
  return {
    today: todayYMD(),
    overdue: overdue.map(row),
    todays: todays.map(row),
    habits: habitsForToday(d).map((t) => ({ id: t.id, title: t.title, repeat: t.repeat ? describeRepeat(t.repeat) : null, checkedToday: t.checkIns.includes(todayYMD()) })),
  };
}

// ---------- 写 ----------

let snapshotted = false;
/** 测试用：重置「本次启动是否已存过快照」 */
export function _resetAiSnapshot() { snapshotted = false; }

async function beforeWrite() {
  if (isReadOnly()) throw new Error(READ_ONLY_MESSAGE);
  if (snapshotted) return;
  try {
    await snapshotBackup("pre-ai");
  } catch (e) {
    throw new Error(`写入前没能存下账本快照，为安全起见这次不写：${e instanceof Error ? e.message : String(e)}`);
  }
  snapshotted = true;
  if (isReadOnly()) throw new Error(READ_ONLY_MESSAGE);
}

function plural(n: number, unit: string) { return `${n} ${unit}`; }

async function createTasks(a: Args, client: string) {
  const items = a.tasks;
  if (!Array.isArray(items) || items.length === 0) throw new Error("tasks 不能为空");
  if (items.length > 50) throw new Error("一次最多 50 件");
  const d = appStore.getState().data;
  const errors: string[] = [];
  const plans = items.map((raw, i) => {
    try {
      const x = raw as Args;
      const title = typeof x.title === "string" ? x.title.trim() : "";
      if (!title) throw new Error("标题不能为空");
      const due = checkDate(x.due, "due") ?? null;
      const dueTime = checkTime(x.dueTime, "dueTime") ?? null;
      if (dueTime && !due) throw new Error("有钟点就要有日期");
      const subs = Array.isArray(x.subtasks) ? (x.subtasks as Args[]).map((s, j) => {
        const st = typeof s.title === "string" ? s.title.trim() : "";
        if (!st) throw new Error(`第 ${j + 1} 条子任务没有标题`);
        return { title: st, due: checkDate(s.due, "子任务 due") ?? null, dueTime: checkTime(s.dueTime, "子任务 dueTime") ?? null };
      }) : [];
      return {
        title, notes: typeof x.notes === "string" ? x.notes : undefined, listId: resolveList(d, x.list) ?? null,
        who: strList(x.who, "who"), tags: strList(x.tags, "tags"), priority: parsePriority(x.priority), due, dueTime, subs,
      };
    } catch (e) {
      errors.push(`第 ${i + 1} 件：${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  });
  if (errors.length) throw new Error(`整批没有写入。\n${errors.join("\n")}`);
  await beforeWrite();
  const ids: string[] = [];
  runBatch(`${client} 新建了 ${plural(items.length, "件任务")}`, () => {
    for (const p of plans) {
      if (!p) continue;
      const id = addTask({ title: p.title, notes: p.notes, listId: p.listId, who: p.who, tags: p.tags, priority: p.priority, due: p.due, dueTime: p.dueTime });
      for (const s of p.subs) addSubtask(id, s.title, { due: s.due, dueTime: s.dueTime });
      ids.push(id);
    }
  });
  logEntry(client, `新建了 ${items.length} 件任务`);
  return { created: ids.map((id) => brief(appStore.getState().data, findTask(appStore.getState().data, id))) };
}

async function updateTasks(a: Args, client: string) {
  const items = a.updates;
  if (!Array.isArray(items) || items.length === 0) throw new Error("updates 不能为空");
  if (items.length > 200) throw new Error("一次最多 200 条");
  const d = appStore.getState().data;
  const errors: string[] = [];
  const plans = items.map((raw, i) => {
    try {
      const x = raw as Args;
      const t = findTask(d, x.id);
      if (status(t) !== "待办") throw new Error(`「${t.title}」是${status(t)}的，不能改`);
      for (const k of Object.keys(x)) {
        if (!["id", "due", "dueTime", "priority", "list", "who", "tags", "appendNote"].includes(k)) throw new Error(`不能改「${k}」`);
      }
      const patch: Partial<Task> = {};
      const due = checkDate(x.due, "due");
      const dueTime = checkTime(x.dueTime, "dueTime");
      if (due !== undefined) patch.due = due;
      if (dueTime !== undefined) {
        if (dueTime && !(due ?? t.due)) throw new Error("有钟点就要有日期");
        patch.dueTime = dueTime;
      }
      const pr = parsePriority(x.priority);
      if (pr !== undefined) patch.priority = pr;
      const listId = resolveList(d, x.list);
      if (listId !== undefined) patch.listId = listId;
      const who = strList(x.who, "who");
      if (who) patch.who = who;
      const tags = strList(x.tags, "tags");
      if (tags) patch.tags = tags;
      if (typeof x.appendNote === "string" && x.appendNote.trim()) {
        const base = (t.notes ?? "").trimEnd();
        patch.notes = `${base}${base ? "\n" : ""}${stamp(client)}${x.appendNote.trim()}`;
      }
      if (Object.keys(patch).length === 0) throw new Error("没有要改的内容");
      return { id: t.id, patch };
    } catch (e) {
      errors.push(`第 ${i + 1} 条：${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  });
  if (errors.length) throw new Error(`整批没有写入。\n${errors.join("\n")}`);
  await beforeWrite();
  runBatch(`${client} 修改了 ${plural(items.length, "件任务")}`, () => {
    for (const p of plans) if (p) updateTask(p.id, p.patch, { noPostponeCount: true, coalesceKey: `ai:${p.id}` });
  });
  logEntry(client, `修改了 ${items.length} 件任务`);
  const after = appStore.getState().data;
  return { updated: plans.map((p) => p && brief(after, findTask(after, p.id))) };
}

async function addSubtasks(a: Args, client: string) {
  const items = a.items;
  if (!Array.isArray(items) || items.length === 0) throw new Error("items 不能为空");
  if (items.length > 100) throw new Error("一次最多 100 条");
  const d = appStore.getState().data;
  const errors: string[] = [];
  const plans = items.map((raw, i) => {
    try {
      const x = raw as Args;
      const t = findTask(d, x.taskId);
      if (status(t) !== "待办") throw new Error(`「${t.title}」是${status(t)}的，不能加子任务`);
      if (t.kind === "habit") throw new Error("习惯不能加子任务");
      const title = typeof x.title === "string" ? x.title.trim() : "";
      if (!title) throw new Error("标题不能为空");
      const priority = parsePriority(x.priority);
      return { taskId: t.id, title, due: checkDate(x.due, "due") ?? null, dueTime: checkTime(x.dueTime, "dueTime") ?? null, priority: priority === undefined ? null : priority };
    } catch (e) {
      errors.push(`第 ${i + 1} 条：${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  });
  if (errors.length) throw new Error(`整批没有写入。\n${errors.join("\n")}`);
  await beforeWrite();
  runBatch(`${client} 加了 ${plural(items.length, "条子任务")}`, () => {
    for (const p of plans) if (p) addSubtask(p.taskId, p.title, { due: p.due, dueTime: p.dueTime, priority: p.priority });
  });
  logEntry(client, `加了 ${items.length} 条子任务`);
  return { added: items.length };
}

// ---------- 需用户确认 ----------

const OP_LABEL: Record<ProposalOp, string> = {
  complete: "完成", drop: "放弃", delete: "删除", retitle: "改标题", create_list: "新建清单",
  complete_sub: "完成子任务", drop_sub: "放弃子任务", delete_sub: "删除子任务",
};
export function opLabel(op: ProposalOp) { return OP_LABEL[op]; }

function proposeChanges(a: Args, client: string) {
  const summary = typeof a.summary === "string" && a.summary.trim() ? a.summary.trim() : "整理任务";
  const raw = a.changes;
  if (!Array.isArray(raw) || raw.length === 0) throw new Error("changes 不能为空");
  if (raw.length > 200) throw new Error("一次最多 200 条");
  const d = appStore.getState().data;
  const errors: string[] = [];
  const changes: ProposalChange[] = raw.map((r, i) => {
    const x = r as Args;
    const op = x.op as ProposalOp;
    try {
      if (!(op in OP_LABEL)) throw new Error(`不认识的操作「${String(x.op)}」`);
      const c: ProposalChange = { op, reason: typeof x.reason === "string" ? x.reason : undefined };
      if (op === "create_list") {
        const name = typeof x.value === "string" ? x.value.trim() : "";
        if (!name) throw new Error("create_list 要给清单名（value）");
        if (d.lists.some((l) => l.name.trim().toLowerCase() === name.toLowerCase())) throw new Error(`已经有叫「${name}」的清单`);
        c.value = name;
        const ids = strList(x.ids, "ids") ?? [];
        ids.forEach((id) => findTask(d, id));
        c.ids = ids;
        return c;
      }
      const t = findTask(d, x.id);
      c.id = t.id;
      if (op === "retitle") {
        const v = typeof x.value === "string" ? x.value.trim() : "";
        if (!v) throw new Error("retitle 要给新标题（value）");
        c.value = v;
      }
      if (op.endsWith("_sub")) {
        const s = t.subtasks.find((y) => y.id === x.subId);
        if (!s) throw new Error(`「${t.title}」下没有 id 为「${String(x.subId)}」的子任务`);
        c.subId = s.id;
      }
      return c;
    } catch (e) {
      errors.push(`第 ${i + 1} 条：${e instanceof Error ? e.message : String(e)}`);
      return { op: "complete" } as ProposalChange;
    }
  });
  if (errors.length) throw new Error(`没有提交。\n${errors.join("\n")}`);
  const p: Proposal = {
    id: `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`,
    client, summary, changes, status: "待确认", applied: [], rejected: [], skipped: [],
  };
  aiStore.setState((s) => ({ proposals: [...s.proposals, p] }));
  logEntry(client, `提出了 ${changes.length} 处修改，等你确认`);
  return { proposalId: p.id, status: p.status, note: "已在橡果里弹出确认卡片，等用户处理；用 acorn_proposal_status 查结果" };
}

/** 一条提议现在能不能做：任务还在、状态没被用户改掉 */
function stillValid(d: AppData, c: ProposalChange): string | null {
  if (c.op === "create_list") {
    return d.lists.some((l) => l.name.trim().toLowerCase() === (c.value ?? "").toLowerCase()) ? "同名清单已经有了" : null;
  }
  const t = d.tasks.find((x) => x.id === c.id);
  if (!t) return "任务已经不在了";
  if (t.deletedAt) return "任务已在回收站";
  if (c.op.endsWith("_sub")) {
    const s = t.subtasks.find((y) => y.id === c.subId);
    if (!s || s.deletedAt) return "子任务已经不在了";
    if (c.op === "complete_sub" && s.done) return "子任务已经完成了";
    return null;
  }
  if (c.op === "complete" && t.done) return "已经完成了";
  if (c.op === "complete" && t.kind === "habit") return "习惯不能完成";
  if (c.op === "drop" && t.droppedAt) return "已经放弃了";
  return null;
}

/** 用户点「同意所选」。picked = 同意的序号 */
export function applyProposal(id: string, picked: number[]) {
  const p = aiStore.getState().proposals.find((x) => x.id === id);
  if (!p || p.status !== "待确认") return;
  const d = appStore.getState().data;
  const applied: number[] = [];
  const skipped: { index: number; why: string }[] = [];
  const rejected = p.changes.map((_, i) => i).filter((i) => !picked.includes(i));
  const todo = picked.filter((i) => {
    const why = stillValid(d, p.changes[i]);
    if (why) skipped.push({ index: i, why });
    return !why;
  });
  if (todo.length) {
    runBatch(`${p.client} 修改了 ${todo.length} 处`, () => {
      for (const i of todo) {
        const c = p.changes[i];
        switch (c.op) {
          case "complete": completeTasks([c.id!]); break;
          case "drop": dropTasks([c.id!]); break;
          case "delete": deleteTasks([c.id!]); break;
          case "retitle": updateTask(c.id!, { title: c.value! }, { coalesceKey: `ai:${c.id}` }); break;
          case "create_list": {
            const used = new Set(appStore.getState().data.lists.map((l) => l.color));
            const color = LIST_COLORS.find((x) => !used.has(x)) ?? LIST_COLORS[0];
            const listId = addList(c.value!, color);
            for (const tid of c.ids ?? []) updateTask(tid, { listId }, { coalesceKey: `ai:${tid}` });
            break;
          }
          case "complete_sub": toggleSubtask(c.id!, c.subId!); break;
          case "drop_sub": dropSubtask(c.id!, c.subId!, true); break;
          case "delete_sub": removeSubtask(c.id!, c.subId!); break;
        }
        applied.push(i);
      }
    });
  }
  aiStore.setState((s) => ({
    proposals: s.proposals.map((x) => (x.id === id ? { ...x, status: "已处理" as const, applied, rejected, skipped } : x)),
  }));
  logEntry(p.client, `你同意了 ${applied.length} 处修改${rejected.length ? `，拒绝 ${rejected.length} 处` : ""}`);
}

export function rejectProposal(id: string) {
  const p = aiStore.getState().proposals.find((x) => x.id === id);
  if (!p || p.status !== "待确认") return;
  aiStore.setState((s) => ({
    proposals: s.proposals.map((x) => (x.id === id ? { ...x, status: "已拒绝" as const, rejected: x.changes.map((_, i) => i) } : x)),
  }));
  logEntry(p.client, "你拒绝了这批修改");
}

function proposalStatus(a: Args) {
  const p = aiStore.getState().proposals.find((x) => x.id === a.proposalId);
  if (!p) return { status: "已过期", note: "橡果重启过，未处理的确认卡片已作废" };
  return { status: p.status, applied: p.applied, rejected: p.rejected, skipped: p.skipped };
}

// ---------- 分派 ----------

const READ_ONLY = new Set(["acorn_overview", "acorn_list_tasks", "acorn_get_task", "acorn_today", "acorn_proposal_status"]);

/** 执行一个工具。返回 {data} 或 {error}（人话）。导出给测试直接调 */
export async function runTool(tool: string, args: Args = {}, client = "AI"): Promise<{ data?: unknown; error?: string }> {
  try {
    if (tool === "__list") return { data: TOOLS };
    const st = appStore.getState();
    if (!st.loaded) return { error: "橡果还在加载，请稍后再试" };
    if (isReadOnly(st)) return { error: READ_ONLY_MESSAGE };
    if (st.wiped || st.rescue) return { error: "这台电脑上的账本现在不可用（已清空或正在找回数据）" };
    const d = st.data;
    switch (tool) {
      case "acorn_overview": return { data: overview(d) };
      case "acorn_list_tasks": return { data: listTasks(d, args) };
      case "acorn_get_task": return { data: brief(d, findTask(d, args.id), true) };
      case "acorn_today": return { data: today(d) };
      case "acorn_create_tasks": return { data: await createTasks(args, client) };
      case "acorn_update_tasks": return { data: await updateTasks(args, client) };
      case "acorn_add_subtasks": return { data: await addSubtasks(args, client) };
      case "acorn_propose_changes": return { data: proposeChanges(args, client) };
      case "acorn_proposal_status": return { data: proposalStatus(args) };
      default: return { error: `没有叫「${tool}」的工具` };
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  } finally {
    if (READ_ONLY.has(tool) && tool !== "acorn_proposal_status") {
      const map: Record<string, string> = { acorn_overview: "读取了账本概况", acorn_list_tasks: "读取了任务列表", acorn_get_task: "读取了一件任务", acorn_today: "读取了今天的任务" };
      logEntry(client, map[tool]);
    }
  }
}

// ---------- 接上 Rust ----------

let started = false;
/** 桌面 App 启动、账本加载完后调一次 */
export async function initAiBridge() {
  if (started) return;
  started = true;
  const { listen } = await import("@tauri-apps/api/event");
  const { invoke } = await import("@tauri-apps/api/core");
  await listen<{ reqId: number; tool: string; args: Args; client: string }>("ai:request", async (e) => {
    const { reqId, tool, args, client } = e.payload;
    const result = await runTool(tool, args ?? {}, client || "AI");
    await invoke("ai_respond", { reqId, result }).catch(() => {});
  });
}
