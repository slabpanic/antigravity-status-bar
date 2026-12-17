<div align="center">

<img src="./assets/icon.png" alt="Antigravity Bar — Live Context & Quota" width="76" />

# Antigravity Bar — Live Context & Quota

*为 VS Code 打造的原生 Antigravity 底部状态栏用量胶囊与自适应主题 SVG 悬停速览卡。*

![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.95.0-007acc?style=flat-square&logo=visualstudiocode&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.5-3c873a?style=flat-square&logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue?style=flat-square)](./LICENSE)

[English](./README.md) | **简体中文**

[核心特性](#核心特性) • [架构设计](#架构设计) • [安装使用](#安装使用) • [配置说明](#配置说明) • [命令列表](#命令列表) • [本地开发](#本地开发)

</div>

一款零运行时依赖的原生 VS Code 扩展，在底部状态栏实时呈现 Antigravity 生成速率、首字延迟、10 类上下文构成与官方配额池状态，并提供自适应深/浅色主题的矢量 SVG 悬停速览卡。

> [!NOTE]
> 基于 `"extensionKind": ["workspace"]` 原生架构：在 **Remote-SSH**、**Remote-WSL** 与 **Dev Container** 环境中，遥测采集端自动运行在远端主机，直接读取远端 Antigravity Language Server 与 `~/.gemini/` SQLite + WAL 账本，并由 VS Code 官方远程协议将底部状态栏与悬停卡投射到本地窗口——**无需配置 `--remote-debugging-port`、无需修改 `argv.json`、无需手动开启 SSH 隧道**。

## 核心特性

### 底部状态栏胶囊

- **16 类可自由组合的指标槽位** — 支持按任意顺序展示 1~6 个指标（默认展示：单步输出速度 `t/s`、首字延迟 `TTFT`、上下文窗口占比与最紧缺配额池）。官方配额加载后，当前账户未包含的模型配额槽位会自动隐藏。
- **极简紧凑样式 + 可选迷你进度条** — 默认采用极简紧凑布局减少横向占用，可在快捷菜单或设置中一键开关上下文与配额槽位的 5 格迷你进度条：

| 模式 | 展示效果示例 |
| :--- | :--- |
| 极简紧凑 *（默认）* | `52.4 t/s │ 0.84s │ ◕67% │ Q 77%` |
| 开启迷你进度条 | `52.4 t/s │ 0.84s │ ◕ ███▍░ 67% │ Q ███▊░ 77%` |

- **实时状态指示与阈值告警** — 展示运行中旋转指示器与主/子代理并发数（如 `1+2`）、待审批提醒、缓存即将过期提示；当上下文占用（`≥ 82%` / `≥ 92%`）或配额余量（`≤ 20%` / `≤ 8%`）达到阈值时自动切换 VS Code 警告/错误背景色。
- **工作区智能跟随** — 多窗口打开不同项目时，自动优先匹配当前 VS Code 工作区路径（兼容 Monorepo 子目录）下的运行中或最新对话，亦支持按工作区单独锁定指定会话。
- **自适应轮询** — 会话活跃生成时自动提速（`1.5–2.5s`），窗口失焦时自动降频（`≥ 15s`），异常时自动指数退避以降低资源占用。

### 自适应主题 SVG 悬停速览卡

将鼠标悬停在状态栏胶囊上，即可查看自动适配深色、浅色与高对比度主题的矢量 SVG + Markdown 仪表盘：

- **顶部状态与快捷操作** — 订阅档位徽章、当前会话标题与模型、来源标签（`当前工作区` / `已锁定` / `离线账本`）、实时工具步骤或缓存过期提示条，以及一键 `刷新`、`会话`、`槽位`、`复制 /compact` 与 `设置` 链接。
- **2×2 实时指标矩阵** — 输出速度（含最近步骤趋势曲线、会话均速与流式速度）、首字延迟（含趋势曲线、均值与步数）、会话估算费用以及上下文缓存命中率与剩余 TTL。
- **10 类上下文窗口构成** — 彩色分段堆叠进度条与前 6 大占比双列图例（系统提示、系统工具、MCP 工具、Skills、用户规则、压缩摘要、用户消息、模型回复、工具结果、子代理通知），底部附缓存复用、新增输入与剩余空间统计。
- **官方配额池双轨监控** — 按可用模型池（`Gemini`、`Argon`、`Carbon`、`Claude & GPT`）展示 `5h` 与 `每周` 剩余/已用进度条（含预占估算与安全审查段）、周期消耗金额及相对/精确重置时间。
- **并发任务与今日汇总** — 存在多任务或子代理并发时自动呈现活跃任务列表，底部汇总当日总调用次数、总 Token、缓存命中率、估算费用与缓存节省金额。

## 架构设计

```mermaid
flowchart LR
    Ext["VS Code Extension Host"] <-->|"stdio JSON-RPC"| Worker["隔离 Node.js Worker"]
    Worker --> LS["Antigravity Language Server"]
    Worker --> DB["~/.gemini/ SQLite + WAL"]
    Ext --> UI["状态栏胶囊与自适应 SVG 悬停卡"]
```

- **独立进程隔离** — 遥测采集在子进程（`worker/telemetry-worker.mjs`）中运行，使用隔离数据目录（`context.globalStorageUri`）与独立租约文件，不阻塞 Extension Host 主线程。
- **零宿主侵入** — Worker 强制启用只读配置（关闭窗口悬浮层、启动项修改、CLI Hook、自动更新与自动切号），不改动宿主环境配置。
- **离线自动降级** — 当 Language Server 暂不可达时，自动从本地 SQLite + WAL 账本提供历史用量数据。

## 安装使用

### 环境要求

- **VS Code** `1.95.0` 及以上版本
- 推荐 **Node.js** `22.5+`（支持内置 `node:sqlite`）。在 Remote-SSH / Remote-WSL 环境下扩展会自动复用 VS Code Server 内置 Node；在本地桌面环境下优先查找系统独立 `node`，不可用时自动降级为 `ELECTRON_RUN_AS_NODE=1`。
- 本地或远端主机已运行 **Antigravity** 环境。

### 编译并安装 VSIX

```bash
# 安装开发依赖
npm install

# 编译并打包为零依赖 VSIX 安装包
npm run package

# 安装到当前 VS Code（或 Remote-SSH / WSL）环境
code --install-extension antigravity-status-bar.vsix
```

> [!TIP]
> 也可以在 VS Code 界面中通过 **扩展视图** -> `...` -> **从 VSIX 安装…** 选择生成的 `antigravity-status-bar.vsix`。在 Remote-SSH 或 WSL 窗口中安装时，扩展会自动部署到远端主机。

## 配置说明

所有配置项位于 **设置** -> **Antigravity Status Bar**（`antigravityStatusBar.*`）：

| 配置键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `antigravityStatusBar.enabled` | `true` | 启用或隐藏底部状态栏监控胶囊。 |
| `antigravityStatusBar.slots` | `["tps", "ttft", "context", "quota_auto"]` | 底部胶囊按顺序展示的 1~6 个指标槽位。 |
| `antigravityStatusBar.showMiniBars` | `false` | 在上下文与配额槽位中显示 5 格迷你进度条。 |
| `antigravityStatusBar.showRunningBadge` | `true` | 有活跃运行中的会话或子代理时，在左侧显示旋转指示器与并发计数。 |
| `antigravityStatusBar.showModelInCapsule` | `false` | 在胶囊末尾附加当前模型简写名称（如 `carbon-4-high`）。 |
| `antigravityStatusBar.alignment` | `"right"` | 状态栏停靠侧：`"right"` 或 `"left"`。 |
| `antigravityStatusBar.priority` | `105` | 状态栏排序优先级（数值越大越靠左）。 |
| `antigravityStatusBar.refreshIntervalSec` | `3` | 活跃轮询间隔（秒，范围 `1`–`60`；空闲或失焦时自动降频）。 |
| `antigravityStatusBar.language` | `"auto"` | 界面语言：`"auto"`（跟随 VS Code）、`"zh-CN"` 或 `"en-US"`。 |
| `antigravityStatusBar.quotaDisplayMode` | `"remaining"` | 配额百分比显示模式：`"remaining"`（剩余）或 `"used"`（已用）。 |
| `antigravityStatusBar.quotaResetTimeFormat` | `"relative"` | 悬停卡配额重置时间格式：`"relative"`（如 `2h 15m后`）或 `"exact"`（本地时刻）。 |
| `antigravityStatusBar.contextAgentMode` | `"auto"` | 上下文跟踪对象：`"auto"`（自动跟随活跃子代理/主代理）或 `"main"`（锁定主代理）。 |
| `antigravityStatusBar.hoverModules` | `["metrics", "context", "quotas", "live_tasks", "today"]` | 悬停速览卡依次展示的功能模块。 |
| `antigravityStatusBar.clickAction` | `"menu"` | 左键点击胶囊触发的动作：`"menu"`、`"refresh"` 或 `"selectSession"`。 |

<details>
<summary><strong>可用胶囊指标槽位（16 项）</strong></summary>

| 槽位键 | 说明 |
| :--- | :--- |
| `tps` | 单步输出速度（`tok/s`） |
| `stream_tps` | 流式生成速度（`stream tok/s`） |
| `avg_tps` | 会话平均输出速度（`avg tok/s`） |
| `ttft` | 首字延迟（`s`） |
| `context` | 上下文窗口占比（`%`） |
| `quota_auto` | 最紧缺配额池占比（`%`） |
| `gemini_5h` | Gemini 5 小时配额（`G5h`） |
| `gemini_weekly` | Gemini 每周配额（`G周`） |
| `argon_weekly` | Argon 每周配额（`A周`） |
| `claude_5h` | Claude & GPT 5 小时配额（`C5h`） |
| `claude_weekly` | Claude & GPT 每周配额（`C周`） |
| `cost` | 最新单步估算费用（`$`） |
| `session_cost` | 当前会话累计估算费用（`$`） |
| `cache_hit` | 上下文缓存命中率（`%`） |
| `cache_ttl` | 主会话缓存剩余寿命（TTL） |
| `session_tokens` | 当前会话总 Token 数 |

</details>

<details>
<summary><strong>悬停速览卡模块（5 项）</strong></summary>

| 模块键 | 说明 |
| :--- | :--- |
| `metrics` | 2×2 实时指标矩阵（输出速度、首字延迟、会话费用、缓存命中率）及趋势曲线 |
| `context` | 10 类上下文分段进度条、前 6 占比图例及缓存复用/剩余空间统计 |
| `quotas` | 官方配额池双轨（`5h` 与 `每周`）进度条、周期消耗与重置时间 |
| `live_tasks` | 活跃并发会话与子代理列表（存在并发任务时自动显示） |
| `today` | 今日账户汇总（调用次数、总 Token、缓存命中率、估算费用与缓存节省） |

</details>

> [!TIP]
> 直接左键点击底部状态栏胶囊即可打开 **快捷控制菜单**，无需手动编辑 `settings.json` 即可切换槽位预设（推荐 4 项 / 极简 3 项 / 完整 6 项 / 自定义多选）、开关迷你进度条、切换配额剩余/已用模式或锁定指定会话。

## 命令列表

所有命令均可在命令面板中通过 **Antigravity Usage** 分类调用：

| 命令 ID | 功能 |
| :--- | :--- |
| `antigravity-status-bar.quickMenu` | 打开状态栏快捷控制菜单 |
| `antigravity-status-bar.refresh` | 立即刷新实时用量与官方配额 |
| `antigravity-status-bar.selectSession` | 切换或锁定要监控的会话 |
| `antigravity-status-bar.configureSlots` | 选择预设或自定义勾选 1~6 个胶囊指标槽位 |
| `antigravity-status-bar.toggleQuotaMode` | 切换配额显示模式（剩余 % / 已用 %） |
| `antigravity-status-bar.copyCompact` | 复制 `/compact` 压缩指令到剪贴板 |
| `antigravity-status-bar.openSettings` | 打开状态栏扩展设置 |

## 本地开发

### 项目结构

```text
├── src/
│   ├── extension.ts          # 扩展生命周期、自适应轮询、命令与快捷菜单
│   ├── telemetryClient.ts    # Node.js 运行时探测与 stdio JSON-RPC 客户端
│   ├── capsuleRenderer.ts    # 状态栏胶囊槽位格式化与告警级别判定
│   ├── hoverCardRenderer.ts  # 自适应主题 SVG 仪表盘与 Markdown 悬停卡生成
│   ├── formatters.ts         # 数值、时间、进度条与多语言格式化工具
│   ├── types.ts              # 共享 TypeScript 类型定义
│   └── test/                 # 单元测试（node:test）与 VS Code 集成测试
├── worker/
│   └── telemetry-worker.mjs  # 隔离零侵入 stdio 遥测 Worker
├── vendor/usage-monitor/     # 内置零依赖 ESM 遥测采集核心
└── scripts/
    └── sync-telemetry-core.mjs
```

### 常用命令

```bash
# 编译 TypeScript
npm run compile

# 监听模式编译
npm run watch

# 运行 ESLint 检查
npm run lint

# 运行单元测试与 Worker 集成测试
npm run test:unit

# 运行 VS Code Extension Host 测试
npm test

# 打包零依赖 VSIX
npm run package
```

> [!IMPORTANT]
> `vendor/usage-monitor/` 下的遥测采集核心已随仓库内置，可直接独立编译、测试与打包。仅在需要从同级目录 `../antigravity-usage-monitor` 同步上游更新时才需要执行 `npm run sync:vendor`。
