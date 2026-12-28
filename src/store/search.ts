import type { DatabaseSync, StatementSync } from 'node:sqlite'
import type { Config, EmbeddingConfig } from '../config.js'
import {
  LocalFeatureEmbedder,
  cosineSimilarity,
  deserializeEmbedding,
  type EmbeddingProvider,
} from '../embedding.js'
import { computeEffectiveConfidence } from '../metabolism.js'
import { extractPhoneticProfile, type PhoneticPhraseProfile } from '../phonetic.js'
import {
  buildCjkGramFtsQuery,
  buildTrigramFtsQuery,
  buildUnicodeFtsQuery,
  extractLikeFallbackTerms,
} from '../tokenizer.js'
import type { MemoryRecord, SearchOptions, SearchResult } from '../types.js'
import { rowToRecord, type RawMemoryRow } from './schema.js'

export interface StoreSearchContext {
  readonly db: DatabaseSync
  readonly config: Config
  readonly embedder: EmbeddingProvider
  readonly embeddingProvider?: EmbeddingConfig['provider']
  readonly stmtSearchUnicode: StatementSync
  readonly stmtSearchTrigram: StatementSync
  readonly stmtSearchCjk: StatementSync
  readonly stmtRecordHit: StatementSync
  runInTransaction<T>(fn: () => T): T
  linkMemories(idA: string, idB: string, weightDelta?: number, now?: number): void
}

interface EligibleCandidate {
  readonly row: RawMemoryRow
  readonly record: MemoryRecord
  readonly effectiveConfidence: number
  readonly uRank: number | null
  readonly tRank: number | null
  readonly cRank: number | null
  readonly lRank: number | null
  readonly rrfScore: number
  readonly semanticScore: number
  readonly hasValidEmbedding: boolean
}

interface CachedDocPhonetics {
  readonly headerBigrams: ReadonlySet<string>
  readonly allBigrams: ReadonlySet<string>
  readonly allPhrases: ReadonlySet<string>
}

const DOC_PHONETIC_CACHE = new Map<string, CachedDocPhonetics>()
const MAX_DOC_PHONETIC_CACHE = 2048

/** Clear cached document phonetic phrases (called on MemoryStore.close()). */
export function clearDocPhoneticCache(): void {
  DOC_PHONETIC_CACHE.clear()
}

function getCachedDocPhonetics(row: RawMemoryRow, tags: readonly string[]): CachedDocPhonetics {
  const key = `${row.id}:${row.revision}`
  const hit = DOC_PHONETIC_CACHE.get(key)
  if (hit) return hit

  const headerProfile = extractPhoneticProfile(`${row.title} ${row.summary} ${tags.join(' ')}`)
  const bodyProfile = extractPhoneticProfile(`${row.title} ${row.summary} ${row.content} ${tags.join(' ')}`)
  const entry: CachedDocPhonetics = {
    headerBigrams: new Set(headerProfile.bigrams),
    allBigrams: new Set(bodyProfile.bigrams),
    allPhrases: new Set(bodyProfile.phrases),
  }
  if (DOC_PHONETIC_CACHE.size >= MAX_DOC_PHONETIC_CACHE) {
    const evictCount = Math.max(1, Math.floor(MAX_DOC_PHONETIC_CACHE * 0.2))
    let removed = 0
    for (const k of DOC_PHONETIC_CACHE.keys()) {
      DOC_PHONETIC_CACHE.delete(k)
      removed += 1
      if (removed >= evictCount) break
    }
  }
  DOC_PHONETIC_CACHE.set(key, entry)
  return entry
}

function computePhoneticFallbackScores(
  eligible: readonly EligibleCandidate[],
  queryPhonetic: PhoneticPhraseProfile,
  rrfK: number,
): Map<string, number> {
  const scored: Array<{ id: string; matchedPhrases: number; matchedBigrams: number; coverage: number }> = []
  const denom = Math.max(1, queryPhonetic.phrases.length * 2 + queryPhonetic.bigrams.length)

  for (const item of eligible) {
    const docPh = getCachedDocPhonetics(item.row, item.record.tags)
    let matchedPhrases = 0
    for (const p of queryPhonetic.phrases) {
      if (docPh.allPhrases.has(p)) matchedPhrases += 1
    }
    let matchedBigrams = 0
    const bgSet = queryPhonetic.maxTermLen <= 2 ? docPh.headerBigrams : docPh.allBigrams
    for (const bg of queryPhonetic.bigrams) {
      if (bgSet.has(bg)) matchedBigrams += 1
    }

    const passes =
      queryPhonetic.maxTermLen <= 2
        ? matchedBigrams >= 1
        : matchedPhrases >= 1 || matchedBigrams >= 2
    if (!passes) continue

    const coverage = Math.min(1, (matchedPhrases * 2 + matchedBigrams) / denom)
    scored.push({ id: item.row.id, matchedPhrases, matchedBigrams, coverage })
  }

  scored.sort(
    (a, b) =>
      b.matchedPhrases - a.matchedPhrases ||
      b.matchedBigrams - a.matchedBigrams ||
      b.coverage - a.coverage,
  )

  const out = new Map<string, number>()
  scored.forEach((s, idx) => {
    const rank = idx + 1
    out.set(s.id, (0.55 / (rrfK + rank)) * (0.65 + 0.35 * s.coverage))
  })
  return out
}

interface SimilarityDistribution {
  readonly count: number
  readonly minSim: number
  readonly maxSim: number
  readonly medianSim: number
  readonly meanSim: number
  readonly stdSim: number
  readonly madSim: number
}

function computeSimilarityDistribution(sims: readonly number[]): SimilarityDistribution {
  const count = sims.length
  if (count === 0) {
    return { count: 0, minSim: 0, maxSim: 0, medianSim: 0, meanSim: 0, stdSim: 0, madSim: 0 }
  }
  const sorted = [...sims].sort((a, b) => a - b)
  const mid = Math.floor(count / 2)
  const medianSim = count % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
  let sum = 0
  for (let i = 0; i < count; i += 1) sum += sims[i]!
  const meanSim = sum / count
  let varSum = 0
  for (let i = 0; i < count; i += 1) {
    const d = sims[i]! - meanSim
    varSum += d * d
  }
  const stdSim = Math.sqrt(varSum / count)
  const absDevs = sorted.map(s => Math.abs(s - medianSim)).sort((a, b) => a - b)
  const madSim = count % 2 === 1 ? absDevs[mid]! : (absDevs[mid - 1]! + absDevs[mid]!) / 2
  return {
    count,
    minSim: sorted[0]!,
    maxSim: sorted[count - 1]!,
    medianSim,
    meanSim,
    stdSim,
    madSim,
  }
}

/**
 * Dynamic CRAG abstention & Proposal admission gate for zero-lexical-hit candidates.
 * Replaces fixed cosine thresholds with live pool distribution statistics (relGap + zScore).
 */
function passesSemanticProposalGate(
  semanticScore: number,
  relGap: number,
  zScore: number,
  dist: SimilarityDistribution,
  isDenseEmbedding: boolean,
): boolean {
  if (semanticScore <= 0 || dist.count === 0) return false

  if (isDenseEmbedding) {
    // External dense / narrow-cone embeddings (e.g. BGE, MiniLM, nomic) where unrelated docs
    // cluster in a high cosine floor (e.g. 0.50~0.57). Require clear spread & outlier prominence.
    if (dist.count === 1) {
      return semanticScore >= 0.72
    }
    if (dist.count <= 4) {
      const spreadFromFloor = semanticScore - dist.minSim
      return semanticScore >= 0.68 && relGap >= 0.1 && spreadFromFloor >= 0.14
    }
    if (relGap < 0.12) return false
    if (dist.count === 5) {
      // Samuelson ceiling for N=5 is sqrt(4) = 2.0; 1.80 cleanly separates a true outlier from noise.
      return zScore >= 1.8
    }
    const robustZ = (0.6745 * relGap) / Math.max(dist.madSim, 0.01)
    return zScore >= 2.0 || (relGap >= 0.16 && robustZ >= 3.0)
  }

  // Zero-mean signed feature hashing (local-hash with bilingual concept clusters):
  // Unrelated docs sit near 0.0; genuine concept-cluster bridges sit clearly above 0.25.
  if (dist.count === 1) {
    return semanticScore >= 0.28
  }
  if (dist.count <= 4) {
    if (semanticScore >= 0.35) return true
    return semanticScore >= 0.25 && relGap >= 0.12 && semanticScore - dist.minSim >= 0.15
  }
  return semanticScore >= 0.38 && relGap >= 0.22 && zScore >= 2.4
}

/**
 * 4-arm hybrid CJK + lexical + semantic Proposal retrieval with dynamic CRAG abstention.
 * Arms: (1) FTS5 unicode61, (2) FTS5 trigram (>=3 chars), (3) FTS5 CJK unigram+bigram,
 * (4) Parameterized LIKE safety net + Semantic Proposal / Tie-break layer.
 */
export async function executeHybridSearch(
  ctx: StoreSearchContext,
  options: SearchOptions,
): Promise<SearchResult[]> {
  const query = options.query.trim()
  if (!query) return []

  const profile = options.profile ?? ctx.config.profile
  const workspaceId = options.workspaceId ?? 'global'
  const projectKey = options.projectKey ?? null
  const scopeFilter = options.scope ?? 'all'
  const limit = Math.max(1, Math.min(50, options.limit ?? 10))
  const now = options.now ?? Date.now()
  const includeHistory = options.includeHistory === true
  const minConfidence = options.minConfidence ?? 0
  const allowedTiers = options.tiers ? new Set(options.tiers) : null
  const allowedCategories = options.categories ? new Set(options.categories) : null

  const candidateCap = Math.max(60, limit * 8)

  const unicodeRanks = new Map<string, number>()
  const trigramRanks = new Map<string, number>()
  const cjkGramRanks = new Map<string, number>()
  const likeRanks = new Map<string, number>()

  const runFtsArm = (stmt: StatementSync, ftsQuery: string | null, rankMap: Map<string, number>): void => {
    if (!ftsQuery) return
    try {
      const rows = stmt.all(ftsQuery, candidateCap) as Array<{ memory_id: string }>
      rows.forEach((r, idx) => {
        if (!rankMap.has(r.memory_id)) rankMap.set(r.memory_id, idx + 1)
      })
    } catch {
      // Malformed edge-case FTS expression safely skipped; other arms remain active
    }
  }

  runFtsArm(ctx.stmtSearchUnicode, buildUnicodeFtsQuery(query), unicodeRanks)
  runFtsArm(ctx.stmtSearchTrigram, buildTrigramFtsQuery(query), trigramRanks)
  runFtsArm(ctx.stmtSearchCjk, buildCjkGramFtsQuery(query), cjkGramRanks)

  const likeTerms = extractLikeFallbackTerms(query)
  if (likeTerms.length > 0) {
    const clauses = likeTerms.map(() => '(title LIKE ? OR summary LIKE ? OR content LIKE ? OR tags_json LIKE ?)')
    const params: Array<string | number> = [profile]
    for (const term of likeTerms) {
      const pat = `%${term.replace(/[%_]/g, '')}%`
      params.push(pat, pat, pat, pat)
    }
    params.push(candidateCap)
    const statusClause = includeHistory ? "status != 'trashed'" : "status = 'active'"
    const likeRows = ctx.db
      .prepare(
        `SELECT id FROM memories
         WHERE profile = ? AND ${statusClause} AND (${clauses.join(' OR ')})
         ORDER BY updated_at DESC LIMIT ?`,
      )
      .all(...params) as Array<{ id: string }>
    likeRows.forEach((r, idx) => {
      likeRanks.set(r.id, idx + 1)
    })
  }

  const candidateIds = new Set<string>([
    ...unicodeRanks.keys(),
    ...trigramRanks.keys(),
    ...cjkGramRanks.keys(),
    ...likeRanks.keys(),
  ])

  const rowsById = new Map<string, RawMemoryRow>()
  if (candidateIds.size > 0) {
    const ids = [...candidateIds]
    const placeholders = ids.map(() => '?').join(',')
    const fetched = ctx.db
      .prepare(`SELECT * FROM memories WHERE id IN (${placeholders})`)
      .all(...ids) as unknown as RawMemoryRow[]
    for (const row of fetched) rowsById.set(row.id, row)
  }

  // Expanded bounded semantic fallback pool (800 rows when lexical recall is sparse)
  // Push paused/expired/persona/tier/category/session/scope filters directly into SQL to avoid loading irrelevant rows.
  const semanticLimit = candidateIds.size >= limit * 2 ? 120 : 800
  const statusClause = includeHistory ? "status != 'trashed'" : "status = 'active'"
  const poolWhere: string[] = ['profile = ?', statusClause]
  const poolParams: Array<string | number | null> = [profile]

  if (scopeFilter === 'global') {
    poolWhere.push("scope = 'global'")
  } else if (scopeFilter === 'workspace') {
    poolWhere.push(
      "scope = 'workspace' AND (workspace_id = ? OR (? IS NOT NULL AND project_key = ? AND COALESCE(session_only, 0) = 0 AND category != 'todo'))",
    )
    poolParams.push(workspaceId, projectKey, projectKey)
  } else {
    poolWhere.push(
      "(scope = 'global' OR workspace_id = ? OR (? IS NOT NULL AND project_key = ? AND COALESCE(session_only, 0) = 0 AND category != 'todo'))",
    )
    poolParams.push(workspaceId, projectKey, projectKey)
  }

  if (!options.includePaused) {
    poolWhere.push("(status != 'active' OR COALESCE(paused, 0) = 0)")
  }
  if (!options.includeExpired) {
    poolWhere.push("(status != 'active' OR expires_at IS NULL OR expires_at > ?)")
    poolParams.push(now)
  }
  if (options.personaId && options.personaId !== 'all') {
    poolWhere.push("(COALESCE(persona_id, 'all') = 'all' OR persona_id = ?)")
    poolParams.push(options.personaId)
  }
  if (options.onlySessionMemories && options.sessionId) {
    poolWhere.push('source_session_id = ?')
    poolParams.push(options.sessionId)
  } else if (options.sessionId) {
    poolWhere.push('(COALESCE(session_only, 0) = 0 OR source_session_id = ?)')
    poolParams.push(options.sessionId)
  } else {
    poolWhere.push('COALESCE(session_only, 0) = 0')
  }
  if (options.tiers && options.tiers.length > 0) {
    poolWhere.push(`tier IN (${options.tiers.map(() => '?').join(',')})`)
    poolParams.push(...options.tiers)
  }
  if (options.categories && options.categories.length > 0) {
    poolWhere.push(`category IN (${options.categories.map(() => '?').join(',')})`)
    poolParams.push(...options.categories)
  }

  poolParams.push(semanticLimit)
  const semanticPool = ctx.db
    .prepare(
      `SELECT * FROM memories
       WHERE ${poolWhere.join(' AND ')}
       ORDER BY updated_at DESC LIMIT ?`,
    )
    .all(...poolParams) as unknown as RawMemoryRow[]
  for (const row of semanticPool) {
    if (!rowsById.has(row.id)) rowsById.set(row.id, row)
  }

  const queryVec = await ctx.embedder.embed(query)
  const {
    rrfK,
    lexicalWeight,
    trigramWeight,
    cjkGramWeight,
    semanticWeight,
    workspaceBoost,
  } = ctx.config.retrieval

  const embeddingProvider = ctx.embeddingProvider ?? ctx.config.embedding.provider
  const isDenseEmbedding =
    embeddingProvider === 'openai-compatible' || !(ctx.embedder instanceof LocalFeatureEmbedder)

  // Pass 1: Filter eligible candidates and gather live cosine similarity distribution across the pool
  const eligible: EligibleCandidate[] = []
  const poolSims: number[] = []

  for (const row of rowsById.values()) {
    if (row.profile !== profile) continue
    if (!includeHistory && row.status !== 'active') continue
    if (includeHistory && row.status === 'trashed') continue
    if (!options.includePaused && row.status === 'active' && Boolean(row.paused)) continue
    if (!options.includeExpired && row.status === 'active' && row.expires_at != null && Number(row.expires_at) <= now) {
      continue
    }

    const sharedProjectMatch = Boolean(
      projectKey && row.project_key === projectKey && !Boolean(row.session_only) && row.category !== 'todo',
    )
    if (row.scope === 'workspace' && row.workspace_id !== workspaceId && !sharedProjectMatch) continue
    if (scopeFilter === 'global' && row.scope !== 'global') continue
    if (scopeFilter === 'workspace' && row.scope !== 'workspace') continue
    if (options.personaId && options.personaId !== 'all') {
      const rowPersona = row.persona_id || 'all'
      if (rowPersona !== 'all' && rowPersona !== options.personaId) continue
    }
    if (options.onlySessionMemories && options.sessionId) {
      if (row.source_session_id !== options.sessionId) continue
    } else if (options.sessionId) {
      if (Boolean(row.session_only) && row.source_session_id !== options.sessionId) continue
    } else if (Boolean(row.session_only)) {
      continue
    }

    if (allowedTiers && !allowedTiers.has(row.tier)) continue
    if (allowedCategories && !allowedCategories.has(row.category)) continue

    const record = rowToRecord(row)
    const effectiveConfidence = computeEffectiveConfidence(record, ctx.config.metabolism, now)
    if (effectiveConfidence < minConfidence) continue

    const uRank = unicodeRanks.get(row.id) ?? null
    const tRank = trigramRanks.get(row.id) ?? null
    const cRank = cjkGramRanks.get(row.id) ?? null
    const lRank = likeRanks.get(row.id) ?? null

    let rrfScore = 0
    if (uRank !== null) rrfScore += lexicalWeight / (rrfK + uRank)
    if (tRank !== null) rrfScore += trigramWeight / (rrfK + tRank)
    if (cRank !== null) rrfScore += cjkGramWeight / (rrfK + cRank)
    if (lRank !== null) rrfScore += 0.65 / (rrfK + lRank)

    const docVec = deserializeEmbedding(row.embedding)
    const hasValidEmbedding = Boolean(docVec && queryVec && docVec.length === queryVec.length && docVec.length > 0)
    const semanticScore = hasValidEmbedding ? Math.max(0, cosineSimilarity(queryVec, docVec)) : 0
    if (hasValidEmbedding) {
      poolSims.push(semanticScore)
    }

    eligible.push({
      row,
      record,
      effectiveConfidence,
      uRank,
      tRank,
      cRank,
      lRank,
      rrfScore,
      semanticScore,
      hasValidEmbedding,
    })
  }

  const dist = computeSimilarityDistribution(poolSims)

  // Zero-hot-path-cost Chinese homophone fallback: ONLY when eligible in-scope candidates have 0 lexical hits
  const phoneticScores = (() => {
    const hasLexicalHit = eligible.some(e => e.rrfScore > 0)
    if (hasLexicalHit || eligible.length === 0) return new Map<string, number>()
    const qPh = extractPhoneticProfile(query)
    if (qPh.bigrams.length === 0 && qPh.phrases.length === 0) return new Map<string, number>()
    return computePhoneticFallbackScores(eligible, qPh, rrfK)
  })()

  // Scale-locked two-layer scoring constants:
  // 1. Lexical tie-break cap: <= 12% of single-arm RRF Top-1 (<= 0.002 magnitude)
  const singleArmTop1 = 1.0 / (rrfK + 1)
  const lexicalTieBreakCap = semanticWeight > 0 ? Math.min(0.002, singleArmTop1 * 0.12) : 0
  // 2. Semantic Proposal ceiling: strictly below the lower bound of a single-arm lexical hit
  const minLexicalArmWeight = Math.min(
    lexicalWeight > 0 ? lexicalWeight : 0.65,
    trigramWeight > 0 ? trigramWeight : 0.65,
    cjkGramWeight > 0 ? cjkGramWeight : 0.65,
    0.65,
  )
  const lexicalFloor = minLexicalArmWeight / (rrfK + candidateCap)
  const proposalBaseCeiling = Math.min(0.004, lexicalFloor * 0.5)

  // Pass 2: Score lexical hits and CRAG-gated semantic proposals
  const results: SearchResult[] = []

  for (const item of eligible) {
    const relGap = item.hasValidEmbedding ? item.semanticScore - dist.medianSim : 0
    const zScore = item.hasValidEmbedding
      ? (item.semanticScore - dist.meanSim) / Math.max(dist.stdSim, 1e-4)
      : 0

    const phoneticRrf = phoneticScores.get(item.row.id) ?? 0
    const effectiveRrf = item.rrfScore > 0 ? item.rrfScore : phoneticRrf
    const isLexicalHit = effectiveRrf > 0
    if (!isLexicalHit) {
      if (semanticWeight <= 0) continue
      if (!passesSemanticProposalGate(item.semanticScore, relGap, zScore, dist, isDenseEmbedding)) {
        continue
      }
    }

    const scopeBoost =
      item.row.scope === 'workspace' && item.row.workspace_id === workspaceId ? workspaceBoost : 1.0
    const importanceFactor = 0.85 + 0.15 * item.row.importance

    let combinedBase: number
    let isLocalBilingualBridge = false
    if (isLexicalHit) {
      // Lexical-dominant layer: vector similarity only serves as bounded tie-breaker (<= 12% of single-arm Top-1)
      const semNorm = Math.max(0, Math.min(1, item.semanticScore))
      const tieBreakBonus = lexicalTieBreakCap * semNorm
      combinedBase = effectiveRrf + tieBreakBonus
    } else if (!isDenseEmbedding && item.semanticScore >= 0.5 && relGap >= 0.3) {
      // Local zero-mean bilingual dictionary bridge (e.g. "authentication timeout retry" -> "JWT 鉴权超时重试")
      // Only active in deterministic local-hash mode, never for dense neural embeddings.
      isLocalBilingualBridge = true
      combinedBase = singleArmTop1 * 3.6 * Math.min(1, item.semanticScore)
    } else {
      // Semantic Proposal layer: strictly capped below single-arm lexical floor
      const proposalStrength = Math.max(0.25, Math.min(1, item.semanticScore))
      combinedBase = proposalBaseCeiling * proposalStrength
    }

    const finalScore = combinedBase * item.effectiveConfidence * scopeBoost * importanceFactor

    results.push({
      record: item.record,
      score: Number(finalScore.toFixed(6)),
      breakdown: {
        unicodeRank: item.uRank,
        trigramRank: item.tRank,
        cjkGramRank: item.cRank,
        likeRank: item.lRank,
        rrfScore: Number(effectiveRrf.toFixed(6)),
        semanticScore: Number(item.semanticScore.toFixed(4)),
        effectiveConfidence: Number(item.effectiveConfidence.toFixed(4)),
        scopeBoost,
        relGap: Number(relGap.toFixed(4)),
        zScore: Number(zScore.toFixed(4)),
        retrievalLayer: isLexicalHit || isLocalBilingualBridge ? 'lexical' : 'semantic_proposal',
        phoneticFallback: item.rrfScore === 0 && phoneticRrf > 0,
      },
    })
  }

  // Strictly preserve lexical-first ordering: 0-lexical proposals never leapfrog explicit lexical hits
  results.sort((a, b) => {
    const aLex = a.breakdown.retrievalLayer === 'lexical' ? 1 : 0
    const bLex = b.breakdown.retrievalLayer === 'lexical' ? 1 : 0
    if (aLex !== bLex) return bLex - aLex
    return b.score - a.score
  })
  const topResults = results.slice(0, limit)

  if (options.recordHits !== false && topResults.length > 0) {
    ctx.runInTransaction(() => {
      for (const item of topResults) {
        ctx.stmtRecordHit.run(now, item.record.id)
      }
      if (topResults.length >= 2) {
        ctx.linkMemories(topResults[0]!.record.id, topResults[1]!.record.id, 0.4, now)
      }
    })
  }

  return topResults
}
