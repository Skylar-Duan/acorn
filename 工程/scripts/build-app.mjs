#!/usr/bin/env node
// 给某一端打包，号码一律从 versions.json 拿（三端各排各的号，见 src/core/version.ts）。
//
//   node scripts/build-app.mjs desktop   # 桌面正式包：用 versions.json 里 desktop 的 public 号
//   node scripts/build-app.mjs android   # 安卓正式包（走 build-android.sh）
//
// 2026-12-04 起没有测试版（用户：「不再做 Beta，直接更新」）。发布前先把 versions.json 里那一端的
// public 改成要发的号，再跑本脚本；推更新服务器走 server/deploy/publish-exe.sh / publish-apk.sh。
// 网页版不在这儿打：server/deploy/publish-web.sh 自己构建、自己发。
//
// 为什么不改 tauri.conf.json 的 version：三端的号不一样，文件里只能写一个。改用 tauri 的
// --config 临时盖一层（写一个 tauri.version.json，打完删掉），文件里那个号就不再有人信它。

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VERSIONS = join(HERE, "versions.json");
const PKG_DIR = resolve(HERE, "..", "安装包");

const args = process.argv.slice(2);
const retired = args.find((flag) => /^--(?:ultra|plus)(?:=|$)/.test(flag));
if (retired) {
  console.error(`${retired} 已停用：Windows 仅构建一个完整安装包，所有账号功能相同。请使用 node scripts/build-app.mjs desktop。`);
  process.exit(1);
}
const [platform, ...flags] = args;
if (flags.includes("--beta")) {
  console.error("测试版已停用（2026-12-04）：直接打正式包，node scripts/build-app.mjs <desktop|android>。");
  process.exit(1);
}
if (!["desktop", "android"].includes(platform)) {
  console.error("用法：node scripts/build-app.mjs <desktop|android>（网页版走 server/deploy/publish-web.sh）");
  process.exit(1);
}

const table = JSON.parse(readFileSync(VERSIONS, "utf8"));
const pub = table.public?.[platform];
if (!/^\d+\.\d+\.\d+$/.test(pub ?? "")) {
  console.error(`versions.json 里 ${platform} 的公开号不对：${pub}`);
  process.exit(1);
}

const version = pub;

const label = { desktop: "桌面版", android: "安卓版" }[platform];
console.log(`=== ${label} 正式包 v${version}`);

const env = { ...process.env, ACORN_BUILD_PLATFORM: platform, ACORN_BUILD_VERSION: version, ACORN_BUILD_EDITION: "normal" };
// cargo 装在 ~/.cargo/bin，但不一定在当前会话的 PATH 里（两台机器都遇到过）。
// Windows 上环境变量名不分大小写，展开成普通对象后却分了——找到原来那个键再往前插，别另起一个 PATH
const cargoBin = join(homedir(), ".cargo", "bin");
if (existsSync(cargoBin)) {
  const key = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  env[key] = `${cargoBin}${delimiter}${env[key] ?? ""}`;
}

function run(cmd, args, opts = {}) {
  // npx 在 Windows 上是 .cmd，要 shell 才叫得动；bash 脚本的参数里有带空格的中文路径，走 shell 会被拆开
  const r = spawnSync(cmd, args, { cwd: HERE, env, stdio: "inherit", shell: cmd === "npx", ...opts });
  if (r.status !== 0) {
    // 交给调用方的 finally 清理临时覆盖；process.exit 会直接跳过它。
    throw new Error(`\n✗ ${cmd} ${args.join(" ")} 失败（退出码 ${r.status}）`, { cause: r.error });
  }
}

let artifact;
if (platform === "desktop") {
  const override = join(HERE, "src-tauri", "tauri.version.json");
  writeFileSync(override, JSON.stringify({ version }));
  try {
    run("npx", ["tauri", "build", "--config", "src-tauri/tauri.version.json"]);
  } finally {
    rmSync(override, { force: true });
  }
  artifact = join(HERE, "src-tauri", "target", "release", "bundle", "nsis", `Acorn_${version}_x64-setup.exe`);
} else {
  run("bash", ["scripts/build-android.sh"]);
  artifact = join(HERE, "src-tauri", "target", "release", "bundle", "android", `Acorn_${version}_arm64.apk`);
}

if (!existsSync(artifact)) {
  console.error(`✗ 打包说成功了，但找不到产物：${artifact}`);
  process.exit(1);
}

mkdirSync(PKG_DIR, { recursive: true });
const ext = platform === "desktop" ? "exe" : "apk";
// 命名：「橡果 v1.15.0 安装包.exe」「橡果 v1.15.0 安卓版.apk」
const kind = platform === "desktop" ? "安装包" : "安卓版";
const dest = join(PKG_DIR, `橡果 v${version} ${kind}.${ext}`);
const temporaryPackage = `${dest}.${process.pid}.tmp`;
try {
  copyFileSync(artifact, temporaryPackage);
  renameSync(temporaryPackage, dest);
} finally {
  rmSync(temporaryPackage, { force: true });
}
console.log(`\n✓ 产物：${artifact}\n✓ 复制到：${dest}`);

