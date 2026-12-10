// 把一份 v8 账本按 2.0 数据结构转成 v9（导出给人或别的 AI 整理用）。
//   npx vite-node scripts/export-v9.ts <v8 账本> <输出 v9 文件> [<转换报告>]
// 输出是橡果导入能直接认的信封格式（设置 → 数据 → 导入）。
import { readFileSync, writeFileSync } from "node:fs";
import { migrate } from "../src/core/model";
import { pack, unpack } from "../src/core/transfer";
import { migrate8to9 } from "../src/core/v9/migrate8to9";

const [src, out, reportOut] = process.argv.slice(2);
if (!src || !out) throw new Error("用法：export-v9.ts <v8 账本> <输出> [报告]");
const raw = JSON.parse(readFileSync(src, "utf8"));
const res = unpack(raw);
const v8 = res.ok ? res.data : migrate(raw);
const { data, report } = migrate8to9(v8, { now: new Date().toISOString(), projectize: "numbered" });
writeFileSync(out, JSON.stringify(pack(data, "2.0.0"), null, 2));
if (reportOut) writeFileSync(reportOut, JSON.stringify(report, null, 2));
console.log(`v8 ${report.counts.v8Tasks} 件 + ${report.counts.v8Subtasks} 子任务 → v9 ${data.tasks.length} 条，项目 ${data.projects.length} 个`);
