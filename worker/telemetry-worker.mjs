#!/usr/bin/env node
/**
 * @fileoverview Read-only, zero-host-mutation Antigravity telemetry stdio worker.
 *
 * Runs off the VS Code Extension Host thread in an isolated data directory
 * (`USAGE_MONITOR_DATA_DIR`), automatically discovers the local/remote Antigravity
 * Language Server (`hub_*.json` / `/proc` / `ss`) and SQLite/transcript history,
 * matches the active VS Code workspace folder to its conversation, and returns
 * compact JSON snapshots for the StatusBarItem capsule and SVG hover card.
 */

import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// 1. Isolate storage & lease paths BEFORE importing vendored environment modules.
const dataDir =
  String(process.env.USAGE_MONITOR_DATA_DIR || '').trim() ||
  join(tmpdir(), `antigravity-status-bar-${process.getuid ? process.getuid() : 'user'}`);
process.env.USAGE_MONITOR_DATA_DIR = dataDir;
process.env.USAGE_MONITOR_BRIDGE_LEASE_FILE = join(dataDir, 'isolated-lease.json');

mkdirSync(dataDir, { recursive: true });

const settingsPath = join(dataDir, 'settings.json');
function ensureSafeWorkerSettings(language = 'auto') {
  let current = {};
  try {
    if (existsSync(settingsPath)) {
      current = JSON.parse(readFileSync(settingsPath, 'utf8')) || {};
    }
  } catch {
    current = {};
  }
  const desired = {
    ...current,
    language: language || current.language || 'auto',
    enableWindowOverlay: false,
    windowMountMode: 'sidebar',
    autoConfigureLaunch: false,
    enableCliStatusLine: false,
    enableCliUsageHook: false,
    pluginUpdateMode: 'off',
    promptCacheAlertEnabled: true,
    promptCacheDesktopNotify: false,
    riskyFeaturesEnabled: false,
    accountAutoSwitchThreshold: 0,
  };
  const nextRaw = JSON.stringify(desired);
  let prevRaw = '';
  try {
    if (existsSync(settingsPath)) {
      prevRaw = JSON.stringify(JSON.parse(readFileSync(settingsPath, 'utf8')));
    }
  } catch {
    prevRaw = '';
  }
  if (nextRaw !== prevRaw) {
    const tmpPath = `${settingsPath}.${process.pid}.${Date.now()}.tmp`;
    try {
      writeFileSync(tmpPath, JSON.stringify(desired, null, 2), 'utf8');
      renameSync(tmpPath, settingsPath);
    } catch {
      try {
        if (existsSync(tmpPath)) unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}

ensureSafeWorkerSettings(process.env.USAGE_MONITOR_LANG || 'auto');

// 2. Dynamic import of vendored telemetry engine after env isolation is in place.
const [
  { lsRuntimeEndpoint },
  { ensureLsEndpointDiscovered },
  { buildTelemetryPayload },
  { stopLocalBackgroundCacheRebuild },
  { flushAccountQuotaHistoryNow },
  { flushQuotaReservationStateNow },
  { flushSafetyMonitorStateNow },
  { flushAllEndpointCachesNow },
  {
    evaluateMetricStage,
    evaluatePromptCacheStatus,
    resolveCapsuleQuotaSlotPct,
  },
] = await Promise.all([
  import('../vendor/usage-monitor/sidecars/panel/backend/core/environment.mjs'),
  import('../vendor/usage-monitor/sidecars/panel/backend/upstream/discovery.mjs'),
  import('../vendor/usage-monitor/sidecars/panel/backend/telemetry/service.mjs'),
  import('../vendor/usage-monitor/sidecars/panel/backend/scanner/background-drain.mjs'),
  import('../vendor/usage-monitor/sidecars/panel/backend/quota/account-history.mjs'),
  import('../vendor/usage-monitor/sidecars/panel/backend/quota/reservation-tracker.mjs'),
  import('../vendor/usage-monitor/sidecars/panel/backend/safety/scanner.mjs'),
  import('../vendor/usage-monitor/sidecars/panel/backend/upstream/endpoints.mjs'),
  import('../vendor/usage-monitor/sidecars/panel/shared/telemetry-display-rules.mjs'),
]);

function canonicalizePath(rawPath) {
  const clean = String(rawPath || '').trim();
  if (!clean) return '';
  const normalized =
    process.platform === 'win32'
      ? resolve(clean).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
      : resolve(clean).replace(/\/+$/, '') || '/';
  try {
    const real = realpathSync(clean);
    return process.platform === 'win32'
      ? real.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
      : real.replace(/\/+$/, '') || '/';
  } catch {
    return normalized;
  }
}

function pathsMatchWorkspace(convWorkspacePath, workspaceCanonList) {
  if (!convWorkspacePath || workspaceCanonList.length === 0) return 0;
  const convCanon = canonicalizePath(convWorkspacePath);
  if (!convCanon) return 0;
  const sep = process.platform === 'win32' ? '\\' : '/';
  let bestScore = 0;
  for (const ws of workspaceCanonList) {
    if (!ws) continue;
    if (convCanon === ws) {
      return 3; // Exact workspace root match
    }
    if (convCanon.startsWith(ws + sep) || ws.startsWith(convCanon + sep)) {
      bestScore = Math.max(bestScore, 2); // Nested monorepo / subfolder match
    }
  }
  return bestScore;
}

function pickWorkspaceMatchedCascadeId(conversations, workspacePaths) {
  if (!Array.isArray(conversations) || conversations.length === 0) return { cascadeId: '', matchedWorkspace: false };
  const canonWorkspaces = (Array.isArray(workspacePaths) ? workspacePaths : [])
    .map(canonicalizePath)
    .filter(Boolean);

  if (canonWorkspaces.length > 0) {
    const scored = [];
    for (const c of conversations) {
      if (!c?.cascadeId) continue;
      const matchRank = pathsMatchWorkspace(c.workspacePath, canonWorkspaces);
      if (matchRank > 0) {
        scored.push({
          cascadeId: String(c.cascadeId),
          isRunning: Boolean(c.isRunning || Number(c.runningSubagentCount || 0) > 0),
          matchRank,
          lastModifiedMs: Number(c.lastModifiedMs || 0),
        });
      }
    }
    if (scored.length > 0) {
      scored.sort((a, b) => {
        if (a.isRunning !== b.isRunning) return a.isRunning ? -1 : 1;
        if (a.matchRank !== b.matchRank) return b.matchRank - a.matchRank;
        return b.lastModifiedMs - a.lastModifiedMs;
      });
      return { cascadeId: scored[0].cascadeId, matchedWorkspace: true };
    }
  }

  // Fallback: prefer any currently running conversation, otherwise newest conversation
  const running = conversations.find((c) => c?.cascadeId && (c.isRunning || Number(c.runningSubagentCount || 0) > 0));
  if (running) {
    return { cascadeId: String(running.cascadeId), matchedWorkspace: false };
  }
  return { cascadeId: String(conversations[0]?.cascadeId || ''), matchedWorkspace: false };
}

function projectSlimSparklineSteps(active, maxSteps = 28) {
  const rawSteps = Array.isArray(active?.recentSteps)
    ? active.recentSteps
    : Array.isArray(active?.sparklineSteps)
      ? active.sparklineSteps
      : [];
  const out = [];
  for (let i = 0; i < rawSteps.length && out.length < maxSteps; i += 1) {
    const st = rawSteps[i];
    if (!st || st.isFailedAttemptStep || st.isReverted) continue;
    const item = {};
    let hasAny = false;
    for (const key of ['tokPerSec', 'streamTokPerSec', 'ttftSec', 'costUsd', 'cacheHitPct', 'contextTokens']) {
      const val = Number(st[key]);
      if (Number.isFinite(val) && val >= 0) {
        item[key] = val;
        hasAny = true;
      }
    }
    if (hasAny) out.push(item);
  }
  return out;
}

function projectAgentSummary(ag) {
  if (!ag || typeof ag !== 'object') return null;
  return {
    agentId: ag.agentId || '',
    cascadeId: ag.cascadeId || '',
    isMain: Boolean(ag.isMain),
    agentKind: ag.agentKind || 'main',
    shortLabel: ag.shortLabel || ag.role || '',
    badgeText: ag.badgeText || '',
    role: ag.role || '',
    isRunning: Boolean(ag.isRunning),
    liveActivity: ag.liveActivity || null,
    stepCount: Number(ag.stepCount || 0),
    latestTokPerSec: ag.latestTokPerSec ?? null,
    lastKnownTokPerSec: ag.lastKnownTokPerSec ?? null,
    latestStreamTokPerSec: ag.latestStreamTokPerSec ?? null,
    avgTokPerSec: ag.avgTokPerSec ?? null,
    latestTtftSec: ag.latestTtftSec ?? null,
    lastKnownTtftSec: ag.lastKnownTtftSec ?? null,
    latestStepCostUsd: ag.latestStepCostUsd ?? null,
    sessionCostUsd: ag.sessionCostUsd ?? null,
    latestCacheHitPct: ag.latestCacheHitPct ?? null,
    sessionCacheHitPct: ag.sessionCacheHitPct ?? null,
    totalTokens: Number(ag.totalTokens || 0),
    activeModelShort: ag.activeModelShort || '',
    activeModelLabel: ag.activeModelLabel || '',
    context: ag.context
      ? {
          totalTokens: Number(ag.context.totalTokens || 0),
          limitTokens: Number(ag.context.compactionLimitTokens || ag.context.limitTokens || 0),
          usedPct: Number(ag.context.compactionUsedPct ?? ag.context.usedPct ?? 0),
          userInputTokens: Number(ag.context.userInputTokens || 0),
          assistantTokens: Number(ag.context.assistantTokens || 0),
          toolResultsTokens: Number(ag.context.toolResultsTokens || 0),
          subagentTokens: Number(ag.context.subagentTokens || 0),
          checkpointTokens: Number(ag.context.checkpointTokens || 0),
          systemToolsTokens: Number(ag.context.systemToolsTokens || 0),
          mcpToolsTokens: Number(ag.context.mcpToolsTokens || 0),
          skillsTokens: Number(ag.context.skillsTokens || 0),
          systemPromptTokens: Number(ag.context.systemPromptTokens || 0),
          userRulesTokens: Number(ag.context.userRulesTokens || 0),
          cachedTokens: Number(ag.context.cachedTokens || 0),
          freshInputTokens: Number(ag.context.freshInputTokens || 0),
        }
      : null,
  };
}

let lastAppliedLang = '';
const lastMatchedByWorkspace = new Map();
const MAX_WORKSPACE_HINT_CACHE = 32;

function rememberWorkspaceHint(wsKey, cascadeId) {
  if (!wsKey || !cascadeId) return;
  if (lastMatchedByWorkspace.has(wsKey)) {
    lastMatchedByWorkspace.delete(wsKey);
  } else if (lastMatchedByWorkspace.size >= MAX_WORKSPACE_HINT_CACHE) {
    const oldest = lastMatchedByWorkspace.keys().next().value;
    if (oldest !== undefined) lastMatchedByWorkspace.delete(oldest);
  }
  lastMatchedByWorkspace.set(wsKey, cascadeId);
}

function mergeSwitchedConversationPayload(basePayload, switched) {
  if (!switched?.activeConversation) return basePayload;
  const baseQuotas = basePayload?.quotas || null;
  const switchedQuotas = switched?.quotas || null;
  let mergedQuotas = baseQuotas;
  if (baseQuotas && switchedQuotas) {
    mergedQuotas = {
      ...baseQuotas,
      ...(switchedQuotas.activePool !== undefined ? { activePool: switchedQuotas.activePool } : {}),
      ...(switchedQuotas.weekly !== undefined ? { weekly: switchedQuotas.weekly } : {}),
    };
  } else if (!baseQuotas && switchedQuotas) {
    mergedQuotas = switchedQuotas;
  }
  return {
    ...basePayload,
    activeConversation: switched.activeConversation,
    runningConversations: switched.runningConversations || basePayload.runningConversations,
    quotas: mergedQuotas,
  };
}

function isSameCascadeId(a, b) {
  const sa = String(a || '').trim().toLowerCase();
  const sb = String(b || '').trim().toLowerCase();
  return Boolean(sa && sb && sa === sb);
}

async function handlePollRequest(params = {}) {
  const force = Boolean(params.force);
  const pinnedCascadeId = String(params.pinnedCascadeId || '').trim();
  const workspacePaths = Array.isArray(params.workspacePaths) ? params.workspacePaths : [];
  const requestedLang = String(params.language || 'auto').trim() || 'auto';

  if (requestedLang !== lastAppliedLang) {
    lastAppliedLang = requestedLang;
    ensureSafeWorkerSettings(requestedLang);
  }

  if (!lsRuntimeEndpoint.baseUrl || force) {
    await ensureLsEndpointDiscovered({ force }).catch(() => false);
  }

  const wsKey = workspacePaths.map((p) => String(p || '').trim()).filter(Boolean).join('\0');
  const hintedCascadeId = !pinnedCascadeId && wsKey ? lastMatchedByWorkspace.get(wsKey) || '' : '';
  const initialTargetId = pinnedCascadeId || hintedCascadeId;

  let payload = await buildTelemetryPayload(initialTargetId, force, {
    range: 'today',
    progressiveLocalSync: true,
  });

  const pinMatched = Boolean(
    pinnedCascadeId && isSameCascadeId(payload?.activeConversation?.cascadeId, pinnedCascadeId)
  );
  const pinnedSessionMissing = Boolean(pinnedCascadeId && !pinMatched);

  let matchedWorkspace = false;
  if ((!pinnedCascadeId || pinnedSessionMissing) && Array.isArray(payload?.conversations) && payload.conversations.length > 0) {
    const picked = pickWorkspaceMatchedCascadeId(payload.conversations, workspacePaths);
    matchedWorkspace = picked.matchedWorkspace;
    if (picked.cascadeId && !isSameCascadeId(picked.cascadeId, payload?.activeConversation?.cascadeId)) {
      const switched = await buildTelemetryPayload(picked.cascadeId, false, {
        range: 'today',
        scope: 'conversation',
        progressiveLocalSync: true,
      }).catch(() => null);
      payload = mergeSwitchedConversationPayload(payload, switched);
    }
    if (wsKey && picked.cascadeId && matchedWorkspace) {
      rememberWorkspaceHint(wsKey, picked.cascadeId);
    }
  }

  const ac = payload?.activeConversation || null;
  const capSource = ac?.aggregated || ac || {};
  const promptCacheEval = ac?.promptCache
    ? evaluatePromptCacheStatus(
        ac.promptCache,
        { ...(payload?.settings || {}), promptCacheAlertEnabled: true },
        Date.now()
      )
    : null;

  const quotas = payload?.quotas || null;
  const slotQuotas = {
    quota_auto: resolveCapsuleQuotaSlotPct(quotas, 'quota_auto'),
    gemini_5h: resolveCapsuleQuotaSlotPct(quotas, 'gemini_5h'),
    gemini_weekly: resolveCapsuleQuotaSlotPct(quotas, 'gemini_weekly'),
    argon_weekly: resolveCapsuleQuotaSlotPct(quotas, 'argon_weekly'),
    claude_5h: resolveCapsuleQuotaSlotPct(quotas, 'claude_5h'),
    claude_weekly: resolveCapsuleQuotaSlotPct(quotas, 'claude_weekly'),
  };

  const latestTps = capSource.latestTokPerSec ?? capSource.lastKnownTokPerSec ?? null;
  const latestTtft = capSource.latestTtftSec ?? capSource.lastKnownTtftSec ?? null;
  const usedCtxPct = Number(
    ac?.context?.compactionUsedPct ?? ac?.context?.usedPct ?? 0
  );

  const stages = {
    speed: evaluateMetricStage('speed', latestTps, payload?.settings).tier,
    ttft: evaluateMetricStage('ttft', latestTtft, payload?.settings).tier,
    context: evaluateMetricStage('context', usedCtxPct, payload?.settings).tier,
    quotaAuto: evaluateMetricStage('quota', slotQuotas.quota_auto, payload?.settings, {
      isRemainingPct: true,
    }).tier,
    cache: evaluateMetricStage('cache', capSource.latestCacheHitPct, payload?.settings).tier,
    cost: evaluateMetricStage('cost', capSource.latestStepCostUsd, payload?.settings).tier,
  };

  // Detect latest step anomaly if any
  const recentSteps = Array.isArray(ac?.recentSteps) ? ac.recentSteps : [];
  const topAnomaly = recentSteps[0]?.anomaly && Number(recentSteps[0].anomaly.count) > 0
    ? {
        primaryKind: String(recentSteps[0].anomaly.primaryKind || 'error'),
        count: Number(recentSteps[0].anomaly.count),
        severity: recentSteps[0].anomaly.severity === 'danger' ? 'danger' : 'warn',
      }
    : null;

  const hasLiveUserStatus = Boolean(
    payload?.account &&
      (payload.account.status === 'signedIn' ||
        payload.account.status === 'signedOut' ||
        payload.account.email)
  );
  const hasFreshOfficialQuotas = Boolean(
    payload?.quotas?.meta?.hasOfficialData &&
      !payload.quotas.meta.isStale &&
      !payload.quotas.meta.refreshFailed
  );
  const lsConnected = Boolean(lsRuntimeEndpoint.baseUrl && (hasLiveUserStatus || hasFreshOfficialQuotas));

  return {
    fetchedAtMs: Date.now(),
    lsConnected,
    lsAddress: lsConnected ? lsRuntimeEndpoint.addr || '' : '',
    matchedWorkspace,
    pinnedCascadeId: pinMatched ? pinnedCascadeId : '',
    pinnedSessionMissing,
    account: payload?.account || null,
    stages,
    slotQuotas,
    promptCacheEval,
    topAnomaly,
    runningConversations: (Array.isArray(payload?.runningConversations)
      ? payload.runningConversations
      : []
    ).slice(0, 8),
    conversations: (Array.isArray(payload?.conversations) ? payload.conversations : [])
      .slice(0, 30)
      .map((c) => ({
        cascadeId: c.cascadeId,
        title: c.title || '',
        workspaceName: c.workspaceName || '',
        workspacePath: c.workspacePath || '',
        stepCount: Number(c.totalStepCount ?? c.stepCount ?? 0),
        isRunning: Boolean(c.isRunning || Number(c.runningSubagentCount || 0) > 0),
        runningSubagentCount: Number(c.runningSubagentCount || 0),
        lastModifiedMs: Number(c.lastModifiedMs || 0),
        modelShort: c.modelShort || '',
        latestTokPerSec: c.latestTokPerSec ?? null,
        contextUsedPct: c.contextUsedPct ?? null,
        sessionCostUsd: c.sessionCostUsd ?? null,
      })),
    activeConversation: ac
      ? {
          cascadeId: ac.cascadeId || '',
          title: ac.title || '',
          isRunning: Boolean(capSource.isRunning || ac.isRunning),
          status: ac.status || '',
          liveActivity: capSource.liveActivity || ac.liveActivity || null,
          stepCount: Number(capSource.stepCount ?? ac.stepCount ?? 0),
          totalStepsAllAgents: Number(ac.totalStepsAllAgents ?? ac.stepCount ?? 0),
          hasSubagents: Boolean(ac.hasSubagents),
          subagentCount: Number(ac.subagentCount || 0),
          swarmCount: Number(ac.swarmCount || 0),
          latestTokPerSec: capSource.latestTokPerSec ?? null,
          lastKnownTokPerSec: capSource.lastKnownTokPerSec ?? null,
          latestStreamTokPerSec: capSource.latestStreamTokPerSec ?? null,
          avgTokPerSec: capSource.avgTokPerSec ?? null,
          latestTtftSec: capSource.latestTtftSec ?? null,
          lastKnownTtftSec: capSource.lastKnownTtftSec ?? null,
          avgTtftSec: capSource.ttftSummary?.avgSec ?? null,
          latestStepCostUsd: capSource.latestStepCostUsd ?? null,
          sessionCostUsd: capSource.sessionCostUsd ?? null,
          inputTokens: Number(capSource.inputTokens || 0),
          cacheReadTokens: Number(capSource.cacheReadTokens || 0),
          outputTokens: Number(capSource.outputTokens || 0),
          totalTokens: Number(capSource.totalTokens || 0),
          latestPromptTokens: Number(capSource.latestPromptTokens || 0),
          latestCacheHitPct: capSource.latestCacheHitPct ?? null,
          sessionCacheHitPct: capSource.sessionCacheHitPct ?? null,
          activeModelShort:
            capSource.activeModelShort ||
            ac.activeModelShort ||
            ac.promptCache?.modelLabel ||
            '',
          activeModelLabel:
            capSource.activeModelLabel ||
            ac.activeModelLabel ||
            ac.promptCache?.modelLabel ||
            '',
          context: projectAgentSummary({ context: ac.context })?.context || null,
          agents: (Array.isArray(ac.agents) ? ac.agents : [])
            .slice(0, 12)
            .map(projectAgentSummary)
            .filter(Boolean),
          sparklineSteps: projectSlimSparklineSteps(ac, 28),
        }
      : null,
    quotas: quotas
      ? {
          meta: quotas.meta || {},
          activePoolKey: quotas.activePool?.poolKey || '',
          pools: (Array.isArray(quotas.pools) ? quotas.pools : []).map((p) => {
            const rem5h = p.remainingPct ?? null;
            const remWk = p.weeklyRemainingPct ?? null;
            return {
              poolKey: p.poolKey || '',
              poolLabel: p.poolLabel || p.poolKey || '',
              poolName: p.poolName || p.poolLabel || '',
              family: p.family || '',
              isAvailable: p.isAvailable !== false,
              has5h: p.has5h !== false && rem5h !== null,
              hasWeekly: p.hasWeekly !== false && remWk !== null,
              remainingPct: rem5h,
              usedPct: p.usedPct ?? (rem5h !== null ? +(100 - Number(rem5h)).toFixed(1) : null),
              resetTime: p.resetTime || null,
              weeklyRemainingPct: remWk,
              weeklyUsedPct:
                p.weeklyUsedPct ?? (remWk !== null ? +(100 - Number(remWk)).toFixed(1) : null),
              weeklyResetTime: p.weeklyResetTime || null,
              reservedPct: Number(p.reservedPct || 0),
              safetyReviewUsedPct: Number(p.safetyReviewUsedPct || 0),
              externalUsedPct: Number(p.externalUsedPct || 0),
              weeklyReservedPct: Number(p.weeklyReservedPct || 0),
              weeklySafetyReviewUsedPct: Number(p.weeklySafetyReviewUsedPct || 0),
              weeklyExternalUsedPct: Number(p.weeklyExternalUsedPct || 0),
              cycle5h: p.cycle5h || null,
              cycleWeekly: p.cycleWeekly || null,
            };
          }),
        }
      : null,
    todayAccount: payload?.consumption?.account || null,
  };
}

let shuttingDown = false;
async function shutdownWorker() {
  if (shuttingDown) return;
  shuttingDown = true;
  const forceExit = setTimeout(() => process.exit(0), 1200);
  forceExit.unref?.();
  try {
    await stopLocalBackgroundCacheRebuild().catch(() => {});
    for (const fn of [
      flushAccountQuotaHistoryNow,
      flushQuotaReservationStateNow,
      flushSafetyMonitorStateNow,
      flushAllEndpointCachesNow,
    ]) {
      try {
        fn();
      } catch {
        // Ignore flush error on exit
      }
    }
  } finally {
    clearTimeout(forceExit);
    process.exit(0);
  }
}

let stdinBuf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  stdinBuf += chunk;
  let nlIdx;
  while ((nlIdx = stdinBuf.indexOf('\n')) >= 0) {
    const line = stdinBuf.slice(0, nlIdx).trim();
    stdinBuf = stdinBuf.slice(nlIdx + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg?.method === 'shutdown') {
      void shutdownWorker();
      return;
    }
    const id = msg?.id;
    if (id === undefined) continue;
    Promise.resolve()
      .then(async () => {
        if (msg.method === 'poll') {
          return await handlePollRequest(msg.params || {});
        }
        if (msg.method === 'ping') {
          return { ok: true, pid: process.pid };
        }
        throw new Error(`Unknown method: ${msg.method}`);
      })
      .then((result) => {
        process.stdout.write(`${JSON.stringify({ id, ok: true, result })}\n`);
      })
      .catch((err) => {
        process.stdout.write(
          `${JSON.stringify({ id, ok: false, error: String(err?.message || err || 'Worker error') })}\n`
        );
      });
  }
});

process.stdin.on('end', () => void shutdownWorker());
process.stdin.on('close', () => void shutdownWorker());
process.on('SIGTERM', () => void shutdownWorker());
process.on('SIGINT', () => void shutdownWorker());
process.stdin.resume();
