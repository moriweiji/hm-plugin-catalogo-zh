/**
 * 插件目录（中文）— Hermes 桌面的原生页面：
 *   1) 本机已安装插件（来自 gateway 的 plugins.manage 列表）
 *   2) 官方插件市场（公开 catalog.json）
 * 两条来源的英文描述都可按需翻译成简体中文，
 * 翻译结果本地缓存，失败时保留英文原文。
 *
 * 改造自 Lazzdaycod/hermes-lang-it 的 catalogo-it（MIT）。
 */

import {
  Badge,
  Button,
  Codicon,
  host,
  PALETTE_AREA,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  SearchField,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  usePluginI18n,
  useQuery
} from '@hermes/plugin-sdk'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'catalogo-zh'

/**
 * 版本号真相源是 plugin.yaml；源码直接写真版本号——市场安装不跑 install.sh，
 * 占位符会原样露给用户（官方审核 PR#167724 必修项）。
 * install.sh 本地安装时仍按 plugin.yaml 重写这一行，两处不会漂移。
 */
const PLUGIN_VERSION = '1.3.1'

/**
 * 标题旁的版本后缀。
 * 用「像不像版本号」判断，值异常时安静降级为空后缀，不报错。
 */
function versionSuffix() {
  return /^\d+(\.\d+)+/.test(PLUGIN_VERSION) ? ` v${PLUGIN_VERSION}` : ''
}
const CATALOG_URL = 'https://hermes-agent.nousresearch.com/docs/api/plugins.json'

/** 目标语言：简体中文。翻译服务和缓存 key 都依赖它，改动时同步升 CACHE_VERSION。 */
const TARGET_LANG = 'zh-CN'

/** 缓存版本前缀：翻译引擎/提示词变化时升版本，旧缓存整体失效。 */
const CACHE_VERSION = 'v1'
/** 30 天过期：插件描述属于低频变更数据，30 天足够新，也不至于无限膨胀。 */
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000
/** 单条描述最多翻 1500 字符：长描述截断翻译，避免免费端点的 URL 长度上限。 */
const MAX_CHARS = 1500
/** 队列间隔 1200ms：Google 免费端点对连续请求敏感，300ms 实测连发 40 条后被 429。 */
const QUEUE_GAP_MS = 1200
/** 单条最多尝试 3 次；退避 4s / 12s，给限流留恢复时间。 */
const MAX_ATTEMPTS = 3
const RETRY_DELAYS = [4000, 12000]
/** 首屏自动翻 6 条：再多了会撞限流，剩下的滑到眼前再翻。 */
const FIRST_SCREEN_COUNT = 6
/** 视口预热 600px：约一屏，快滚时译文已就位，避免滚到眼前才变高。 */
const VIEWPORT_MARGIN = '600px'

/**
 * 窗口化列表的行高：实测 156px（AX 树里相邻两行 name 的 y 差）。
 * 描述区是 -webkit-line-clamp:3 + min-height:51px、操作区 min-height:26px，都是固定值，
 * 所以整行高度不随内容变化。改 CSS 这几项必须同步改这里。
 * 运行时会用真实渲染的第一行高度校准一次，常量只是首帧初值。
 */
const ROW_H = 156
/** 上下各多渲染 8 行：React 提交比滚动事件晚一帧，缓冲用来吸收快速拖动时的这段延迟。 */
const OVERSCAN = 8
/** 收藏夹存储 key：只存本机（localStorage），键=插件名，值=收藏时间戳(ms)。改结构时升 v1。 */
const FAV_KEY = `${ID}:fav:v1`

/** 分隔条宽度 6px：够抓得住，又不占视觉空间。 */
const SPLIT_W = 6
/** 列表最小宽度 360px：再窄插件名和三行描述就被截断了。 */
const LIST_MIN_W = 360
/** 详情最小宽度 300px：刚好放下标题、正文和安装按钮。 */
const DETAIL_MIN_W = 300
/** 分隔条位置存本机；结构变化时升 v1，旧值自动作废。 */
const SPLIT_KEY = `${ID}:split:v1`
/** 详情默认宽度：没拖过时用它（与旧版视觉一致）。 */
const DEFAULT_DETAIL = (bodyW) => Math.min(420, Math.round(bodyW * 0.46))

/** 读回上次拖的详情宽度；没存过或读坏了返回 0，表示用默认值。 */
function readSplit() {
  try {
    const raw = Number(localStorage.getItem(SPLIT_KEY))
    return Number.isFinite(raw) && raw > 0 ? raw : 0
  } catch {
    return 0
  }
}

/**
 * 离开页面时的现场快照。宿主切到别的页会把这整棵树卸掉，useState 全部归零，
 * 所以「你看到哪」只能自己存。结构变了升 v1，旧值自动作废。
 */
const SNAP_KEY = `${ID}:snapshot:v1`

/** 读回上次离开时的现场；没存过或读坏了返回 null，让各状态回落到默认值。 */
function readSnapshot() {
  try {
    const raw = localStorage.getItem(SNAP_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

/**
 * 快照里的搜索词表要过一遍筛：坏值直接丢掉，宁可退回字面匹配，也不能让筛选函数在渲染时崩。
 * 上限跟扩词解析那边对齐（每组 6 词、最多 8 组）——值是本插件自己写的，但本机存储可能被手改过。
 */
function sanitizeActiveSearch(value) {
  if (!value || typeof value !== 'object') return null
  const raw = typeof value.raw === 'string' ? value.raw.trim() : ''
  if (!raw || !Array.isArray(value.groups)) return null
  const groups = value.groups
    .filter(group => group && Array.isArray(group.terms))
    .map(group => ({
      q: typeof group.q === 'string' ? group.q : '',
      terms: [...new Set(group.terms.map(term => String(term ?? '').trim()).filter(Boolean))].slice(0, 6)
    }))
    .filter(group => group.terms.length)
    .slice(0, 8)
  if (!groups.length) return null
  return { raw, groups, degraded: value.degraded === true }
}

const CATEGORIES = {
  tools: '工具',
  desktop: '桌面',
  models: '模型',
  automation: '自动化',
  general: '通用',
  memory: '记忆',
  platform: '平台',
  voice: '语音',
  web: '网页'
}
const TIERS = { official: '官方', verified: '已验证', community: '社区' }
const SOURCES = { bundled: '内置', user: '用户', git: 'Git', project: '项目', entrypoint: '入口' }
/** 市场安装来源的显示名：source 里带安装时的 commit 哈希，不能直接展示。 */
const CATALOG_SOURCES = { official: '市场·官方', community: '市场·社区' }
const STATUS = { enabled: '已启用', disabled: '已停用', 'not enabled': '未启用' }

const LOCALES = {
  en: {
    title: 'Plugin Catalog',
    subtitle: 'Installed plugins and the official market, descriptions translatable to Chinese',
    splitHint: 'Drag to resize, double-click to reset',
    tabInstalled: 'Installed',
    tabMarket: 'Market',
    searchPlaceholder: 'Search plugins…',
    search: 'Search',
    searching: 'Reading…',
    fuzzy: 'Fuzzy',
    exact: 'Exact',
    searchTerms: 'Terms',
    searchDegraded: 'Model unavailable — searched raw text',
    searchHint: 'Try token, memory, web…',
    searchModelNote: 'Terms expanded by the title-generation slot model · raw-text search after {s}s',
    category: 'Category',
    tier: 'Tier',
    status: 'Status',
    origin: 'Source',
    all: 'All',
    plugins: 'plugins',
    loading: 'Loading…',
    error: 'Could not load the list.',
    retry: 'Try again',
    translate: 'Translate',
    translating: 'Translating…',
    showOriginal: 'Show original',
    showTranslation: 'Show translation',
    translatedTag: 'Chinese',
    pending: 'queue',
    noResults: 'No plugins match your search.',
    by: 'by',
    repository: 'Repository',
    docs: 'Documentation',
    version: 'Version',
    platforms: 'Platforms',
    install: 'Install plugin',
    installConfirm: 'Install this plugin? It will be enabled right away.',
    installConfirmYes: 'Install',
    installCancel: 'Cancel',
    installing: 'Installing…',
    installedDone: 'Installed and enabled.',
    installFailed: 'Install failed',
    installRetry: 'Retry',
    navLabel: 'Plugin Catalog',
    openLabel: 'Open plugin catalog',
    searchLabel: 'Search plugin catalog…',
    installedHint: 'Read-only view. Toggle plugins in Settings → Plugins.',
    installedTag: 'Installed',
    manageInSettings: 'Manage in Settings',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Copy failed',
    copyAuthor: 'Copy author',
    copyVersion: 'Copy version',
    tabFavorites: 'Favorites',
    onlyFavorites: 'Favorites only',
    addFavorite: 'Add to favorites',
    removeFavorite: 'Remove from favorites',
    savedAt: 'Saved',
    starsLabel: 'stars',
    noFavorites: 'No favorites yet — bookmark a plugin in the marketplace to keep it here.'
  },
  zh: {
    title: '插件目录',
    subtitle: '本机已安装插件与官方插件市场，滑到哪译到哪',
    splitHint: '拖动调整宽度，双击复位',
    tabInstalled: '已安装',
    tabMarket: '插件市场',
    searchPlaceholder: '搜索插件…',
    search: '搜索',
    searching: '识别中…',
    fuzzy: '模糊',
    exact: '精确',
    searchTerms: '关键词',
    searchDegraded: '模型未响应，已按原文搜索',
    searchHint: '试试 token、记忆、网页…',
    searchModelNote: '扩词用「标题生成」槽的模型 · {s} 秒没响应就按原文搜索',
    category: '分类',
    tier: '层级',
    status: '状态',
    origin: '来源',
    all: '全部',
    plugins: '个插件',
    loading: '加载中…',
    error: '列表加载失败。',
    retry: '重试',
    translate: '翻译描述',
    translating: '翻译中…',
    showOriginal: '显示原文',
    showTranslation: '显示译文',
    translatedTag: '中文',
    pending: '待翻',
    noResults: '没有匹配的插件。',
    by: '作者',
    repository: '仓库',
    docs: '文档',
    version: '版本',
    platforms: '平台',
    install: '安装插件',
    installConfirm: '装这个插件？装完会立刻启用。',
    installConfirmYes: '确认安装',
    installCancel: '取消',
    installing: '正在安装…',
    installedDone: '已装好并启用。',
    installFailed: '安装失败',
    installRetry: '重试',
    navLabel: '插件目录',
    openLabel: '打开插件目录',
    searchLabel: '搜索插件目录…',
    installedHint: '此页只读；启用/停用请到 设置 → 插件。',
    installedTag: '已安装',
    manageInSettings: '去设置里管理',
    copy: '复制',
    copied: '已复制',
    copyFailed: '复制失败',
    copyAuthor: '复制作者',
    copyVersion: '复制版本',
    tabFavorites: '收藏夹',
    onlyFavorites: '只看收藏',
    addFavorite: '加入收藏',
    removeFavorite: '取消收藏',
    savedAt: '收藏于',
    starsLabel: '星',
    noFavorites: '收藏夹还是空的：去「插件市场」点书签图标收进来。'
  }
}

const CSS = `
.hermes-cat-wrap{display:flex;flex-direction:column;height:100%;min-height:0;color:var(--ui-text-primary);background:var(--ui-bg-editor)}
.hermes-cat-head{display:flex;flex-direction:column;gap:8px;padding:10px 16px;border-bottom:1px solid var(--ui-stroke-secondary);flex-shrink:0;background:var(--ui-bg-editor)}
.hermes-cat-head-top{display:flex;flex-direction:row;align-items:center;gap:12px}
.hermes-cat-title{font-size:14px;font-weight:600;line-height:20px;color:var(--ui-text-primary)}
.hermes-cat-sub{font-size:12px;line-height:16px;color:var(--ui-text-secondary)}
.hermes-cat-tabs{display:flex;align-items:center;gap:6px}
.hermes-cat-tab{height:26px;padding:0 10px;border-radius:6px;border:1px solid transparent;background:transparent;color:var(--ui-text-secondary);font-size:12px;cursor:pointer}
.hermes-cat-tab[data-active=true]{background:var(--ui-fill-tertiary);border-color:var(--ui-stroke-secondary);color:var(--ui-text-primary);font-weight:600}
.hermes-cat-tools{display:flex;align-items:center;gap:8px;flex:1;min-width:0}
.hermes-cat-search{flex:1;min-width:0}
.hermes-cat-search input{font-size:13px;height:32px;min-width:0}
.hermes-cat-searchbox{display:flex;align-items:center;gap:8px;padding:4px 6px 4px 14px;border:1px solid var(--ui-stroke-secondary);border-radius:10px;background:var(--ui-bg-elevated);flex:1;min-width:240px;min-height:36px}
.hermes-cat-searchbox .hermes-cat-search{flex:1;min-width:0}
.hermes-cat-searchbox:focus-within{border-color:var(--ui-accent)}
.hermes-cat-select{height:30px;min-width:110px;font-size:12px}
.hermes-cat-count{font-size:11px;color:var(--ui-text-tertiary);white-space:nowrap}
.hermes-cat-searchwrap{display:flex;align-items:center;gap:6px;flex:1;min-width:0}
.hermes-cat-searchbtn{flex:none;white-space:nowrap;height:28px}
.hermes-cat-mode{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--ui-text-tertiary);white-space:nowrap}
.hermes-cat-mode input[type=range]{width:56px;accent-color:var(--ui-accent)}
.hermes-cat-searchnote{display:flex;align-items:center;gap:6px;padding:0 2px 8px;font-size:11px;color:var(--ui-text-tertiary);min-width:0}
.hermes-cat-terms{color:var(--ui-text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hermes-cat-body{display:flex;min-height:0;flex:1;background:var(--ui-bg-editor)}
.hermes-cat-list{flex:1;min-width:0;overflow-y:auto;padding:8px;overscroll-behavior:contain;background:var(--ui-bg-editor)}
.hermes-cat-row{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-radius:8px;cursor:pointer;border:1px solid transparent;transition:background .12s,border-color .12s}
.hermes-cat-row:hover{background:var(--chrome-action-hover)}
.hermes-cat-row[data-open=true]{background:var(--ui-fill-tertiary);border-color:var(--ui-stroke-secondary)}
.hermes-cat-row-top{display:flex;align-items:center;gap:8px;min-width:0}
.hermes-cat-copy{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;border:0;border-radius:4px;background:transparent;color:var(--ui-text-tertiary);cursor:pointer;flex:none;opacity:0;transition:opacity .12s,background .12s,color .12s}
.hermes-cat-row:hover .hermes-cat-copy,.hermes-cat-copy:focus-visible{opacity:1}
.hermes-cat-copy:hover{background:var(--ui-fill-secondary);color:var(--ui-text-primary)}
.hermes-cat-copy[data-state="done"]{opacity:1;color:var(--ui-text-primary)}
.hermes-cat-copy[data-state="failed"]{opacity:1;color:#e5534b}
.hermes-cat-detail .hermes-cat-copy{opacity:1}
.hermes-cat-name{font-size:13px;font-weight:600;line-height:18px;color:var(--ui-text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.hermes-cat-desc{font-size:12px;line-height:17px;min-height:51px;color:var(--ui-text-secondary);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.hermes-cat-badges{display:flex;align-items:center;gap:6px;flex-shrink:0;margin-left:auto}
.hermes-cat-stars{font-size:11px;color:var(--ui-text-tertiary);white-space:nowrap;flex:none}
.hermes-cat-fav{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--ui-text-tertiary);cursor:pointer;flex:none}
.hermes-cat-fav:hover{background:var(--chrome-action-hover);color:var(--ui-text-secondary)}
.hermes-cat-fav[data-on=true]{color:var(--ui-accent);border-color:var(--ui-stroke-secondary)}
.hermes-cat-favtime{font-size:11px;color:var(--ui-text-tertiary);white-space:nowrap}
.hermes-cat-onlyfav{height:26px;padding:0 10px;border-radius:6px;border:1px solid transparent;background:transparent;color:var(--ui-text-secondary);font-size:12px;cursor:pointer;white-space:nowrap;flex:none}
.hermes-cat-onlyfav[data-on=true]{background:var(--ui-fill-tertiary);border-color:var(--ui-stroke-secondary);color:var(--ui-text-primary);font-weight:600}
.hermes-cat-split{flex:none;width:6px;cursor:col-resize;position:relative;z-index:2;background:transparent}
.hermes-cat-split::before{content:'';position:absolute;inset:0 auto 0 0;width:1px;background:var(--ui-stroke-secondary);transition:width .12s,background .12s}
.hermes-cat-split:hover::before,.hermes-cat-split:active::before{width:3px;background:var(--ui-text-tertiary)}
.hermes-cat-detail{width:var(--cat-detail-w,min(420px,46%));min-width:300px;flex:none;padding:16px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;background:var(--ui-bg-editor)}
.hermes-cat-detail-title{font-size:15px;font-weight:600;line-height:20px}
.hermes-cat-detail-meta{font-size:11px;color:var(--ui-text-tertiary);line-height:16px}
.hermes-cat-detail-desc{font-size:12px;line-height:18px;color:var(--ui-text-secondary);white-space:pre-wrap}
.hermes-cat-actions{display:flex;align-items:center;gap:8px;margin-top:4px;min-height:26px;flex-wrap:wrap}
.hermes-cat-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:32px;color:var(--ui-text-secondary);text-align:center;font-size:12px}
.hermes-cat-hint{font-size:11px;color:var(--ui-text-tertiary);line-height:16px}
/* 安装状态机：确认条要和按钮排一行，否则窄详情栏里会竖着堆成三行。 */
.hermes-cat-install-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
/* 成功用绿、失败用红，跟复制按钮的失败色保持一致。 */
.hermes-cat-ok{font-size:11px;color:#3fb950;line-height:16px}
.hermes-cat-bad{font-size:11px;color:#e5534b;line-height:16px}
`

function categoryLabel(key, t) {
  return CATEGORIES[key] ?? (key ? key[0].toUpperCase() + key.slice(1) : t('all'))
}

function tierLabel(key) {
  return TIERS[key] ?? key
}

function sourceLabel(key) {
  const text = String(key ?? '')
  // 市场装的插件 source 形如 catalog:official@a2cd37a6 / catalog:community@xxx，逐条哈希不同，先归一再显示。
  const market = /^catalog:(official|community)/.exec(text)
  if (market) return CATALOG_SOURCES[market[1]] ?? text
  return SOURCES[text] ?? text
}

/** 来源归类：非内置、非 Git 的一律算「用户自己装的」（含 market 安装的 catalog:*）。 */
function originOf(entry) {
  const source = String(entry.source ?? '')
  if (source === 'bundled') return 'builtin'
  if (source === 'git') return 'git'
  return 'user'
}

/** 版本号比较，用于同插件多记录时挑最新的一条。非数字段按 0 处理，够用即可。 */
function compareVersion(a, b) {
  const left = String(a ?? '').split('.').map(part => Number.parseInt(part, 10) || 0)
  const right = String(b ?? '').split('.').map(part => Number.parseInt(part, 10) || 0)
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

/**
 * 同一个插件可能被注册多次（实测 deepinfra / fal / openrouter / xai 各两条，版本不同）。
 * 列表 key 用 name 会撞车，React 复用旧行导致筛选结果与屏幕内容对不上，所以先按 name 去重，
 * 只留版本号最高的一条。
 */
function dedupeByName(rows) {
  const best = new Map()
  for (const row of rows) {
    const current = best.get(row.name)
    if (!current || compareVersion(row.version, current.version) > 0) best.set(row.name, row)
  }
  return [...best.values()]
}

function statusLabel(key) {
  return STATUS[key] ?? key
}

/**
 * 模型扩词最多等这么久：实测单个词 2–6 秒，4 秒阈值会让两次点击里有一次白等（真机实测第一次必降级），
 * 8 秒覆盖到慢的那一档，同时仍在「点了按钮马上有反应」的可接受范围内。
 */
const SEARCH_MODEL_TIMEOUT_MS = 8000
/**
 * 装插件要拉仓库、验签、写盘再启用，给 2 分钟。
 * 这个数和 Hermes 自家安装弹窗的上限一致（hermes-bots/create-dialog.tsx 的
 * PLUGIN_INSTALL_TIMEOUT_MS），比它短会在慢网下把成功误判成失败。
 */
const INSTALL_TIMEOUT_MS = 120000
/** 同一个搜索词 5 分钟内复用扩词结果，避免重复请求模型。 */
const EXPAND_CACHE_MS = 5 * 60 * 1000
/** 降级结果只留 30 秒：模型恢复了不该继续吃旧兜底，但连点两次不必再等一轮超时。 */
const DEGRADED_CACHE_MS = 30 * 1000

const EXPAND_INSTRUCTIONS = [
  '把用户的搜索词扩成中英文检索词，用于在本机插件列表里查找。',
  '用户可能输入中文或英文；每个搜索词都要同时给出中文和英文说法，',
  '包括常见同义词、缩写和产品常见叫法（例如 记忆 → memory / recall / hindsight）。',
  '只输出 JSON，不要解释，格式：',
  '{"groups":[{"q":"用户原词","terms":["中文说法","english term"]}]}',
  '每个 group 的 terms 最多 5 个，必须包含用户原词本身。'
].join('')

/** 模型不可用时的本地兜底：只认少量高频词，保证搜索不退化成「只能搜英文」。 */
const FALLBACK_TERMS = {
  记忆: ['memory', 'recall', 'hindsight', 'memo'],
  主题: ['theme', 'skin', 'appearance'],
  搜索: ['search', 'query', 'find'],
  网页: ['web', 'browser', 'page'],
  图像: ['image', 'picture', 'vision'],
  图片: ['image', 'picture', 'vision'],
  视频: ['video', 'movie'],
  语音: ['voice', 'audio', 'speech', 'tts'],
  代码: ['code', 'coding', 'dev'],
  看板: ['kanban', 'board', 'task'],
  任务: ['task', 'job', 'cron'],
  翻译: ['translate', 'translation', 'locale'],
  插件: ['plugin', 'extension'],
  模型: ['model', 'llm'],
  会话: ['session', 'chat', 'conversation'],
  数据库: ['database', 'sql', 'db'],
  通知: ['notify', 'notification', 'alert'],
  日志: ['log', 'logging', 'trace'],
  安全: ['security', 'guard', 'permission'],
  主题包: ['theme', 'theme pack']
}

function fallbackGroups(raw) {
  return raw
    .split(/\s+/)
    .filter(Boolean)
    .map(term => ({ q: term, terms: [term, ...(FALLBACK_TERMS[term] ?? [])] }))
}

/**
 * 搜索区那行说明：秒数读超时常量。
 * 这里只写「标题生成槽」不写模型名——config.get 的 full 只返回 display/approvals/voice 等一小段
 * （实测拿不到 auxiliary），插件又没有读文件权限，硬写模型名会在用户换模型后骗人。
 */
function modelNote(t) {
  return t('searchModelNote').replace('{s}', String(SEARCH_MODEL_TIMEOUT_MS / 1000))
}

/** 纯英文单词走整词比；中文和多词短语仍按「包含」比。 */
const ASCII_WORD = /^[a-z0-9]+$/
const hayCache = new WeakMap()

/** 同一条目的检索文本与英文词表只算一次：每敲一下键、每切一次档都要重扫一遍列表。 */
function hayOf(entry) {
  const cached = hayCache.get(entry)
  if (cached) return cached
  // 分类/等级在数据里是英文代号（desktop/tools/community），界面上给用户看的是中文标签。
  // 标签一并进检索文本：用户看着「桌面」打「桌面」才不会落空。查的是本地常量表，零请求。
  const labels = `${CATEGORIES[entry.category] ?? ''} ${TIERS[entry.tier] ?? ''}`
  const text = `${entry.title ?? ''} ${entry.name} ${entry.maintainer ?? ''} ${entry.description ?? ''} ${entry.category ?? ''} ${labels}`.toLowerCase()
  const value = {
    text,
    name: String(entry.name ?? '').toLowerCase(),
    words: new Set(text.split(/[^a-z0-9]+/).filter(Boolean))
  }
  hayCache.set(entry, value)
  return value
}

/**
 * 一个词是否命中一条插件。
 * 两三个字母的英文词必须整词比：按「包含」比时实测 os 命中 2732/2972 条、ai 2072 条、ui 1121 条，
 * 整词只有 99 / 500 / 104 条——不整词比，搜「系统」「AI」等于没过滤。
 * 6 个字母以上的词仍允许包含比，救 code→coding、plugin→plugins 这类变形。
 * 例外：插件名前缀永远算命中——名字短且唯一，打 obs 就该出 obsidian，不然边打边筛像坏了。
 */
function termHit(hay, term) {
  const text = String(term ?? '').trim().toLowerCase()
  if (!text) return false
  if (!ASCII_WORD.test(text)) return hay.text.includes(text)
  if (hay.name.startsWith(text)) return true
  if (hay.words.has(text) || hay.words.has(`${text}s`) || hay.words.has(`${text}es`)) return true
  return text.length >= 6 && hay.text.includes(text)
}

/* ---------- 相关度分档：名字 > 分类/等级标签 > 介绍 ---------- */

const fieldCache = new WeakMap()

/** 单个字段的检索文本。name 只给「名字」这一档用，前缀规则不该串到别的字段上。 */
function fieldHay(text, name = '') {
  const lower = String(text ?? '').toLowerCase()
  return { text: lower, name: String(name ?? '').toLowerCase(), words: new Set(lower.split(/[^a-z0-9]+/).filter(Boolean)) }
}

/** 一条目的三档检索文本：名字 / 分类与等级的中文标签 / 标题+作者+介绍+分类代号。 */
function fieldsOf(entry) {
  const cached = fieldCache.get(entry)
  if (cached) return cached
  const value = {
    name: fieldHay(entry.name, entry.name),
    label: fieldHay(`${CATEGORIES[entry.category] ?? ''} ${TIERS[entry.tier] ?? ''}`),
    rest: fieldHay(`${entry.title ?? ''} ${entry.maintainer ?? ''} ${entry.description ?? ''} ${entry.category ?? ''}`)
  }
  fieldCache.set(entry, value)
  return value
}

/** 一个词在这条上最靠前的命中档位：0 名字 / 1 标签 / 2 介绍 / 3 没命中。 */
function termTier(entry, term) {
  const fields = fieldsOf(entry)
  if (termHit(fields.name, term)) return 0
  if (termHit(fields.label, term)) return 1
  if (termHit(fields.rest, term)) return 2
  return 3
}

/** 一个手打词（含本地同义词）在这条上的最好档位。 */
function tokenTier(entry, token) {
  const raw = String(token ?? '').trim()
  if (!raw) return 3
  let best = termTier(entry, raw)
  const synonyms = FALLBACK_TERMS[raw]
  if (Array.isArray(synonyms)) {
    for (const synonym of synonyms) best = Math.min(best, termTier(entry, synonym))
  }
  return best
}

/** 一组词（一个用户词扩出来的一组）在这条上的最好档位。 */
function groupTier(entry, group) {
  let best = 3
  for (const term of group?.terms ?? []) best = Math.min(best, termTier(entry, term))
  return best
}

/**
 * 整条结果的档位：多词是 AND，按「最弱的那个词」定档——有一个词只在介绍里出现，整条就靠后；
 * 模糊模式是 OR，取最好的那一组。
 * 只决定顺序，不决定是否命中：命中集合仍由 matchText / matchGroups 说了算，数量不会变。
 */
function relevanceTier(entry, query) {
  const { needle, groups, mode } = query
  if (groups) {
    if (!groups.length) return 0
    const tiers = groups.map(group => groupTier(entry, group))
    return mode === 'exact' ? Math.max(...tiers) : Math.min(...tiers)
  }
  const tokens = String(needle ?? '').split(/\s+/).filter(Boolean)
  if (!tokens.length) return 0
  return Math.max(...tokens.map(token => tokenTier(entry, token)))
}

/** 按档位稳定排序：同档内保持原顺序（市场=星数降序，收藏夹=收藏时间倒序）。 */
function sortByRelevance(rows, query) {
  return rows
    .map((entry, index) => ({ entry, index, tier: relevanceTier(entry, query) }))
    .sort((a, b) => (a.tier - b.tier) || (a.index - b.index))
    .map(item => item.entry)
}

/** 精确=每个用户词各命中一次（组间都要有）；模糊=任意一个词命中即可。 */
function matchGroups(entry, groups, mode) {
  if (!groups.length) return true
  const hay = hayOf(entry)
  const hits = groups.map(group => group.terms.some(term => termHit(hay, term)))
  return mode === 'exact' ? hits.every(Boolean) : hits.some(Boolean)
}

/** 调 Hermes 默认模型把搜索词扩成中英分组；失败就抛给调用方降级。 */
async function expandGroups(raw) {
  const result = await host.request(
    'llm.oneshot',
    { instructions: EXPAND_INSTRUCTIONS, input: raw, max_tokens: 300, temperature: 0 },
    SEARCH_MODEL_TIMEOUT_MS
  )
  const text = String(result?.text ?? '')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('no json in reply')
  const parsed = JSON.parse(text.slice(start, end + 1))
  const groups = (Array.isArray(parsed?.groups) ? parsed.groups : [])
    .filter(group => group && typeof group.q === 'string')
    .map(group => ({
      q: group.q,
      terms: [...new Set([group.q, ...(Array.isArray(group.terms) ? group.terms : [])].map(term => String(term ?? '').trim()).filter(Boolean))].slice(0, 6)
    }))
    .filter(group => group.terms.length > 0)
  if (!groups.length) throw new Error('empty groups')
  return groups
}

/**
 * 手打一个词算不算命中：原词命中，或本地小词表里的任一英文说法命中。
 * 不点「搜索」按钮、模型扩词不可用时，用户打「记忆」也要立刻有结果。
 * 只查本地常量表，不碰翻译缓存——搜索与翻译互不牵连，翻译挂了搜索照常。
 */
function tokenHit(hay, token) {
  if (termHit(hay, token)) return true
  const synonyms = FALLBACK_TERMS[String(token ?? '').trim()]
  return Array.isArray(synonyms) && synonyms.some(term => termHit(hay, term))
}

/** 手打多词是 AND；每个词走同一套命中规则（短英文词整词比），否则打「os」会把整张表带出来。 */
function matchText(entry, needle) {
  if (!needle) return true
  const hay = hayOf(entry)
  return needle.split(/\s+/).filter(Boolean).every(token => tokenHit(hay, token))
}

/** 描述统一取 trim 后的文本：入队与写缓存都用 trim，比较口径必须一致，否则尾部换行会让译文永远对不上。 */
function descOf(entry) {
  return (entry.description ?? '').trim()
}

/** 取某条目的有效译文：只有记录里的原文与当前描述一致才算数（描述变了自动失效）。 */
function translationFor(trans, entry) {
  const hit = trans[entry.name]
  return hit && hit.text === descOf(entry) ? hit.out : null
}

/* ---------- 翻译：Google → MyMemory → 原文 ---------- */

// djb2：缓存 key 只需要区内唯一，不必加密；碰撞最多让一次翻译失效。
function hashText(text) {
  let hash = 5381
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0
  }
  return `${(hash >>> 0).toString(36)}:${text.length}`
}

function cacheKey(text) {
  return `${ID}:${CACHE_VERSION}:${hashText(text)}`
}

function readCache(text) {
  try {
    const raw = localStorage.getItem(cacheKey(text))
    if (!raw) return null
    const item = JSON.parse(raw)
    if (!item || typeof item.out !== 'string') return null
    if (!Number.isFinite(item.at) || Date.now() - item.at > CACHE_TTL_MS) return null
    return item.out
  } catch {
    return null
  }
}

function writeCache(text, out) {
  try {
    localStorage.setItem(cacheKey(text), JSON.stringify({ out, at: Date.now() }))
  } catch {
    /* 存储不可用时静默跳过：翻译本身不受影响 */
  }
}

/** 读收藏夹。只接受 {名字: 毫秒时间戳}，脏数据整条丢弃，坏一份不影响整个列表。 */
function readFavs() {
  try {
    const raw = localStorage.getItem(FAV_KEY)
    if (!raw) return {}
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
    const out = {}
    for (const [name, at] of Object.entries(data)) {
      if (typeof name === 'string' && name && Number.isFinite(at)) out[name] = at
    }
    return out
  } catch {
    return {}
  }
}

function writeFavs(favs) {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(favs))
  } catch {
    /* 配额满/隐私模式：本轮仍可点，只是下次打开会丢 */
  }
}

/** 收藏时间按本机时区显示 MM-DD HH:mm；跨年补年份，免得分不清是哪一年。 */
function favTimeText(at) {
  const date = new Date(at)
  if (!Number.isFinite(date.getTime())) return ''
  const pad = value => String(value).padStart(2, '0')
  const stamp = `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
  return date.getFullYear() === new Date().getFullYear() ? stamp : `${date.getFullYear()}-${stamp}`
}

/** 星数压缩：上万改「万」并留一位小数，行内不跟长数字抢宽度。 */
function starText(stars) {
  if (!Number.isFinite(stars) || stars <= 0) return ''
  return stars >= 10000 ? `${(stars / 10000).toFixed(1)}万` : String(stars)
}

/** Google 429 后冷却 10 分钟：继续打只会更糟，期间直接用 MyMemory。 */
let googleCooldownUntil = 0
const GOOGLE_COOLDOWN_MS = 10 * 60 * 1000

async function googleTranslate(text, signal) {
  if (Date.now() < googleCooldownUntil) return null
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(TARGET_LANG)}&dt=t&q=${encodeURIComponent(text.slice(0, MAX_CHARS))}`
  const response = await fetch(url, { signal, credentials: 'omit' })
  if (response.status === 429) {
    googleCooldownUntil = Date.now() + GOOGLE_COOLDOWN_MS
    return null
  }
  if (!response.ok) return null
  const data = await response.json()
  const segments = Array.isArray(data?.[0]) ? data[0] : []
  const out = segments.map(segment => segment?.[0] ?? '').join('')
  if (!out || out.toLowerCase() === text.toLowerCase()) return null
  return out
}

async function myMemoryTranslate(text, signal) {
  // 匿名额度按字符计费，端点建议单次 ≤450 字符；长文本按 450 分段翻再拼，最多 3 段。
  const chunks = []
  for (let i = 0; i < text.length && i < MAX_CHARS && chunks.length < 3; i += 450) {
    chunks.push(text.slice(i, i + 450))
  }
  const parts = []
  for (const chunk of chunks) {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=${encodeURIComponent(`en|${TARGET_LANG}`)}`
    const response = await fetch(url, { signal, credentials: 'omit' })
    if (!response.ok) continue
    const data = await response.json()
    const out = data?.responseData?.translatedText
    if (!out || /WARNING: YOU USED ALL/i.test(out)) continue
    if (out.toLowerCase() === chunk.toLowerCase()) continue
    parts.push(String(out))
  }
  // 部分段落成功也返回：宁可显示不完整的中文，也不退回整段英文。
  return parts.length > 0 ? parts.join(' … ') : null
}

/** 每个来源独立超时：Google 不通时不能把共用的 15 秒预算耗光，否则 MyMemory 还没开始就超时。 */
function withTimeout(outerSignal, ms) {
  return outerSignal ? AbortSignal.any([outerSignal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms)
}

async function translate(text, outerSignal) {
  const clean = (text ?? '').trim()
  if (!clean) return null

  const hit = readCache(clean)
  if (hit) return hit

  // 单次上限 10s / 30s：Google 快失败快切换；MyMemory 分段串行，给足 30s。
  let out = null
  try {
    out = await googleTranslate(clean, withTimeout(outerSignal, 10000))
  } catch {
    out = null
  }
  if (!out) {
    try {
      out = await myMemoryTranslate(clean, withTimeout(outerSignal, 30000))
    } catch {
      out = null
    }
  }
  if (out) writeCache(clean, out)
  return out
}

/* ---------- 数据源 ---------- */

function useCatalog() {
  return useQuery({
    queryKey: [ID, 'catalog'],
    queryFn: async ({ signal }) => {
      const response = await fetch(CATALOG_URL, { signal, credentials: 'omit' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json()
      const rows = Array.isArray(data) ? data : data?.entries ?? []
      return rows.filter(row => row && typeof row.name === 'string')
    },
    staleTime: 3600000,
    retry: 1
  })
}

function useInstalled() {
  return useQuery({
    queryKey: [ID, 'installed'],
    queryFn: async () => {
      const result = await host.request('plugins.manage', { action: 'list' })
      const rows = Array.isArray(result?.plugins) ? result.plugins : []
      return rows.filter(row => row && typeof row.name === 'string')
    },
    staleTime: 60000,
    retry: 1
  })
}

/* ---------- 组件 ---------- */

/**
 * 一键复制。桌面端把文字选中关掉了，所以插件名/作者/版本只能靠按钮拿走。
 * 成功变对勾 1.2 秒；失败标红，不弹窗打断。
 */
const CopyButton = memo(function CopyButton({ text, t, label }) {
  const [state, setState] = useState('idle')
  const timerRef = useRef(0)

  useEffect(() => () => clearTimeout(timerRef.current), [])

  const onCopy = useCallback(async event => {
    // 行本身是「点开详情」，复制不能顺带把详情打开。
    event.stopPropagation()
    let ok = false
    try {
      await navigator.clipboard.writeText(text)
      ok = true
    } catch {
      ok = false
    }
    setState(ok ? 'done' : 'failed')
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setState('idle'), 1200)
  }, [text])

  const hint = state === 'done' ? t('copied') : state === 'failed' ? t('copyFailed') : (label ?? t('copy'))

  return jsx('button', {
    className: 'hermes-cat-copy',
    type: 'button',
    'data-state': state,
    title: hint,
    'aria-label': hint,
    onClick: onCopy,
    children: jsx(Codicon, { name: state === 'done' ? 'check' : 'copy', size: 12 })
  })
})

// memo：父级每翻完一条就重渲染，未变化的行必须跳过，否则滚动时全列表重画会抖。
const PluginRow = memo(function PluginRow({ entry, kind, open, onOpen, t, translated, onTranslate, rootRef, favAt, onToggleFav, installed }) {
  const [showOriginal, setShowOriginal] = useState(false)
  const rowRef = useRef(null)
  const text = descOf(entry)
  // 已安装那条来源没有星数，别显示成「★」空挂。
  const stars = kind === 'installed' ? '' : starText(entry.stars)
  const faved = Boolean(favAt)

  // 视口懒翻：行进入可视区（提前 600px）且还没有译文时入队。
  // 缓存命中时 translate() 直接返回，不会发网络请求。
  useEffect(() => {
    const el = rowRef.current
    if (!el || translated || !text) return
    const observer = new IntersectionObserver(rows => {
      if (rows.some(row => row.isIntersecting)) {
        observer.disconnect()
        onTranslate?.(entry)
      }
    }, { root: rootRef?.current ?? null, rootMargin: VIEWPORT_MARGIN })
    observer.observe(el)
    return () => observer.disconnect()
  }, [entry.name, translated, text])

  const desc = translated && !showOriginal ? translated : text

  return jsxs('div', {
    ref: rowRef,
    className: 'hermes-cat-row',
    'data-open': open,
    onClick: () => onOpen(entry),
    children: [
      jsxs('div', { className: 'hermes-cat-row-top', children: [
        jsx(Codicon, { name: 'package', size: 14 }),
        jsx('span', { className: 'hermes-cat-name', children: entry.name }),
        jsx(CopyButton, { text: entry.name, t }, 'copy-name'),
        stars && jsx('span', {
          className: 'hermes-cat-stars',
          title: `${entry.stars} ${t('starsLabel')}`,
          children: `★ ${stars}`
        }),
        jsxs('div', { className: 'hermes-cat-badges', children: [
          kind === 'market' && entry.category && jsx(Badge, { variant: 'muted', children: categoryLabel(entry.category, t) }),
          kind === 'market' && entry.tier && jsx(Badge, { variant: entry.tier === 'official' ? 'default' : 'muted', children: tierLabel(entry.tier) }),
          // 市场里也会出现本机已装的插件（实测 19 个），打个标免得用户以为还没装。
          kind === 'market' && installed && jsx(Badge, { variant: 'default', children: t('installedTag') }),
          kind === 'installed' && jsx(Badge, { variant: entry.status === 'enabled' ? 'default' : 'muted', children: statusLabel(entry.status) }),
          kind === 'installed' && entry.source && jsx(Badge, { variant: 'muted', children: sourceLabel(entry.source) })
        ] }),
        kind !== 'installed' && jsx('button', {
          className: 'hermes-cat-fav',
          'data-on': faved,
          title: faved ? t('removeFavorite') : t('addFavorite'),
          'aria-label': faved ? t('removeFavorite') : t('addFavorite'),
          onClick: event => {
            event.stopPropagation()
            onToggleFav?.(entry.name)
          },
          children: jsx('svg', {
            width: 14,
            height: 14,
            viewBox: '0 0 24 24',
            fill: faved ? 'currentColor' : 'none',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            'aria-hidden': true,
            children: jsx('path', { d: 'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z' })
          })
        })
      ] }),
      jsx('span', { className: 'hermes-cat-desc', children: desc }),
      jsxs('div', { className: 'hermes-cat-actions', children: [
        translated
          ? jsx(Button, {
              variant: 'ghost',
              size: 'micro',
              onClick: event => {
                event.stopPropagation()
                setShowOriginal(value => !value)
              },
              children: showOriginal ? t('showTranslation') : t('showOriginal')
            })
          : jsx(Button, {
              variant: 'ghost',
              size: 'micro',
              onClick: event => {
                event.stopPropagation()
                onTranslate?.(entry)
              },
              children: t('translate')
            }),
        translated && jsx(Badge, { variant: 'muted', children: t('translatedTag') }),
        favAt && jsx('span', { className: 'hermes-cat-favtime', children: `${t('savedAt')} ${favTimeText(favAt)}` })
      ] })
    ]
  })
})

function DetailPanel({ entry, kind, t, ctx, translated, onTranslate, favAt, onToggleFav, installed, onInstalled }) {
  const [showOriginal, setShowOriginal] = useState(false)
  const text = entry.description ?? ''
  const stars = kind === 'installed' ? '' : starText(entry.stars)
  const faved = Boolean(favAt)

  // 安装是一次真写操作：先确认，再装，结果必须看得见。
  // 不能走 ctx.os.openExternal(hermes://…)：那条桥只放行 http/https/mailto/file，
  // 自定义协议会被判 invalid 直接抛错，症状就是「点了没反应」。
  const [install, setInstall] = useState({ phase: 'idle', message: '' })

  // 切到别的插件时把上一次的安装结果清掉，免得串到新条目上。
  useEffect(() => {
    setInstall({ phase: 'idle', message: '' })
  }, [entry.name])

  const doInstall = async () => {
    setInstall({ phase: 'working', message: '' })
    try {
      const result = await host.request(
        'plugins.manage',
        { action: 'install', catalog_name: entry.name, enable: true },
        INSTALL_TIMEOUT_MS
      )
      if (result && result.ok === false) {
        setInstall({ phase: 'failed', message: String(result.error ?? '') })
        return
      }
      setInstall({ phase: 'done', message: '' })
      onInstalled?.(entry.name)
    } catch (error) {
      setInstall({ phase: 'failed', message: error instanceof Error ? error.message : String(error) })
    }
  }

  // 打开详情时若还没有译文，补一次入队（缓存命中则瞬时返回）。
  useEffect(() => {
    if (!translated) onTranslate?.(entry)
  }, [entry.name])

  const desc = translated && !showOriginal ? translated : text

  return jsxs('div', { className: 'hermes-cat-detail', children: [
    jsxs('div', { className: 'hermes-cat-detail-title', children: [
      jsx('span', { children: entry.name }),
      jsx(CopyButton, { text: entry.name, t }, 'copy-title')
    ] }),
    // 作者和版本各带一个复制按钮——这两个值最常被拿走，而整套界面禁选文字。
    jsxs('div', { className: 'hermes-cat-detail-meta', children: kind === 'market'
      ? [
          jsx('span', { children: `${t('by')} ${entry.maintainer ?? '—'}` }, 'by'),
          entry.maintainer && jsx(CopyButton, { text: entry.maintainer, t, label: t('copyAuthor') }, 'copy-author'),
          jsx('span', { children: ` · ${tierLabel(entry.tier)} · ${categoryLabel(entry.category, t)}${stars ? ` · ★ ${stars}` : ''}` }, 'rest')
        ]
      : [
          jsx('span', { children: `${statusLabel(entry.status)} · ${sourceLabel(entry.source)}` }, 'status'),
          entry.version && jsx('span', { children: ` · ${t('version')} ${entry.version}` }, 'ver'),
          entry.version && jsx(CopyButton, { text: entry.version, t, label: t('copyVersion') }, 'copy-version')
        ]
    }),
    // 已安装的市场条目：先说清状态，再给一条去设置里管理的路——这页本身是只读的。
    kind === 'market' && installed && jsxs('div', { className: 'hermes-cat-actions', children: [
      jsx(Badge, { variant: 'default', children: t('installedTag') }),
      jsx(Button, {
        variant: 'outline',
        size: 'sm',
        onClick: () => host.navigate('/settings'),
        children: t('manageInSettings')
      })
    ] }),
    jsxs('div', { className: 'hermes-cat-actions', children: [
      translated
        ? jsx(Button, {
            variant: 'ghost',
            size: 'micro',
            onClick: () => setShowOriginal(value => !value),
            children: showOriginal ? t('showTranslation') : t('showOriginal')
          })
        : jsx(Button, {
            variant: 'ghost',
            size: 'micro',
            onClick: () => onTranslate?.(entry),
            children: t('translate')
          }),
      translated && jsx(Badge, { variant: 'muted', children: t('translatedTag') })
    ] }),
    favAt && jsx('div', { className: 'hermes-cat-hint', children: `${t('savedAt')} ${favTimeText(favAt)}` }),
    jsx('div', { className: 'hermes-cat-detail-desc', children: desc }),
    kind !== 'installed' && jsx('div', { className: 'hermes-cat-actions', children: [
      jsx(Button, {
        variant: faved ? 'outline' : 'default',
        size: 'sm',
        onClick: () => onToggleFav?.(entry.name),
        children: faved ? t('removeFavorite') : t('addFavorite')
      })
    ] }),
    kind === 'market' && entry.version && jsxs('div', { className: 'hermes-cat-detail-meta', children: [`${t('version')}: ${entry.version}`] }),
    kind === 'market' && (entry.platforms ?? []).length > 0 && jsxs('div', { className: 'hermes-cat-detail-meta', children: [`${t('platforms')}: ${entry.platforms.join(', ')}`] }),
    kind === 'installed' && jsx('div', { className: 'hermes-cat-hint', children: t('installedHint') }),
    kind === 'market' && jsxs('div', { className: 'hermes-cat-actions', children: [
      entry.repo && jsx(Button, {
        variant: 'ghost',
        size: 'sm',
        onClick: () => void ctx.os.openExternal(entry.repo),
        children: `${t('repository')} ↗`
      }),
      entry.docsUrl && jsx(Button, {
        variant: 'ghost',
        size: 'sm',
        onClick: () => void ctx.os.openExternal(entry.docsUrl),
        children: `${t('docs')} ↗`
      })
    ] }),
    // 这一块整体写在 props.children 里：jsxs 的第三个参数是 key，不是 children。
    // 早先把数组塞进第三参，children 为空，按钮一个都不渲染——症状就是「按钮消失了」。
    kind === 'market' && !installed && jsxs('div', { className: 'hermes-cat-install', children: [
      install.phase === 'idle' && jsx(Button, {
        variant: 'default',
        size: 'sm',
        onClick: () => setInstall({ phase: 'confirm', message: '' }),
        children: t('install')
      }),
      install.phase === 'confirm' && jsxs('div', { className: 'hermes-cat-install-row', children: [
        jsx('span', { className: 'hermes-cat-hint', children: `${t('installConfirm')}「${entry.name}」` }),
        jsx(Button, {
          variant: 'default',
          size: 'sm',
          onClick: () => void doInstall(),
          children: t('installConfirmYes')
        }),
        jsx(Button, {
          variant: 'ghost',
          size: 'sm',
          onClick: () => setInstall({ phase: 'idle', message: '' }),
          children: t('installCancel')
        })
      ] }),
      install.phase === 'working' && jsx('span', { className: 'hermes-cat-hint', children: `${t('installing')}「${entry.name}」` }),
      install.phase === 'done' && jsx('span', { className: 'hermes-cat-ok', children: t('installedDone') }),
      install.phase === 'failed' && jsxs('div', { className: 'hermes-cat-install-row', children: [
        jsx('span', { className: 'hermes-cat-bad', children: install.message ? `${t('installFailed')}：${install.message}` : t('installFailed') }),
        jsx(Button, {
          variant: 'ghost',
          size: 'sm',
          onClick: () => void doInstall(),
          children: t('installRetry')
        })
      ] })
    ] })
  ] })
}

/**
 * 窗口化列表：只渲染视口内的行，屏外部分用上下两块空白撑住滚动条。
 * 市场页 2973 条全量渲染约 5.3 万个 DOM 节点，滚动必卡；窗口化后只留约 15 行、约 270 个节点。
 * 前提是行高固定（见 ROW_H），所以窗口起点是纯算术，不需要逐行测量。
 */
function VirtualList({ entries, renderRow, listRef, resetKey, placeholder, onScrollTop }) {
  const [scrollTop, setScrollTop] = useState(0)
  const [viewH, setViewH] = useState(800)
  const [rowH, setRowH] = useState(ROW_H)
  const rafRef = useRef(0)

  // 切 tab / 换搜索词时回顶：父级把容器 scrollTop 置 0，这里同步窗口状态，否则会停在中段。
  // 首次挂载是「恢复上次现场」，必须跳过——否则刚放回去的位置立刻被抹平。
  const firstResetRef = useRef(true)
  useEffect(() => {
    if (firstResetRef.current) {
      firstResetRef.current = false
      return
    }
    setScrollTop(0)
    if (listRef.current) listRef.current.scrollTop = 0
  }, [resetKey, listRef])

  // 可视高度随窗口缩放变化，用它决定渲染几行。
  useEffect(() => {
    const el = listRef.current
    if (!el) return undefined
    const sync = () => setViewH(el.clientHeight || 800)
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [listRef])

  // 行高常量校准：CSS 里描述区/操作区高度改动后常量会过期，用真实渲染的第一行修正一次。
  useEffect(() => {
    const h = listRef.current?.querySelector('.hermes-cat-row')?.getBoundingClientRect().height
    if (h && Math.abs(h - rowH) > 1) setRowH(h)
  }, [rowH, listRef])

  // 滚动只更新窗口起点，一帧合并一次，别让每个像素都触发 React 更新。
  const onScroll = useCallback(event => {
    const top = event.currentTarget.scrollTop
    onScrollTop?.(top)
    if (rafRef.current) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0
      setScrollTop(top)
    })
  }, [onScrollTop])

  if (placeholder) {
    return jsx('div', { ref: listRef, className: 'hermes-cat-list', children: placeholder })
  }

  const total = entries.length
  const start = Math.max(0, Math.floor(scrollTop / rowH) - OVERSCAN)
  const end = Math.min(total, start + Math.ceil(viewH / rowH) + OVERSCAN * 2)

  return jsxs('div', {
    ref: listRef,
    className: 'hermes-cat-list',
    onScroll,
    children: [
      start > 0 && jsx('div', { key: 'spacer-top', style: { height: start * rowH } }),
      ...entries.slice(start, end).map(renderRow),
      end < total && jsx('div', { key: 'spacer-bottom', style: { height: (total - end) * rowH } })
    ]
  })
}

function CatalogPage({ ctx }) {
  const t = usePluginI18n(ID)
  // 宿主切到别的页会把这整棵树卸掉，useState 全归零。所以开机先读快照：回来还是走之前那一屏。
  const restored = useRef(readSnapshot()).current
  const [tab, setTab] = useState(restored?.tab ?? 'installed')
  const [search, setSearch] = useState(restored?.search ?? '')
  const [filter, setFilter] = useState(restored?.filter ?? '')
  // 来源筛选只在「已安装」页生效：空串=全部，可选内置/用户/Git。
  const [origin, setOrigin] = useState(restored?.origin ?? '')
  // 智能搜索：模糊/精确两档，默认模糊（日常多是按类型找插件）。
  const [mode, setMode] = useState(restored?.mode ?? 'fuzzy')
  // 点过搜索按钮得到的那批词也一起存：词表本来就在内存里，存下来零成本，回来不用再调一次模型。
  const [activeSearch, setActiveSearch] = useState(sanitizeActiveSearch(restored?.activeSearch))
  const [searching, setSearching] = useState(false)
  const expandCacheRef = useRef(new Map())
  const [openName, setOpenName] = useState(restored?.openName ?? null)
  // 收藏夹：只存本机，键=插件名，值=收藏时间戳(ms)。懒读一次 localStorage，之后全靠 state 同步。
  const [favs, setFavs] = useState(readFavs)
  const [onlyFav, setOnlyFav] = useState(restored?.onlyFav ?? false)
  const listRef = useRef(null)
  const searchRef = useRef(null)
  // 列表 / 详情分栏：detailW=0 表示没拖过，用默认宽度；拖过的值存本机。
  const bodyRef = useRef(null)
  const [detailW, setDetailW] = useState(readSplit)
  const detailWRef = useRef(detailW)
  useEffect(() => { detailWRef.current = detailW }, [detailW])

  const catalog = useCatalog()
  const installed = useInstalled()
  // 收藏夹复用市场那份数据：能收藏的本来就是市场里的插件，只换过滤与排序。
  const active = tab === 'installed' ? installed : catalog
  const marketEntries = catalog.data ?? []
  const rawEntries = active.data ?? []
  // 已安装列表先按 name 去重：同一插件可能注册多次（实测 4 个重复），既撞 key 也不该显示两遍。
  const entries = useMemo(() => {
    if (tab === 'installed') return dedupeByName(rawEntries)
    if (tab === 'favorites') {
      // 收藏时间倒序（刚收的排最前）；同名极少，按名字兜底避免顺序抖动。
      return marketEntries
        .filter(entry => favs[entry.name])
        .sort((a, b) => (favs[b.name] - favs[a.name]) || a.name.localeCompare(b.name))
    }
    return marketEntries
  }, [tab, rawEntries, marketEntries, favs])
  const favCount = useMemo(
    () => marketEntries.filter(entry => favs[entry.name]).length,
    [marketEntries, favs]
  )
  // 徽章也按去重后的数量显示，避免「已安装 76」而列表只有 72 条对不上。
  const installedCount = useMemo(() => dedupeByName(installed.data ?? []).length, [installed.data])
  // 市场里标「已安装」用：本机名单收成 Set，每行只做一次 O(1) 判断，不拖慢滚动。
  const installedNames = useMemo(
    () => new Set(dedupeByName(installed.data ?? []).map(entry => entry.name)),
    [installed.data]
  )
  const needle = search.trim().toLowerCase()

  // 点过搜索按钮且关键词没变时，按扩词分组匹配；否则退回输入即过滤的字面匹配。
  const activeGroups = activeSearch && activeSearch.raw === search.trim() ? activeSearch.groups : null

  const filtered = useMemo(() => {
    const rows = entries.filter(entry => {
      if (activeGroups) {
        if (!matchGroups(entry, activeGroups, mode)) return false
      } else if (!matchText(entry, needle)) return false
      if (tab === 'installed' && origin && originOf(entry) !== origin) return false
      if (tab === 'market' && onlyFav && !favs[entry.name]) return false
      if (!filter) return true
      return tab === 'installed' ? entry.status === filter : (entry.category === filter || entry.tier === filter)
    })
    // 有查询才排序：没查询时市场按星数、收藏夹按收藏时间，原顺序不能动。
    // 排序只改顺序、不改命中集合——条数与排序前完全一致。
    if (!activeGroups && !needle) return rows
    return sortByRelevance(rows, { needle, groups: activeGroups, mode })
  }, [entries, search, filter, tab, origin, activeGroups, mode, onlyFav, favs])

  const runSearch = useCallback(async () => {
    const raw = search.trim()
    if (!raw) {
      setActiveSearch(null)
      return
    }
    setSearching(true)
    const cached = expandCacheRef.current.get(raw)
    // 降级结果用更短的保鲜期：连点不必重复等超时，但模型恢复后要尽快吃到真词。
    const ttl = cached?.degraded ? DEGRADED_CACHE_MS : EXPAND_CACHE_MS
    if (cached && Date.now() - cached.at < ttl) {
      setActiveSearch({ raw, groups: cached.groups, degraded: cached.degraded })
      setSearching(false)
      return
    }
    try {
      const groups = await expandGroups(raw)
      expandCacheRef.current.set(raw, { groups, at: Date.now(), degraded: false })
      setActiveSearch({ raw, groups, degraded: false })
    } catch (error) {
      // 模型不可用也要能搜：退回原文 + 本地高频词表，并在结果行说明改了哪些词。
      const groups = fallbackGroups(raw)
      expandCacheRef.current.set(raw, { groups, at: Date.now(), degraded: true })
      setActiveSearch({ raw, groups, degraded: true })
    } finally {
      setSearching(false)
    }
  }, [search])

  // 收藏/取消：时间戳就是排序依据；改完立刻落盘，关掉应用再打开还在。
  const toggleFav = useCallback(name => {
    setFavs(prev => {
      const next = { ...prev }
      if (next[name]) delete next[name]
      else next[name] = Date.now()
      writeFavs(next)
      return next
    })
  }, [])

  const options = useMemo(() => {
    if (tab === 'installed') {
      return Object.entries(STATUS).map(([value, label]) => ({ value, label }))
    }
    return [
      ...Object.entries(CATEGORIES).map(([value, label]) => ({ value, label })),
      ...Object.entries(TIERS).map(([value, label]) => ({ value, label }))
    ]
  }, [tab])

  // 译文表：name -> 中文。缓存优先，未命中的走队列。
  const [trans, setTrans] = useState({})
  const [pending, setPending] = useState(0)
  const queueRef = useRef([])
  const inflightRef = useRef(new Set())
  const pumpingRef = useRef(false)
  const aliveRef = useRef(true)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  // 缓存优先：列表一变就同步读一遍 localStorage，命中零请求、瞬时显示中文。
  useEffect(() => {
    setTrans(prev => {
      const next = { ...prev }
      let changed = false
      for (const entry of entries) {
        if (next[entry.name]) continue
        const source = descOf(entry)
        const hit = readCache(source)
        if (hit) {
          next[entry.name] = { text: source, out: hit }
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [entries])

  const pump = useCallback(async () => {
    if (pumpingRef.current) return
    pumpingRef.current = true
    while (queueRef.current.length > 0) {
      const job = queueRef.current.shift()
      inflightRef.current.add(job.name)
      let out = null
      try {
        out = await translate(job.text)
      } catch {
        out = null
      }
      if (aliveRef.current && out) {
        setTrans(prev => ({ ...prev, [job.name]: { text: job.text, out } }))
      } else {
        // 失败多为限流：退回队尾，退避后再试，避免一条失败就永远英文。
        const attempt = (job.attempts ?? 0) + 1
        if (attempt < MAX_ATTEMPTS) {
          queueRef.current.push({ ...job, attempts: attempt })
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS[attempt - 1] ?? RETRY_DELAYS[RETRY_DELAYS.length - 1]))
        }
      }
      inflightRef.current.delete(job.name)
      // 间隔限速：免费端点连续高频请求会被拒
      await new Promise(resolve => setTimeout(resolve, QUEUE_GAP_MS))
    }
    pumpingRef.current = false
    if (aliveRef.current) setPending(0)
  }, [])

  const enqueue = useCallback(entry => {
    const text = descOf(entry)
    if (!text) return
    if (queueRef.current.some(job => job.name === entry.name) || inflightRef.current.has(entry.name)) return
    const hit = readCache(text)
    if (hit) {
      setTrans(prev => (prev[entry.name]?.text === text ? prev : { ...prev, [entry.name]: { text, out: hit } }))
      return
    }
    queueRef.current.push({ name: entry.name, text })
    setPending(queueRef.current.length)
    void pump()
  }, [pump])

  // 首屏兜底：缓存预读之后仍未命中的前 12 条直接入队，不依赖滚动观察器。
  useEffect(() => {
    if (!active.data) return
    const misses = filtered.slice(0, FIRST_SCREEN_COUNT).filter(entry => !translationFor(trans, entry))
    for (const entry of misses) enqueue(entry)
  }, [active.data, filtered.length])

  /* ---------- 列表 / 详情分栏拖动 ---------- */
  /** 把详情宽度夹在 [详情最小, 容器宽 − 分隔条 − 列表最小] 之间再落地；同时同步 ref，松手写盘时不用等 effect。 */
  const applySplit = useCallback(width => {
    const bodyW = bodyRef.current?.clientWidth ?? 0
    if (!bodyW) return
    const maxW = Math.max(DETAIL_MIN_W, bodyW - SPLIT_W - LIST_MIN_W)
    const next = Math.min(Math.max(width, DETAIL_MIN_W), maxW)
    detailWRef.current = next
    setDetailW(next)
  }, [])

  /** 按下分隔条：记起点，监听挂 window 上——鼠标划出分隔条也不断线。松手才写盘。 */
  const onSplitDown = useCallback(event => {
    event.preventDefault()
    const bodyW = bodyRef.current?.clientWidth ?? 0
    if (!bodyW) return
    const startW = detailWRef.current || DEFAULT_DETAIL(bodyW)
    const startX = event.clientX
    const onMove = moveEvent => applySplit(startW - (moveEvent.clientX - startX))
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      try { localStorage.setItem(SPLIT_KEY, String(detailWRef.current)) } catch {}
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [applySplit])

  /** 双击复位：两栏各占一半，并写盘。 */
  const onSplitDouble = useCallback(() => {
    const bodyW = bodyRef.current?.clientWidth ?? 0
    if (!bodyW) return
    applySplit(Math.round((bodyW - SPLIT_W) / 2))
    try { localStorage.setItem(SPLIT_KEY, String(detailWRef.current)) } catch {}
  }, [applySplit])

  // 窗口变窄时把记住的宽度拉回合法区间，否则详情会把列表挤没。
  useEffect(() => {
    if (!detailW) return undefined
    const onResize = () => applySplit(detailWRef.current)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [detailW, applySplit])

  /* ---------- 现场快照：切走再回来还是这一屏 ---------- */
  // 状态用 ref 兜一份；滚动只更新 ref 不触发渲染，写盘时统一从 ref 取。
  const snapStateRef = useRef({})
  snapStateRef.current = { tab, search, filter, origin, mode, openName, onlyFav, activeSearch }
  const scrollTopRef = useRef(restored?.scrollTop ?? 0)
  const snapTimerRef = useRef(0)

  const writeSnapshot = useCallback(() => {
    try {
      localStorage.setItem(SNAP_KEY, JSON.stringify({
        ...snapStateRef.current,
        scrollTop: scrollTopRef.current
      }))
    } catch {}
  }, [])

  // 任一筛选/面板状态变了就攒一次写盘；滚动本身不写，靠下面的定时器补。
  useEffect(() => {
    const timer = setTimeout(writeSnapshot, 250)
    return () => clearTimeout(timer)
  }, [tab, search, filter, origin, mode, openName, onlyFav, activeSearch, writeSnapshot])

  // 只滚不改任何状态时，位置也得带出去，否则下次回来还是老高度。
  const onScrollTop = useCallback(top => {
    scrollTopRef.current = top
    clearTimeout(snapTimerRef.current)
    snapTimerRef.current = setTimeout(writeSnapshot, 500)
  }, [writeSnapshot])

  // 回来时把位置放回去：行高固定，但数据没到齐时硬设会被浏览器截断，所以等高度够了再一次。
  const scrollRestoredRef = useRef(false)
  useEffect(() => {
    if (scrollRestoredRef.current) return
    const target = scrollTopRef.current
    if (!target) {
      scrollRestoredRef.current = true
      return
    }
    const el = listRef.current
    if (!el || el.scrollHeight < target) return
    el.scrollTop = target
    scrollRestoredRef.current = true
  }, [filtered.length])

  const openEntry = entries.find(entry => entry.name === openName) ?? null

  // 首次挂载是恢复现场，不该回顶；之后用户真去切 tab / 改搜索才回顶。
  const skipFirstResetRef = useRef(true)
  useEffect(() => {
    if (skipFirstResetRef.current) {
      skipFirstResetRef.current = false
      return
    }
    if (listRef.current) listRef.current.scrollTop = 0
  }, [search, filter, tab])
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('focus') === '1') {
      setTimeout(() => searchRef.current?.focus(), 80)
    }
  }, [])

  return jsxs('div', { className: 'hermes-cat-wrap', children: [
    jsxs('div', { className: 'hermes-cat-head', children: [
      jsxs('div', { className: 'hermes-cat-head-top', children: [
        jsxs('div', { style: { display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }, children: [
          jsx('div', { className: 'hermes-cat-title', children: t('title') }),
          jsx('div', { className: 'hermes-cat-sub', children: `${pending > 0 ? `${t('subtitle')} · ${t('translating')}` : t('subtitle')}${versionSuffix()}` })
        ] }),
        jsxs('div', { className: 'hermes-cat-tabs', children: [
          jsx('button', {
            className: 'hermes-cat-tab',
            'data-active': tab === 'installed',
            onClick: () => {
              setTab('installed')
              setFilter('')
              setOpenName(null)
            },
            children: `${t('tabInstalled')} ${installedCount || ''}`
          }),
          jsx('button', {
            className: 'hermes-cat-tab',
            'data-active': tab === 'market',
            onClick: () => {
              setTab('market')
              setFilter('')
              setOpenName(null)
            },
            children: `${t('tabMarket')} ${catalog.data?.length ?? ''}`
          }),
          jsx('button', {
            className: 'hermes-cat-tab',
            'data-active': tab === 'favorites',
            onClick: () => {
              setTab('favorites')
              setFilter('')
              setOpenName(null)
            },
            children: `${t('tabFavorites')} ${favCount || ''}`
          })
        ] })
      ] }),
      jsxs('div', { className: 'hermes-cat-tools', children: [
        jsx('div', {
          className: 'hermes-cat-searchbox',
          onKeyDown: event => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void runSearch()
            }
          },
          children: [
            jsx(SearchField, {
              value: search,
              onChange: setSearch,
              placeholder: t('searchPlaceholder'),
              containerClassName: 'hermes-cat-search',
              inputRef: searchRef,
              hints: [t('searchHint')]
            }),
            jsx(Button, {
              variant: 'default',
              size: 'sm',
              className: 'hermes-cat-searchbtn',
              disabled: searching,
              onClick: () => void runSearch(),
              children: searching ? t('searching') : t('search')
            })
          ]
        }),
        jsxs('label', { className: 'hermes-cat-mode', children: [
          jsx('span', { children: t('fuzzy') }),
          jsx('input', {
            type: 'range',
            min: 0,
            max: 1,
            step: 1,
            value: mode === 'exact' ? 1 : 0,
            'aria-label': `${t('fuzzy')} / ${t('exact')}`,
            onChange: event => setMode(Number(event.target.value) === 1 ? 'exact' : 'fuzzy')
          }),
          jsx('span', { children: t('exact') })
        ] }),
        !needle && jsxs(Select, { value: filter, onValueChange: setFilter, children: [
          jsx(SelectTrigger, { className: 'hermes-cat-select', children: jsx(SelectValue, { placeholder: `${tab === 'installed' ? t('status') : t('category')}: ${t('all')}` }) }),
          jsx(SelectContent, { children: [
            jsx(SelectItem, { value: '', children: t('all') }),
            ...options.map(option => jsx(SelectItem, { value: option.value, children: option.label }, option.value))
          ] })
        ] }),
        tab === 'market' && jsx('button', {
          className: 'hermes-cat-onlyfav',
          'data-on': onlyFav,
          onClick: () => setOnlyFav(value => !value),
          children: t('onlyFavorites')
        }),
        !needle && tab === 'installed' && jsxs(Select, { value: origin, onValueChange: setOrigin, children: [
          jsx(SelectTrigger, { className: 'hermes-cat-select', children: jsx(SelectValue, { placeholder: `${t('origin')}: ${t('all')}` }) }),
          jsx(SelectContent, { children: [
            jsx(SelectItem, { value: '', children: t('all') }),
            jsx(SelectItem, { value: 'builtin', children: SOURCES.bundled }),
            jsx(SelectItem, { value: 'user', children: SOURCES.user }),
            jsx(SelectItem, { value: 'git', children: SOURCES.git })
          ] })
        ] }),
        jsx('span', { className: 'hermes-cat-count', children: `${filtered.length} ${t('plugins')}` })
      ] }),
      // 常驻一行说明：没搜时讲清楚谁来扩词、超时怎么办；搜完把关键词接在同一行。
      jsxs('div', { className: 'hermes-cat-searchnote', children: [
        jsx('span', { children: activeGroups && activeSearch.degraded ? t('searchDegraded') : modelNote(t) }),
        activeGroups && jsx('span', { className: 'hermes-cat-terms', children: `· ${t('searchTerms')} · ${[...new Set(activeGroups.flatMap(group => group.terms))].join(' / ')}` })
      ] }),
    ] }),
    jsxs('div', {
      ref: bodyRef,
      className: 'hermes-cat-body',
      // 拖过的宽度用 CSS 变量传给详情面板，DetailPanel 自己不用接 style 参数。
      style: detailW ? { '--cat-detail-w': `${detailW}px` } : undefined,
      children: [
      jsx(VirtualList, {
        listRef,
        // tab / 搜索 / 筛选变化都要回顶，顺便让窗口起点归零。
        resetKey: `${tab}|${search}|${filter}|${origin}|${mode}`,
        // 滚动位置单独回报给上层：它不进 resetKey，也不该触发重渲染。
        onScrollTop,
        placeholder: active.isLoading
          ? jsx('div', { className: 'hermes-cat-empty', children: t('loading') })
          : active.isError
            ? jsxs('div', { className: 'hermes-cat-empty', children: [
                jsx('span', { children: t('error') }),
                jsx(Button, { variant: 'outline', size: 'sm', onClick: () => void active.refetch(), children: t('retry') })
              ] })
            : (active.isSuccess && filtered.length === 0)
              ? jsx('div', { className: 'hermes-cat-empty', children: tab === 'favorites' && !needle ? t('noFavorites') : t('noResults') })
              : null,
        entries: filtered,
        renderRow: entry => jsx(PluginRow, {
          // key 必须唯一：同名插件的不同来源/版本也会撞车，去重是兜底，这里再上一道保险。
          key: `${entry.id ?? entry.name}:${entry.source ?? ''}:${entry.version ?? ''}`,
          entry,
          // 收藏夹的条目仍按市场条目渲染（版本/仓库/安装按钮都在），只是在行尾多一个收藏时间。
          kind: tab === 'installed' ? 'installed' : 'market',
          t,
          translated: translationFor(trans, entry),
          onTranslate: enqueue,
          rootRef: listRef,
          open: entry.name === openName,
          onOpen: () => setOpenName(entry.name),
          favAt: favs[entry.name] ?? 0,
          onToggleFav: toggleFav,
          installed: tab !== 'installed' && installedNames.has(entry.name)
        })
      }),
      openEntry && jsx('div', {
        className: 'hermes-cat-split',
        role: 'separator',
        'aria-orientation': 'vertical',
        title: t('splitHint'),
        onMouseDown: onSplitDown,
        onDoubleClick: onSplitDouble
      }),
      openEntry && jsx(DetailPanel, {
        entry: openEntry,
        kind: tab === 'installed' ? 'installed' : 'market',
        t,
        ctx,
        translated: translationFor(trans, openEntry),
        onTranslate: enqueue,
        favAt: favs[openEntry.name] ?? 0,
        onToggleFav: toggleFav,
        installed: tab !== 'installed' && installedNames.has(openEntry.name),
        onInstalled: () => void installed.refetch()
      })
    ] })
  ] })
}

export default {
  id: ID,
  name: 'Plugin Catalog (Chinese)',
  description: 'A Chinese catalog of locally installed plugins and the official Hermes plugin market, with one-click Simplified Chinese translation of English descriptions.',
  defaultEnabled: true,
  register(ctx) {
    ctx.i18n.register(LOCALES)

    const style = document.createElement('style')
    style.textContent = CSS
    document.head.append(style)
    ctx.onDispose(() => style.remove())

    ctx.register({ id: 'page', area: ROUTES_AREA, data: { path: '/catalogo-zh' }, render: () => jsx(CatalogPage, { ctx }) })
    ctx.register({ id: 'nav', area: SIDEBAR_NAV_AREA, order: 55, data: { codicon: 'extensions', label: ctx.i18n.t('navLabel'), path: '/catalogo-zh' } })
    ctx.register({ id: 'open', area: PALETTE_AREA, data: { id: 'catalogo-zh.open', label: ctx.i18n.t('openLabel'), keywords: ['catalog', 'plugin', '插件', '目录'], run: () => host.navigate('/catalogo-zh') } })
    ctx.register({ id: 'search', area: PALETTE_AREA, data: { id: 'catalogo-zh.search', label: ctx.i18n.t('searchLabel'), keywords: ['search', 'catalog', 'plugin', '搜索'], run: () => host.navigate('/catalogo-zh?focus=1') } })
  }
}
