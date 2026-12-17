import * as vscode from 'vscode';
import { CapsuleSeverity, renderCapsuleStatusBar } from './capsuleRenderer';
import {
  ALL_SLOT_KEYS,
  formatCompactCost,
  formatPct1,
  getSlotHumanLabel,
  resolveEffectiveLocale,
} from './formatters';
import { buildHoverCardMarkdownText } from './hoverCardRenderer';
import { TelemetryWorkerClient } from './telemetryClient';
import {
  ClickActionMode,
  ContextAgentMode,
  ExtensionConfig,
  HoverModuleKey,
  QuotaDisplayMode,
  QuotaResetTimeFormat,
  SlotKey,
  StatusTelemetrySnapshot,
} from './types';

const PINNED_SESSION_STATE_KEY = 'antigravityStatusBar.pinnedCascadeId';
const TRUSTED_HOVER_COMMANDS = [
  'antigravity-status-bar.quickMenu',
  'antigravity-status-bar.refresh',
  'antigravity-status-bar.selectSession',
  'antigravity-status-bar.configureSlots',
  'antigravity-status-bar.toggleQuotaMode',
  'antigravity-status-bar.copyCompact',
  'antigravity-status-bar.openSettings',
];

let activeClient: TelemetryWorkerClient | null = null;

function readExtensionConfig(): ExtensionConfig {
  const cfg = vscode.workspace.getConfiguration('antigravityStatusBar');
  const enabled = cfg.get<boolean>('enabled', true);

  const rawSlots = cfg.get<string[]>('slots', ['tps', 'ttft', 'context', 'quota_auto']);
  const validSlotSet = new Set<string>(ALL_SLOT_KEYS);
  const slots: SlotKey[] = [];
  for (const item of Array.isArray(rawSlots) ? rawSlots : []) {
    if (validSlotSet.has(item) && !slots.includes(item as SlotKey)) {
      slots.push(item as SlotKey);
      if (slots.length >= 6) {
        break;
      }
    }
  }
  if (slots.length === 0) {
    slots.push('tps', 'ttft', 'context', 'quota_auto');
  }

  const showMiniBars = cfg.get<boolean>('showMiniBars', false);

  const alignment = cfg.get<string>('alignment', 'right') === 'left' ? 'left' : 'right';
  const rawPriority = cfg.get<number>('priority', 105);
  const priority =
    typeof rawPriority === 'number' && Number.isFinite(rawPriority) ? rawPriority : 105;
  const rawInterval = cfg.get<number>('refreshIntervalSec', 3);
  const refreshIntervalSec = Math.max(
    1,
    Math.min(60, typeof rawInterval === 'number' && Number.isFinite(rawInterval) ? rawInterval : 3)
  );

  const rawLang = cfg.get<string>('language', 'auto');
  const language: 'auto' | 'zh-CN' | 'en-US' =
    rawLang === 'zh-CN' || rawLang === 'en-US' ? rawLang : 'auto';
  const resolvedLocale = resolveEffectiveLocale(language, vscode.env.language);

  const quotaDisplayMode: QuotaDisplayMode =
    cfg.get<string>('quotaDisplayMode', 'remaining') === 'used' ? 'used' : 'remaining';
  const quotaResetTimeFormat: QuotaResetTimeFormat =
    cfg.get<string>('quotaResetTimeFormat', 'relative') === 'exact' ? 'exact' : 'relative';
  const contextAgentMode: ContextAgentMode =
    cfg.get<string>('contextAgentMode', 'auto') === 'main' ? 'main' : 'auto';

  const validModules = new Set<HoverModuleKey>([
    'metrics',
    'context',
    'quotas',
    'live_tasks',
    'today',
  ]);
  const rawHoverModules = cfg.get<string[]>('hoverModules', [
    'metrics',
    'context',
    'quotas',
    'live_tasks',
    'today',
  ]);
  const hoverModules: HoverModuleKey[] = [];
  for (const m of Array.isArray(rawHoverModules) ? rawHoverModules : []) {
    if (validModules.has(m as HoverModuleKey) && !hoverModules.includes(m as HoverModuleKey)) {
      hoverModules.push(m as HoverModuleKey);
    }
  }

  const rawClick = cfg.get<string>('clickAction', 'menu');
  const clickAction: ClickActionMode =
    rawClick === 'refresh' || rawClick === 'selectSession' ? rawClick : 'menu';

  return {
    enabled,
    slots,
    showMiniBars,
    showRunningBadge: cfg.get<boolean>('showRunningBadge', true),
    showModelInCapsule: cfg.get<boolean>('showModelInCapsule', false),
    alignment,
    priority,
    refreshIntervalSec,
    language,
    resolvedLocale,
    quotaDisplayMode,
    quotaResetTimeFormat,
    contextAgentMode,
    hoverModules,
    clickAction,
  };
}

function isDarkColorTheme(theme: vscode.ColorTheme): boolean {
  return (
    theme.kind === vscode.ColorThemeKind.Dark ||
    theme.kind === vscode.ColorThemeKind.HighContrast
  );
}

function getWorkspacePaths(): string[] {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return [];
  }
  return folders.map((f) => f.uri.fsPath).filter(Boolean);
}

function resolveConfigTarget(
  cfg: vscode.WorkspaceConfiguration,
  key: string
): vscode.ConfigurationTarget {
  const inspected = cfg.inspect(key);
  if (inspected?.workspaceValue !== undefined) {
    return vscode.ConfigurationTarget.Workspace;
  }
  return vscode.ConfigurationTarget.Global;
}

function mapClickActionToCommandId(action: ClickActionMode): string {
  if (action === 'refresh') {
    return 'antigravity-status-bar.refresh';
  }
  if (action === 'selectSession') {
    return 'antigravity-status-bar.selectSession';
  }
  return 'antigravity-status-bar.quickMenu';
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('Antigravity Status Bar');
  context.subscriptions.push(output);

  const client = new TelemetryWorkerClient({
    extensionPath: context.extensionPath,
    dataDir: context.globalStorageUri.fsPath,
    onLog: (msg) => output.appendLine(msg),
  });
  activeClient = client;
  context.subscriptions.push({ dispose: () => client.dispose() });

  let config = readExtensionConfig();
  let latestSnapshot: StatusTelemetrySnapshot | null = null;
  let latestError: string | null = null;
  let pinnedCascadeId = context.workspaceState.get<string>(PINNED_SESSION_STATE_KEY, '') || '';
  let pollTimer: NodeJS.Timeout | null = null;
  let consecutiveFailures = 0;
  let disposed = false;
  let latestPollSeq = 0;

  let statusBarItem: vscode.StatusBarItem | null = null;
  let currentAlignment: 'right' | 'left' = config.alignment;
  let currentPriority: number = config.priority;
  let renderedState: {
    name?: string;
    text?: string;
    ariaLabel?: string;
    command?: string;
    severity?: CapsuleSeverity;
    tooltipMd?: string;
    shown: boolean;
  } = { shown: false };

  function ensureStatusBarItem(): vscode.StatusBarItem {
    if (
      statusBarItem &&
      currentAlignment === config.alignment &&
      currentPriority === config.priority
    ) {
      return statusBarItem;
    }
    if (statusBarItem) {
      statusBarItem.dispose();
    }
    currentAlignment = config.alignment;
    currentPriority = config.priority;
    renderedState = { shown: false };
    const alignEnum =
      config.alignment === 'left'
        ? vscode.StatusBarAlignment.Left
        : vscode.StatusBarAlignment.Right;
    statusBarItem = vscode.window.createStatusBarItem(
      'antigravityStatusBar.capsule',
      alignEnum,
      config.priority
    );
    return statusBarItem;
  }

  function renderUi(): void {
    if (disposed) {
      return;
    }
    if (!config.enabled) {
      if (renderedState.shown) {
        statusBarItem?.hide();
        renderedState.shown = false;
      }
      return;
    }
    const item = ensureStatusBarItem();
    const nextName =
      config.resolvedLocale === 'zh-CN'
        ? 'Antigravity 用量状态栏'
        : 'Antigravity Bar — Live Context & Quota';
    const visibleError = !latestSnapshot || consecutiveFailures >= 2 ? latestError : null;
    const capsule = renderCapsuleStatusBar(latestSnapshot, config, {
      error: visibleError,
    });
    const nextCommand = mapClickActionToCommandId(config.clickAction);
    const mdText = buildHoverCardMarkdownText(latestSnapshot, config, {
      isDarkTheme: isDarkColorTheme(vscode.window.activeColorTheme),
      error: visibleError,
      nowMs: latestSnapshot?.fetchedAtMs,
    });

    // Only write StatusBarItem properties that actually changed to prevent redundant
    // $setEntry IPC updates and hover tooltip DOM teardown / SVG decode flicker.
    if (renderedState.name !== nextName) {
      item.name = nextName;
      renderedState.name = nextName;
    }
    if (renderedState.text !== capsule.text) {
      item.text = capsule.text;
      renderedState.text = capsule.text;
    }
    if (renderedState.ariaLabel !== capsule.ariaLabel) {
      item.accessibilityInformation = { label: capsule.ariaLabel, role: 'status' };
      renderedState.ariaLabel = capsule.ariaLabel;
    }
    if (renderedState.command !== nextCommand) {
      item.command = nextCommand;
      renderedState.command = nextCommand;
    }
    if (renderedState.severity !== capsule.severity) {
      if (capsule.severity === 'error') {
        item.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
      } else if (capsule.severity === 'warning') {
        item.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
      } else {
        item.backgroundColor = undefined;
      }
      renderedState.severity = capsule.severity;
    }
    if (renderedState.tooltipMd !== mdText) {
      const md = new vscode.MarkdownString(mdText, true);
      md.supportHtml = true;
      md.isTrusted = { enabledCommands: TRUSTED_HOVER_COMMANDS };
      item.tooltip = md;
      renderedState.tooltipMd = mdText;
    }
    if (!renderedState.shown) {
      item.show();
      renderedState.shown = true;
    }
  }

  function computeNextDelayMs(): number {
    if (consecutiveFailures > 0) {
      return Math.min(30_000, 2000 * 2 ** Math.min(consecutiveFailures - 1, 4));
    }
    const baseMs = config.refreshIntervalSec * 1000;
    const isAnyRunning = Boolean(
      latestSnapshot?.activeConversation?.isRunning ||
        (latestSnapshot?.runningConversations && latestSnapshot.runningConversations.length > 0)
    );
    if (isAnyRunning) {
      return Math.max(1500, Math.min(baseMs, 2500));
    }
    if (!vscode.window.state.focused) {
      return Math.max(baseMs, 15_000);
    }
    return baseMs;
  }

  function scheduleNextPoll(overrideMs?: number): void {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    if (disposed || !config.enabled) {
      return;
    }
    const delay = overrideMs !== undefined ? overrideMs : computeNextDelayMs();
    pollTimer = setTimeout(() => {
      pollTimer = null;
      void triggerPoll(false);
    }, delay);
  }

  async function triggerPoll(force: boolean): Promise<void> {
    if (disposed || !config.enabled) {
      return;
    }
    const seq = ++latestPollSeq;
    try {
      const snap = await client.poll({
        workspacePaths: getWorkspacePaths(),
        pinnedCascadeId,
        force,
        language: config.resolvedLocale,
      });
      if (disposed || seq !== latestPollSeq) {
        return;
      }
      latestSnapshot = snap;
      latestError = null;
      consecutiveFailures = 0;
    } catch (err) {
      if (disposed || seq !== latestPollSeq) {
        return;
      }
      consecutiveFailures += 1;
      latestError = err instanceof Error ? err.message : String(err);
      output.appendLine(`[poll error] ${latestError}`);
    }
    if (disposed || seq !== latestPollSeq) {
      return;
    }
    renderUi();
    scheduleNextPoll();
  }

  // Initial paint & immediate first poll
  renderUi();
  void triggerPoll(false);

  context.subscriptions.push({
    dispose: () => {
      disposed = true;
      latestPollSeq += 1;
      if (pollTimer) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
      statusBarItem?.dispose();
      statusBarItem = null;
    },
  });

  // Theme, Config, Window Focus, and Workspace Folder listeners
  context.subscriptions.push(
    vscode.window.onDidChangeActiveColorTheme(() => {
      renderUi();
    }),
    vscode.workspace.onDidChangeConfiguration((ev) => {
      if (!ev.affectsConfiguration('antigravityStatusBar')) {
        return;
      }
      const wasEnabled = config.enabled;
      const prevLocale = config.resolvedLocale;
      config = readExtensionConfig();
      renderUi();
      if (config.enabled && !wasEnabled) {
        void triggerPoll(true);
      } else if (config.enabled && prevLocale !== config.resolvedLocale) {
        void triggerPoll(false);
      } else if (config.enabled) {
        scheduleNextPoll();
      }
    }),
    vscode.window.onDidChangeWindowState((st) => {
      if (st.focused && config.enabled) {
        scheduleNextPoll(150);
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      if (config.enabled && !pinnedCascadeId) {
        void triggerPoll(false);
      }
    })
  );

  // Command 1: Force Refresh
  context.subscriptions.push(
    vscode.commands.registerCommand('antigravity-status-bar.refresh', async () => {
      const isZh = config.resolvedLocale === 'zh-CN';
      if (!config.enabled) {
        vscode.window.setStatusBarMessage(
          isZh
            ? '$(info) Antigravity 状态栏已禁用，请在设置中启用'
            : '$(info) Antigravity Status Bar is disabled in settings',
          3000
        );
        return;
      }
      if (statusBarItem) {
        // Swap only the leading codicon in-place so the capsule keeps its exact width
        // and the open hover card does not jump or flash while refreshing.
        const currentText = renderedState.text || statusBarItem.text || '';
        const nextRefreshText =
          latestSnapshot && /^\$\([^)]+\)/.test(currentText)
            ? currentText.replace(/^\$\([^)]+\)/, '$(sync~spin)')
            : `$(sync~spin) ${isZh ? '正在刷新用量…' : 'Refreshing usage…'}`;
        if (renderedState.text !== nextRefreshText) {
          statusBarItem.text = nextRefreshText;
          renderedState.text = nextRefreshText;
        }
      }
      await triggerPoll(true);
    })
  );

  // Command 2: Select / Pin Session
  context.subscriptions.push(
    vscode.commands.registerCommand('antigravity-status-bar.selectSession', async () => {
      const isZh = config.resolvedLocale === 'zh-CN';
      if (!latestSnapshot) {
        await triggerPoll(false);
      }
      const list = latestSnapshot?.conversations || [];

      interface SessionPickItem extends vscode.QuickPickItem {
        cascadeId: string;
      }

      const items: SessionPickItem[] = [
        {
          label: `$(sparkle) ${isZh ? '自动跟随当前工作区 / 活跃会话' : 'Auto-follow Current Workspace / Active Session'}`,
          description: !pinnedCascadeId
            ? isZh
              ? '当前生效'
              : 'Active'
            : latestSnapshot?.pinnedSessionMissing
              ? isZh
                ? '锁定已失效，当前自动回退'
                : 'Pin missing — Active fallback'
              : '',
          detail: isZh
            ? '优先匹配当前 VS Code 打开文件夹下的运行中或最新对话'
            : 'Automatically tracks running or newest conversation in this workspace folder',
          cascadeId: '',
        },
      ];

      const pinnedLower = pinnedCascadeId.toLowerCase();
      for (const c of list) {
        const isPinned = Boolean(pinnedLower && pinnedLower === c.cascadeId.toLowerCase());
        const icon = c.isRunning ? '$(sync~spin)' : isPinned ? '$(pinned)' : '$(comment-discussion)';
        const title = c.title || c.cascadeId.slice(0, 8);
        const detailParts: string[] = [];
        if (c.workspaceName) {
          detailParts.push(`📁 ${c.workspaceName}`);
        }
        if (c.modelShort) {
          detailParts.push(c.modelShort);
        }
        if (c.contextUsedPct !== null) {
          detailParts.push(`${isZh ? '上下文' : 'Ctx'} ${formatPct1(c.contextUsedPct)}`);
        }
        if (c.sessionCostUsd !== null) {
          detailParts.push(formatCompactCost(c.sessionCostUsd));
        }
        detailParts.push(`${c.stepCount} ${isZh ? '步' : 'steps'}`);

        items.push({
          label: `${icon} ${title}`,
          description: isPinned
            ? isZh
              ? '📌 已锁定'
              : '📌 Pinned'
            : c.isRunning
              ? isZh
                ? '运行中'
                : 'Running'
              : '',
          detail: detailParts.join(' · '),
          cascadeId: c.cascadeId,
        });
      }

      const picked = await vscode.window.showQuickPick(items, {
        title: isZh ? 'Antigravity：选择要监控的会话' : 'Antigravity: Select Monitored Session',
        placeHolder: isZh ? '搜索会话标题或工作区名…' : 'Search by conversation title or workspace…',
        matchOnDetail: true,
        matchOnDescription: true,
      });

      if (!picked) {
        return;
      }
      pinnedCascadeId = picked.cascadeId;
      await context.workspaceState.update(PINNED_SESSION_STATE_KEY, pinnedCascadeId);
      await triggerPoll(false);
    })
  );

  // Command 3: Configure Capsule Slots
  context.subscriptions.push(
    vscode.commands.registerCommand('antigravity-status-bar.configureSlots', async () => {
      const isZh = config.resolvedLocale === 'zh-CN';
      interface PresetItem extends vscode.QuickPickItem {
        slots?: SlotKey[];
        custom?: boolean;
      }

      const presets: PresetItem[] = [
        {
          label: `$(star-full) ${isZh ? '推荐均衡（默认 4 项）' : 'Balanced Default (4 slots)'}`,
          description: 'tps · ttft · context · quota_auto',
          slots: ['tps', 'ttft', 'context', 'quota_auto'],
        },
        {
          label: `$(zap) ${isZh ? '极简核心（3 项）' : 'Compact Core (3 slots)'}`,
          description: 'tps · ttft · context',
          slots: ['tps', 'ttft', 'context'],
        },
        {
          label: `$(dashboard) ${isZh ? '完整监控（6 项）' : 'Full Telemetry (6 slots)'}`,
          description: 'tps · ttft · cache_hit · session_cost · context · quota_auto',
          slots: ['tps', 'ttft', 'cache_hit', 'session_cost', 'context', 'quota_auto'],
        },
        {
          label: `$(sliders) ${isZh ? '自由多选指标槽位 (1~6 项)…' : 'Custom Multi-Select Slots (1~6)…'}`,
          description: isZh ? `当前：${config.slots.join(' · ')}` : `Current: ${config.slots.join(' · ')}`,
          custom: true,
        },
      ];

      const chosenPreset = await vscode.window.showQuickPick(presets, {
        title: isZh ? 'Antigravity：配置底部胶囊指标槽位' : 'Antigravity: Configure Capsule Slots',
      });
      if (!chosenPreset) {
        return;
      }

      let nextSlots: SlotKey[] | undefined = chosenPreset.slots;
      if (chosenPreset.custom) {
        const curSet = new Set<SlotKey>(config.slots);
        // Put currently active slots first in their existing order
        const orderedAll: SlotKey[] = [
          ...config.slots,
          ...ALL_SLOT_KEYS.filter((k) => !curSet.has(k)),
        ];
        const multiItems = orderedAll.map((key) => ({
          label: getSlotHumanLabel(key, config.resolvedLocale),
          description: key,
          picked: curSet.has(key),
          slotKey: key,
        }));
        const selected = await vscode.window.showQuickPick(multiItems, {
          canPickMany: true,
          title: isZh ? '勾选要在底部胶囊展示的指标（最多 6 项）' : 'Select up to 6 metrics for the capsule',
        });
        if (!selected || selected.length === 0) {
          return;
        }
        if (selected.length > 6) {
          vscode.window.setStatusBarMessage(
            isZh
              ? '$(info) 最多支持 6 个槽位，已保留前 6 项'
              : '$(info) Up to 6 slots supported; kept the first 6',
            3000
          );
        }
        nextSlots = selected.slice(0, 6).map((s) => s.slotKey);
      }

      if (nextSlots && nextSlots.length > 0) {
        const wsCfg = vscode.workspace.getConfiguration('antigravityStatusBar');
        await wsCfg.update('slots', nextSlots, resolveConfigTarget(wsCfg, 'slots'));
      }
    })
  );

  // Command 4: Toggle Quota Remaining / Used
  context.subscriptions.push(
    vscode.commands.registerCommand('antigravity-status-bar.toggleQuotaMode', async () => {
      const nextMode: QuotaDisplayMode =
        config.quotaDisplayMode === 'remaining' ? 'used' : 'remaining';
      const wsCfg = vscode.workspace.getConfiguration('antigravityStatusBar');
      await wsCfg.update(
        'quotaDisplayMode',
        nextMode,
        resolveConfigTarget(wsCfg, 'quotaDisplayMode')
      );
    })
  );

  // Command 5: Copy /compact
  context.subscriptions.push(
    vscode.commands.registerCommand('antigravity-status-bar.copyCompact', async () => {
      const isZh = config.resolvedLocale === 'zh-CN';
      await vscode.env.clipboard.writeText('/compact');
      vscode.window.setStatusBarMessage(
        isZh ? '$(check) 已复制 /compact 到剪贴板' : '$(check) Copied /compact to clipboard',
        2500
      );
    })
  );

  // Command 6: Open Settings
  context.subscriptions.push(
    vscode.commands.registerCommand('antigravity-status-bar.openSettings', async () => {
      await vscode.commands.executeCommand(
        'workbench.action.openSettings',
        'antigravityStatusBar'
      );
    })
  );

  // Command 7: Quick Menu (Default Capsule Click Action)
  context.subscriptions.push(
    vscode.commands.registerCommand('antigravity-status-bar.quickMenu', async () => {
      const isZh = config.resolvedLocale === 'zh-CN';
      const ac = latestSnapshot?.activeConversation;
      const curSessionLabel = pinnedCascadeId
        ? latestSnapshot?.pinnedSessionMissing
          ? `${isZh ? '锁定会话已失效（自动跟随）' : 'Pinned missing (Auto)'}: ${ac?.title || pinnedCascadeId.slice(0, 8)}`
          : `${isZh ? '已锁定' : 'Pinned'}: ${ac?.title || pinnedCascadeId.slice(0, 8)}`
        : `${isZh ? '自动跟随' : 'Auto'}${ac?.title ? `: ${ac.title}` : ''}`;

      interface ActionItem extends vscode.QuickPickItem {
        run: () => Promise<void>;
      }

      const menuItems: ActionItem[] = [
        {
          label: `$(refresh) ${isZh ? '立即刷新实时用量与配额' : 'Force Refresh Usage & Quotas'}`,
          description: latestSnapshot?.lsConnected
            ? `LS ${latestSnapshot.lsAddress}`
            : isZh
              ? '离线账本模式'
              : 'Offline Ledger',
          run: async () => {
            await vscode.commands.executeCommand('antigravity-status-bar.refresh');
          },
        },
        {
          label: `$(list-selection) ${isZh ? '切换 / 锁定监控会话…' : 'Switch / Pin Monitored Session…'}`,
          description: curSessionLabel,
          run: async () => {
            await vscode.commands.executeCommand('antigravity-status-bar.selectSession');
          },
        },
        {
          label: `$(sliders) ${isZh ? '自定义胶囊指标槽位…' : 'Configure Capsule Metric Slots…'}`,
          description: config.slots.join(' · '),
          run: async () => {
            await vscode.commands.executeCommand('antigravity-status-bar.configureSlots');
          },
        },
        {
          label: `$(graph) ${isZh ? '迷你进度条' : 'Mini Progress Bars'}`,
          description: config.showMiniBars
            ? isZh
              ? '当前：已开启 → 点击关闭'
              : 'Current: On → Turn Off'
            : isZh
              ? '当前：已关闭 → 点击开启'
              : 'Current: Off → Turn On',
          run: async () => {
            const wsCfg = vscode.workspace.getConfiguration('antigravityStatusBar');
            await wsCfg.update(
              'showMiniBars',
              !config.showMiniBars,
              resolveConfigTarget(wsCfg, 'showMiniBars')
            );
          },
        },
        {
          label: `$(pie-chart) ${isZh ? '切换配额百分比模式' : 'Toggle Quota Display Mode'}`,
          description:
            config.quotaDisplayMode === 'remaining'
              ? isZh
                ? '当前：显示剩余 % → 切换为已用 %'
                : 'Current: Remaining % → Switch to Used %'
              : isZh
                ? '当前：显示已用 % → 切换为剩余 %'
                : 'Current: Used % → Switch to Remaining %',
          run: async () => {
            await vscode.commands.executeCommand('antigravity-status-bar.toggleQuotaMode');
          },
        },
        {
          label: `$(clippy) ${isZh ? '复制 /compact 压缩指令' : 'Copy /compact Command'}`,
          run: async () => {
            await vscode.commands.executeCommand('antigravity-status-bar.copyCompact');
          },
        },
        {
          label: `$(gear) ${isZh ? '打开状态栏扩展设置' : 'Open Extension Settings'}`,
          run: async () => {
            await vscode.commands.executeCommand('antigravity-status-bar.openSettings');
          },
        },
      ];

      const picked = await vscode.window.showQuickPick(menuItems, {
        title: isZh ? 'Antigravity 状态栏控制菜单' : 'Antigravity Status Bar Menu',
      });
      if (picked) {
        await picked.run();
      }
    })
  );
}

export function deactivate(): void {
  activeClient?.dispose();
  activeClient = null;
}
