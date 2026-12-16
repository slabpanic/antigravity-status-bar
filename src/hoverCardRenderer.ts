import {
  convertQuotaPctForMode,
  formatCompactCost,
  formatCompactTokens,
  formatCompactTtft,
  formatHoverCacheTtl,
  formatPct1,
  formatQuotaResetTime,
  formatSpeed,
  resolveDisplayContext,
  truncateDisplayWidth,
} from './formatters';
import {
  ContextBreakdown,
  ExtensionConfig,
  HoverModuleKey,
  QuotaPoolItem,
  ResolvedLocale,
  SparklineStep,
  StatusTelemetrySnapshot,
} from './types';

export interface SvgThemePalette {
  isDark: boolean;
  canvasBg: string;
  cardBg: string;
  cardBorder: string;
  trackBg: string;
  divider: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  blue: string;
  emerald: string;
  amber: string;
  danger: string;
  violet: string;
  cyan: string;
  indigo: string;
  teal: string;
  pink: string;
  slate: string;
}

const DARK_PALETTE: SvgThemePalette = Object.freeze({
  isDark: true,
  canvasBg: 'transparent',
  cardBg: '#1b1f27',
  cardBorder: '#2d333f',
  trackBg: '#2a303c',
  divider: '#282e3a',
  textPrimary: '#e6edf3',
  textSecondary: '#9da7b3',
  textMuted: '#6e7785',
  blue: '#3b82f6',
  emerald: '#10b981',
  amber: '#f59e0b',
  danger: '#ef4444',
  violet: '#8b5cf6',
  cyan: '#06b6d4',
  indigo: '#6366f1',
  teal: '#14b8a6',
  pink: '#ec4899',
  slate: '#64748b',
});

const LIGHT_PALETTE: SvgThemePalette = Object.freeze({
  isDark: false,
  canvasBg: 'transparent',
  cardBg: '#f6f8fa',
  cardBorder: '#d0d7de',
  trackBg: '#e6ebf1',
  divider: '#d8dee4',
  textPrimary: '#1f2328',
  textSecondary: '#57606a',
  textMuted: '#8c959f',
  blue: '#2563eb',
  emerald: '#059669',
  amber: '#d97706',
  danger: '#dc2626',
  violet: '#7c3aed',
  cyan: '#0891b2',
  indigo: '#4f46e5',
  teal: '#0d9488',
  pink: '#db2777',
  slate: '#64748b',
});

export function getSvgPalette(isDark: boolean): SvgThemePalette {
  return isDark ? DARK_PALETTE : LIGHT_PALETTE;
}

export function escapeXml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function escapeMarkdownInline(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_{}[\]()#+\-|!~])/g, '\\$1')
    .trim();
}

export function escapeMarkdownCodeSpan(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/`/g, "'")
    .trim();
}

function stageColor(tier: string | undefined, p: SvgThemePalette, fallback: string): string {
  switch (tier) {
    case 'good':
      return p.emerald;
    case 'info':
    case 'accent':
      return p.blue;
    case 'warn':
      return p.amber;
    case 'danger':
      return p.danger;
    case 'violet':
      return p.violet;
    default:
      return fallback;
  }
}

function buildSparklineSvg(
  values: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  strokeColor: string,
  gradId: string
): string {
  if (values.length < 2) {
    return '';
  }
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = maxVal - minVal || 1;
  const pts: Array<[number, number]> = values.map((v, idx) => {
    const px = x + (idx / (values.length - 1)) * w;
    const norm = (v - minVal) / span;
    const py = y + h - norm * (h - 3) - 1.5;
    return [+px.toFixed(1), +py.toFixed(1)];
  });
  const linePoints = pts.map(([px, py]) => `${px},${py}`).join(' ');
  const areaPoints = `${x.toFixed(1)},${(y + h).toFixed(1)} ${linePoints} ${(x + w).toFixed(1)},${(y + h).toFixed(1)}`;
  return [
    `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.28"/>`,
    `<stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.0"/>`,
    `</linearGradient></defs>`,
    `<polygon points="${areaPoints}" fill="url(#${gradId})"/>`,
    `<polyline points="${linePoints}" fill="none" stroke="${strokeColor}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`,
  ].join('');
}

interface ContextChannelEntry {
  key: string;
  label: string;
  tokens: number;
  color: string;
}

function extractContextChannels(
  ctx: ContextBreakdown,
  locale: ResolvedLocale,
  p: SvgThemePalette
): ContextChannelEntry[] {
  const isZh = locale === 'zh-CN';
  const defs: Array<{ key: keyof ContextBreakdown; zh: string; en: string; color: string }> = [
    { key: 'systemPromptTokens', zh: '系统提示', en: 'System Prompt', color: p.slate },
    { key: 'systemToolsTokens', zh: '系统工具', en: 'System Tools', color: p.indigo },
    { key: 'mcpToolsTokens', zh: 'MCP 工具', en: 'MCP Tools', color: p.cyan },
    { key: 'skillsTokens', zh: 'Skills', en: 'Skills', color: p.teal },
    { key: 'userRulesTokens', zh: '用户规则', en: 'User Rules', color: p.pink },
    { key: 'checkpointTokens', zh: '压缩摘要', en: 'Compaction', color: p.amber },
    { key: 'userInputTokens', zh: '用户消息', en: 'User Input', color: p.blue },
    { key: 'assistantTokens', zh: '模型回复', en: 'Assistant', color: p.violet },
    { key: 'toolResultsTokens', zh: '工具结果', en: 'Tool Results', color: p.emerald },
    { key: 'subagentTokens', zh: '子代理通知', en: 'Subagents', color: p.danger },
  ];

  const items: ContextChannelEntry[] = [];
  for (const d of defs) {
    const val = Number(ctx[d.key] || 0);
    if (Number.isFinite(val) && val > 0) {
      items.push({
        key: String(d.key),
        label: isZh ? d.zh : d.en,
        tokens: val,
        color: d.color,
      });
    }
  }
  return items;
}

export interface RenderedSvgCard {
  svg: string;
  dataUri: string;
  width: number;
  height: number;
}

export interface RenderedSvgModule extends RenderedSvgCard {
  key: 'metrics' | 'context' | 'quotas';
  alt: string;
}

interface SvgSectionContext {
  p: SvgThemePalette;
  locale: ResolvedLocale;
  isZh: boolean;
  padX: number;
  cardW: number;
  fontSans: string;
  fontMono: string;
  nextClipId: (prefix: string) => string;
}

const SVG_CARD_WIDTH = 416;
const SVG_PAD_X = 2;
const SVG_CARD_INNER_W = SVG_CARD_WIDTH - SVG_PAD_X * 2;
const SVG_FONT_SANS =
  "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif";
const SVG_FONT_MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

function wrapSvgCard(fragments: string[], height: number, width = SVG_CARD_WIDTH): RenderedSvgCard {
  const safeH = Math.ceil(height);
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${safeH}" viewBox="0 0 ${width} ${safeH}">`,
    ...fragments,
    '</svg>',
  ].join('');
  const dataUri = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
  return { svg, dataUri, width, height: safeH };
}

function renderMetricsSection(
  snapshot: StatusTelemetrySnapshot,
  ctx: SvgSectionContext,
  startY: number
): { fragments: string[]; height: number } | null {
  const ac = snapshot.activeConversation;
  if (!ac) {
    return null;
  }
  const { p, isZh, padX, cardW, fontSans, fontMono } = ctx;
  const fragments: string[] = [];
  const gap = 8;
  const cellW = (cardW - gap) / 2;
  const cellH = 58;

  const sparkSteps: SparklineStep[] = Array.isArray(ac.sparklineSteps)
    ? [...ac.sparklineSteps].reverse()
    : [];
  const tpsSeries = sparkSteps
    .map((s) => Number(s.tokPerSec || 0))
    .filter((v) => Number.isFinite(v) && v > 0);
  const ttftSeries = sparkSteps
    .map((s) => Number(s.ttftSec ?? -1))
    .filter((v) => Number.isFinite(v) && v >= 0);

  const tpsVal = ac.latestTokPerSec ?? ac.lastKnownTokPerSec ?? null;
  const tpsColor = stageColor(snapshot.stages?.speed, p, p.blue);
  const tpsSub = ac.latestStreamTokPerSec
    ? isZh
      ? `均 ${formatSpeed(ac.avgTokPerSec, '')} · 流 ${formatSpeed(ac.latestStreamTokPerSec, '')}`
      : `Avg ${formatSpeed(ac.avgTokPerSec, '')} · Strm ${formatSpeed(ac.latestStreamTokPerSec, '')}`
    : isZh
      ? `会话均速 ${formatSpeed(ac.avgTokPerSec)}`
      : `Session avg ${formatSpeed(ac.avgTokPerSec)}`;

  const ttftVal = ac.latestTtftSec ?? ac.lastKnownTtftSec ?? null;
  const ttftColor = stageColor(snapshot.stages?.ttft, p, p.cyan);
  const ttftSub = isZh
    ? `平均 ${formatCompactTtft(ac.avgTtftSec)} · 共 ${ac.stepCount} 步`
    : `Avg ${formatCompactTtft(ac.avgTtftSec)} · ${ac.stepCount} steps`;

  const sessCostText = formatCompactCost(ac.sessionCostUsd);
  const costSub = isZh
    ? `单步 ${formatCompactCost(ac.latestStepCostUsd)} · ${formatCompactTokens(ac.totalTokens)} tok`
    : `Step ${formatCompactCost(ac.latestStepCostUsd)} · ${formatCompactTokens(ac.totalTokens)} tok`;

  const cachePct = ac.latestCacheHitPct ?? ac.sessionCacheHitPct ?? null;
  const cacheColor = stageColor(snapshot.stages?.cache, p, p.emerald);
  const pc = snapshot.promptCacheEval;
  const cacheSub =
    pc && pc.state && pc.state !== 'disabled' && pc.state !== 'idle' && pc.ttlSec
      ? pc.state === 'expired' || Number(pc.remainingSec || 0) <= 0
        ? isZh
          ? `均值 ${formatPct1(ac.sessionCacheHitPct)} · 缓存已冷`
          : `Avg ${formatPct1(ac.sessionCacheHitPct)} · Cold`
        : isZh
          ? `均值 ${formatPct1(ac.sessionCacheHitPct)} · 剩 ${formatHoverCacheTtl(pc.remainingSec)}`
          : `Avg ${formatPct1(ac.sessionCacheHitPct)} · TTL ${formatHoverCacheTtl(pc.remainingSec)}`
      : isZh
        ? `会话平均命中 ${formatPct1(ac.sessionCacheHitPct)}`
        : `Session hit ${formatPct1(ac.sessionCacheHitPct)}`;

  const cards = [
    {
      col: 0,
      row: 0,
      title: isZh ? '输出速度' : 'OUTPUT SPEED',
      value: formatSpeed(tpsVal, 'tok/s'),
      valColor: tpsVal ? tpsColor : p.textPrimary,
      sub: tpsSub,
      spark: tpsSeries,
      sparkColor: tpsColor,
      gradId: 'agSpkTps',
    },
    {
      col: 1,
      row: 0,
      title: isZh ? '首字延迟 (TTFT)' : 'FIRST TOKEN (TTFT)',
      value: formatCompactTtft(ttftVal),
      valColor: ttftVal !== null ? ttftColor : p.textPrimary,
      sub: ttftSub,
      spark: ttftSeries,
      sparkColor: ttftColor,
      gradId: 'agSpkTtft',
    },
    {
      col: 0,
      row: 1,
      title: isZh ? '会话估算费用' : 'SESSION COST',
      value: sessCostText,
      valColor: p.textPrimary,
      sub: costSub,
      spark: [] as number[],
      sparkColor: p.blue,
      gradId: '',
    },
    {
      col: 1,
      row: 1,
      title: isZh ? '上下文缓存命中' : 'CACHE HIT RATE',
      value: formatPct1(cachePct),
      valColor: cachePct !== null ? cacheColor : p.textPrimary,
      sub: cacheSub,
      spark: [] as number[],
      sparkColor: cacheColor,
      gradId: '',
    },
  ];

  for (const c of cards) {
    const cx = padX + c.col * (cellW + gap);
    const cy = startY + c.row * (cellH + gap);
    const cardClipId = ctx.nextClipId('agCardClip');
    fragments.push(
      `<defs><clipPath id="${cardClipId}"><rect x="${cx + 4}" y="${cy}" width="${cellW - 8}" height="${cellH}"/></clipPath></defs>`,
      `<rect x="${cx}" y="${cy}" width="${cellW}" height="${cellH}" rx="7" fill="${p.cardBg}" stroke="${p.cardBorder}" stroke-width="1"/>`
    );
    if (c.spark.length >= 2) {
      fragments.push(
        buildSparklineSvg(c.spark, cx + cellW - 68, cy + 10, 58, 26, c.sparkColor, c.gradId)
      );
    }
    fragments.push(
      `<g clip-path="url(#${cardClipId})">`,
      `<text x="${cx + 10}" y="${cy + 16}" fill="${p.textMuted}" font-size="9.5" font-weight="600" font-family="${fontSans}">${escapeXml(c.title)}</text>`,
      `<text x="${cx + 10}" y="${cy + 35}" fill="${c.valColor}" font-size="15" font-weight="700" font-family="${fontMono}">${escapeXml(c.value)}</text>`,
      `<text x="${cx + 10}" y="${cy + 50}" fill="${p.textSecondary}" font-size="10" font-family="${fontSans}">${escapeXml(truncateDisplayWidth(c.sub, 28))}</text>`,
      '</g>'
    );
  }

  return { fragments, height: cellH * 2 + gap };
}

function renderContextSection(
  snapshot: StatusTelemetrySnapshot,
  config: ExtensionConfig,
  ctx: SvgSectionContext,
  startY: number
): { fragments: string[]; height: number } | null {
  const { context: activeCtx, agentLabel: ctxAgentLabel, isSubagent: ctxIsSub } = resolveDisplayContext(
    snapshot.activeConversation,
    config.contextAgentMode
  );
  if (!activeCtx) {
    return null;
  }
  const { p, locale, isZh, padX, cardW, fontSans, fontMono } = ctx;
  const fragments: string[] = [];

  const limitTok = Math.max(1, activeCtx.limitTokens || 256_000);
  const totalTok = Math.max(0, activeCtx.totalTokens || 0);
  const usedPct = Math.max(0, Math.min(100, activeCtx.usedPct || (totalTok / limitTok) * 100));
  const channels = extractContextChannels(activeCtx, locale, p);
  const legendItems = [...channels].sort((a, b) => b.tokens - a.tokens).slice(0, 6);
  const legendRows = Math.ceil(legendItems.length / 2);
  const hasCacheLine = activeCtx.cachedTokens > 0 || activeCtx.freshInputTokens > 0;
  const cardH = 44 + legendRows * 16 + (hasCacheLine ? 18 : 4);

  fragments.push(
    `<rect x="${padX}" y="${startY}" width="${cardW}" height="${cardH}" rx="7" fill="${p.cardBg}" stroke="${p.cardBorder}" stroke-width="1"/>`
  );

  const titleLabel = ctxIsSub
    ? isZh
      ? `上下文窗口 · ${ctxAgentLabel}`
      : `Context Window · ${ctxAgentLabel}`
    : isZh
      ? '上下文窗口构成'
      : 'Context Window';
  const pctColor =
    usedPct >= 88 ? p.danger : usedPct >= 75 ? p.amber : usedPct >= 50 ? p.blue : p.emerald;
  const rightSummary = `${formatCompactTokens(totalTok)} / ${formatCompactTokens(limitTok)} (${formatPct1(usedPct)})`;

  fragments.push(
    `<text x="${padX + 10}" y="${startY + 17}" fill="${p.textPrimary}" font-size="11" font-weight="600" font-family="${fontSans}">${escapeXml(truncateDisplayWidth(titleLabel, 24))}</text>`,
    `<text x="${padX + cardW - 10}" y="${startY + 17}" text-anchor="end" fill="${pctColor}" font-size="11" font-weight="700" font-family="${fontMono}">${escapeXml(rightSummary)}</text>`
  );

  // Multi-segment stacked bar
  const barX = padX + 10;
  const barY = startY + 25;
  const barW = cardW - 20;
  const barH = 8;
  const clipId = ctx.nextClipId('agCtxClip');
  fragments.push(
    `<defs><clipPath id="${clipId}"><rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4"/></clipPath></defs>`,
    `<rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4" fill="${p.trackBg}"/>`
  );

  if (channels.length > 0 && totalTok > 0) {
    const sumChannels = channels.reduce((acc, item) => acc + item.tokens, 0) || totalTok;
    const totalFillW = Math.min(barW, Math.max(2, (usedPct / 100) * barW));
    let segX = barX;
    fragments.push(`<g clip-path="url(#${clipId})">`);
    for (const ch of channels) {
      const segW = (ch.tokens / sumChannels) * totalFillW;
      if (segW >= 0.4) {
        fragments.push(
          `<rect x="${segX.toFixed(2)}" y="${barY}" width="${Math.max(0.8, segW).toFixed(2)}" height="${barH}" fill="${ch.color}"/>`
        );
        segX += segW;
      }
    }
    fragments.push('</g>');
  } else if (usedPct > 0) {
    const fillW = Math.min(barW, Math.max(2, (usedPct / 100) * barW));
    fragments.push(
      `<g clip-path="url(#${clipId})"><rect x="${barX}" y="${barY}" width="${fillW.toFixed(1)}" height="${barH}" fill="${pctColor}"/></g>`
    );
  }

  // Two-column channel legend
  const colW = (cardW - 24) / 2;
  for (let i = 0; i < legendItems.length; i += 1) {
    const item = legendItems[i];
    const col = i % 2;
    const row = Math.floor(i / 2);
    const lx = padX + 12 + col * (colW + 4);
    const ly = startY + 46 + row * 16;
    const chPct = limitTok > 0 ? (item.tokens / limitTok) * 100 : 0;
    const valStr = `${formatCompactTokens(item.tokens)} (${formatPct1(chPct)})`;
    fragments.push(
      `<circle cx="${lx + 3}" cy="${ly - 3.5}" r="3.2" fill="${item.color}"/>`,
      `<text x="${lx + 10}" y="${ly}" fill="${p.textSecondary}" font-size="10" font-family="${fontSans}">${escapeXml(item.label)}</text>`,
      `<text x="${lx + colW - 4}" y="${ly}" text-anchor="end" fill="${p.textPrimary}" font-size="10" font-family="${fontMono}">${escapeXml(valStr)}</text>`
    );
  }

  if (hasCacheLine) {
    const footerY = startY + 46 + legendRows * 16 + 2;
    const freeTok = Math.max(0, limitTok - totalTok);
    const cacheLine = isZh
      ? `缓存复用 ${formatCompactTokens(activeCtx.cachedTokens)} · 新增输入 ${formatCompactTokens(activeCtx.freshInputTokens)} · 剩余空间 ${formatCompactTokens(freeTok)}`
      : `Cached ${formatCompactTokens(activeCtx.cachedTokens)} · Fresh ${formatCompactTokens(activeCtx.freshInputTokens)} · Free ${formatCompactTokens(freeTok)}`;
    fragments.push(
      `<text x="${padX + 10}" y="${footerY}" fill="${p.textMuted}" font-size="9.5" font-family="${fontSans}">${escapeXml(cacheLine)}</text>`
    );
  }

  return { fragments, height: cardH };
}

function renderQuotasSection(
  snapshot: StatusTelemetrySnapshot,
  config: ExtensionConfig,
  ctx: SvgSectionContext,
  startY: number,
  nowMs: number
): { fragments: string[]; height: number } | null {
  const visiblePools = (snapshot.quotas?.pools || []).filter(
    (pool) => pool && pool.isAvailable && (pool.has5h || pool.hasWeekly)
  );
  if (visiblePools.length === 0) {
    return null;
  }
  const { p, locale, isZh, padX, cardW, fontSans, fontMono } = ctx;
  const fragments: string[] = [];

  const countPoolTracks = (pool: QuotaPoolItem): number =>
    (pool.has5h ? 1 : 0) + (pool.hasWeekly ? 1 : 0);
  let innerH = 30;
  for (let i = 0; i < visiblePools.length; i += 1) {
    innerH += 18 + countPoolTracks(visiblePools[i]) * 18 + (i < visiblePools.length - 1 ? 8 : 4);
  }

  fragments.push(
    `<rect x="${padX}" y="${startY}" width="${cardW}" height="${innerH}" rx="7" fill="${p.cardBg}" stroke="${p.cardBorder}" stroke-width="1"/>`
  );

  const isRemainingMode = config.quotaDisplayMode === 'remaining';
  const modeTag = isRemainingMode
    ? isZh
      ? '剩余额度'
      : 'Remaining'
    : isZh
      ? '已用额度'
      : 'Used';
  const staleTag = snapshot.quotas?.meta?.isStale
    ? isZh
      ? ' · 缓存快照'
      : ' · Cached'
    : '';
  fragments.push(
    `<text x="${padX + 10}" y="${startY + 17}" fill="${p.textPrimary}" font-size="11" font-weight="600" font-family="${fontSans}">${escapeXml(isZh ? '官方配额池' : 'Quota Pools')}</text>`,
    `<text x="${padX + cardW - 10}" y="${startY + 17}" text-anchor="end" fill="${p.textMuted}" font-size="10" font-family="${fontSans}">${escapeXml(modeTag + staleTag)}</text>`
  );

  let py = startY + 34;
  for (let pIdx = 0; pIdx < visiblePools.length; pIdx += 1) {
    const pool = visiblePools[pIdx];
    const isActivePool =
      snapshot.quotas?.activePoolKey &&
      pool.poolKey.toLowerCase() === snapshot.quotas.activePoolKey.toLowerCase();
    const poolAccent = /claude|gpt/i.test(pool.poolKey)
      ? p.violet
      : /argon/i.test(pool.poolKey)
        ? p.cyan
        : p.blue;

    // Pool header + cycle spend
    const cycParts: string[] = [];
    if (pool.cycle5h?.costUsd && pool.cycle5h.costUsd > 0) {
      cycParts.push(`5h ${formatCompactCost(pool.cycle5h.costUsd)}`);
    }
    if (pool.cycleWeekly?.costUsd && pool.cycleWeekly.costUsd > 0) {
      cycParts.push(`${isZh ? '周' : 'Wk'} ${formatCompactCost(pool.cycleWeekly.costUsd)}`);
    }
    const cycText = cycParts.join(' · ');

    if (isActivePool) {
      fragments.push(`<circle cx="${padX + 14}" cy="${py - 3.5}" r="3" fill="${poolAccent}"/>`);
    }
    fragments.push(
      `<text x="${padX + (isActivePool ? 21 : 10)}" y="${py}" fill="${p.textPrimary}" font-size="10.5" font-weight="600" font-family="${fontSans}">${escapeXml(pool.poolLabel || pool.poolKey)}</text>`
    );
    if (cycText) {
      fragments.push(
        `<text x="${padX + cardW - 10}" y="${py}" text-anchor="end" fill="${p.textMuted}" font-size="9.5" font-family="${fontMono}">${escapeXml(cycText)}</text>`
      );
    }
    py += 15;

    const tracks: Array<{
      winLabel: string;
      remPct: number | null;
      resetIso: string | null;
      reservedPct: number;
      safetyPct: number;
    }> = [];
    if (pool.has5h) {
      tracks.push({
        winLabel: '5h',
        remPct: pool.remainingPct,
        resetIso: pool.resetTime,
        reservedPct: pool.reservedPct || 0,
        safetyPct: pool.safetyReviewUsedPct || 0,
      });
    }
    if (pool.hasWeekly) {
      tracks.push({
        winLabel: isZh ? '每周' : 'Wk',
        remPct: pool.weeklyRemainingPct,
        resetIso: pool.weeklyResetTime,
        reservedPct: pool.weeklyReservedPct || 0,
        safetyPct: pool.weeklySafetyReviewUsedPct || 0,
      });
    }

    for (const tr of tracks) {
      const rem = Math.max(0, Math.min(100, Number(tr.remPct ?? 0)));
      const shownPct = convertQuotaPctForMode(rem, config.quotaDisplayMode) ?? 0;
      const barColor = rem <= 10 ? p.danger : rem <= 25 ? p.amber : poolAccent;
      const resetText = formatQuotaResetTime(
        tr.resetIso,
        config.quotaResetTimeFormat,
        locale,
        nowMs
      );

      const barX = padX + 38;
      const barW = 224;
      const barH = 6.5;
      const barY = py - 6.5;
      const qClipId = ctx.nextClipId('agQtClip');
      const fillW = Math.min(barW, Math.max(0, (shownPct / 100) * barW));

      fragments.push(
        `<text x="${padX + 10}" y="${py}" fill="${p.textSecondary}" font-size="10" font-family="${fontSans}">${escapeXml(tr.winLabel)}</text>`,
        `<defs><clipPath id="${qClipId}"><rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="3.2"/></clipPath></defs>`,
        `<rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="3.2" fill="${p.trackBg}"/>`
      );
      const hasFill = fillW > 0.4;
      const hasReserved = tr.reservedPct > 0.3;
      if (hasFill || hasReserved) {
        fragments.push(`<g clip-path="url(#${qClipId})">`);
        if (hasFill) {
          fragments.push(
            `<rect x="${barX}" y="${barY}" width="${fillW.toFixed(1)}" height="${barH}" fill="${barColor}"/>`
          );
          if (!isRemainingMode && tr.safetyPct > 0.3) {
            const safetyW = Math.min(fillW, (tr.safetyPct / 100) * barW);
            fragments.push(
              `<rect x="${(barX + fillW - safetyW).toFixed(1)}" y="${barY}" width="${safetyW.toFixed(1)}" height="${barH}" fill="${p.amber}"/>`
            );
          }
        }
        if (hasReserved) {
          const rawResW = (tr.reservedPct / 100) * barW;
          if (isRemainingMode) {
            const resW = Math.min(fillW, rawResW);
            if (resW > 0.5) {
              fragments.push(
                `<rect x="${(barX + fillW - resW).toFixed(1)}" y="${barY}" width="${resW.toFixed(1)}" height="${barH}" fill="${p.amber}" fill-opacity="0.65"/>`
              );
            }
          } else {
            const resW = Math.min(barW - fillW, rawResW);
            if (resW > 0.5) {
              fragments.push(
                `<rect x="${(barX + fillW).toFixed(1)}" y="${barY}" width="${resW.toFixed(1)}" height="${barH}" fill="${p.amber}" fill-opacity="0.5"/>`
              );
            }
          }
        }
        fragments.push('</g>');
      }

      fragments.push(
        `<text x="${barX + barW + 44}" y="${py}" text-anchor="end" fill="${rem <= 15 ? barColor : p.textPrimary}" font-size="10" font-weight="600" font-family="${fontMono}">${escapeXml(formatPct1(shownPct))}</text>`
      );
      if (resetText) {
        fragments.push(
          `<text x="${padX + cardW - 10}" y="${py}" text-anchor="end" fill="${p.textMuted}" font-size="9.5" font-family="${fontSans}">${escapeXml(truncateDisplayWidth(resetText, 14))}</text>`
        );
      }
      py += 18;
    }

    if (pIdx < visiblePools.length - 1) {
      py += 7;
    }
  }

  return { fragments, height: innerH };
}

function createSectionContext(
  locale: ResolvedLocale,
  isDarkTheme: boolean
): SvgSectionContext {
  let clipSeq = 1;
  return {
    p: getSvgPalette(isDarkTheme),
    locale,
    isZh: locale === 'zh-CN',
    padX: SVG_PAD_X,
    cardW: SVG_CARD_INNER_W,
    fontSans: SVG_FONT_SANS,
    fontMono: SVG_FONT_MONO,
    nextClipId: (prefix: string) => `${prefix}${clipSeq++}`,
  };
}

/**
 * Builds independent per-module vector SVGs in the user's configured `hoverModules` order.
 * Splitting modules allows Chromium's image cache to reuse unchanged module data URIs
 * synchronously across hover refreshes, minimizing visual flicker.
 */
export function buildHoverModuleSvgs(
  snapshot: StatusTelemetrySnapshot,
  config: ExtensionConfig,
  isDarkTheme: boolean,
  nowMs = Date.now()
): RenderedSvgModule[] {
  const out: RenderedSvgModule[] = [];
  const seen = new Set<HoverModuleKey>();

  for (const mod of config.hoverModules) {
    if (seen.has(mod)) {
      continue;
    }
    seen.add(mod);
    if (mod !== 'metrics' && mod !== 'context' && mod !== 'quotas') {
      continue;
    }
    const ctx = createSectionContext(config.resolvedLocale, isDarkTheme);
    const section =
      mod === 'metrics'
        ? renderMetricsSection(snapshot, ctx, 2)
        : mod === 'context'
          ? renderContextSection(snapshot, config, ctx, 2)
          : renderQuotasSection(snapshot, config, ctx, 2, nowMs);
    if (!section) {
      continue;
    }
    const alt =
      mod === 'metrics'
        ? 'Antigravity Live Metrics'
        : mod === 'context'
          ? 'Antigravity Context Window'
          : 'Antigravity Quota Pools';
    out.push({
      key: mod,
      alt,
      ...wrapSvgCard(section.fragments, section.height + 4),
    });
  }

  return out;
}

/**
 * Builds the complete Markdown source for VS Code's `StatusBarItem.tooltip`.
 */
export function buildHoverCardMarkdownText(
  snapshot: StatusTelemetrySnapshot | null,
  config: ExtensionConfig,
  options: { isDarkTheme: boolean; error?: string | null; nowMs?: number }
): string {
  const isZh = config.resolvedLocale === 'zh-CN';
  const nowMs = options.nowMs ?? Date.now();
  const lines: string[] = [];

  const actionLinks = isZh
    ? `[$(refresh) 刷新](command:antigravity-status-bar.refresh "强制刷新实时遥测与官方配额") · [$(list-selection) 会话](command:antigravity-status-bar.selectSession "切换或锁定监控会话") · [$(sliders) 槽位](command:antigravity-status-bar.configureSlots "配置胶囊指标槽位") · [$(gear)](command:antigravity-status-bar.openSettings "打开状态栏扩展设置")`
    : `[$(refresh) Refresh](command:antigravity-status-bar.refresh "Force refresh telemetry and official quotas") · [$(list-selection) Session](command:antigravity-status-bar.selectSession "Switch or pin monitored session") · [$(sliders) Slots](command:antigravity-status-bar.configureSlots "Configure capsule metric slots") · [$(gear)](command:antigravity-status-bar.openSettings "Open extension settings")`;

  if (!snapshot) {
    lines.push(`**$(pulse) Antigravity Usage** &nbsp;&nbsp; ${actionLinks}`);
    lines.push('');
    if (options.error) {
      lines.push(
        `$(warning) ${isZh ? '暂未连接到 Antigravity 服务：' : 'Waiting for Antigravity service: '}\`${escapeMarkdownCodeSpan(options.error)}\``
      );
    } else {
      lines.push(`$(sync~spin) ${isZh ? '正在读取本地账本与 Language Server 遥测…' : 'Loading Antigravity telemetry…'}`);
    }
    return lines.join('\n');
  }

  const ac = snapshot.activeConversation;
  const statusIcon = ac?.isRunning
    ? '$(sync~spin)'
    : snapshot.lsConnected
      ? '$(pulse)'
      : '$(history)';
  const acctParts: string[] = [];
  if (snapshot.account?.status === 'signedIn') {
    if (snapshot.account.tierName) {
      acctParts.push(snapshot.account.tierName);
    }
    if (
      snapshot.account.tierMultiplier &&
      snapshot.account.tierMultiplier !== snapshot.account.tierName
    ) {
      acctParts.push(snapshot.account.tierMultiplier);
    }
  }
  const tierBadge =
    acctParts.length > 0 ? ` \`${escapeMarkdownCodeSpan(acctParts.join(' · '))}\`` : '';

  lines.push(`**${statusIcon} Antigravity**${tierBadge} &nbsp;&nbsp; ${actionLinks}`);
  lines.push('');

  // Active Session & Model metadata header
  if (ac) {
    const rawTitle = ac.title || (isZh ? '未命名会话' : 'Untitled Session');
    const cleanTitle = escapeMarkdownInline(truncateDisplayWidth(rawTitle, 48));
    const scopeBadge = snapshot.pinnedCascadeId
      ? isZh
        ? '`📌 已锁定`'
        : '`📌 Pinned`'
      : snapshot.pinnedSessionMissing
        ? isZh
          ? '`锁定会话已失效`'
          : '`Pin Missing`'
        : snapshot.matchedWorkspace
          ? isZh
            ? '`当前工作区`'
            : '`Workspace`'
          : '';
    const modelStr = ac.activeModelLabel || ac.activeModelShort || '';
    const metaPieces: string[] = [];
    if (modelStr) {
      metaPieces.push(`**${escapeMarkdownInline(modelStr)}**`);
    }
    if (scopeBadge) {
      metaPieces.push(scopeBadge);
    }
    if (!snapshot.lsConnected) {
      metaPieces.push(isZh ? '`离线账本`' : '`Offline Cache`');
    }

    lines.push(`**${cleanTitle}**${metaPieces.length > 0 ? `  \n${metaPieces.join(' · ')}` : ''}`);

    // Live tool / streaming activity or Prompt Cache TTL bar
    if (ac.isRunning && ac.liveActivity?.label) {
      const act = ac.liveActivity;
      const prog = act.stepProgress ? ` (${escapeMarkdownInline(act.stepProgress)})` : '';
      const detail = act.detail
        ? ` — *${escapeMarkdownInline(truncateDisplayWidth(act.detail, 44))}*`
        : '';
      const actIcon = act.waitingApproval ? '$(bell-dot)' : '$(play-circle)';
      lines.push(`${actIcon} **${escapeMarkdownInline(act.label)}**${prog}${detail}`);
    } else if (snapshot.promptCacheEval?.shouldAlert) {
      const rem = formatHoverCacheTtl(snapshot.promptCacheEval.remainingSec);
      lines.push(
        isZh
          ? `$(flame) **主会话缓存即将过期（剩 ${rem}）** · [$(clippy) 复制 /compact](command:antigravity-status-bar.copyCompact)`
          : `$(flame) **Prompt cache expiring (${rem} left)** · [$(clippy) Copy /compact](command:antigravity-status-bar.copyCompact)`
      );
    }
    lines.push('');
  } else {
    lines.push(
      isZh
        ? `*当前暂无活跃会话记录（发起一次 Antigravity 对话后自动呈现）*`
        : `*No active conversation found yet*`
    );
    lines.push('');
  }

  // Render all configured modules in user-specified hoverModules order
  const svgByKey = new Map<HoverModuleKey, RenderedSvgModule>();
  for (const card of buildHoverModuleSvgs(snapshot, config, options.isDarkTheme, nowMs)) {
    svgByKey.set(card.key, card);
  }

  const runningList = snapshot.runningConversations || [];
  const hasMultipleOrSubagents =
    runningList.length > 1 || runningList.some((r) => Number(r.runningSubagentCount || 0) > 0);

  const renderedModules = new Set<HoverModuleKey>();
  for (const mod of config.hoverModules) {
    if (renderedModules.has(mod)) {
      continue;
    }
    renderedModules.add(mod);

    const svgCard = svgByKey.get(mod);
    if (svgCard) {
      lines.push(
        `<img src="${svgCard.dataUri}" width="${svgCard.width}" height="${svgCard.height}" alt="${escapeXml(svgCard.alt)}" />`
      );
      lines.push('');
      continue;
    }

    if (mod === 'live_tasks' && hasMultipleOrSubagents) {
      lines.push(`**$(layers-active) ${isZh ? '活跃并发任务' : 'Active Tasks'}**`);
      for (const r of runningList.slice(0, 4)) {
        const rTitle = escapeMarkdownInline(
          truncateDisplayWidth(r.title || r.cascadeId.slice(0, 8), 36)
        );
        const subTag =
          r.runningSubagentCount > 0
            ? isZh
              ? ` · ${r.runningSubagentCount} 子代理运行中`
              : ` · ${r.runningSubagentCount} subagents`
            : '';
        const tpsTag = r.latestTokPerSec ? ` · ${formatSpeed(r.latestTokPerSec)}` : '';
        lines.push(`- $(sync~spin) **${rTitle}**${subTag}${tpsTag}`);
      }
      lines.push('');
      continue;
    }

    if (mod === 'today' && snapshot.todayAccount && snapshot.todayAccount.calls > 0) {
      const td = snapshot.todayAccount;
      const savedStr =
        td.savedCostUsd > 0
          ? isZh
            ? `（缓存省 ${formatCompactCost(td.savedCostUsd)}）`
            : ` (saved ${formatCompactCost(td.savedCostUsd)})`
          : '';
      const todayLine = isZh
        ? `$(calendar) **今日汇总**：${td.calls} 次调用 · ${formatCompactTokens(td.totalTokens)} tok · 命中 ${formatPct1(td.cacheHitPct)} · **${formatCompactCost(td.costUsd)}**${savedStr}`
        : `$(calendar) **Today**: ${td.calls} calls · ${formatCompactTokens(td.totalTokens)} tok · Hit ${formatPct1(td.cacheHitPct)} · **${formatCompactCost(td.costUsd)}**${savedStr}`;
      lines.push(todayLine);
      lines.push('');
    }
  }

  if (options.error) {
    lines.push(
      isZh
        ? `$(warning) **同步异常**（当前展示缓存数据）：\`${escapeMarkdownCodeSpan(options.error)}\``
        : `$(warning) **Sync error** (showing cached data): \`${escapeMarkdownCodeSpan(options.error)}\``
    );
  }

  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines.join('\n');
}
