import type { MetabolismConfig } from './config.js';
import type { MemoryCategory, MemoryRecord, MemorySourceKind, MemoryTier } from './types.js';
/**
 * Provenance-capped maximum initial confidence by source channel (MemoryGraft defense).
 * Unconfirmed external/untrusted sources are capped <= 0.45 so they can never overwrite or
 * outrank user-confirmed facts until explicitly verified.
 */
export declare const PROVENANCE_CONFIDENCE_CAP: Readonly<Record<MemorySourceKind, number>>;
/** Clamp confidence according to source provenance when a memory is not yet user-confirmed. */
export declare function applyProvenanceConfidenceCap(confidence: number, sourceKind: MemorySourceKind, confirmed: boolean): number;
/**
 * Compute FadeMem differential forgetting confidence with access reinforcement.
 * - L0 pinned rules never decay (half-life = Infinity).
 * - Semantic truth categories (fact/decision/preference/rule/pitfall) use sub-linear beta = 0.8 (long tail).
 * - Episodic categories (experience/todo) use super-linear beta = 1.2 (faster forgetting of transient episodes).
 */
export declare function computeEffectiveConfidence(record: Pick<MemoryRecord, 'tier' | 'confidence' | 'hitCount' | 'lastAccessedAt' | 'updatedAt'> & {
    readonly category?: MemoryCategory;
}, config: MetabolismConfig, now?: number): number;
/** Strip date annotations and meta-commentary noise before near-duplicate comparison. */
export declare function stripBoilerplateForDedup(text: string): string;
/** Extract salient quoted entities (e.g. 「主人」) to catch paraphrased duplicates targeting the same value. */
export declare function extractQuotedEntities(text: string): Set<string>;
/** Extract canonical everyday concept tags for cross-language & paraphrase equivalence detection. */
export declare function extractCanonicalConcepts(text: string): Set<string>;
/**
 * Compute combined near-duplicate similarity in [0, 1] from:
 * - boilerplate-stripped Jaccard
 * - asymmetric subset containment
 * - shared quoted-entity context
 * - canonical bilingual concept equivalence (with opposite-polarity & tech-token guards)
 * - embedding cosine
 */
export declare function computeDuplicateSimilarity(textA: string, textB: string, vecA: Float32Array | null, vecB: Float32Array | null): number;
/** Determine whether a memory is eligible for automatic archival due to decay. */
export declare function shouldAutoArchive(record: MemoryRecord, config: MetabolismConfig, now?: number): boolean;
/** Determine whether a trashed memory has exceeded recycle-bin retention and can be purged. */
export declare function shouldPurgeTrashed(record: MemoryRecord, config: MetabolismConfig, now?: number): boolean;
/** Merge two tag lists into a deduplicated, normalized array (collapsing bilingual synonym twins). */
export declare function mergeTags(existing: readonly string[], incoming: readonly string[]): string[];
/** Compute reinforced confidence when a near-duplicate memory is confirmed again. */
export declare function reinforceConfidence(current: number, incoming: number): number;
/** Default half-life helper for diagnostics. */
export declare function getTierHalfLifeDays(tier: MemoryTier, config: MetabolismConfig): number;
//# sourceMappingURL=metabolism.d.ts.map