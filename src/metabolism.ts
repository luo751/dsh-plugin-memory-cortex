import type { MetabolismConfig } from './config.js'
import { cosineSimilarity } from './embedding.js'
import { computeJaccardSimilarity, extractSimilarityShingles } from './tokenizer.js'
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

const DATE_PROVENANCE_PAREN_RE = /[（(]\s*\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?[^）)]{0,12}[）)]/g
const ISO_DATE_RE = /\b20\d{2}[-/年]\d{1,2}[-/月]\d{1,2}日?\b/g
const DEDUP_BOILERPLATE_RE =
  /(?:用户要求|用户希望|以后|对话回复应使用这一称呼|称呼偏好|称呼其为|被称为|请称呼其为|请称呼|自述|提问|这一称呼)/g
const QUOTED_ENTITY_RE = /[「『“"【]([^」』”"】]{1,16})[」』”"】]/g

/** Strip date annotations and meta-commentary noise before near-duplicate comparison. */
export function stripBoilerplateForDedup(text: string): string {
  return text
    .replace(DATE_PROVENANCE_PAREN_RE, ' ')
    .replace(ISO_DATE_RE, ' ')
    .replace(DEDUP_BOILERPLATE_RE, ' ')
    .replace(/[：:；;，,。！!？?（）()「」『』“”"【】\s]+/g, ' ')
    .trim()
}

/** Extract salient quoted entities (e.g. 「主人」) to catch paraphrased duplicates targeting the same value. */
export function extractQuotedEntities(text: string): Set<string> {
  const entities = new Set<string>()
  for (const match of text.matchAll(QUOTED_ENTITY_RE)) {
    const val = match[1]?.trim().toLowerCase()
    if (val && val.length >= 1 && val.length <= 16) {
      entities.add(val)
    }
  }
  return entities
}

/** Compute asymmetric containment |A ∩ B| / min(|A|, |B|) to catch subset duplicates. */
function computeContainmentSimilarity(sa: Set<string>, sb: Set<string>): { value: number; minSize: number } {
  const minSize = Math.min(sa.size, sb.size)
  if (minSize < 3) return { value: 0, minSize }
  let intersection = 0
  const smaller = sa.size <= sb.size ? sa : sb
  const larger = sa.size <= sb.size ? sb : sa
  for (const item of smaller) {
    if (larger.has(item)) intersection += 1
  }
  return { value: intersection / minSize, minSize }
}

/**
 * Compute combined near-duplicate similarity in [0, 1] from boilerplate-stripped Jaccard,
 * asymmetric subset containment, shared quoted-entity context, and embedding cosine.
 */
export function computeDuplicateSimilarity(
  textA: string,
  textB: string,
  vecA: Float32Array | null,
  vecB: Float32Array | null,
): number {
  const cleanA = stripBoilerplateForDedup(textA)
  const cleanB = stripBoilerplateForDedup(textB)
  const sa = extractSimilarityShingles(cleanA || textA)
  const sb = extractSimilarityShingles(cleanB || textB)

  const jaccard = computeJaccardSimilarity(cleanA || textA, cleanB || textB)
  const { value: containment, minSize } = computeContainmentSimilarity(sa, sb)
  const cos = Math.max(0, cosineSimilarity(vecA, vecB))

  let score =
    vecA && vecB
      ? 0.5 * jaccard + 0.25 * cos + 0.25 * containment
      : 0.65 * jaccard + 0.35 * containment

  // Subset duplicate boost: catches short fragments fully contained in a richer record
  if (minSize >= 3 && containment >= 0.72) {
    score = Math.max(score, 0.7 + 0.28 * containment)
  }

  // Shared quoted-entity + context overlap boost: catches paraphrased entries about the same named value
  const quotedA = extractQuotedEntities(textA)
  const quotedB = extractQuotedEntities(textB)
  if (quotedA.size > 0 && quotedB.size > 0 && (containment >= 0.3 || jaccard >= 0.2)) {
    for (const ent of quotedA) {
      if (quotedB.has(ent)) {
        score = Math.max(score, 0.86)
        break
      }
    }
  }

  return Math.max(0, Math.min(1, score))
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
