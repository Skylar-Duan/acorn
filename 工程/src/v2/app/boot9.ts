// 2.0 启动时读账本：v9 直接用；v8 及以前先留快照、转换、对账、写回（C5 spec §2.3）。
//
// 依赖全部从外面传进来（存取、快照、时间），这样每条路径都能在测试里走一遍，
// 真机上由 bootLedger() 接上 persist.ts 那套（桌面 Rust 原子写、浏览器 IndexedDB）。
//
// 规矩：
//   · 快照写不成 → 中止，不转换，原文件一个字节不动（界面给「导出一份」的出口）
//   · 转换前后对账（完成 / 放弃 / 删除 / 习惯 / 图片 / 字数）对不上 → 中止，原文件不动
//   · 文件损坏 → 不转换，交给找回数据
import type { AppData } from "../../core/model";
import { DATA_VERSION_9, defaultData9, type AppData9 } from "../../core/v9/model9";
import { migrate8to9, type MigrationReport } from "../../core/v9/migrate8to9";

export type Boot9 =
  | { kind: "ready"; data: AppData9; migrated?: { report: MigrationReport; snapshot: string | null } }
  | { kind: "fresh"; data: AppData9 }
  | { kind: "unreadable"; error: string }
  | { kind: "blocked"; reason: "snapshot" | "mismatch" | "save"; error: string; original: AppData };

export interface BootDeps {
  /** 读本机账本。null = 本机没有账本；unreadable = 文件在但解不出来 */
  load(): Promise<{ data: AppData | AppData9 | null; unreadable?: boolean }>;
  /** 转换前留快照。返回文件名；浏览器里返回 null 也算成功（存在 IndexedDB 退路里）。写不成就抛错 */
  snapshot(): Promise<string | null>;
  save(data: AppData9): Promise<void>;
  now(): Date;
  meName?: string;
}

/** 转换前后各项总数必须一样，一项对不上就不写回 */
export function reconcile(report: MigrationReport, data: AppData9): string[] {
  const problems: string[] = [];
  for (const key of Object.keys(report.before) as (keyof MigrationReport["before"])[]) {
    if (report.before[key] !== report.after[key]) problems.push(`${key}: ${report.before[key]} → ${report.after[key]}`);
  }
  if (report.counts.v9Tasks !== data.tasks.length) problems.push(`任务条数：报告 ${report.counts.v9Tasks}，实际 ${data.tasks.length}`);
  return problems;
}

export async function boot9(deps: BootDeps): Promise<Boot9> {
  let loaded: Awaited<ReturnType<BootDeps["load"]>>;
  try {
    loaded = await deps.load();
  } catch (e) {
    return { kind: "unreadable", error: String((e as Error)?.message ?? e) };
  }
  if (loaded.unreadable) return { kind: "unreadable", error: "这台设备上的账本文件读不出来" };
  if (!loaded.data) return { kind: "fresh", data: defaultData9(deps.now().toISOString(), deps.meName) };
  if (loaded.data.version >= DATA_VERSION_9) {
    // v9 也过一遍：补「个人」默认项目这类缺省项（只在缺的时候改）
    const { data } = migrate8to9(loaded.data, { now: deps.now().toISOString(), projectize: "numbered" });
    return { kind: "ready", data };
  }
  const original = loaded.data as AppData;
  let snapshot: string | null;
  try {
    snapshot = await deps.snapshot();
  } catch (e) {
    return { kind: "blocked", reason: "snapshot", error: String((e as Error)?.message ?? e), original };
  }
  const { data, report } = migrate8to9(original, { now: deps.now().toISOString(), projectize: "numbered", meName: deps.meName });
  const problems = reconcile(report, data);
  if (problems.length) return { kind: "blocked", reason: "mismatch", error: problems.join("；"), original };
  try {
    await deps.save(data);
  } catch (e) {
    return { kind: "blocked", reason: "save", error: String((e as Error)?.message ?? e), original };
  }
  return { kind: "ready", data, migrated: { report, snapshot } };
}
