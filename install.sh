#!/usr/bin/env bash
# 安装/更新 catalogo-zh 到 Hermes 桌面插件目录。
# 用法：./install.sh
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="${HERMES_HOME:-$HOME/.hermes}/desktop-plugins/catalogo-zh"

mkdir -p "$DEST"
VERSION="$(awk -F'"' '/^version:/{print $2; exit}' "$SRC/plugin.yaml")"
if [ -z "${VERSION}" ]; then
  echo "错误：读不到 plugin.yaml 的 version 字段" >&2
  exit 1
fi
# 占位符只在这里被替换：源码不写死版本号，避免界面/清单/标签三处各说各话。
sed "s/__PLUGIN_VERSION__/${VERSION}/g" "$SRC/desktop/plugin.js" > "$DEST/plugin.js"

echo "已安装 catalogo-zh v${VERSION} 到 $DEST"
echo "在 Hermes 里按 ⌘K 重载插件，或重启桌面应用后，侧栏出现「插件目录」。"
