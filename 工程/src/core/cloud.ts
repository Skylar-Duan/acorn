// 云账号与同步。UI 只跟这里打交道，不直接碰网络。
//
// 同步一次干三件事：拉云端那份 → 跟本机合（merge.ts）→ 把合完的推回去。
// 推的时候要报「我是基于第几版改的」，对不上说明另一台设备先推过了——
// 服务器把最新那版退回来，这里再合一次重推，最多试三轮。
//
// 什么时候会同步：登录后、应用启动时、数据改完静置几秒、退出前。
// 离线、服务器挂了、令牌过期 —— 一律不影响本地使用，本地数据永远是权威。

import type { AppData } from "./model";
import { APP_VERSION, DATA_VERSION, READ_ONLY_FROM } from "./model";
import { displayVersion } from "./version";
import { mergeData } from "./merge";
import { pack, unpack } from "./transfer";
import type { ReadOnlyBook } from "./transfer";
import { inTauri } from "./persist";
import { plusMetadataReceiver } from "./plus";
import { restoreLocalOnlyImages, toCloudData } from "./imageLibrary";
import { cleanupImagesForActiveAccount } from "./imageRetention";

/** 服务器地址。构建时可用 VITE_ACORN_API 覆盖（自建服务器 / 本地联调） */
export const API_BASE: string =
  (import.meta.env?.VITE_ACORN_API as string | undefined)?.replace(/\/+$/, "") ||
  "https://acorn.cdpandas.com";

/** 这台设备认得的数据版本。比它新的数据**照常收下**（v1.9.1）——
 *  本机看不见的字段原样保留、原样推回去，这个数字只用来在界面上说清「你看到的可能不全」 */
export const CLIENT_SCHEMA = DATA_VERSION;

const AUTH_LS_KEY = "acorn-auth";
let sessionSaveQueue: Promise<void> = Promise.resolve();
const SYNC_TIMEOUT_MS = 20000;
/** 大账本的收发和响应正文共用一个超时，账号请求仍保持较短等待。 */
export const VAULT_TRANSFER_TIMEOUT_MS = 120000;

export interface Session {
  token: string;
  email: string;
  /** 上次成功同步时，云端那份的版本号 */
  rev: number;
  /** 上次成功同步的时刻 ISO */
  syncedAt: string | null;
}

export type SyncPhase = "off" | "idle" | "syncing" | "error";

export interface SyncState {
  session: Session | null;
  phase: SyncPhase;
  /** 给用户看的一句话 */
  message: string;
  lastError: string | null;
}

// ---------- 凭据存取（永远不进 data.json，不参与同步与导出） ----------

async function inv<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export async function loadSession(): Promise<Session | null> {
  try {
    await sessionSaveQueue.catch(() => {});
    const raw = inTauri
      ? await inv<string | null>("load_auth")
      : localStorage.getItem(AUTH_LS_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    return typeof s?.token === "string" && s.token ? s : null;
  } catch {
    return null;
  }
}

export async function saveSession(s: Session | null): Promise<void> {
  const text = s ? JSON.stringify(s) : null;
  sessionSaveQueue = sessionSaveQueue.catch(() => {}).then(async () => {
    if (inTauri) { await inv("save_auth", { json: text }); return; }
    if (text) localStorage.setItem(AUTH_LS_KEY, text);
    else localStorage.removeItem(AUTH_LS_KEY);
  });
  await sessionSaveQueue;
}

// ---------- HTTP ----------

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly slug: string,
    message: string,
  ) {
    super(message);
  }
  /** 令牌不认了：要用户重新登录。**只认 401**——
   *  503 account_unavailable 是 cdpandas 账号服务连不上（2026-09-21 账号合并后才有），
   *  不是令牌的问题，当成要重新登录就会把好好的登录态白白断掉 */
  get needsLogin(): boolean {
    return this.status === 401;
  }
}

async function call<T>(
  path: string,
  opts: { method?: string; body?: unknown; token?: string } = {},
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), path === "/api/sync" ? VAULT_TRANSFER_TIMEOUT_MS : SYNC_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: opts.method ?? "GET",
      headers: {
        ...(opts.body ? { "Content-Type": "application/json" } : {}),
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let body: unknown = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!res.ok) {
      const b = (body ?? {}) as { error?: string; message?: string };
      throw new ApiError(res.status, b.error ?? "error", b.message ?? `服务器出错（${res.status}）`);
    }
    return body as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, "offline", ctrl.signal.aborted
      ? (path === "/api/sync" ? "同步等待超时，本机数据已保留，稍后再试" : "连接超时，稍后再试")
      : "连不上服务器，这次没有同步");
  } finally {
    clearTimeout(timer);
  }
}

// ---------- 账号 ----------

interface TokenOut {
  token: string;
  email: string;
  rev: number;
}

function toSession(t: TokenOut): Session {
  return { token: t.token, email: t.email, rev: t.rev, syncedAt: null };
}

export async function register(email: string, password: string): Promise<void> {
  await call("/api/auth/register", { method: "POST", body: { email, password } });
}

export async function resendCode(email: string): Promise<void> {
  await call("/api/auth/resend", { method: "POST", body: { email } });
}

export async function verify(email: string, code: string): Promise<Session> {
  return toSession(await call<TokenOut>("/api/auth/verify", { method: "POST", body: { email, code } }));
}

export async function login(email: string, password: string): Promise<Session> {
  return toSession(await call<TokenOut>("/api/auth/login", { method: "POST", body: { email, password } }));
}

export async function forgot(email: string): Promise<void> {
  await call("/api/auth/forgot", { method: "POST", body: { email } });
}

export async function resetPassword(email: string, code: string, password: string): Promise<Session> {
  return toSession(
    await call<TokenOut>("/api/auth/reset", { method: "POST", body: { email, code, password } }),
  );
}

/** 注销的回话。账号并进 cdpandas 之后（2026-09-21）服务端会说清「只删了橡果这边」：
 *  cdpandasAccountKept = true 表示 cdpandas 账号还在。老服务器回的是空的，两项都没有 */
export interface DeleteOut {
  deleted?: boolean;
  scope?: "acorn";
  cdpandasAccountKept?: boolean;
  deletedData?: string[];
  retainedData?: string[];
  message?: string;
}

export async function deleteAccount(token: string): Promise<DeleteOut> {
  return (await call<DeleteOut | null>("/api/account", { method: "DELETE", token })) ?? {};
}

export interface RemoteInfo {
  email: string;
  rev: number;
  updatedAt: string | null;
  device: string;
  hasData: boolean;
  /** 下面几项是账号并进 cdpandas 之后才有的（2026-09-21）。老服务器不给，一律当没有 */
  /** 管理员（橡果自己名单里的，或 cdpandas 说是管理员的） */
  isAdmin?: boolean;
  /** 能不能看大家的反馈（比 isAdmin 严：cdpandas 给的管理员身份要是近期登录时确认过的） */
  feedbackAdmin?: boolean;
  /** cdpandas 账号上的名字，没设过是 null */
  displayName?: string | null;
  /** 账号在哪边管：「cdpandas」= 改密码走忘记密码，注销只删橡果这边 */
  account?: string;
  /** Plus账号资格；旧服务端的ultra字段只用于兼容升级。 */
  plus?: boolean;
  ultra?: boolean;
  plusCanToggle?: boolean;
}

export async function whoAmI(token: string): Promise<RemoteInfo> {
  const receive = plusMetadataReceiver(token);
  const info = await call<RemoteInfo>("/api/me", { token });
  receive(info);
  return info;
}

// ---------- 反馈 ----------

/** 反馈发出去时带的几样：写了什么、从哪一端、哪个版本、哪台设备。
 *  端只认 desktop / android / web 三个字（服务端白名单） */
export interface FeedbackIn {
  text: string;
  platform: "desktop" | "android" | "web";
  version: string;
  device: string;
}

export async function submitFeedback(token: string, body: FeedbackIn): Promise<{ id?: number; message?: string }> {
  return (await call<{ id?: number; message?: string } | null>("/api/feedback", { method: "POST", token, body })) ?? {};
}

// ---------- 同步 ----------

interface PullOut {
  rev: number;
  data: unknown | null;
  updatedAt: string | null;
  /** 云端那份的模型版本（服务端 GET /api/sync 一并给）。
   *  暂不往上抛：合并后 data.version 已经取了两边的 max，落盘后下次启动
   *  persist.loadData 自然会报 tooNew，提示条照样出得来 */
  schema?: number;
}

interface ConflictBody {
  rev: number;
  data: unknown | null;
}

/** 这台机器叫什么——纯粹是给「上次是哪台设备同步的」看的，不参与任何判断 */
export function deviceName(): string {
  if (typeof navigator === "undefined") return "unknown";
  const ua = navigator.userAgent;
  const os = /Android/i.test(ua)
    ? "Android"
    : /Windows/i.test(ua)
      ? "Windows"
      : /Mac/i.test(ua)
        ? "Mac"
        : /Linux/i.test(ua)
          ? "Linux"
          : "其他";
  return `${os} · 橡果 ${displayVersion()}`;
}

/** 解开云端信封。新格式原样交给只读界面，旧格式供合并使用。 */
function unpackRemote(raw: unknown) {
  if (raw == null) return null;
  const r = unpack(raw);
  if (!r.ok) return null;
  return r;
}

/** 只拉不合也不推：把云端那份原样解出来。
 *  「从云端覆盖本机」那条恢复路径专用——它要的就是**云端原样**，
 *  走 syncOnce 会先跟本机合一遍，本机多出来的东西反而会被推上云，那不是覆盖。
 *  云端还没有数据时 data 是 null，调用方必须据此中止，绝不能拿空的去覆盖本机。 */
export async function pullOnly(
  session: Session,
  local?: AppData,
): Promise<{ rev: number; data: AppData | null; updatedAt: string | null; readOnlyBook?: ReadOnlyBook }> {
  const pulled = await call<PullOut>("/api/sync", { token: session.token });
  const remote = unpackRemote(pulled.data);
  const data = remote?.data ?? null;
  return {
    rev: pulled.rev, updatedAt: pulled.updatedAt,
    data: data && local && !remote?.readOnlyBook ? restoreLocalOnlyImages(data, local) : data,
    ...(remote?.readOnlyBook && { readOnlyBook: remote.readOnlyBook }),
  };
}

export interface SyncOutcome {
  rev: number;
  data: AppData;
  /** 本机数据有没有被这次同步改动过（没改就不用重新落盘） */
  changed: boolean;
  summary: { added: number; updated: number; removed: number };
  readOnlyBook?: ReadOnlyBook;
}

/**
 * 同步一轮。传进来本机当前数据，返回合并后的数据与新版本号。
 * 调用方负责把返回的数据写回 store 与磁盘。
 */
export async function syncOnce(session: Session, local: AppData, canPush = () => true): Promise<SyncOutcome> {
  let mergedLocal = local;
  let summary = { added: 0, updated: 0, removed: 0 };
  let changed = false;
  let baseRev: number;

  const pulled = await call<PullOut>("/api/sync", { token: session.token });
  const remote = unpackRemote(pulled.data);
  baseRev = pulled.rev;
  const withoutPush = (book?: ReadOnlyBook): SyncOutcome => ({
    rev: baseRev, data: local, changed: false, summary: { added: 0, updated: 0, removed: 0 },
    ...(book && { readOnlyBook: book }),
  });
  if (remote?.readOnlyBook || local.version >= READ_ONLY_FROM || !canPush()) return withoutPush(remote?.readOnlyBook);

  if (remote !== null) {
    const m = mergeData(mergedLocal, remote.data);
    mergedLocal = m.data;
    summary = m.summary;
    changed = m.summary.added + m.summary.updated + m.summary.removed > 0;
  }

  // 最多试三轮：每轮之间只可能插进来别的设备的一次推送
  for (let attempt = 0; attempt < 3; attempt++) {
    if (mergedLocal.version >= READ_ONLY_FROM || !canPush()) return withoutPush();
    // 每次合并（含409重试）后重新判定，未完成引用一处也不能清；控制表随本机结果保留。
    const cleaned = cleanupImagesForActiveAccount(mergedLocal, session.email);
    changed = changed || cleaned !== mergedLocal;
    mergedLocal = cleaned;
    try {
      const out = await call<{ rev: number }>("/api/sync", {
        method: "PUT",
        token: session.token,
        body: {
          base_rev: baseRev,
          data: pack(toCloudData(mergedLocal), APP_VERSION),
          device: deviceName(),
        },
      });
      return { rev: out.rev, data: mergedLocal, changed, summary };
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) throw e;
      // 有人先我一步：把它那版合进来，用它的版本号再推
      const latest = await call<PullOut>("/api/sync", { token: session.token });
      const fresher = unpackRemote(latest.data);
      baseRev = latest.rev;
      if (fresher?.readOnlyBook || !canPush()) return withoutPush(fresher?.readOnlyBook);
      if (fresher !== null) {
        const m = mergeData(mergedLocal, fresher.data);
        mergedLocal = m.data;
        summary = {
          added: summary.added + m.summary.added,
          updated: summary.updated + m.summary.updated,
          removed: summary.removed + m.summary.removed,
        };
        changed = changed || m.summary.added + m.summary.updated + m.summary.removed > 0;
      }
    }
  }
  throw new ApiError(409, "busy", "另一台设备正在频繁同步，稍后再试");
}

/** 2.0 同步（v2/app/cloud9.ts）用的底层收发：跟 1.x 走同一个接口、同一套超时与错误码 */
export const cloudCall = call;
