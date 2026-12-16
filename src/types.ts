export type SlotKey =
  | 'tps'
  | 'stream_tps'
  | 'avg_tps'
  | 'ttft'
  | 'context'
  | 'quota_auto'
  | 'gemini_5h'
  | 'gemini_weekly'
  | 'argon_weekly'
  | 'claude_5h'
  | 'claude_weekly'
  | 'cost'
  | 'session_cost'
  | 'cache_hit'
  | 'cache_ttl'
  | 'session_tokens';

export type HoverModuleKey = 'metrics' | 'context' | 'quotas' | 'live_tasks' | 'today';
export type QuotaDisplayMode = 'remaining' | 'used';
export type QuotaResetTimeFormat = 'relative' | 'exact';
export type ContextAgentMode = 'auto' | 'main';
export type ClickActionMode = 'menu' | 'refresh' | 'selectSession';
export type ResolvedLocale = 'zh-CN' | 'en-US';

export interface ExtensionConfig {
  enabled: boolean;
  slots: SlotKey[];
  showMiniBars: boolean;
  showRunningBadge: boolean;
  showModelInCapsule: boolean;
  alignment: 'right' | 'left';
  priority: number;
  refreshIntervalSec: number;
  language: 'auto' | 'zh-CN' | 'en-US';
  resolvedLocale: ResolvedLocale;
  quotaDisplayMode: QuotaDisplayMode;
  quotaResetTimeFormat: QuotaResetTimeFormat;
  contextAgentMode: ContextAgentMode;
  hoverModules: HoverModuleKey[];
  clickAction: ClickActionMode;
}

export interface LiveActivityInfo {
  phase?: string;
  toolName?: string;
  waitingApproval?: boolean;
  label?: string;
  detail?: string;
  stepProgress?: string;
  startedAtMs?: number;
}

export interface ContextBreakdown {
  totalTokens: number;
  limitTokens: number;
  usedPct: number;
  userInputTokens: number;
  assistantTokens: number;
  toolResultsTokens: number;
  subagentTokens: number;
  checkpointTokens: number;
  systemToolsTokens: number;
  mcpToolsTokens: number;
  skillsTokens: number;
  systemPromptTokens: number;
  userRulesTokens: number;
  cachedTokens: number;
  freshInputTokens: number;
}

export interface AgentSummary {
  agentId: string;
  cascadeId: string;
  isMain: boolean;
  agentKind: string;
  shortLabel: string;
  badgeText: string;
  role: string;
  isRunning: boolean;
  liveActivity: LiveActivityInfo | null;
  stepCount: number;
  latestTokPerSec: number | null;
  lastKnownTokPerSec: number | null;
  latestStreamTokPerSec: number | null;
  avgTokPerSec: number | null;
  latestTtftSec: number | null;
  lastKnownTtftSec: number | null;
  latestStepCostUsd: number | null;
  sessionCostUsd: number | null;
  latestCacheHitPct: number | null;
  sessionCacheHitPct: number | null;
  totalTokens: number;
  activeModelShort: string;
  activeModelLabel: string;
  context: ContextBreakdown | null;
}

export interface SparklineStep {
  tokPerSec?: number;
  streamTokPerSec?: number;
  ttftSec?: number;
  costUsd?: number;
  cacheHitPct?: number;
  contextTokens?: number;
}

export interface ActiveConversationSnapshot {
  cascadeId: string;
  title: string;
  isRunning: boolean;
  status: string;
  liveActivity: LiveActivityInfo | null;
  stepCount: number;
  totalStepsAllAgents: number;
  hasSubagents: boolean;
  subagentCount: number;
  swarmCount: number;
  latestTokPerSec: number | null;
  lastKnownTokPerSec: number | null;
  latestStreamTokPerSec: number | null;
  avgTokPerSec: number | null;
  latestTtftSec: number | null;
  lastKnownTtftSec: number | null;
  avgTtftSec: number | null;
  latestStepCostUsd: number | null;
  sessionCostUsd: number | null;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  latestPromptTokens: number;
  latestCacheHitPct: number | null;
  sessionCacheHitPct: number | null;
  activeModelShort: string;
  activeModelLabel: string;
  context: ContextBreakdown | null;
  agents: AgentSummary[];
  sparklineSteps: SparklineStep[];
}

export interface RunningSubagentItem {
  agentId?: string;
  cascadeId?: string;
  agentKind?: string;
  shortLabel?: string;
  role?: string;
  isRunning?: boolean;
  liveActivity?: LiveActivityInfo | null;
  contextUsedPct?: number | null;
}

export interface RunningConversationItem {
  cascadeId: string;
  title: string;
  isCurrentSelected?: boolean;
  isMainRunning?: boolean;
  isRunning: boolean;
  stepCount: number;
  totalStepCount?: number;
  mainActivity?: LiveActivityInfo | null;
  runningSubagentCount: number;
  runningSwarmCount?: number;
  subagents?: RunningSubagentItem[];
  modelShort?: string;
  latestTokPerSec?: number | null;
  contextUsedPct?: number | null;
  sessionCostUsd?: number | null;
}

export interface ConversationListItem {
  cascadeId: string;
  title: string;
  workspaceName: string;
  workspacePath: string;
  stepCount: number;
  isRunning: boolean;
  runningSubagentCount: number;
  lastModifiedMs: number;
  modelShort: string;
  latestTokPerSec: number | null;
  contextUsedPct: number | null;
  sessionCostUsd: number | null;
}

export interface QuotaCycleSummary {
  calls?: number;
  tokens?: number;
  costUsd?: number;
}

export interface QuotaPoolItem {
  poolKey: string;
  poolLabel: string;
  poolName: string;
  family: string;
  isAvailable: boolean;
  has5h: boolean;
  hasWeekly: boolean;
  remainingPct: number | null;
  usedPct: number | null;
  resetTime: string | null;
  weeklyRemainingPct: number | null;
  weeklyUsedPct: number | null;
  weeklyResetTime: string | null;
  reservedPct: number;
  safetyReviewUsedPct: number;
  externalUsedPct: number;
  weeklyReservedPct: number;
  weeklySafetyReviewUsedPct: number;
  weeklyExternalUsedPct: number;
  cycle5h: QuotaCycleSummary | null;
  cycleWeekly: QuotaCycleSummary | null;
}

export interface PromptCacheEval {
  state?: 'disabled' | 'idle' | 'warm' | 'expiring' | 'expired' | string;
  shouldAlert?: boolean;
  remainingSec?: number;
  ttlSec?: number;
  contextPct?: number;
  contextTokens?: number;
  modelLabel?: string;
  modelFamily?: string;
  title?: string;
  cycleKey?: string;
}

export interface TodayAccountSummary {
  calls: number;
  conversationsCount: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  responseTokens: number;
  totalTokens: number;
  costUsd: number;
  savedCostUsd: number;
  cacheHitPct: number;
}

export interface StatusTelemetrySnapshot {
  fetchedAtMs: number;
  lsConnected: boolean;
  lsAddress: string;
  matchedWorkspace: boolean;
  pinnedCascadeId: string;
  pinnedSessionMissing?: boolean;
  account: {
    status: string;
    email: string;
    name: string;
    tierId?: string;
    tierName?: string;
    tierMultiplier?: string;
    planName?: string;
    aiCredits?: number | null;
    totalConversations?: number;
  } | null;
  stages: {
    speed: string;
    ttft: string;
    context: string;
    quotaAuto: string;
    cache: string;
    cost: string;
  };
  slotQuotas: {
    quota_auto: number | null;
    gemini_5h: number | null;
    gemini_weekly: number | null;
    argon_weekly: number | null;
    claude_5h: number | null;
    claude_weekly: number | null;
  };
  promptCacheEval: PromptCacheEval | null;
  topAnomaly: {
    primaryKind: string;
    count: number;
    severity: 'danger' | 'warn';
  } | null;
  runningConversations: RunningConversationItem[];
  conversations: ConversationListItem[];
  activeConversation: ActiveConversationSnapshot | null;
  quotas: {
    meta: {
      fetchedAtMs?: number;
      hasOfficialData?: boolean;
      isStale?: boolean;
      refreshFailed?: boolean;
      error?: string | null;
    };
    activePoolKey: string;
    pools: QuotaPoolItem[];
  } | null;
  todayAccount: TodayAccountSummary | null;
}
