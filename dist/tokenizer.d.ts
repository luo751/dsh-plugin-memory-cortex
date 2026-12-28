export declare function isCjkStopChar(ch: string): boolean;
export declare function isCjkStopBigram(bg: string): boolean;
/**
 * Strip Chinese colloquial question shells and functional glue phrases to extract
 * high-information CJK content segments (e.g. "请问之前那个放映会后来改到哪里去了？" -> ["放映会"]).
 */
export declare function extractCjkContentTerms(text: string): string[];
/** Extract CJK character unigrams and overlapping bigrams for O(log N) FTS5 indexing. */
export declare function buildCjkGrams(text: string): string;
/** Extract clean alphanumeric/identifier tokens for FTS5 unicode61 query. */
export declare function extractAsciiTokens(text: string): string[];
/** Build safe FTS5 MATCH expression for the unicode61 lexical arm. */
export declare function buildUnicodeFtsQuery(query: string): string | null;
/**
 * Build safe FTS5 MATCH expression for the trigram arm.
 * Strictly includes only segments with length >= 3 characters so FTS5 trigram never receives short terms.
 * Extracts stripped high-information Chinese content substrings alongside 4-8 char colloquial runs
 * so queries like "放映会改到哪里了" also match "放映会".
 */
export declare function buildTrigramFtsQuery(query: string): string | null;
/**
 * Build safe FTS5 MATCH expression for the CJK unigram+bigram arm.
 * Prioritizes content-term bigrams and non-stop unigrams after stripping colloquial shells,
 * preventing pure functional stopword bigrams (e.g. "之前", "那个", "哪里") from driving recall alone.
 */
export declare function buildCjkGramFtsQuery(query: string): string | null;
/** Extract short terms (1-2 chars or symbol-heavy tokens) for parameterized LIKE fallback. */
export declare function extractLikeFallbackTerms(query: string): string[];
/** Normalize text and compute SHA-256 fingerprint for exact deduplication. */
export declare function computeFingerprint(title: string, content: string): string;
/** Extract feature set (CJK bigrams + ASCII tokens) for Jaccard near-duplicate scoring. */
export declare function extractSimilarityShingles(text: string): Set<string>;
/** Jaccard similarity between two texts in [0, 1]. */
export declare function computeJaccardSimilarity(a: string, b: string): number;
/**
 * Calibrated CJK-aware token estimator for DeepSeek V3/R1 tokenizers.
 * CJK chars ~0.68 tokens/char; ASCII/Latin ~0.28 tokens/char; minimum 1 token for non-empty text.
 */
export declare function estimateTokens(text: string): number;
/** Deterministically truncate text so its estimated tokens never exceed maxTokens. */
export declare function truncateToTokenBudget(text: string, maxTokens: number): string;
export interface BudgetedCandidate<T> {
    readonly item: T;
    readonly line: string;
    readonly score: number;
}
export interface PackedBudgetResult<T> {
    readonly selected: readonly BudgetedCandidate<T>[];
    readonly text: string;
    readonly estimatedTokens: number;
    readonly truncated: boolean;
}
/**
 * Pack formatted memory lines within a strict total token ceiling (header + lines + footer).
 * Preserves high-score items first and gracefully truncates if a single top item overflows.
 */
export declare function packWithinBudget<T>(candidates: readonly BudgetedCandidate<T>[], maxTokens: number, header?: string, footer?: string): PackedBudgetResult<T>;
//# sourceMappingURL=tokenizer.d.ts.map