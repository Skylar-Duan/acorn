// 2.0 演练（C5 spec §2.8）：拿真实账本的**副本**走一遍 启动转换 → 改几处 → 存 → 重读 → 导出 → 对账。
//
//   npx vite-node scripts/rehearse9.ts <副本所在目录>
//
// 只碰传进来的那个目录（里面放 data.json 的副本），绝不碰 userdata/ 原件。
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { migrate } from "../src/core/model";
import { unpack } from "../src/core/transfer";
import { buildIndex } from "../src/core/v9/derive";
import type { AppData9 } from "../src/core/v9/model9";
import * as ops from "../src/core/v9/ops";
import { boot9 } from "../src/v2/app/boot9";
import { createSaver9 } from "../src/v2/app/storage9";
import { createStore9 } from "../src/v2/store9";

const dir = resolve(process.argv[2] ?? "");
if (/userdata/i.test(dir)) throw new Error("只许在副本上演练");
const file = join(dir, "data.json");
if (!existsSync(file)) throw new Error("目录里没有 data.json 副本：" + dir);
mkdirSync(join(dir, "backups"), { recursive: true });

const log: string[] = [];
const say = (s: string) => { log.push(s); console.log(s); };
const load = async () => {
  const parsed = JSON.parse(readFileSync(file, "utf8"));
  const res = unpack(parsed);
  if (!res.ok) return { data: migrate(parsed), unreadable: true };
  return { data: res.readOnlyBook?.data ?? res.data };
};
const save = async (data: AppData9) => writeFileSync(file, JSON.stringify(data));
const before = JSON.parse(readFileSync(file, "utf8"));
say(`原账本：v${before.version}，${before.tasks.length} 件事`);

const first = await boot9({
  load, save, now: () => new Date(),
  snapshot: async () => {
    const name = `pre-v9-${Date.now()}.json`;
    copyFileSync(file, join(dir, "backups", name));
    return name;
  },
});
if (first.kind !== "ready" || !first.migrated) throw new Error("第一次启动没走转换：" + first.kind + ("error" in first ? " " + first.error : ""));
const r = first.migrated.report;
say(`转换：快照 ${first.migrated.snapshot}；v8 ${r.counts.v8Tasks} 件 + ${r.counts.v8Subtasks} 条子任务 → v9 ${r.counts.v9Tasks} 条`);
say(`对账：完成 ${r.before.done}=${r.after.done} 放弃 ${r.before.dropped}=${r.after.dropped} 删除 ${r.before.deleted}=${r.after.deleted} 习惯 ${r.before.habits}=${r.after.habits} 图片 ${r.before.images}=${r.after.images} 字数 ${r.before.chars}=${r.after.chars}`);
say(`项目 ${first.data.projects.length} 个：${first.data.projects.map(p => p.name).join("、")}`);

// 新界面里改几处（走 store9，跟界面点按钮是同一条路）
const saver = createSaver9({ save, dailyBackup: async () => true, onError: e => { throw e; } });
const store = createStore9(first.data, { load: () => null, save: d => saver.save(d) });
const s = store.getState();
s.openAdd("2026-12-16");
s.changeDraft({ title: "演练：新建一件事", scheduledOn: "2026-12-16" });
if (!store.getState().createTask()) throw new Error("新建失败");
const made = store.getState().data.tasks.find(t => t.title === "演练：新建一件事")!;
store.getState().updateTask(made.id, { priority: 3 });
const open = buildIndex(store.getState().data);
const victim = store.getState().data.tasks.find(t => open.isAlive(t) && t.status === "todo" && t.id !== made.id && open.state(t) !== "waiting");
if (victim) store.getState().complete(victim.id);
store.getState().undo();
store.getState().redo();
await saver.flush();
say(`改动：新建 1 件、设优先级、${victim ? `完成「${victim.title}」再撤销重做` : "（没有可完成的）"}`);

// 退出重开
const second = await boot9({ load, save, snapshot: async () => { throw new Error("第二次不该再快照"); }, now: () => new Date() });
if (second.kind !== "ready" || second.migrated) throw new Error("重开后不该再转换");
const again = second.data.tasks.find(t => t.id === made.id);
if (!again || again.priority !== 3) throw new Error("重开后新建的那件不对");
// 跟关之前内存里那份逐字节一样（循环任务完成后会排到下一次、状态回待办，所以不单查 done）
if (JSON.stringify(second.data) !== JSON.stringify(store.getState().data)) throw new Error("重开后和关之前不一样");
const spawned = second.data.tasks.length - first.data.tasks.length - 1;
say(`重开：${second.data.tasks.length} 条（转换时 ${first.data.tasks.length} + 新建 1${spawned ? ` + 循环任务自动排出的下一次 ${spawned}` : ""}），与关之前逐字节一致`);
if (spawned < 0 || spawned > 1) throw new Error("条数不对");

// 导出 → 再导入看是不是同一份
const exported = JSON.stringify({ app: "acorn", schema: second.data.version, appVersion: "2.0.0-rehearse", exportedAt: new Date().toISOString(), data: second.data });
writeFileSync(join(dir, "export.json"), exported);
const back = unpack(JSON.parse(exported));
if (!back.ok || !back.readOnlyBook || JSON.stringify(back.readOnlyBook.data) !== JSON.stringify(second.data)) throw new Error("导出再读回来不一样");
say("导出：再读回逐字节一致");
// 回收站、删项目这些 ops 照常可用
const trashed = ops.softDelete(second.data, made.id, { now: new Date().toISOString(), by: "me" });
if (!trashed.tasks.find(t => t.id === made.id)?.deletedAt) throw new Error("删除不生效");
say("演练通过");
writeFileSync(join(dir, "演练结果.txt"), log.join("\n") + "\n");
