#!/usr/bin/env bash
# 安装/更新 catalogo-zh 到 Hermes 桌面插件目录。
# 用法：./install.sh
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="${HERMES_HOME:-$HOME/.hermes}/desktop-plugins/catalogo-zh"

mkdir -p "$DEST"
cp -f "$SRC/desktop/plugin.js" "$DEST/plugin.js"

echo "已安装到 $DEST"
echo "在 Hermes 里按 ⌘K 重载插件，或重启桌面应用后，侧栏出现「插件目录」。"
