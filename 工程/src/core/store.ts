// 应用状态中枢（zustand）。所有数据变更必须经 mutate() —— 它负责撤销快照与延迟落盘。
// UI 层只调用这里导出的动作，不直接改 data。

import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import type { AppData, List, Priority, RepeatRule, Settings, Subtask, Task, TaskImage, TaskKind } from "./model";
import { defaultData, newId, newTask, normalizeWho, READ_ONLY_FROM, READ_ONLY_MESSAGE } from "./model";
import type { ReadOnlyBook } from "./transfer";
import { bury } from "./merge";
import { doneOn, isDueOn, sortHabitsForDay, toggleCheck, DEFAULT_HABIT_REPEAT } from "./habits";
import { addDays, cmpYMD, formatShort, nowLocalDT, todayYMD, toLocalDT, toYMD } from "./dates";
import { firstOccurrence, nextOccurrence } from "./recur";
import { taskDue, taskTime } from "./taskDue";
import { compareCompletedAt } from "./completionOrder";
import { comparePendingSchedule, pendingTimeKey as dueSortKey } from "./pendingOrder";
import * as persist from "./persist";
// 只用它一个 loadSession（读令牌在不在，不发网络请求）。cloud 不回头依赖 store，没有环
import * as cloud from "./cloud";
import { isMobile } from "./platform";
import { imageListUpdateError, taskImages } from "./taskImages";
import { bulkDeleteImages, bulkSetImageSync, finalizeImageMutation, listLedgerImages } from "./imageLibrary";
import { cleanupImagesForActiveAccount } from "./imageRetention";

// 视图 id。2026-08-28 改名对照：all→plan（原「全部」现在叫「计划」）、logbook→done（原「日志」现在叫「已完成」）；
// 原来独立的 upcoming（按天排的计划）撤掉，四象限并进 plan 成了它的一个视图切换。
// 2026-09-03：手机上四象限重新独立成一页（"quadrant"）——手机屏上「列表 / 四象限」
// 两个 tab 挤在顶栏里既难点又看不出是两种东西。桌面不变：那儿 "quadrant" 就等于 "plan"，
// 四象限仍是计划里的一个 tab
export type ViewId =
  | "inbox" | "today" | "plan" | "quadrant" | "done" | "habits"
  | "calendar" | "focus" | "stats" | "settings"
  | "list" | "who" | "tag" | "trash";

/** 打开橡果先落在哪一页。**两端分开**（2026-09）：桌面侧栏第一项改成了「计划」，
 *  打开就该是它；手机的定位是「口袋里的今天」，底部导航也还没重排，仍然先进今天。
 *  ViewId 一直是 "today"，界面上改叫「今日任务」，这里不用跟着改 */
export function startView(mobile: boolean): ViewId {
  return mobile ? "today" : "plan";
}

export interface UIState {
  view: ViewId;
  /** view==='list' 时生效 */
  listId: string | null;
  /** view==='who' 时生效 */
  who: string | null;
  /** view==='tag' 时生效 */
  tag: string | null;
  expandedId: string | null;
  selectedIds: string[];
  searchOpen: boolean;
  paletteOpen: boolean;
  /** 侧栏版本号点开的那份更新日志 */
  changelogOpen: boolean;
  /** 居中的「记一条」弹窗（v1.11.2 起替掉了侧栏那个「随手记」视图）。
   *  侧栏那颗「＋ 记一条」、Ctrl+1、命令面板都开的是它 */
  quickAddOpen: boolean;
  toast: { msg: string; undoable: boolean; key: number } | null;
  /** 自定义右键菜单：null = 关闭。sub 非空 = 右键落在子任务行上，菜单应收窄为子任务语义。
   *  whole = 右键的是**代表整件事的那一行**（收起的链头，显示 +N 的那种）：
   *  菜单作用于母任务，标题写「整件事 · 名字」，免得以为改的是露出来的那一条子任务 */
  ctxMenu: { x: number; y: number; ids: string[]; sub?: { taskId: string; subId: string } | null; whole?: boolean } | null;
  /** 子任务链默认收起还是摊开（今天 / 计划两个视图）。收起 = 一件事只占一行「下一步」，
   *  行尾标 +N 表示后面还有几条 */
  foldAll: boolean;
  /** 跟默认相反的那几件事（点了单条的小三角）。切换总开关时清空 */
  foldExcept: string[];
}

const FOLD_KEY = "acorn-fold";

function loadFold(): { foldAll: boolean; foldExcept: string[] } {
  try {
    const raw = localStorage.getItem(FOLD_KEY);
    if (!raw) return { foldAll: false, foldExcept: [] };
    const v = JSON.parse(raw) as { foldAll?: boolean; foldExcept?: string[] };
    return { foldAll: !!v.foldAll, foldExcept: Array.isArray(v.foldExcept) ? v.foldExcept : [] };
  } catch {
    return { foldAll: false, foldExcept: [] };
  }
}

function saveFold(foldAll: boolean, foldExcept: string[]) {
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify({ foldAll, foldExcept }));
  } catch {
    /* 存不了就只这次会话记得，不影响用 */
  }
}

export interface FocusState {
  taskId: string | null;
  running: boolean;
  /** epoch ms；running 时有效 */
  endsAt: number | null;
  totalMinutes: number;
}

interface AppState {
  data: AppData;
  loaded: boolean;
  loadError: string | null;
  /** 新格式原件只供查看和导出，和旧版可编辑数据分开保存。 */
  dataFromNewer: { schema: number; book?: ReadOnlyBook } | null;
  /** 当前数据是空的，但别处找到了有内容的数据文件夹——由用户拍板要不要用（null = 没这回事） */
  rescue: persist.DataCandidate[] | null;
  /** **盘上根本没有账本文件**（不是「读出来是 0 件事」，是 data.json 压根不存在）。
   *
   *  开机自动取回云端那份（syncCtl.initSync）拿它当第一道闸门，所以这两件事必须分得清清楚楚：
   *  「读出来是 0 件事」有可能是用户自己把事全做完删光了，那份空账本是他的真实意愿，
   *  拿云端去盖它就是擅自改用户的数据；而「文件不存在」只可能是新机器、刚清空过、
   *  或者指针指到了一个空文件夹——本机这边没有任何值得保留的东西。 */
  noDataFile: boolean;
  /** 本机数据已经被清空（登出时的隐私路径）。置上之后一律不再落盘——
   *  防抖写入、提醒消费的 requestSave、快速添加窗任何一条都能在删完之后再写一份回来 */
  wiped: boolean;
  /** **写盘失败，已经停手**（null = 没这回事）。一条写不进去就停，不是「说一声接着写」。
   *
   *  为什么非停不可（本体那台机器就是这么用的）：数据文件夹在一块随身盘上，盘还没挂上
   *  就打开了橡果——Rust 侧「盘符不在」跟「文件还没建」同样返回 NotFound，于是界面上
   *  是一本空账本。这时候只要有任何一次写盘成功（盘插回来的那一刻起就成功了），
   *  那本空账本就会盖在真账本上，旧的 data.json 被改名再删掉，当天的备份也因为开机时
   *  文件不存在而根本没生成——真账本就没了。
   *
   *  所以：写失败 → 置上它 → doSave 一律拒绝 → 界面挂一条**不会自己消失**的提示条。
   *  只有一次成功的保存（用户点「重试」）才清得掉。 */
  saveError: string | null;
  /** 网页版查到服务器上换了新版（null = 没这回事）。
   *
   *  **为什么放进 store**：屏幕底下「那一条」只有一个位置（.toast 全是 fixed 在同一处），
   *  而想说话的不止一处——撤销、「有新版了」、手机上「把橡果放到桌面」。
   *  各自存各自的 state 就谁也看不见谁，两条一起出现时叠成一团、按钮压按钮。
   *  摆在这儿，谁都问得到现在轮到谁说话：撤销 > 有新版了 > 放到桌面。
   *
   *  摆在顶层而不是 ui 里：ui 是一整个对象，各处测试都按完整字面量造它，
   *  往里加字段等于逼着一堆不相干的文件跟着改一行，而这一条跟 ui 的别的字段没有关系。 */
  webNewVersion: string | null;
  ui: UIState;
  focus: FocusState;
  undoDepth: number;
}

/** 撤销栈上限（v1.9.0 从 50 降到 10）。降得动是因为下面那条合并规则：
 *  连着打字不再一个字一张快照，10 张能撤回去的事反而比原来 50 张多 */
const UNDO_CAP = 10;
/** 连续输入的合并窗口：**停手** 800 毫秒才落一张新快照，每敲一个字重新计时。
 *  不是「从第一个字算起的固定 800ms」——那样打得慢的人照样一句话攒出十几张。
 *  注意：这只动撤销栈。**逐键落库一个字都没少**，见 mutate 末尾照旧调 scheduleSave */
const COALESCE_MS = 800;
let undoStack: AppData[] = [];
let redoStack: AppData[] = [];
/** 上一次带合并键的写入：键 + 时刻。键带任务 id 与字段名，
 *  所以「改 A 的标题」和「改 B 的标题」永远并不到一张快照里去 */
let coalesce: { key: string; at: number } | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let toastKey = 0;

export const appStore = createStore<AppState>(() => ({
  data: defaultData(),
  loaded: false,
  loadError: null,
  dataFromNewer: null,
  rescue: null,
  noDataFile: false,
  wiped: false,
  saveError: null,
  webNewVersion: null,
  ui: {
    view: startView(isMobile), listId: null, who: null, tag: null, ...loadFold(),
    expandedId: null, selectedIds: [], searchOpen: false, paletteOpen: false, changelogOpen: false,
    quickAddOpen: false, toast: null,
    ctxMenu: null,
  },
  focus: { taskId: null, running: false, endsAt: null, totalMinutes: 0 },
  undoDepth: 0,
}));

export function useApp<T>(selector: (s: AppState) => T): T {
  return useStore(appStore, selector);
}

// ---------- 落盘 ----------

let inflightSave: Promise<void> | null = null;

export function isReadOnly(s = appStore.getState()): boolean {
  return Math.max(s.data.version, s.dataFromNewer?.schema ?? 0) >= READ_ONLY_FROM;
}

export function openReadOnlyBook(book: ReadOnlyBook, source: "disk" | "remote"): void {
  // 已经在旧账本上完成的编辑仍有保存资格。切换后新增的操作和新版原件都不会落盘。
  if (source === "remote" && saveTimer && !isReadOnly()) void doSave();
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  undoStack = [];
  redoStack = [];
  coalesce = null;
  appStore.setState({
    loaded: true, loadError: null, rescue: null, undoDepth: 0,
    dataFromNewer: { schema: book.schema, book },
  });
}

function doSave(): Promise<void> {
  const s = appStore.getState();
  // 数据没加载成功时绝不落盘——否则会拿默认空库覆盖磁盘上的真数据。
  // wiped：用户刚把本机这份清掉了，任何一次回写都等于白清。
  // saveError：上一次写就没写进去（盘掉线、目录只读、磁盘满）。**这时候更要停手**——
  // 界面上这份很可能是一本空账本（盘没挂上时读不到文件，跟「首次运行」长得一模一样），
  // 等盘一接回来，随便哪一次自动保存都会把它盖在真账本上。用户点了「重试」才放行。
  if (s.wiped || !s.loaded || s.loadError || s.saveError || isReadOnly(s)) return Promise.resolve();
  const p = persist
    .saveData(s.data)
    .then(() => {
      // 写进去了才敢说「存回去了」：上一条提示条到此为止
      if (appStore.getState().saveError) appStore.setState({ saveError: null });
    })
    .catch((e) => {
      haltSaving(e);
    })
    .finally(() => {
      if (inflightSave === p) inflightSave = null;
    });
  inflightSave = p;
  return p;
}

/** 写盘出了岔子：停手，并把话摆到界面上（不做成会自己消失的 toast——
 *  4 秒之后它就没了，而「已经停止保存」这件事得一直摆着，直到真的存回去为止） */
export function haltSaving(e: unknown): void {
  appStore.setState({ saveError: String(e) || "数据暂时存不回文件夹" });
}

/** 界面上那条提示条的「重试」：清掉闸门，当场再写一次。写成了返回 true。
 *  盘接回来了、网盘解锁了、腾出空间了——用户点一下就该恢复，不用重开橡果 */
export async function retrySave(): Promise<boolean> {
  const s = appStore.getState();
  // 这几种状态下本来就不该往盘上写（刚清空过、还没读进来、正站在「数据打不开」那一屏）。
  // 收掉提示等于骗人说「存回去了」，所以原样留着
  if (s.wiped || !s.loaded || s.loadError || isReadOnly(s)) return false;
  appStore.setState({ saveError: null });
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  await doSave();
  return appStore.getState().saveError === null;
}

function scheduleSave() {
  if (isReadOnly()) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void doSave();
  }, 400);
}

/** 给绕过 mutate 的少数场景（提醒消费）用的落盘请求 */
export function requestSave() {
  scheduleSave();
}

/** 立即把待存的数据写掉（退出前调用）。等在途写入一起结束，避免退出竞态 */
export async function flushSave(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    await doSave();
  }
  if (inflightSave) await inflightSave;
}

/** 清空撤销栈。整份数据被换掉之后必须清——不清的话 Ctrl+Z 一按就把旧的整份写回盘 */
export function clearUndo(): void {
  undoStack = [];
  redoStack = [];
  coalesce = null;
  appStore.setState({ undoDepth: 0 });
}

/** 删本机数据之前的内存侧收尾。顺序本身就是正确性，别调换：
 *  ① flushSave 把攒着的写完（此刻本地与云端刚比对过，写完才是「已全在云端」的那一份）
 *  ② 冲的过程里可能又排上一次防抖，再清一遍定时器
 *  ③ 置 wiped 闸门，从这一刻起 doSave 一律拒绝
 *  ④ 清撤销栈：栈里躺着十来份完整数据，撤一下就整份写回盘 */
export async function haltPersistence(): Promise<void> {
  await flushSave();
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  appStore.setState({ wiped: true, undoDepth: 0 });
  undoStack = [];
  redoStack = [];
  coalesce = null;
}

// ---------- 变更入口 ----------

/** 给云同步盖的「最后改动时刻」戳。
 *  先比对象身份（绝大多数没动的任务是同一个对象，一比就过），身份不同再比内容——
 *  撤销这类操作会重建对象但内容可能没变，只比身份会把整库都标成「刚改过」，
 *  那样第一次同步就会拿本机盖掉云端。 */
// 记录是不可变更新的：未动的数组、图片和未知字段沿用原引用。
// 逐字段短路比较，避免每敲一个字都把整件事（含内联图片）转成两份巨型 JSON。
function sameContent(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ak = Object.keys(a), bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  const ar = a as Record<string, unknown>, br = b as Record<string, unknown>;
  return ak.every((key) => Object.prototype.hasOwnProperty.call(br, key) && sameContent(ar[key], br[key]));
}

function stampChanged<T extends { id: string; updatedAt: string }>(
  prev: T[],
  next: T[],
  at: string,
): T[] {
  const prevById = new Map(prev.map((x) => [x.id, x]));
  let touched = false;
  const out = next.map((x) => {
    const old = prevById.get(x.id);
    if (old === x) return x;
    if (old !== undefined && sameContent(old, x)) return old;
    touched = true;
    return { ...x, updatedAt: at };
  });
  return !touched && out.length === prev.length && out.every((x, i) => x === prev[i]) ? prev : out;
}

function stamp(prev: AppData, next: AppData): AppData {
  const at = new Date().toISOString();
  const tasks = next.tasks === prev.tasks ? next.tasks : stampChanged(prev.tasks, next.tasks, at);
  const lists = next.lists === prev.lists ? next.lists : stampChanged(prev.lists, next.lists, at);
  const result = tasks === next.tasks && lists === next.lists ? next : { ...next, tasks, lists };
  const keys = Object.keys(result) as (keyof AppData)[];
  return keys.length === Object.keys(prev).length && keys.every((key) => Object.is(prev[key], result[key])) ? prev : result;
}

/** 所有写操作的唯一入口：应用变更 → 盖改动时刻 → 快照进撤销栈 → 计划落盘。无实际变更时什么都不做。
 *  coalesceKey：同一个框里连着打字（同 id 同字段），停手不到 COALESCE_MS 就并进上一张快照，
 *  不再压新的。Ctrl+Z 撤的是「刚才那件事」，不是「刚才那个字」 */
function mutate(
  fn: (d: AppData) => AppData,
  opts?: { toast?: string; skipUndo?: boolean; coalesceKey?: string },
) {
  if (isReadOnly()) {
    showToast(READ_ONLY_MESSAGE, false);
    return;
  }
  const cur = appStore.getState().data;
  const images = finalizeImageMutation(cur, fn(cur));
  const next = stamp(cur, cleanupImagesForActiveAccount(images.data));
  if (next === cur) return; // 无操作（如对已完成任务再次 complete）不压栈不落盘、也不打断合并
  if (batchDepth > 0) {
    // 批量中（runBatch）：只改数据、照常落盘；撤销栈与提示由 runBatch 收尾时统一记一次
    appStore.setState({ data: next });
    scheduleSave();
    return;
  }
  if (!opts?.skipUndo) {
    redoStack = [];
    const key = opts?.coalesceKey;
    const at = Date.now();
    // 只有「接着上一次同键写入、且还没停手够久」才并。栈空时不能并（没有可并的快照）
    const merge =
      key !== undefined && coalesce !== null && coalesce.key === key
      && at - coalesce.at < COALESCE_MS && undoStack.length > 0;
    if (!merge) {
      undoStack.push(cur);
      if (undoStack.length > UNDO_CAP) undoStack.shift();
    }
    // 中间夹一次别的操作（完成/删除/改日期…）就断链：回头再打字必须另起一张快照
    coalesce = key === undefined ? null : { key, at };
  }
  appStore.setState({ data: next, undoDepth: undoStack.length });
  if (opts?.toast || images.message) showToast([opts?.toast, images.message].filter(Boolean).join("；"), !opts?.skipUndo);
  scheduleSave();
}

export function undo() {
  if (isReadOnly()) return;
  const prev = undoStack.pop();
  // 撤过之后接着打字必须另起一张快照：栈顶已经不是刚才合并的那张了
  coalesce = null;
  if (!prev) return;
  redoStack.push(appStore.getState().data);
  restoreHistory(prev);
}

export function redo() {
  if (isReadOnly()) return;
  const next = redoStack.pop();
  coalesce = null;
  if (!next) return;
  undoStack.push(appStore.getState().data);
  if (undoStack.length > UNDO_CAP) undoStack.shift();
  restoreHistory(next);
}

/** 撤销和重做共用恢复规则；偏好、专注及已消费提醒均保持当前状态。 */
function restoreHistory(prev: AppData) {
  // sessions 与 settings 不属于可撤销数据（专注记录/偏好不该被连带回滚），从当前状态嫁接。
  // 逐任务再嫁接两样：已消费的过期提醒不复活（否则撤销会重复轰炸）、focusMinutes 取两边较大值
  const cur = appStore.getState().data;
  const now = nowLocalDT();
  const curById = new Map(cur.tasks.map((t) => [t.id, t]));
  const tasks = prev.tasks.map((pt) => {
    const ct = curById.get(pt.id);
    if (!ct) return pt;
    const reminder = ct.reminder === null && pt.reminder && pt.reminder <= now ? null : pt.reminder;
    const focusMinutes = ct.focusMinutes > pt.focusMinutes ? ct.focusMinutes : pt.focusMinutes;
    // 两样都不用改就把原对象原样还回去——保住对象身份，stamp 才认得出「这条没动过」
    if (reminder === pt.reminder && focusMinutes === pt.focusMinutes) return pt;
    return { ...pt, reminder, focusMinutes };
  });
  // 撤销也是一次改动，被撤回来的那些条要重新盖时刻戳，
  // 否则同步时云端那份「更新」的会把撤销效果又推回来
  const restored = stamp(cur, cleanupImagesForActiveAccount(finalizeImageMutation(cur, {
    ...prev,
    tasks,
    sessions: cur.sessions,
    settings: cur.settings,
    graveyard: cur.graveyard,
    // 名字和头像同 settings：不属于可撤销数据，撤一件事不许把刚换的头像也撤回去
    ...(cur.profiles !== undefined ? { profiles: cur.profiles } : {}),
  }).data));
  appStore.setState({
    data: restored,
    undoDepth: undoStack.length,
    ui: { ...appStore.getState().ui, toast: null },
  });
  scheduleSave();
}

/** 云同步合并完的结果装回来。
 *  **不走 mutate**：合并结果里每条的「最后改动时刻」是算好的，再盖一次戳会把整库
 *  标成本机刚改过，下一轮同步就拿本机盖掉别的设备。
 *  撤销栈一并清掉——「撤销」一次同步没有意义，还会把别的设备刚删的东西拉回来。 */
export function applyRemoteData(data: AppData) {
  if (data.version >= READ_ONLY_FROM) {
    openReadOnlyBook({ schema: data.version, data: data as unknown as ReadOnlyBook["data"] }, "remote");
    return;
  }
  if (isReadOnly()) return;
  const cur = appStore.getState().data;
  if (data === cur) return;
  undoStack = [];
  redoStack = [];
  coalesce = null;
  appStore.setState({ data, undoDepth: 0 });
  scheduleSave();
}

export function showToast(msg: string, undoable: boolean) {
  const ui = appStore.getState().ui;
  appStore.setState({ ui: { ...ui, toast: { msg, undoable, key: ++toastKey } } });
}

export function dismissToast() {
  const ui = appStore.getState().ui;
  appStore.setState({ ui: { ...ui, toast: null } });
}

/** 网页版查到服务器上换了新版。**这一条不会自己消失**：刷新是用户的事，不该一眨眼就没了。
 *  摆在 store 里是为了让手机上那条「把橡果放到桌面」看得见它，好主动让位（同一个位置只能站一个） */
export function setWebNewVersion(v: string | null) {
  if (appStore.getState().webNewVersion === v) return;
  appStore.setState({ webNewVersion: v });
}

// ---------- 初始化 ----------

export async function initStore(): Promise<void> {
  // ---- 第一段：读 ----
  // **只有这一段失败才算「数据打不开」。** 读成功之后的写盘、备份出岔子是另一回事
  //（第三段），那时账本已经好端端在内存里了，为一次写不进去把整个界面换成一屏墙，
  // 用户连自己的事都看不见，还退不出来——那正是本体那台机器陷进去的死循环（v1.15.0 修）。
  let freshStart = false;
  let res: persist.LoadResult;
  try {
    // 上一次「退出登录并清空本机」留下的一次性标记：这一次启动不许建默认账本。
    // defaultData() 带两条**每次都换新 id** 的清单「工作」「生活」，一旦落盘，
    // 用户重新登录就把它们当「本机新建的清单」推上云，云端和另一台设备各多出一对，
    // 只能手工一条条删。空着就好，登录之后云端那份会把内容填回来。
    freshStart = await persist.takeFreshStart().catch(() => false);
    try {
      res = await persist.loadData();
    } catch {
      // 瞬时抖动（移动硬盘唤醒等）重试一次再放弃
      await new Promise((r) => setTimeout(r, 800));
      res = await persist.loadData();
    }
  } catch (e) {
    appStore.setState({ loaded: true, loadError: String(e) });
    return;
  }

  // ---- 第二段：算 + 装进内存（纯计算，不碰磁盘） ----
  // 新格式不经过旧版的回收站清理、救援扫描或每日备份。
  if (res.readOnlyBook) {
    appStore.setState({ noDataFile: false, wiped: false, saveError: null });
    openReadOnlyBook(res.readOnlyBook, "disk");
    return;
  }
  const loadedData = res.data;
  // 🔴 一个字都没读到的时候，先问一句**这个文件夹到底还在不在**（v1.15.0）。
  //
  // Rust 侧 load_data 对「盘符不在 / 目录被删了 / 目录读不了」返回的是 NotFound，
  // 跟「文件还没建」同一档，到了这儿都是 data == null——于是数据盘没挂上时，
  // 橡果长得跟第一次打开一模一样：一本空账本，什么错都不报。用户对着它记几条，
  // 盘一接回来，第一次自动保存就把空账本盖在真账本上，旧文件被改名再删掉，
  // 当天的备份也因为开机时文件不存在而根本没生成。**真账本就这么没的。**
  //
  // data_status 那边是真写一个探针文件，问得出「目录在不在、写不写得进去」。
  // 只有它明说 dirOk === false 才拦（问不出来、浏览器环境一律照旧往下走，
  // 宁可少拦一次，也不能把第一次打开橡果的人挡在一屏错误后面）。
  if (loadedData == null) {
    const st = await persist.dataStatus().catch(() => null);
    if (st && st.dirOk === false) {
      appStore.setState({
        loaded: true,
        loadError: `这个文件夹这会儿用不了（放在移动硬盘或网盘上的话，多半是还没接上）：${st.dir}`,
      });
      return;
    }
  }
  // 盘上根本没有账本文件（首次运行、刚清空过、指针指到了空文件夹）。
  // 这是「登录过就别造默认清单」和「开机自动取回云端那份」共同的第一道闸门
  const noDataFile = loadedData == null;
  // 这台设备**已经登录过**（只问令牌在不在，不发一个网络请求，挡不得启动）。
  // 读不出来就当没登录：那一路照旧建默认账本，只会多不会少
  const signedIn = noDataFile && !!(await cloud.loadSession().catch(() => null));
  // 刚清空过（freshStart）用真正的空账本；**已经登录过、而盘上连账本文件都没有**的也一样
  //（v1.15.0）——那两条每次都换新 id 的「工作 / 生活」一落盘就会被当成本机新建的清单推上云，
  // 另一台设备上凭空多出一对重复清单，正是这么来的。空着就好，云端那份马上会填回来
  const data =
    loadedData ?? (freshStart || signedIn ? { ...defaultData(), lists: [], tasks: [] } : defaultData());
  // 回收站 30 天自动清理。清掉的同样立墓碑，否则另一台设备同步过来会把它们又拉回来
  const cutoff = Date.now() - 30 * 86400000;
  const expired = data.tasks.filter(
    (t) => t.deletedAt && new Date(t.deletedAt).getTime() <= cutoff,
  );
  if (expired.length) {
    data.tasks = data.tasks.filter((t) => !expired.includes(t));
    data.graveyard = bury(data.graveyard, expired.map((t) => t.id), new Date().toISOString());
  }
  // 单列在回收站里的子任务（v7）到期也清。**母任务的 updatedAt 不动**：清理不是用户编辑，
  // 盖了戳等于把「删掉一步」当成刚改过去盖别的设备。子任务不立墓碑——它跟着母任务整条走，
  // 别的设备到了日子自己也会清
  const subExpired = (s: Subtask) => !!s.deletedAt && new Date(s.deletedAt).getTime() <= cutoff;
  if (data.tasks.some((t) => t.subtasks.some(subExpired))) {
    data.tasks = data.tasks.map((t) =>
      t.subtasks.some(subExpired) ? { ...t, subtasks: t.subtasks.filter((s) => !subExpired(s)) } : t,
    );
  }
  undoStack = []; // 换数据源（含恢复备份后 reload）不能撤销回旧数据
  redoStack = [];
  coalesce = null;
  appStore.setState({
    data,
    loaded: true,
    loadError: null,
    // 这一轮是重新读进来的，上一轮那条「存不回去」到此为止（接着写不进去的话，
    // 下面第三段会当场再置上；tests 里反复 initStore 也不会被上一条卡住）
    saveError: null,
    noDataFile,
    // 栈清了计数也必须跟着清。**两者一旦对不上，undo() 就是个空转的死循环**：
    // 它拿不到栈顶就直接 return，一个字都不动，undoDepth 却永远大于 0
    undoDepth: 0,
    dataFromNewer: null,
  });

  // ---- 第三段：写（落盘 + 备份）。这一段出错**只给一条提示条，不上那一屏墙** ----
  try {
    // 这里空空如也的时候，先别急着建一本空账本落盘——指针指歪 / 换了机器 / 数据在另一个
    // 文件夹时，那本空账本会盖在真数据前面，让人以为数据没了。先去别处找找，找到就让用户选。
    if (data.tasks.length === 0) {
      const found = (await persist.findDataCandidates().catch(() => []))
        .filter((c) => c.tasks > 0);
      if (found.length) {
        appStore.setState({ rescue: found });
        return; // 用户拍板前不写盘、不做备份
      }
    }
    // 刚清空过就连这一下落盘也跳过：盘上一个字都不该留，等登录后由云端填回来。
    // 「登录过 + 没有账本文件」那一路同理：空账本不落盘，等云端那份回来（signedIn）
    if (loadedData == null && !freshStart && !signedIn) await persist.saveData(data);
    await persist.ensureDailyBackup();
  } catch (e) {
    // 读得好好的，只是存不回去（移动硬盘掉线、目录只读、磁盘满、备份目录被网盘锁着）。
    // 用户的事一件不少地摆在眼前，他照常看照常改——这不是「数据打不开」那一屏墙。
    //
    // 但**从这一刻起不许再往盘上写**（v1.15.0）：写不进去的时候，界面上这份很可能
    // 根本不是用户的账本（盘没挂上 → 读不到文件 → 一本空账本），盘一接回来就会盖上去。
    // 所以这里不是「说一句就完了」的 4 秒 toast，而是一条常驻提示条 + 一颗「重试」，
    // 真的存回去了它才消失。见 AppState.saveError 与 doSave 的第一行
    haltSaving(e);
  }
}

/** 用户在「找回数据」屏做了选择：接管某个文件夹，或坚持从空的开始 */
export async function resolveRescue(dir: string | null): Promise<void> {
  if (isReadOnly()) return;
  if (dir) {
    await switchDataDirectory(dir);
    return;
  }
  // 「数据打不开」那一屏上也能开这张卡（v1.15.0：那一屏原来只有重试和一颗死按钮）。
  // 那儿内存里这份不是用户的账本，一个字都不许往盘上写——关掉卡片就是关掉，仅此而已
  if (appStore.getState().loadError) {
    appStore.setState({ rescue: null });
    return;
  }
  appStore.setState({ rescue: null });
  await persist.saveData(appStore.getState().data);
  await persist.ensureDailyBackup();
}

/** 更换目录前等原账本同步/落盘结束，再使旧响应失效，防止写进新指针指向的目录。 */
export async function switchDataDirectory(dir: string): Promise<void> {
  const { holdAutoSync } = await import("./syncCtl");
  const release = await holdAutoSync();
  let loadedBefore = appStore.getState().loaded;
  let switching = false;
  try {
    if (isReadOnly()) throw new Error(READ_ONLY_MESSAGE);
    await flushSave();
    if (isReadOnly()) throw new Error(READ_ONLY_MESSAGE);
    loadedBefore = appStore.getState().loaded;
    appStore.setState({ loaded: false });
    switching = true;
    // 目标已有数据时 Rust 不覆盖它，只更换指针；旧主窗的任何落盘从此停止。
    await persist.setDataDir(dir);
    location.reload();
  } catch (e) {
    if (switching) appStore.setState({ loaded: loadedBefore });
    throw e;
  } finally {
    release(); // 成功时 loaded=false 一直保留到 reload；失败时恢复正常后台同步。
  }
}

// ---------- 任务动作 ----------

/** 管理图的多选操作只提交一次，撤销时也恢复全部引用与独立同步开关。 */
export function deleteManagedImages(keys: readonly string[]): string | null {
  const result = bulkDeleteImages(appStore.getState().data, keys);
  if (result.error) return result.error;
  if (result.changed) mutate(() => result.data, { toast: "已删除图片" });
  return null;
}

export function setManagedImageSync(keys: readonly string[], sync: boolean): string | null {
  const result = bulkSetImageSync(appStore.getState().data, keys, sync);
  if (result.error) return result.error;
  if (sync) {
    const cleaned = cleanupImagesForActiveAccount(result.data);
    if (cleaned !== result.data && listLedgerImages(cleaned).some((entry) => keys.includes(entry.key) && entry.completed && !entry.cloud)) return "已开启已完成图片自动移除云端数据，请先关闭该选项再同步已完成图片";
  }
  if (result.changed) mutate(() => result.data, { toast: sync ? "已开启图片云端同步" : "图片仅保存在本机" });
  return null;
}

export interface AddTaskInput {
  title: string;
  listId?: string | null;
  tags?: string[];
  who?: string[];
  priority?: Priority;
  due?: string | null;
  dueTime?: string | null;
  repeat?: RepeatRule | null;
  notes?: string;
  images?: TaskImage[];
}

/** 日期变化后提醒的再生规则：dueTime 是第一来源（响过而被清空的提醒随新日期复活），
 *  没有 dueTime 才沿用旧提醒的钟点 */
function regenReminder(t: Task, newDue: string): string | null {
  if (t.dueTime) return toLocalDT(newDue, t.dueTime);
  if (t.reminder) return toLocalDT(newDue, t.reminder.slice(11));
  return null;
}

/** 批量深度。>0 时 mutate 不压撤销栈、不弹提示（见 runBatch） */
let batchDepth = 0;

/** 一批改动 = 撤销栈里的一步（AI 读写用：AI 一次改 20 件，撤销一下全回来）。
 *  fn 里照常调用现有的写函数（addTask / updateTask / completeTasks …），业务口径一个字不复制；
 *  批量期间那些函数各自的 mutate 只改数据，收尾时这里压**一张**改前快照、弹**一条**提示。
 *  fn 抛错时已经写进去的部分整体回滚，不留半批。返回这一批有没有真的改到东西 */
export function runBatch(label: string, fn: () => void): boolean {
  if (isReadOnly()) {
    showToast(READ_ONLY_MESSAGE, false);
    return false;
  }
  const before = appStore.getState().data;
  batchDepth++;
  try {
    fn();
  } catch (e) {
    batchDepth--;
    if (batchDepth === 0 && appStore.getState().data !== before) {
      appStore.setState({ data: before });
      scheduleSave();
    }
    throw e;
  }
  batchDepth--;
  if (batchDepth > 0) return appStore.getState().data !== before;
  const after = appStore.getState().data;
  if (after === before) return false;
  redoStack = [];
  coalesce = null;
  undoStack.push(before);
  if (undoStack.length > UNDO_CAP) undoStack.shift();
  appStore.setState({ undoDepth: undoStack.length });
  showToast(label, true);
  return true;
}

export function addTask(input: AddTaskInput): string {
  if (input.images?.length) {
    const error = imageListUpdateError(appStore.getState().data, [], input.images);
    if (error) throw new Error(error);
  }
  const t = newTask({
    ...input,
    listId: input.listId ?? null,
    tags: input.tags ?? [],
    who: normalizeWho(input.who),
    priority: input.priority ?? 0,
    due: input.due ?? null,
    dueTime: input.dueTime ?? null,
    repeat: input.repeat ?? null,
    order: Date.now(),
  });
  // 有日期+时间 → 自动带提醒；只有日期不打扰
  if (t.due && t.dueTime) t.reminder = toLocalDT(t.due, t.dueTime);
  mutate((d) => ({ ...d, tasks: [...d.tasks, t] }));
  return t.id;
}

/** 逐键落库那几个纯文本字段的合并键（A5）。**在这儿现推、不靠调用方传**：
 *  能打字的地方有十来处，靠一处处记得传参迟早漏一个。
 *  只认「一次只改一个字段、而且是 title/notes」——那就是有人正在框里打字；
 *  一次改好几个字段的（标题编辑、点日期）本来就是一下一张快照，不该并 */
function typingKey(scope: string, patch: object): string | undefined {
  const keys = Object.keys(patch);
  // 日期弹层是「连写」的另一种：那儿 due 和 dueTime 永远一起写（commitDraft 那一个出口），
  // 而原生日期控件改一段就发一次 change——不给它一个合并键，改个日期就吃掉两三格撤销栈，
  // 真正想撤的那件事被挤出去（栈只有 10 格）。单独写 due 的（点预设、清日期）照旧一次一张
  if (keys.length === 2 && keys.includes("due") && keys.includes("dueTime")) return `${scope}:due`;
  if (keys.length !== 1) return undefined;
  const k = keys[0];
  if (k !== "title" && k !== "notes") return undefined;
  return `${scope}:${k}`;
}

export interface UpdateTaskOpts {
  /** 这次写入**不许自动数顺延**：顺延次数由调用方自己按「用户做了一次什么」来算。
   *  日期弹层就是这么用的——弹层期间可以落好几次库（点日历格立刻生效、去抖落一次都算），
   *  但「这件事被往后推了几次」只该按**弹层开 → 弹层关**整段算一次，
   *  跟中途落了几次库、用户在两段之间停手多久全无关系。原委见 core/dateinput.ts */
  noPostponeCount?: boolean;
  /** 撤销栈的合并键。不给就按 patch 的形状自己推（typingKey）。
   *  给的场合只有一处：弹层关掉时补那一次 postponeCount，要跟刚才那次日期写入并成同一格 */
  coalesceKey?: string;
}

export function updateTask(id: string, patch: Partial<Task>, opts: UpdateTaskOpts = {}) {
  if (patch.images) {
    const current = appStore.getState().data.tasks.find((t) => t.id === id);
    if (current) {
      const error = imageListUpdateError(appStore.getState().data, taskImages(current.images), patch.images);
      if (error) throw new Error(error);
    }
  }
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) => {
      if (t.id !== id) return t;
      const next = { ...t, ...patch };
      // 顺延计数：把日期改得比原来晚（或从无到有不算）
      if (!opts.noPostponeCount
        && patch.due !== undefined && t.due && patch.due && cmpYMD(patch.due, t.due) > 0) {
        next.postponeCount = t.postponeCount + 1;
      }
      // 日期/时间变了且原本有提醒 → 提醒跟着走
      if ((patch.due !== undefined || patch.dueTime !== undefined) && next.due) {
        if (next.dueTime) next.reminder = toLocalDT(next.due, next.dueTime);
        else if (t.reminder) next.reminder = toLocalDT(next.due, t.reminder.slice(11));
      }
      if (patch.due === null) {
        next.reminder = null;
        if (patch.dueTime === undefined) next.dueTime = null; // 清日期连带清时间（除非显式另给）
      }
      // 清掉时间点 → 挂在那个时间上的提醒一并清（否则提醒会隐形残留、无处取消）
      if (patch.dueTime === null && patch.reminder === undefined) next.reminder = null;
      return next;
    }),
  }), { coalesceKey: opts.coalesceKey ?? typingKey(`task:${id}`, patch) });
}

/** 母任务转下一轮时，一条子任务该变成什么样。三处循环推进（completeTask / completeTasks /
 *  dropTasks）共用这一份，改口径只改这儿。
 *
 *  普通的那几步：这一轮的收场戳（done / doneAt / droppedAt）和专属日期一起清掉，重新继承母任务。
 *  回收站里的那几步原样不动——它们不属于哪一轮，只等着被恢复或到期。
 *
 *  **带自己循环的那一步（v8）例外**：它的节奏是它自己的。母任务转轮时把它的 due 清成 null，
 *  等于留下一条「repeat 还在、锚点没了」的死规则——advanceSub 要有 due 才推得动，从此再也推不动。
 *  所以保住它的 due；已经过期的顺手推到今天或今天之后的第一个落点（firstOccurrence 含今天，
 *  跟「新记一条循环」那条路同口径）。 */
function resetSubForRound(s: Subtask): Subtask {
  if (s.deletedAt) return s;
  const cleared = { ...s, done: false, doneAt: null, droppedAt: null };
  if (!s.repeat) return { ...cleared, due: null, dueTime: null };
  const today = todayYMD();
  if (s.due && cmpYMD(s.due, today) >= 0) return cleared;
  return { ...cleared, due: firstOccurrence(s.repeat, today) };
}

/** 完成任务。循环任务：留下一条已完成副本，本体推进到下一个落点 */
export function completeTask(id: string) {
  const nowIso = new Date().toISOString();
  // 习惯没有「完成」这回事，勾它就是打今天的卡（再勾一次是撤销）
  const target = appStore.getState().data.tasks.find((x) => x.id === id);
  if (target?.kind === "habit") {
    toggleHabitCheck(id);
    return;
  }
  mutate((d) => {
    const t = d.tasks.find((x) => x.id === id);
    if (!t || t.done) return d;
    if (t.repeat && t.due) {
      const doneCopy: Task = {
        ...t, id: newId(), repeat: null, done: true, doneAt: nowIso, droppedAt: null,
        // 回收站里的子任务（v7）不进副本：副本是这一轮的历史，删掉的那步留在本体上等着恢复，
        // 复制过去只会让回收站里同一条出现两遍
        subtasks: aliveSubtasks(t).map((s) => ({ ...s, id: newId() })),
      };
      // 严重逾期的循环任务补追赶：锚点取 max(旧 due, 今天)，新落点必在未来，
      // 否则完成一次只前进一步、且会立刻生成过去时刻的提醒再响一次
      const anchor = cmpYMD(t.due, todayYMD()) > 0 ? t.due : todayYMD();
      const nd = nextOccurrence(t.repeat, anchor);
      const advanced: Task = {
        ...t,
        due: nd,
        // dueTime 优先再生提醒：响过的提醒（已被 sweep 清成 null）要在新落点复活
        reminder: regenReminder(t, nd),
        // 子任务的专属日期、完成时刻、放弃时刻都属于上一轮，随循环推进一并清掉（重新继承母任务）。
        // doneAt / droppedAt 跟 done 同口径：新一轮还没做，就不能挂着上一轮的那个时刻。
        // 留在已完成副本（上面那条 doneCopy）里的那份原样保留，那才是历史。
        // 回收站里的那几步原样不动：它们不属于哪一轮，只等着被恢复或到期。
        // **子任务自己的 repeat（v8）不在这张清掉表里**，靠 `...s` 原样带走——母任务转下一轮
        // 不该把「这一步每周来一次」这条规则抹掉。清掉的只有它这一轮的 due，新一轮重新继承母任务
        subtasks: t.subtasks.map(resetSubForRound),
        postponeCount: 0,
        droppedAt: null,
      };
      return { ...d, tasks: d.tasks.map((x) => (x.id === id ? advanced : x)).concat(doneCopy) };
    }
    // 互斥：勾完成就不再是「放弃」，那个灰标签当场撤掉
    return {
      ...d,
      tasks: d.tasks.map((x) => (x.id === id ? { ...x, done: true, doneAt: nowIso, droppedAt: null } : x)),
    };
  }, { toast: "已完成，移入「已完成」" });
}

/** 一次完成多件（Ctrl+D 多选 / 右键菜单）。
 *  必须**一次 mutate 完成全部**：一件一次的话撤销栈里会压 N 层，
 *  toast 上那个「撤销」只撤得回最后一件——提示说了能撤，就得真能全撤 */
export function completeTasks(ids: string[]) {
  if (ids.length <= 1) {
    if (ids.length === 1) completeTask(ids[0]);
    return;
  }
  const nowIso = new Date().toISOString();
  const today = todayYMD();
  mutate((d) => {
    let tasks = d.tasks;
    const extras: Task[] = [];
    for (const id of ids) {
      const t = tasks.find((x) => x.id === id);
      if (!t || t.done || t.kind === "habit") continue;
      if (t.repeat && t.due) {
        extras.push({
          ...t, id: newId(), repeat: null, done: true, doneAt: nowIso, droppedAt: null,
          subtasks: aliveSubtasks(t).map((s) => ({ ...s, id: newId() })),
        });
        const anchor = cmpYMD(t.due, today) > 0 ? t.due : today;
        const nd = nextOccurrence(t.repeat, anchor);
        const advanced: Task = {
          ...t, due: nd, reminder: regenReminder(t, nd),
          // 跟 completeTask 单条那处逐字同口径：done/doneAt/droppedAt/日期一起清，回收站里的那步不动
          //（两处是双胞胎，改一处必改另一处）
          subtasks: t.subtasks.map(resetSubForRound),
          postponeCount: 0,
          droppedAt: null,
        };
        tasks = tasks.map((x) => (x.id === id ? advanced : x));
      } else {
        tasks = tasks.map((x) => (x.id === id ? { ...x, done: true, doneAt: nowIso, droppedAt: null } : x));
      }
    }
    if (tasks === d.tasks && extras.length === 0) return d;
    return { ...d, tasks: [...tasks, ...extras] };
  }, { toast: `已完成 ${ids.length} 件，移入「已完成」` });
  clearSelection();
}

export function uncompleteTask(id: string) {
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) => (t.id === id ? { ...t, done: false, doneAt: null } : t)),
  }));
}

// ---------- 放弃 ----------
//
// 「放弃」是完成之外的第二种收场：这件事不做了，但它没做成。
// 圈圈一点都不动（那儿只管完成），放弃是标题旁边那个灰标签。三条底线：
//   · 跟 done/doneAt **互斥**——勾完成清放弃，放弃清完成
//   · 统计里**单独算一档**，绝不并进完成数，否则完成率虚高、那个数字就废了
//   · 循环任务放弃 = 这一轮不做了，**照样推进到下一轮**（跟完成同一套推进逻辑）。
//     要彻底不做就删除，那是另一个键

/** 放弃 / 取消放弃若干件事。
 *  循环任务的推进逻辑跟 completeTasks 是同一套（第三胞胎），改一处必须回头看那两处：
 *  留一条「这一轮放弃了」的副本，本体推到下一个落点，新一轮的 droppedAt 必须是干净的。
 *
 *  **对「已经做完的事」的口径跟那两个双胞胎不同，是有意的**：completeTask/completeTasks
 *  开头 `if (t.done) continue`（做完的再点一次完成没有意义），而放弃这边 done 与 droppedAt
 *  互斥、「做完了又反悔说这件事其实没做成」是真实动作——非循环那条路（下面的 else）本来就
 *  把 done/doneAt 清掉照放不误。所以循环这条路也照办：**新一轮显式写 done: false, doneAt: null**，
 *  绝不能靠 `...t` 把上一轮的完成状态带进新一轮（那会让「放弃」对目标完全失效：
 *  它照旧躺在「已完成」里，却被悄悄改了日期、还多出一条幽灵副本）。 */
export function dropTasks(ids: string[], dropped = true) {
  const nowIso = new Date().toISOString();
  const today = todayYMD();
  mutate((d) => {
    let tasks = d.tasks;
    const extras: Task[] = [];
    for (const id of ids) {
      const t = tasks.find((x) => x.id === id);
      // 习惯没有「放弃」这回事：它不是一件会结束的事，今天不做就是今天没打卡
      if (!t || t.kind === "habit") continue;
      if (!dropped) {
        if (!t.droppedAt) continue;
        tasks = tasks.map((x) => (x.id === id ? { ...x, droppedAt: null } : x));
        continue;
      }
      if (t.droppedAt) continue;
      if (t.repeat && t.due) {
        extras.push({
          ...t, id: newId(), repeat: null, done: false, doneAt: null, droppedAt: nowIso,
          subtasks: aliveSubtasks(t).map((s) => ({ ...s, id: newId() })),
        });
        const anchor = cmpYMD(t.due, today) > 0 ? t.due : today;
        const nd = nextOccurrence(t.repeat, anchor);
        const advanced: Task = {
          // done/doneAt 显式清掉：见函数头那段口径说明。靠 `...t` 继承就是把上一轮的
          // 完成状态带进新一轮，那样「放弃一件已完成的循环任务」等于没放弃
          ...t, due: nd, done: false, doneAt: null, reminder: regenReminder(t, nd),
          subtasks: t.subtasks.map(resetSubForRound),
          postponeCount: 0,
          droppedAt: null,
        };
        tasks = tasks.map((x) => (x.id === id ? advanced : x));
      } else {
        // 互斥：放弃就不再是「完成」
        tasks = tasks.map((x) => (x.id === id ? { ...x, droppedAt: nowIso, done: false, doneAt: null } : x));
      }
    }
    if (tasks === d.tasks && extras.length === 0) return d;
    return { ...d, tasks: [...tasks, ...extras] };
  }, {
    toast: dropped
      ? ids.length > 1 ? `已放弃 ${ids.length} 件，收进「已完成」` : "已放弃，收进「已完成」"
      : ids.length > 1 ? `已取消放弃 ${ids.length} 件` : "已取消放弃",
  });
  clearSelection();
}

/** 放弃 / 取消放弃一条子任务。跟母任务一样进撤销栈、一样给可撤销的提示。
 *  带循环的那条（v8）放弃 = 这一轮不做了、下一轮照来，跟整件事的语义一致：只推进、不留档 */
export function dropSubtask(taskId: string, subId: string, dropped = true) {
  const at = dropped ? new Date().toISOString() : null;
  const advanced = subAdvanceFor(peekSub(taskId, subId), { droppedAt: at });
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) =>
      t.id === taskId
        ? { ...t, subtasks: t.subtasks.map((s) => (s.id === subId ? applySubPatch(s, { droppedAt: at }) : s)) }
        : t,
    ),
  }), { toast: advanced ? advanceToast(advanced) : dropped ? "已放弃这一步" : "已取消放弃" });
}

export function deleteTasks(ids: string[]) {
  const nowIso = new Date().toISOString();
  mutate(
    (d) => ({
      ...d,
      tasks: d.tasks.map((t) => (ids.includes(t.id) ? { ...t, deletedAt: nowIso } : t)),
    }),
    { toast: ids.length > 1 ? `已删除 ${ids.length} 项` : "已删除" },
  );
  clearSelection();
}

export function restoreTask(id: string) {
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) => (t.id === id ? { ...t, deletedAt: null } : t)),
  }));
}

export function purgeTrash() {
  const at = new Date().toISOString();
  mutate(
    (d) => ({
      ...d,
      tasks: d.tasks
        .filter((t) => !t.deletedAt)
        // 单列在回收站里的子任务（母任务还活着的那些）一并清掉。没有的那件原对象照还，
        // stamp 才认得出「这条没动过」
        .map((t) => (t.subtasks.some((s) => s.deletedAt) ? { ...t, subtasks: aliveSubtasks(t) } : t)),
      graveyard: bury(d.graveyard, d.tasks.filter((t) => t.deletedAt).map((t) => t.id), at),
    }),
    { toast: "回收站已清空" },
  );
}

/** 从回收站里彻底删掉一条（仍进撤销栈，手滑了 Ctrl+Z 还能回来） */
export function purgeTask(id: string) {
  const at = new Date().toISOString();
  mutate(
    (d) => {
      const hit = d.tasks.find((t) => t.id === id && t.deletedAt);
      if (!hit) return d;
      return {
        ...d,
        tasks: d.tasks.filter((t) => t.id !== id),
        graveyard: bury(d.graveyard, [id], at),
      };
    },
    { toast: "已彻底删除" },
  );
}

/** 回收站里这条还剩几天被自动清掉（0 = 今天就到期） */
export function trashDaysLeft(deletedAt: string, now = Date.now()): number {
  const gone = new Date(deletedAt).getTime() + 30 * 86400000;
  return Math.max(0, Math.ceil((gone - now) / 86400000));
}

/** 按行顺延：母任务行推母任务，子任务行只推这一条子任务（日期继承母任务的会就地落成自己的）。
 *  逾期区「全部推到明天」与子任务行右键都走这里 */
export function postponeRows(rows: DateRow[], days = 1) {
  const today = todayYMD();
  const taskIds = rows.filter((r) => !r.sub).map((r) => r.task.id);
  const subs = rows.filter((r) => r.sub != null);
  mutate(
    (d) => ({
      ...d,
      tasks: d.tasks.map((t) => {
        const subHits = subs.filter((r) => r.task.id === t.id);
        let next = t;
        if (taskIds.includes(t.id)) {
          // 显式顺延母任务以手排日期为准，不能被更近子安排拉回过去。
          const due = t.due ?? taskDue(t);
          const base = due && cmpYMD(due, today) > 0 ? due : today;
          const nd = addDays(base, days);
          next = { ...next, due: nd, postponeCount: t.postponeCount + 1, reminder: regenReminder(t, nd) };
        }
        if (subHits.length) {
          next = {
            ...next,
            subtasks: next.subtasks.map((s) => {
              const hit = subHits.find((r) => r.sub!.id === s.id);
              if (!hit) return s;
              // 继承母任务日期的子任务也推得动：把继承来的日期先落成自己的，再往后挪，
              // 这样只有被推的那条子任务滑走，同一件事的其他子任务原地不动。
              // 「继承来的那天 / 那个钟点」是哪个数，走 subDue / subTime——跟屏幕上显示的、
              // 跟任务卡里排序用的是同一份口径，这儿不再手抄一遍（2026-09-07）
              const from = subDue(s, t);
              const base = from && cmpYMD(from, today) > 0 ? from : today;
              return { ...s, due: addDays(base, days), dueTime: subTime(s, t) };
            }),
          };
        }
        return next;
      }),
    }),
    { toast: rows.length > 1 ? `已顺延 ${rows.length} 项` : "推到明天" },
  );
  clearSelection();
}

/** 推到明天（逾期任务推到今天之后的明天） */
export function postponeTasks(ids: string[], days = 1) {
  const today = todayYMD();
  mutate(
    (d) => ({
      ...d,
      tasks: d.tasks.map((t) => {
        if (!ids.includes(t.id)) return t;
        const due = t.due ?? taskDue(t);
        const base = due && cmpYMD(due, today) > 0 ? due : today;
        const nd = addDays(base, days);
        return {
          ...t,
          due: nd,
          postponeCount: t.postponeCount + 1,
          reminder: regenReminder(t, nd),
        };
      }),
    }),
    { toast: ids.length > 1 ? `已顺延 ${ids.length} 项` : "推到明天" },
  );
  clearSelection();
}

/** 按行顺延到**选定的那一天**（桌面「顺延 ▾」菜单：明天 / 本周末 / 下周末 / 本月末 / 选日期…）。
 *
 *  跟 postponeRows 是同一套「按行」口径，差别只在落点：那边是「今天之后再加 N 天」，这边直接落到 ymd。
 *   · 母任务行改母任务：日期落到 ymd，钟点照旧，提醒按新日子重算；
 *   · 子任务行只改这一条：继承来的日期先落成它自己的（钟点也一样走 subTime），再落到 ymd——
 *     同一件事别的子任务原地不动；
 *   · **顺延次数只在日期真的往后挪了才 +1**（原来没日期 = 从无到有，不算；改早了也不算），
 *     一次调用只数一次。子任务没有顺延计数这回事；
 *   · 一次调用 = 一张撤销快照，弹「已顺延 N 项」可撤销。
 *  同一件事的母任务行和子任务行同时传进来也照样只写一遍、只数一次。
 *   · **不往前拉母任务的日子**（9-21 复核）：母任务原来有日期、选的这天比它早，这件事不动——
 *     「顺延」不该把截止日提前。子任务行同理，按它的生效日期（自己的或继承的）比（9-22）。
     提示里的 N 只数真正改了的行；一行都没改就只提示一句、不写库 */
export function postponeRowsTo(rows: DateRow[], ymd: string) {
  if (rows.length === 0) return;
  const cur = new Map(appStore.getState().data.tasks.map((t) => [t.id, t]));
  // 子任务行也一样（09-22）：它的日子 = 自己填的，没填就是继承母任务的——都用库里当下的那份算，
  // 不然「选日期…」能把子任务的截止日提前，还提示「已顺延」
  const wouldPullEarlier = (r: DateRow) => {
    const t = cur.get(r.task.id) ?? r.task;
    const due = r.sub ? subDue(t.subtasks.find((s) => s.id === r.sub!.id) ?? r.sub, t) : t.due ?? taskDue(t);
    return !!due && cmpYMD(ymd, due) < 0;
  };
  rows = rows.filter((r) => !wouldPullEarlier(r));
  if (rows.length === 0) {
    showToast("选的这天比原来的日期还早，没有顺延", false);
    clearSelection();
    return;
  }
  const taskIds = new Set(rows.filter((r) => !r.sub).map((r) => r.task.id));
  const subIds = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.sub) continue;
    const set = subIds.get(r.task.id) ?? new Set<string>();
    set.add(r.sub.id);
    subIds.set(r.task.id, set);
  }
  mutate(
    (d) => ({
      ...d,
      tasks: d.tasks.map((t) => {
        const hitSubs = subIds.get(t.id);
        if (!taskIds.has(t.id) && !hitSubs) return t;
        let next = t;
        if (taskIds.has(t.id)) {
          const later = !!t.due && cmpYMD(ymd, t.due) > 0;
          next = {
            ...next,
            due: ymd,
            postponeCount: t.postponeCount + (later ? 1 : 0),
            reminder: regenReminder(t, ymd),
          };
        }
        if (hitSubs) {
          next = {
            ...next,
            subtasks: next.subtasks.map((s) =>
              hitSubs.has(s.id) ? { ...s, due: ymd, dueTime: subTime(s, t) } : s,
            ),
          };
        }
        return next;
      }),
    }),
    { toast: `已顺延 ${rows.length} 项` },
  );
  clearSelection();
}

/** 一件事里**已经过期、没做完、没放弃**的那几条子任务行（按今天算）。
 *  收起状态下代表整件事的那一行点「顺延」，顺延的就是这一串——没过期的原地不动 */
export function overdueSubRows(task: Task, today = todayYMD()): DateRow[] {
  return aliveSubtasks(task)
    .filter((s) => !s.done && !s.droppedAt)
    .filter((s) => {
      const due = subDue(s, task);
      return !!due && cmpYMD(due, today) < 0;
    })
    .map((s) => ({ task, sub: s }));
}

/** 多选浮条「顺延 ▾」要推的行（9-21 复核）。多选按「件」记，但推的得是**看得见的那几行**：
 *  这件事有过期没做完的子任务，就推这几条（跟收起的链头同一口径，overdueSubRows）；
 *  没有子任务、或者一条过期的都没有，才推母任务本身 */
export function postponeRowsForTasks(tasks: Task[], today = todayYMD()): DateRow[] {
  return tasks.flatMap((t): DateRow[] => {
    const od = overdueSubRows(t, today);
    return od.length ? od : [{ task: t, sub: null }];
  });
}

/** 整组换需求方（右键批量改用这个：给几个人就是几个人，原来的清掉） */
export function setTasksWho(ids: string[], who: string[]) {
  const next = normalizeWho(who);
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) => (ids.includes(t.id) ? { ...t, who: next } : t)),
  }));
  clearSelection();
}

/** 追加一个需求方（拖到侧栏某人名下用这个：是「也归 TA」，不是「只归 TA」） */
export function addTasksWho(ids: string[], name: string) {
  const who = name.trim();
  if (!who) return;
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) =>
      ids.includes(t.id) && !t.who.includes(who) ? { ...t, who: [...t.who, who] } : t,
    ),
  }));
  clearSelection();
}

/** 从一件事上摘掉某个需求方 */
export function removeTaskWho(id: string, name: string) {
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) => (t.id === id ? { ...t, who: t.who.filter((w) => w !== name) } : t)),
  }));
}

export function setTasksList(ids: string[], listId: string | null) {
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) => (ids.includes(t.id) ? { ...t, listId } : t)),
  }));
  clearSelection();
}

/** 一组任务改期。`opts.noPostponeCount` 跟 updateTask 那个是同一个口径：
 *  这次写入不许自动数顺延，计数由调用方按「用户做了一次什么」自己算。
 *  侧栏「安排到哪天？」那个弹层就是这么用的——弹层里的日期框可以落好几次库
 *  （去抖落一次、改主意再落一次都算），但「这件事被往后推了几次」只该按
 *  **弹层开 → 弹层关**整段算一次，见 Sidebar.settlePlanPopup */
export function setTasksDue(
  ids: string[],
  due: string | null,
  opts: Pick<UpdateTaskOpts, "noPostponeCount" | "coalesceKey"> = {},
) {
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) => {
      if (!ids.includes(t.id)) return t;
      const postpone = !opts.noPostponeCount && t.due && due && cmpYMD(due, t.due) > 0 ? 1 : 0;
      return {
        ...t, due,
        // 清日期必须连带清时间：残留的 dueTime 会在下次排期时把提醒从隐形状态复活
        dueTime: due ? t.dueTime : null,
        postponeCount: t.postponeCount + postpone,
        reminder: due ? regenReminder(t, due) : null,
      };
    }),
    // 不给键就是老行为（一次一张快照）。给的场合只有侧栏「安排到哪天？」那条：
    // 那儿一次弹层可能落好几次库，还要在关弹层时补一次 postponeCount，
    // 不并成一格的话「拖 3 件去排期」要按 4 下 Ctrl+Z 日期才回得去，而栈只有 10 格
  }), { coalesceKey: opts.coalesceKey });
  clearSelection();
}

// ---------- 习惯 ----------

export interface AddHabitInput {
  title: string;
  repeat?: RepeatRule | null;
  notes?: string;
  priority?: Priority;
  listId?: string | null;
  tags?: string[];
}

/** 新建一个习惯。不给周期就是「每天」——绝大多数习惯都是每天 */
export function addHabit(input: AddHabitInput): string {
  const h = newTask({
    ...input,
    kind: "habit",
    repeat: input.repeat ?? DEFAULT_HABIT_REPEAT,
    // 习惯不排期、不逾期：due 一直是 null，「今天该不该做」由 repeat 现算
    due: null,
    dueTime: null,
    reminder: null,
    listId: input.listId ?? null,
    tags: input.tags ?? [],
    priority: input.priority ?? 0,
    order: Date.now(),
  });
  mutate((d) => ({ ...d, tasks: [...d.tasks, h] }));
  return h.id;
}

/** 打卡 / 撤销打卡。同一天再点一次就是撤销（点错了不用找地方改） */
export function toggleHabitCheck(id: string, ymd = todayYMD()) {
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) =>
      t.id === id && t.kind === "habit" ? { ...t, checkIns: toggleCheck(t.checkIns, ymd) } : t,
    ),
  }));
}

/** 改习惯的周期。习惯必须有周期，传 null 会退回「每天」 */
export function setHabitRepeat(id: string, rule: RepeatRule | null) {
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) =>
      t.id === id && t.kind === "habit" ? { ...t, repeat: rule ?? DEFAULT_HABIT_REPEAT } : t,
    ),
  }));
}

/** 普通事 ⇄ 习惯互转。转成习惯时清掉排期（习惯不逾期），转回来时清掉打卡记录 */
export function setTaskKind(id: string, kind: TaskKind) {
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) => {
      if (t.id !== id || t.kind === kind) return t;
      if (kind === "habit") {
        return {
          ...t,
          kind,
          repeat: t.repeat ?? DEFAULT_HABIT_REPEAT,
          due: null,
          dueTime: null,
          reminder: null,
          done: false,
          doneAt: null,
          // 习惯没有「放弃」这回事，转过去顺手把那个标签摘掉
          droppedAt: null,
        };
      }
      return { ...t, kind, checkIns: [] };
    }),
  }));
}

// ---------- 子任务 ----------

/** 加一条子任务。extra 用来一次性带上它自己的日期/时间/重要性
 *  （子任务输入框认「明天 15点 !高」这类写法，解析结果就从这里进来）。
 *  不给 = null = 继承母任务 */
export function addSubtask(
  taskId: string,
  title: string,
  extra?: {
    due?: string | null;
    dueTime?: string | null;
    priority?: Priority | null;
    repeat?: RepeatRule | null;
    who?: string[];
    listIds?: string[];
    images?: TaskImage[];
  },
) {
  if (extra?.images?.length) {
    const error = imageListUpdateError(appStore.getState().data, [], extra.images);
    if (error) throw new Error(error);
  }
  const sub: Subtask = {
    id: newId(),
    title,
    done: false,
    due: extra?.due ?? null,
    dueTime: extra?.dueTime ?? null,
    priority: extra?.priority ?? null,
    // 子任务的默认值一共两处（另一处是 model.migrate 里那个字面量），加字段要一起改
    doneAt: null,
    droppedAt: null,
  };
  // 循环（v8）**只在真有的时候才写这个键**：跟 deletedAt 一个口径，缺失 = 不循环。
  // 不写进上面那个字面量，是为了让「没循环的子任务」在导出文件里一个多余的键都不多
  if (extra?.repeat) sub.repeat = extra.repeat;
  if (extra?.who?.length) sub.who = [...new Set(extra.who)];
  if (extra?.listIds?.length) sub.listIds = [...new Set(extra.listIds)];
  if (extra?.images?.length) sub.images = extra.images;
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) => (t.id === taskId ? { ...t, subtasks: [...t.subtasks, sub] } : t)),
  }));
}

/** 给子任务打补丁：动到 done 就顺手把完成时刻盖上（勾）或清掉（取消）。
 *  这件事必须落在这一层，不能交给调用点：勾一条子任务有三条独立的路——任务卡走 toggleSubtask，
 *  列表行（TaskRow）和右键菜单都是直调 updateSubtask({done})。在三个调用点各写一遍迟早漏一处，
 *  漏了就出「在卡上勾有完成日、在行上勾没有」的分裂数据。
 *  显式带了 doneAt 的（导入回填之类）以调用方给的为准。
 *  「放弃」跟「完成」的互斥也落在这一层，理由同上——三条路都得守同一条规矩。 */
/** 一条子任务这次「了结」（勾完成 / 放弃）该不该变成**推进**，能推就返回推完的那一条，
 *  推不动返回 null。带循环 **且有自己的 due** 才推得动：没 due 的子任务跟着母任务走，
 *  没有自己的锚点可推，那就照常勾完成（不抛错、不静默吞掉这一下）。
 *
 *  锚点口径跟整件事那条路**一模一样**（completeTask 里那段）：`max(旧 due, 今天)`。
 *  严重逾期的循环子任务要补追赶——不这么算，完成一次只前进一步，还会落在过去。
 *
 *  ⚠️ **跟整件事有一处故意不一样：子任务不留已完成副本。**
 *  整件事完成时会克隆一条 `repeat: null` 的已完成副本当历史（completeTask / completeTasks /
 *  dropTasks 三胞胎），子任务这边**只推进、不留档**：子任务的历史堆在母任务卡片里，
 *  一条每周重复的子任务一年能堆出 52 行，卡片当场就没法看了。
 *  这是取舍不是遗漏，下一个人问起来看这一段。
 *
 *  「放弃」走同一条路，语义跟整件事一致：这次不做了，下次还来。 */
export function advanceSub(s: Subtask): Subtask | null {
  if (!s.repeat || !s.due) return null;
  const today = todayYMD();
  const anchor = cmpYMD(s.due, today) > 0 ? s.due : today;
  // done / doneAt / droppedAt 显式清干净：新一轮还没做，不能挂着上一轮的任何一个收场戳
  return { ...s, due: nextOccurrence(s.repeat, anchor), done: false, doneAt: null, droppedAt: null };
}

/** 这一下会不会变成推进（给调用点决定提示语用）。判据跟 applySubPatch 里那段逐字同口径 */
function subAdvanceFor(s: Subtask | undefined, patch: Partial<Subtask>): Subtask | null {
  if (!s) return null;
  if (patch.done === true && patch.doneAt === undefined && !s.done) return advanceSub(s);
  if (patch.droppedAt != null && patch.done === undefined && !s.droppedAt) return advanceSub(s);
  return null;
}

/** 推进之后那句提示。讲人话，只说下一次是哪天 */
function advanceToast(next: Subtask): string {
  return `这一步下一次是 ${formatShort(next.due as string)}`;
}

export function applySubPatch(s: Subtask, patch: Partial<Subtask>): Subtask {
  // 带循环的子任务（v8）：勾完成 / 放弃都不是「了结」，是**推进到下一次**。
  // 判据放在这一层而不是各调用点，理由跟下面 doneAt 那段一样——勾一条子任务有五条路
  //（任务卡 toggleSubtask、列表行 / 右键菜单 / 手机行 / 手机动作表直调 updateSubtask({done})），
  // 在调用点各写一遍迟早漏一处。显式带了 doneAt 的（导入回填之类）不算用户在勾，不推进
  const advanced = subAdvanceFor(s, patch);
  if (advanced) return advanced;
  const next = { ...s, ...patch };
  if (patch.done !== undefined && patch.doneAt === undefined) {
    next.doneAt = patch.done ? new Date().toISOString() : null;
  }
  // 勾完成 → 撤掉「已放弃」；标记放弃 → 撤掉完成。取消放弃（droppedAt 传 null）不动完成状态
  if (patch.done === true && patch.droppedAt === undefined) next.droppedAt = null;
  if (patch.droppedAt != null) {
    next.done = false;
    next.doneAt = null;
  }
  return next;
}

/** 现在这条子任务长什么样（只读，给「这一下会不会推进」和提示语用） */
function peekSub(taskId: string, subId: string): Subtask | undefined {
  return appStore.getState().data.tasks.find((t) => t.id === taskId)?.subtasks.find((s) => s.id === subId);
}

export function toggleSubtask(taskId: string, subId: string) {
  const cur = peekSub(taskId, subId);
  // 带循环那条勾下去不是「完成」是「推进」，得说一句下一次是哪天——否则用户只看到它没被划掉
  const advanced = cur ? subAdvanceFor(cur, { done: !cur.done }) : null;
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) =>
      t.id === taskId
        ? { ...t, subtasks: t.subtasks.map((s) => (s.id === subId ? applySubPatch(s, { done: !s.done }) : s)) }
        : t,
    ),
  }), advanced ? { toast: advanceToast(advanced) } : undefined);
}

/** 子任务字段更新（自己的日期/优先级/标题；带 done 时连完成时刻一起管，见 applySubPatch）。
 *  勾的是一条带循环的（v8）就变成推进，提示语跟 toggleSubtask 同一句 */
export function updateSubtask(taskId: string, subId: string, patch: Partial<Subtask>) {
  if (patch.images) {
    const current = appStore.getState().data.tasks.find((t) => t.id === taskId)?.subtasks.find((s) => s.id === subId);
    if (current) {
      const error = imageListUpdateError(appStore.getState().data, taskImages(current.images), patch.images);
      if (error) throw new Error(error);
    }
  }
  const advanced = subAdvanceFor(peekSub(taskId, subId), patch);
  mutate((d) => ({
    ...d,
    tasks: d.tasks.map((t) =>
      t.id === taskId
        ? { ...t, subtasks: t.subtasks.map((s) => (s.id === subId ? applySubPatch(s, patch) : s)) }
        : t,
    ),
  }), advanced
    ? { toast: advanceToast(advanced) }
    : { coalesceKey: typingKey(`sub:${taskId}:${subId}`, patch) });
}

/** 删一条子任务 = 送进回收站（v7）。跟整件事一样只盖 deletedAt，30 天内在回收站里能恢复；
 *  进撤销栈、可撤销的提示都跟 deleteTasks 同一套。母任务的 updatedAt 由 mutate 顺手盖上，
 *  别的设备同步时整条跟着走。已经在回收站里的再删一次什么都不动（不压栈、不落盘） */
export function removeSubtask(taskId: string, subId: string) {
  const nowIso = new Date().toISOString();
  mutate((d) => {
    const t = d.tasks.find((x) => x.id === taskId);
    const s = t?.subtasks.find((x) => x.id === subId);
    if (!t || !s || s.deletedAt) return d;
    return {
      ...d,
      tasks: d.tasks.map((x) =>
        x.id === taskId
          ? { ...x, subtasks: x.subtasks.map((y) => (y.id === subId ? { ...y, deletedAt: nowIso } : y)) }
          : x,
      ),
    };
  }, { toast: "已删除" });
}

/** 从回收站里把一条子任务放回原处（清 deletedAt，别的字段一个不动） */
export function restoreSubtask(taskId: string, subId: string) {
  mutate((d) => {
    const t = d.tasks.find((x) => x.id === taskId);
    const s = t?.subtasks.find((x) => x.id === subId);
    if (!t || !s || !s.deletedAt) return d;
    return {
      ...d,
      tasks: d.tasks.map((x) =>
        x.id === taskId
          ? { ...x, subtasks: x.subtasks.map((y) => (y.id === subId ? { ...y, deletedAt: null } : y)) }
          : x,
      ),
    };
  });
}

/** 回收站里点「彻底删除」：真从母任务里抹掉这一条（仍进撤销栈，手滑了 Ctrl+Z 还能回来）。
 *  只认已经在回收站里的，活着的那条 id 对上也不动——跟 purgeTask 同一条规矩。
 *  不立墓碑：子任务跟着母任务整条同步，母任务盖了新戳，别的设备拿到的就是没有它的那份 */
export function purgeSubtask(taskId: string, subId: string) {
  mutate(
    (d) => {
      const t = d.tasks.find((x) => x.id === taskId);
      const s = t?.subtasks.find((x) => x.id === subId);
      if (!t || !s || !s.deletedAt) return d;
      return {
        ...d,
        tasks: d.tasks.map((x) => (x.id === taskId ? { ...x, subtasks: x.subtasks.filter((y) => y.id !== subId) } : x)),
      };
    },
    { toast: "已彻底删除" },
  );
}

// ---------- 清单 ----------

export function addList(name: string, color: string, icon?: string): string {
  const id = newId();
  mutate((d) => ({
    ...d,
    lists: [...d.lists, { id, name, color, ...(icon ? { icon } : {}), order: d.lists.length, updatedAt: new Date().toISOString() }],
  }));
  return id;
}

export function renameList(id: string, name: string) {
  mutate((d) => ({ ...d, lists: d.lists.map((l) => (l.id === id ? { ...l, name } : l)) }));
}

/** 一串东西里，把 dragId 挪到 overId **前面**；overId 给 null 就是挪到**队尾**。
 *  必须「先抽出再定位」：先算好目标下标再抽，往下拖时下标会因为抽走而错一格，
 *  结果就落到目标后面去了——跟界面上画在目标上边的那条落点线对不上。
 *
 *  为什么要有 null 这一档（v1.15.0）：「挪到某一行前面」这句话表达不了「排到最后一个」——
 *  手机上卡片能一路拖过最后一行，落下去却只能停在倒数第二格，看着就是没拖动。
 *  桌面那套 HTML5 拖拽只会传真行进来，不受影响 */
function moveBefore(order: string[], dragId: string, overId: string | null): string[] | null {
  const next = [...order];
  const from = next.indexOf(dragId);
  if (from < 0) return null;
  if (overId !== null && !next.includes(overId)) return null;
  next.splice(from, 1);
  const to = overId === null ? next.length : next.indexOf(overId);
  next.splice(to, 0, dragId);
  return next;
}

/** 把某张清单拖到另一张上面（overId 给 null = 拖到最后一个）。整组重新编号，order 只是「第几个」不带别的含义。
 *  清单的顺序跟着数据走（会同步到别的设备）——它是一条真记录，不是本机偏好。
 *  **进撤销栈**：拖错了 Ctrl+Z 撤的就该是这一下，不能让它去撤上一件不相干的事 */
export function moveList(dragId: string, overId: string | null) {
  if (dragId === overId) return;
  mutate((d) => {
    const sorted = [...d.lists].sort((a, b) => a.order - b.order).map((l) => l.id);
    const next = moveBefore(sorted, dragId, overId);
    if (!next) return d;
    const rank = new Map(next.map((id, i) => [id, i]));
    return { ...d, lists: d.lists.map((l) => (l.order === rank.get(l.id) ? l : { ...l, order: rank.get(l.id)! })) };
  }, { toast: "清单顺序已调整" });
}

/** 把某个需求方拖到另一个上面（overName 给 null = 拖到最后一个）。存进设置 = 每台设备各排各的（见 Settings.whoOrder）。
 *  设置不进撤销栈也不同步，所以这一下 Ctrl+Z 撤不回来——再拖回去就是了 */
export function moveWho(dragName: string, overName: string | null) {
  if (dragName === overName) return;
  const names = allWho(appStore.getState().data).map((w) => w.who);
  const next = moveBefore(names, dragName, overName);
  if (next) updateSettings({ whoOrder: next });
}

export function setListColor(id: string, color: string) {
  mutate((d) => ({ ...d, lists: d.lists.map((l) => (l.id === id ? { ...l, color } : l)) }));
}

/** 删除清单：里面的事变成「没有清单」（一件都不删）；正看着这张清单时把视图也带走，防止悬空 */
export function deleteList(id: string) {
  const at = new Date().toISOString();
  // 数一下要交代给用户的那个数——**在改之前数**，改完 listId 就都是 null 了。
  // 回收站里那些不算：用户看不见它们，报进去这个数就对不上了
  const n = appStore.getState().data.tasks.filter((t) => t.listId === id && !t.deletedAt).length;
  mutate(
    (d) => ({
      ...d,
      lists: d.lists.filter((l) => l.id !== id),
      tasks: d.tasks.map((t) => {
        const subtasks = t.subtasks.map((s) => s.listIds?.includes(id) ? { ...s, listIds: s.listIds.filter((x) => x !== id) } : s);
        const changedSub = subtasks.some((s, index) => s !== t.subtasks[index]);
        return t.listId === id || changedSub ? { ...t, listId: t.listId === id ? null : t.listId, ...(changedSub ? { subtasks } : {}) } : t;
      }),
      graveyard: bury(d.graveyard, [id], at),
    }),
    // 说它**真做**的那件事：事一件没删，只是不归这张清单了（跟手机上删清单那张纸同一套说法）
    { toast: n ? `清单已删除，${n} 件事变成没有清单` : "清单已删除" },
  );
  const ui = appStore.getState().ui;
  // 桌面上「随手记」这个视图 v1.11.2 起没了（换成「＋ 记一条」弹窗），删完清单没地方可去，
  // 就送去「计划」——那儿装的是所有没做完的事，刚从清单里放出来的这几件也在里面
  if (ui.view === "list" && ui.listId === id) navigate("plan");
}

// ---------- 专注 ----------

export function logFocus(taskId: string | null, minutes: number) {
  if (minutes <= 0) return;
  const date = todayYMD();
  mutate(
    (d) => ({
      ...d,
      sessions: [...d.sessions, { taskId, date, minutes, startedAt: new Date().toISOString() }],
      tasks: taskId
        ? d.tasks.map((t) => (t.id === taskId ? { ...t, focusMinutes: t.focusMinutes + minutes } : t))
        : d.tasks,
    }),
    { skipUndo: true },
  );
}

// ---------- 设置 ----------

export function updateSettings(patch: Partial<Settings>) {
  mutate((d) => ({ ...d, settings: { ...d.settings, ...patch } }), { skipUndo: true });
}

/** 名字和头像（跟着账号走，读写口径都在 core/profile.ts，界面别直接调这个）。
 *  跟设置一样**不进撤销栈**：Ctrl+Z 撤的是事，不该把刚换的头像也撤回去（undo 里也嫁接了这一样） */
export function setProfiles(profiles: NonNullable<AppData["profiles"]>) {
  mutate((d) => ({ ...d, profiles }), { skipUndo: true });
}

// ---------- UI 动作 ----------

export function navigate(view: ViewId, extra?: { listId?: string | null; who?: string | null; tag?: string | null }) {
  const ui = appStore.getState().ui;
  appStore.setState({
    ui: {
      ...ui, view,
      listId: extra?.listId ?? null,
      who: extra?.who ?? null,
      tag: extra?.tag ?? null,
      expandedId: null, selectedIds: [],
    },
  });
}

/** 这件事的子任务链现在是收起的吗 */
export function isChainFolded(ui: UIState, taskId: string): boolean {
  return ui.foldExcept.includes(taskId) ? !ui.foldAll : ui.foldAll;
}

/** 总开关：全部收起 / 全部摊开。切换时把单条的例外清掉，否则用户点完发现还有几条没听话 */
export function setFoldAll(v: boolean) {
  const ui = appStore.getState().ui;
  saveFold(v, []);
  appStore.setState({ ui: { ...ui, foldAll: v, foldExcept: [] } });
}

/** 这件事有没有「子任务链」可折——未完成且没放弃的子任务两条以上（判据跟 openRows 一致）。
 *  给 App.tsx 的 ←/→ 把关用：那是全局键，选中的多半是普通任务，
 *  不挡的话 foldExcept 会被一堆压根没有子任务的 id 撑大，而那份是要落 localStorage 的。
 *  折叠状态本身仍然按任务记、跟数据无关，所以这个判断只放在**入口**，不放进 setChainFolded */
export function hasChain(taskId: string): boolean {
  const t = appStore.getState().data.tasks.find((x) => x.id === taskId);
  return !!t && aliveSubtasks(t).filter((s) => !s.done && !s.droppedAt).length >= 2;
}

/** 把这件事的链**摆到**指定状态（不是 toggle）。键盘 ←/→ 用：
 *  连按 ← 得一直是「收着」，第二下不能又给摊开。已经是那个状态就一个字节都不写 */
export function setChainFolded(taskId: string, folded: boolean) {
  const ui = appStore.getState().ui;
  if (isChainFolded(ui, taskId) === folded) return;
  const next = ui.foldExcept.includes(taskId)
    ? ui.foldExcept.filter((x) => x !== taskId)
    : [...ui.foldExcept, taskId];
  saveFold(ui.foldAll, next);
  appStore.setState({ ui: { ...ui, foldExcept: next } });
}

/** 单条的小三角：跟总开关反着来 */
export function toggleChain(taskId: string) {
  const ui = appStore.getState().ui;
  setChainFolded(taskId, !isChainFolded(ui, taskId));
}

export function expandTask(id: string | null) {
  const ui = appStore.getState().ui;
  appStore.setState({ ui: { ...ui, expandedId: id } });
}

export function setSelection(ids: string[]) {
  const ui = appStore.getState().ui;
  appStore.setState({ ui: { ...ui, selectedIds: ids } });
}

export function clearSelection() {
  const ui = appStore.getState().ui;
  if (ui.selectedIds.length) appStore.setState({ ui: { ...ui, selectedIds: [] } });
}

export function setSearchOpen(open: boolean) {
  const ui = appStore.getState().ui;
  appStore.setState({ ui: { ...ui, searchOpen: open, paletteOpen: false } });
}

export function setPaletteOpen(open: boolean) {
  const ui = appStore.getState().ui;
  appStore.setState({ ui: { ...ui, paletteOpen: open, searchOpen: false } });
}

export function setChangelogOpen(open: boolean) {
  const ui = appStore.getState().ui;
  appStore.setState({ ui: { ...ui, changelogOpen: open } });
}

/** 居中的「记一条」弹窗开/关。侧栏那颗按钮、Ctrl+1、命令面板都走这一个口 */
export function setQuickAddOpen(open: boolean) {
  const ui = appStore.getState().ui;
  if (ui.quickAddOpen === open) return;
  appStore.setState({ ui: { ...ui, quickAddOpen: open } });
}

export function setFocusState(patch: Partial<FocusState>) {
  appStore.setState({ focus: { ...appStore.getState().focus, ...patch } });
}

export function openCtxMenu(
  x: number, y: number, ids: string[], sub?: { taskId: string; subId: string } | null,
  opts: { whole?: boolean } = {},
) {
  const ui = appStore.getState().ui;
  appStore.setState({ ui: { ...ui, ctxMenu: { x, y, ids, sub: sub ?? null, whole: !!opts.whole } } });
}

export function closeCtxMenu() {
  const ui = appStore.getState().ui;
  if (ui.ctxMenu) appStore.setState({ ui: { ...ui, ctxMenu: null } });
}

// ---------- 派生查询（UI 共用；返回未删除任务） ----------
//
// 下面几个只吃 tasks（allWho 还要 settings.whoOrder），参数类型就写成 Pick 而不是整份 AppData：
// 界面那边才能只订阅自己真用到的那两三片，而不是整份数据一变就跟着重算一遍（v1.9.0 · B8）。
// 传整份 AppData 进来照样合法，老调用点一个都不用改。

/** 没删的**普通事**。习惯是另一个分类，不该混进今天/计划/全部/日历/四象限——
 *  它不会逾期、也没有「做完就没了」，混进去只会把这些视图搅乱。想要习惯用 aliveHabits */
export function aliveTasks(d: Pick<AppData, "tasks">): Task[] {
  return d.tasks.filter((t) => !t.deletedAt && t.kind !== "habit");
}

/** 没删的习惯 */
export function aliveHabits(d: Pick<AppData, "tasks">): Task[] {
  return d.tasks.filter((t) => !t.deletedAt && t.kind === "habit");
}

/** 普通事 + 习惯。搜索这类「找东西」的场景用它——按名字找当然要能找到习惯 */
export function aliveAll(d: Pick<AppData, "tasks">): Task[] {
  return d.tasks.filter((t) => !t.deletedAt);
}

/** 没删的子任务（v7 起子任务也进回收站，见 model.Subtask.deletedAt）。
 *  凡是「这件事有哪几步」的语义——拆行、计数、折叠链、搜索、任务卡 / 详情页里那两堆、
 *  循环推进时复制到副本里的——一律从这儿取，**别各处手写 `!s.deletedAt`**。
 *  回收站页要的正相反，见 trashedSubtaskRows */
export function aliveSubtasks(t: Pick<Task, "subtasks">): Subtask[] {
  return t.subtasks.filter((s) => !s.deletedAt);
}

/** 回收站里单列的子任务行：母任务还活着、只有这一步被删掉的那些。
 *  母任务整件事在回收站里时它的子任务**不单列**——跟着母任务走，恢复母任务就一起回来。
 *  按删除时间倒着排，跟整件事那一列同口径（最近删的在上面） */
export function trashedSubtaskRows(d: Pick<AppData, "tasks">): DateRow[] {
  const rows: DateRow[] = [];
  for (const t of aliveAll(d)) {
    for (const s of t.subtasks) if (s.deletedAt) rows.push({ task: t, sub: s });
  }
  return rows.sort((a, b) => ((a.sub!.deletedAt ?? "") < (b.sub!.deletedAt ?? "") ? 1 : -1));
}

/** 今天要打的卡（按未打卡在前排好）。今天不用做的习惯也在里面，由界面自己分区 */
export function habitsForToday(d: AppData, today = todayYMD()): Task[] {
  return sortHabitsForDay(aliveHabits(d), today);
}

/** 今天还欠着几个卡——侧栏「习惯」后面那个数字 */
export function habitsOpenToday(d: Pick<AppData, "tasks">, today = todayYMD()): number {
  return aliveHabits(d).filter((h) => isDueOn(h, today) && !doneOn(h, today)).length;
}

/** 日期视图的统一行：母任务本身，或它的某个未完成子任务（sub 非 null 时） */
export interface DateRow {
  task: Task;
  sub: Subtask | null;
}

/** 归类页与角标共用：母归类命中只列母任务；仅子追加命中时单列相应子任务。 */
export function categoryRows(d: Pick<AppData, "tasks">, category: { listId?: string | null; who?: string | null }): DateRow[] {
  const rows: DateRow[] = [];
  for (const task of aliveTasks(d)) {
    if (task.done || task.droppedAt) continue;
    const parentMatch = category.listId ? task.listId === category.listId : !!category.who && task.who.includes(category.who);
    if (parentMatch) {
      rows.push({ task, sub: null });
      continue;
    }
    for (const sub of aliveSubtasks(task)) {
      if (sub.done || sub.droppedAt) continue;
      const match = category.listId ? sub.listIds?.includes(category.listId) : !!category.who && sub.who?.includes(category.who);
      if (match) rows.push({ task, sub });
    }
  }
  return rows;
}

/** 母任务身上「日期这一摊」。收窄成结构类型而不是整个 Task：
 *  任务卡、手机详情页手边就有 task，直接传进去即可；单测也不必为了排个序造一整件事 */
export interface DueOwner {
  due: string | null;
  dueTime: string | null;
  /** 排子任务时用到继承的重要性；只比较日期的旧调用方可以不传。 */
  priority?: Priority;
}

/** 子任务的生效日期：自己填了用自己的，没填 = 继承母任务的（界面上显示的就是这个）。
 *  **全仓只此一处**——rowDue 和任务卡里的排序都走它。这两处口径分过一次家，
 *  结果就是「显示 9月11日、排序当没日期」，同一天的两条子任务被隔开（2026-09-07 用户报） */
export function subDue(s: Subtask, parent: DueOwner): string | null {
  return s.due ?? parent.due;
}

/** 子任务的生效时间。自己排了别的日子就不再继承母任务的钟点——那个钟点是给母任务那天的 */
export function subTime(s: Subtask, parent: DueOwner): string | null {
  if (s.due) return s.dueTime ?? null;
  return s.dueTime ?? parent.dueTime;
}

/** 行的有效日期。母任务用整件事的显示日期；子任务只继承母任务手排的日期。 */
export function rowDue(r: DateRow): string | null {
  return r.sub ? subDue(r.sub, r.task) : taskDue(r.task);
}

/** 行的有效时间。口径见 subTime */
export function rowTime(r: DateRow): string | null {
  return r.sub ? subTime(r.sub, r.task) : taskTime(r.task);
}

/** 子任务的有效重要性；null/undefined才继承，显式0仍是无重要性。 */
export function subPriority(sub: Subtask, parent: Pick<DueOwner, "priority">): Priority {
  return sub.priority ?? parent.priority ?? 0;
}

/** 行的有效重要性。子任务没填 = 继承母任务 */
export function rowPriority(r: DateRow): Priority {
  return r.sub ? subPriority(r.sub, r.task) : r.task.priority;
}

/** 已完成子任务攒到这个数，任务卡里那堆默认收起。
 *  沿用侧栏 PEEK=3 的口径：1-2 条直接摊开，收起反而多让人点一次 */
export const SUB_DONE_PEEK = 3;

/** 任务卡里把子任务分成「还欠着的」和「做完的」两堆。
 *  待办按生效日期/钟点升序、同刻重要性降序；已完成仍按实际完成时刻倒序。
 *  只管显示，存的那份数组不重排。 */
export function splitSubtasks(subs: Subtask[], parent: DueOwner): { open: Subtask[]; done: Subtask[] } {
  // 没做完的按**生效日期**排（用户 2026-09-03：「子任务按照时间顺序自动排列」）：
  // 自己填了日期的用自己的，没填的用母任务的——跟这一条在屏幕上显示的日期是同一个数，
  // 走 subDue/subTime/subPriority，与列表显示同源。无日期沉底，同日有钟点的在前；
  // 完全同一时间再比有效重要性，同键才保留原序（与日期行的time模式共用比较器）。
  // 做完的按实际完成时刻倒序；同刻或缺少时刻保持原先后，不借创建或编辑时间。
  // 回收站里的（deletedAt 非空，v7）两堆都不进：调用方传的是整条 task.subtasks，
  // 在这儿统一挡掉，任务卡和手机详情页就不用各自记得过一遍 aliveSubtasks
  const open = subs
    .filter((s) => !s.done && !s.deletedAt)
    .map((s, i) => ({ s, i, schedule: { due: subDue(s, parent), time: subTime(s, parent), priority: subPriority(s, parent) } }))
    .sort((a, b) => comparePendingSchedule(a.schedule, b.schedule) || a.i - b.i)
    .map((x) => x.s);
  return { open, done: subs.filter((s) => s.done && !s.deletedAt).sort((a, b) => compareCompletedAt(a.doneAt, b.doneAt)) };
}

/** 已完成那堆默不默认收起。
 *  「还有没做完的」是必要前提：一件事整个做完之后（「已完成」视图里点开的卡片就是这样），
 *  再折叠的话卡片里一条子任务都看不见，只剩一行「显示已完成 N」 */
export function foldDoneSubs(subs: Subtask[]): boolean {
  // 这里只数个数，不关心谁排在谁前面，所以**不走 splitSubtasks**：
  // 那个函数现在要知道母任务的日期才排得了序，为了数两个数硬造一个母任务反而更容易写错。
  // 唯一要跟它对齐的是「回收站里的两堆都不算」——照旧
  const alive = subs.filter((s) => !s.deletedAt);
  const done = alive.filter((s) => s.done).length;
  return done >= SUB_DONE_PEEK && alive.length - done > 0;
}

/** 未完成的事在日期/总览视图里怎么占行。
 *  用户口径：「有子任务的把重要级和截止日期挪到子任务，默认等于母任务，总任务排序时分开排」——
 *  所以有未完成子任务的任务**分拆**成一行一个子任务（母任务行收起，子任务行自带「母 › 子」前缀），
 *  子任务各自按继承或自填的日期/重要性独立参与排序；子任务全做完后母任务行才回来收尾。
 *
 *  放弃的一律不出现——不管是整件事放弃了，还是只放弃了其中一步。它们退出今天/计划/四象限/日历，
 *  去「已完成」里那个「放弃的」筛子下面待着。 */
export function openRows(d: Pick<AppData, "tasks">): DateRow[] {
  const rows: DateRow[] = [];
  for (const t of aliveTasks(d)) {
    if (t.done || t.droppedAt) continue;
    const openSubs = aliveSubtasks(t).filter((s) => !s.done && !s.droppedAt);
    if (openSubs.length === 0) {
      rows.push({ task: t, sub: null });
      continue;
    }
    for (const s of openSubs) rows.push({ task: t, sub: s });
  }
  return rows;
}

/** 做完的事怎么占行——openRows 的对偶。
 *  已完成的子任务各出一行（显示成「母 › 子」），母任务 done=true 时**也**出一行，
 *  代表「这件事本身收尾了」。所以一件有子任务的事做完之后，
 *  在「已完成」里既看得到每一步是哪天做的，也看得到收尾那一下。
 *  母任务没做完但子任务勾了几条（很常见）同样在这里现身，不用等整件事做完。 */
export function doneRows(d: AppData): DateRow[] {
  const rows: DateRow[] = [];
  for (const t of aliveTasks(d)) {
    for (const s of aliveSubtasks(t)) if (s.done) rows.push({ task: t, sub: s });
    if (t.done) rows.push({ task: t, sub: null });
  }
  return rows;
}

/** 这一行是哪一刻做完的（ISO）。子任务优先用自己的完成时刻；
 *  加 doneAt 之前就已经勾掉的老子任务没有这个戳，回落到母任务的 doneAt，
 *  再没有就拿创建时刻顶——**这一档纯粹是为了排序有个位置**，不是真的完成时刻，
 *  用之前先问 rowDoneGuessed：凡是猜出来的日子都不许当成完成记录展示。
 *  **不为这批老数据单开「不知道哪天」分组**：那一组只会越攒越大，还谁也修不了它。 */
export function rowDoneAt(r: DateRow): string {
  return r.sub ? r.sub.doneAt ?? r.task.doneAt ?? r.task.createdAt : r.task.doneAt ?? r.task.createdAt;
}

/** 这一行的完成时刻是「猜的」还是真有。子任务自己没戳、母任务也没戳，
 *  rowDoneAt 只能拿母任务的创建时刻顶——那天用户其实什么都没做完。
 *  这类行的去处：日历一条都不落格（否则凭空多出完成记录，绿点数字也跟着虚高）；
 *  「已完成」视图照旧显示（不显示用户会以为东西不见了），但排在最后一组的尾部，
 *  且不写「完成 X月X日」——宁可不说，也不编一个日期。 */
export function rowDoneGuessed(r: DateRow): boolean {
  return !!r.sub && !r.sub.doneAt && !r.task.doneAt;
}

/** 这一行归到哪一天（本地 'YYYY-MM-DD'）。doneAt 存的是 UTC ISO，必须转回本地再归日，
 *  否则本地 0-8 点做完的会归到昨天。「已完成」视图和日历的已完成桶共用这一个函数，
 *  不许各写一遍——两处口径一旦分家，同一件事在两个页面会落在不同的日子 */
export function rowDoneDay(r: DateRow): string {
  return toYMD(new Date(rowDoneAt(r)));
}

/** 放弃的事怎么占行——doneRows 的另一面，规则逐条对应：
 *  放弃掉的子任务各出一行（「母 › 子」），母任务自己被放弃时也出一行。
 *  **单独一个函数、不并进 doneRows**：日历只画做完的，并进去就会在日历上多出放弃的条目 */
export function droppedRows(d: AppData): DateRow[] {
  const rows: DateRow[] = [];
  for (const t of aliveTasks(d)) {
    // `&& !done` 是道防线，不是业务规则：写入口那边两者互斥，但手改过的 JSON、
    // 别处导进来的数据可能两个标记都带着。真撞上就**认完成**——
    // 否则「已完成」切到「全部」时同一行会被画两次，React 的 key 当场撞车
    for (const s of aliveSubtasks(t)) if (s.droppedAt && !s.done) rows.push({ task: t, sub: s });
    if (t.droppedAt && !t.done) rows.push({ task: t, sub: null });
  }
  return rows;
}

/** 这一行是「放弃」的吗。行的口径：子任务行看子任务自己，母任务行看母任务 */
export function rowDropped(r: DateRow): boolean {
  return r.sub ? !!r.sub.droppedAt : !!r.task.droppedAt;
}

/** 这一行是哪一刻放弃的（ISO）。跟 rowDoneAt 同形，但**不需要「猜」那一档**：
 *  droppedAt 是这一版才有的字段，凡是有放弃标记的都必定带着时刻，没有来历不明的老数据 */
export function rowDroppedAt(r: DateRow): string {
  return (r.sub ? r.sub.droppedAt : null) ?? r.task.droppedAt ?? r.task.createdAt;
}

/** 这一行放弃在哪一天（本地 'YYYY-MM-DD'）。同 rowDoneDay，UTC ISO 要转回本地再归日 */
export function rowDroppedDay(r: DateRow): string {
  return toYMD(new Date(rowDroppedAt(r)));
}

/** 一批行里涉及的任务 id，按出现顺序去重。分拆后一件事会占好几行，
 *  但「选中 / 键盘上下 / 计数到底有几件事」都必须按件算，不能按行算 */
export function rowTaskIds(rows: DateRow[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows) {
    if (seen.has(r.task.id)) continue;
    seen.add(r.task.id);
    out.push(r.task.id);
  }
  return out;
}

/** 排序：time = 时间优先（同时间按重要性）；priority = 重要性优先（同级按时间）。无日期的都排最后 */
export function sortRows(rows: DateRow[], mode: "time" | "priority"): DateRow[] {
  const key = (r: DateRow) => dueSortKey(rowDue(r), rowTime(r));
  // 同一件事的几个子任务行挤在一起时，按它们在任务里的先后排，不然顺序看运气
  const subIdx = (r: DateRow) => (r.sub ? r.task.subtasks.findIndex((s) => s.id === r.sub!.id) : -1);
  return [...rows].sort((a, b) => {
    if (mode === "priority") {
      if (rowPriority(a) !== rowPriority(b)) return rowPriority(b) - rowPriority(a);
      const ka = key(a), kb = key(b);
      if (ka !== kb) return ka < kb ? -1 : 1;
    } else {
      const order = comparePendingSchedule(
        { due: rowDue(a), time: rowTime(a), priority: rowPriority(a) },
        { due: rowDue(b), time: rowTime(b), priority: rowPriority(b) },
      );
      if (order) return order;
    }
    if (a.task.order !== b.task.order) return a.task.order - b.task.order;
    return subIdx(a) - subIdx(b);
  });
}

export function tasksForToday(d: AppData, today = todayYMD()): { overdue: DateRow[]; todays: DateRow[]; doneToday: Task[] } {
  const mode = d.settings.sortMode;
  const rows = openRows(d);
  const overdue = sortRows(rows.filter((r) => { const due = rowDue(r); return due && cmpYMD(due, today) < 0; }), mode);
  const todays = sortRows(rows.filter((r) => rowDue(r) === today), mode);
  const doneToday = aliveTasks(d)
    // doneAt 是 UTC ISO，必须转回本地日期再归日，否则本地 0-8 点完成的会归到昨天
    .filter((t) => t.done && t.doneAt && toYMD(new Date(t.doneAt)) === today)
    .sort((a, b) => compareCompletedAt(a.doneAt, b.doneAt));
  return { overdue, todays, doneToday };
}

/** 旧比较器：仍被四象限等纯任务列表使用 */
export function byPriorityThenOrder(a: Task, b: Task): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  const at = taskTime(a) ?? "99:99";
  const bt = taskTime(b) ?? "99:99";
  if (at !== bt) return at < bt ? -1 : 1;
  return a.order - b.order;
}

/** 任务列表按设置排序（不含子任务行的场景用） */
export function sortTasks(tasks: Task[], mode: "time" | "priority"): Task[] {
  return sortRows(tasks.map((t) => ({ task: t, sub: null })), mode).map((r) => r.task);
}

/** 需求方列表。一件事挂了几个人，就在这几个人名下各算一次。
 *  排过序（侧栏拖过）就照手排的来，没排过的接在后面按未完成数降序——
 *  否则手排完一加新任务，顺序又自己跳回去了 */
export function allWho(d: Pick<AppData, "tasks" | "settings">): { who: string; open: number }[] {
  const map = new Map<string, number>();
  // 点 ＋ 预建的人还没有任务，也应该留在侧栏和补全候选里。
  for (const who of Object.keys(d.settings.whoAppearance ?? {})) if (who.trim()) map.set(who, 0);
  for (const t of aliveTasks(d)) {
    // 放弃跟完成同一个口径（v1.9.0 收口）：两种都是「了结了」，都不算未完成。
    // 这个数跟统计页 byWho 的 open 栏、跟点进去看到的条数是同一个算法，三处不许再劈叉
    for (const w of t.who) map.set(w, (map.get(w) ?? 0) + (t.done || t.droppedAt ? 0 : 1));
    for (const sub of t.subtasks) {
      if (sub.deletedAt) continue;
      for (const w of sub.who ?? []) {
        if (t.who.includes(w)) continue;
        map.set(w, (map.get(w) ?? 0) + (t.done || t.droppedAt || sub.done || sub.droppedAt ? 0 : 1));
      }
    }
  }
  const all = [...map.entries()]
    .map(([who, open]) => ({ who, open }))
    .sort((a, b) => b.open - a.open || (a.who < b.who ? -1 : a.who > b.who ? 1 : 0));
  const order = d.settings.whoOrder ?? [];
  if (order.length === 0) return all;
  const rank = new Map(order.map((w, i) => [w, i]));
  const ranked = all.filter((x) => rank.has(x.who)).sort((a, b) => rank.get(a.who)! - rank.get(b.who)!);
  return [...ranked, ...all.filter((x) => !rank.has(x.who))];
}

export function allTags(d: Pick<AppData, "tasks">): { tag: string; open: number }[] {
  const map = new Map<string, number>();
  for (const t of aliveTasks(d)) {
    // 放弃跟完成同一个口径，理由同 allWho
    if (t.done || t.droppedAt) continue;
    for (const tag of t.tags) map.set(tag, (map.get(tag) ?? 0) + 1);
  }
  return [...map.entries()].map(([tag, open]) => ({ tag, open })).sort((a, b) => b.open - a.open);
}
