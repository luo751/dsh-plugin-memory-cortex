import type { DistillConfig } from './config.js';
import type { IntelligenceEngine } from './intelligence.js';
import type { PrivacyGuard } from './privacy.js';
import type { MemoryStore } from './store.js';
import type { DistillLlmAdapter, DistillResult, DistillTurnPayload } from './types.js';
/** Strip internal thinking tags, fenced code, and raw Markdown formatting from session summaries. */
export declare function cleanSessionSummaryText(raw: string): string;
/** Detect low-signal, thinking-leak, or AI process-narration snippets unfit for session summaries. */
export declare function isNoiseSessionSummary(cleaned: string): boolean;
/**
 * Synthesize a clean 1-line session summary from structured memories extracted during the session.
 * Prefers high-signal categories (pitfall, decision, todo, rule) over raw conversational snippets.
 */
export declare function buildFactBasedSessionSummary(records: ReadonlyArray<{
    readonly title: string;
    readonly category: string;
    readonly tags?: readonly string[];
}>, fallback?: string | null): string | null;
/** Build a concise one-line session summary locally (zero LLM tokens). */
export declare function buildLocalSessionSummary(userText: string, assistantText?: string): string | null;
/** Extract a specific forget target from natural ZH/EN forget commands, rejecting overly generic words. */
export declare function extractForgetQuery(userText: string): string | null;
/** Detect Chinese/English interrogative or choice questions so they are never distilled as rules or facts. */
export declare function isQuestionClause(text: string): boolean;
/**
 * AutoDream relative-date anchoring: idempotently annotate relative date expressions
 * ("明天" / "昨天" / "tomorrow" / "yesterday") with their absolute calendar date (YYYY-MM-DD)
 * so memories recalled days later never suffer temporal hallucinations.
 */
export declare function anchorRelativeDates(text: string, now?: number): string;
/**
 * Extract a condition-triggered prospective intention (PRO-MEMORY) from natural ZH/EN phrasing.
 * Example: "下次改 auth 模块时记得轮换密钥" -> { keywords: ["auth 模块", "auth"], actionText: "轮换密钥" }
 */
export declare function extractProspectiveTrigger(userText: string): {
    readonly triggerKeywords: readonly string[];
    readonly actionText: string;
    readonly title: string;
} | null;
/** Infer temporary expiration TTL (in days) from natural short-term time cues. */
export declare function inferTtlDays(text: string, category?: string): number | null;
/**
 * Dual-mode non-blocking asynchronous distiller:
 * - Stage A: zero-LLM deterministic bilingual high-signal extractor
 * - Stage B: optional background LLM JSON distiller
 * Tracks all in-flight promises so plugin teardown can cleanly drain them.
 */
export declare class AsyncDistiller {
    private readonly config;
    private readonly store;
    private readonly llmAdapter?;
    private readonly intelligence?;
    private readonly privacy?;
    private readonly activeTasks;
    private disposed;
    private readonly deferredTurns;
    constructor(config: DistillConfig, store: MemoryStore, llmAdapter?: DistillLlmAdapter, intelligence?: IntelligenceEngine, privacy?: PrivacyGuard);
    get pendingCount(): number;
    markDisposed(): void;
    /** Flush buffered short-session turns for a single session. */
    flushDeferredSession(sessionId: string): Promise<void>;
    /** Flush all buffered short-session turns (called on drain / dispose). */
    flushDeferredSessions(): Promise<void>;
    /** Wait for all in-flight background distillation jobs to settle. */
    drain(): Promise<void>;
    /** Enqueue a turn for non-blocking background distillation. */
    enqueue(payload: DistillTurnPayload): void;
    /** Synchronously await distillation of one turn (useful for `/memory distill` and tests). */
    distillTurn(payload: DistillTurnPayload, signal?: AbortSignal): Promise<DistillResult>;
    private extractCoreIdentityCandidates;
    private extractHeuristicCandidates;
    private extractLlmCandidates;
}
//# sourceMappingURL=distiller.d.ts.map