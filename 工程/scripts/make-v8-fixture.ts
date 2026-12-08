import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { AppData, TaskImage } from "../src/core/model.ts";

const source = resolve("../_work/归档/261207-装1.17.4前账本快照/data.json");
const fixture = resolve("tests/fixtures/v8-real.json");
const data = JSON.parse(readFileSync(source, "utf8").replace(/^\uFEFF/, "")) as AppData;
if (data.version !== 8) throw new Error("测试样本需要 v8 快照。");
const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=";
function redact(owner: { images?: TaskImage[] }) {
  for (const image of owner.images ?? []) if (image.dataUrl) image.dataUrl = pixel;
}
for (const task of data.tasks) {
  redact(task);
  task.subtasks.forEach(redact);
}
const folder = dirname(fixture);
mkdirSync(folder, { recursive: true });
if (realpathSync(folder) !== folder) throw new Error("测试样本目录需要位于工程内。");
const temp = fixture + "." + randomUUID() + ".tmp";
try {
  writeFileSync(temp, JSON.stringify(data), { encoding: "utf8", flag: "wx" });
  renameSync(temp, fixture);
} finally { rmSync(temp, { force: true }); }
console.log("已生成 tests/fixtures/v8-real.json（图片内容已换成占位图）。");
