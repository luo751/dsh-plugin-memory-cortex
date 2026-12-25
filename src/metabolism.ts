import type { MetabolismConfig } from './config.js'
import { cosineSimilarity } from './embedding.js'
import { computeJaccardSimilarity } from './tokenizer.js'
import type { MemoryRecord, MemoryTier } from './types.js'

const MS_PER_DAY = 86_400_000

/**
 * Compute Ebbinghaus-inspired effective confidence with access reinforcement.
 * L0 pinned rules never decay (half-life = Infinity).
 */
export function computeEffectiveConfidence(
  record: Pick<MemoryRecord, 'tier' | 'confidence' | 'hitCount' | 'lastAccessedAt' | 'updatedAt'>,
  config: MetabolismConfig,
  now = Date.now(),
): number {
  if (record.tier === 'L0') {
    return Math.min(1.0, Math.max(0.5, record.confidence))
  }
  const halfLifeDays =
    record.tier === 'L1' ? config.workingHalfLifeDays : config.episodicHalfLifeDays
  const anchorTime = Math.max(record.lastAccessedAt, record.updatedAt)
  const ageDays = Math.max(0, (now - anchorTime) / MS_PER_DAY)
  const reinforcement = 1 + 0.25 * Math.log(1 + Math.max(0, record.hitCount))
  const effectiveHalfLife = halfLifeDays * reinforcement
  const decayed = record.confidence * Math.pow(2, -ageDays / effectiveHalfLife)
  return Math.max(config.minConfidence, Math.min(1.0, decayed))
}

/**
 * Compute combined near-duplicate similarity in [0, 1] from shingle Jaccard and embedding cosine.
 */
export function computeDuplicateSimilarity(
  textA: string,
  textB: string,
  vecA: Float32Array | null,
  vecB: Float32Array | null,
): number {
  const jaccard = computeJaccardSimilarity(textA, textB)
  const cos = Math.max(0, cosineSimilarity(vecA, vecB))
  if (vecA && vecB) {
    return 0.65 * jaccard + 0.35 * cos
  }
  return jaccard
}

/** Determine whether a memory is eligible for automatic archival due to decay. */
export function shouldAutoArchive(
  record: MemoryRecord,
  config: MetabolismConfig,
  now = Date.now(),
): boolean {
  if (record.status !== 'active') return false
  if (record.tier === 'L0') return false
  const eff = computeEffectiveConfidence(record, config, now)
  return eff < config.autoArchiveThreshold
}

/** Determine whether a trashed memory has exceeded recycle-bin retention and can be purged. */
export function shouldPurgeTrashed(
  record: MemoryRecord,
  config: MetabolismConfig,
  now = Date.now(),
): boolean {
  if (record.status !== 'trashed' || record.trashedAt === null) return false
  const ageDays = (now - record.trashedAt) / MS_PER_DAY
  return ageDays >= config.recycleBinRetentionDays
}

/** Merge two tag lists into a deduplicated, normalized array. */
export function mergeTags(existing: readonly string[], incoming: readonly string[]): string[] {
  const set = new Set<string>()
  for (const t of [...existing, ...incoming]) {
    const clean = t.trim().toLowerCase()
    if (clean.length > 0) set.add(clean)
  }
  return [...set].slice(0, 16)
}

/** Compute reinforced confidence when a near-duplicate memory is confirmed again. */
export function reinforceConfidence(current: number, incoming: number): number {
  const base = Math.max(current, incoming)
  return Math.min(1.0, Number((base + (1 - base) * 0.2).toFixed(4)))
}

/** Default half-life helper for diagnostics. */
export function getTierHalfLifeDays(tier: MemoryTier, config: MetabolismConfig): number {
  if (tier === 'L0') return Number.POSITIVE_INFINITY
  return tier === 'L1' ? config.workingHalfLifeDays : config.episodicHalfLifeDays
}
