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

// 来源筛选：真实数据分布 + 标签归一
const originOf = entry => {
  const s = String(entry.source ?? '')
  if (s === 'bundled') return 'builtin'
  if (s === 'git') return 'git'
  return 'user'
}
const dist = {}
for (const entry of rows) {
  const key = originOf(entry)
  dist[key] = (dist[key] ?? 0) + 1
}
console.log(`来源分布 内置 ${dist.builtin ?? 0} / 用户 ${dist.user ?? 0} / Git ${dist.git ?? 0}`)
if ((dist.builtin ?? 0) + (dist.user ?? 0) + (dist.git ?? 0) !== rows.length) {
  console.error('FAIL: 来源归类没有覆盖全部插件')
  process.exit(1)
}
if ((dist.builtin ?? 0) === 0 || (dist.user ?? 0) === 0) {
  console.error('FAIL: 内置或用户分类为空，筛选项无意义')
  process.exit(1)
}

const CATALOG_SOURCES = { official: '市场·官方', community: '市场·社区' }
const SOURCES = { bundled: '内置', user: '用户', git: 'Git', project: '项目', entrypoint: '入口' }
const sourceLabel = key => {
  const text = String(key ?? '')
  const market = /^catalog:(official|community)/.exec(text)
  if (market) return CATALOG_SOURCES[market[1]] ?? text
  return SOURCES[text] ?? text
}
const leaked = rows.filter(entry => sourceLabel(entry.source).startsWith('catalog:'))
if (leaked.length > 0) {
  console.error(`FAIL: ${leaked.length} 条来源标签仍是 catalog 长串`)
  process.exit(1)
}
console.log('标签归一：所有来源都不再显示 catalog: 前缀')

// 去重：同一插件多条注册记录只留版本最高的一条，key 才唯一。
const compareVersion = (a, b) => {
  const left = String(a ?? '').split('.').map(part => Number.parseInt(part, 10) || 0)
  const right = String(b ?? '').split('.').map(part => Number.parseInt(part, 10) || 0)
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}
const dedupeByName = input => {
  const best = new Map()
  for (const row of input) {
    const current = best.get(row.name)
    if (!current || compareVersion(row.version, current.version) > 0) best.set(row.name, row)
  }
  return [...best.values()]
}
const deduped = dedupeByName(rows)
const uniqueNames = new Set(rows.map(row => row.name)).size
console.log(`去重前 ${rows.length} 条 / 唯一名字 ${uniqueNames} / 去重后 ${deduped.length} 条`)
if (deduped.length !== uniqueNames) {
  console.error('FAIL: 去重结果与唯一名字数不一致')
  process.exit(1)
}
if (deduped.length === rows.length && rows.length !== uniqueNames) {
  console.error('FAIL: 存在重复名字但去重没有减少条目')
  process.exit(1)
}
const keySet = new Set(deduped.map(row => `${row.name}:${row.source ?? ''}:${row.version ?? ''}`))
if (keySet.size !== deduped.length) {
  console.error('FAIL: 去重后 key 仍有重复')
  process.exit(1)
}
console.log('去重后 key 全部唯一')

// 智能搜索：扩词分组匹配（模糊=任一；精确=每组各命中一次）
const FALLBACK_TERMS = { 记忆: ['memory', 'recall', 'hindsight', 'memo'], 搜索: ['search', 'query', 'find'] }
const fallbackGroups = raw => raw.split(/\s+/).filter(Boolean).map(term => ({ q: term, terms: [term, ...(FALLBACK_TERMS[term] ?? [])] }))
// 与 plugin.js 同一套规则：纯英文单词整词比（含复数），中文/多词按包含比，6 字母以上允许包含比，插件名前缀永远命中。
const ASCII_WORD = /^[a-z0-9]+$/
// 分类/等级的中文标签表：与 plugin.js 的 CATEGORIES / TIERS 保持一致（改了那边这里必须同步）。
const CATEGORIES = { tools: '工具', desktop: '桌面', models: '模型', automation: '自动化', general: '通用', memory: '记忆', platform: '平台', voice: '语音', web: '网页' }
const TIERS = { official: '官方', verified: '已验证', community: '社区' }
const hayOf = entry => {
  const labels = `${CATEGORIES[entry.category] ?? ''} ${TIERS[entry.tier] ?? ''}`
  const text = `${entry.title ?? ''} ${entry.name} ${entry.maintainer ?? ''} ${entry.description ?? ''} ${entry.category ?? ''} ${labels}`.toLowerCase()
  return {
    text,
    name: String(entry.name ?? '').toLowerCase(),
    words: new Set(text.split(/[^a-z0-9]+/).filter(Boolean))
  }
}
const termHit = (hay, term) => {
  const text = String(term ?? '').trim().toLowerCase()
  if (!text) return false
  if (!ASCII_WORD.test(text)) return hay.text.includes(text)
  if (hay.name.startsWith(text)) return true
  if (hay.words.has(text) || hay.words.has(`${text}s`) || hay.words.has(`${text}es`)) return true
  return text.length >= 6 && hay.text.includes(text)
}
const matchGroups = (entry, groups, mode) => {
  if (!groups.length) return true
  const hay = hayOf(entry)
  const hits = groups.map(group => group.terms.some(term => termHit(hay, term)))
  return mode === 'exact' ? hits.every(Boolean) : hits.some(Boolean)
}
// 手打（不点搜索按钮）也走本地小词表：与 plugin.js 的 tokenHit / matchText 保持一致。
const tokenHit = (hay, token) => termHit(hay, token) || (FALLBACK_TERMS[String(token ?? '').trim()] ?? []).some(term => termHit(hay, term))
const matchText = (entry, needle) => !needle || needle.split(/\s+/).filter(Boolean).every(token => tokenHit(hayOf(entry), token))

// 中文分类/等级标签必须能搜到：数据里是英文代号，用户看着中文标签打字。
const desktopRow = { name: 'zz-sample', description: 'sample entry', category: 'desktop', tier: 'community' }
for (const [needle, expect] of [['桌面', true], ['社区', true], ['工具', false], ['desktop', true]]) {
  const got = matchText(desktopRow, needle)
  if (got !== expect) {
    console.error(`FAIL: 分类标签检索 needle=${needle} 期望 ${expect} 实际 ${got}`)
    process.exit(1)
  }
}
console.log('分类标签检索：搜「桌面」「社区」命中 desktop/community 条目；搜「工具」不误命中')

// 手打中文走本地词表：真数据里搜「记忆」必须命中 memory/recall/hindsight 相关插件。
const typedHits = rows.filter(row => matchText(row, '记忆'))
if (typedHits.length === 0) {
  console.error('FAIL: 手打「记忆」一条都没命中，本地小词表没生效')
  process.exit(1)
}
console.log(`手打中文走本地词表：「记忆」命中 ${typedHits.length} 条`)

// 相关度分档：与 plugin.js 的 fieldHay/fieldsOf/termTier/tokenTier/relevanceTier/sortByRelevance 保持一致。
const fieldHay = (text, name = '') => {
  const lower = String(text ?? '').toLowerCase()
  return { text: lower, name: String(name ?? '').toLowerCase(), words: new Set(lower.split(/[^a-z0-9]+/).filter(Boolean)) }
}
const fieldsOf = entry => ({
  name: fieldHay(entry.name, entry.name),
  label: fieldHay(`${CATEGORIES[entry.category] ?? ''} ${TIERS[entry.tier] ?? ''}`),
  rest: fieldHay(`${entry.title ?? ''} ${entry.maintainer ?? ''} ${entry.description ?? ''} ${entry.category ?? ''}`)
})
const termTier = (entry, term) => {
  const f = fieldsOf(entry)
  if (termHit(f.name, term)) return 0
  if (termHit(f.label, term)) return 1
  if (termHit(f.rest, term)) return 2
  return 3
}
const tokenTier = (entry, token) => {
  const raw = String(token ?? '').trim()
  if (!raw) return 3
  let best = termTier(entry, raw)
  for (const synonym of FALLBACK_TERMS[raw] ?? []) best = Math.min(best, termTier(entry, synonym))
  return best
}
const relevanceTier = (entry, needle) => {
  const tokens = String(needle ?? '').split(/\s+/).filter(Boolean)
  if (!tokens.length) return 0
  return Math.max(...tokens.map(token => tokenTier(entry, token)))
}
const sortByRelevance = (list, needle) => list
  .map((entry, index) => ({ entry, index, tier: relevanceTier(entry, needle) }))
  .sort((a, b) => (a.tier - b.tier) || (a.index - b.index))
  .map(item => item.entry)

// 排序只改顺序、不改命中集合：条数与名字集合必须完全一致。
const ranked = sortByRelevance(typedHits, '记忆')
if (ranked.length !== typedHits.length) {
  console.error(`FAIL: 排序后条数变了 ${typedHits.length} -> ${ranked.length}`)
  process.exit(1)
}
if (new Set(ranked.map(row => row.name)).size !== new Set(typedHits.map(row => row.name)).size) {
  console.error('FAIL: 排序后命中集合变了')
  process.exit(1)
}
// 档位必须单调不降，且第一条就是全列表里最好的那一档。
const tiers = ranked.map(row => relevanceTier(row, '记忆'))
for (let i = 1; i < tiers.length; i += 1) {
  if (tiers[i] < tiers[i - 1]) {
    console.error(`FAIL: 档位乱序，第 ${i} 条 ${tiers[i]} 比上一条 ${tiers[i - 1]} 更靠前`)
    process.exit(1)
  }
}
if (tiers[0] !== Math.min(...tiers)) {
  console.error('FAIL: 第一条不是最好档位，排序没生效')
  process.exit(1)
}
const tierCount = [0, 1, 2].map(tier => tiers.filter(value => value === tier).length)
console.log(`相关度排序：「记忆」${ranked.length} 条，名字命中 ${tierCount[0]} / 标签命中 ${tierCount[1]} / 只在介绍里 ${tierCount[2]}；条数与排序前一致`)

// 短词行为单测：os/ui/ai 这类两三个字母的词必须整词命中，否则整张表都会被带出来。
const unit = 'host the most useful build guide with a desktop ui and ai agents on macOS'
const unitHay = hayOf({ description: unit })
for (const [term, expect] of [['os', false], ['hos', false], ['uild', false], ['ui', true], ['ai', true], ['agent', true], ['agents', true], ['desktop', true], ['macos', true]]) {
  const got = termHit(unitHay, term)
  if (got !== expect) {
    console.error(`FAIL: 短词单测 term=${term} 期望 ${expect} 实际 ${got}`)
    process.exit(1)
  }
}
console.log('短词单测：os/hos/uild 这类词中片段不命中；ui/ai/agent(s)/desktop/macos 整词命中')

const oneTerm = fallbackGroups('记忆')
const twoTerms = fallbackGroups('记忆 搜索')
const fuzzyHits = rows.filter(row => matchGroups(row, oneTerm, 'fuzzy'))
const exactHits = rows.filter(row => matchGroups(row, twoTerms, 'exact'))
console.log(`扩词匹配：记忆(模糊) 命中 ${fuzzyHits.length} 条；记忆+搜索(精确) 命中 ${exactHits.length} 条`)
// 名前缀必须命中：拿一个真实插件名的前 3 个字母去搜，必须能搜回它自己。
const sample = rows.find(row => /^[a-z][a-z0-9-]{5,}$/i.test(row.name ?? ''))
if (!sample) {
  console.error('FAIL: 已安装列表里找不到可测名前缀的样本')
  process.exit(1)
}
const prefix = sample.name.slice(0, 3).toLowerCase()
const prefixHits = rows.filter(row => matchGroups(row, [{ terms: [prefix] }], 'fuzzy'))
console.log(`名前缀匹配：${prefix} 命中 ${prefixHits.length} 条（样本 ${sample.name}）`)
if (!prefixHits.some(row => row.name === sample.name)) {
  console.error('FAIL: 名前缀没命中样本自身，规则没生效')
  process.exit(1)
}
if (fuzzyHits.length === 0) {
  console.error('FAIL: 模糊模式「记忆」一条都命中不了，扩词没生效')
  process.exit(1)
}
if (exactHits.length > fuzzyHits.length) {
  console.error('FAIL: 精确模式结果比模糊还多，AND/OR 用反了')
  process.exit(1)
}
if (!fuzzyHits.some(row => /memory|recall|hindsight/i.test(row.description ?? row.name))) {
  console.error('FAIL: 模糊命中里没有 memory/recall 相关插件，扩词没起作用')
  process.exit(1)
}

const src = readFileSync(SRC, 'utf8')
const installSrc = readFileSync('install.sh', 'utf8')
const checks = [
  ['originOf 按三分类归类', /function originOf\(entry\)/.test(src)],
  ['同名去重函数存在', /function dedupeByName\(rows\)/.test(src)],
  ['列表 key 含来源与版本', /key: `\$\{entry\.id \?\? entry\.name\}:\$\{entry\.source \?\? ''\}:\$\{entry\.version \?\? ''\}`/.test(src)],
  ['已安装列表先过 dedupeByName', /if \(tab === 'installed'\) return dedupeByName\(rawEntries\)/.test(src)],
  ['扩词调 llm.oneshot', /host\.request\(\s*'llm\.oneshot'/.test(src)],
  ['滑块默认模糊', /\?\? 'fuzzy'\)/.test(src)],
  ['精确/模糊两种匹配', /mode === 'exact' \? hits\.every\(Boolean\) : hits\.some\(Boolean\)/.test(src)],
  ['模型失败有本地降级', /fallbackGroups\(raw\)/.test(src)],
  ['结果行显示扩出的词', /activeGroups\.flatMap\(group => group\.terms\)/.test(src)],
  ['搜索区有常驻模型说明', /function modelNote\(t\)/.test(src) && /modelNote\(t\) \}/.test(src)],
  ['说明里的秒数读超时常量', /replace\('\{s\}', String\(SEARCH_MODEL_TIMEOUT_MS \/ 1000\)\)/.test(src)],
  ['说明不硬写模型名（插件读不到 auxiliary）', !/deepseek-v4\.1-flash/.test(src) && !/expandModelFallback/.test(src)],
  ['模型说明中英文案都有', /扩词用「标题生成」槽的模型/.test(src) && /title-generation slot model/.test(src)],
  ['说明行常驻渲染，不再等 activeGroups', !/activeGroups && jsxs\('div', \{ className: 'hermes-cat-searchnote'/.test(src)],
  ['扩词超时 8 秒', /const SEARCH_MODEL_TIMEOUT_MS = 8000/.test(src)],
  ['降级结果单独缓存 30 秒', /const DEGRADED_CACHE_MS = 30 \* 1000/.test(src) && /cached\?\.degraded \? DEGRADED_CACHE_MS/.test(src)],
  ['手打与扩词共用整词规则', /function termHit\(hay, term\)/.test(src) && /every\(token => tokenHit\(hay, token\)\)/.test(src) && /terms\.some\(term => termHit\(hay, term\)\)/.test(src)],
  ['分类/等级中文标签进检索文本', /CATEGORIES\[entry\.category\] \?\? ''/.test(src) && /TIERS\[entry\.tier\] \?\? ''/.test(src)],
  ['手打中文走本地小词表', /function tokenHit\(hay, token\)/.test(src) && /FALLBACK_TERMS\[String\(token \?\? ''\)\.trim\(\)\]/.test(src)],
  ['搜索不读翻译缓存', !/tokenHit[\s\S]{0,200}translationFor/.test(src) && !/trans\[entry\.name\][\s\S]{0,120}termHit/.test(src)],
  ['相关度分档函数存在', /function relevanceTier\(entry, query\)/.test(src) && /function sortByRelevance\(rows, query\)/.test(src)],
  ['分档顺序：名字 > 标签 > 介绍', /if \(termHit\(fields\.name, term\)\) return 0[\s\S]{0,80}if \(termHit\(fields\.label, term\)\) return 1[\s\S]{0,80}if \(termHit\(fields\.rest, term\)\) return 2/.test(src)],
  ['排序只在有查询时生效', /if \(!activeGroups && !needle\) return rows/.test(src) && /sortByRelevance\(rows, \{ needle, groups: activeGroups, mode \}\)/.test(src)],
  ['同档保持原顺序（稳定排序）', /\(a\.tier - b\.tier\) \|\| \(a\.index - b\.index\)/.test(src)],
  ['降级时也显示关键词', !/activeGroups && !activeSearch\.degraded && jsx\('span', \{ className: 'hermes-cat-terms'/.test(src)],
  ['i18n 不再有重复 translating 键', (src.match(/^    translating:/gm) || []).length === 2],
  ['来源筛选项存在', /const \[origin, setOrigin\] = useState\(restored\?\.origin \?\? ''\)/.test(src)],
  ['来源参与过滤', /origin && originOf\(entry\) !== origin/.test(src)],
  ['catalog 标签归一表存在', /const CATALOG_SOURCES = \{ official: '市场·官方', community: '市场·社区' \}/.test(src)],
  ['来源下拉已渲染', /value: 'builtin', children: SOURCES\.bundled/.test(src)],
  ['translationFor 用 descOf 比较', /hit\.text === descOf\(entry\)/.test(src)],
  ['不再用未 trim 的原文比较', !/hit\.text === \(entry\.description \?\? ''\)/.test(src)],
  ['预读缓存也走 descOf', /const source = descOf\(entry\)/.test(src)],
  ['入队文本走 descOf', /const text = descOf\(entry\)/.test(src)],
  ['PluginRow 已 memo', /const PluginRow = memo\(/.test(src)],
  ['描述区定高', /\.hermes-cat-desc\{[^}]*min-height:51px/.test(src)],
  ['操作区定高', /\.hermes-cat-actions\{[^}]*min-height:26px/.test(src)],
  ['预热 600px', /VIEWPORT_MARGIN = '600px'/],
  ['三个页签（含收藏夹）', /tab === 'favorites'/.test(src) && /t\('tabFavorites'\)/.test(src)],
  ['收藏存本机且 key 有版本前缀', /FAV_KEY/.test(src) && /fav:v1/.test(src) && /localStorage\.setItem\(FAV_KEY/.test(src)],
  ['收藏夹按收藏时间倒序', /favs\[b\.name\] - favs\[a\.name\]/.test(src)],
  ['收藏夹复用市场数据', /marketEntries\.filter\(entry => favs\[entry\.name\]\)/.test(src)],
  ['行内显示星数', /starText\(entry\.stars\)/.test(src) && /★ \$\{stars\}/.test(src)],
  ['星数上万压成万', /toFixed\(1\)\}万/.test(src)],
  ['收藏时间可读且补零', /function favTimeText\(at\)/.test(src) && /padStart\(2, '0'\)/.test(src)],
  ['收藏夹空态有专门文案', /t\('noFavorites'\)/.test(src)],
  ['市场页有只看收藏开关', /onlyFav && !favs\[entry\.name\]/.test(src) && /t\('onlyFavorites'\)/.test(src)],
  ['收藏按钮阻止冒泡', /className: 'hermes-cat-fav'/.test(src) && /event\.stopPropagation\(\)\s*\n\s*onToggleFav\?\.\(entry\.name\)/.test(src)],
  ['收藏相关中英文案成对', ['tabFavorites', 'onlyFavorites', 'addFavorite', 'removeFavorite', 'savedAt', 'starsLabel', 'noFavorites']
    .every(key => (src.match(new RegExp('^    ' + key + ':', 'gm')) || []).length === 2)],
  ['插件名前缀算命中', /if \(hay\.name\.startsWith\(text\)\) return true/.test(src)],
  ['版本号写真值（市场安装不跑 install.sh）', /const PLUGIN_VERSION = '\d+\.\d+\.\d+'/.test(src)],
  ['源码不再含版本占位符', !/__PLUGIN_VERSION__/.test(src)],
  ['标题渲染拼接版本后缀', /\$\{versionSuffix\(\)\}/.test(src)],
  ['列表走窗口化组件', /function VirtualList\(/.test(src)],
  ['窗口化只渲染视口片段', /entries\.slice\(start, end\)\.map\(renderRow\)/.test(src)],
  ['不再全量 map 渲染', !/filtered\.map\(entry => jsx\(PluginRow/.test(src)],
  ['行高与缓冲是常量且有注释', /const ROW_H = 156/.test(src) && /const OVERSCAN = 8/.test(src)],
  ['滚动用 rAF 节流', /requestAnimationFrame\(\(\) => \{/.test(src)],
  ['行高有真实校准', /getBoundingClientRect\(\)\.height/.test(src)],
  ['分栏可拖动（col-resize）', /cursor:col-resize/.test(src)],
  ['两栏都有最小宽度', /const LIST_MIN_W = 360/.test(src) && /const DETAIL_MIN_W = 300/.test(src)],
  ['分隔条双击复位', /onSplitDouble/.test(src) && /onDoubleClick: onSplitDouble/.test(src)],
  ['分栏宽度存本机', /split:v1/.test(src) && /localStorage\.setItem\(SPLIT_KEY/.test(src)],
  ['市场标出本机已安装', /const installedNames = useMemo/.test(src) && /installedNames\.has\(entry\.name\)/.test(src)],
  ['已安装徽章有文案', /installedTag: '已安装'/.test(src) && /installedTag: 'Installed'/.test(src)],
  ['详情给设置入口', /manageInSettings/.test(src) && /host\.navigate\('\/settings'\)/.test(src)],
  ['一键复制用剪贴板', /const CopyButton = memo/.test(src) && /navigator\.clipboard\.writeText\(text\)/.test(src)],
  ['复制成功有反馈', /state === 'done' \? t\('copied'\)/.test(src) && /setTimeout\(\(\) => setState\('idle'\), 1200\)/.test(src)],
  ['三处都有复制：名/作者/版本', /copy-name/.test(src) && /copy-author/.test(src) && /copy-version/.test(src)],
  ['现场快照有独立键', /snapshot:v1/.test(src) && /function readSnapshot/.test(src)],
  ['恢复时跳过首次回顶', /skipFirstResetRef/.test(src) && /firstResetRef/.test(src)],
  ['搜索结果也存档（词表进快照）', /useState\(sanitizeActiveSearch\(restored\?\.activeSearch\)\)/.test(src)],
  ['词表坏值退回字面匹配', /function sanitizeActiveSearch/.test(src) && /if \(!groups\.length\) return null/.test(src)],
  ['快照里带搜索词表', /onlyFav, activeSearch \}/.test(src)],
  ['滚动位置等数据齐再放', /scrollRestoredRef/.test(src) && /el\.scrollHeight < target/.test(src)],
  ['install.sh 先写临时文件再 mv', /TMP="\$DEST\/\.plugin\.js\.tmp\.\$\$"/.test(installSrc) && /mv -f "\$TMP" "\$TARGET"/.test(installSrc)],
  ['install.sh 落盘前自检产物', /grep -q "\^const PLUGIN_VERSION = '\$\{VERSION\}'\$" "\$TMP"/.test(installSrc) && /node --input-type=module --check < "\$TMP"/.test(installSrc) && /-s "\$TMP"/.test(installSrc)],
  ['install.sh 覆盖前备份旧副本', /cp -f "\$TARGET" "\$BACKUP"/.test(installSrc)],
  ['install.sh 拦版本号里的 sed 分隔符', /--input-type/.test(installSrc) && /\*\/\*/.test(installSrc) && /版本号不能含/.test(installSrc)],
  ['安装走 plugins.manage 而非 hermes:// 深链', /action: 'install', catalog_name: entry\.name, enable: true/.test(src) && !/hermes:\/\/plugin\/install/.test(src)],
  ['安装前先确认再动手', /phase: 'confirm'/.test(src) && /installConfirmYes/.test(src)],
  ['安装结果可见（成功/失败/重试）', /installedDone/.test(src) && /installFailed/.test(src) && /phase: 'failed'/.test(src)],
  ['装完刷新已安装列表', /onInstalled/.test(src) && /installed\.refetch\(\)/.test(src)],
  ['安装超时对齐 Hermes 自家上限', /INSTALL_TIMEOUT_MS = 120000/.test(src)],
  // jsx-runtime 的第三个参数是 key，不是 children；写了就是渲染出空节点、按钮凭空消失。
  ['jsx/jsxs 只用 props.children，不碰第三参', !/jsxs?\('[a-z]+', \{ className: [^}]*\}, \[/.test(src)]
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
// 安装副本 = 源码的 PLUGIN_VERSION 行按 plugin.yaml 的 version 重写。
// 源码已写真版本号；本地安装仍以 plugin.yaml 为真相源，两处必须一致。
const yaml = readFileSync('plugin.yaml', 'utf8')
const version = /^version:\s*"?([^"\n]+)"?\s*$/m.exec(yaml)?.[1]
if (!version) {
  console.error('FAIL: 读不到 plugin.yaml 的 version')
  process.exit(1)
}
const srcVersion = /^const PLUGIN_VERSION = '([^']+)'$/m.exec(src)?.[1]
if (srcVersion !== version) {
  console.error(`FAIL: 源码版本号 ${srcVersion} 与 plugin.yaml ${version} 不一致——升版本时两处都要改`)
  process.exit(1)
}
const expected = src.replace(/^const PLUGIN_VERSION = '[^']*'$/m, `const PLUGIN_VERSION = '${version}'`)
const actual = readFileSync(DEST, 'utf8')
const sha = text => createHash('sha256').update(text).digest('hex').slice(0, 12)
console.log(`源码 ${sha(readFileSync(SRC, 'utf8'))}  注入后 ${sha(expected)}  副本 ${sha(actual)}  (v${version})`)
if (actual !== expected) {
  console.error('FAIL: 安装副本与「源码 + 注入版本」不一致——可能没跑 install.sh，或副本来自旧版本')
  process.exit(1)
}

if (bad > 0) process.exit(1)
console.log('PASS: 尾空白样本旧逻辑全失效、新逻辑全命中；源码与安装副本一致')
