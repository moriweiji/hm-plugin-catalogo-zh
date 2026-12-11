#!/usr/bin/env bash
# install.sh 行为测试：每个用例一个沙盘（假 HOME + 假仓库），全程不碰真实插件目录。
# 重点验证「装坏了也不能毁掉正在用的旧版」。
set -uo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
FAIL=0
pass() { echo "PASS  $*"; }
fail() { echo "FAIL  $*"; FAIL=$((FAIL + 1)); }

# 造一个干净沙盘：仓库三件套 + 独立的 HOME。
sandbox() {
  local dir
  dir="$(mktemp -d)"
  mkdir -p "$dir/repo/desktop" "$dir/home"
  cp "$REPO/install.sh" "$dir/repo/install.sh"
  cp "$REPO/plugin.yaml" "$dir/repo/plugin.yaml"
  cp "$REPO/desktop/plugin.js" "$dir/repo/desktop/plugin.js"
  echo "$dir"
}

# 在沙盘里跑一次安装；HOME 指到沙盘，绝不碰本机真实目录。
run() {
  HOME="$1/home" HERMES_HOME="$1/home/.hermes" bash "$1/repo/install.sh" 2>&1
}

sum() { shasum "$1" 2>/dev/null | cut -d' ' -f1; }
SUB=".hermes/desktop-plugins/catalogo-zh/plugin.js"

# --- 1. 正常安装：产物非空、版本号落进去 ---
box="$(sandbox)"
out="$(run "$box")"; rc=$?
target="$box/home/$SUB"
if [ $rc -eq 0 ] && [ -s "$target" ] && grep -q "'1.1.0'" "$target"; then
  pass "正常安装：产物非空且版本号落进去"
else
  fail "正常安装 rc=$rc — $out"
fi
if [ -f "$target.bak" ]; then
  fail "首次安装不该产生备份"
else
  pass "首次安装不产生多余备份"
fi
rm -rf "$box"

# --- 2. 重复安装：旧副本进 .bak ---
box="$(sandbox)"
run "$box" >/dev/null
echo "/* 上一版标记 */" >> "$box/home/$SUB"
run "$box" >/dev/null
if grep -q "上一版标记" "$box/home/$SUB.bak" 2>/dev/null; then
  pass "重复安装把旧副本备份下来"
else
  fail "重复安装没备份旧副本"
fi
rm -rf "$box"

# --- 3. 版本号含斜杠：拒绝，旧文件一字节未动 ---
box="$(sandbox)"
run "$box" >/dev/null
before="$(sum "$box/home/$SUB")"
sed -i '' 's|^version: .*|version: "1.2.0/rc1"|' "$box/repo/plugin.yaml"
out="$(run "$box")"; rc=$?
after="$(sum "$box/home/$SUB")"
if [ $rc -ne 0 ] && [ "$before" = "$after" ]; then
  pass "版本号含斜杠被拒绝，旧文件一字节未动"
else
  fail "版本号含斜杠没拦住 rc=$rc — $out"
fi
rm -rf "$box"

# --- 4. 源码没有版本占位符：拒绝，旧文件一字节未动 ---
box="$(sandbox)"
run "$box" >/dev/null
before="$(sum "$box/home/$SUB")"
printf 'const PLUGIN_VERSION = "1.1.0"\nexport default {}\n' > "$box/repo/desktop/plugin.js"
out="$(run "$box")"; rc=$?
after="$(sum "$box/home/$SUB")"
if [ $rc -ne 0 ] && [ "$before" = "$after" ]; then
  pass "缺版本占位符被拒绝，旧文件一字节未动"
else
  fail "缺版本占位符没拦住 rc=$rc — $out"
fi
rm -rf "$box"

# --- 5. 源码为空：拒绝，旧文件一字节未动 ---
box="$(sandbox)"
run "$box" >/dev/null
before="$(sum "$box/home/$SUB")"
: > "$box/repo/desktop/plugin.js"
out="$(run "$box")"; rc=$?
after="$(sum "$box/home/$SUB")"
if [ $rc -ne 0 ] && [ "$before" = "$after" ]; then
  pass "空源码被拒绝，旧文件一字节未动"
else
  fail "空源码没拦住 rc=$rc — $out"
fi
rm -rf "$box"

# --- 6. 源码语法坏：拒绝，旧文件一字节未动 ---
box="$(sandbox)"
run "$box" >/dev/null
before="$(sum "$box/home/$SUB")"
printf "const PLUGIN_VERSION = '__PLUGIN_VERSION__'\nthis is not js(\n" > "$box/repo/desktop/plugin.js"
out="$(run "$box")"; rc=$?
after="$(sum "$box/home/$SUB")"
if [ $rc -ne 0 ] && [ "$before" = "$after" ]; then
  pass "语法错误被拒绝，旧文件一字节未动"
else
  fail "语法错误没拦住 rc=$rc — $out"
fi
rm -rf "$box"

# --- 7. 仓库缺 plugin.yaml：拒绝 ---
box="$(sandbox)"
rm -f "$box/repo/plugin.yaml"
out="$(run "$box")"; rc=$?
if [ $rc -ne 0 ]; then
  pass "缺 plugin.yaml 被拒绝"
else
  fail "缺 plugin.yaml 没拦住 — $out"
fi
rm -rf "$box"

echo ""
if [ $FAIL -eq 0 ]; then
  echo "全部通过"
else
  echo "失败 $FAIL 项"
  exit 1
fi
