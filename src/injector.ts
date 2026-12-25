import type { Config } from './config.js'
import { computeEffectiveConfidence } from './metabolism.js'
import type { PrivacyGuard } from './privacy.js'
import type { MemoryStore } from './store.js'
import { packWithinBudget, type BudgetedCandidate } from './tokenizer.js'
import type { MemoryRecord } from './types.js'

interface SessionDedupEntry {
  readonly lastTurn: number
  readonly revision: number
}

const MS_PER_DAY = 86_400_000

function formatRelativeRecency(ts: number, now: number): string {
  const diffMs = Math.max(0, now - ts)
  const days = Math.floor(diffMs / MS_PER_DAY)
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days}d ago`
  if (days < 30) return `${Math.floor(days / 7)}w ago`
  return `${Math.floor(days / 30)}mo ago`
}

function formatExpiryHint(expiresAt: number | null, now: number): string {
  if (expiresAt == null || expiresAt <= now) return ''
  const remMs = expiresAt - now
  if (remMs < MS_PER_DAY) return ', expires today'
  return `, expires in ${Math.ceil(remMs / MS_PER_DAY)}d`
}

/**
 * KV-Cache-aware three-tier Prompt Dynamic Injector.
 * - L0 (`pinned`): Stable system prompt section (never mutates on routine L2 writes -> preserves KV-Cache).
 * - L1 (`working`): Workspace-scoped active decisions, pitfalls, and todos injected as dynamic context.
 * - L2 (`episodic`): On-demand pre-step recall reminder triggered ONLY on human user inputs,
 *   guarded by session-level Seen-ID cooldown deduplication and egress DLP sanitization.
 */
export class PromptInjector {
  private readonly config: Config
  private readonly store: MemoryStore
  private readonly privacy: PrivacyGuard
  /** Map<sessionId, Map<memoryId, SessionDedupEntry>> */
  private readonly sessionSeen = new Map<string, Map<string, SessionDedupEntry>>()
  /** Cached L0 rendered sections keyed by mutationVersion + scope + persona + sessionId */
  private readonly pinnedCache = new Map<string, string>()

  constructor(config: Config, store: MemoryStore, privacy: PrivacyGuard) {
    this.config = config
    this.store = store
    this.privacy = privacy
  }

  /** Clear all in-memory session deduplication caches (called on plugin unload). */
  clearSessionCache(sessionId?: string): void {
    if (sessionId) {
      this.sessionSeen.delete(sessionId)
    } else {
      this.sessionSeen.clear()
      this.pinnedCache.clear()
    }
  }

  private safeLine(text: string): string {
    // Always enforce egress redaction before any text reaches an LLM prompt
    return this.privacy.sanitize(text, 'redact').text
  }

  /**
   * Render L0 Pinned Hard Rules for `ctx.systemPrompt.section`.
   * Filters by active Focus Mode (`persona_id IN ('all', activePersona)`) while preserving
   * deterministic lexicographic-tie ordering so each Focus Mode stays byte-identical for KV-Cache stability.
   */
  renderPinnedSection(workspaceId: string, personaId?: string, sessionId?: string): string {
    if (this.store.isClosed) return ''
    if (!this.store.getMasterEnabled()) return ''
    const sess = sessionId ? this.store.getSession(sessionId) : null
    if (sess?.memoryPaused) return ''
    const effectivePersona = personaId ?? sess?.personaOverride ?? this.store.getActivePersona()
    const cacheKey = `${this.store.mutationVersion}:${workspaceId}:${effectivePersona}:${sessionId ?? ''}`
    const cached = this.pinnedCache.get(cacheKey)
    if (cached !== undefined) return cached

    const records = this.store.list({
      workspaceId,
      profile: this.config.profile,
      personaId: effectivePersona,
      sessionId: sessionId ?? null,
      tier: 'L0',
      status: 'active',
      limit: 50,
    })
    if (records.length === 0) {
      if (this.pinnedCache.size >= 32) {
        const oldest = this.pinnedCache.keys().next().value
        if (oldest !== undefined) this.pinnedCache.delete(oldest)
      }
      this.pinnedCache.set(cacheKey, '')
      return ''
    }

    // Deterministic order: higher importance first, then workspace over global, then id ascending
    const sorted = [...records].sort((a, b) => {
      if (b.importance !== a.importance) return b.importance - a.importance
      if (a.scope !== b.scope) return a.scope === 'workspace' ? -1 : 1
      return a.id.localeCompare(b.id)
    })

    const candidates: BudgetedCandidate<MemoryRecord>[] = sorted.map(rec => ({
      item: rec,
      score: rec.importance,
      line: `- [${rec.scope === 'workspace' ? 'Project' : 'Global'} Rule] ${this.safeLine(rec.title)}: ${this.safeLine(rec.summary)}`,
    }))

    const packed = packWithinBudget(
      candidates,
      this.config.budgets.pinnedTokens,
      '## Persistent Memory Rules (L0 - Mandatory)',
    )
    if (this.pinnedCache.size >= 32) {
      const oldest = this.pinnedCache.keys().next().value
      if (oldest !== undefined) this.pinnedCache.delete(oldest)
    }
    this.pinnedCache.set(cacheKey, packed.text)
    return packed.text
  }

  /**
   * Render L1 Project Working Memory (decisions, pitfalls, active todos) for `ctx.systemPrompt.context`.
   */
  renderWorkingContext(workspaceId: string, now = Date.now(), personaId?: string, sessionId?: string): string {
    if (this.store.isClosed) return ''
    if (!this.store.getMasterEnabled()) return ''
    const sess = sessionId ? this.store.getSession(sessionId) : null
    if (sess?.memoryPaused) return ''
    const effectivePersona = personaId ?? sess?.personaOverride ?? this.store.getActivePersona()
    const records = this.store
      .list({
        workspaceId,
        profile: this.config.profile,
        personaId: effectivePersona,
        sessionId: sessionId ?? null,
        tier: 'L1',
        status: 'active',
        limit: 80,
      })
      .filter(rec => rec.category !== 'pitfall')
    if (records.length === 0) return ''

    const scored = records
      .map(rec => {
        const eff = computeEffectiveConfidence(rec, this.config.metabolism, now)
        const scopeBoost = rec.scope === 'workspace' ? this.config.retrieval.workspaceBoost : 1.0
        return { rec, score: eff * rec.importance * scopeBoost }
      })
      .filter(x => x.score >= this.config.retrieval.minRecallConfidence)
      .sort((a, b) => b.score - a.score)

    const candidates: BudgetedCandidate<MemoryRecord>[] = scored.map(({ rec, score }) => ({
      item: rec,
      score,
      line:
        rec.category === 'pitfall' && rec.pitfallTrigger && rec.pitfallFix
          ? `- [Pitfall|${rec.id}] Avoid: ${this.safeLine(rec.pitfallTrigger)} -> Do: ${this.safeLine(rec.pitfallFix)}`
          : `- [${rec.category}|${rec.id}] ${this.safeLine(rec.title)}: ${this.safeLine(rec.summary)}`,
    }))

    const packed = packWithinBudget(
      candidates,
      this.config.budgets.workingTokens,
      '## Project Working Memory (L1)',
    )
    return packed.text
  }

  /**
   * Build bounded L2 dynamic recall `<system-reminder>` for `agent/pre-step`.
   * Applies persona isolation, proactive pitfall vaccine counting, and session-level Seen-ID cooldown.
   */
  async buildRecallReminder(params: {
    sessionId: string
    workspaceId: string
    query: string
    turn?: number
    now?: number
    personaId?: string
  }): Promise<{ text: string | null; injectedIds: string[]; estimatedTokens: number }> {
    if (this.store.isClosed || !this.store.getMasterEnabled()) {
      return { text: null, injectedIds: [], estimatedTokens: 0 }
    }
    const query = params.query.trim()
    if (!query) {
      return { text: null, injectedIds: [], estimatedTokens: 0 }
    }

    const now = params.now ?? Date.now()
    const turn = params.turn ?? 1
    const cooldown = this.config.retrieval.dedupCooldownTurns
    const sess = params.sessionId ? this.store.getSession(params.sessionId) : null
    if (sess?.memoryPaused) {
      return { text: null, injectedIds: [], estimatedTokens: 0 }
    }
    const seenMap = this.sessionSeen.get(params.sessionId) ?? new Map<string, SessionDedupEntry>()
    const effectivePersona = params.personaId ?? sess?.personaOverride ?? this.store.getActivePersona()

    const hits = await this.store.search({
      query,
      workspaceId: params.workspaceId,
      profile: this.config.profile,
      personaId: effectivePersona,
      sessionId: params.sessionId,
      tiers: ['L2', 'L1'],
      minConfidence: this.config.retrieval.minRecallConfidence,
      limit: this.config.budgets.maxRecallItems * 2,
      now,
      recordHits: true,
    })

    const isFresh = (rec: MemoryRecord): boolean => {
      const prev = seenMap.get(rec.id)
      return !(prev && prev.revision === rec.revision && cooldown > 0 && turn - prev.lastTurn < cooldown)
    }

    const freshCandidates: BudgetedCandidate<MemoryRecord>[] = []
    const addedIds = new Set<string>()
    let hasIndexLine = false

    for (const hit of hits) {
      if (!isFresh(hit.record)) continue
      const rec = hit.record
      const recency = `${formatRelativeRecency(rec.updatedAt, now)}${formatExpiryHint(rec.expiresAt, now)}`
      const expandFull = freshCandidates.length < 2 || rec.category === 'pitfall'
      let line: string
      if (rec.category === 'pitfall' && rec.pitfallTrigger && rec.pitfallFix) {
        line = `- [${rec.id}|Pitfall Warning|${recency}] Avoid: ${this.safeLine(rec.pitfallTrigger)} -> Do instead: ${this.safeLine(rec.pitfallFix)}`
      } else if (expandFull) {
        line = `- [${rec.id}|${rec.category}|${recency}] ${this.safeLine(rec.title)}: ${this.safeLine(rec.summary)}`
      } else {
        // Progressive Disclosure: compact index line saves ~60% tokens on lower-ranked hits
        line = `- [${rec.id}|index|${recency}] ${this.safeLine(rec.title)}`
        hasIndexLine = true
      }

      freshCandidates.push({
        item: rec,
        score: rec.category === 'pitfall' ? hit.score * 1.15 : hit.score,
        line,
      })
      addedIds.add(rec.id)
      if (freshCandidates.length >= this.config.budgets.maxRecallItems) break
    }

    // Associative Recall: pull up to 2 strongly linked memories from top-1 hit (zero LLM cost)
    if (hits.length > 0 && freshCandidates.length < this.config.budgets.maxRecallItems) {
      const related = this.store.getRelatedMemories(hits[0]!.record.id, {
        workspaceId: params.workspaceId,
        personaId: effectivePersona,
        sessionId: params.sessionId,
        limit: 2,
        now,
      })
      for (const rel of related) {
        if (addedIds.has(rel.id) || !isFresh(rel)) continue
        const recency = formatRelativeRecency(rel.updatedAt, now)
        freshCandidates.push({
          item: rel,
          score: 0.25,
          line: `- [${rel.id}|related|${recency}] ${this.safeLine(rel.title)}`,
        })
        addedIds.add(rel.id)
        hasIndexLine = true
        if (freshCandidates.length >= this.config.budgets.maxRecallItems) break
      }
    }

    // Open-Loop Continuity: on turn 1 of a session, gently surface 1 recent unfinished todo
    if (turn === 1) {
      const sevenDaysAgo = now - 7 * MS_PER_DAY
      const openTodos = this.store
        .list({
          workspaceId: params.workspaceId,
          profile: this.config.profile,
          personaId: effectivePersona,
          sessionId: params.sessionId,
          category: 'todo',
          status: 'active',
          now,
          limit: 5,
        })
        .filter(t => t.updatedAt >= sevenDaysAgo && !addedIds.has(t.id) && isFresh(t))
      if (openTodos.length > 0) {
        const topTodo = openTodos[0]!
        const recency = `${formatRelativeRecency(topTodo.updatedAt, now)}${formatExpiryHint(topTodo.expiresAt, now)}`
        freshCandidates.push({
          item: topTodo,
          score: 0.5,
          line: `- [${topTodo.id}|open-todo|${recency}] ${this.safeLine(topTodo.title)}: ${this.safeLine(topTodo.summary)}`,
        })
        addedIds.add(topTodo.id)
      }
    }

    if (freshCandidates.length === 0) {
      return { text: null, injectedIds: [], estimatedTokens: 0 }
    }

    const header = hasIndexLine
      ? '<system-reminder name="memory-cortex-recall">\nRelevant memories (call memory_search with ids=[...] to expand any index/related item):'
      : '<system-reminder name="memory-cortex-recall">\nRelevant long-term memories recalled for this turn:'

    const packed = packWithinBudget(
      freshCandidates,
      this.config.budgets.recallTokens,
      header,
      '</system-reminder>',
    )

    if (packed.selected.length === 0) {
      return { text: null, injectedIds: [], estimatedTokens: 0 }
    }

    const injectedIds: string[] = []
    const pitfallIds: string[] = []
    for (const sel of packed.selected) {
      injectedIds.push(sel.item.id)
      if (sel.item.category === 'pitfall') {
        pitfallIds.push(sel.item.id)
      }
      seenMap.set(sel.item.id, { lastTurn: turn, revision: sel.item.revision })
    }
    if (!this.sessionSeen.has(params.sessionId) && this.sessionSeen.size >= 200) {
      const oldestSession = this.sessionSeen.keys().next().value
      if (oldestSession !== undefined) this.sessionSeen.delete(oldestSession)
    }
    this.sessionSeen.set(params.sessionId, seenMap)

    if (pitfallIds.length > 0) {
      this.store.incrementPreventedCount(pitfallIds, params.now)
    }

    return {
      text: packed.text,
      injectedIds,
      estimatedTokens: packed.estimatedTokens,
    }
  }
}
