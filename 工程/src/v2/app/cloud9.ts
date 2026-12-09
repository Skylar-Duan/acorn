// 2.0 云同步一轮（C5 spec §2.4）：拉 → 合（merge9）→ 推，推的时候报 schema 9。
//
//   · 云端是 v8（还没升级的设备刚推过）：拉下来先用同一个转换器转成 v9 再合——转换是确定的，
//     同一件事两边转出来 id 一样，合并后不会多一份
//   · 推上去以后服务器的「只升不降」棘轮把库标成 9，1.x 从此只能拉不能推（配合 C5a 的只读）
//   · 没开云同步的图片不上传（跟 1.x 一样），本机那份留着
//   · 409（别的设备抢先推了）：把它那版合进来再推，最多三轮
//
// 收发通过 transport 传进来：真机用 cloud.ts 那条（同一套超时与错误码），测试里换成假的服务器。
import { ApiError, cloudCall, deviceName, type Session } from "../../core/cloud";
import { imageCloudEnabled } from "../../core/imageLibrary";
import { pack, unpack } from "../../core/transfer";
import { APP_VERSION } from "../../core/version";
import { mergeData9 } from "../../core/v9/merge9";
import { migrate8to9 } from "../../core/v9/migrate8to9";
import type { AppData9 } from "../../core/v9/model9";

export interface Transport9 {
  pull(): Promise<{ rev: number; data: unknown | null }>;
  push(baseRev: number, envelope: unknown): Promise<{ rev: number }>;
}

export function httpTransport(session: Session): Transport9 {
  return {
    pull: () => cloudCall<{ rev: number; data: unknown | null }>("/api/sync", { token: session.token }),
    push: (base_rev, data) => cloudCall<{ rev: number }>("/api/sync", {
      method: "PUT", token: session.token, body: { base_rev, data, device: deviceName() },
    }),
  };
}

/** 云端那份解成 v9。云端没有数据、或解不出来，返回 null（调用方绝不能拿空的去覆盖本机） */
export function remoteToV9(raw: unknown, now: string): AppData9 | null {
  if (raw == null) return null;
  const r = unpack(raw);
  if (!r.ok) return null;
  if (r.readOnlyBook) return r.readOnlyBook.data;
  return migrate8to9(r.data, { now, projectize: "numbered" }).data;
}

/** 推上云之前去掉没开云同步的图片（本机那份不动） */
export function toCloudData9(data: AppData9): AppData9 {
  let changed = false;
  const tasks = data.tasks.map(task => {
    if (!Array.isArray(task.images) || !task.images.length) return task;
    const images = task.images.filter(image => imageCloudEnabled(data, image));
    if (images.length === task.images.length) return task;
    changed = true;
    return { ...task, images };
  });
  return changed ? { ...data, tasks } : data;
}

export interface Sync9Outcome {
  rev: number;
  data: AppData9;
  changed: boolean;
  summary: { added: number; updated: number; removed: number };
}

const add = (a: Sync9Outcome["summary"], b: Sync9Outcome["summary"]) =>
  ({ added: a.added + b.added, updated: a.updated + b.updated, removed: a.removed + b.removed });
const touched = (s: Sync9Outcome["summary"]) => s.added + s.updated + s.removed > 0;

export async function syncOnce9(transport: Transport9, local: AppData9, now = () => new Date().toISOString()): Promise<Sync9Outcome> {
  let merged = local;
  let summary = { added: 0, updated: 0, removed: 0 };
  let changed = false;
  const pulled = await transport.pull();
  let baseRev = pulled.rev;
  const remote = remoteToV9(pulled.data, now());
  if (remote) {
    const m = mergeData9(merged, remote, now());
    merged = m.data;
    summary = m.summary;
    changed = touched(m.summary);
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const out = await transport.push(baseRev, pack(toCloudData9(merged), APP_VERSION));
      return { rev: out.rev, data: merged, changed, summary };
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) throw e;
      const latest = await transport.pull();
      baseRev = latest.rev;
      const fresher = remoteToV9(latest.data, now());
      if (fresher) {
        const m = mergeData9(merged, fresher, now());
        merged = m.data;
        summary = add(summary, m.summary);
        changed = changed || touched(m.summary);
      }
    }
  }
  throw new ApiError(409, "busy", "另一台设备正在频繁同步，稍后再试");
}

/** 「从云端覆盖到这台设备」：只拉不合不推，云端原样（转成 v9）。云端没有数据返回 null */
export async function pullOnly9(transport: Transport9, now = () => new Date().toISOString()) {
  const pulled = await transport.pull();
  return { rev: pulled.rev, data: remoteToV9(pulled.data, now()) };
}
