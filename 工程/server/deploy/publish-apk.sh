#!/usr/bin/env bash
#
# 把一个安卓安装包发到服务器，让手机上的橡果自己能查到、自己能下。
#
# 做三件事：
#   1. 把 APK 传到 /var/www/acorn-public/android/
#   2. 写 latest.json（版本号、大小、sha256、更新说明）
#   3. 把老包留着但只留最近 3 个（有人正在下旧包的路上，别当场抽走）
#
# 用法：
#   bash server/deploy/publish-apk.sh <apk 路径> [更新说明文件] [--beta]
#
# 客户端那头：GET /api/android/latest 拿到这份清单 → 比版本号 → 自己下 → 拉起安装。
#
# --beta：发到测试版通道（只有管理员账号看得到）。包和清单放 android/beta/，文件名必须是测试版号
#   （Acorn_1.15.1-beta.3_arm64.apk）；不动正式版的清单和固定下载名。跟 publish-exe.sh 同一套。
set -euo pipefail

BETA=0
ARGS=()
for a in "$@"; do
  case "$a" in
    --beta) echo "测试版通道已停用（2026-12-04），直接发正式版：去掉 --beta"; exit 1 ;;
    *) ARGS+=("$a") ;;
  esac
done
APK="${ARGS[0]:?用法: publish-apk.sh <apk 路径> [更新说明文件] [--beta]}"
NOTES_FILE="${ARGS[1]:-}"
[ -f "$APK" ] || { echo "找不到 $APK"; exit 1; }

HOST="${ACORN_DEPLOY_HOST:-root@47.85.52.202}"
SSH_KEY="${ACORN_SSH_KEY:-/s/AI/Claude Code/claude-home/resources/ssh/id_ed25519}"
REMOTE_DIR="/var/www/acorn-public/android"
if [ "$BETA" = 1 ]; then REMOTE_DIR="$REMOTE_DIR/beta"; fi
# 2026-12-07 用户：服务器上只留最新版，旧版一律删掉
KEEP=1

SSH=(ssh -i "$SSH_KEY" -o StrictHostKeyChecking=accept-new "$HOST")
SCP=(scp -i "$SSH_KEY" -o StrictHostKeyChecking=accept-new)

NAME="$(basename "$APK")"
# 版本号从文件名里取：Acorn_1.7.0_arm64.apk -> 1.7.0
if [ "$BETA" = 1 ]; then
  VER="$(printf '%s' "$NAME" | sed -n 's/^[Aa]corn_\([0-9][0-9.]*-beta\.[0-9][0-9]*\)_.*/\1/p')"
  [ -n "$VER" ] || { echo "测试版的文件名要形如 Acorn_1.15.1-beta.3_arm64.apk"; exit 1; }
else
  # 正式版这条认不出带 -beta 的包：测试版不会被手滑发成正式版
  VER="$(printf '%s' "$NAME" | sed -n 's/^[Aa]corn_\([0-9][0-9.]*\)_.*/\1/p')"
  [ -n "$VER" ] || { echo "文件名里读不出版本号（要形如 Acorn_1.7.0_arm64.apk）"; exit 1; }
fi
SIZE="$(stat -c %s "$APK")"
SHA="$(sha256sum "$APK" | cut -d' ' -f1)"
NOTES=""
[ -n "$NOTES_FILE" ] && [ -f "$NOTES_FILE" ] && NOTES="$(cat "$NOTES_FILE")"
# 这个包认的数据模型版本，直接从代码里抠——客户端拿它判断「这次是不是非升不可」
# 2.0 起账本是 v9（core/v9/model9.ts 的 DATA_VERSION_9）；有它就报它，没有才退回 1.x 的 DATA_VERSION
SCHEMA="$(sed -n 's/^export const DATA_VERSION_9 = \([0-9][0-9]*\);.*/\1/p' "$(dirname "$0")/../../src/core/v9/model9.ts" 2>/dev/null | head -1)"
[ -n "$SCHEMA" ] || SCHEMA="$(sed -n 's/^export const DATA_VERSION = \([0-9][0-9]*\);.*/\1/p' "$(dirname "$0")/../../src/core/model.ts" | head -1)"
[ -n "$SCHEMA" ] || { echo "从 model.ts 里读不出 DATA_VERSION"; exit 1; }

echo "=== 要发的包"
echo "  $NAME  版本 $VER  数据模型 v$SCHEMA  $((SIZE / 1048576)) MB"
echo "  sha256 $SHA"

echo "=== 上传"
"${SSH[@]}" "mkdir -p '$REMOTE_DIR' && chmod 755 /var/www/acorn-public"
"${SCP[@]}" "$APK" "$HOST:$REMOTE_DIR/$NAME"

echo "=== 写版本清单"
# 清单用 python 生成：更新说明里有中文和换行，shell 拼 JSON 迟早出事。
# **必须让 python 自己写文件，不能重定向 stdout**：Windows 上 stdout 走的是控制台
# 代码页（GBK），中文会被写成非 UTF-8 字节，服务端 read_text 直接 UnicodeDecodeError，
# 表现成「发了包但查不到更新」（2026-08-24 踩过）。
python - "$NAME" "$VER" "$SIZE" "$SHA" "$NOTES" "$SCHEMA" /tmp/acorn-latest.json <<'PY'
import json, sys, datetime, io
name, ver, size, sha, notes, schema, out = sys.argv[1:8]
io.open(out, "w", encoding="utf-8").write(json.dumps({
    "file": name,
    "version": ver,
    "schema": int(schema),
    "size": int(size),
    "sha256": sha,
    "notes": notes,
    "publishedAt": datetime.datetime.now(datetime.timezone.utc)
        .strftime("%Y-%m-%dT%H:%M:%SZ"),
    "pageUrl": "https://github.com/Skylar-Duan/acorn/releases/latest",
}, ensure_ascii=False, indent=2))
PY
# 写完自己验一遍是不是合法 UTF-8，不合法当场停，别推一份服务端读不了的清单上去
python -c "import io,json,sys; json.load(io.open(sys.argv[1],encoding='utf-8')); print('  清单是合法 UTF-8 JSON')" /tmp/acorn-latest.json
"${SCP[@]}" /tmp/acorn-latest.json "$HOST:$REMOTE_DIR/latest.json"
rm -f /tmp/acorn-latest.json

echo "=== 清理老包（留最近 $KEEP 个）"
"${SSH[@]}" bash -s <<REMOTE
set -euo pipefail
cd "$REMOTE_DIR"
ls -1t *.apk 2>/dev/null | grep -v "^Acorn-latest" | tail -n +$((KEEP + 1)) | while read -r old; do
  echo "  删掉 \$old"
  rm -f -- "\$old"
done
# 固定文件名永远指向最新的包：网站上的下载链接写这个名字就不用每版改（2026-09-02 用户要求网站随发版同步）
# 测试版不碰固定下载名
if [ "$BETA" = 0 ]; then ln -sfn "$NAME" Acorn-latest-arm64.apk; fi
chmod -R a+rX /var/www/acorn-public
ls -1 *.apk
REMOTE

echo
echo "=== 外网自测"
if [ "$BETA" = 1 ]; then
  curl -s -m 15 -o /dev/null -w "测试版 APK 直链 HTTP %{http_code}（%{size_download} 字节头）\n" -r 0-1023 \
    "https://acorn.cdpandas.com/download/android/beta/$NAME"
  curl -s -m 15 -o /dev/null -w "测试版接口不登录应是 401：HTTP %{http_code}\n" "https://acorn.cdpandas.com/api/android/beta"
  exit 0
fi
curl -s -m 15 "https://acorn.cdpandas.com/api/android/latest"; echo
curl -s -m 15 -o /dev/null -w "APK 直链 HTTP %{http_code}（%{size_download} 字节头）\n" -r 0-1023 \
  "https://acorn.cdpandas.com/download/android/$NAME"
curl -s -m 15 -o /dev/null -w "固定名直链 HTTP %{http_code}
" -r 0-1023 "https://acorn.cdpandas.com/download/android/Acorn-latest-arm64.apk"
