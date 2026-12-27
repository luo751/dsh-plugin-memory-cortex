import Schema from '@deepseek-ai/schemastery';
export interface BudgetConfig {
    /** Maximum tokens for L0 pinned hard rules in system prompt (KV-cache stable). */
    pinnedTokens: number;
    /** Maximum tokens for L1 workspace working memory context. */
    workingTokens: number;
    /** Maximum tokens for L2 per-turn dynamic recall reminder. */
    recallTokens: number;
    /** Maximum number of L2 items injected in a single turn. */
    maxRecallItems: number;
}
export interface RetrievalConfig {
    /** Reciprocal Rank Fusion constant k (default 60). */
    rrfK: number;
    /** Weight for FTS5 unicode61 lexical arm. */
    lexicalWeight: number;
    /** Weight for FTS5 trigram CJK phrase arm. */
    trigramWeight: number;
    /** Weight for FTS5 CJK unigram+bigram arm. */
    cjkGramWeight: number;
    /** Weight for semantic vector cosine reranking arm. */
    semanticWeight: number;
    /** Multiplier for same-workspace memories vs global memories. */
    workspaceBoost: number;
    /** Minimum effective confidence required for auto-recall. */
    minRecallConfidence: number;
    /** Number of turns before an already-injected memory ID can be re-injected in the same session. */
    dedupCooldownTurns: number;
}
export interface MetabolismConfig {
    /** Half-life in days for L1 working memories. */
    workingHalfLifeDays: number;
    /** Half-life in days for L2 episodic memories. */
    episodicHalfLifeDays: number;
    /** Floor confidence value during time decay. */
    minConfidence: number;
    /** Effective confidence threshold below which stale L2 memories are auto-archived to recycle bin. */
    autoArchiveThreshold: number;
    /** Similarity threshold (0-1) above which near-duplicate memories merge & reinforce. */
    nearDuplicateThreshold: number;
    /** Retention period in days for soft-deleted recycle bin entries before physical purge. */
    recycleBinRetentionDays: number;
    /** Background maintenance interval in milliseconds (0 disables timer). */
    maintenanceIntervalMs: number;
}
export interface DistillConfig {
    /** Enable asynchronous turn capture & distillation. */
    enabled: boolean;
    /** Enable Stage-B background LLM distillation when ctx.llm or custom adapter is available. */
    useLlm: boolean;
    /** Minimum user text length to consider for distillation. */
    minTurnChars: number;
    /** Maximum concurrent/queued background distillation tasks. */
    maxPendingTasks: number;
}
export interface PrivacyConfig {
    /** 'redact' replaces detected secrets with [REDACTED:<RULE>]; 'reject' blocks persistence outright. */
    mode: 'redact' | 'reject';
    /** Minimum Shannon entropy (bits/char) for generic secret key=value assignments. */
    entropyThreshold: number;
    /** Additional user-supplied RegExp source patterns to treat as secrets. */
    customPatterns: string[];
}
export interface EmbeddingConfig {
    /** 'local-hash' (zero-dep bilingual feature hashing) or 'openai-compatible' HTTP API. */
    provider: 'local-hash' | 'openai-compatible';
    /** Vector dimensionality for local-hash embedder. */
    dimensions: number;
    /** Endpoint URL when provider is 'openai-compatible'. */
    endpoint?: string;
    /** Environment variable holding the API key for 'openai-compatible'. */
    apiKeyEnv?: string;
    /** Embedding model name when provider is 'openai-compatible'. */
    model?: string;
}
export interface SmartEngineConfig {
    /** Initial compute gear: 'fast' (zero-token local) or 'smart' (hybrid local + bounded AI). */
    defaultMode: 'fast' | 'smart';
    /** Hard ceiling for total tokens (input + output) per single background smart call. */
    maxCallTokens: number;
    /** Minimum cooldown interval in milliseconds between background smart LLM calls. */
    cooldownMs: number;
    /** Timeout in milliseconds before seamlessly falling back to local fast mode. */
    timeoutMs: number;
}
export interface WebUiConfig {
    /** Enable built-in visual memory management UI (mounted on DSH webServer by default). */
    enabled: boolean;
    /** Start a separate standalone HTTP server on host:port when true (default false inside DSH). */
    standalone: boolean;
    /** Bind address for standalone mode; defaults to '127.0.0.1' for strict local-only security. */
    host: string;
    /** Listen port for standalone mode; defaults to 7999 (set 0 for OS-assigned ephemeral port). */
    port: number;
}
export interface Config {
    /** Path to SQLite database file, or ':memory:'. Defaults to $DSH_HOME/data/memory-cortex/memories.sqlite. */
    dbPath?: string;
    /** Isolation profile name (e.g. 'default', 'work', 'personal'). */
    profile: string;
    /** Explicit workspace directory override; defaults to session cwd or process.cwd(). */
    workspaceRoot?: string;
    budgets: BudgetConfig;
    retrieval: RetrievalConfig;
    metabolism: MetabolismConfig;
    distill: DistillConfig;
    privacy: PrivacyConfig;
    embedding: EmbeddingConfig;
    smart: SmartEngineConfig;
    webUi: WebUiConfig;
}
export declare const Config: Schema<Config>;
/** Resolve default SQLite path following DSH XDG category layout ($DSH_HOME/data/memory-cortex). */
export declare function resolveDefaultDbPath(configured?: string): string;
/** Deterministically derive a canonical workspace ID from a directory path. */
export declare function computeWorkspaceId(cwd?: string): string;
/** Stable repository key shared by linked Git worktrees; falls back to the canonical directory. */
export declare function computeProjectMemoryKey(cwd?: string): string;
export type PartialConfig = {
    dbPath?: string;
    profile?: string;
    workspaceRoot?: string;
    budgets?: Partial<BudgetConfig>;
    retrieval?: Partial<RetrievalConfig>;
    metabolism?: Partial<MetabolismConfig>;
    distill?: Partial<DistillConfig>;
    privacy?: Partial<PrivacyConfig>;
    embedding?: Partial<EmbeddingConfig>;
    smart?: Partial<SmartEngineConfig>;
    webUi?: Partial<WebUiConfig>;
};
/** Validate and resolve partial user config into a complete Config object using Schemastery. */
export declare function resolveConfig(raw?: PartialConfig): Config;
//# sourceMappingURL=config.d.ts.map