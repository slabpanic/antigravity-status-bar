import {
  buildUnicodeMiniBar,
  convertQuotaPctForMode,
  formatCompactCost,
  formatCompactTokens,
  formatCompactTtft,
  formatCountdownSec,
  formatPct1,
  formatSpeed,
  pickRingGlyph,
  resolveDisplayContext,
} from './formatters';
import { ExtensionConfig, SlotKey, StatusTelemetrySnapshot } from './types';

export type CapsuleSeverity = 'normal' | 'warning' | 'error';

export interface RenderedCapsule {
  text: string;
  severity: CapsuleSeverity;
  ariaLabel: string;
}

function renderSingleCapsuleSlot(
  slot: SlotKey,
  snapshot: StatusTelemetrySnapshot,
  config: ExtensionConfig
): string | null {
  const isZh = config.resolvedLocale === 'zh-CN';
  const ac = snapshot.activeConversation;

  switch (slot) {
    case 'tps': {
      const val = ac?.latestTokPerSec ?? ac?.lastKnownTokPerSec ?? null;
      return formatSpeed(val, 't/s');
    }
    case 'stream_tps': {
      const val = ac?.latestStreamTokPerSec ?? null;
      return `⚡${formatSpeed(val, 't/s')}`;
    }
    case 'avg_tps': {
      const val = ac?.avgTokPerSec ?? null;
      return `x̄ ${formatSpeed(val, 't/s')}`;
    }
    case 'ttft': {
      const val = ac?.latestTtftSec ?? ac?.lastKnownTtftSec ?? null;
      return formatCompactTtft(val);
    }
    case 'context': {
      const { context, isSubagent } = resolveDisplayContext(ac, config.contextAgentMode);
      const rawPct = context ? context.usedPct : null;
      if (rawPct === null || !Number.isFinite(rawPct)) {
        return '○--%';
      }
      const pctInt = Math.round(Math.max(0, Math.min(100, rawPct)));
      const subTag = isSubagent ? (isZh ? '子' : 'S') : '';
      if (config.showMiniBars) {
        return `${pickRingGlyph(pctInt)}${subTag} ${buildUnicodeMiniBar(pctInt, 5)} ${pctInt}%`;
      }
      return `${pickRingGlyph(pctInt)}${subTag}${pctInt}%`;
    }
    case 'quota_auto':
    case 'gemini_5h':
    case 'gemini_weekly':
    case 'argon_weekly':
    case 'claude_5h':
    case 'claude_weekly': {
      const remPct = snapshot.slotQuotas?.[slot] ?? null;
      const hasOfficial = Boolean(snapshot.quotas?.meta?.hasOfficialData);
      // Auto-hide unentitled specific quota slots (e.g. Argon on Ultra, Claude without entitlement)
      if (remPct === null && hasOfficial && slot !== 'quota_auto') {
        return null;
      }
      const displayPct = convertQuotaPctForMode(remPct, config.quotaDisplayMode);
      const label = (() => {
        if (slot === 'gemini_5h') {
          return 'G5h';
        }
        if (slot === 'gemini_weekly') {
          return isZh ? 'G周' : 'GWk';
        }
        if (slot === 'argon_weekly') {
          return isZh ? 'A周' : 'AWk';
        }
        if (slot === 'claude_5h') {
          return 'C5h';
        }
        if (slot === 'claude_weekly') {
          return isZh ? 'C周' : 'CWk';
        }
        return 'Q';
      })();

      if (displayPct === null) {
        return `${label} --%`;
      }
      const pctInt = Math.round(displayPct);
      if (config.showMiniBars) {
        return `${label} ${buildUnicodeMiniBar(pctInt, 5)} ${pctInt}%`;
      }
      return `${label} ${pctInt}%`;
    }
    case 'cost': {
      return formatCompactCost(ac?.latestStepCostUsd ?? null);
    }
    case 'session_cost': {
      return formatCompactCost(ac?.sessionCostUsd ?? null);
    }
    case 'cache_hit': {
      const val = ac?.latestCacheHitPct ?? ac?.sessionCacheHitPct ?? null;
      return `⚡${formatPct1(val)}`;
    }
    case 'cache_ttl': {
      const pc = snapshot.promptCacheEval;
      if (!pc || pc.state === 'disabled' || pc.state === 'idle' || !pc.ttlSec) {
        return '⏳--';
      }
      if (pc.state === 'expired' || Number(pc.remainingSec || 0) <= 0) {
        return isZh ? '缓存已冷' : 'Cache Cold';
      }
      return `⏳ ${formatCountdownSec(pc.remainingSec)}`;
    }
    case 'session_tokens': {
      const tok = ac?.totalTokens ?? 0;
      return formatCompactTokens(tok);
    }
    default:
      return null;
  }
}

export function renderCapsuleStatusBar(
  snapshot: StatusTelemetrySnapshot | null,
  config: ExtensionConfig,
  state: { loading?: boolean; error?: string | null } = {}
): RenderedCapsule {
  const isZh = config.resolvedLocale === 'zh-CN';

  if (!snapshot) {
    if (state.error) {
      return {
        text: `$(warning) Antigravity ${isZh ? '未就绪' : 'Offline'}`,
        severity: 'warning',
        ariaLabel: isZh
          ? `Antigravity 状态栏：${state.error}`
          : `Antigravity Status Bar: ${state.error}`,
      };
    }
    return {
      text: `$(sync~spin) Antigravity ${isZh ? '连接中…' : 'Connecting…'}`,
      severity: 'normal',
      ariaLabel: isZh ? 'Antigravity 状态栏加载中' : 'Antigravity Status Bar loading',
    };
  }

  const ac = snapshot.activeConversation;
  const runningList = snapshot.runningConversations || [];
  const runningRoots = runningList.length;
  const runningSubs = runningList.reduce((acc, r) => acc + Number(r.runningSubagentCount || 0), 0);
  const isAnyRunning = Boolean(ac?.isRunning || runningRoots > 0 || runningSubs > 0);
  const waitingApproval = Boolean(
    ac?.liveActivity?.waitingApproval ||
      runningList.some((r) => r.mainActivity?.waitingApproval)
  );
  const cacheAlert = Boolean(snapshot.promptCacheEval?.shouldAlert);

  // Build left status icon & concurrency badge
  let leadIcon = snapshot.lsConnected ? '$(pulse)' : '$(history)';
  let badgeSuffix = '';
  if (waitingApproval) {
    leadIcon = '$(bell-dot)';
  } else if (isAnyRunning && config.showRunningBadge) {
    leadIcon = '$(sync~spin)';
    if (runningRoots > 1 || runningSubs > 0) {
      badgeSuffix = runningSubs > 0 ? ` ${Math.max(1, runningRoots)}+${runningSubs}` : ` ${runningRoots}`;
    }
  } else if (cacheAlert) {
    leadIcon = '$(flame)';
  } else if (snapshot.pinnedCascadeId) {
    leadIcon = '$(pinned)';
  }

  const slots = config.slots.length > 0 ? config.slots : (['tps', 'ttft', 'context', 'quota_auto'] as SlotKey[]);
  const renderedSlots: string[] = [];
  for (const slot of slots) {
    const piece = renderSingleCapsuleSlot(slot, snapshot, config);
    if (piece) {
      renderedSlots.push(piece);
    }
  }

  if (config.showModelInCapsule && ac?.activeModelShort) {
    renderedSlots.push(ac.activeModelShort);
  }

  const bodyText = renderedSlots.length > 0 ? renderedSlots.join(' │ ') : 'Antigravity';
  const text = `${leadIcon}${badgeSuffix} ${bodyText}`;

  // Determine status bar severity highlight
  const { context } = resolveDisplayContext(ac, config.contextAgentMode);
  const ctxPct = Number(context?.usedPct || 0);
  const tightestRem = snapshot.slotQuotas?.quota_auto;
  let severity: CapsuleSeverity = 'normal';

  if (
    (typeof tightestRem === 'number' && tightestRem <= 8) ||
    ctxPct >= 92 ||
    snapshot.topAnomaly?.severity === 'danger'
  ) {
    severity = 'error';
  } else if (
    waitingApproval ||
    cacheAlert ||
    (typeof tightestRem === 'number' && tightestRem <= 20) ||
    ctxPct >= 82 ||
    snapshot.topAnomaly?.severity === 'warn'
  ) {
    severity = 'warning';
  }

  return {
    text,
    severity,
    ariaLabel: isZh
      ? `Antigravity：${renderedSlots.join('，')}`
      : `Antigravity: ${renderedSlots.join(', ')}`,
  };
}
