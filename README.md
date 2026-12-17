<div align="center">

<img src="./assets/icon.png" alt="Antigravity Bar — Live Context & Quota" width="76" />

# Antigravity Bar — Live Context & Quota

*Live Antigravity generation speed, TTFT, 10-channel context window, and quota pool status bar capsule with theme-aware SVG hover cards.*

![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.95.0-007acc?style=flat-square&logo=visualstudiocode&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.5-3c873a?style=flat-square&logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue?style=flat-square)](./LICENSE)

**English** | [简体中文](./README.zh-CN.md)

[Features](#features) • [Architecture](#architecture) • [Installation](#installation) • [Configuration](#configuration) • [Commands](#commands) • [Development](#development)

</div>

A zero-dependency native VS Code extension that surfaces real-time Antigravity telemetry directly in the bottom status bar and an adaptive dark/light SVG hover card.

> [!NOTE]
> Built with `"extensionKind": ["workspace"]`, the telemetry collector runs automatically on the remote host in **Remote-SSH**, **Remote-WSL**, and **Dev Container** environments—connecting directly to the remote Antigravity Language Server and `~/.gemini/` SQLite + WAL ledgers while VS Code projects the status bar and hover card to your local window. No `--remote-debugging-port`, no `argv.json` edits, and no manual SSH tunnels required.

## Features

### Status Bar Capsule

- **16 configurable metric slots** — Combine 1–6 slots in any order (default: step output speed `t/s`, `TTFT`, context window `%`, and tightest quota pool). Unentitled model-specific quota slots are automatically hidden once official quota data loads.
- **Compact capsule with optional mini progress bars** — Minimal-footprint layout by default, with a one-click toggle for inline 5-cell Unicode mini progress bars on context and quota slots:

| Mode | Example Output |
| :--- | :--- |
| Compact *(default)* | `52.4 t/s │ 0.84s │ ◕67% │ Q 77%` |
| Compact + Mini Bars | `52.4 t/s │ 0.84s │ ◕ ███▍░ 67% │ Q ███▊░ 77%` |

- **Live status & severity highlights** — Displays a spinning indicator with root + subagent concurrency counts (e.g. `1+2`), approval-waiting alerts, expiring prompt-cache warnings, and automatic VS Code warning/error status bar backgrounds when context (`≥ 82%` / `≥ 92%`) or quota (`≤ 20%` / `≤ 8%`) hits thresholds.
- **Smart workspace matching** — Automatically tracks the active or newest Antigravity conversation matching the current VS Code workspace folder (including nested monorepo folders), with one-click per-workspace session pinning.
- **Adaptive polling** — Polls faster (`1.5–2.5s`) during active generation, backs off (`≥ 15s`) when the VS Code window is unfocused, and applies exponential backoff on transient failures.

### Theme-Aware SVG Hover Card

Hovering over the status bar capsule opens a vector SVG + Markdown dashboard that automatically adapts to Dark, Light, and High-Contrast VS Code themes:

- **Header & Quick Actions** — Subscription tier badge, active session title and model, scope indicator (`Workspace`, `Pinned`, or `Offline Cache`), live tool/streaming status or prompt-cache expiry bar, and clickable `Refresh`, `Session`, `Slots`, `Copy /compact`, and `Settings` actions.
- **2×2 Live Metrics Matrix** — Output speed (with recent-step sparkline, session average, and streaming speed), TTFT (with sparkline, average, and step count), estimated session cost, and prompt cache hit rate + remaining TTL.
- **10-Channel Context Window Breakdown** — Multi-segment stacked bar and top-6 two-column legend across `System Prompt`, `System Tools`, `MCP Tools`, `Skills`, `User Rules`, `Compaction`, `User Input`, `Assistant`, `Tool Results`, and `Subagents`, plus cached, fresh, and free token counts.
- **Dual-Track Official Quota Pools** — Displays `5h` and `Weekly` remaining/used tracks per available pool (`Gemini`, `Argon`, `Carbon`, `Claude & GPT`), including reserved and safety-review segments, cycle spend, and relative or exact reset times.
- **Active Tasks & Daily Summary** — Lists concurrent running sessions/subagents when active, alongside today's total calls, tokens, cache hit rate, estimated cost, and cache savings.

## Architecture

```mermaid
flowchart LR
    Ext["VS Code Extension Host"] <-->|"stdio JSON-RPC"| Worker["Isolated Node.js Worker"]
    Worker --> LS["Antigravity Language Server"]
    Worker --> DB["~/.gemini/ SQLite + WAL"]
    Ext --> UI["Status Bar Capsule & SVG Hover Card"]
```

- **Off-thread isolation** — Telemetry collection runs in a child Node.js process (`worker/telemetry-worker.mjs`) using an isolated data directory (`context.globalStorageUri`) and lease file, keeping the Extension Host responsive.
- **Zero host mutation** — The worker enforces read-only settings (window overlays, auto-launch edits, CLI hooks, auto-updates, and account auto-switching are all disabled).
- **Graceful offline fallback** — When the Language Server is unreachable, the extension automatically serves historical metrics from the local SQLite + WAL ledger.

## Installation

### Prerequisites

- **VS Code** `1.95.0` or newer
- **Node.js** `22.5+` recommended (for built-in `node:sqlite`). In Remote-SSH and Remote-WSL environments, the extension automatically reuses VS Code Server's bundled Node runtime; on local desktop it prefers a standalone system `node` and falls back to `ELECTRON_RUN_AS_NODE=1`.
- An active **Antigravity** environment on the local or remote host.

### Build and Install the VSIX

```bash
# Install development dependencies
npm install

# Compile and package a zero-dependency VSIX
npm run package

# Install into the current VS Code (or Remote-SSH / WSL) environment
code --install-extension antigravity-status-bar.vsix
```

> [!TIP]
> You can also install the generated `antigravity-status-bar.vsix` from the VS Code UI via **Extensions** -> `...` -> **Install from VSIX...**. When connected to a Remote-SSH or WSL window, installing in that window automatically deploys the extension on the remote host.

## Configuration

All settings are under **Settings** -> **Antigravity Status Bar** (`antigravityStatusBar.*`):

| Setting | Default | Description |
| :--- | :--- | :--- |
| `antigravityStatusBar.enabled` | `true` | Enable or hide the status bar capsule. |
| `antigravityStatusBar.slots` | `["tps", "ttft", "context", "quota_auto"]` | Ordered list of 1–6 metric slots shown in the capsule. |
| `antigravityStatusBar.showMiniBars` | `false` | Show inline 5-cell Unicode mini progress bars on context and quota slots. |
| `antigravityStatusBar.showRunningBadge` | `true` | Show spinning indicator and root/subagent concurrency badge when tasks are running. |
| `antigravityStatusBar.showModelInCapsule` | `false` | Append the active model's short name (e.g. `carbon-4-high`) to the capsule. |
| `antigravityStatusBar.alignment` | `"right"` | Status bar alignment: `"right"` or `"left"`. |
| `antigravityStatusBar.priority` | `105` | Status bar sort priority (higher values place the item further left). |
| `antigravityStatusBar.refreshIntervalSec` | `3` | Active polling interval in seconds (`1`–`60`; automatically throttles when idle or unfocused). |
| `antigravityStatusBar.language` | `"auto"` | UI locale: `"auto"` (follows VS Code), `"en-US"`, or `"zh-CN"`. |
| `antigravityStatusBar.quotaDisplayMode` | `"remaining"` | Quota display mode: `"remaining"` or `"used"`. |
| `antigravityStatusBar.quotaResetTimeFormat` | `"relative"` | Quota reset time format in the hover card: `"relative"` (e.g. `in 2h 15m`) or `"exact"` (local timestamp). |
| `antigravityStatusBar.contextAgentMode` | `"auto"` | Context target: `"auto"` (follows active subagent or main agent) or `"main"` (locked to main agent). |
| `antigravityStatusBar.hoverModules` | `["metrics", "context", "quotas", "live_tasks", "today"]` | Modules displayed in the hover card. |
| `antigravityStatusBar.clickAction` | `"menu"` | Left-click action on the capsule: `"menu"`, `"refresh"`, or `"selectSession"`. |

<details>
<summary><strong>Available Capsule Metric Slots (16)</strong></summary>

| Slot Key | Description |
| :--- | :--- |
| `tps` | Latest step output speed (`tok/s`) |
| `stream_tps` | Streaming generation speed (`stream tok/s`) |
| `avg_tps` | Session average output speed (`avg tok/s`) |
| `ttft` | Time to first token (`s`) |
| `context` | Context window usage (`%`) |
| `quota_auto` | Tightest available quota pool (`%`) |
| `gemini_5h` | Gemini 5-hour quota (`G5h`) |
| `gemini_weekly` | Gemini weekly quota (`GWk`) |
| `argon_weekly` | Argon weekly quota (`AWk`) |
| `claude_5h` | Claude & GPT 5-hour quota (`C5h`) |
| `claude_weekly` | Claude & GPT weekly quota (`CWk`) |
| `cost` | Latest step estimated cost (`$`) |
| `session_cost` | Cumulative session estimated cost (`$`) |
| `cache_hit` | Prompt cache hit rate (`%`) |
| `cache_ttl` | Prompt cache remaining TTL |
| `session_tokens` | Total tokens consumed in the session |

</details>

<details>
<summary><strong>Hover Card Modules (5)</strong></summary>

| Module Key | Description |
| :--- | :--- |
| `metrics` | 2×2 Bento grid (output speed, TTFT, session cost, cache hit rate) with sparklines |
| `context` | 10-channel stacked context bar, top-6 legend, and cached/fresh/free breakdown |
| `quotas` | Dual-track (`5h` & `Weekly`) official quota pools with cycle spend and reset times |
| `live_tasks` | Concurrent running conversations and subagents (shown when multiple tasks are active) |
| `today` | Daily account summary (calls, tokens, cache hit rate, estimated cost, and savings) |

</details>

> [!TIP]
> Left-click the status bar capsule to open the **Quick Menu**—you can pick slot presets (Balanced 4-slot, Compact 3-slot, Full 6-slot, or Custom), toggle mini progress bars, switch quota remaining/used mode, or pin a conversation without editing `settings.json`.

## Commands

All commands are available in the Command Palette under the **Antigravity Usage** category:

| Command ID | Action |
| :--- | :--- |
| `antigravity-status-bar.quickMenu` | Open the status bar quick control menu |
| `antigravity-status-bar.refresh` | Force-refresh telemetry and official quotas |
| `antigravity-status-bar.selectSession` | Switch or pin the monitored conversation |
| `antigravity-status-bar.configureSlots` | Choose a slot preset or multi-select 1–6 capsule metrics |
| `antigravity-status-bar.toggleQuotaMode` | Toggle quota percentages between remaining and used |
| `antigravity-status-bar.copyCompact` | Copy `/compact` to the clipboard |
| `antigravity-status-bar.openSettings` | Open Antigravity Status Bar settings |

## Development

### Project Structure

```text
├── src/
│   ├── extension.ts          # Extension lifecycle, adaptive polling, commands & Quick Picks
│   ├── telemetryClient.ts    # Node.js runtime resolver & stdio JSON-RPC worker client
│   ├── capsuleRenderer.ts    # Status bar capsule slot formatter & severity logic
│   ├── hoverCardRenderer.ts  # Theme-aware vector SVG dashboard & Markdown tooltip builder
│   ├── formatters.ts         # Compact number/time/bar/locale helpers
│   ├── types.ts              # Shared TypeScript interfaces
│   └── test/                 # Unit tests (node:test) & VS Code integration tests
├── worker/
│   └── telemetry-worker.mjs  # Isolated zero-mutation stdio telemetry worker
├── vendor/usage-monitor/     # Vendored zero-dependency ESM telemetry core
└── scripts/
    └── sync-telemetry-core.mjs
```

### Common Scripts

```bash
# Compile TypeScript
npm run compile

# Watch mode
npm run watch

# Lint source files
npm run lint

# Run unit & worker tests
npm run test:unit

# Run VS Code Extension Host tests
npm test

# Build zero-dependency VSIX package
npm run package
```

> [!IMPORTANT]
> The vendored telemetry core under `vendor/usage-monitor/` is already included in the repository so you can compile, test, and package standalone. Run `npm run sync:vendor` only when updating the vendored core from a sibling `../antigravity-usage-monitor` checkout.
