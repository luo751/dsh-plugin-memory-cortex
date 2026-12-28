import type { Context } from '@deepseek-ai/cordis';
import { Config, type PartialConfig } from './config.js';
import { AsyncDistiller } from './distiller.js';
import { PromptInjector } from './injector.js';
import { IntelligenceEngine } from './intelligence.js';
import { PrivacyGuard } from './privacy.js';
import { MemoryStore } from './store.js';
import type { ActivityKind, ActivityLogEntry, AvailableModelInfo, ChatSessionInfo, DistillLlmAdapter, DistillResult, DistillTurnPayload, EngineMode, HabitSuggestion, LlmUsageSummary, MaintenanceReport, MemoryCategory, MemoryCortexApi, MemoryRecord, MemoryRevision, MemoryScope, MemorySourceKind, MemoryStatus, MemoryTier, PersonaMode, PendingMemoryReview, PrivacyShieldState, RuleConflict, RuntimeEmbeddingSettings, RuntimeEmbeddingStatus, SoulBanterLevel, SoulProfile, SoulPushbackLevel, SoulRapportMode, SoulSeedType, SoulTrait, SearchOptions, SearchResult, StoreStats, TidyReport, ToolStepRecord, UiLanguage, UpsertMemoryInput, UpsertMemoryResult, WorkspaceFolderInfo } from './types.js';
export declare const name = "memory-cortex";
export { Config } from './config.js';
export { computeProjectMemoryKey, computeWorkspaceId, resolveConfig, resolveDefaultDbPath } from './config.js';
export { PrivacyGuard, PrivacyInterceptError, detectMemoryPoisoning, shannonEntropy, stripInvisibleChars, } from './privacy.js';
export { buildCjkGramFtsQuery, buildCjkGrams, buildTrigramFtsQuery, buildUnicodeFtsQuery, computeFingerprint, computeJaccardSimilarity, estimateTokens, extractCjkContentTerms, packWithinBudget, truncateToTokenBudget, } from './tokenizer.js';
export { LocalFeatureEmbedder, OpenAICompatibleEmbedder, cosineSimilarity, createEmbeddingProvider, } from './embedding.js';
export { PROVENANCE_CONFIDENCE_CAP, applyProvenanceConfidenceCap, computeDuplicateSimilarity, computeEffectiveConfidence, } from './metabolism.js';
export { MemoryStore } from './store.js';
export { AsyncDistiller, anchorRelativeDates, buildFactBasedSessionSummary, buildLocalSessionSummary, cleanSessionSummaryText, extractForgetQuery, extractProspectiveTrigger, isNoiseSessionSummary, isQuestionClause, } from './distiller.js';
export { extractPhoneticPhrases, toPinyinSyllables } from './phonetic.js';
export { PromptInjector, detectTemporalHistoryIntent } from './injector.js';
export { IntelligenceEngine } from './intelligence.js';
export { createMemoryTools, estimateToolDefinitionsTokens } from './tools.js';
export { MemoryWebUiServer } from './webui.js';
export { TurnCapture, contentToText } from './turn-capture.js';
export type * from './types.js';
/**
 * Concrete Cordis-managed long-term memory service exposed on `ctx.memoryCortex`.
 */
export declare class MemoryCortexService implements MemoryCortexApi {
    readonly config: Config;
    readonly privacy: PrivacyGuard;
    readonly store: MemoryStore;
    readonly injector: PromptInjector;
    readonly intelligence: IntelligenceEngine;
    readonly distiller: AsyncDistiller;
    readonly workspaceId: string;
    readonly projectMemoryKey: string;
    readonly profile: string;
    private readonly llmAdapter?;
    private _disposed;
    private _webUiUrl;
    private hostSessionSyncer;
    private lastSessionSyncAt;
    private sessionSyncInFlight;
    private hostModelDiscoverer;
    private cachedModels;
    private lastModelSyncAt;
    private modelSyncInFlight;
    private readonly seenWorkspaces;
    private readonly seenProjectKeys;
    private readonly lastRecalledBySession;
    private readonly reflexSentBySession;
    private coexistingPlugins;
    constructor(config: Config, llmAdapter?: DistillLlmAdapter);
    get disposed(): boolean;
    get webUiUrl(): string | null;
    setWebUiUrl(url: string | null): void;
    registerWorkspace(cwd: string): string;
    resolveWorkspaceId(cwd?: string): string;
    resolveProjectMemoryKey(cwd?: string): string;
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
    trackBackgroundTask(task: Promise<unknown>): void;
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
    setHostSessionSyncer(syncer: (() => Promise<number>) | null): void;
    syncHostSessions(force?: boolean): Promise<number>;
    listSessions(workspaceId?: string): ChatSessionInfo[];
    getSessionSettings(sessionId: string): ChatSessionInfo | null;
    updateSessionSettings(sessionId: string, patch: {
        title?: string;
        memoryPaused?: boolean;
        personaOverride?: string | null;
    }): ChatSessionInfo | null;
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
    }): import("./types.js").HistoricalReference[];
    listMemoryAudit(options?: {
        status?: MemoryStatus;
        limit?: number;
    }): import("./types.js").MemoryAuditEntry[];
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
    setHostModelDiscoverer(discoverer: (() => Promise<AvailableModelInfo[]>) | null): void;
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
    private readonly backgroundTasks;
    /** Preview helper matching real recall behavior (local hybrid -> broad intent -> Smart fallback). */
    recallFallbackForPreview(params: {
        query: string;
        workspaceId?: string;
        personaId?: string;
        sessionId?: string | null;
        scope?: 'global' | 'workspace' | 'all';
        limit?: number;
    }): Promise<MemoryRecord[]>;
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
    getByIds(ids: readonly string[]): MemoryRecord[];
    getRelatedMemories(memoryId: string, options?: {
        workspaceId?: string;
        personaId?: string;
        sessionId?: string | null;
        limit?: number;
        now?: number;
    }): MemoryRecord[];
    getVersionChain(id: string): MemoryRecord[];
    list(filter?: {
        workspaceId?: string;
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
    setCoexistingPlugins(names: readonly string[]): void;
    getCoexistingPlugins(): readonly string[];
    enqueueHotPathStats(params: {
        hitIds?: readonly string[];
        linkPair?: readonly [string, string];
        outcome?: {
            ids: readonly string[];
            kind: 'helpful' | 'harmful';
        };
        now?: number;
    }): void;
    flushPendingStats(): void;
    recordRecallOutcome(memoryIds: readonly string[], outcome: 'helpful' | 'harmful'): {
        pausedIds: string[];
    };
    recordSessionDeadEnd(sessionId: string, workspaceId: string, summary: string): void;
    markSessionCompacted(sessionId: string): void;
    findMatchingPitfallReflex(errorText: string, options: {
        workspaceId: string;
        projectKey?: string | null;
        personaId?: string;
    }): MemoryRecord | null;
    hasReflexSent(sessionId: string, memoryId: string): boolean;
    markReflexSent(sessionId: string, memoryId: string): void;
    consumeLastRecalled(sessionId: string): string[];
    importJson(jsonText: string): Promise<{
        imported: number;
        skipped: number;
    }>;
    getLastSnapshotInfo(): {
        createdAt: number;
        reason: "tidy" | "import" | "manual";
        memoryCount: number;
        bytes: number;
    } | null;
    rollbackToLastSnapshot(): Promise<{
        restored: boolean;
        imported: number;
        skipped: number;
        reason?: string;
    }>;
    vacuumBackupTo(destPath: string): void;
    getObservabilityMetrics(now?: number): import("./types.js").MemoryObservabilityMetrics;
    renderPinnedSection(workspaceId?: string, personaId?: string, sessionId?: string, projectKey?: string | null, isSubagent?: boolean): string;
    renderWorkingContext(workspaceId?: string, personaId?: string, sessionId?: string, projectKey?: string | null, isSubagent?: boolean): string;
    buildRecallReminder(params: {
        sessionId: string;
        workspaceId: string;
        projectKey?: string | null;
        query: string;
        turn?: number;
        personaId?: string;
        isSubagent?: boolean;
        now?: number;
    }): Promise<{
        text: string | null;
        injectedIds: string[];
        estimatedTokens: number;
    }>;
    dispose(): Promise<void>;
}
/**
 * Cordis plugin entry point for DeepSeek Harness (DSH).
 * All registrations (service, local Web UI server, systemPrompt sections/contexts,
 * 4 model-callable memory_* tools, event listeners, and maintenance timer)
 * are 100% reversible on unload / HMR reload.
 */
export declare function apply(ctx: Context, rawConfig?: PartialConfig): Promise<void>;
declare const _default: {
    name: string;
    Config: import("@deepseek-ai/schemastery").default<Config>;
    apply: typeof apply;
};
export default _default;
//# sourceMappingURL=index.d.ts.map