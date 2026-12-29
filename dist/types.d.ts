import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Context } from '@deepseek-ai/cordis';
/** Three-tier hierarchical memory classification. */
export type MemoryTier = 'L0' | 'L1' | 'L2';
/** Semantic category of a memory item. */
export type MemoryCategory = 'rule' | 'decision' | 'pitfall' | 'todo' | 'preference' | 'fact' | 'experience';
/** Visibility scope of a memory item. */
export type MemoryScope = 'global' | 'workspace';
/** Tracked chat session metadata with per-chat memory controls. */
export interface ChatSessionInfo {
    readonly sessionId: string;
    readonly workspaceId: string;
    readonly title: string;
    readonly memoryPaused: boolean;
    readonly personaOverride: string | null;
    readonly lastSeenAt: number;
    readonly summary?: string | null;
}
/** Read-only reference to a recent session; never persisted as a memory automatically. */
export interface HistoricalReference {
    readonly kind: 'history_reference';
    readonly sessionId: string;
    readonly workspaceId: string;
    readonly title: string;
    readonly summary: string;
    readonly occurredAt: number;
    readonly ref: {
        readonly sessionId: string;
    };
}
/** Lifecycle status supporting supersession chains and soft-delete recycle bin. */
export type MemoryStatus = 'active' | 'superseded' | 'trashed';
/** Where a memory came from; used to separate confirmed facts from extracted history. */
export type MemorySourceKind = 'user_confirmed' | 'session_summary' | 'tool_result' | 'inferred' | 'imported' | 'legacy' | 'external_tool';
/** Condition-triggered future reminder (PRO-MEMORY prospective intention). */
export interface ProspectiveTrigger {
    readonly keywords?: readonly string[];
    readonly pathPattern?: string;
    readonly afterTs?: number;
    readonly fired?: boolean;
}
/** Lightweight memory system observability metrics (zero hot-path sync writes). */
export interface MemoryObservabilityMetrics {
    readonly totalQueries: number;
    readonly hitQueries: number;
    readonly hitRatePercent: number | null;
    readonly hitRateStatus: 'warming' | 'low' | 'healthy' | 'high';
    readonly helpfulTotal: number;
    readonly harmfulTotal: number;
    readonly helpfulRatePercent: number | null;
    readonly growthLast7d: number;
    readonly prospectivePending: number;
    readonly taintedCount: number;
}
/** Immutable revision action recorded in memory_revisions audit table. */
export type RevisionAction = 'create' | 'merge' | 'supersede' | 'trash' | 'restore' | 'rollback' | 'archive';
/** Dual-gear hybrid compute mode: 'fast' (0 extra LLM calls) or 'smart' (local pre-filter + bounded AI verdict). */
export type EngineMode = 'fast' | 'smart';
/** Supported Web UI display languages. */
export type UiLanguage = 'zh' | 'en';
/** Focus Mode / Persona profile for one-click brain switching. */
export interface PersonaMode {
    readonly id: string;
    readonly icon: string;
    readonly nameZh: string;
    readonly nameEn: string;
    readonly builtin: boolean;
    readonly sortOrder: number;
    readonly createdAt: number;
}
/** Observed user style/habit suggestion awaiting one-click confirmation. */
export interface HabitSuggestion {
    readonly habitKey: string;
    readonly profile: string;
    readonly count: number;
    readonly titleZh: string;
    readonly titleEn: string;
    readonly ruleZh: string;
    readonly ruleEn: string;
    readonly status: 'observing' | 'pending' | 'accepted' | 'dismissed';
    readonly updatedAt: number;
}
/** Detected clash between two active rules awaiting side-by-side resolution. */
export interface RuleConflict {
    readonly id: string;
    readonly profile: string;
    readonly leftMemoryId: string;
    readonly rightMemoryId: string;
    readonly topicZh: string;
    readonly topicEn: string;
    readonly reasonZh: string;
    readonly reasonEn: string;
    readonly status: 'pending' | 'resolved_left' | 'resolved_right' | 'dismissed';
    readonly createdAt: number;
    readonly resolvedAt: number | null;
}
/** One tool execution step recorded for failure -> recovery pitfall detection. */
export interface ToolStepRecord {
    readonly sessionId?: string;
    readonly workspaceId?: string;
    readonly toolName: string;
    readonly isError: boolean;
    readonly summary: string;
    readonly timestamp?: number;
}
/** Auto-extracted memory waiting for user confirmation when review-before-save is enabled. */
export interface PendingMemoryReview {
    readonly id: string;
    readonly profile: string;
    readonly workspaceId: string;
    readonly tier: MemoryTier;
    readonly category: MemoryCategory;
    readonly scope: MemoryScope;
    readonly personaId: string;
    readonly title: string;
    readonly content: string;
    readonly pitfallTrigger: string | null;
    readonly pitfallFix: string | null;
    readonly tags: readonly string[];
    readonly confidence: number;
    readonly sourceSessionId: string | null;
    readonly sourceKind: MemorySourceKind;
    readonly topicKey: string | null;
    readonly supersedesId: string | null;
    readonly sessionOnly: boolean;
    readonly confirmed: boolean;
    readonly lastValidatedAt: number | null;
    readonly targetRevision: number | null;
    readonly createdAt: number;
}
/** Lightweight plain-language activity feed entry kinds. */
export type ActivityKind = 'saved' | 'updated' | 'paused' | 'resumed' | 'trashed' | 'restored' | 'pitfall_prevented' | 'privacy_masked' | 'master_toggled';
/** Plain-language recent activity log entry shown in the Activity modal. */
export interface ActivityLogEntry {
    readonly id: number;
    readonly kind: ActivityKind;
    readonly title: string;
    readonly detailZh: string;
    readonly detailEn: string;
    readonly createdAt: number;
}
/** Core persisted memory record. */
export interface MemoryRecord {
    readonly id: string;
    readonly tier: MemoryTier;
    readonly category: MemoryCategory;
    readonly scope: MemoryScope;
    readonly workspaceId: string;
    readonly projectKey: string | null;
    readonly profile: string;
    readonly personaId: string;
    readonly topicKey: string | null;
    readonly title: string;
    readonly content: string;
    readonly summary: string;
    readonly pitfallTrigger: string | null;
    readonly pitfallFix: string | null;
    readonly preventedCount: number;
    readonly tags: readonly string[];
    readonly fingerprint: string;
    readonly confidence: number;
    readonly importance: number;
    readonly hitCount: number;
    readonly revision: number;
    readonly status: MemoryStatus;
    readonly supersedesId: string | null;
    readonly supersededBy: string | null;
    readonly changeReason: string | null;
    readonly sourceSessionId: string | null;
    readonly sourceKind: MemorySourceKind;
    readonly confirmed: boolean;
    readonly lastValidatedAt: number | null;
    readonly sessionOnly: boolean;
    readonly paused: boolean;
    readonly redactionCount: number;
    readonly createdAt: number;
    readonly updatedAt: number;
    readonly lastAccessedAt: number;
    readonly trashedAt: number | null;
    readonly expiresAt: number | null;
    readonly followupDone?: boolean;
    readonly errSigHi?: number | null;
    readonly errSigLo?: number | null;
    readonly helpfulCount?: number;
    readonly harmfulCount?: number;
    readonly tainted?: boolean;
    readonly triggerCondition?: ProspectiveTrigger | null;
}
/** Audit trail entry for memory mutations. */
export interface MemoryRevision {
    readonly id: number;
    readonly memoryId: string;
    readonly action: RevisionAction;
    readonly prevStatus: MemoryStatus | null;
    readonly nextStatus: MemoryStatus;
    readonly relatedMemoryId: string | null;
    readonly reason: string | null;
    readonly createdAt: number;
}
/** Input payload for creating or updating a memory. */
export interface UpsertMemoryInput {
    tier?: MemoryTier;
    category?: MemoryCategory;
    scope?: MemoryScope;
    workspaceId?: string;
    projectKey?: string | null;
    profile?: string;
    personaId?: string;
    topicKey?: string | null;
    title: string;
    content: string;
    summary?: string;
    pitfallTrigger?: string | null;
    pitfallFix?: string | null;
    tags?: string[];
    confidence?: number;
    importance?: number;
    supersedesId?: string | null;
    changeReason?: string | null;
    sourceSessionId?: string | null;
    sourceKind?: MemorySourceKind;
    confirmed?: boolean;
    lastValidatedAt?: number | null;
    sessionOnly?: boolean;
    paused?: boolean;
    privacyModeOverride?: 'redact' | 'reject';
    skipConflictCheck?: boolean;
    allowScopeMigration?: boolean;
    allowUnconfirmedSupersede?: boolean;
    expiresAt?: number | null;
    ttlDays?: number | null;
    tainted?: boolean;
    triggerCondition?: ProspectiveTrigger | null;
}
/** Structured outcome of an upsert operation. */
export interface UpsertMemoryResult {
    readonly outcome: 'created' | 'merged' | 'superseded';
    readonly record: MemoryRecord;
    readonly supersededRecord?: MemoryRecord;
    readonly redactions: readonly RedactionFinding[];
}
/** A single DLP redaction finding. */
export interface RedactionFinding {
    readonly rule: string;
    readonly count: number;
    readonly preview: string;
}
/** Hybrid search options. */
export interface SearchOptions {
    readonly query: string;
    readonly workspaceId?: string;
    readonly projectKey?: string | null;
    readonly profile?: string;
    readonly personaId?: string;
    readonly tiers?: readonly MemoryTier[];
    readonly categories?: readonly MemoryCategory[];
    readonly scope?: MemoryScope | 'all';
    readonly sessionId?: string | null;
    readonly onlySessionMemories?: boolean;
    readonly includeHistory?: boolean;
    readonly includePaused?: boolean;
    readonly includeExpired?: boolean;
    readonly limit?: number;
    readonly minConfidence?: number;
    readonly now?: number;
    readonly recordHits?: boolean;
}
/** Breakdown of individual retrieval arm contributions for observability. */
export interface SearchArmScores {
    readonly unicodeRank: number | null;
    readonly trigramRank: number | null;
    readonly cjkGramRank: number | null;
    readonly likeRank: number | null;
    readonly rrfScore: number;
    readonly semanticScore: number;
    readonly effectiveConfidence: number;
    readonly scopeBoost: number;
    readonly relGap?: number;
    readonly zScore?: number;
    readonly retrievalLayer?: 'lexical' | 'semantic_proposal';
    readonly phoneticFallback?: boolean;
}
export interface KnownGoodSnapshotInfo {
    readonly createdAt: number;
    readonly reason: 'tidy' | 'import' | 'manual';
    readonly memoryCount: number;
    readonly bytes: number;
}
/** Single ranked memory search result. */
export interface SearchResult {
    readonly record: MemoryRecord;
    readonly score: number;
    readonly breakdown: SearchArmScores;
}
/** Maintenance / garbage collection statistics. */
export interface MaintenanceReport {
    readonly evaluated: number;
    readonly archived: number;
    readonly purged: number;
    readonly promoted: number;
    readonly demoted: number;
    readonly durationMs: number;
}
/** Overall store telemetry summary. */
export interface StoreStats {
    readonly total: number;
    readonly byStatus: Record<MemoryStatus, number>;
    readonly byTier: Record<MemoryTier, number>;
    readonly byScope: Record<MemoryScope, number>;
    readonly totalRedactions: number;
    readonly dbPath: string;
    readonly bySourceKind?: Partial<Record<MemorySourceKind, number>>;
    readonly unconfirmedActive?: number;
}
/** Compact provenance audit entry used by the UI and integration checks. */
export interface MemoryAuditEntry {
    readonly id: string;
    readonly title: string;
    readonly sourceKind: MemorySourceKind;
    readonly confirmed: boolean;
    readonly topicKey: string | null;
    readonly status: MemoryStatus;
    readonly createdAt: number;
    readonly updatedAt: number;
}
/** Turn payload passed to the asynchronous distiller. */
export interface DistillTurnPayload {
    readonly sessionId?: string;
    readonly workspaceId: string;
    readonly projectKey?: string | null;
    readonly profile: string;
    readonly userText: string;
    readonly assistantText?: string;
    readonly toolSummaries?: readonly string[];
    readonly toolSteps?: readonly ToolStepRecord[];
    readonly deferPersistence?: boolean;
    readonly forcePersistence?: boolean;
}
/** Candidate structured memory produced by distillation. */
export interface DistilledCandidate {
    readonly action: 'add' | 'supersede' | 'skip';
    readonly tier: MemoryTier;
    readonly category: MemoryCategory;
    readonly scope: MemoryScope;
    readonly topicKey?: string | null;
    readonly title: string;
    readonly content: string;
    readonly summary: string;
    readonly tags: string[];
    readonly confidence: number;
    readonly reason?: string;
}
/** Result of a distillation run. */
export interface DistillResult {
    readonly skipped: boolean;
    readonly reason?: string;
    readonly persisted: readonly UpsertMemoryResult[];
    readonly forgottenIds?: readonly string[];
}
/** Purpose of an internal Smart-mode LLM call. */
export type LlmUsagePurpose = 'distill' | 'pitfall' | 'conflict' | 'recall' | 'enrich';
/** Persisted single LLM call record for memory organization transparency. */
export interface LlmUsageRecord {
    readonly id: number;
    readonly purpose: LlmUsagePurpose;
    readonly provider: string;
    readonly model: string;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly totalTokens: number;
    readonly estimated: boolean;
    readonly createdAt: number;
}
/** Per-model cumulative token usage breakdown. */
export interface LlmModelUsageSummary {
    readonly provider: string;
    readonly model: string;
    readonly calls: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly totalTokens: number;
    readonly lastUsedAt: number;
}
/** Available model discovered from DSH host or observed session routes. */
export interface AvailableModelInfo {
    readonly provider: string;
    readonly model: string;
    readonly label?: string;
}
/** Overall LLM token & model usage summary exposed to the UI. */
export interface LlmUsageSummary {
    readonly totalCalls: number;
    readonly totalInputTokens: number;
    readonly totalOutputTokens: number;
    readonly totalTokens: number;
    readonly selectedModel: {
        readonly provider: string;
        readonly model: string;
    } | null;
    readonly currentModel: {
        readonly provider: string;
        readonly model: string;
    } | null;
    readonly byModel: readonly LlmModelUsageSummary[];
    readonly recent: readonly LlmUsageRecord[];
}
/** Optional LLM adapter interface for Stage-B background distillation and Smart-mode micro-verdicts. */
export interface DistillLlmAdapter {
    completeJson(systemPrompt: string, userPrompt: string, signal?: AbortSignal, maxTokens?: number): Promise<string>;
    getActiveRoute?(): {
        readonly provider: string;
        readonly model: string;
    } | null;
    getLastCallUsage?(): {
        readonly provider: string;
        readonly model: string;
        readonly inputTokens: number;
        readonly outputTokens: number;
        readonly estimated: boolean;
    } | null;
}
export interface DshTextBlock {
    readonly type: 'text';
    readonly text: string;
}
export interface DshUserMessage {
    readonly id?: string;
    readonly role: 'user';
    readonly content: readonly DshTextBlock[] | string;
    readonly source?: {
        readonly kind: string;
        readonly form?: string;
        readonly sections?: readonly {
            readonly name: string;
            readonly text: string;
        }[];
        readonly [key: string]: unknown;
    };
}
export interface DshAssembleContext {
    readonly session?: {
        readonly id?: string;
        readonly cwd?: string;
        readonly header?: {
            readonly cwd?: string;
        };
    };
    readonly agent?: {
        readonly id?: string;
        readonly session?: {
            readonly id?: string;
            readonly cwd?: string;
        };
    };
    readonly scope?: unknown;
    readonly signal?: AbortSignal;
}
export interface DshPromptSection {
    readonly name: string;
    readonly order: number;
    readonly text: string | ((context: DshAssembleContext) => string);
    readonly interpolate?: boolean;
    readonly replacement?: string;
    readonly retirement?: string;
}
export interface DshPromptContext {
    readonly name: string;
    readonly order: number;
    readonly text: string | ((context: DshAssembleContext) => string);
    readonly interpolate?: boolean;
    readonly required?: boolean;
}
export interface DshSystemPromptService {
    section(section: DshPromptSection): () => void;
    context(context: DshPromptContext): () => void;
}
export interface DshToolRunContext {
    readonly sessionId?: string;
    readonly cwd?: string;
    readonly signal?: AbortSignal;
    readonly agent?: {
        readonly id?: string;
        readonly session?: {
            readonly id?: string;
            readonly cwd?: string;
            readonly header?: {
                readonly origin?: string;
                readonly cwd?: string;
            };
        };
    };
}
export interface DshPostExecuteContext {
    readonly name: string;
    readonly args?: unknown;
    readonly cwd?: string;
    readonly sessionId?: string;
    readonly agent?: {
        readonly id?: string;
        readonly session?: {
            readonly id?: string;
            readonly cwd?: string;
            readonly header?: {
                readonly origin?: string;
                readonly cwd?: string;
            };
        };
    };
}
export interface DshPostExecuteResult {
    readonly isError?: boolean;
    readonly content?: Array<{
        readonly type: string;
        readonly text?: string;
    }> | string;
    readonly value?: unknown;
}
export interface DshPostExecuteDecision {
    readonly kind: string;
    readonly content?: Array<{
        readonly type: string;
        readonly text?: string;
    }>;
    readonly value?: unknown;
    readonly [key: string]: unknown;
}
export interface DshToolDefinition<TArgs = Record<string, unknown>, TOut = unknown> {
    readonly name: string;
    readonly description: string;
    readonly parameters: Record<string, unknown>;
    readonly host?: 'bound' | 'explicit' | 'independent';
    readonly output?: {
        readonly schema: Record<string, unknown>;
        render(args: TArgs, value: TOut): DshTextBlock[];
    };
    readonly guidance?: {
        readonly section?: string;
        readonly order: string | number;
        readonly text: string | ((available: readonly string[]) => string);
        readonly retirement?: string;
    };
    isConcurrencySafe?(args: TArgs): boolean;
    execute(args: TArgs, exec?: DshToolRunContext): Promise<TOut>;
}
export interface DshWebServerRoute {
    readonly kind: 'exact' | 'prefix';
    readonly path: string;
    readonly auth?: 'required' | 'anonymous';
    readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
}
export interface DshWebServerService {
    register(route: DshWebServerRoute): () => void;
}
export interface DshConnectionService {
    requestRejection?(req: IncomingMessage): number | undefined;
    admit?(...args: unknown[]): unknown;
}
export interface DshSessionQueryService {
    listSessions(signal?: AbortSignal): Promise<Array<{
        header: {
            id: string;
            createdAt?: number;
            cwd?: string;
            origin?: string;
        };
        live?: boolean;
        persisted?: boolean;
        archived?: boolean;
        pinned?: boolean;
        blank?: boolean;
        isEmpty?: boolean;
        empty?: boolean;
        turnCount?: number;
        messageCount?: number;
        sessionListMetadata?: {
            blank?: boolean;
            lastPromptAt?: number | null;
        };
        updatedAt?: number;
        lastActivityAt?: number;
        lastEventAt?: number;
    }>>;
    readTitleSnapshots?(sessionIds: readonly string[], signal?: AbortSignal): Promise<Array<{
        sessionId: string;
        status: 'fulfilled' | 'rejected';
        value?: {
            session?: {
                id?: string;
                createdAt?: number;
                cwd?: string;
            };
            title?: string | {
                title?: string;
                text?: string;
                value?: string;
            } | null;
            blank?: boolean;
        };
    }>>;
}
export interface DshToolsService {
    register(tool: DshToolDefinition<any, any>): () => void;
}
/** Human-friendly folder metadata mapped from an internal workspace key. */
export interface WorkspaceFolderInfo {
    readonly workspaceId: string;
    readonly folderName: string;
    readonly folderPath: string;
    readonly lastSeenAt: number;
}
/** Result of one-click workspace tidy (duplicate merge + stale archive + recycle purge + dream consolidation). */
export interface TidyReport {
    readonly merged: number;
    readonly archived: number;
    readonly purged: number;
    readonly promoted: number;
    readonly demoted: number;
    readonly durationMs: number;
}
/** Runtime privacy protection state exposed to the visual panel. */
export interface PrivacyShieldState {
    readonly enabled: boolean;
    readonly mode: 'redact' | 'reject';
    readonly totalRedactions: number;
}
export type DshPreStepDecision = {
    readonly kind: 'reject';
} | {
    readonly kind: 'enter';
    readonly messages: DshUserMessage[];
    readonly startsRequestSeries?: true;
};
export interface DshPreStepPayload {
    readonly agent?: {
        readonly id?: string;
        readonly session?: {
            readonly id?: string;
            readonly cwd?: string;
            readonly header?: {
                readonly origin?: string;
                readonly cwd?: string;
            };
        };
        readonly model?: {
            current?(): {
                readonly provider?: string;
                readonly model?: string;
            } | undefined;
        };
        readonly options?: {
            readonly provider?: string;
            readonly model?: string;
        };
    };
    readonly messages: DshUserMessage[];
    readonly turn: number;
    readonly step: number;
    readonly signal?: AbortSignal;
}
export interface DshTurnStoppingPayload {
    readonly agent?: {
        readonly id?: string;
        readonly session?: {
            readonly id?: string;
            readonly cwd?: string;
            readonly header?: {
                readonly origin?: string;
                readonly cwd?: string;
            };
            readonly events?: readonly unknown[];
        };
        readonly model?: {
            current?(): {
                readonly provider?: string;
                readonly model?: string;
            } | undefined;
        };
        readonly options?: {
            readonly provider?: string;
            readonly model?: string;
        };
    };
    readonly turn: number;
    readonly signal?: AbortSignal;
    readonly userText?: string;
    readonly assistantText?: string;
}
export interface DshLlmService {
    listProviders?(): unknown;
    listConfigurableProviders?(): unknown;
    listModels?(provider?: string): unknown;
    complete?(request: {
        system?: string;
        prompt: string;
        maxTokens?: number;
        signal?: AbortSignal;
    }): Promise<string | {
        text?: string;
        content?: string;
    }>;
    stream?(options: {
        provider: string;
        model: string;
        system?: string;
        messages: Array<{
            role: 'user';
            content: Array<{
                type: 'text';
                text: string;
            }>;
        }>;
        maxTokens?: number;
        signal?: AbortSignal;
    }): AsyncIterable<{
        type?: string;
        text?: string;
        inputTokens?: number;
        outputTokens?: number;
        promptTokens?: number;
        completionTokens?: number;
        prompt_tokens?: number;
        completion_tokens?: number;
        usage?: {
            inputTokens?: number;
            outputTokens?: number;
            promptTokens?: number;
            completionTokens?: number;
            prompt_tokens?: number;
            completion_tokens?: number;
        };
    }>;
}
export interface DshSessionsRegistryService {
    list?(): unknown;
    values?(): Iterable<unknown>;
    [Symbol.iterator]?(): Iterator<unknown>;
}
export interface DshWorkspaceRegistryService {
    readonly archivedSessionIds?: readonly string[];
    readonly pinnedSessionIds?: readonly string[];
    readonly workspaces?: unknown;
    listWorkspaces?(): unknown;
}
export type EmbeddingPreset = 'local' | 'ollama-bge-m3' | 'ollama-nomic' | 'openai-compatible';
export interface RuntimeEmbeddingSettings {
    readonly provider: 'local-hash' | 'openai-compatible';
    readonly preset: EmbeddingPreset;
    readonly endpoint: string;
    readonly model: string;
    readonly apiKeyEnv: string;
    readonly dimensions: number;
}
export interface RuntimeEmbeddingStatus extends RuntimeEmbeddingSettings {
    readonly isLocalEndpoint: boolean;
    readonly signature: string;
}
export type SoulSeedType = 'partner' | 'witty_friend' | 'gentle_confidant' | 'custom';
export type SoulRapportMode = 'natural' | 'instant_close';
export type SoulRapportStage = 'stranger' | 'familiar' | 'close';
export type SoulBanterLevel = 'restrained' | 'natural' | 'lively';
export type SoulPushbackLevel = 'gentle' | 'candid' | 'sharp';
export type TurnMood = 'urgent' | 'relaxed' | 'neutral';
export interface SoulTrait {
    readonly id: string;
    readonly key: string;
    readonly text: string;
    readonly origin: 'evolved' | 'manual';
    readonly reason?: string;
    readonly createdAt: number;
}
export interface SoulSignals {
    directTurns: number;
    lateNightTurns: number;
    relaxedTurns: number;
    technicalTurns: number;
    correctionCount: number;
    humorHits: number;
    concisePraise: number;
}
export interface SoulProfile {
    readonly personaId: string;
    readonly enabled: boolean;
    readonly seedType: SoulSeedType;
    readonly customSeedText: string;
    readonly rapportMode: SoulRapportMode;
    readonly rapportStage: SoulRapportStage;
    readonly banterLevel: SoulBanterLevel;
    readonly pushbackLevel: SoulPushbackLevel;
    readonly interactionTurns: number;
    readonly pendingTurns: number;
    readonly positiveSignals: number;
    readonly jointPitfallFixes: number;
    readonly memoryHits: number;
    readonly traits: readonly SoulTrait[];
    readonly dismissedTraitKeys: readonly string[];
    readonly userPortrait: string;
    readonly portraitLocked: boolean;
    readonly signals: SoulSignals;
    readonly lastCrystallizedAt: number | null;
    readonly createdAt: number;
    readonly updatedAt: number;
}
export interface SoulInteractionDelta {
    readonly turns?: number;
    readonly positiveSignals?: number;
    readonly jointPitfallFixes?: number;
    readonly memoryHits?: number;
    readonly lateNight?: boolean;
    readonly relaxed?: boolean;
    readonly technical?: boolean;
    readonly correction?: boolean;
    readonly humorHit?: boolean;
    readonly concisePraise?: boolean;
}
/** Public Cordis service contract exposed as `ctx.memoryCortex`. */
export interface MemoryCortexApi {
    readonly disposed: boolean;
    readonly workspaceId: string;
    readonly projectMemoryKey: string;
    readonly profile: string;
    readonly webUiUrl: string | null;
    resolveWorkspaceId(cwd?: string): string;
    resolveProjectMemoryKey(cwd?: string): string;
    registerWorkspace(cwd: string): string;
    listWorkspaces(): WorkspaceFolderInfo[];
    mergeWorkspace(fromWorkspaceId: string, toWorkspaceId: string): {
        movedMemories: number;
        movedSessions: number;
    };
    getEmbeddingSettings(): RuntimeEmbeddingStatus;
    updateEmbeddingSettings(next: Partial<RuntimeEmbeddingSettings>): RuntimeEmbeddingStatus;
    detectEmbeddingDimensions(probe: {
        endpoint: string;
        model?: string;
        apiKeyEnv?: string;
    }): Promise<{
        ok: boolean;
        dimensions?: number;
        error?: string;
    }>;
    reindexEmbeddings(): Promise<{
        reindexed: number;
        skipped: number;
    }>;
    registerSession(input: {
        sessionId: string;
        workspaceId?: string;
        title?: string;
        isExplicitTitle?: boolean;
        lastSeenAt?: number;
        sortOrder?: number;
        archived?: boolean;
    }): ChatSessionInfo;
    markMissingSessionsArchived(activeIds: ReadonlySet<string>): void;
    listSessions(workspaceId?: string): ChatSessionInfo[];
    getSessionSettings(sessionId: string): ChatSessionInfo | null;
    updateSessionSettings(sessionId: string, patch: {
        title?: string;
        memoryPaused?: boolean;
        personaOverride?: string | null;
    }): ChatSessionInfo | null;
    syncHostSessions(force?: boolean): Promise<number>;
    getEngineMode(): EngineMode;
    setEngineMode(mode: EngineMode): EngineMode;
    getMasterEnabled(): boolean;
    setMasterEnabled(enabled: boolean): boolean;
    getReferenceChatHistory(): boolean;
    setReferenceChatHistory(enabled: boolean): boolean;
    updateSessionSummary(sessionId: string, summary: string, workspaceId?: string): ChatSessionInfo | null;
    listRecentSessionSummaries(options?: {
        workspaceId?: string;
        excludeSessionId?: string | null;
        limit?: number;
        maxAgeDays?: number;
        now?: number;
    }): ChatSessionInfo[];
    listHistoricalReferences(options?: {
        workspaceId?: string;
        excludeSessionId?: string | null;
        limit?: number;
        maxAgeDays?: number;
        now?: number;
    }): HistoricalReference[];
    setMemoryPaused(id: string, paused: boolean): MemoryRecord | null;
    listActivity(limit?: number): ActivityLogEntry[];
    logActivity(entry: {
        kind: ActivityKind;
        title: string;
        detailZh: string;
        detailEn: string;
    }): void;
    getLlmUsage(limit?: number): LlmUsageSummary;
    resetLlmUsage(): void;
    getSmartModel(): {
        provider: string;
        model: string;
    } | null;
    setSmartModel(model: {
        provider: string;
        model: string;
    } | null): {
        provider: string;
        model: string;
    } | null;
    listAvailableModels(force?: boolean): Promise<AvailableModelInfo[]>;
    getUiLanguage(): UiLanguage;
    setUiLanguage(lang: UiLanguage): UiLanguage;
    getShowSoulTab(): boolean;
    setShowSoulTab(enabled: boolean): boolean;
    getSoulProfile(personaId?: string): SoulProfile;
    updateSoulProfile(personaId: string, patch: {
        enabled?: boolean;
        seedType?: SoulSeedType;
        customSeedText?: string;
        rapportMode?: SoulRapportMode;
        banterLevel?: SoulBanterLevel;
        pushbackLevel?: SoulPushbackLevel;
        userPortrait?: string;
        portraitLocked?: boolean;
    }): SoulProfile;
    importSoulMarkdown(personaId: string, markdown: string): SoulProfile;
    exportSoulMarkdown(personaId: string, lang?: UiLanguage): string;
    getCoexistingPlugins?(): readonly string[];
    flushPendingStats?(): void;
    addSoulTrait(personaId: string, text: string): SoulProfile;
    removeSoulTrait(personaId: string, traitId: string): SoulProfile;
    crystallizeSoul(personaId?: string, options?: {
        force?: boolean;
    }): {
        profile: SoulProfile;
        updated: boolean;
        addedTraits: SoulTrait[];
    };
    regenerateSoulPortrait(personaId?: string, options?: {
        useLlm?: boolean;
    }): Promise<SoulProfile>;
    getActivePersona(): string;
    setActivePersona(personaId: string): PersonaMode;
    listPersonas(): PersonaMode[];
    createPersona(input: {
        icon: string;
        nameZh: string;
        nameEn?: string;
    }): PersonaMode;
    deletePersona(personaId: string): boolean;
    recordToolStep(step: ToolStepRecord): void;
    listPendingHabits(): HabitSuggestion[];
    resolveHabitSuggestion(habitKey: string, decision: 'accept' | 'dismiss'): Promise<{
        accepted: boolean;
        record?: MemoryRecord;
    }>;
    listPendingConflicts(): RuleConflict[];
    resolveRuleConflict(conflictId: string, decision: 'keep_left' | 'keep_right' | 'keep_both'): RuleConflict | null;
    getReviewBeforeSave(): boolean;
    setReviewBeforeSave(enabled: boolean): boolean;
    listPendingReviews(): PendingMemoryReview[];
    resolvePendingReview(id: string, decision: 'approve' | 'reject'): Promise<{
        approved: boolean;
        record?: MemoryRecord;
    }>;
    approveAllPendingReviews(): Promise<{
        approvedCount: number;
    }>;
    save(input: UpsertMemoryInput): Promise<UpsertMemoryResult>;
    saveFromHistoryReference(input: {
        sessionId: string;
        workspaceId: string;
        expectedSummary: string;
        memory: UpsertMemoryInput;
    }): Promise<UpsertMemoryResult>;
    search(options: SearchOptions): Promise<SearchResult[]>;
    correct(params: {
        targetId: string;
        newContent: string;
        newTitle?: string;
        newSummary?: string;
        newTier?: MemoryTier;
        newScope?: MemoryScope;
        newPersonaId?: string;
        newPitfallTrigger?: string | null;
        newPitfallFix?: string | null;
        newSessionOnly?: boolean;
        newSourceSessionId?: string | null;
        workspaceId?: string;
        reason: string;
        tags?: string[];
        newExpiresAt?: number | null;
        sourceKind?: MemorySourceKind;
        confirmed?: boolean;
    }): Promise<UpsertMemoryResult>;
    forget(id: string, reason?: string): boolean;
    restore(id: string): MemoryRecord | null;
    purgeTrash(id?: string): number;
    rollback(id: string, reason?: string): MemoryRecord | null;
    getById(id: string): MemoryRecord | null;
    listMemoryAudit(options?: {
        status?: MemoryStatus;
        limit?: number;
    }): MemoryAuditEntry[];
    getByIds(ids: readonly string[]): MemoryRecord[];
    getRelatedMemories(memoryId: string, options?: {
        workspaceId?: string;
        projectKey?: string | null;
        personaId?: string;
        sessionId?: string | null;
        limit?: number;
        now?: number;
    }): MemoryRecord[];
    getVersionChain(id: string): MemoryRecord[];
    list(filter?: {
        workspaceId?: string;
        projectKey?: string | null;
        profile?: string;
        personaId?: string;
        tier?: MemoryTier;
        category?: MemoryCategory;
        status?: MemoryStatus;
        scope?: MemoryScope | 'all';
        sessionId?: string | null;
        onlySessionMemories?: boolean;
        includePaused?: boolean;
        includeExpired?: boolean;
        now?: number;
        limit?: number;
        offset?: number;
    }): MemoryRecord[];
    getRevisions(memoryId: string): MemoryRevision[];
    runMaintenance(now?: number): MaintenanceReport;
    tidy(workspaceId?: string, now?: number): TidyReport;
    getPrivacyState(): PrivacyShieldState;
    setPrivacyPolicy(policy: {
        enabled?: boolean;
        mode?: 'redact' | 'reject';
    }): PrivacyShieldState;
    distillTurn(payload: DistillTurnPayload): Promise<DistillResult>;
    enqueueDistill(payload: DistillTurnPayload): void;
    drainBackgroundTasks(): Promise<void>;
    stats(): StoreStats;
    exportJson(workspaceId?: string): string;
    exportMarkdown(workspaceId?: string, lang?: UiLanguage): string;
    syncProjectAgentsMd(workspaceId?: string, lang?: UiLanguage): {
        filePath: string;
        writtenCount: number;
    };
    recordRecallOutcome(memoryIds: readonly string[], outcome: 'helpful' | 'harmful'): {
        pausedIds: string[];
    };
    recordSessionDeadEnd(sessionId: string, workspaceId: string, summary: string): void;
    markSessionCompacted(sessionId: string): void;
    importJson(jsonText: string): Promise<{
        imported: number;
        skipped: number;
    }>;
    getLastSnapshotInfo?(): KnownGoodSnapshotInfo | null;
    rollbackToLastSnapshot?(): Promise<{
        restored: boolean;
        imported: number;
        skipped: number;
        reason?: string;
    }>;
    vacuumBackupTo?(destPath: string): void;
    getObservabilityMetrics?(now?: number): MemoryObservabilityMetrics;
    renderPinnedSection(workspaceId?: string, personaId?: string, sessionId?: string): string;
    renderWorkingContext(workspaceId?: string, personaId?: string, sessionId?: string): string;
    recallFallbackForPreview?(params: {
        query: string;
        workspaceId?: string;
        personaId?: string;
        sessionId?: string | null;
        scope?: 'global' | 'workspace' | 'all';
        limit?: number;
    }): Promise<MemoryRecord[]>;
    buildRecallReminder(params: {
        sessionId: string;
        workspaceId: string;
        query: string;
        turn?: number;
        personaId?: string;
    }): Promise<{
        text: string | null;
        injectedIds: string[];
        estimatedTokens: number;
    }>;
}
declare module '@deepseek-ai/cordis' {
    interface Context {
        memoryCortex: MemoryCortexApi;
        systemPrompt: DshSystemPromptService;
        tools: DshToolsService;
        llm: DshLlmService;
        webServer: DshWebServerService;
        connection: DshConnectionService;
        sessionQuery: DshSessionQueryService;
        sessions: DshSessionsRegistryService;
        workspaceRegistry: DshWorkspaceRegistryService;
    }
    interface Events {
        'agent/pre-step'(payload: DshPreStepPayload, next: () => Promise<DshPreStepDecision>): Promise<DshPreStepDecision>;
        'tools/post-execute'(exec: DshPostExecuteContext, result: DshPostExecuteResult, next: () => Promise<DshPostExecuteDecision>): Promise<DshPostExecuteDecision>;
        'agent/turn-stopping'(payload: DshTurnStoppingPayload): Promise<void> | void;
        'session/event'(session: unknown, event: unknown): void;
        'memory-cortex/turn-complete'(payload: DistillTurnPayload): void;
    }
}
export type PluginContext = Context;
//# sourceMappingURL=types.d.ts.map