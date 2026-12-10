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
import { useEffect, useMemo, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'catalogo-zh'
const CATALOG_URL = 'https://hermes-agent.nousresearch.com/docs/api/plugins.json'

/** 目标语言：简体中文。翻译服务和缓存 key 都依赖它，改动时同步升 CACHE_VERSION。 */
const TARGET_LANG = 'zh-CN'

/** 缓存版本前缀：翻译引擎/提示词变化时升版本，旧缓存整体失效。 */
const CACHE_VERSION = 'v1'
/** 30 天过期：插件描述属于低频变更数据，30 天足够新，也不至于无限膨胀。 */
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000
/** 单条描述最多翻 1500 字符：长描述截断翻译，避免免费端点的 URL 长度上限。 */
const MAX_CHARS = 1500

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
const STATUS = { enabled: '已启用', disabled: '已停用', 'not enabled': '未启用' }

const LOCALES = {
  en: {
    title: 'Plugin Catalog',
    subtitle: 'Installed plugins and the official market, descriptions translatable to Chinese',
    tabInstalled: 'Installed',
    tabMarket: 'Market',
    searchPlaceholder: 'Search plugins…',
    searchHint: 'Try token, memory, web…',
    category: 'Category',
    tier: 'Tier',
    status: 'Status',
    all: 'All',
    plugins: 'plugins',
    loading: 'Loading…',
    error: 'Could not load the list.',
    retry: 'Try again',
    translate: 'Translate',
    translating: 'Translating…',
    showOriginal: 'Show original',
    translatedTag: 'Chinese',
    by: 'by',
    repository: 'Repository',
    docs: 'Documentation',
    version: 'Version',
    platforms: 'Platforms',
    install: 'Install plugin',
    navLabel: 'Plugin Catalog',
    openLabel: 'Open plugin catalog',
    searchLabel: 'Search plugin catalog…',
    installedHint: 'Read-only view. Toggle plugins in Settings → Plugins.'
  },
  zh: {
    title: '插件目录',
    subtitle: '本机已安装插件与官方插件市场，描述可一键译成中文',
    tabInstalled: '已安装',
    tabMarket: '插件市场',
    searchPlaceholder: '搜索插件…',
    searchHint: '试试 token、记忆、网页…',
    category: '分类',
    tier: '层级',
    status: '状态',
    all: '全部',
    plugins: '个插件',
    loading: '加载中…',
    error: '列表加载失败。',
    retry: '重试',
    translate: '翻译描述',
    translating: '翻译中…',
    showOriginal: '显示原文',
    translatedTag: '中文',
    by: '作者',
    repository: '仓库',
    docs: '文档',
    version: '版本',
    platforms: '平台',
    install: '安装插件',
    navLabel: '插件目录',
    openLabel: '打开插件目录',
    searchLabel: '搜索插件目录…',
    installedHint: '此页只读；启用/停用请到 设置 → 插件。'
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
.hermes-cat-searchbox{display:flex;align-items:center;gap:8px;padding:6px 14px;border:1px solid var(--ui-stroke-secondary);border-radius:10px;background:var(--ui-bg-elevated);flex:1;min-width:240px;min-height:36px}
.hermes-cat-searchbox .hermes-cat-search{flex:1;min-width:0}
.hermes-cat-searchbox:focus-within{border-color:var(--ui-accent)}
.hermes-cat-select{height:30px;min-width:110px;font-size:12px}
.hermes-cat-count{font-size:11px;color:var(--ui-text-tertiary);white-space:nowrap}
.hermes-cat-body{display:flex;min-height:0;flex:1;background:var(--ui-bg-editor)}
.hermes-cat-list{flex:1;min-width:0;overflow-y:auto;padding:8px;overscroll-behavior:contain;background:var(--ui-bg-editor)}
.hermes-cat-row{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-radius:8px;cursor:pointer;border:1px solid transparent;transition:background .12s,border-color .12s}
.hermes-cat-row:hover{background:var(--chrome-action-hover)}
.hermes-cat-row[data-open=true]{background:var(--ui-fill-tertiary);border-color:var(--ui-stroke-secondary)}
.hermes-cat-row-top{display:flex;align-items:center;gap:8px;min-width:0}
.hermes-cat-name{font-size:13px;font-weight:600;line-height:18px;color:var(--ui-text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.hermes-cat-desc{font-size:12px;line-height:17px;color:var(--ui-text-secondary);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.hermes-cat-badges{display:flex;align-items:center;gap:6px;flex-shrink:0;margin-left:auto}
.hermes-cat-detail{width:min(420px,46%);min-width:280px;border-left:1px solid var(--ui-stroke-secondary);padding:16px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;background:var(--ui-bg-editor)}
.hermes-cat-detail-title{font-size:15px;font-weight:600;line-height:20px}
.hermes-cat-detail-meta{font-size:11px;color:var(--ui-text-tertiary);line-height:16px}
.hermes-cat-detail-desc{font-size:12px;line-height:18px;color:var(--ui-text-secondary);white-space:pre-wrap}
.hermes-cat-actions{display:flex;align-items:center;gap:8px;margin-top:4px;flex-wrap:wrap}
.hermes-cat-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:32px;color:var(--ui-text-secondary);text-align:center;font-size:12px}
.hermes-cat-hint{font-size:11px;color:var(--ui-text-tertiary);line-height:16px}
`

function categoryLabel(key, t) {
  return CATEGORIES[key] ?? (key ? key[0].toUpperCase() + key.slice(1) : t('all'))
}

function tierLabel(key) {
  return TIERS[key] ?? key
}

function sourceLabel(key) {
  return SOURCES[key] ?? key
}

function statusLabel(key) {
  return STATUS[key] ?? key
}

function matchText(entry, needle) {
  if (!needle) return true
  const hay = `${entry.title ?? ''} ${entry.name} ${entry.maintainer ?? ''} ${entry.description ?? ''} ${entry.category ?? ''}`.toLowerCase()
  return needle.split(/\s+/).filter(Boolean).every(token => hay.includes(token))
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

async function googleTranslate(text, signal) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(TARGET_LANG)}&dt=t&q=${encodeURIComponent(text.slice(0, MAX_CHARS))}`
  const response = await fetch(url, { signal, credentials: 'omit' })
  if (!response.ok) return null
  const data = await response.json()
  const segments = Array.isArray(data?.[0]) ? data[0] : []
  const out = segments.map(segment => segment?.[0] ?? '').join('')
  if (!out || out.toLowerCase() === text.toLowerCase()) return null
  return out
}

async function myMemoryTranslate(text, signal) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 450))}&langpair=${encodeURIComponent(`en|${TARGET_LANG}`)}`
  const response = await fetch(url, { signal, credentials: 'omit' })
  if (!response.ok) return null
  const data = await response.json()
  const out = data?.responseData?.translatedText
  if (!out || /WARNING: YOU USED ALL/i.test(out)) return null
  if (out.toLowerCase() === text.toLowerCase()) return null
  return String(out)
}

async function translate(text, outerSignal) {
  const clean = (text ?? '').trim()
  if (!clean) return null

  const hit = readCache(clean)
  if (hit) return hit

  // 单次翻译 15 秒上限：免费端点偶发慢响应，超时直接换下一个来源。
  const signal = outerSignal
    ? AbortSignal.any([outerSignal, AbortSignal.timeout(15000)])
    : AbortSignal.timeout(15000)

  let out = null
  try {
    out = await googleTranslate(clean, signal)
  } catch {
    out = null
  }
  if (!out) {
    try {
      out = await myMemoryTranslate(clean, signal)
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

function TranslateButton({ text, t, onTranslated }) {
  const [translated, setTranslated] = useState(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const run = async () => {
    if (busy) return
    if (translated) {
      setTranslated(null)
      onTranslated?.(null)
      return
    }
    setBusy(true)
    setFailed(false)
    try {
      const out = await translate(text)
      if (out) {
        setTranslated(out)
        onTranslated?.(out)
      } else {
        setFailed(true)
      }
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return jsxs('div', { className: 'hermes-cat-actions', children: [
    jsx(Button, {
      variant: 'ghost',
      size: 'micro',
      disabled: busy,
      onClick: event => {
        event.stopPropagation()
        void run()
      },
      children: busy ? t('translating') : translated ? t('showOriginal') : t('translate')
    }),
    translated && jsx(Badge, { variant: 'muted', children: t('translatedTag') }),
    failed && jsx('span', { className: 'hermes-cat-hint', children: t('retry') })
  ] })
}

function PluginRow({ entry, kind, open, onOpen, t }) {
  const [text, setText] = useState(null)
  const desc = text ?? entry.description ?? ''

  return jsxs('div', {
    className: 'hermes-cat-row',
    'data-open': open,
    onClick: () => onOpen(entry),
    children: [
      jsxs('div', { className: 'hermes-cat-row-top', children: [
        jsx(Codicon, { name: 'package', size: 14 }),
        jsx('span', { className: 'hermes-cat-name', children: entry.name }),
        jsxs('div', { className: 'hermes-cat-badges', children: [
          kind === 'market' && entry.category && jsx(Badge, { variant: 'muted', children: categoryLabel(entry.category, t) }),
          kind === 'market' && entry.tier && jsx(Badge, { variant: entry.tier === 'official' ? 'default' : 'muted', children: tierLabel(entry.tier) }),
          kind === 'installed' && jsx(Badge, { variant: entry.status === 'enabled' ? 'default' : 'muted', children: statusLabel(entry.status) }),
          kind === 'installed' && entry.source && jsx(Badge, { variant: 'muted', children: sourceLabel(entry.source) })
        ] })
      ] }),
      jsx('span', { className: 'hermes-cat-desc', children: desc }),
      jsx(TranslateButton, { text: entry.description ?? '', t, onTranslated: setText })
    ]
  })
}

function DetailPanel({ entry, kind, t, ctx }) {
  const [text, setText] = useState(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  // 打开即自动翻译一次；结果进缓存，来回切换不重复请求。
  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setText(null)
    setFailed(false)
    setBusy(true)
    translate(entry.description ?? '', controller.signal)
      .then(out => {
        if (!cancelled && out) setText(out)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
      .finally(() => {
        if (!cancelled) setBusy(false)
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [entry.name])

  const translated = text !== null

  const toggle = async () => {
    if (busy) return
    if (translated) {
      setText(null)
      return
    }
    setBusy(true)
    setFailed(false)
    try {
      const out = await translate(entry.description ?? '')
      if (out) setText(out)
      else setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return jsxs('div', { className: 'hermes-cat-detail', children: [
    jsx('div', { className: 'hermes-cat-detail-title', children: entry.name }),
    jsxs('div', { className: 'hermes-cat-detail-meta', children: [
      kind === 'market'
        ? `${t('by')} ${entry.maintainer ?? '—'} · ${tierLabel(entry.tier)} · ${categoryLabel(entry.category, t)}`
        : `${statusLabel(entry.status)} · ${sourceLabel(entry.source)}${entry.version ? ` · ${t('version')} ${entry.version}` : ''}`
    ] }),
    jsxs('div', { className: 'hermes-cat-actions', children: [
      jsx(Button, {
        variant: 'ghost',
        size: 'micro',
        disabled: busy,
        onClick: () => void toggle(),
        children: busy ? t('translating') : translated ? t('showOriginal') : t('translate')
      }),
      translated && jsx(Badge, { variant: 'muted', children: t('translatedTag') }),
      failed && jsx('span', { className: 'hermes-cat-hint', children: t('retry') })
    ] }),
    jsx('div', { className: 'hermes-cat-detail-desc', children: translated ? text : entry.description ?? '' }),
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
    kind === 'market' && jsx(Button, {
      variant: 'default',
      size: 'sm',
      onClick: () => void ctx.os.openExternal(`hermes://plugin/install?catalog=${encodeURIComponent(entry.name)}`),
      children: t('install')
    })
  ] })
}

function CatalogPage({ ctx }) {
  const t = usePluginI18n(ID)
  const [tab, setTab] = useState('installed')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [openName, setOpenName] = useState(null)
  const listRef = useRef(null)
  const searchRef = useRef(null)

  const catalog = useCatalog()
  const installed = useInstalled()
  const active = tab === 'installed' ? installed : catalog
  const entries = active.data ?? []
  const needle = search.trim().toLowerCase()

  const filtered = useMemo(() => {
    return entries.filter(entry => {
      if (!matchText(entry, needle)) return false
      if (!filter) return true
      return tab === 'installed' ? entry.status === filter : (entry.category === filter || entry.tier === filter)
    })
  }, [entries, search, filter, tab])

  const options = useMemo(() => {
    if (tab === 'installed') {
      return Object.entries(STATUS).map(([value, label]) => ({ value, label }))
    }
    return [
      ...Object.entries(CATEGORIES).map(([value, label]) => ({ value, label })),
      ...Object.entries(TIERS).map(([value, label]) => ({ value, label }))
    ]
  }, [tab])

  const openEntry = entries.find(entry => entry.name === openName) ?? null

  useEffect(() => {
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
          jsx('div', { className: 'hermes-cat-sub', children: t('subtitle') })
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
            children: `${t('tabInstalled')} ${installed.data?.length ?? ''}`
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
          })
        ] })
      ] }),
      jsxs('div', { className: 'hermes-cat-tools', children: [
        jsx('div', { className: 'hermes-cat-searchbox', children: jsx(SearchField, {
          value: search,
          onChange: setSearch,
          placeholder: t('searchPlaceholder'),
          containerClassName: 'hermes-cat-search',
          inputRef: searchRef,
          hints: [t('searchHint')]
        }) }),
        !needle && jsxs(Select, { value: filter, onValueChange: setFilter, children: [
          jsx(SelectTrigger, { className: 'hermes-cat-select', children: jsx(SelectValue, { placeholder: `${tab === 'installed' ? t('status') : t('category')}: ${t('all')}` }) }),
          jsx(SelectContent, { children: [
            jsx(SelectItem, { value: '', children: t('all') }),
            ...options.map(option => jsx(SelectItem, { value: option.value, children: option.label }, option.value))
          ] })
        ] }),
        jsx('span', { className: 'hermes-cat-count', children: `${filtered.length} ${t('plugins')}` })
      ] })
    ] }),
    jsxs('div', { className: 'hermes-cat-body', children: [
      jsxs('div', { ref: listRef, className: 'hermes-cat-list', children: [
        active.isLoading && jsx('div', { className: 'hermes-cat-empty', children: t('loading') }),
        active.isError && jsxs('div', { className: 'hermes-cat-empty', children: [
          jsx('span', { children: t('error') }),
          jsx(Button, { variant: 'outline', size: 'sm', onClick: () => void active.refetch(), children: t('retry') })
        ] }),
        active.isSuccess && filtered.length === 0 && jsx('div', { className: 'hermes-cat-empty', children: t('noResults') }),
        filtered.map(entry => jsx(PluginRow, {
          key: entry.name,
          entry,
          kind: tab,
          t,
          open: entry.name === openName,
          onOpen: () => setOpenName(entry.name)
        }))
      ] }),
      openEntry && jsx(DetailPanel, { entry: openEntry, kind: tab, t, ctx })
    ] })
  ] })
}

export default {
  id: ID,
  name: '插件目录（中文）',
  description: '本机已安装插件与官方插件市场的中文目录，英文描述可一键译成简体中文。',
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
