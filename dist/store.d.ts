import type { Config } from './config.js';
import { type EmbeddingProvider } from './embedding.js';
import { type PrivacyGuard } from './privacy.js';
import type { ActivityKind, ActivityLogEntry, ChatSessionInfo, EngineMode, HabitSuggestion, LlmUsagePurpose, LlmUsageSummary, MaintenanceReport, MemoryCategory, MemoryObservabilityMetrics, MemoryRecord, MemoryRevision, MemoryScope, MemoryStatus, MemoryTier, PendingMemoryReview, PersonaMode, RuleConflict, RuntimeEmbeddingSettings, RuntimeEmbeddingStatus, SearchOptions, SearchResult, StoreStats, TidyReport, UiLanguage, UpsertMemoryInput, UpsertMemoryResult, WorkspaceFolderInfo, HistoricalReference, MemoryAuditEntry } from './types.js';
import type { SoulBanterLevel, SoulInteractionDelta, SoulProfile, SoulPushbackLevel, SoulRapportMode, SoulSeedType, SoulTrait } from './types.js';
/**
 * Production SQLite storage & 4-arm CJK hybrid retrieval engine built on Node's native `node:sqlite`.
 */
export declare class MemoryStore {
    readonly dbPath: string;
    private readonly db;
    private readonly config;
    private readonly privacy;
    private embedder;
    private activeEmbeddingConfig;
    private closed;
    private cachedEngineMode;
    private cachedActivePersona;
    private cachedUiLanguage;
    private cachedReviewBeforeSave;
    private cachedMasterEnabled;
    private cachedReferenceChatHistory;
    private cachedShowSoulTab;
    private cachedSmartModel;
    private _mutationVersion;
    private _structuralVersion;
    private txDepth;
    private cachedTotalRedactions;
    private cachedProspectiveActive;
    private readonly pendingHits;
    private readonly pendingLinks;
    private readonly pendingOutcomes;
    private readonly pendingCompactionSoulAnchors;
    private supportsExternalToolSourceKind;
    private pendingTelemetryQueries;
    private pendingTelemetryHits;
    private flushStatsTimer;
    private stmtGetById;
    private stmtGetSession;
    private stmtDeleteFtsUnicode;
    private stmtDeleteFtsTrigram;
    private stmtDeleteFtsCjk;
    private stmtInsertFtsUnicode;
    private stmtInsertFtsTrigram;
    private stmtInsertFtsCjk;
    private stmtInsertRevision;
    private stmtRecordHit;
    private stmtTotalRedactions;
    private stmtSearchUnicode;
    private stmtSearchTrigram;
    private stmtSearchCjk;
    private stmtUpsertLink;
    private stmtGetRelatedIds;
    private stmtDeleteLinksForMemory;
    constructor(config: Config, privacy: PrivacyGuard, embedder: EmbeddingProvider);
    get mutationVersion(): number;
    get structuralVersion(): number;
    private bumpMutation;
    hasPendingStats(): boolean;
    /** Buffer lightweight recall hit/miss telemetry in memory (0 hot-path SQLite writes). */
    recordRecallTelemetry(hit: boolean): void;
    /**
     * Queue hot-path hit counts, co-occurrence links, and recall outcomes in memory (0 sync SQLite writes).
     * Debounced batch commit runs every 1500ms and automatically flushes before reads/maintenance/close (Read-Your-Writes).
     */
    enqueueHotPathStats(params: {
        hitIds?: readonly string[];
        linkPair?: readonly [string, string];
        outcome?: {
            ids: readonly string[];
            kind: 'helpful' | 'harmful';
        };
        now?: number;
    }): void;
    /** Commit all buffered hot-path stats in a single SQLite transaction. */
    flushPendingStats(): void;
    private initPreparedStatements;
    getTotalRedactions(): number;
    get isClosed(): boolean;
    private assertOpen;
    private initSchema;
    /** Idempotently migrate legacy v1 databases without data loss. */
    private migrateSchema;
    private loadCachedSettings;
    private inferEmbeddingPreset;
    private isLocalEmbeddingEndpoint;
    getEmbeddingSettings(): RuntimeEmbeddingStatus;
    setEmbeddingSettings(next: Partial<RuntimeEmbeddingSettings>): RuntimeEmbeddingStatus;
    getSmartModel(): {
        provider: string;
        model: string;
    } | null;
    setSmartModel(selection: {
        provider: string;
        model: string;
    } | null): {
        provider: string;
        model: string;
    } | null;
    getMasterEnabled(): boolean;
    setMasterEnabled(enabled: boolean): boolean;
    getReferenceChatHistory(): boolean;
    setReferenceChatHistory(enabled: boolean): boolean;
    getShowSoulTab(): boolean;
    setShowSoulTab(enabled: boolean): boolean;
    private rowToSoulProfile;
    private persistSoulProfile;
    getSoulProfile(personaId?: string): SoulProfile;
    listEnabledSoulIds(): string[];
    updateSoulProfile(personaId: string, patch: {
        enabled?: boolean;
        seedType?: SoulSeedType;
        customSeedText?: string;
        rapportMode?: SoulRapportMode;
        banterLevel?: SoulBanterLevel;
        pushbackLevel?: SoulPushbackLevel;
        userPortrait?: string;
        portraitLocked?: boolean;
    }, now?: number): SoulProfile;
    /** Safely import an external SOUL.md character card into the given persona profile. */
    importSoulMarkdown(personaId: string, markdown: string, now?: number): SoulProfile;
    /** Export a privacy-safe SOUL.md character card (strictly excludes userPortrait & memories). */
    exportSoulMarkdown(personaId: string, lang?: UiLanguage): string;
    addSoulTrait(personaId: string, text: string, now?: number): SoulProfile;
    removeSoulTrait(personaId: string, traitId: string, now?: number): SoulProfile;
    /**
     * Quietly accumulate interaction signals WITHOUT bumping `mutationVersion`,
     * keeping `renderPinnedSection` byte-identical for prefix caching between milestones.
     */
    recordSoulInteraction(personaId: string, delta: SoulInteractionDelta, now?: number): SoulProfile;
    /**
     * Milestone crystallization: promote rapport stage, synthesize new traits,
     * refresh unlocked user portrait, reset pendingTurns, and bump `mutationVersion`
     * ONLY when visible state actually changes (or `force: true`).
     */
    crystallizeSoul(personaId?: string, options?: {
        force?: boolean;
        now?: number;
    }): {
        profile: SoulProfile;
        updated: boolean;
        addedTraits: SoulTrait[];
    };
    /** Find 1 memory that expired within the last 48 hours and has not yet been followed up. */
    findFollowUpCandidate(workspaceId: string, personaId: string, now?: number, projectKey?: string | null): MemoryRecord | null;
    /** Mark a memory's post-expiry follow-up cue as delivered (does NOT bump mutationVersion). */
    markFollowUpDone(id: string): void;
    /** Check whether an auto-distilled memory matches an existing anti-relearning tombstone. */
    isTombstoned(input: {
        profile: string;
        scope: MemoryScope;
        workspaceId: string;
        projectKey?: string | null;
        title: string;
        content: string;
    }): boolean;
    /** Clear matching tombstones when user manually saves, confirms, or restores a memory. */
    clearMatchingTombstones(input: {
        profile: string;
        scope: MemoryScope;
        workspaceId: string;
        projectKey?: string | null;
        title: string;
        content: string;
    }): number;
    /** Match an active pitfall antibody by 64-bit SimHash Hamming distance <= 4 or high-confidence trigger overlap. */
    findMatchingPitfallReflex(errorText: string, options: {
        workspaceId: string;
        projectKey?: string | null;
        personaId?: string;
    }): MemoryRecord | null;
    /**
     * Outcome-based utility self-healing:
     * - `helpful`: increments helpful_count and gently reinforces confidence (no mutationVersion bump).
     * - `harmful`: ONLY touches unconfirmed (`confirmed = 0`) non-L0 memories; auto-pauses when
     *   `harmful_count >= 3` and `confidence < 0.35`. Strictly immune: `confirmed = 1` and `tier = 'L0'`.
     */
    recordRecallOutcome(memoryIds: readonly string[], outcome: 'helpful' | 'harmful', now?: number): {
        pausedIds: string[];
    };
    /** Record a failed/abandoned approach for a session (max 4 LRU items, sanitized, no mutationVersion bump). */
    recordSessionDeadEnd(sessionId: string, workspaceId: string, summary: string, now?: number): void;
    /** Mark a session as compacted so its recorded dead-ends surface in future working context. */
    markSessionCompacted(sessionId: string): void;
    /** Consume a one-shot post-compaction persona re-anchor flag for a session. */
    consumeCompactionSoulAnchor(sessionId: string): boolean;
    /** List dead-ends for a session that has undergone context compaction. */
    listCompactedDeadEnds(sessionId: string, limit?: number): Array<{
        id: string;
        summary: string;
        updatedAt: number;
    }>;
    logActivity(entry: {
        kind: ActivityKind;
        title: string;
        detailZh: string;
        detailEn: string;
    }, now?: number): void;
    listActivity(limit?: number): ActivityLogEntry[];
    recordLlmUsage(entry: {
        purpose: LlmUsagePurpose;
        provider: string;
        model: string;
        inputTokens: number;
        outputTokens: number;
        estimated: boolean;
    }, now?: number): void;
    getLlmUsage(limit?: number, currentModel?: {
        readonly provider: string;
        readonly model: string;
    } | null): LlmUsageSummary;
    resetLlmUsage(): void;
    setMemoryPaused(id: string, paused: boolean, now?: number): MemoryRecord | null;
    getReviewBeforeSave(): boolean;
    setReviewBeforeSave(enabled: boolean): boolean;
    addPendingReview(input: UpsertMemoryInput): PendingMemoryReview | null;
    private rowToPendingReview;
    listPendingReviews(profile?: string): PendingMemoryReview[];
    getPendingReviewById(id: string): PendingMemoryReview | null;
    deletePendingReview(id: string): boolean;
    getSetting<T>(key: string): T | null;
    setSetting(key: string, value: unknown, now?: number): void;
    getEngineMode(): EngineMode;
    setEngineMode(mode: EngineMode): EngineMode;
    getUiLanguage(): UiLanguage;
    setUiLanguage(lang: UiLanguage): UiLanguage;
    getActivePersona(): string;
    setActivePersona(personaId: string): PersonaMode;
    listPersonas(): PersonaMode[];
    createPersona(input: {
        icon: string;
        nameZh: string;
        nameEn?: string;
    }, now?: number): PersonaMode;
    deletePersona(personaId: string): boolean;
    incrementPreventedCount(memoryIds: readonly string[], now?: number): void;
    recordHabitSignal(params: {
        profile: string;
        habitKey: string;
        titleZh: string;
        titleEn: string;
        ruleZh: string;
        ruleEn: string;
        threshold?: number;
    }, now?: number): HabitSuggestion;
    listPendingHabits(profile?: string): HabitSuggestion[];
    getHabitByKey(habitKey: string, profile?: string): HabitSuggestion | null;
    updateHabitStatus(habitKey: string, status: HabitSuggestion['status'], profile?: string, now?: number): void;
    createRuleConflict(params: {
        profile: string;
        leftMemoryId: string;
        rightMemoryId: string;
        topicZh: string;
        topicEn: string;
        reasonZh: string;
        reasonEn: string;
    }, now?: number): RuleConflict | null;
    listPendingConflicts(profile?: string): RuleConflict[];
    resolveRuleConflict(conflictId: string, decision: 'keep_left' | 'keep_right' | 'keep_both', now?: number): RuleConflict | null;
    private sleepSync;
    private isSqliteBusyError;
    private runInTransaction;
    private indexFts;
    private removeFts;
    private logRevision;
    /**
     * Create, merge-reinforce, or atomically supersede a memory record.
     * All fields pass through PrivacyGuard before touching SQLite.
     */
    upsertMemory(input: UpsertMemoryInput, now?: number): Promise<UpsertMemoryResult>;
    /**
     * Synchronous upsert accepting a precomputed embedding vector (used by `upsertMemory` and batch `importJson`).
     */
    upsertMemoryWithEmbedding(input: UpsertMemoryInput, embeddingVec: Float32Array, now?: number): UpsertMemoryResult;
    /**
     * 4-arm hybrid CJK + lexical + semantic RRF retrieval.
     * Arms: (1) FTS5 unicode61, (2) FTS5 trigram (>=3 chars), (3) FTS5 CJK unigram+bigram,
     * (4) Parameterized LIKE safety net + Semantic vector cosine reranking.
     */
    search(options: SearchOptions): Promise<SearchResult[]>;
    /** Soft-delete a memory into the recycle bin. */
    trashMemory(id: string, reason?: string, now?: number): boolean;
    /** Restore a soft-deleted memory from the recycle bin. */
    restoreMemory(id: string, reason?: string, now?: number): MemoryRecord | null;
    /**
     * Transactionally roll back a memory:
     * - If `id` is trashed -> restores it to active.
     * - If `id` is active and has `supersedes_id` -> trashes `id` and reactivates its predecessor.
     * - If `id` is superseded -> trashes its active descendant(s) in the chain and reactivates `id`.
     */
    rollbackMemory(id: string, reason?: string, now?: number): MemoryRecord | null;
    getById(id: string): MemoryRecord | null;
    listMemoryAudit(options?: {
        status?: MemoryStatus;
        limit?: number;
    }): MemoryAuditEntry[];
    /** Lightweight tag enrichment helper (updates tags_json + FTS without creating a revision). */
    appendTags(id: string, extraTags: readonly string[]): MemoryRecord | null;
    /**
     * Follow `superseded_by` links and `merge` revision records to locate the current
     * active memory replacing a stale ID (returns null if purged or still trashed with no replacement).
     */
    resolveActiveReplacement(id: string): MemoryRecord | null;
    getByIds(ids: readonly string[]): MemoryRecord[];
    /** Strengthen bidirectional associative link between two memories (weight capped at 10.0). */
    linkMemories(idA: string, idB: string, weightDelta?: number, now?: number): void;
    private autoLinkNewMemory;
    /**
     * SYNAPSE 2-Hop Spreading Activation + Fan-Out Dampening + Lateral Inhibition.
     * Discovers both direct (1-hop) and bridge-node (2-hop) associative memories while preventing hub explosion.
     */
    getRelatedMemories(memoryId: string, options?: {
        workspaceId?: string;
        projectKey?: string | null;
        personaId?: string;
        sessionId?: string | null;
        limit?: number;
        now?: number;
        skipFlush?: boolean;
    }): MemoryRecord[];
    /** Match active unfired prospective triggers against user query or tool command/file path. */
    findMatchingProspectiveTrigger(params: {
        readonly queryText?: string;
        readonly pathHint?: string;
        readonly workspaceId: string;
        readonly projectKey?: string | null;
        readonly personaId?: string;
        readonly sessionId?: string | null;
        readonly now?: number;
    }): MemoryRecord | null;
    /** Mark a prospective trigger as fired (one-shot consumption so it never nags repeatedly). */
    markProspectiveTriggerFired(memoryId: string, now?: number): void;
    /** Compute lightweight observability health metrics (hit rate, helpfulness, 7d growth, prospective & tainted counts). */
    getObservabilityMetrics(now?: number): MemoryObservabilityMetrics;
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
    private rowToSession;
    upsertSession(input: {
        sessionId: string;
        workspaceId?: string;
        title?: string;
        isExplicitTitle?: boolean;
        now?: number;
        sortOrder?: number;
        archived?: boolean;
    }): ChatSessionInfo;
    markMissingSessionsArchived(activeIds: ReadonlySet<string>): void;
    getSession(sessionId: string): ChatSessionInfo | null;
    listSessions(workspaceId?: string): ChatSessionInfo[];
    updateSession(sessionId: string, patch: {
        title?: string;
        memoryPaused?: boolean;
        personaOverride?: string | null;
    }): ChatSessionInfo | null;
    updateSessionSummary(sessionId: string, summary: string, workspaceId?: string, now?: number): ChatSessionInfo | null;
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
    /** Record human-friendly folder metadata for an internal workspace key. */
    upsertWorkspace(workspaceId: string, folderPath: string, now?: number): void;
    /** List known project folders with human-friendly names (disambiguated when two folders share a basename). */
    listWorkspaces(): WorkspaceFolderInfo[];
    /** Walk supersedes_id / superseded_by links to return full version lineage oldest -> newest. */
    getVersionChain(id: string): MemoryRecord[];
    /** Permanently remove one trashed item (or all trashed items when id is omitted). */
    purgeTrashed(id?: string): number;
    /**
     * One-click tidy: merges near-duplicate active memories (keeping the stronger/newer entry)
     * and executes standard confidence-decay archival + expired recycle-bin purge.
     */
    tidy(workspaceId?: string, now?: number): TidyReport;
    runMaintenance(now?: number): MaintenanceReport;
    /** Update timestamps for a record (primarily used for deterministic decay testing & migration). */
    touchTimestamps(id: string, timestamps: {
        createdAt?: number;
        updatedAt?: number;
        lastAccessedAt?: number;
        trashedAt?: number | null;
    }): void;
    stats(): StoreStats;
    /** Merge all memories and sessions from an old workspace ID into an existing target workspace. */
    mergeWorkspace(fromWorkspaceId: string, toWorkspaceId: string, now?: number): {
        movedMemories: number;
        movedSessions: number;
    };
    /**
     * Incrementally reindex active memory embeddings when provider/model/dimensions change.
     */
    reindexEmbeddingsIfNeeded(batchSize?: number): Promise<{
        reindexed: number;
        skipped: number;
    }>;
    exportJson(workspaceId?: string): string;
    importJson(jsonText: string): Promise<{
        imported: number;
        skipped: number;
    }>;
    /**
     * Capture a Known-Good full JSON snapshot in plugin_settings before destructive/batch operations
     * (capped at 4 MB so very large databases never bloat settings storage).
     */
    captureKnownGoodSnapshot(reason: 'tidy' | 'import' | 'manual', now?: number): {
        createdAt: number;
        reason: 'tidy' | 'import' | 'manual';
        memoryCount: number;
        bytes: number;
    } | null;
    /** Read metadata of the latest Known-Good rollback snapshot, if any. */
    getLastSnapshotInfo(): {
        createdAt: number;
        reason: 'tidy' | 'import' | 'manual';
        memoryCount: number;
        bytes: number;
    } | null;
    /**
     * Atomically roll back active memories to the latest Known-Good snapshot captured before tidy/import.
     * Snapshot JSON validation and embedding precomputation finish BEFORE opening the SQLite write
     * transaction, and both deleting old rows/FTS5 entries and inserting restored rows commit inside
     * a single SQLite transaction (so malformed JSON, embedder failures, or crashes never lose data).
     */
    rollbackToLastSnapshot(): Promise<{
        restored: boolean;
        imported: number;
        skipped: number;
        reason?: string;
    }>;
    /** Safe WAL-consistent hot backup using SQLite VACUUM INTO (never raw file copy). */
    vacuumBackupTo(destPath: string): void;
    close(): void;
}
//# sourceMappingURL=store.d.ts.map