import type { MetabolismConfig } from './config.js'
import { cosineSimilarity } from './embedding.js'
import { computeJaccardSimilarity, extractSimilarityShingles } from './tokenizer.js'
import type { MemoryCategory, MemoryRecord, MemorySourceKind, MemoryTier } from './types.js'

const MS_PER_DAY = 86_400_000

/**
 * Provenance-capped maximum initial confidence by source channel (MemoryGraft defense).
 * Unconfirmed external/untrusted sources are capped <= 0.45 so they can never overwrite or
 * outrank user-confirmed facts until explicitly verified.
 */
export const PROVENANCE_CONFIDENCE_CAP: Readonly<Record<MemorySourceKind, number>> = {
  user_confirmed: 1.0,
  tool_result: 0.85,
  inferred: 0.78,
  session_summary: 0.72,
  imported: 0.75,
  legacy: 0.85,
  external_tool: 0.45,
}

/** Clamp confidence according to source provenance when a memory is not yet user-confirmed. */
export function applyProvenanceConfidenceCap(
  confidence: number,
  sourceKind: MemorySourceKind,
  confirmed: boolean,
): number {
  const clamped = Math.max(0.1, Math.min(1.0, confidence))
  if (confirmed) return clamped
  const cap = PROVENANCE_CONFIDENCE_CAP[sourceKind] ?? 0.78
  return Math.min(clamped, cap)
}

const SEMANTIC_TRUTH_CATEGORIES = new Set<MemoryCategory>(['fact', 'decision', 'preference', 'rule', 'pitfall'])
const EPISODIC_DECAY_CATEGORIES = new Set<MemoryCategory>(['experience', 'todo'])

/**
 * Compute FadeMem differential forgetting confidence with access reinforcement.
 * - L0 pinned rules never decay (half-life = Infinity).
 * - Semantic truth categories (fact/decision/preference/rule/pitfall) use sub-linear beta = 0.8 (long tail).
 * - Episodic categories (experience/todo) use super-linear beta = 1.2 (faster forgetting of transient episodes).
 */
export function computeEffectiveConfidence(
  record: Pick<MemoryRecord, 'tier' | 'confidence' | 'hitCount' | 'lastAccessedAt' | 'updatedAt'> & {
    readonly category?: MemoryCategory
  },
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
  const beta = record.category
    ? SEMANTIC_TRUTH_CATEGORIES.has(record.category)
      ? 0.8
      : EPISODIC_DECAY_CATEGORIES.has(record.category)
        ? 1.2
        : 1.0
    : 1.0
  const categoryScale = record.category
    ? SEMANTIC_TRUTH_CATEGORIES.has(record.category)
      ? 1.25
      : EPISODIC_DECAY_CATEGORIES.has(record.category)
        ? 0.75
        : 1.0
    : 1.0
  const scaledHalfLife = effectiveHalfLife * categoryScale
  const decayed =
    ageDays <= 0
      ? record.confidence
      : beta === 1.0
        ? record.confidence * Math.pow(2, -ageDays / scaledHalfLife)
        : record.confidence * Math.exp(-(Math.LN2 / scaledHalfLife) * Math.pow(ageDays, beta))
  return Math.max(config.minConfidence, Math.min(1.0, decayed))
}

const DATE_PROVENANCE_PAREN_RE = /[（(]\s*\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?[^）)]{0,16}[）)]/g
const ISO_DATE_RE = /\b20\d{2}[-/年]\d{1,2}[-/月]\d{1,2}日?\b/g
const DEDUP_BOILERPLATE_RE =
  /(?:用户要求|用户希望|以后|对话回复应使用这一称呼|称呼偏好|称呼其为|被称为|请称呼其为|请称呼|自述|提问|这一称呼|容易踩的坑|正确做法|遇到的问题|user\s+prefers?|always\s+reply|please\s+)/gi
const QUOTED_ENTITY_RE = /[「『“"【]([^」』”"】]{1,16})[」』”"】]/g

/** Canonical bilingual concept buckets for catching cross-language & paraphrased duplicates. */
const CONCEPT_BUCKETS: ReadonlyArray<{ readonly key: string; readonly re: RegExp }> = [
  { key: 'concise', re: /(?:简短|精简|简洁|少说客套|少废话|直奔主题|先说结论|直接给结论|brief|concise|short\s+answers?|direct\s+answers?|tl;?dr|skip\s+filler)/i },
  { key: 'verbose', re: /(?:非常详细|详细展开|详尽|长篇|面面俱到|全面展开|detailed|exhaustive|verbose|thorough|in-depth)/i },
  { key: 'confirm_edit', re: /(?:修改前先|改之前先|动手前先|先说明.*改|先问我|征求确认|confirm\s+before\s+edit|explain\s+before\s+edit|ask\s+before\s+edit|ask\s+first)/i },
  { key: 'direct_edit', re: /(?:直接修改|无需确认|不用问我|自动修改|edit\s+directly|without\s+asking|no\s+confirmation)/i },
  { key: 'plain_lang', re: /(?:大白话|通俗|说人话|少堆术语|少用术语|plain\s+language|plain\s+english|avoid.*jargon|no\s+jargon|simple\s+words)/i },
  { key: 'examples', re: /(?:举个?例子|配个?例子|示例|打个比方|concrete\s+examples?|include.*example|give\s+an\s+example)/i },
  { key: 'step_by_step', re: /(?:一步一步|分步骤|列清单|numbered\s+steps|step\s+by\s+step|checklist)/i },
  { key: 'verify_first', re: /(?:先验证|验证实际结果|确认实际结果|不要靠猜|verify\s+before|confirm.*result.*before|never\s+guess)/i },
  { key: 'run_checks', re: /(?:改完.*测|改动后.*检查|运行.*检查|run.*check.*after|test.*after.*change)/i },
  { key: 'docs_sync', re: /(?:同步更新.*文档|更新.*说明文档|keep\s+docs\s+in\s+sync|update.*guide.*when)/i },
  { key: 'lang_zh', re: /(?:用中文|简体中文|说中文|回复中文|reply\s+in\s+chinese|chinese\s+only)/i },
  { key: 'lang_en', re: /(?:用英文|reply\s+in\s+english|english\s+only|speak\s+english)/i },
  { key: 'addressing', re: /(?:称呼|叫我|叫其|address(?:ed|ing)?\s+(?:as|the\s+user))/i },
  { key: 'username', re: /(?:姓名|名字叫|我叫|user\s*name|my\s+name\s+is)/i },
  { key: 'pkg_pnpm', re: /\bpnpm\b/i },
  { key: 'pkg_npm', re: /\bnpm\b(?!\s+run\s+typecheck)/i },
  { key: 'pkg_yarn', re: /\byarn\b/i },
  { key: 'pkg_bun', re: /\bbun\b/i },
]

/** Opposite concept pairs that must NEVER be merged as duplicates (handled by Rule Clash Detector instead). */
const OPPOSITE_CONCEPT_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['concise', 'verbose'],
  ['confirm_edit', 'direct_edit'],
  ['lang_zh', 'lang_en'],
  ['pkg_pnpm', 'pkg_npm'],
  ['pkg_pnpm', 'pkg_yarn'],
  ['pkg_npm', 'pkg_yarn'],
]

/** Bilingual tag alias groups so merging does not keep redundant EN + ZH twins (e.g. preference + 偏好). */
const TAG_CANONICAL_ALIAS: Readonly<Record<string, string>> = {
  addressing: 'grp:addressing',
  称呼: 'grp:addressing',
  preference: 'grp:preference',
  偏好: 'grp:preference',
  'user-profile': 'grp:profile',
  profile: 'grp:profile',
  name: 'grp:name',
  姓名: 'grp:name',
  rule: 'grp:rule',
  规矩: 'grp:rule',
  规则: 'grp:rule',
  pitfall: 'grp:pitfall',
  避坑: 'grp:pitfall',
  decision: 'grp:decision',
  决定: 'grp:decision',
  todo: 'grp:todo',
  待办: 'grp:todo',
}

/** Distinct technical tokens (identifiers/numbers/versions) that prevent false-positive concept merges. */
const TECH_ID_TOKEN_RE = /\b(?:key_\d+|v\d+|[a-z]+:\w+|\d+\.\d+|mysql|postgresql|postgres|sqlite|redis|mongodb|alpha|beta|repo\s+[ab])\b/gi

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

/** Extract canonical everyday concept tags for cross-language & paraphrase equivalence detection. */
export function extractCanonicalConcepts(text: string): Set<string> {
  const concepts = new Set<string>()
  for (const bucket of CONCEPT_BUCKETS) {
    if (bucket.re.test(text)) {
      concepts.add(bucket.key)
    }
  }
  return concepts
}

function hasOppositeConcept(a: Set<string>, b: Set<string>): boolean {
  for (const [left, right] of OPPOSITE_CONCEPT_PAIRS) {
    if ((a.has(left) && b.has(right)) || (a.has(right) && b.has(left))) {
      return true
    }
  }
  return false
}

function hasConflictingTechTokens(textA: string, textB: string): boolean {
  const ta = new Set([...textA.matchAll(TECH_ID_TOKEN_RE)].map(m => m[0].toLowerCase()))
  const tb = new Set([...textB.matchAll(TECH_ID_TOKEN_RE)].map(m => m[0].toLowerCase()))
  if (ta.size === 0 && tb.size === 0) return false
  if (ta.size === tb.size) {
    for (const x of ta) {
      if (!tb.has(x)) return true
    }
    return false
  }
  return true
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
 * Compute combined near-duplicate similarity in [0, 1] from:
 * - boilerplate-stripped Jaccard
 * - asymmetric subset containment
 * - shared quoted-entity context
 * - canonical bilingual concept equivalence (with opposite-polarity & tech-token guards)
 * - embedding cosine
 */
export function computeDuplicateSimilarity(
  textA: string,
  textB: string,
  vecA: Float32Array | null,
  vecB: Float32Array | null,
): number {
  const conceptsA = extractCanonicalConcepts(textA)
  const conceptsB = extractCanonicalConcepts(textB)
  // Never merge contradictory rules; let Rule Clash Detector handle them
  if (hasOppositeConcept(conceptsA, conceptsB)) {
    return 0
  }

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

  // Guard: distinct technical tokens (e.g. key_1 vs key_2, alpha:v2 vs beta:v9, MySQL vs PostgreSQL)
  const techConflict = hasConflictingTechTokens(textA, textB)

  // Subset duplicate boost: catches short fragments fully contained in a richer record
  if (!techConflict && minSize >= 3 && containment >= 0.72) {
    score = Math.max(score, 0.7 + 0.28 * containment)
  }

  // Shared quoted-entity + context overlap boost: catches paraphrased entries about the same named value
  if (!techConflict) {
    const quotedA = extractQuotedEntities(textA)
    const quotedB = extractQuotedEntities(textB)
    if (quotedA.size > 0 && quotedB.size > 0 && (containment >= 0.3 || jaccard >= 0.2)) {
      for (const ent of quotedA) {
        if (quotedB.has(ent)) {
          score = Math.max(score, 0.89)
          break
        }
      }
    }
  }

  // Strong containment + moderate lexical overlap (e.g. paraphrased pitfalls/notes)
  if (!techConflict && minSize >= 6 && containment >= 0.45 && jaccard >= 0.25 && Math.round(containment * minSize) >= 8) {
    score = Math.max(score, 0.8)
  }

  // Canonical bilingual concept equivalence (cross-language & paraphrase dedup)
  if (!techConflict && conceptsA.size > 0 && conceptsB.size > 0) {
    let common = 0
    for (const c of conceptsA) {
      if (conceptsB.has(c)) common += 1
    }
    const minC = Math.min(conceptsA.size, conceptsB.size)
    const maxC = Math.max(conceptsA.size, conceptsB.size)
    const exactOrSubset = common === minC && maxC <= 2
    if (exactOrSubset || common / maxC >= 0.67) {
      score = Math.max(score, 0.85)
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

/** Merge two tag lists into a deduplicated, normalized array (collapsing bilingual synonym twins). */
export function mergeTags(existing: readonly string[], incoming: readonly string[]): string[] {
  const result: string[] = []
  const seenExact = new Set<string>()
  const seenAliases = new Set<string>()
  for (const t of [...existing, ...incoming]) {
    const clean = t.trim().toLowerCase()
    if (clean.length === 0 || seenExact.has(clean)) continue
    const alias = TAG_CANONICAL_ALIAS[clean]
    if (alias && seenAliases.has(alias)) continue
    seenExact.add(clean)
    if (alias) seenAliases.add(alias)
    result.push(clean)
  }
  return result.slice(0, 16)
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
