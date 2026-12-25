import type { MetabolismConfig } from './config.js';
import type { MemoryRecord, MemoryTier } from './types.js';
/**
 * Compute Ebbinghaus-inspired effective confidence with access reinforcement.
 * L0 pinned rules never decay (half-life = Infinity).
 */
export declare function computeEffectiveConfidence(record: Pick<MemoryRecord, 'tier' | 'confidence' | 'hitCount' | 'lastAccessedAt' | 'updatedAt'>, config: MetabolismConfig, now?: number): number;
/**
 * Compute combined near-duplicate similarity in [0, 1] from shingle Jaccard and embedding cosine.
 */
export declare function computeDuplicateSimilarity(textA: string, textB: string, vecA: Float32Array | null, vecB: Float32Array | null): number;
/** Determine whether a memory is eligible for automatic archival due to decay. */
export declare function shouldAutoArchive(record: MemoryRecord, config: MetabolismConfig, now?: number): boolean;
/** Determine whether a trashed memory has exceeded recycle-bin retention and can be purged. */
export declare function shouldPurgeTrashed(record: MemoryRecord, config: MetabolismConfig, now?: number): boolean;
/** Merge two tag lists into a deduplicated, normalized array. */
export declare function mergeTags(existing: readonly string[], incoming: readonly string[]): string[];
/** Compute reinforced confidence when a near-duplicate memory is confirmed again. */
export declare function reinforceConfidence(current: number, incoming: number): number;
/** Default half-life helper for diagnostics. */
export declare function getTierHalfLifeDays(tier: MemoryTier, config: MetabolismConfig): number;
//# sourceMappingURL=metabolism.d.ts.map