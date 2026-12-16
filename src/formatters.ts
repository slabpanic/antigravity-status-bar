import {
  ActiveConversationSnapshot,
  AgentSummary,
  ContextAgentMode,
  ContextBreakdown,
  QuotaDisplayMode,
  QuotaResetTimeFormat,
  ResolvedLocale,
  SlotKey,
} from './types';

export const ALL_SLOT_KEYS: readonly SlotKey[] = Object.freeze([
  'tps',
  'stream_tps',
  'avg_tps',
  'ttft',
  'context',
  'quota_auto',
  'gemini_5h',
  'gemini_weekly',
  'argon_weekly',
  'claude_5h',
  'claude_weekly',
  'cost',
  'session_cost',
  'cache_hit',
  'cache_ttl',
  'session_tokens',
]);

export function resolveEffectiveLocale(
  configured: string | undefined,
  vscodeLang: string | undefined
): ResolvedLocale {
  const raw = String(configured || 'auto').trim().toLowerCase();
  if (raw.startsWith('zh')) {
    return 'zh-CN';
  }
  if (raw.startsWith('en')) {
    return 'en-US';
  }
  const host = String(vscodeLang || 'en').trim().toLowerCase();
  return host.startsWith('zh') ? 'zh-CN' : 'en-US';
}

export function formatCompactTokens(num: number | null | undefined): string {
  const n = Number(num || 0);
  if (!Number.isFinite(n) || n <= 0) {
    return '0';
  }
  if (n >= 999_950_000) {
    return `${(n / 1_000_000_000).toFixed(2)}B`;
  }
  if (n >= 999_950) {
    return `${(n / 1_000_000).toFixed(1)}M`;
  }
  if (n >= 1_000) {
    return `${(n / 1_000).toFixed(1)}k`;
  }
  return String(Math.round(n));
}

export function formatCompactCost(costUsd: number | null | undefined): string {
  if (costUsd === null || costUsd === undefined || !Number.isFinite(Number(costUsd))) {
    return '--';
  }
  const val = Math.max(0, Number(costUsd));
  if (val === 0) {
    return '$0.00';
  }
  if (val < 0.001) {
    return '<$0.001';
  }
  if (val < 0.9995) {
    return `$${val.toFixed(3)}`;
  }
  if (val < 99.995) {
    return `$${val.toFixed(2)}`;
  }
  return `$${Math.round(val)}`;
}

export function formatCompactTtft(ttftSec: number | null | undefined): string {
  if (ttftSec === null || ttftSec === undefined || !Number.isFinite(Number(ttftSec)) || Number(ttftSec) < 0) {
    return '--s';
  }
  const val = Number(ttftSec);
  if (val < 0.995) {
    return `${val.toFixed(2)}s`;
  }
  if (val < 99.95) {
    return `${val.toFixed(1)}s`;
  }
  return `${Math.round(val)}s`;
}

export function formatSpeed(tps: number | null | undefined, unit = 't/s'): string {
  if (tps === null || tps === undefined || !Number.isFinite(Number(tps)) || Number(tps) <= 0) {
    return unit ? `-- ${unit}` : '--';
  }
  const val = Number(tps);
  const numStr = val >= 100 ? String(Math.round(val)) : val.toFixed(1);
  return unit ? `${numStr} ${unit}` : numStr;
}

/**
 * Truncates text by approximate visual display width (CJK / wide glyphs count as 2 units,
 * ASCII / narrow glyphs count as 1 unit) to prevent SVG card label overflow.
 */
export function truncateDisplayWidth(text: string, maxUnits: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (maxUnits <= 0 || !clean) {
    return '';
  }
  const chars = Array.from(clean);
  const widths = chars.map((ch) => {
    const cp = ch.codePointAt(0) ?? 0;
    if (
      cp > 0xffff ||
      (cp >= 0x1100 && cp <= 0x11ff) ||
      (cp >= 0x2e80 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7af) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6)
    ) {
      return 2;
    }
    return 1;
  });
  const totalWidth = widths.reduce((sum, w) => sum + w, 0);
  if (totalWidth <= maxUnits) {
    return clean;
  }
  const budget = Math.max(1, maxUnits - 1);
  let used = 0;
  let out = '';
  for (let i = 0; i < chars.length; i += 1) {
    if (used + widths[i] > budget) {
      break;
    }
    out += chars[i];
    used += widths[i];
  }
  return `${out.trimEnd()}…`;
}

export function formatPct1(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return '--%';
  }
  const clamped = Math.max(0, Math.min(100, Number(value)));
  const rounded = Math.round(clamped * 10) / 10;
  if (Math.abs(rounded) < 1e-9) {
    return '0%';
  }
  if (Math.abs(rounded - 100) < 1e-9) {
    return '100%';
  }
  return `${rounded.toFixed(1)}%`;
}

export function formatCountdownSec(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(Number(seconds))) {
    return '--';
  }
  const s = Math.max(0, Math.floor(Number(seconds)));
  if (s <= 0) {
    return '0s';
  }
  const mins = Math.floor(s / 60);
  const remSec = s % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMin = mins % 60;
    return `${hrs}h${remMin > 0 ? `${remMin}m` : ''}`;
  }
  if (mins > 0) {
    return `${mins}m${String(remSec).padStart(2, '0')}s`;
  }
  return `${remSec}s`;
}

/**
 * Coarsely formats remaining prompt-cache TTL for hover cards so second-by-second
 * ticks do not rewrite embedded SVG data URIs and trigger hover flicker.
 */
export function formatHoverCacheTtl(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(Number(seconds))) {
    return '--';
  }
  const s = Math.max(0, Math.floor(Number(seconds)));
  if (s <= 0) {
    return '0s';
  }
  if (s < 60) {
    const bucket = Math.min(60, Math.ceil(s / 15) * 15);
    return bucket >= 60 ? '<1m' : `~${bucket}s`;
  }
  const mins = Math.ceil(s / 60);
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMin = mins % 60;
    return `~${hrs}h${remMin > 0 ? `${remMin}m` : ''}`;
  }
  return `~${mins}m`;
}

export function formatQuotaResetTime(
  isoString: string | null | undefined,
  mode: QuotaResetTimeFormat,
  locale: ResolvedLocale,
  nowMs = Date.now()
): string {
  if (!isoString) {
    return '';
  }
  const targetMs = Date.parse(isoString);
  if (!Number.isFinite(targetMs) || targetMs <= 86_400_000) {
    return '';
  }
  const isZh = locale === 'zh-CN';
  if (mode === 'exact') {
    const d = new Date(targetMs);
    const now = new Date(nowMs);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (sameDay) {
      return isZh ? `${hh}:${mm} 重置` : `Resets ${hh}:${mm}`;
    }
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return isZh ? `${mon}/${day} ${hh}:${mm}` : `${mon}/${day} ${hh}:${mm}`;
  }

  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return isZh ? '即将重置' : 'Resetting';
  }
  const totalMin = Math.ceil(diffMs / 60_000);
  if (totalMin < 60) {
    return isZh ? `${totalMin}分钟后` : `in ${totalMin}m`;
  }
  const totalHours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalHours < 24) {
    return isZh
      ? `${totalHours}h${remMin > 0 ? ` ${remMin}m` : ''}后`
      : `in ${totalHours}h${remMin > 0 ? ` ${remMin}m` : ''}`;
  }
  const days = Math.floor(totalHours / 24);
  const remHrs = totalHours % 24;
  return isZh
    ? `${days}天${remHrs > 0 ? ` ${remHrs}h` : ''}后`
    : `in ${days}d${remHrs > 0 ? ` ${remHrs}h` : ''}`;
}

const RING_GLYPHS = ['○', '◔', '◑', '◕', '●'] as const;
const BAR_PARTIALS = [' ', '▏', '▎', '▍', '▌', '▋', '▊', '▉', '█'] as const;

export function pickRingGlyph(pct: number): string {
  const clamped = Math.max(0, Math.min(100, pct));
  if (clamped < 12) {
    return RING_GLYPHS[0];
  }
  if (clamped < 38) {
    return RING_GLYPHS[1];
  }
  if (clamped < 63) {
    return RING_GLYPHS[2];
  }
  if (clamped < 88) {
    return RING_GLYPHS[3];
  }
  return RING_GLYPHS[4];
}

export function buildUnicodeMiniBar(pct: number, cells = 5): string {
  const clamped = Math.max(0, Math.min(100, pct));
  const eighths = Math.round((clamped / 100) * cells * 8);
  const full = Math.floor(eighths / 8);
  const rem = eighths % 8;
  const filled = '█'.repeat(Math.min(cells, full)) + (full < cells && rem > 0 ? BAR_PARTIALS[rem] : '');
  const emptyLen = Math.max(0, cells - full - (rem > 0 ? 1 : 0));
  return `${filled}${'░'.repeat(emptyLen)}`;
}

export function resolveDisplayContext(
  ac: ActiveConversationSnapshot | null | undefined,
  mode: ContextAgentMode
): { context: ContextBreakdown | null; agentLabel: string; isSubagent: boolean } {
  if (!ac) {
    return { context: null, agentLabel: '', isSubagent: false };
  }
  const agents = Array.isArray(ac.agents) ? ac.agents : [];
  if (mode === 'auto' && agents.length > 1) {
    const runningSub = agents.find((a) => !a.isMain && a.isRunning && a.context && a.context.totalTokens > 0);
    if (runningSub) {
      return {
        context: runningSub.context,
        agentLabel: runningSub.shortLabel || runningSub.role || 'Subagent',
        isSubagent: true,
      };
    }
  }
  const mainAgent: AgentSummary | undefined = agents.find((a) => a.isMain);
  return {
    context: ac.context || mainAgent?.context || null,
    agentLabel: mainAgent?.shortLabel || '',
    isSubagent: false,
  };
}

export function convertQuotaPctForMode(
  remainingPct: number | null | undefined,
  mode: QuotaDisplayMode
): number | null {
  if (remainingPct === null || remainingPct === undefined || !Number.isFinite(Number(remainingPct))) {
    return null;
  }
  const rem = Math.max(0, Math.min(100, Number(remainingPct)));
  return mode === 'used' ? +(100 - rem).toFixed(1) : +rem.toFixed(1);
}

export function getSlotHumanLabel(slot: SlotKey, locale: ResolvedLocale): string {
  const zh: Record<SlotKey, string> = {
    tps: '单步输出速度 (tok/s)',
    stream_tps: '流式生成速度 (stream tok/s)',
    avg_tps: '会话平均速度 (avg tok/s)',
    ttft: '首字延迟 (TTFT)',
    context: '上下文窗口占比 (Context %)',
    quota_auto: '最紧缺配额池 (Auto Quota %)',
    gemini_5h: 'Gemini 5 小时配额',
    gemini_weekly: 'Gemini 每周配额',
    argon_weekly: 'Argon 每周配额',
    claude_5h: 'Claude & GPT 5 小时配额',
    claude_weekly: 'Claude & GPT 每周配额',
    cost: '最新单步估算费用 ($)',
    session_cost: '当前会话累计费用 ($)',
    cache_hit: '上下文缓存命中率 (%)',
    cache_ttl: '主会话缓存剩余寿命 (TTL)',
    session_tokens: '当前会话总 Token 数',
  };
  const en: Record<SlotKey, string> = {
    tps: 'Step Output Speed (tok/s)',
    stream_tps: 'Streaming Speed (stream tok/s)',
    avg_tps: 'Session Mean Speed (avg tok/s)',
    ttft: 'Time to First Token (TTFT)',
    context: 'Context Window Usage (%)',
    quota_auto: 'Tightest Quota Pool (Auto %)',
    gemini_5h: 'Gemini 5-Hour Quota',
    gemini_weekly: 'Gemini Weekly Quota',
    argon_weekly: 'Argon Weekly Quota',
    claude_5h: 'Claude & GPT 5-Hour Quota',
    claude_weekly: 'Claude & GPT Weekly Quota',
    cost: 'Latest Step Cost ($)',
    session_cost: 'Session Cumulative Cost ($)',
    cache_hit: 'Prompt Cache Hit Rate (%)',
    cache_ttl: 'Prompt Cache Remaining TTL',
    session_tokens: 'Session Total Tokens',
  };
  return locale === 'zh-CN' ? zh[slot] : en[slot];
}
