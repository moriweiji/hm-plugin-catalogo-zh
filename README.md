# 插件目录（中文）· catalogo-zh

在 Hermes Desktop 里新增一个「插件目录」页，解决插件名称和英文描述看不懂的问题。

## 功能

- **已安装**：直接读取 Hermes 自己的插件列表（`plugins.manage`），显示名称、状态、来源、版本。
- **插件市场**：读取官方目录 `hermes-agent.nousresearch.com/docs/api/plugins.json`。
- **翻译**：每条描述可一键译成简体中文；详情面板打开时自动翻译。
- **降级**：Google 翻译 → MyMemory → 保留英文原文，任何一步失败都不影响浏览。
- **缓存**：翻译结果存 localStorage，30 天有效；引擎或提示词变化时升 `CACHE_VERSION` 整体失效。
- **入口**：侧栏「插件目录」、⌘K 命令面板「打开插件目录 / 搜索插件目录」。

## 安装

```bash
./install.sh
```

然后 ⌘K 重载插件（或等桌面自动扫描），侧栏出现「插件目录」。

## 结构

```
plugin.yaml            # 插件清单（供 git 安装识别）
desktop/plugin.js      # 全部 UI 与翻译逻辑（单文件）
dashboard/plugin_api.py# 空路由，保留双端包结构
install.sh             # 只把 plugin.js 拷到 ~/.hermes/desktop-plugins/catalogo-zh
```

## 来源

改造自 [Lazzdaycod/hermes-lang-it](https://github.com/Lazzdaycod/hermes-lang-it) 的 `catalogo-it`（MIT）。
改造点：目标语言 it → zh-CN；UI 全部中文；新增「已安装」数据源；新增翻译缓存与失败降级；路由 `/catalogo` → `/catalogo-zh`。
