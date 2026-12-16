# Change Log

## [0.1.0] - 2026-12-17

### Added
- Native VS Code `StatusBarItem` capsule (`extensionKind: ["workspace"]`) working seamlessly across Local, Remote-SSH, Remote-WSL, and Dev Containers without `--remote-debugging-port` or `argv.json` changes.
- Isolated zero-mutation background Node.js telemetry worker automatically discovering Antigravity Language Server (`hub_*.json` / `/proc` / `ss`) and reading local SQLite + WAL ledgers, with automatic workspace-to-conversation matching.
- Support for 16 configurable capsule metric slots, compact layout with toggleable mini progress bars, running concurrency badges, and severity highlights.
- Dark/Light theme-aware vector SVG + Markdown Hover Card featuring 2x2 Bento live metrics with sparklines, 10-channel context window stacked breakdown, official 5h/weekly quota pool tracks, active tasks, today's account summary, and one-click action links.
