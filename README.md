# 插件目录（中文）· catalogo-zh

给 Hermes Desktop 增加一个中文的「插件目录」页：把官方插件市场和本机已安装插件的英文描述，译成简体中文。

Hermes 自带的插件页直接显示作者写的英文名称和描述。市场里有近三千个插件，逐个读英文很累。这个插件把描述翻成中文，并支持用中文搜索。

## 功能

- **三个页签**：已安装、插件市场、收藏夹。
- **中文描述**：每条描述可一键翻译；打开详情面板时自动翻译当前这条。
- **中文搜索**：输入中文会先扩成中英关键词再匹配（例如「记忆」→ memory / recall / hindsight）。
- **精确 / 模糊**：模糊是任一关键词命中，精确是每个关键词都得命中。
- **收藏夹**：把「以后要装」的插件星标收藏，按收藏时间倒序，可搜索。
- **翻译降级**：Google 翻译 → MyMemory → 保留英文原文。任何一步失败都不影响浏览。
- **缓存**：译文存本机 localStorage，30 天有效，命中时零网络请求。

## 安装

前提：

- Hermes Desktop `0.21.6` 或更高版本
- macOS 或 Linux

```bash
git clone https://github.com/moriweiji/hm-plugin-catalogo-zh.git
cd hm-plugin-catalogo-zh
./install.sh
```

装完后在 Hermes 里按 `⌘K` 重载插件，侧栏出现「插件目录」。

安装时 `install.sh` 会读 `plugin.yaml` 的 `version`，注入到 `plugin.js` 再落盘。界面标题旁的版本号来自这一处，升级版本只改 `plugin.yaml`。

### 手动安装

不用脚本的话，把单个文件复制过去即可：

```bash
mkdir -p ~/.hermes/desktop-plugins/catalogo-zh
cp desktop/plugin.js ~/.hermes/desktop-plugins/catalogo-zh/plugin.js
```

然后在 Hermes 里按 `⌘K` 重载插件，或重启桌面应用。

## 卸载

```bash
rm -rf ~/.hermes/desktop-plugins/catalogo-zh
```

收藏和翻译缓存存在浏览器 localStorage，卸载插件后不再使用；如需立刻清干净，在 Hermes 开发者工具里执行：

```js
Object.keys(localStorage).filter(k => k.startsWith('catalogo-zh:')).forEach(k => localStorage.removeItem(k))
```

## 隐私说明

- **翻译会把文本发出去**：点击翻译或打开详情时，那一条**插件描述**会发送到 Google 翻译或 MyMemory 的公共接口。除此之外不上传任何内容。
- **其余数据只在本机**：收藏、译文缓存存在浏览器 localStorage，不上传、不同步。
- **不读本地文件、不写日志、不做使用统计**。
- 插件列表来自 Hermes 自身的 `plugins.manage`，市场数据来自官方目录 `hermes-agent.nousresearch.com/docs/api/plugins.json`。

## 项目结构

```
plugin.yaml              # 插件清单
desktop/plugin.js        # 全部界面与翻译逻辑（单文件）
dashboard/plugin_api.py  # 空路由，保留双端包结构
install.sh               # 读 plugin.yaml 的 version 注入 plugin.js，再复制到 ~/.hermes/desktop-plugins/catalogo-zh
scripts/verify.mjs       # 自检脚本（需要本机已装 Hermes）
```

## 自检

```bash
node scripts/verify.mjs
```

脚本会读取真实的 `hermes plugins list --json`，逐项断言搜索、去重、来源归类、收藏等规则，并校验安装副本等于「源码 + plugin.yaml 注入的版本」。任一断言失败即退出码 1。

## 来源与许可

改造自 [Lazzdaycod/hermes-lang-it](https://github.com/Lazzdaycod/hermes-lang-it) 的 `catalogo-it`（MIT）。

改造点：目标语言 `it` → `zh-CN`；界面全部中文；新增「已安装」数据源与「收藏夹」；新增中文扩词搜索与精确/模糊切换；新增翻译缓存与失败降级；路由 `/catalogo` → `/catalogo-zh`。

本项目以 MIT 许可发布，详见 [LICENSE](LICENSE)。上游版权声明一并保留。
