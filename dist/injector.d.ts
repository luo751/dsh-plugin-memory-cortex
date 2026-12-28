import type { Config } from './config.js';
import type { IntelligenceEngine } from './intelligence.js';
import { type PrivacyGuard } from './privacy.js';
import type { MemoryStore } from './store.js';
import type { MemoryRecord } from './types.js';
export type BroadRecallIntent = 'todo' | 'pitfall' | 'decision' | 'preference' | 'overview';
/** Detect zero-overlap broad meta-questions so they route directly by category/recency (0 LLM tokens). */
export declare function detectBroadIntent(query: string): BroadRecallIntent | null;
/** Collect matching records for a broad meta-question without relying on literal keyword overlap. */
export declare function collectBroadIntentMemories(store: MemoryStore, profile: string, params: {
    intent: BroadRecallIntent;
    workspaceId?: string;
    projectKey?: string | null;
    personaId?: string;
    sessionId?: string | null;
    scope?: 'global' | 'workspace' | 'all';
    limit?: number;
    now?: number;
}): MemoryRecord[];
/** Detect whether a user query asks about historical evolution, prior values, or change timeline. */
export declare function detectTemporalHistoryIntent(query: string): boolean;
export declare class PromptInjector {
    private readonly config;
    private readonly store;
    private readonly privacy;
    private readonly intelligence?;
    /** Map<sessionId, Map<memoryId, SessionDedupEntry>> */
    private readonly sessionSeen;
    /** Cached L0 rendered sections keyed by mutationVersion + scope + persona + sessionId */
    private readonly pinnedCache;
    /** Bounded session-level KV-Cache freeze snapshots for renderWorkingContext */
    private readonly workingCache;
    /** Last recall timestamp per session for breathing retrieval depth (NCA re-entry widening) */
    private readonly lastQueryAtBySession;
    private static readonly MAX_WORKING_CACHE;
    constructor(config: Config, store: MemoryStore, privacy: PrivacyGuard, intelligence?: IntelligenceEngine);
    /** Clear all in-memory session deduplication caches (called on plugin unload). */
    clearSessionCache(sessionId?: string): void;
    private safeLine;
    /**
     * Render L0 Pinned Hard Rules for `ctx.systemPrompt.section`.
     * Filters by active Focus Mode (`persona_id IN ('all', activePersona)`) while preserving
     * deterministic lexicographic-tie ordering so each Focus Mode stays byte-identical for KV-Cache stability.
     */
    renderPinnedSection(workspaceId: string, personaId?: string, sessionId?: string, projectKey?: string | null, isSubagent?: boolean): string;
    /**
     * Render L1 Project Working Memory (decisions, pitfalls, active todos) for `ctx.systemPrompt.context`.
     */
    renderWorkingContext(workspaceId: string, now?: number, personaId?: string, sessionId?: string, projectKey?: string | null, isSubagent?: boolean): string;
    /**
     * Build bounded L2 dynamic recall `<system-reminder>` for `agent/pre-step`.
     * Applies persona isolation, proactive pitfall vaccine counting, and session-level Seen-ID cooldown.
     */
    buildRecallReminder(params: {
        sessionId: string;
        workspaceId: string;
        projectKey?: string | null;
        query: string;
        turn?: number;
        now?: number;
        personaId?: string;
        isSubagent?: boolean;
    }): Promise<{
        text: string | null;
        injectedIds: string[];
        estimatedTokens: number;
    }>;
}
//# sourceMappingURL=injector.d.ts.map