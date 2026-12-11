// 2.0 本机 AI 读写的执行层（C5 spec §2.5）：Rust ai_access.rs 把 tools/list、tools/call 转成 "ai:request"，
// 这里用 aiTools9 在账本上执行，再 invoke("ai_respond") 回去。Rust 那层（端口、开关、密钥、stdio 桥）不变。
//
//   · 每次 AI 调用在橡果里只算一步，底部提示「Claude 改了 3 件任务 · 撤销」
//   · 第一次写入前先给账本留一份 pre-ai 备份，留不成就拒写
//   · 完成 / 放弃 / 删除 / 改标题 / 新建项目只生成提议，进「需要处理」，等你批准
//   · 读写都记一笔（设置 → AI 读写 → 最近改动）
import { createStore } from "zustand/vanilla";
import { runTool9 } from "../../core/v9/aiTools9";
import type { AppData9 } from "../../core/v9/model9";
import type { createStore9 } from "../store9";

type Store = ReturnType<typeof createStore9>;
type Args = Record<string, unknown>;

const s = (description: string) => ({ type: "string", description });
const obj = (description: string, properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: "object", description, properties, ...(required.length ? { required } : {}), additionalProperties: true });
const repeat = { type: ["object", "null"], description: "重复：{kind:'daily',every:n} / {kind:'weekly',days:[0-6]} / {kind:'monthly',day:1-31} / {kind:'workday'} / {kind:'weeklyTimes',times:1-7}；null 清除" };
const fields = {
  scheduledOn: s("安排在哪天 YYYY-MM-DD（日程）；null 清除"),
  scheduledTime: s("几点 HH:mm"),
  duration: { type: ["integer", "null"], description: "时长（分钟）" },
  due: s("截止日 YYYY-MM-DD；null 清除"),
  priority: { type: ["integer", "null"], enum: [0, 1, 2, 3, null], description: "0 无 · 1 低 · 2 中 · 3 高" },
  owner: s("负责人（人员名或 id）"),
  reviewer: s("验收人（人员名或 id）"),
  requester: { type: ["array", "null"], items: { type: "string" }, description: "提出人（人员名或 id，也可以是工程如 98、11）；没有的名字会自动新建；整组替换，null 清除" },
  tags: { type: ["array", "null"], items: { type: "string" }, description: "标签（可多个，如 法律、金融、产品）；整组替换，null 清除" },
  sequential: { type: ["boolean", "null"], description: "子任务按顺序做" },
  reminder: s("提醒"),
  section: s("子任务分组名（如「第3讲」）；同一母任务下同名的归一组；null 清除"),
  planRank: { type: ["number", "null"], description: "手动排序：同一层里数字小的排前面；null 清除" },
  repeat,
};
const projectPatch = { type: "object", description: "项目属性，只写要改的；null 清除该项", properties: {
  code: s("编号（如 03）"), color: s("颜色（项目色名或 #RRGGBB）"), order: { type: "number", description: "项目顺序，小的在前" },
  workspace: { type: ["object", "null"], description: "工作区", properties: {
    folder: s("绑定的文件夹（建议绝对路径；list_tasks 的 workspace 按这个文字筛）"),
    ai: { type: ["array", "string", "null"], items: { type: "string" }, description: "开放给哪些 AI（人员名或 id）；\"all\" 全部；null = 不限" },
  } },
}, additionalProperties: false };

export const TOOLS_9 = [
  { name: "acorn_overview", description: "账本概况：今天日期、项目、人员、已用标签、各状态件数。动手前先看这个。", inputSchema: obj("无参数", {}) },
  { name: "acorn_list_tasks", description: "按条件列任务（精简信息）。默认只列没做完的。", inputSchema: obj("筛选条件，全部可选", {
    status: s("待办（默认）/ todo / doing / review / waiting / 已完成 / 已放弃 / 回收站 / 全部"),
    project: s("项目名、编号或 id；「随手记」= 没有项目的"),
    parentId: s("只列这件任务下面的子任务"),
    owner: s("负责人"), reviewer: s("验收人"),
    kind: s("task 或 habit"),
    hasDue: { type: "boolean" }, overdue: { type: "boolean", description: "只要已过截止日的" },
    dueFrom: s("截止日 ≥ YYYY-MM-DD"), dueTo: s("截止日 ≤ YYYY-MM-DD"),
    text: s("在标题和动态里模糊搜"),
    tag: s("只列挂了这个标签的"),
    workspace: { type: ["boolean", "string"], description: "true = 只看开放给你的项目；文字 = 只看绑定这个文件夹的项目" },
    limit: { type: "integer", description: "默认 30，最多 500" }, offset: { type: "integer" },
  }) },
  { name: "acorn_get_task", description: "一件任务的详情：添加日期、提出人、子任务、前置任务、最近 20 条动态。", inputSchema: obj("任务", { id: s("任务 id") }, ["id"]) },
  { name: "acorn_today", description: "今天的日程、过了截止日没做完的、习惯。", inputSchema: obj("无参数", {}) },
  { name: "acorn_create_tasks", description: "新建任务（一次最多 50 件，整批先校验）。不写项目和日期就进随手记。结果里有每件新任务的 id；给某件写了 ref 的，结果的 refs 会列出 ref → id。", inputSchema: obj("新建", {
    tasks: { type: "array", items: obj("一件", {
      title: s("标题"), project: s("项目"), ref: s("本批内的临时代号；后面的任务可以把它填进 parentId / afterId，用来一次建好母子或前后链"),
      parentId: s("母任务 id（或本批前面的 ref）"), afterId: s("在这件之后（前置任务 id，或本批前面的 ref）"), notes: s("写进动态的来由"), ...fields,
    }, ["title"]) },
  }, ["tasks"]) },
  { name: "acorn_update_tasks", description: "改日期 / 优先级 / 负责人 / 提出人 / 标签 / 项目 / 母任务 / 前置任务 / 重复 / 子任务分组 / 手动排序，或追加一条动态。一次最多 500 件。标题、完成、放弃、删除要用 acorn_propose_changes。", inputSchema: obj("修改", {
    updates: { type: "array", items: obj("一件", {
      id: s("任务 id"), project: s("移到项目"), parent: s("移到母任务下；null 移出"),
      after: { type: ["array", "null"], items: { type: "string" }, description: "前置任务 id 列表（整组替换）" },
      appendNote: s("追加一条动态"), ...fields,
    }, ["id"]) },
  }, ["updates"]) },
  { name: "acorn_add_comment", description: "在任务动态里写一条评论或进展（进展可带步骤清单）。做完事写回就用这个。", inputSchema: obj("动态", {
    taskId: s("任务 id"), text: s("内容"), kind: s("comment（默认）或 progress"),
    steps: { type: "array", items: obj("步骤", { text: s("步骤"), done: { type: "boolean" } }, ["text", "done"]) },
  }, ["taskId", "text"]) },
  { name: "acorn_submit_for_review", description: "把有验收人的任务提交验收。", inputSchema: obj("提交", { taskId: s("任务 id") }, ["taskId"]) },
  { name: "acorn_propose_changes", description: "完成、放弃、删除、改标题；新建项目、项目改名、归档项目、改项目属性（编号 / 颜色 / 顺序 / 绑定文件夹 / 开放给哪些 AI）：生成一份提议，用户在橡果里批准后才生效。", inputSchema: obj("提议", {
    summary: s("一句话说明这批修改"),
    changes: { type: "array", items: obj("一条", {
      op: s("complete / drop / delete / retitle（任务）；create_project / rename_project / archive_project / update_project（项目）"),
      id: s("任务 id；项目类操作填项目 id、编号或名字（create_project 不用）"),
      value: s("新标题或新项目名"), ids: { type: "array", items: { type: "string" }, description: "新建项目时一起移进去的任务（子任务会自动从母任务下移出）" },
      project: projectPatch,
      reason: s("理由"),
    }, ["op"]) },
  }, ["changes"]) },
  { name: "acorn_proposal_status", description: "查一份提议处理了没有。", inputSchema: obj("提议", { proposalId: s("提议 id") }, ["proposalId"]) },
];

const READS: Record<string, string> = {
  acorn_overview: "读取了账本概况", acorn_list_tasks: "读取了任务列表", acorn_get_task: "读取了一件任务", acorn_today: "读取了今天的任务",
};

export interface AiLog9 { at: string; client: string; text: string }
export const aiLog9 = createStore<{ log: AiLog9[]; lastClient?: string; lastAt?: string }>(() => ({ log: [] }));
function record(client: string, text: string, at: string) {
  aiLog9.setState(state => ({ log: [{ at, client, text }, ...state.log].slice(0, 50), lastClient: client, lastAt: at }));
}

/** Rust 报来的客户端名 → 账本里的人员 id（Claude / Codex 是内置人员；别的 AI 用 ai:名字） */
export function personFor(client: string, data: AppData9) {
  const name = client.trim() || "AI";
  return data.people.find(p => p.kind === "ai" && p.name.toLowerCase() === name.toLowerCase())?.id ?? "ai:" + name.toLowerCase();
}

export interface Ai9Deps {
  store: Store;
  snapshot(): Promise<unknown>;
  now?: () => Date;
}

export function createAiRunner9(deps: Ai9Deps) {
  let snapshotted = false;
  const now = deps.now ?? (() => new Date());
  return async function run(tool: string, args: Args = {}, client = "AI"): Promise<{ data?: unknown; error?: string }> {
    if (tool === "__list") return { data: TOOLS_9 };
    const at = now().toISOString();
    const state = deps.store.getState();
    const by = personFor(client, state.data);
    const out = runTool9(state.data, tool, args, { now: at, by });
    const error = (out.result as { error?: unknown }).error;
    if (typeof error === "string") return { error };
    if (READS[tool]) record(client, READS[tool], at);
    if (out.data && out.data !== state.data) {
      if (!snapshotted) {
        try {
          await deps.snapshot();
          snapshotted = true;
        } catch {
          return { error: "改动前没能给账本留备份，这次没有写入" };
        }
      }
      const next = out.data;
      const changed = Array.isArray((out.result as { tasks?: unknown[] }).tasks) ? (out.result as { tasks: unknown[] }).tasks.length : 0;
      const text = out.proposal ? `${client} 提交了 ${out.proposal.changes.length} 处修改，等你确认`
        : changed ? `${client} 改了 ${changed} 件任务` : `${client} 改了账本`;
      // 拿最新的账本再执行一次：等备份的那一下里用户可能又改了
      const fresh = deps.store.getState().data === state.data ? next : runTool9(deps.store.getState().data, tool, args, { now: at, by }).data;
      if (!fresh) return { error: "账本刚刚变了，请重试" };
      deps.store.getState().change(() => fresh, out.proposal ? undefined : text);
      if (out.proposal) deps.store.getState().notify(text);
      record(client, text, at);
    }
    return { data: out.result };
  };
}

let started = false;
/** 桌面 App 账本就绪后调一次 */
export async function initAiBridge9(deps: Ai9Deps) {
  if (started) return;
  started = true;
  const run = createAiRunner9(deps);
  const { listen } = await import("@tauri-apps/api/event");
  const { invoke } = await import("@tauri-apps/api/core");
  await listen<{ reqId: number; tool: string; args: Args; client: string }>("ai:request", async e => {
    const { reqId, tool, args, client } = e.payload;
    const result = await run(tool, args ?? {}, client || "AI");
    await invoke("ai_respond", { reqId, result }).catch(() => {});
  });
}
