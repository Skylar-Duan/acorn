import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import type { AppData } from "../src/core/model.ts";
import { migrate8to9 } from "../src/core/v9/migrate8to9.ts";

const root = resolve(process.cwd(), "..");
const userdata = resolve(root, "userdata");
const protectedRoot = existsSync(userdata) ? realpathSync(userdata) : userdata;
const snapshot = resolve(root, "_work/归档/261207-装1.17.4前账本快照/data.json");
const input = realpathSync(resolve(process.argv[2] ?? snapshot));
const output = resolve(process.argv[3] ?? resolve(root, "_work/v9-转换预览.html"));

function inside(base: string, target: string) {
  const path = relative(base, target);
  return !path || (!isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep));
}
if (inside(protectedRoot, input) || inside(userdata, output) || input === output) {
  throw new Error("请选择快照，预览输出应使用独立路径。");
}
const outputDir = dirname(output);
if (!inside(realpathSync(root), output)) throw new Error("预览输出应位于橡果项目内。");
mkdirSync(outputDir, { recursive: true });
const destination = resolve(realpathSync(outputDir), relative(outputDir, output));
if (inside(protectedRoot, destination) || destination === input) throw new Error("预览输出与账本路径冲突。");

const raw = JSON.parse(readFileSync(input, "utf8").replace(/^\uFEFF/, "")) as AppData;
if (raw.version !== 8) throw new Error("转换预览需要 v8 账本。");
const { data, report } = migrate8to9(raw, { now: "2026-12-08T00:00:00.000Z", projectize: "numbered" });
const { before, after, counts } = report;
const dissolved = report.projects.filter(p => p.dissolvedTaskId).length;
const separatorChars = data.tasks.flatMap(t => t.timeline ?? []).reduce((sum, entry) =>
  sum + (typeof entry.v8Separator === "string" ? [...entry.v8Separator].length : 0), 0);
const esc = (value: string | number) => String(value).replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[ch]!);
const display = (count: number) => count.toLocaleString("zh-CN");
const audit: [string, number, number, number?][] = [
  ["任务与子任务", counts.v8Tasks + counts.v8Subtasks, counts.v9Tasks, dissolved],
  ["已完成", before.done, after.done], ["已放弃", before.dropped, after.dropped],
  ["回收站", before.deleted, after.deleted], ["习惯", before.habits, after.habits],
  ["图片", before.images, after.images], ["字符", before.chars, after.chars],
];
const rows = audit.map(([name, old, next, removed = 0]) => {
  const equal = old - removed === next;
  return `<tr><th scope="row">${name}</th><td>${display(old)}</td><td>${display(next)}</td><td class="${equal ? "pass" : "fail"}">${equal ? removed ? "✓ " + removed + " 条母任务归入项目" : "✓ 相等" : "有差异"}</td></tr>`;
}).join("");
const oldTitles = new Map(raw.tasks.map(t => [t.id, t.title]));
const projectRows = report.projects.map((p, i) => {
  const origin = p.code ? p.fromTaskIds.map(id => oldTitles.get(id) ?? id).join("、") : "原清单";
  const archived = data.projects[i]?.archived ? "（已完成，归档）" : "";
  return `<tr><td>${esc(p.code ?? "—")}</td><th scope="row">${esc(p.name)}${archived}</th><td>${esc(origin)}</td><td>${p.topLevelCount}</td></tr>`;
}).join("");
const role = { me: "我", ai: "AI", person: "同事" };
const people = data.people.map(p => `<li><strong>${esc(p.name)}</strong><span>${role[p.kind]}</span></li>`).join("");
const byId = new Map(data.tasks.map(t => [t.id, t]));
const splits = report.splits.map(s => `<article><div><h3>原标题${byId.get(s.taskId)?.deletedAt ? " · 回收站" : ""}</h3><p class="text">${esc(s.before)}</p></div><div><h3>新标题</h3><p class="text">${esc(s.title)}</p><h3>动态 · ${s.entries.length} 条</h3>${s.entries.map(e => `<p class="entry text">${esc(e)}</p>`).join("")}</div></article>`).join("");
const repeats = report.datesKept.repeating.map(t => `<li>${esc(t.title)} · ${esc(t.scheduledOn)}</li>`).join("");
const warning = report.warnings.map(item => `<li>${esc(item)}</li>`).join("");
const html = `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>橡果 · v9 转换预览</title><style>
:root{--bg:#FAFAF8;--card:#fff;--line:#ECEBE7;--ink:#1E1E1C;--sub:#6B6B66;--acc:#2F6B4F;--acc-soft:#E8F0EB;--red:#C8553D;--red-soft:#F8E9E4;--blue:#2B4C7E;--blue-soft:#E7ECF4;--amber:#8A6100}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 "Microsoft YaHei UI",system-ui,sans-serif}
main{max-width:1080px;margin:auto;padding:52px 28px 70px}
header,section{margin-bottom:36px}
h1{font-size:clamp(30px,5vw,46px);line-height:1.2;margin:0 0 12px}
h2{font-size:22px;margin:0 0 12px}
h3,p{margin:0 0 10px}h3{font-size:14px;color:var(--sub)}
header p,.hint{color:var(--sub)}
nav{display:flex;gap:9px 20px;flex-wrap:wrap;margin-top:20px}
a,.pass{color:var(--acc)}.fail{color:var(--red);background:var(--red-soft)}
table{width:100%;border-collapse:collapse;background:var(--card);table-layout:fixed;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:9px 12px;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
thead th{background:var(--acc-soft)}
ul{padding:0 0 0 23px}.people{display:flex;gap:8px;flex-wrap:wrap;list-style:none;padding:0}
.people li{padding:7px 11px;border:1px solid var(--line);background:var(--card);border-radius:8px}
.people span{color:var(--sub);margin-left:8px}
article{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px}
article>div{min-width:0;background:var(--card);border:1px solid var(--line);padding:16px;border-radius:10px}
.text{white-space:pre-wrap;overflow-wrap:anywhere}
.entry{padding:10px;background:var(--blue-soft);border-radius:6px}
@media(max-width:620px){main{padding:32px 14px}th,td{padding:7px 6px;font-size:14px}article{grid-template-columns:1fr;gap:6px}}
</style><main><header><h1>橡果 · v9 转换预览</h1>
<p>以 2026 年 12 月 7 日安装前快照演练。转换结果仅用于本地核查。</p>
<nav aria-label="页内目录"><a href="#audit">转换对账</a><a href="#projects">项目</a><a href="#people">人</a><a href="#splits">回复切分</a><a href="#dates">安排日期</a><a href="#warnings">警告</a></nav></header>
<section id="audit"><h2>转换对账</h2>
<p class="hint">原有 ${counts.v8Tasks} 条母任务和任务、${counts.v8Subtasks} 条子任务。被消解母任务的原始字段归入对应项目。字符含可还原的原始分隔换行。</p>
<table><thead><tr><th>项目</th><th>转换前</th><th>转换后</th><th>核对</th></tr></thead><tbody>${rows}</tbody></table></section>
<section id="projects"><h2>项目</h2><table><thead><tr><th>编号</th><th>项目名</th><th>来源</th><th>顶层任务</th></tr></thead><tbody>${projectRows}</tbody></table></section>
<section id="people"><h2>人</h2><ul class="people">${people}</ul></section>
<section id="splits"><h2>回复切分 · ${report.splits.length} 条</h2>${splits || "<p>没有符合规则的标题。</p>"}</section>
<section id="dates"><h2>安排日期</h2><p>${report.datesCleared.count} 条记录的原日期或提醒已存入历史字段。${report.datesKept.repeating.length} 条循环任务已接上下次日期。</p>${repeats ? "<ul>" + repeats + "</ul>" : ""}</section>
<section id="warnings"><h2>警告</h2>${warning ? "<ul>" + warning + "</ul>" : "<p>没有转换警告。</p>"}</section></main></html>`;
const temporary = destination + "." + randomUUID() + ".tmp";
try {
  writeFileSync(temporary, html, { encoding: "utf8", flag: "wx" });
  renameSync(temporary, destination);
} finally { rmSync(temporary, { force: true }); }
console.log(JSON.stringify({
  before, after, counts, dissolved, separatorChars, splits: report.splits.length,
  recycledSplits: report.splits.filter(s => byId.get(s.taskId)?.deletedAt).map(s => s.taskId),
  datesCleared: report.datesCleared.count, repeating: report.datesKept.repeating.length,
  projects: report.projects.filter(p => p.code).map(p => p.code),
  warnings: report.warnings, v9Bytes: Buffer.byteLength(JSON.stringify(data)), preview: relative(root, destination),
}, null, 2));
if (audit.some(([, old, next, removed = 0]) => old - removed !== next)) process.exitCode = 1;
