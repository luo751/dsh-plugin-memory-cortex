import type { SmartEngineConfig } from './config.js';
import type { PrivacyGuard } from './privacy.js';
import type { MemoryStore } from './store.js';
import type { DistillLlmAdapter, DistillTurnPayload, HabitSuggestion, LlmUsagePurpose, MemoryRecord, RuleConflict, ToolStepRecord } from './types.js';
export interface ExtractedPitfall {
    readonly title: string;
    readonly trigger: string;
    readonly fix: string;
    readonly tags: string[];
}
export interface SmartCallTelemetry {
    readonly smartCalls: number;
    readonly throttledCalls: number;
    readonly fallbackCount: number;
    readonly lastCallTokens: number;
}
/**
 * Dual-Gear Hybrid Intelligence Engine powering:
 * - Zero-Token Fast Mode vs. Bounded Smart Hybrid Mode (<= 800 tokens/call + cooldown + silent fallback)
 * - Pitfall Vaccine (tool failure -> recovery closed loop)
 * - Habit & Style Observer (cross-turn >= 3 preference induction)
 * - Rule Clash Detector (antonym polarity + optional LLM micro-verdict)
 */
export declare class IntelligenceEngine {
    private readonly config;
    private readonly store;
    private readonly llmAdapter?;
    private readonly privacy?;
    private readonly sessionTrajectories;
    private lastSmartCallAt;
    private smartCalls;
    private throttledCalls;
    private fallbackCount;
    private lastCallTokens;
    constructor(config: SmartEngineConfig, store: MemoryStore, llmAdapter?: DistillLlmAdapter, privacy?: PrivacyGuard);
    getTelemetry(): SmartCallTelemetry;
    /** Record a tool execution step for closed-loop failure -> fix detection. */
    recordToolStep(step: ToolStepRecord): void;
    consumeSessionTrajectory(sessionId?: string): ToolStepRecord[];
    clearTrajectories(): void;
    /**
     * Invoke host LLM strictly within Smart Mode guardrails:
     * - Never runs in 'fast' mode
     * - Enforces cooldownMs throttle
     * - Hard-caps system + user + output tokens <= config.maxCallTokens (default 800)
     * - Enforces timeoutMs and silently falls back to null on any error/timeout
     */
    invokeBoundedSmartJson(systemPrompt: string, userSnippet: string, now?: number, purpose?: LlmUsagePurpose): Promise<string | null>;
    /**
     * 1. Pitfall Vaccine: extract failure -> recovery vaccine cards from tool trajectory or dialogue.
     */
    extractPitfallVaccine(payload: DistillTurnPayload, now?: number): Promise<ExtractedPitfall | null>;
    /**
     * 2. Habit & Style Observer: observe repeated user feedback signals (>= 3 -> pending suggestion).
     */
    observeUserHabits(userText: string, profile: string, workspaceId: string, now?: number): HabitSuggestion[];
    /**
     * 3. Rule Clash Detector: check whether a newly saved rule clashes with existing active rules.
     */
    detectRuleClashes(newRecord: MemoryRecord, now?: number): Promise<RuleConflict[]>;
    private detectLocalPolarityClash;
    /**
     * 4. Smart-Mode Semantic Recall Fallback:
     * Called ONLY when local 4-arm search + broad-intent routing returned 0 hits.
     * Uses a tiny bounded prompt over title/tag index lines so common-sense links
     * (e.g. "吃日料刺身" -> "对海鲜过敏") still recall accurately.
     */
    selectRelevantByLlm(query: string, candidates: readonly MemoryRecord[], now?: number): Promise<MemoryRecord[]>;
    /**
     * 5. Smart-Mode Write-Time Associative Tag Enrichment:
     * Generates 3-5 intuitive everyday scene/synonym tags once at write time so
     * future indirect queries hit immediately via 0-token local search.
     */
    enrichMemoryTags(record: MemoryRecord, now?: number): Promise<string[]>;
    /**
     * 6. Smart-Mode Session Wrap-Up Summary Polish:
     * Called ONLY on session idle flush or pre-compaction wrap-up when engineMode === 'smart'.
     * Produces 1 crisp "topic + conclusion" sentence within strict token/privacy/cooldown guardrails,
     * silently returning null so callers keep the zero-token local summary on any failure.
     */
    polishSessionSummary(params: {
        readonly userText: string;
        readonly assistantText?: string;
        readonly factTitles?: readonly string[];
        readonly currentSummary?: string | null;
        readonly lang?: 'zh' | 'en';
    }, now?: number): Promise<string | null>;
}
//# sourceMappingURL=intelligence.d.ts.map