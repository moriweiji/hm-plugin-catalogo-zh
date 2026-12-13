#!/usr/bin/env bash
# 安装/更新 catalogo-zh 到 Hermes 桌面插件目录。
# 用法：./install.sh
#
# 三条底线，缺一条就会在真机上留下坏插件：
#   1. 先写临时文件再 mv —— sed 中途失败也不会把正在用的插件清成 0 字节
#   2. 落盘前自检 —— 版本号按 plugin.yaml 写进去了、语法能过，才敢换上去
#   3. 换之前备份旧副本 —— 装坏了 cp 一个 .bak 就回去
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="${HERMES_HOME:-$HOME/.hermes}/desktop-plugins/catalogo-zh"
TARGET="$DEST/plugin.js"
BACKUP="$DEST/plugin.js.bak"
# 带进程号的临时名：两个终端同时跑也不会互相踩。
TMP="$DEST/.plugin.js.tmp.$$"

die() { echo "安装失败：$*" >&2; exit 1; }

[ -f "$SRC/plugin.yaml" ] || die "找不到 $SRC/plugin.yaml，请在仓库根目录运行"
[ -f "$SRC/desktop/plugin.js" ] || die "找不到 $SRC/desktop/plugin.js"

mkdir -p "$DEST"
trap 'rm -f "$TMP"' EXIT

# 版本号只有一个真相源：plugin.yaml。引号可有可无，两种写法都认。
VERSION="$(awk -F'"' '/^version:/{print $2; exit}' "$SRC/plugin.yaml")"
if [ -z "$VERSION" ]; then
  VERSION="$(awk '/^version:/{print $2; exit}' "$SRC/plugin.yaml" | tr -d "\"'")"
fi
[ -n "$VERSION" ] || die "读不到 plugin.yaml 的 version 字段"

# 这三个字符会把 sed 的分隔符弄错（/ 断句、& 回填匹配、\ 转义），提前拦下来。
case "$VERSION" in
  */*|*'&'*|*\\*) die "版本号不能含 / & \\ 这三个字符（当前：${VERSION}）" ;;
esac

# ① 先写临时文件，此时 TARGET 一个字节都没动。
# 源码里已是真版本号（市场安装不跑本脚本）；这里按 plugin.yaml 重写该行，保持单一真相源。
sed -E "s/^(const PLUGIN_VERSION = ')[^']*(')$/\1${VERSION}\2/" "$SRC/desktop/plugin.js" > "$TMP"

# ② 自检：三条全过才允许换上去。
[ -s "$TMP" ] || die "产出的文件是空的，源码可能不完整"
grep -q "^const PLUGIN_VERSION = '${VERSION}'$" "$TMP" || die "版本号 ${VERSION} 没写进产物（源码行写法可能变了）"
node --input-type=module --check < "$TMP" || die "产物语法检查不过"

# ③ 备份旧副本，装坏了 cp plugin.js.bak plugin.js 就能回退。
if [ -f "$TARGET" ]; then
  cp -f "$TARGET" "$BACKUP"
fi

# mv 在同一个文件系统里是原子的：要么是旧文件，要么是新文件，不会出现半个。
mv -f "$TMP" "$TARGET"

echo "已安装 catalogo-zh v${VERSION} 到 $DEST"
if [ -f "$BACKUP" ]; then
  echo "旧版备份：${BACKUP}（回退：cp -f \"${BACKUP}\" \"${TARGET}\"）"
fi
echo "在 Hermes 里按 ⌘K 重载插件，或重启桌面应用后，侧栏出现「插件目录」。"
