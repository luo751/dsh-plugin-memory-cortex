import type { DatabaseSync, StatementSync } from 'node:sqlite'
import type { Config } from '../config.js'
import { cosineSimilarity, deserializeEmbedding, type EmbeddingProvider } from '../embedding.js'
import { computeEffectiveConfidence } from '../metabolism.js'
import {
  buildCjkGramFtsQuery,
  buildTrigramFtsQuery,
  buildUnicodeFtsQuery,
  extractLikeFallbackTerms,
} from '../tokenizer.js'
import type { SearchOptions, SearchResult } from '../types.js'
import { rowToRecord, type RawMemoryRow } from './schema.js'

export interface StoreSearchContext {
  readonly db: DatabaseSync
  readonly config: Config
  readonly embedder: EmbeddingProvider
  readonly stmtSearchUnicode: StatementSync
  readonly stmtSearchTrigram: StatementSync
  readonly stmtSearchCjk: StatementSync
  readonly stmtRecordHit: StatementSync
  runInTransaction<T>(fn: () => T): T
  linkMemories(idA: string, idB: string, weightDelta?: number, now?: number): void
}

/**
 * 4-arm hybrid CJK + lexical + semantic RRF retrieval.
 * Arms: (1) FTS5 unicode61, (2) FTS5 trigram (>=3 chars), (3) FTS5 CJK unigram+bigram,
 * (4) Parameterized LIKE safety net + Semantic vector cosine reranking.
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
  const semanticLimit = candidateIds.size >= limit * 2 ? 120 : 800
  const statusClause = includeHistory ? "status != 'trashed'" : "status = 'active'"
  const semanticPool = ctx.db
    .prepare(
      `SELECT * FROM memories
       WHERE profile = ? AND ${statusClause} AND (scope = 'global' OR workspace_id = ? OR (? IS NOT NULL AND project_key = ? AND COALESCE(session_only, 0) = 0 AND category != 'todo'))
       ORDER BY updated_at DESC LIMIT ?`,
    )
    .all(profile, workspaceId, projectKey, projectKey, semanticLimit) as unknown as RawMemoryRow[]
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

  const results: SearchResult[] = []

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
    const semanticScore = Math.max(0, cosineSimilarity(queryVec, docVec))

    if (rrfScore === 0 && semanticScore < 0.22) continue

    const scopeBoost = row.scope === 'workspace' && row.workspace_id === workspaceId ? workspaceBoost : 1.0
    const combinedBase = rrfScore + semanticWeight * semanticScore
    const finalScore = combinedBase * effectiveConfidence * scopeBoost * (0.85 + 0.15 * row.importance)

    results.push({
      record,
      score: Number(finalScore.toFixed(6)),
      breakdown: {
        unicodeRank: uRank,
        trigramRank: tRank,
        cjkGramRank: cRank,
        likeRank: lRank,
        rrfScore: Number(rrfScore.toFixed(6)),
        semanticScore: Number(semanticScore.toFixed(4)),
        effectiveConfidence: Number(effectiveConfidence.toFixed(4)),
        scopeBoost,
      },
    })
  }

  results.sort((a, b) => b.score - a.score)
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
