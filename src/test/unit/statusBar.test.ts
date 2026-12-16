import * as assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { renderCapsuleStatusBar } from '../../capsuleRenderer';
import {
  ALL_SLOT_KEYS,
  buildUnicodeMiniBar,
  formatCompactCost,
  formatCompactTokens,
  formatHoverCacheTtl,
  formatSpeed,
  resolveEffectiveLocale,
  truncateDisplayWidth,
} from '../../formatters';
import {
  buildHoverCardMarkdownText,
  buildHoverModuleSvgs,
  escapeMarkdownCodeSpan,
  escapeMarkdownInline,
} from '../../hoverCardRenderer';
import { resolveWorkerNodeRuntime, TelemetryWorkerClient } from '../../telemetryClient';
import { ExtensionConfig, StatusTelemetrySnapshot } from '../../types';

function makeBaseConfig(overrides: Partial<ExtensionConfig> = {}): ExtensionConfig {
  return {
    enabled: true,
    slots: ['tps', 'ttft', 'context', 'quota_auto'],
    showMiniBars: false,
    showRunningBadge: true,
    showModelInCapsule: false,
    alignment: 'right',
    priority: 105,
    refreshIntervalSec: 3,
    language: 'zh-CN',
    resolvedLocale: 'zh-CN',
    quotaDisplayMode: 'remaining',
    quotaResetTimeFormat: 'relative',
    contextAgentMode: 'auto',
    hoverModules: ['metrics', 'context', 'quotas', 'live_tasks', 'today'],
    clickAction: 'menu',
    ...overrides,
  };
}

function makeSampleSnapshot(overrides: Partial<StatusTelemetrySnapshot> = {}): StatusTelemetrySnapshot {
  return {
    fetchedAtMs: 1_797_500_000_000,
    lsConnected: true,
    lsAddress: '127.0.0.1:45883',
    matchedWorkspace: true,
    pinnedCascadeId: '',
    account: {
      status: 'signedIn',
      email: 'dev@example.com',
      name: 'Dev',
      tierName: 'Google AI Ultra',
      tierMultiplier: '20x',
    },
    stages: {
      speed: 'good',
      ttft: 'good',
      context: 'info',
      quotaAuto: 'good',
      cache: 'good',
      cost: '',
    },
    slotQuotas: {
      quota_auto: 77,
      gemini_5h: 83,
      gemini_weekly: 77,
      argon_weekly: null,
      claude_5h: 100,
      claude_weekly: 86,
    },
    promptCacheEval: {
      state: 'warm',
      shouldAlert: false,
      remainingSec: 225,
      ttlSec: 300,
      contextPct: 66.8,
      contextTokens: 342_000,
      modelLabel: 'Gemini 4 Carbon (High)',
    },
    topAnomaly: null,
    runningConversations: [
      {
        cascadeId: '11111111-2222-3333-4444-555555555555',
        title: 'Test Running Session <unsafe & "quoted">',
        isRunning: true,
        stepCount: 18,
        runningSubagentCount: 2,
        latestTokPerSec: 52.4,
      },
    ],
    conversations: [],
    activeConversation: {
      cascadeId: '11111111-2222-3333-4444-555555555555',
      title: 'Test Running Session <unsafe & "quoted">',
      isRunning: true,
      status: 'CASCADE_RUN_STATUS_RUNNING',
      liveActivity: {
        phase: 'tool',
        toolName: 'run_command',
        waitingApproval: false,
        label: '执行命令',
        detail: 'npm test & lint <check>',
        stepProgress: '3/5',
      },
      stepCount: 18,
      totalStepsAllAgents: 24,
      hasSubagents: true,
      subagentCount: 2,
      swarmCount: 0,
      latestTokPerSec: 52.4,
      lastKnownTokPerSec: 52.4,
      latestStreamTokPerSec: 96.1,
      avgTokPerSec: 48.2,
      latestTtftSec: 0.84,
      lastKnownTtftSec: 0.84,
      avgTtftSec: 1.12,
      latestStepCostUsd: 0.084,
      sessionCostUsd: 3.42,
      inputTokens: 450_000,
      cacheReadTokens: 5_200_000,
      outputTokens: 28_000,
      totalTokens: 5_678_000,
      latestPromptTokens: 342_000,
      latestCacheHitPct: 97.6,
      sessionCacheHitPct: 91.5,
      activeModelShort: 'carbon-4-high',
      activeModelLabel: 'Gemini 4 Carbon (High)',
      context: {
        totalTokens: 342_000,
        limitTokens: 512_000,
        usedPct: 66.8,
        userInputTokens: 1200,
        assistantTokens: 34_000,
        toolResultsTokens: 286_000,
        subagentTokens: 2400,
        checkpointTokens: 0,
        systemToolsTokens: 9800,
        mcpToolsTokens: 400,
        skillsTokens: 2100,
        systemPromptTokens: 6100,
        userRulesTokens: 0,
        cachedTokens: 334_000,
        freshInputTokens: 8000,
      },
      agents: [],
      sparklineSteps: [
        { tokPerSec: 38.2, ttftSec: 1.3 },
        { tokPerSec: 44.7, ttftSec: 1.0 },
        { tokPerSec: 52.4, ttftSec: 0.84 },
      ],
    },
    quotas: {
      meta: { hasOfficialData: true, isStale: false },
      activePoolKey: 'Gemini',
      pools: [
        {
          poolKey: 'Gemini',
          poolLabel: 'Gemini',
          poolName: 'Gemini Pool',
          family: 'Gemini',
          isAvailable: true,
          has5h: true,
          hasWeekly: true,
          remainingPct: 83.2,
          usedPct: 16.8,
          resetTime: new Date(1_797_500_000_000 + 2 * 3600_000).toISOString(),
          weeklyRemainingPct: 77.2,
          weeklyUsedPct: 22.8,
          weeklyResetTime: new Date(1_797_500_000_000 + 52 * 3600_000).toISOString(),
          reservedPct: 2.1,
          safetyReviewUsedPct: 0.5,
          externalUsedPct: 0,
          weeklyReservedPct: 0.4,
          weeklySafetyReviewUsedPct: 0.2,
          weeklyExternalUsedPct: 0,
          cycle5h: { calls: 42, tokens: 6_100_000, costUsd: 4.15 },
          cycleWeekly: { calls: 820, tokens: 180_000_000, costUsd: 92.4 },
        },
        {
          poolKey: 'Claude & GPT',
          poolLabel: 'Claude & GPT',
          poolName: 'Claude & GPT Pool',
          family: 'Claude & GPT',
          isAvailable: true,
          has5h: false,
          hasWeekly: true,
          remainingPct: null,
          usedPct: null,
          resetTime: null,
          weeklyRemainingPct: 86.4,
          weeklyUsedPct: 13.6,
          weeklyResetTime: new Date(1_797_500_000_000 + 30 * 3600_000).toISOString(),
          reservedPct: 0,
          safetyReviewUsedPct: 0,
          externalUsedPct: 0,
          weeklyReservedPct: 0,
          weeklySafetyReviewUsedPct: 0,
          weeklyExternalUsedPct: 0,
          cycle5h: null,
          cycleWeekly: { calls: 12, tokens: 900_000, costUsd: 3.1 },
        },
      ],
    },
    todayAccount: {
      calls: 261,
      conversationsCount: 5,
      inputTokens: 2_400_000,
      cacheReadTokens: 42_000_000,
      outputTokens: 360_000,
      thinkingTokens: 220_000,
      responseTokens: 140_000,
      totalTokens: 44_760_000,
      costUsd: 20.59,
      savedCostUsd: 127.09,
      cacheHitPct: 94.5,
    },
    ...overrides,
  };
}

test('Capsule renders compact layout across all 16 slots, toggles mini progress bars, hides unentitled slots, and sets severity', () => {
  assert.equal(resolveEffectiveLocale('auto', 'zh-cn'), 'zh-CN');
  assert.equal(resolveEffectiveLocale('auto', 'en'), 'en-US');
  assert.equal(formatCompactTokens(45_172_026), '45.2M');
  assert.equal(formatCompactCost(0.0004), '<$0.001');
  assert.equal(buildUnicodeMiniBar(50, 4).length, 4);

  const snap = makeSampleSnapshot();
  const defRes = renderCapsuleStatusBar(snap, makeBaseConfig());
  assert.match(defRes.text, /^\$\(sync~spin\) 1\+2 /);
  assert.match(defRes.text, /52\.4 t\/s │ 0\.84s │ ◕67% │ Q 77%/);
  assert.equal(defRes.severity, 'normal');

  // Mini progress bars toggle adds 5-cell bars to context & quota slots while keeping compact format
  const barRes = renderCapsuleStatusBar(snap, makeBaseConfig({ showMiniBars: true }));
  assert.match(barRes.text, /◕ [█▏▎▍▌▋▊▉░]{5} 67%/);
  assert.match(barRes.text, /Q [█▏▎▍▌▋▊▉░]{5} 77%/);

  // Unentitled argon_weekly is automatically hidden when official data is loaded
  const allFirst6 = renderCapsuleStatusBar(
    snap,
    makeBaseConfig({
      slots: ['argon_weekly', 'gemini_5h', 'claude_weekly', 'cache_hit', 'cache_ttl', 'session_tokens'],
      showMiniBars: true,
    })
  );
  assert.doesNotMatch(allFirst6.text, /A周/);
  assert.match(allFirst6.text, /G5h [█▏▎▍▌▋▊▉░]{5} 83%/);
  assert.match(allFirst6.text, /C周 [█▏▎▍▌▋▊▉░]{5} 86%/);
  assert.match(allFirst6.text, /⚡97\.6%/);
  assert.match(allFirst6.text, /⏳ 3m45s/);
  assert.match(allFirst6.text, /│ 5\.7M$/);

  // Verify every single slot key renders cleanly without throwing
  for (const key of ALL_SLOT_KEYS) {
    const single = renderCapsuleStatusBar(snap, makeBaseConfig({ slots: [key] }));
    assert.ok(single.text.length > 3, `slot ${key} must produce status text`);
  }

  // Error severity when quota <= 8%
  const lowQuotaSnap = makeSampleSnapshot({
    slotQuotas: {
      ...snap.slotQuotas,
      quota_auto: 6,
    },
  });
  assert.equal(renderCapsuleStatusBar(lowQuotaSnap, makeBaseConfig()).severity, 'error');
});

test('Hover Card generates valid XML-escaped per-module SVGs in Dark & Light themes, respects module ordering, and guards offline badge & sync errors', () => {
  const snap = makeSampleSnapshot();
  for (const isDark of [true, false]) {
    const mods = buildHoverModuleSvgs(snap, makeBaseConfig(), isDark, 1_797_500_000_000);
    assert.equal(mods.length, 3, 'all 3 SVG modules must be generated');
    const combinedSvg = mods.map((m) => m.svg).join('');
    for (const m of mods) {
      assert.ok(m.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
      assert.ok(m.svg.endsWith('</svg>'));
    }
    assert.ok(!combinedSvg.includes('<unsafe'), 'must escape raw < characters');
    assert.match(combinedSvg, /52\.4 tok\/s/);
    assert.match(combinedSvg, /342\.0k \/ 512\.0k/);
    assert.match(combinedSvg, /Gemini/);
    assert.match(combinedSvg, /Claude &amp; GPT/);

    const md = buildHoverCardMarkdownText(snap, makeBaseConfig(), {
      isDarkTheme: isDark,
      nowMs: 1_797_500_000_000,
    });
    assert.match(md, /command:antigravity-status-bar\.refresh/);
    assert.match(md, /command:antigravity-status-bar\.selectSession/);
    assert.match(md, /data:image\/svg\+xml;base64,/);
    assert.match(md, /今日汇总/);
    // Markdown has supportHtml=true, so raw HTML angle brackets must be escaped
    assert.ok(!md.includes('<unsafe'), 'markdown must escape raw <unsafe tag');
    assert.ok(!md.includes('<check>'), 'markdown must escape raw <check> tag');
    assert.ok(md.includes('&lt;unsafe'), 'markdown must entity-escape <unsafe');
  }

  // Respects user-configured order for ALL modules including today & live_tasks
  const customOrderMd = buildHoverCardMarkdownText(
    snap,
    makeBaseConfig({ hoverModules: ['today', 'live_tasks', 'quotas'] }),
    { isDarkTheme: true, nowMs: 1_797_500_000_000 }
  );
  const idxToday = customOrderMd.indexOf('今日汇总');
  const idxTasks = customOrderMd.indexOf('活跃并发任务');
  const idxQuotas = customOrderMd.indexOf('Antigravity Quota Pools');
  assert.ok(idxToday > 0 && idxTasks > idxToday && idxQuotas > idxTasks, 'modules must follow hoverModules order');

  // Offline / unknown account status must not render fallback Google AI tier badge, and sync error shows warning banner
  const offlineSnap = makeSampleSnapshot({
    lsConnected: false,
    account: { status: 'unknown', email: '', name: '', tierName: 'Google AI' },
  });
  const offlineMd = buildHoverCardMarkdownText(offlineSnap, makeBaseConfig(), {
    isDarkTheme: true,
    error: 'Telemetry poll timed out',
    nowMs: 1_797_500_000_000,
  });
  assert.ok(!offlineMd.includes('`Google AI`'), 'must omit fallback tier badge when not signed in');
  assert.match(offlineMd, /离线账本/);
  assert.match(offlineMd, /同步异常.*Telemetry poll timed out/);
});

test('topAnomaly warn sets warning severity and compact quota_auto renders Q with activePool percentage', () => {
  const snap = makeSampleSnapshot({
    slotQuotas: {
      quota_auto: 80,
      gemini_5h: 90,
      gemini_weekly: 80,
      argon_weekly: null,
      claude_5h: null,
      claude_weekly: 12,
    },
    topAnomaly: { primaryKind: 'rate_limit', count: 1, severity: 'warn' },
  });

  const enCapsule = renderCapsuleStatusBar(
    snap,
    makeBaseConfig({ language: 'en-US', resolvedLocale: 'en-US' })
  );
  assert.match(enCapsule.text, /Q 80%/);
  assert.equal(enCapsule.severity, 'warning');
});

test('SVG reserved quota bar renders inward in remaining mode (even at 100%) and outward in used mode (even at 0%)', () => {
  const fullRemSnap = makeSampleSnapshot({
    quotas: {
      meta: { hasOfficialData: true, isStale: false },
      activePoolKey: 'Gemini',
      pools: [
        {
          poolKey: 'Gemini',
          poolLabel: 'Gemini',
          poolName: 'Gemini Pool',
          family: 'Gemini',
          isAvailable: true,
          has5h: true,
          hasWeekly: false,
          remainingPct: 100,
          usedPct: 0,
          resetTime: null,
          weeklyRemainingPct: null,
          weeklyUsedPct: null,
          weeklyResetTime: null,
          reservedPct: 10,
          safetyReviewUsedPct: 0,
          externalUsedPct: 0,
          weeklyReservedPct: 0,
          weeklySafetyReviewUsedPct: 0,
          weeklyExternalUsedPct: 0,
          cycle5h: null,
          cycleWeekly: null,
        },
      ],
    },
  });

  // barX = 40, barW = 224; 10% reserved = 22.4px
  // In remaining mode (rem=100% => fillW=224): reserved carves inward => x = 40 + 224 - 22.4 = 241.6
  const [remDash] = buildHoverModuleSvgs(
    fullRemSnap,
    makeBaseConfig({ quotaDisplayMode: 'remaining', hoverModules: ['quotas'] }),
    true
  );
  assert.ok(remDash);
  assert.match(remDash.svg, /<rect x="241\.6"[^>]*width="22\.4"[^>]*fill-opacity="0\.65"\/>/);

  // In used mode (used=0% => fillW=0): reserved still renders at x = 40.0
  const [usedDash] = buildHoverModuleSvgs(
    fullRemSnap,
    makeBaseConfig({ quotaDisplayMode: 'used', hoverModules: ['quotas'] }),
    true
  );
  assert.ok(usedDash);
  assert.match(usedDash.svg, /<rect x="40\.0"[^>]*width="22\.4"[^>]*fill-opacity="0\.5"\/>/);
});

test('Formatters, markdown escaping, display-width truncation, and VS Code NLS localization stay consistent', async () => {
  assert.equal(formatSpeed(48.2, ''), '48.2');
  assert.equal(formatSpeed(null, ''), '--');
  assert.equal(
    escapeMarkdownInline('Fix ~~old~~ Promise<string> & <Button>'),
    'Fix \\~\\~old\\~\\~ Promise&lt;string&gt; &amp; &lt;Button&gt;'
  );
  assert.equal(escapeMarkdownCodeSpan('Pro `beta`\n2x'), "Pro 'beta' 2x");

  // CJK characters count as 2 display units
  assert.equal(truncateDisplayWidth('上下文窗口与子代理实时监控', 10), '上下文窗…');
  assert.equal(truncateDisplayWidth('hello world', 20), 'hello world');

  // Auto locale follows VS Code display language
  assert.equal(resolveEffectiveLocale('auto', 'zh-cn'), 'zh-CN');
  assert.equal(resolveEffectiveLocale('auto', 'zh-tw'), 'zh-CN');
  assert.equal(resolveEffectiveLocale('auto', 'en'), 'en-US');
  assert.equal(resolveEffectiveLocale('auto', 'ja'), 'en-US');
  assert.equal(resolveEffectiveLocale('en-US', 'zh-cn'), 'en-US');
  assert.equal(resolveEffectiveLocale('zh-CN', 'en-us'), 'zh-CN');

  // Verify every %key% placeholder in package.json exists in both package.nls.json and package.nls.zh-cn.json
  const extRoot = resolve(__dirname, '..', '..', '..');
  const pkgRaw = readFileSync(join(extRoot, 'package.json'), 'utf8');
  const nlsEn = JSON.parse(readFileSync(join(extRoot, 'package.nls.json'), 'utf8')) as Record<string, string>;
  const nlsZh = JSON.parse(readFileSync(join(extRoot, 'package.nls.zh-cn.json'), 'utf8')) as Record<string, string>;
  const keys = Array.from(new Set(Array.from(pkgRaw.matchAll(/%([a-zA-Z0-9._-]+)%/g), (m) => m[1])));
  assert.ok(keys.length >= 25, 'expected NLS keys in package.json');
  for (const key of keys) {
    assert.ok(typeof nlsEn[key] === 'string' && nlsEn[key].length > 0, `missing ${key} in package.nls.json`);
    assert.ok(typeof nlsZh[key] === 'string' && nlsZh[key].length > 0, `missing ${key} in package.nls.zh-cn.json`);
  }

  // Async Node runtime resolver succeeds without throwing
  const runtime = await resolveWorkerNodeRuntime();
  assert.ok(runtime.command.length > 0);
});

test('Hover card stays byte-identical across idle 3s ticks and caches unchanged module SVG URIs', () => {
  assert.equal(formatHoverCacheTtl(225), '~4m');
  assert.equal(formatHoverCacheTtl(222), '~4m');
  assert.equal(formatHoverCacheTtl(181), '~4m');
  assert.equal(formatHoverCacheTtl(180), '~3m');
  assert.equal(formatHoverCacheTtl(55), '<1m');
  assert.equal(formatHoverCacheTtl(44), '~45s');
  assert.equal(formatHoverCacheTtl(29), '~30s');
  assert.equal(formatHoverCacheTtl(14), '~15s');
  assert.equal(formatHoverCacheTtl(0), '0s');

  const baseNow = 1_797_500_000_000;
  const cfg = makeBaseConfig();
  const snap1 = makeSampleSnapshot({
    promptCacheEval: {
      state: 'warm',
      shouldAlert: false,
      remainingSec: 225,
      ttlSec: 300,
    },
  });
  const snap2 = makeSampleSnapshot({
    promptCacheEval: {
      state: 'warm',
      shouldAlert: false,
      remainingSec: 222,
      ttlSec: 300,
    },
  });

  const md1 = buildHoverCardMarkdownText(snap1, cfg, { isDarkTheme: true, nowMs: baseNow });
  const md2 = buildHoverCardMarkdownText(snap2, cfg, { isDarkTheme: true, nowMs: baseNow + 3000 });
  assert.equal(md1, md2, 'idle 3s poll ticks must not rewrite hover card markdown or SVG URIs');

  // When only live speed changes, context and quotas module SVGs keep identical data URIs
  const mods1 = buildHoverModuleSvgs(snap1, cfg, true, baseNow);
  assert.deepEqual(
    mods1.map((m) => m.key),
    ['metrics', 'context', 'quotas']
  );
  const snapFaster = makeSampleSnapshot({
    activeConversation: {
      ...snap1.activeConversation!,
      latestTokPerSec: 68.5,
      lastKnownTokPerSec: 68.5,
    },
  });
  const mods2 = buildHoverModuleSvgs(snapFaster, cfg, true, baseNow);
  assert.notEqual(mods1[0].dataUri, mods2[0].dataUri, 'metrics SVG updates when speed changes');
  assert.equal(mods1[1].dataUri, mods2[1].dataUri, 'context SVG URI stays cached');
  assert.equal(mods1[2].dataUri, mods2[2].dataUri, 'quotas SVG URI stays cached');

  // Respects user-configured hoverModules ordering
  const reordered = buildHoverModuleSvgs(
    snap1,
    makeBaseConfig({ hoverModules: ['quotas', 'metrics'] }),
    true,
    baseNow
  );
  assert.deepEqual(
    reordered.map((m) => m.key),
    ['quotas', 'metrics']
  );
});

test('End-to-end TelemetryWorkerClient discovers live Antigravity runtime and returns isolated telemetry snapshot', async () => {
  const extRoot = resolve(__dirname, '..', '..', '..');
  const tmpDataDir = mkdtempSync(join(tmpdir(), 'ag-sb-e2e-'));
  const savedLs = process.env.ANTIGRAVITY_LS_ADDRESS;
  const savedCsrf = process.env.ANTIGRAVITY_CSRF_TOKEN;
  const savedSrvCsrf = process.env.ANTIGRAVITY_SERVER_CSRF_TOKEN;
  delete process.env.ANTIGRAVITY_LS_ADDRESS;
  delete process.env.ANTIGRAVITY_CSRF_TOKEN;
  delete process.env.ANTIGRAVITY_SERVER_CSRF_TOKEN;

  const client = new TelemetryWorkerClient({
    extensionPath: extRoot,
    dataDir: tmpDataDir,
  });

  try {
    const snap = await client.poll({
      workspacePaths: [resolve(extRoot, '..', 'antigravity-usage-monitor')],
      language: 'zh-CN',
    });
    assert.ok(snap && typeof snap.fetchedAtMs === 'number');
    assert.ok(Array.isArray(snap.conversations));

    const cfg = makeBaseConfig();
    const capsule = renderCapsuleStatusBar(snap, cfg);
    assert.ok(capsule.text.length > 5);

    const hoverMd = buildHoverCardMarkdownText(snap, cfg, { isDarkTheme: true });
    assert.match(hoverMd, /Antigravity/);
  } finally {
    client.dispose();
    if (savedLs !== undefined) {
      process.env.ANTIGRAVITY_LS_ADDRESS = savedLs;
    }
    if (savedCsrf !== undefined) {
      process.env.ANTIGRAVITY_CSRF_TOKEN = savedCsrf;
    }
    if (savedSrvCsrf !== undefined) {
      process.env.ANTIGRAVITY_SERVER_CSRF_TOKEN = savedSrvCsrf;
    }
    rmSync(tmpDataDir, { recursive: true, force: true });
  }
});
