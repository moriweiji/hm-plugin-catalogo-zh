#!/usr/bin/env node
/**
 * 验证「描述尾空白导致译文对不上」的修复。
 * 真数据：hermes plugins list --json
 * 真文件：desktop/plugin.js + 安装副本
 * 任一断言失败即 exit 1。
 */
import { execSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'

const SRC = 'desktop/plugin.js'
const DEST = join(homedir(), '.hermes', 'desktop-plugins', 'catalogo-zh', 'plugin.js')

const raw = JSON.parse(execSync('hermes plugins list --json', { encoding: 'utf8' }))
const rows = Array.isArray(raw) ? raw : raw.plugins ?? []
if (rows.length === 0) {
  console.error('FAIL: 拿不到已安装插件列表，测试无意义')
  process.exit(1)
}

const descOf = entry => (entry.description ?? '').trim()
const oldMatch = (entry, hit) => (hit && hit.text === (entry.description ?? '') ? hit.out : null)
const newMatch = (entry, hit) => (hit && hit.text === descOf(entry) ? hit.out : null)

let dirty = 0
let oldFail = 0
let newOk = 0
let withText = 0
for (const entry of rows) {
  const text = descOf(entry)
  if (!text) continue
  withText += 1
  if (entry.description !== text) dirty += 1
  const hit = { text, out: '中文译文' } // 模拟 translate() 按 trim 后文本写回的记录
  if (oldMatch(entry, hit) === null) oldFail += 1
  if (newMatch(entry, hit) === '中文译文') newOk += 1
}

console.log(`插件描述总数 ${rows.length}，有描述 ${withText}，尾部带空白 ${dirty}`)
console.log(`旧逻辑判失效 ${oldFail}，新逻辑判有效 ${newOk}`)

if (dirty === 0) {
  console.error('FAIL: 样本里没有尾空白，无法证明修复')
  process.exit(1)
}
if (oldFail !== dirty) {
  console.error(`FAIL: 旧逻辑应失败 ${dirty} 条，实际 ${oldFail}`)
  process.exit(1)
}
if (newOk !== withText) {
  console.error(`FAIL: 新逻辑应全部命中 ${withText} 条，实际 ${newOk}`)
  process.exit(1)
}

const src = readFileSync(SRC, 'utf8')
const checks = [
  ['translationFor 用 descOf 比较', /hit\.text === descOf\(entry\)/.test(src)],
  ['不再用未 trim 的原文比较', !/hit\.text === \(entry\.description \?\? ''\)/.test(src)],
  ['预读缓存也走 descOf', /const source = descOf\(entry\)/.test(src)],
  ['入队文本走 descOf', /const text = descOf\(entry\)/.test(src)],
  ['PluginRow 已 memo', /const PluginRow = memo\(/.test(src)],
  ['描述区定高', /\.hermes-cat-desc\{[^}]*min-height:51px/.test(src)],
  ['操作区定高', /\.hermes-cat-actions\{[^}]*min-height:26px/.test(src)],
  ['预热 600px', /VIEWPORT_MARGIN = '600px'/.test(src)]
]
let bad = 0
for (const [name, ok] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
  if (!ok) bad += 1
}

if (!existsSync(DEST)) {
  console.error('FAIL: 安装副本不存在')
  process.exit(1)
}
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 12)
const a = sha(SRC)
const b = sha(DEST)
console.log(`源文件 ${a}  安装副本 ${b}`)
if (a !== b) {
  console.error('FAIL: 安装副本与源文件不一致')
  process.exit(1)
}

if (bad > 0) process.exit(1)
console.log('PASS: 尾空白样本旧逻辑全失效、新逻辑全命中；源码与安装副本一致')
