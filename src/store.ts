import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import {
  buildAutoSummary,
  extractCrossPlatformFolderName,
  extractCrossPlatformParentName,
  generateMemoryId,
  initStoreSchema,
  isInternalDshDir,
  migrateStoreSchema,
  rowToRecord,
  rowToRevision,
  tierRank,
  type RawMemoryRow,
  type RawRevisionRow,
} from './store/schema.js'
import { clearDocPhoneticCache, executeHybridSearch } from './store/search.js'
import { executeBucketedTidy, executeMaintenance } from './store/maintenance.js'
import { executeExportJson, executeImportJson } from './store/backup.js'
import type { Config, EmbeddingConfig } from './config.js'
import { resolveDefaultDbPath } from './config.js'
import {
  cosineSimilarity,
  createEmbeddingProvider,
  deserializeEmbedding,
  serializeEmbedding,
  type EmbeddingProvider,
} from './embedding.js'
import {
  applyProvenanceConfidenceCap,
  computeDuplicateSimilarity,
  mergeTags,
  reinforceConfidence,
} from './metabolism.js'
import { PrivacyInterceptError, detectMemoryPoisoning, type PrivacyGuard } from './privacy.js'
import {
  buildCjkGrams,
  computeFingerprint,
  extractSimilarityShingles,
} from './tokenizer.js'
import type {
  ActivityKind,
  ActivityLogEntry,
  ChatSessionInfo,
  EmbeddingPreset,
  EngineMode,
  HabitSuggestion,
  LlmModelUsageSummary,
  LlmUsagePurpose,
  LlmUsageRecord,
  LlmUsageSummary,
  MaintenanceReport,
  MemoryCategory,
  MemoryObservabilityMetrics,
  MemoryRecord,
  MemoryRevision,
  MemoryScope,
  MemorySourceKind,
  MemoryStatus,
  MemoryTier,
  PendingMemoryReview,
  PersonaMode,
  ProspectiveTrigger,
  RedactionFinding,
  RevisionAction,
  RuleConflict,
  RuntimeEmbeddingSettings,
  RuntimeEmbeddingStatus,
  SearchOptions,
  SearchResult,
  StoreStats,
  TidyReport,
  UiLanguage,
  UpsertMemoryInput,
  UpsertMemoryResult,
  WorkspaceFolderInfo,
  HistoricalReference,
  MemoryAuditEntry,
} from './types.js'

import {
  computeErrorSimHash,
  hammingDistance64,
  normalizeErrorFrame,
  sanitizeControlAndBidi,
} from './antibody.js'
import { stripBoilerplateForDedup } from './metabolism.js'
import {
  computeRapportStage,
  createDefaultSoulProfile,
  createEmptySoulSignals,
  formatSoulMarkdown,
  parseSoulMarkdown,
  synthesizeSoulTraits,
  synthesizeUserPortrait,
} from './soul.js'
import type {
  SoulBanterLevel,
  SoulInteractionDelta,
  SoulProfile,
  SoulPushbackLevel,
  SoulRapportMode,
  SoulSeedType,
  SoulSignals,
  SoulTrait,
} from './types.js'

/**
 * Production SQLite storage & 4-arm CJK hybrid retrieval engine built on Node's native `node:sqlite`.
 */
export class MemoryStore {
  readonly dbPath: string
  private readonly db: DatabaseSync
  private readonly config: Config
  private readonly privacy: PrivacyGuard
  private embedder: EmbeddingProvider
  private activeEmbeddingConfig: EmbeddingConfig
  private closed = false
  private cachedEngineMode: EngineMode
  private cachedActivePersona: string
  private cachedUiLanguage: UiLanguage
  private cachedReviewBeforeSave: boolean
  private cachedMasterEnabled: boolean
  private cachedReferenceChatHistory = true
  private cachedShowSoulTab = true
  private cachedSmartModel: { provider: string; model: string } | null = null
  private _mutationVersion = 0
  private _structuralVersion = 0
  private txDepth = 0
  private cachedTotalRedactions: { version: number; total: number } | null = null
  private cachedProspectiveActive: { version: number; hasActive: boolean } | null = null
  private readonly pendingHits = new Map<string, { count: number; lastAccessedAt: number }>()
  private readonly pendingLinks = new Map<string, { a: string; b: string; weightDelta: number; now: number }>()
  private readonly pendingOutcomes: Array<{ ids: string[]; outcome: 'helpful' | 'harmful'; now: number }> = []
  private readonly pendingCompactionSoulAnchors = new Set<string>()
  private supportsExternalToolSourceKind = true
  private pendingTelemetryQueries = 0
  private pendingTelemetryHits = 0
  private flushStatsTimer: ReturnType<typeof setTimeout> | null = null
  private stmtGetById!: StatementSync
  private stmtGetSession!: StatementSync
  private stmtDeleteFtsUnicode!: StatementSync
  private stmtDeleteFtsTrigram!: StatementSync
  private stmtDeleteFtsCjk!: StatementSync
  private stmtInsertFtsUnicode!: StatementSync
  private stmtInsertFtsTrigram!: StatementSync
  private stmtInsertFtsCjk!: StatementSync
  private stmtInsertRevision!: StatementSync
  private stmtRecordHit!: StatementSync
  private stmtTotalRedactions!: StatementSync
  private stmtSearchUnicode!: StatementSync
  private stmtSearchTrigram!: StatementSync
  private stmtSearchCjk!: StatementSync
  private stmtUpsertLink!: StatementSync
  private stmtGetRelatedIds!: StatementSync
  private stmtDeleteLinksForMemory!: StatementSync

  constructor(config: Config, privacy: PrivacyGuard, embedder: EmbeddingProvider) {
    this.config = config
    this.privacy = privacy
    this.embedder = embedder
    this.activeEmbeddingConfig = { ...config.embedding }
    this.dbPath = resolveDefaultDbPath(config.dbPath)
    this.cachedEngineMode = config.smart.defaultMode
    this.cachedActivePersona = 'general'
    this.cachedUiLanguage = 'zh'
    this.cachedReviewBeforeSave = false
    this.cachedMasterEnabled = true

    if (this.dbPath !== ':memory:') {
      mkdirSync(dirname(this.dbPath), { recursive: true })
    }

    try {
      this.db = new DatabaseSync(this.dbPath)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '')
      if (/sqlite|DatabaseSync|not a constructor|Cannot find module/i.test(msg)) {
        throw new Error(
          `dsh-memory-cortex requires Node.js >= 22.13.0 with built-in node:sqlite (当前 Node 版本 ${process.version} 过低，请升级至 Node.js 22.13+): ${msg}`,
        )
      }
      throw err
    }
    this.initSchema()
    this.migrateSchema()
    const ddlRow = this.db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'memories'")
      .get() as { sql?: string } | undefined
    this.supportsExternalToolSourceKind = Boolean(
      !ddlRow?.sql || !ddlRow.sql.includes('CHECK (source_kind IN') || ddlRow.sql.includes("'external_tool'"),
    )
    this.initPreparedStatements()
    this.loadCachedSettings()
  }

  get mutationVersion(): number {
    return this._mutationVersion
  }

  get structuralVersion(): number {
    return this._structuralVersion
  }

  private bumpMutation(structural = true): void {
    this._mutationVersion += 1
    this.cachedProspectiveActive = null
    if (structural) {
      this._structuralVersion += 1
    }
  }

  hasPendingStats(): boolean {
    return (
      this.pendingHits.size > 0 ||
      this.pendingLinks.size > 0 ||
      this.pendingOutcomes.length > 0 ||
      this.pendingTelemetryQueries > 0
    )
  }

  /** Buffer lightweight recall hit/miss telemetry in memory (0 hot-path SQLite writes). */
  recordRecallTelemetry(hit: boolean): void {
    if (this.closed) return
    this.pendingTelemetryQueries += 1
    if (hit) this.pendingTelemetryHits += 1
    if (!this.flushStatsTimer) {
      this.flushStatsTimer = setTimeout(() => {
        this.flushStatsTimer = null
        try {
          this.flushPendingStats()
        } catch {
          // Non-fatal background flush failure
        }
      }, 1500)
      this.flushStatsTimer.unref?.()
    }
  }

  /**
   * Queue hot-path hit counts, co-occurrence links, and recall outcomes in memory (0 sync SQLite writes).
   * Debounced batch commit runs every 1500ms and automatically flushes before reads/maintenance/close (Read-Your-Writes).
   */
  enqueueHotPathStats(params: {
    hitIds?: readonly string[]
    linkPair?: readonly [string, string]
    outcome?: { ids: readonly string[]; kind: 'helpful' | 'harmful' }
    now?: number
  }): void {
    if (this.closed) return
    const now = params.now ?? Date.now()
    if (params.hitIds && params.hitIds.length > 0) {
      for (const id of params.hitIds) {
        if (!id) continue
        const prev = this.pendingHits.get(id)
        if (prev) {
          prev.count += 1
          if (now > prev.lastAccessedAt) prev.lastAccessedAt = now
        } else {
          this.pendingHits.set(id, { count: 1, lastAccessedAt: now })
        }
      }
    }
    if (params.linkPair && params.linkPair[0] && params.linkPair[1] && params.linkPair[0] !== params.linkPair[1]) {
      const [rawA, rawB] = params.linkPair
      const key = rawA < rawB ? `${rawA}|${rawB}` : `${rawB}|${rawA}`
      const prev = this.pendingLinks.get(key)
      if (prev) {
        prev.weightDelta += 0.4
        if (now > prev.now) prev.now = now
      } else {
        this.pendingLinks.set(key, { a: rawA, b: rawB, weightDelta: 0.4, now })
      }
    }
    if (params.outcome && params.outcome.ids.length > 0) {
      this.pendingOutcomes.push({
        ids: [...params.outcome.ids],
        outcome: params.outcome.kind,
        now,
      })
    }
    if (this.hasPendingStats() && !this.flushStatsTimer) {
      this.flushStatsTimer = setTimeout(() => {
        this.flushStatsTimer = null
        try {
          this.flushPendingStats()
        } catch {
          // Never crash background flush
        }
      }, 1500)
      this.flushStatsTimer.unref?.()
    }
  }

  /** Commit all buffered hot-path stats in a single SQLite transaction. */
  flushPendingStats(): void {
    if (this.flushStatsTimer) {
      clearTimeout(this.flushStatsTimer)
      this.flushStatsTimer = null
    }
    if (this.closed || !this.hasPendingStats()) return

    const hits = [...this.pendingHits.entries()]
    const links = [...this.pendingLinks.values()]
    const outcomes = this.pendingOutcomes.splice(0, this.pendingOutcomes.length)
    const telQueries = this.pendingTelemetryQueries
    const telHits = this.pendingTelemetryHits
    this.pendingHits.clear()
    this.pendingLinks.clear()
    this.pendingTelemetryQueries = 0
    this.pendingTelemetryHits = 0

    this.runInTransaction(() => {
      if (hits.length > 0) {
        const updateHit = this.db.prepare(
          'UPDATE memories SET hit_count = hit_count + ?, last_accessed_at = MAX(last_accessed_at, ?) WHERE id = ?',
        )
        for (const [id, entry] of hits) {
          updateHit.run(entry.count, entry.lastAccessedAt, id)
        }
      }
      for (const link of links) {
        this.linkMemories(link.a, link.b, link.weightDelta, link.now)
      }
      for (const out of outcomes) {
        this.recordRecallOutcome(out.ids, out.outcome, out.now)
      }
      if (telQueries > 0) {
        const prev = this.getSetting<{ totalQueries?: number; hitQueries?: number }>('recall_telemetry')
        this.setSetting('recall_telemetry', {
          totalQueries: Number(prev?.totalQueries ?? 0) + telQueries,
          hitQueries: Number(prev?.hitQueries ?? 0) + telHits,
          lastUpdatedAt: Date.now(),
        })
      }
    })
  }

  private initPreparedStatements(): void {
    this.stmtGetById = this.db.prepare('SELECT * FROM memories WHERE id = ?')
    this.stmtGetSession = this.db.prepare('SELECT * FROM sessions WHERE session_id = ?')
    this.stmtDeleteFtsUnicode = this.db.prepare('DELETE FROM fts_unicode WHERE memory_id = ?')
    this.stmtDeleteFtsTrigram = this.db.prepare('DELETE FROM fts_trigram WHERE memory_id = ?')
    this.stmtDeleteFtsCjk = this.db.prepare('DELETE FROM fts_cjk_gram WHERE memory_id = ?')
    this.stmtInsertFtsUnicode = this.db.prepare(
      'INSERT INTO fts_unicode (memory_id, title, summary, content, tags) VALUES (?, ?, ?, ?, ?)',
    )
    this.stmtInsertFtsTrigram = this.db.prepare(
      'INSERT INTO fts_trigram (memory_id, title, summary, content, tags) VALUES (?, ?, ?, ?, ?)',
    )
    this.stmtInsertFtsCjk = this.db.prepare(
      'INSERT INTO fts_cjk_gram (memory_id, title_grams, body_grams, tags) VALUES (?, ?, ?, ?)',
    )
    this.stmtInsertRevision = this.db.prepare(
      `INSERT INTO memory_revisions (memory_id, action, prev_status, next_status, related_memory_id, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    this.stmtRecordHit = this.db.prepare(
      'UPDATE memories SET hit_count = hit_count + 1, last_accessed_at = ? WHERE id = ?',
    )
    this.stmtTotalRedactions = this.db.prepare(
      'SELECT COALESCE(SUM(redaction_count), 0) AS total FROM memories',
    )
    this.stmtSearchUnicode = this.db.prepare(
      `SELECT memory_id, bm25(fts_unicode, 0.0, 3.0, 2.0, 1.0, 2.5) AS rank_score
       FROM fts_unicode
       WHERE fts_unicode MATCH ?
       ORDER BY rank_score ASC
       LIMIT ?`,
    )
    this.stmtSearchTrigram = this.db.prepare(
      `SELECT memory_id, bm25(fts_trigram, 0.0, 3.0, 2.0, 1.0, 2.5) AS rank_score
       FROM fts_trigram
       WHERE fts_trigram MATCH ?
       ORDER BY rank_score ASC
       LIMIT ?`,
    )
    this.stmtSearchCjk = this.db.prepare(
      `SELECT memory_id, bm25(fts_cjk_gram, 0.0, 3.0, 1.5, 2.5) AS rank_score
       FROM fts_cjk_gram
       WHERE fts_cjk_gram MATCH ?
       ORDER BY rank_score ASC
       LIMIT ?`,
    )
    this.stmtUpsertLink = this.db.prepare(
      `INSERT INTO memory_links (source_id, target_id, weight, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(source_id, target_id) DO UPDATE SET
         weight = MIN(10.0, memory_links.weight + excluded.weight),
         updated_at = excluded.updated_at`,
    )
    this.stmtGetRelatedIds = this.db.prepare(
      `SELECT target_id FROM memory_links
       WHERE source_id = ?
       ORDER BY weight DESC, updated_at DESC
       LIMIT ?`,
    )
    this.stmtDeleteLinksForMemory = this.db.prepare(
      'DELETE FROM memory_links WHERE source_id = ? OR target_id = ?',
    )
  }

  getTotalRedactions(): number {
    this.assertOpen()
    if (this.cachedTotalRedactions && this.cachedTotalRedactions.version === this._mutationVersion) {
      return this.cachedTotalRedactions.total
    }
    const row = this.stmtTotalRedactions.get() as { total: number } | undefined
    const total = Number(row?.total ?? 0)
    this.cachedTotalRedactions = { version: this._mutationVersion, total }
    return total
  }

  get isClosed(): boolean {
    return this.closed
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error('MemoryStore is already closed')
    }
  }

  private initSchema(): void {
    initStoreSchema(this.db, this.dbPath)
  }

  /** Idempotently migrate legacy v1 databases without data loss. */
  private migrateSchema(): void {
    migrateStoreSchema(this.db)
  }

  private loadCachedSettings(): void {
    const mode = this.getSetting<EngineMode>('engine_mode')
    if (mode === 'fast' || mode === 'smart') {
      this.cachedEngineMode = mode
    }
    const persona = this.getSetting<string>('active_persona')
    if (typeof persona === 'string' && persona.length > 0) {
      this.cachedActivePersona = persona
    }
    const lang = this.getSetting<UiLanguage>('ui_lang')
    if (lang === 'zh' || lang === 'en') {
      this.cachedUiLanguage = lang
    }
    const review = this.getSetting<boolean>('review_before_save')
    if (typeof review === 'boolean') {
      this.cachedReviewBeforeSave = review
    }
    const master = this.getSetting<boolean>('memory_master_enabled')
    if (typeof master === 'boolean') {
      this.cachedMasterEnabled = master
    }
    const refHistory = this.getSetting<boolean>('reference_chat_history')
    if (typeof refHistory === 'boolean') {
      this.cachedReferenceChatHistory = refHistory
    }
    const showSoul = this.getSetting<boolean>('show_soul_tab')
    if (typeof showSoul === 'boolean') {
      this.cachedShowSoulTab = showSoul
    }
    const smartModel = this.getSetting<{ provider?: unknown; model?: unknown }>('smart_model')
    if (
      smartModel &&
      typeof smartModel.provider === 'string' &&
      smartModel.provider.trim() &&
      typeof smartModel.model === 'string' &&
      smartModel.model.trim()
    ) {
      this.cachedSmartModel = {
        provider: smartModel.provider.trim(),
        model: smartModel.model.trim(),
      }
    }
    const embCfg = this.getSetting<Partial<RuntimeEmbeddingSettings>>('embedding_runtime_config')
    if (embCfg && (embCfg.provider === 'local-hash' || embCfg.provider === 'openai-compatible')) {
      const dim =
        typeof embCfg.dimensions === 'number' && Number.isFinite(embCfg.dimensions)
          ? Math.max(32, Math.min(4096, Math.round(embCfg.dimensions)))
          : embCfg.provider === 'local-hash'
            ? 256
            : 1024
      const endpoint = typeof embCfg.endpoint === 'string' ? embCfg.endpoint.trim() : ''
      if (embCfg.provider === 'local-hash' || /^https?:\/\//i.test(endpoint)) {
        this.activeEmbeddingConfig = {
          provider: embCfg.provider,
          dimensions: dim,
          endpoint: embCfg.provider === 'openai-compatible' ? endpoint : undefined,
          model: typeof embCfg.model === 'string' && embCfg.model.trim() ? embCfg.model.trim() : undefined,
          apiKeyEnv: typeof embCfg.apiKeyEnv === 'string' && embCfg.apiKeyEnv.trim() ? embCfg.apiKeyEnv.trim() : undefined,
        }
        this.embedder = createEmbeddingProvider(this.activeEmbeddingConfig, this.privacy)
      }
    }
  }

  private inferEmbeddingPreset(cfg: EmbeddingConfig): EmbeddingPreset {
    if (cfg.provider !== 'openai-compatible') return 'local'
    const ep = (cfg.endpoint ?? '').toLowerCase()
    const model = (cfg.model ?? '').toLowerCase()
    const isLocalOllama = ep.includes('127.0.0.1:11434') || ep.includes('localhost:11434')
    if (isLocalOllama && model.includes('bge-m3')) return 'ollama-bge-m3'
    if (isLocalOllama && model.includes('nomic')) return 'ollama-nomic'
    return 'openai-compatible'
  }

  private isLocalEmbeddingEndpoint(provider: string, endpoint?: string): boolean {
    if (provider !== 'openai-compatible') return true
    if (!endpoint) return false
    return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(endpoint.trim())
  }

  getEmbeddingSettings(): RuntimeEmbeddingStatus {
    const saved = this.getSetting<Partial<RuntimeEmbeddingSettings>>('embedding_runtime_config')
    const cfg = this.activeEmbeddingConfig
    const provider = cfg.provider
    const preset: EmbeddingPreset =
      saved?.preset === 'local' ||
      saved?.preset === 'ollama-bge-m3' ||
      saved?.preset === 'ollama-nomic' ||
      saved?.preset === 'openai-compatible'
        ? saved.preset
        : this.inferEmbeddingPreset(cfg)
    const endpoint = cfg.endpoint ?? ''
    const model = cfg.model ?? ''
    const apiKeyEnv = cfg.apiKeyEnv ?? ''
    const dimensions = this.embedder.dimensions
    const signature = `${provider}:${model || 'local'}:${dimensions}`
    return {
      provider,
      preset,
      endpoint,
      model,
      apiKeyEnv,
      dimensions,
      isLocalEndpoint: this.isLocalEmbeddingEndpoint(provider, endpoint),
      signature,
    }
  }

  setEmbeddingSettings(next: Partial<RuntimeEmbeddingSettings>): RuntimeEmbeddingStatus {
    const current = this.getEmbeddingSettings()
    const preset: EmbeddingPreset =
      next.preset === 'local' ||
      next.preset === 'ollama-bge-m3' ||
      next.preset === 'ollama-nomic' ||
      next.preset === 'openai-compatible'
        ? next.preset
        : next.provider === 'local-hash'
          ? 'local'
          : next.provider === 'openai-compatible'
            ? 'openai-compatible'
            : current.preset

    let provider: 'local-hash' | 'openai-compatible' = preset === 'local' ? 'local-hash' : 'openai-compatible'
    if (next.provider === 'local-hash' || next.provider === 'openai-compatible') {
      provider = next.provider
    }

    let endpoint = typeof next.endpoint === 'string' ? next.endpoint.trim() : current.endpoint
    let model = typeof next.model === 'string' ? next.model.trim() : current.model
    const apiKeyEnv = typeof next.apiKeyEnv === 'string' ? next.apiKeyEnv.trim() : current.apiKeyEnv

    if (preset === 'ollama-bge-m3') {
      if (!endpoint) endpoint = 'http://127.0.0.1:11434/v1/embeddings'
      if (!model) model = 'bge-m3'
    } else if (preset === 'ollama-nomic') {
      if (!endpoint) endpoint = 'http://127.0.0.1:11434/v1/embeddings'
      if (!model) model = 'nomic-embed-text'
    }

    if (provider === 'openai-compatible') {
      if (!/^https?:\/\//i.test(endpoint)) {
        throw new Error('Endpoint must start with http:// or https://')
      }
      if (!model) {
        model = 'bge-m3'
      }
    }

    const defaultDim = provider === 'local-hash' ? 256 : preset === 'ollama-nomic' ? 768 : 1024
    const rawDim = typeof next.dimensions === 'number' && Number.isFinite(next.dimensions) ? next.dimensions : defaultDim
    const dimensions = Math.max(32, Math.min(4096, Math.round(rawDim)))

    const persisted: RuntimeEmbeddingSettings = {
      provider,
      preset,
      endpoint: provider === 'openai-compatible' ? endpoint : '',
      model: provider === 'openai-compatible' ? model : '',
      apiKeyEnv: provider === 'openai-compatible' ? apiKeyEnv : '',
      dimensions,
    }
    this.setSetting('embedding_runtime_config', persisted)
    this.activeEmbeddingConfig = {
      provider: persisted.provider,
      dimensions: persisted.dimensions,
      endpoint: persisted.endpoint || undefined,
      model: persisted.model || undefined,
      apiKeyEnv: persisted.apiKeyEnv || undefined,
    }
    this.embedder = createEmbeddingProvider(this.activeEmbeddingConfig, this.privacy)
    this.bumpMutation()
    return this.getEmbeddingSettings()
  }

  getSmartModel(): { provider: string; model: string } | null {
    return this.cachedSmartModel ? { ...this.cachedSmartModel } : null
  }

  setSmartModel(
    selection: { provider: string; model: string } | null,
  ): { provider: string; model: string } | null {
    const clean =
      selection && selection.provider.trim() && selection.model.trim()
        ? { provider: selection.provider.trim(), model: selection.model.trim() }
        : null
    this.cachedSmartModel = clean
    this.setSetting('smart_model', clean)
    this.logActivity({
      kind: 'updated',
      title: clean ? clean.model : '跟随当前会话',
      detailZh: clean ? `切换辅助模型：${clean.model}` : '辅助模型已设为跟随当前会话',
      detailEn: clean ? `Assistant model set to: ${clean.model}` : 'Assistant model set to follow active session',
    })
    return clean ? { ...clean } : null
  }

  getMasterEnabled(): boolean {
    return this.cachedMasterEnabled
  }

  setMasterEnabled(enabled: boolean): boolean {
    const next = Boolean(enabled)
    this.cachedMasterEnabled = next
    this.bumpMutation()
    this.setSetting('memory_master_enabled', next)
    this.logActivity({
      kind: 'master_toggled',
      title: next ? '已启用记忆' : '已暂停记忆',
      detailZh: next ? '已恢复记忆注入与自动记录' : '已暂停所有会话的记忆注入与自动记录',
      detailEn: next ? 'Memory enabled across all sessions' : 'Memory paused across all sessions',
    })
    return next
  }

  getReferenceChatHistory(): boolean {
    return this.cachedReferenceChatHistory
  }

  setReferenceChatHistory(enabled: boolean): boolean {
    const next = Boolean(enabled)
    this.cachedReferenceChatHistory = next
    this.bumpMutation()
    this.setSetting('reference_chat_history', next)
    this.logActivity({
      kind: 'updated',
      title: next ? '参考近期会话历史' : '关闭近期会话历史',
      detailZh: next ? '已开启参考近期会话历史' : '已关闭参考近期会话历史',
      detailEn: next ? 'Recent session reference enabled' : 'Recent session reference disabled',
    })
    return next
  }

  getShowSoulTab(): boolean {
    return this.cachedShowSoulTab
  }

  setShowSoulTab(enabled: boolean): boolean {
    const next = Boolean(enabled)
    this.cachedShowSoulTab = next
    this.setSetting('show_soul_tab', next)
    return next
  }

  private rowToSoulProfile(row: Record<string, unknown>): SoulProfile {
    let traits: SoulTrait[] = []
    let dismissedTraitKeys: string[] = []
    let signals: SoulSignals = createEmptySoulSignals()
    try {
      const p = JSON.parse(String(row['traits_json'] ?? '[]')) as unknown
      if (Array.isArray(p)) {
        traits = p.filter((x): x is SoulTrait => Boolean(x && typeof x === 'object' && typeof (x as SoulTrait).text === 'string'))
      }
    } catch {
      traits = []
    }
    try {
      const d = JSON.parse(String(row['dismissed_trait_keys_json'] ?? '[]')) as unknown
      if (Array.isArray(d)) dismissedTraitKeys = d.filter((x): x is string => typeof x === 'string')
    } catch {
      dismissedTraitKeys = []
    }
    try {
      const s = JSON.parse(String(row['signals_json'] ?? '{}')) as unknown
      if (s && typeof s === 'object') {
        const obj = s as Partial<SoulSignals>
        signals = {
          directTurns: Number(obj.directTurns ?? 0),
          lateNightTurns: Number(obj.lateNightTurns ?? 0),
          relaxedTurns: Number(obj.relaxedTurns ?? 0),
          technicalTurns: Number(obj.technicalTurns ?? 0),
          correctionCount: Number(obj.correctionCount ?? 0),
          humorHits: Number(obj.humorHits ?? 0),
          concisePraise: Number(obj.concisePraise ?? 0),
        }
      }
    } catch {
      signals = createEmptySoulSignals()
    }
    const seedRaw = String(row['seed_type'] ?? 'partner')
    const seedType: SoulSeedType =
      seedRaw === 'witty_friend' || seedRaw === 'gentle_confidant' || seedRaw === 'custom' ? seedRaw : 'partner'
    const rapportMode: SoulRapportMode = row['rapport_mode'] === 'instant_close' ? 'instant_close' : 'natural'
    const stageRaw = String(row['rapport_stage'] ?? 'stranger')
    const rapportStage = stageRaw === 'close' || stageRaw === 'familiar' ? stageRaw : 'stranger'
    const banterRaw = String(row['banter_level'] ?? 'natural')
    const banterLevel: SoulBanterLevel =
      banterRaw === 'restrained' || banterRaw === 'lively' ? banterRaw : 'natural'
    const pushbackRaw = String(row['pushback_level'] ?? 'candid')
    const pushbackLevel: SoulPushbackLevel =
      pushbackRaw === 'gentle' || pushbackRaw === 'sharp' ? pushbackRaw : 'candid'
    return {
      personaId: String(row['persona_id']),
      enabled: Boolean(row['enabled']),
      seedType,
      customSeedText: String(row['custom_seed_text'] ?? ''),
      rapportMode,
      rapportStage,
      banterLevel,
      pushbackLevel,
      interactionTurns: Number(row['interaction_turns'] ?? 0),
      pendingTurns: Number(row['pending_turns'] ?? 0),
      positiveSignals: Number(row['positive_signals'] ?? 0),
      jointPitfallFixes: Number(row['joint_pitfall_fixes'] ?? 0),
      memoryHits: Number(row['memory_hits'] ?? 0),
      traits,
      dismissedTraitKeys,
      userPortrait: String(row['user_portrait'] ?? ''),
      portraitLocked: Boolean(row['portrait_locked']),
      signals,
      lastCrystallizedAt: row['last_crystallized_at'] != null ? Number(row['last_crystallized_at']) : null,
      createdAt: Number(row['created_at'] ?? Date.now()),
      updatedAt: Number(row['updated_at'] ?? Date.now()),
    }
  }

  private persistSoulProfile(profile: SoulProfile): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO soul_profiles (
           persona_id, enabled, seed_type, custom_seed_text, rapport_mode, rapport_stage,
           banter_level, pushback_level,
           interaction_turns, pending_turns, positive_signals, joint_pitfall_fixes, memory_hits,
           traits_json, dismissed_trait_keys_json, user_portrait, portrait_locked,
           signals_json, last_crystallized_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        profile.personaId,
        profile.enabled ? 1 : 0,
        profile.seedType,
        profile.customSeedText,
        profile.rapportMode,
        profile.rapportStage,
        profile.banterLevel ?? 'natural',
        profile.pushbackLevel ?? 'candid',
        profile.interactionTurns,
        profile.pendingTurns,
        profile.positiveSignals,
        profile.jointPitfallFixes,
        profile.memoryHits,
        JSON.stringify(profile.traits),
        JSON.stringify(profile.dismissedTraitKeys),
        profile.userPortrait,
        profile.portraitLocked ? 1 : 0,
        JSON.stringify(profile.signals),
        profile.lastCrystallizedAt,
        profile.createdAt,
        profile.updatedAt,
      )
  }

  getSoulProfile(personaId?: string): SoulProfile {
    this.assertOpen()
    const id = personaId?.trim() || this.cachedActivePersona || 'general'
    const row = this.db.prepare('SELECT * FROM soul_profiles WHERE persona_id = ?').get(id) as
      | Record<string, unknown>
      | undefined
    if (!row) return createDefaultSoulProfile(id)
    return this.rowToSoulProfile(row)
  }

  listEnabledSoulIds(): string[] {
    this.assertOpen()
    const rows = this.db.prepare('SELECT persona_id FROM soul_profiles WHERE enabled = 1').all() as Array<{
      persona_id: string
    }>
    return rows.map(r => r.persona_id)
  }

  updateSoulProfile(
    personaId: string,
    patch: {
      enabled?: boolean
      seedType?: SoulSeedType
      customSeedText?: string
      rapportMode?: SoulRapportMode
      banterLevel?: SoulBanterLevel
      pushbackLevel?: SoulPushbackLevel
      userPortrait?: string
      portraitLocked?: boolean
    },
    now = Date.now(),
  ): SoulProfile {
    this.assertOpen()
    const current = this.getSoulProfile(personaId)
    const nextSeed = patch.seedType ?? current.seedType
    const nextMode = patch.rapportMode ?? current.rapportMode
    const nextBanter = patch.banterLevel ?? current.banterLevel
    const nextPushback = patch.pushbackLevel ?? current.pushbackLevel
    const safeCustomSeed =
      patch.customSeedText !== undefined
        ? this.privacy.sanitize(patch.customSeedText.trim(), 'redact').text.slice(0, 240)
        : current.customSeedText
    const safePortrait =
      patch.userPortrait !== undefined
        ? this.privacy.sanitize(patch.userPortrait.trim(), 'redact').text.slice(0, 260)
        : current.userPortrait

    const next: SoulProfile = {
      ...current,
      enabled: patch.enabled ?? current.enabled,
      seedType: nextSeed,
      customSeedText: safeCustomSeed,
      rapportMode: nextMode,
      banterLevel: nextBanter,
      pushbackLevel: nextPushback,
      rapportStage: computeRapportStage({
        rapportMode: nextMode,
        interactionTurns: current.interactionTurns,
        positiveSignals: current.positiveSignals,
        jointPitfallFixes: current.jointPitfallFixes,
        memoryHits: current.memoryHits,
      }),
      userPortrait: safePortrait,
      portraitLocked: patch.portraitLocked ?? (patch.userPortrait !== undefined ? true : current.portraitLocked),
      updatedAt: now,
    }
    this.persistSoulProfile(next)
    this.bumpMutation()
    return next
  }

  /** Safely import an external SOUL.md character card into the given persona profile. */
  importSoulMarkdown(personaId: string, markdown: string, now = Date.now()): SoulProfile {
    this.assertOpen()
    const current = this.getSoulProfile(personaId)
    const parsed = parseSoulMarkdown(markdown, this.privacy)
    const importedTraits: SoulTrait[] = parsed.traits.map((text, idx) => {
      const id = `trait_md_${now.toString(36)}_${idx}_${randomBytes(2).toString('hex')}`
      return {
        id,
        key: id,
        text,
        origin: 'manual',
        createdAt: now,
      }
    })
    const keptEvolved = current.traits.filter(t => t.origin === 'evolved').slice(0, 2)
    const mergedTraits =
      importedTraits.length > 0
        ? [...keptEvolved, ...importedTraits.slice(0, 4)].slice(0, 6)
        : current.traits
    const next: SoulProfile = {
      ...current,
      enabled: true,
      seedType: 'custom',
      customSeedText: parsed.customSeedText || current.customSeedText,
      banterLevel: parsed.banterLevel ?? current.banterLevel,
      pushbackLevel: parsed.pushbackLevel ?? current.pushbackLevel,
      traits: mergedTraits,
      updatedAt: now,
    }
    this.persistSoulProfile(next)
    this.bumpMutation()
    return next
  }

  /** Export a privacy-safe SOUL.md character card (strictly excludes userPortrait & memories). */
  exportSoulMarkdown(personaId: string, lang?: UiLanguage): string {
    this.assertOpen()
    const profile = this.getSoulProfile(personaId)
    return formatSoulMarkdown(profile, lang ?? this.cachedUiLanguage, this.privacy)
  }

  addSoulTrait(personaId: string, text: string, now = Date.now()): SoulProfile {
    this.assertOpen()
    const clean = this.privacy.sanitize(text.trim(), 'redact').text.slice(0, 140)
    if (!clean) return this.getSoulProfile(personaId)
    const current = this.getSoulProfile(personaId)
    const id = `trait_${now.toString(36)}_${randomBytes(2).toString('hex')}`
    const trait: SoulTrait = {
      id,
      key: id,
      text: clean,
      origin: 'manual',
      createdAt: now,
    }
    const next: SoulProfile = {
      ...current,
      traits: [...current.traits.slice(-5), trait],
      updatedAt: now,
    }
    this.persistSoulProfile(next)
    this.bumpMutation()
    return next
  }

  removeSoulTrait(personaId: string, traitId: string, now = Date.now()): SoulProfile {
    this.assertOpen()
    const current = this.getSoulProfile(personaId)
    const target = current.traits.find(t => t.id === traitId)
    if (!target) return current
    const dismissed =
      target.origin === 'evolved' && !current.dismissedTraitKeys.includes(target.key)
        ? [...current.dismissedTraitKeys, target.key]
        : current.dismissedTraitKeys
    const next: SoulProfile = {
      ...current,
      traits: current.traits.filter(t => t.id !== traitId),
      dismissedTraitKeys: dismissed,
      updatedAt: now,
    }
    this.persistSoulProfile(next)
    this.bumpMutation()
    return next
  }

  /**
   * Quietly accumulate interaction signals WITHOUT bumping `mutationVersion`,
   * keeping `renderPinnedSection` byte-identical for prefix caching between milestones.
   */
  recordSoulInteraction(personaId: string, delta: SoulInteractionDelta, now = Date.now()): SoulProfile {
    this.assertOpen()
    const current = this.getSoulProfile(personaId)
    if (!current.enabled) return current
    const turns = Math.max(0, Math.round(delta.turns ?? 0))
    const signals: SoulSignals = {
      directTurns: current.signals.directTurns + turns,
      lateNightTurns: current.signals.lateNightTurns + (delta.lateNight ? 1 : 0),
      relaxedTurns: current.signals.relaxedTurns + (delta.relaxed ? 1 : 0),
      technicalTurns: current.signals.technicalTurns + (delta.technical ? 1 : 0),
      correctionCount: current.signals.correctionCount + (delta.correction ? 1 : 0),
      humorHits: current.signals.humorHits + (delta.humorHit ? 1 : 0),
      concisePraise: current.signals.concisePraise + (delta.concisePraise ? 1 : 0),
    }
    const next: SoulProfile = {
      ...current,
      interactionTurns: current.interactionTurns + turns,
      pendingTurns: current.pendingTurns + turns,
      positiveSignals: current.positiveSignals + Math.max(0, Math.round(delta.positiveSignals ?? 0)),
      jointPitfallFixes: current.jointPitfallFixes + Math.max(0, Math.round(delta.jointPitfallFixes ?? 0)),
      memoryHits: current.memoryHits + Math.max(0, Math.round(delta.memoryHits ?? 0)),
      signals,
      updatedAt: now,
    }
    this.persistSoulProfile(next)
    return next
  }

  /**
   * Milestone crystallization: promote rapport stage, synthesize new traits,
   * refresh unlocked user portrait, reset pendingTurns, and bump `mutationVersion`
   * ONLY when visible state actually changes (or `force: true`).
   */
  crystallizeSoul(
    personaId?: string,
    options?: { force?: boolean; now?: number },
  ): { profile: SoulProfile; updated: boolean; addedTraits: SoulTrait[] } {
    this.assertOpen()
    const now = options?.now ?? Date.now()
    const current = this.getSoulProfile(personaId)
    if (!current.enabled && !options?.force) {
      return { profile: current, updated: false, addedTraits: [] }
    }
    const memories = this.list({
      profile: this.config.profile,
      personaId: current.personaId,
      status: 'active',
      includePaused: false,
      limit: 120,
      now,
    })
    const nextStage = computeRapportStage(current)
    const { nextTraits, added } = synthesizeSoulTraits(current, memories, this.cachedUiLanguage, now)
    const nextPortrait = current.portraitLocked
      ? current.userPortrait
      : synthesizeUserPortrait(memories, this.cachedUiLanguage, this.privacy)
    const changed =
      Boolean(options?.force) ||
      nextStage !== current.rapportStage ||
      added.length > 0 ||
      nextPortrait !== current.userPortrait

    const next: SoulProfile = {
      ...current,
      rapportStage: nextStage,
      traits: nextTraits,
      userPortrait: nextPortrait,
      pendingTurns: 0,
      lastCrystallizedAt: now,
      updatedAt: now,
    }
    this.persistSoulProfile(next)
    if (changed) {
      this.bumpMutation()
      if (added.length > 0 || nextStage !== current.rapportStage) {
        this.logActivity(
          {
            kind: 'updated',
            title: '默契加深',
            detailZh:
              added.length > 0
                ? `默契加深：长出了 ${added.length} 条新的相处习惯`
                : '默契加深：相处阶段已自然推进',
            detailEn:
              added.length > 0
                ? `Rapport grew: ${added.length} new habit(s) formed`
                : 'Rapport grew: relationship stage moved forward',
          },
          now,
        )
      }
    }
    return { profile: next, updated: changed, addedTraits: added }
  }

  /** Find 1 memory that expired within the last 48 hours and has not yet been followed up. */
  findFollowUpCandidate(
    workspaceId: string,
    personaId: string,
    now = Date.now(),
    projectKey?: string | null,
  ): MemoryRecord | null {
    this.assertOpen()
    const cutoff = now - 48 * 3_600_000
    const row = this.db
      .prepare(
        `SELECT * FROM memories
         WHERE profile = ? AND status = 'active' AND COALESCE(paused, 0) = 0
           AND COALESCE(followup_done, 0) = 0
           AND expires_at IS NOT NULL AND expires_at <= ? AND expires_at >= ?
           AND (persona_id = 'all' OR persona_id = ?)
           AND (scope = 'global' OR workspace_id = ? OR (scope = 'workspace' AND ? IS NOT NULL AND project_key = ? AND COALESCE(session_only, 0) = 0))
         ORDER BY expires_at DESC LIMIT 1`,
      )
      .get(this.config.profile, now, cutoff, personaId, workspaceId, projectKey ?? null, projectKey ?? null) as
      | RawMemoryRow
      | undefined
    return row ? rowToRecord(row) : null
  }

  /** Mark a memory's post-expiry follow-up cue as delivered (does NOT bump mutationVersion). */
  markFollowUpDone(id: string): void {
    this.assertOpen()
    this.db.prepare('UPDATE memories SET followup_done = 1 WHERE id = ?').run(id)
  }

  /** Check whether an auto-distilled memory matches an existing anti-relearning tombstone. */
  isTombstoned(input: {
    profile: string
    scope: MemoryScope
    workspaceId: string
    projectKey?: string | null
    title: string
    content: string
  }): boolean {
    this.assertOpen()
    const fp = computeFingerprint(input.title, input.content)
    const rows = this.db
      .prepare(
        `SELECT fingerprint, norm_text FROM memory_tombstones
         WHERE profile = ?
           AND (
             (scope = 'global' AND ? = 'global')
             OR (scope = 'workspace' AND (workspace_id = ? OR (? IS NOT NULL AND project_key = ?)))
           )
         ORDER BY created_at DESC LIMIT 120`,
      )
      .all(
        input.profile,
        input.scope,
        input.workspaceId,
        input.projectKey ?? null,
        input.projectKey ?? null,
      ) as Array<{ fingerprint: string; norm_text: string }>
    const incomingText = `${input.title}\n${input.content}`.trim()
    for (const r of rows) {
      if (r.fingerprint === fp) return true
      if (computeDuplicateSimilarity(incomingText, r.norm_text, null, null) >= 0.78) return true
    }
    return false
  }

  /** Clear matching tombstones when user manually saves, confirms, or restores a memory. */
  clearMatchingTombstones(input: {
    profile: string
    scope: MemoryScope
    workspaceId: string
    projectKey?: string | null
    title: string
    content: string
  }): number {
    this.assertOpen()
    const fp = computeFingerprint(input.title, input.content)
    const rows = this.db
      .prepare(
        `SELECT id, fingerprint, norm_text FROM memory_tombstones
         WHERE profile = ?
           AND (
             (scope = 'global' AND ? = 'global')
             OR (scope = 'workspace' AND (workspace_id = ? OR (? IS NOT NULL AND project_key = ?)))
           )
         ORDER BY created_at DESC LIMIT 120`,
      )
      .all(
        input.profile,
        input.scope,
        input.workspaceId,
        input.projectKey ?? null,
        input.projectKey ?? null,
      ) as Array<{ id: string; fingerprint: string; norm_text: string }>
    const incomingText = `${input.title}\n${input.content}`.trim()
    let removed = 0
    const delStmt = this.db.prepare('DELETE FROM memory_tombstones WHERE id = ?')
    for (const r of rows) {
      if (r.fingerprint === fp || computeDuplicateSimilarity(incomingText, r.norm_text, null, null) >= 0.78) {
        delStmt.run(r.id)
        removed += 1
      }
    }
    return removed
  }

  /** Match an active pitfall antibody by 64-bit SimHash Hamming distance <= 4 or high-confidence trigger overlap. */
  findMatchingPitfallReflex(
    errorText: string,
    options: { workspaceId: string; projectKey?: string | null; personaId?: string },
  ): MemoryRecord | null {
    this.assertOpen()
    const cleanErr = errorText.trim()
    if (cleanErr.length < 6) return null
    const incomingSig = computeErrorSimHash(cleanErr)
    const normErr = normalizeErrorFrame(cleanErr)
    const persona = options.personaId ?? this.cachedActivePersona ?? 'general'
    const now = Date.now()
    const rows = this.db
      .prepare(
        `SELECT * FROM memories
         WHERE profile = ? AND status = 'active' AND category = 'pitfall'
           AND paused = 0
           AND (expires_at IS NULL OR expires_at > ?)
           AND (persona_id = 'all' OR persona_id = ?)
           AND (scope = 'global' OR workspace_id = ? OR (scope = 'workspace' AND ? IS NOT NULL AND project_key = ? AND COALESCE(session_only, 0) = 0))
         ORDER BY importance DESC, prevented_count DESC, updated_at DESC LIMIT 80`,
      )
      .all(
        this.config.profile,
        now,
        persona,
        options.workspaceId,
        options.projectKey ?? null,
        options.projectKey ?? null,
      ) as unknown as RawMemoryRow[]

    let bestRow: RawMemoryRow | null = null
    let bestScore = -1

    for (const row of rows) {
      const triggerText = row.pitfall_trigger || row.content
      let rowHi = row.err_sig_hi != null ? Number(row.err_sig_hi) : null
      let rowLo = row.err_sig_lo != null ? Number(row.err_sig_lo) : null
      if (rowHi === null || rowLo === null) {
        const computed = computeErrorSimHash(triggerText)
        if (computed) {
          rowHi = computed.hi
          rowLo = computed.lo
        }
      }

      let score = -1
      if (incomingSig && rowHi !== null && rowLo !== null) {
        const dist = hammingDistance64(incomingSig.hi, incomingSig.lo, rowHi, rowLo)
        if (dist <= 4) {
          score = 100 - dist * 10
        }
      }
      if (score < 0) {
        const normTrig = normalizeErrorFrame(triggerText)
        if (normTrig.length >= 10 && (normErr.includes(normTrig) || normTrig.includes(normErr))) {
          score = 65
        } else {
          const sim = computeDuplicateSimilarity(normErr, normTrig, null, null)
          if (sim >= 0.62) score = Math.round(sim * 60)
        }
      }
      if (score > bestScore) {
        bestScore = score
        bestRow = row
      }
    }

    return bestRow ? rowToRecord(bestRow) : null
  }

  /**
   * Outcome-based utility self-healing:
   * - `helpful`: increments helpful_count and gently reinforces confidence (no mutationVersion bump).
   * - `harmful`: ONLY touches unconfirmed (`confirmed = 0`) non-L0 memories; auto-pauses when
   *   `harmful_count >= 3` and `confidence < 0.35`. Strictly immune: `confirmed = 1` and `tier = 'L0'`.
   */
  recordRecallOutcome(
    memoryIds: readonly string[],
    outcome: 'helpful' | 'harmful',
    now = Date.now(),
  ): { pausedIds: string[] } {
    this.assertOpen()
    const uniqueIds = [...new Set(memoryIds.filter(Boolean))]
    if (uniqueIds.length === 0) return { pausedIds: [] }

    const pausedIds: string[] = []
    this.runInTransaction(() => {
      for (const id of uniqueIds) {
        const row = this.stmtGetById.get(id) as RawMemoryRow | undefined
        if (!row || row.status !== 'active' || row.paused) continue
        if (outcome === 'helpful') {
          const nextConf = Math.min(1.0, Number(row.confidence) + 0.04)
          this.db
            .prepare('UPDATE memories SET helpful_count = COALESCE(helpful_count, 0) + 1, confidence = ? WHERE id = ?')
            .run(nextConf, id)
        } else {
          // MemRL Type Guard: strictly immune -> confirmed memories, L0 pinned rules,
          // and objective factual/architectural records (fact, decision, rule).
          // Only unconfirmed inferred experience/preference/pitfall/todo entries may be penalized.
          if (
            Boolean(row.confirmed) ||
            row.tier === 'L0' ||
            row.category === 'fact' ||
            row.category === 'decision' ||
            row.category === 'rule'
          ) {
            continue
          }
          const nextHarmful = Number(row.harmful_count ?? 0) + 1
          const nextConf = Math.max(0.1, Number(row.confidence) - 0.18)
          const shouldPause = nextHarmful >= 3 && nextConf < 0.35
          if (shouldPause) {
            this.db
              .prepare('UPDATE memories SET harmful_count = ?, confidence = ?, paused = 1, updated_at = ? WHERE id = ?')
              .run(nextHarmful, nextConf, now, id)
            pausedIds.push(id)
            this.logActivity(
              {
                kind: 'paused',
                title: row.title,
                detailZh: `自动收起疑似过时或帮倒忙的未确认经验：${row.title}`,
                detailEn: `Auto-paused unconfirmed memory after repeated mismatches: ${row.title}`,
              },
              now,
            )
          } else {
            this.db
              .prepare('UPDATE memories SET harmful_count = ?, confidence = ? WHERE id = ?')
              .run(nextHarmful, nextConf, id)
          }
        }
      }
      if (pausedIds.length > 0) {
        this.bumpMutation()
      }
      // REALM Post-Recall Edge Reconsolidation: adjust link topology weights among co-recalled memories
      if (uniqueIds.length >= 2) {
        const capped = uniqueIds.slice(0, 4)
        for (let i = 0; i < capped.length; i += 1) {
          for (let j = i + 1; j < capped.length; j += 1) {
            const a = capped[i]!
            const b = capped[j]!
            if (outcome === 'helpful') {
              this.db
                .prepare(
                  `UPDATE memory_links
                   SET weight = MIN(5.0, weight + 0.35), updated_at = ?
                   WHERE (source_id = ? AND target_id = ?) OR (source_id = ? AND target_id = ?)`,
                )
                .run(now, a, b, b, a)
            } else {
              this.db
                .prepare(
                  `UPDATE memory_links
                   SET weight = weight - 0.25, updated_at = ?
                   WHERE (source_id = ? AND target_id = ?) OR (source_id = ? AND target_id = ?)`,
                )
                .run(now, a, b, b, a)
              this.db
                .prepare(
                  `DELETE FROM memory_links
                   WHERE weight <= 0.1
                     AND ((source_id = ? AND target_id = ?) OR (source_id = ? AND target_id = ?))`,
                )
                .run(a, b, b, a)
            }
          }
        }
      }
    })
    return { pausedIds }
  }

  /** Record a failed/abandoned approach for a session (max 4 LRU items, sanitized, no mutationVersion bump). */
  recordSessionDeadEnd(sessionId: string, workspaceId: string, summary: string, now = Date.now()): void {
    this.assertOpen()
    const sid = sessionId.trim()
    if (!sid) return
    const safe = sanitizeControlAndBidi(this.privacy.sanitize(summary, 'redact').text).slice(0, 140)
    if (safe.length < 8) return

    const existing = this.db
      .prepare('SELECT id, summary, compacted FROM session_dead_ends WHERE session_id = ? ORDER BY updated_at DESC')
      .all(sid) as Array<{ id: string; summary: string; compacted: number }>
    const alreadyCompacted = existing.some(e => e.compacted === 1) ? 1 : 0

    for (const row of existing) {
      if (computeDuplicateSimilarity(safe, row.summary, null, null) >= 0.72) {
        this.db.prepare('UPDATE session_dead_ends SET summary = ?, updated_at = ? WHERE id = ?').run(safe, now, row.id)
        if (alreadyCompacted === 1) this.bumpMutation(true)
        return
      }
    }

    const id = `de_${now.toString(36)}_${randomBytes(3).toString('hex')}`
    this.db
      .prepare(
        `INSERT INTO session_dead_ends (id, session_id, workspace_id, summary, compacted, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, sid, workspaceId || 'global', safe, alreadyCompacted, now)

    if (existing.length >= 4) {
      const toDrop = existing.slice(3)
      const del = this.db.prepare('DELETE FROM session_dead_ends WHERE id = ?')
      for (const old of toDrop) del.run(old.id)
    }
    if (alreadyCompacted === 1) this.bumpMutation(true)
  }

  /** Mark a session as compacted so its recorded dead-ends surface in future working context. */
  markSessionCompacted(sessionId: string): void {
    this.assertOpen()
    const sid = sessionId.trim()
    if (!sid) return
    this.db.prepare('UPDATE session_dead_ends SET compacted = 1 WHERE session_id = ?').run(sid)
    if (!this.pendingCompactionSoulAnchors.has(sid) && this.pendingCompactionSoulAnchors.size >= 200) {
      const oldest = this.pendingCompactionSoulAnchors.values().next().value
      if (oldest !== undefined) this.pendingCompactionSoulAnchors.delete(oldest)
    }
    this.pendingCompactionSoulAnchors.add(sid)
    this.bumpMutation(true)
  }

  /** Consume a one-shot post-compaction persona re-anchor flag for a session. */
  consumeCompactionSoulAnchor(sessionId: string): boolean {
    const sid = sessionId.trim()
    if (!sid) return false
    return this.pendingCompactionSoulAnchors.delete(sid)
  }

  /** List dead-ends for a session that has undergone context compaction. */
  listCompactedDeadEnds(sessionId: string, limit = 4): Array<{ id: string; summary: string; updatedAt: number }> {
    this.assertOpen()
    const sid = sessionId.trim()
    if (!sid) return []
    const rows = this.db
      .prepare(
        `SELECT id, summary, updated_at FROM session_dead_ends
         WHERE session_id = ? AND compacted = 1
         ORDER BY updated_at DESC LIMIT ?`,
      )
      .all(sid, Math.max(1, Math.min(4, limit))) as Array<{ id: string; summary: string; updated_at: number }>
    return rows.map(r => ({ id: r.id, summary: r.summary, updatedAt: Number(r.updated_at) }))
  }

  logActivity(
    entry: { kind: ActivityKind; title: string; detailZh: string; detailEn: string },
    now = Date.now(),
  ): void {
    if (this.closed) return
    try {
      const safeTitle = this.privacy.sanitize(entry.title.trim().slice(0, 60), 'redact').text
      const safeZh = this.privacy.sanitize(entry.detailZh.trim().slice(0, 140), 'redact').text
      const safeEn = this.privacy.sanitize(entry.detailEn.trim().slice(0, 140), 'redact').text
      this.db
        .prepare(
          'INSERT INTO activity_log (kind, title, detail_zh, detail_en, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(entry.kind, safeTitle, safeZh, safeEn, now)
      this.db.exec(
        'DELETE FROM activity_log WHERE id NOT IN (SELECT id FROM activity_log ORDER BY id DESC LIMIT 80)',
      )
    } catch {
      // Never let audit logging disrupt core memory mutations
    }
  }

  listActivity(limit = 40): ActivityLogEntry[] {
    this.assertOpen()
    const cap = Math.max(1, Math.min(80, Math.floor(limit)))
    const rows = this.db
      .prepare('SELECT id, kind, title, detail_zh, detail_en, created_at FROM activity_log ORDER BY id DESC LIMIT ?')
      .all(cap) as Array<{
      id: number
      kind: ActivityKind
      title: string
      detail_zh: string
      detail_en: string
      created_at: number
    }>
    return rows.map(r => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      detailZh: r.detail_zh,
      detailEn: r.detail_en,
      createdAt: r.created_at,
    }))
  }

  recordLlmUsage(
    entry: {
      purpose: LlmUsagePurpose
      provider: string
      model: string
      inputTokens: number
      outputTokens: number
      estimated: boolean
    },
    now = Date.now(),
  ): void {
    if (this.closed) return
    try {
      const provider = (entry.provider || 'host').trim().slice(0, 64)
      const model = (entry.model || 'default').trim().slice(0, 96)
      const inputTokens = Math.max(0, Math.round(entry.inputTokens))
      const outputTokens = Math.max(0, Math.round(entry.outputTokens))
      const totalTokens = inputTokens + outputTokens

      this.db
        .prepare(
          `INSERT INTO llm_usage_log (purpose, provider, model, input_tokens, output_tokens, total_tokens, estimated, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(entry.purpose, provider, model, inputTokens, outputTokens, totalTokens, entry.estimated ? 1 : 0, now)
      this.db.exec(
        'DELETE FROM llm_usage_log WHERE id NOT IN (SELECT id FROM llm_usage_log ORDER BY id DESC LIMIT 200)',
      )

      const cur = this.getSetting<{
        totalCalls: number
        totalInputTokens: number
        totalOutputTokens: number
        totalTokens: number
        byModel: Record<string, LlmModelUsageSummary>
      }>('llm_usage_totals') ?? {
        totalCalls: 0,
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalTokens: 0,
        byModel: {},
      }
      const key = `${provider}::${model}`
      const prev = cur.byModel[key] ?? {
        provider,
        model,
        calls: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        lastUsedAt: 0,
      }
      cur.totalCalls += 1
      cur.totalInputTokens += inputTokens
      cur.totalOutputTokens += outputTokens
      cur.totalTokens += totalTokens
      cur.byModel[key] = {
        provider,
        model,
        calls: prev.calls + 1,
        inputTokens: prev.inputTokens + inputTokens,
        outputTokens: prev.outputTokens + outputTokens,
        totalTokens: prev.totalTokens + totalTokens,
        lastUsedAt: now,
      }
      this.setSetting('llm_usage_totals', cur, now)

      this.logActivity(
        {
          kind: 'updated',
          title: model,
          detailZh: `模型辅助（${model}）：消耗 ${totalTokens} Token`,
          detailEn: `Model assist (${model}): ${totalTokens} tokens`,
        },
        now,
      )
    } catch {
      // Never let usage tracking disturb core distillation
    }
  }

  getLlmUsage(
    limit = 30,
    currentModel: { readonly provider: string; readonly model: string } | null = null,
  ): LlmUsageSummary {
    this.assertOpen()
    const cap = Math.max(1, Math.min(100, Math.floor(limit)))
    const totals = this.getSetting<{
      totalCalls: number
      totalInputTokens: number
      totalOutputTokens: number
      totalTokens: number
      byModel: Record<string, LlmModelUsageSummary>
    }>('llm_usage_totals') ?? {
      totalCalls: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalTokens: 0,
      byModel: {},
    }
    const rows = this.db
      .prepare(
        `SELECT id, purpose, provider, model, input_tokens, output_tokens, total_tokens, estimated, created_at
         FROM llm_usage_log ORDER BY id DESC LIMIT ?`,
      )
      .all(cap) as Array<{
      id: number
      purpose: LlmUsagePurpose
      provider: string
      model: string
      input_tokens: number
      output_tokens: number
      total_tokens: number
      estimated: number
      created_at: number
    }>
    const recent: LlmUsageRecord[] = rows.map(r => ({
      id: r.id,
      purpose: r.purpose,
      provider: r.provider,
      model: r.model,
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      totalTokens: Number(r.total_tokens),
      estimated: Boolean(r.estimated),
      createdAt: r.created_at,
    }))
    const byModel = Object.values(totals.byModel).sort((a, b) => b.lastUsedAt - a.lastUsedAt)
    return {
      totalCalls: Number(totals.totalCalls ?? 0),
      totalInputTokens: Number(totals.totalInputTokens ?? 0),
      totalOutputTokens: Number(totals.totalOutputTokens ?? 0),
      totalTokens: Number(totals.totalTokens ?? 0),
      selectedModel: this.getSmartModel(),
      currentModel: currentModel ? { provider: currentModel.provider, model: currentModel.model } : null,
      byModel,
      recent,
    }
  }

  resetLlmUsage(): void {
    this.assertOpen()
    this.db.exec('DELETE FROM llm_usage_log;')
    this.setSetting('llm_usage_totals', {
      totalCalls: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalTokens: 0,
      byModel: {},
    })
  }

  setMemoryPaused(id: string, paused: boolean, now = Date.now()): MemoryRecord | null {
    this.assertOpen()
    const nextPaused = Boolean(paused)
    return this.runInTransaction(() => {
      const existing = this.db
        .prepare("SELECT * FROM memories WHERE id = ? AND status = 'active'")
        .get(id) as RawMemoryRow | undefined
      if (!existing) return null
      this.db
        .prepare('UPDATE memories SET paused = ?, updated_at = ? WHERE id = ?')
        .run(nextPaused ? 1 : 0, now, id)
      this.bumpMutation()
      const updated = this.stmtGetById.get(id) as unknown as RawMemoryRow
      this.logActivity(
        {
          kind: nextPaused ? 'paused' : 'resumed',
          title: updated.title,
          detailZh: nextPaused ? `暂停：${updated.title}` : `恢复：${updated.title}`,
          detailEn: nextPaused ? `Paused: ${updated.title}` : `Resumed: ${updated.title}`,
        },
        now,
      )
      return rowToRecord(updated)
    })
  }

  getReviewBeforeSave(): boolean {
    return this.cachedReviewBeforeSave
  }

  setReviewBeforeSave(enabled: boolean): boolean {
    this.cachedReviewBeforeSave = Boolean(enabled)
    this.setSetting('review_before_save', this.cachedReviewBeforeSave)
    return this.cachedReviewBeforeSave
  }

  addPendingReview(input: UpsertMemoryInput): PendingMemoryReview | null {
    this.assertOpen()
    const profile = input.profile ?? this.config.profile
    const scope: MemoryScope = input.scope ?? 'workspace'
  const workspaceId = scope === 'global' ? 'global' : (input.workspaceId ?? 'global')
    const tier: MemoryTier = input.tier ?? 'L2'
    const category = input.category ?? 'experience'
    const personaId = input.personaId ?? 'all'
    const samePersona = (a: string, b: string): boolean =>
      a === b || ((a === 'all' || a === 'general') && (b === 'all' || b === 'general'))
    const topicKey = input.topicKey?.trim() ? input.topicKey.trim().toLowerCase() : null
    const projectKey = input.projectKey?.trim() || null
    const sourceKind = input.sourceKind ?? (input.sourceSessionId ? 'session_summary' : 'inferred')

    // Always apply privacy guard before queueing so secrets never sit in review queue
    const titleSanitized = this.privacy.sanitize(input.title.trim(), 'redact').text
    const contentSanitized = this.privacy.sanitize(input.content.trim(), 'redact').text
    const triggerSanitized = input.pitfallTrigger ? this.privacy.sanitize(input.pitfallTrigger.trim(), 'redact').text : null
    const fixSanitized = input.pitfallFix ? this.privacy.sanitize(input.pitfallFix.trim(), 'redact').text : null
    const incomingText = `${titleSanitized}\n${triggerSanitized ?? ''}\n${fixSanitized ?? ''}\n${contentSanitized}`

    // Dedup against existing pending reviews (semantic/paraphrase similarity, not just exact match)
    const pendingRows = this.db
      .prepare('SELECT * FROM pending_reviews WHERE profile = ? ORDER BY created_at DESC LIMIT 100')
      .all(profile) as Array<Record<string, unknown>>
    for (const row of pendingRows) {
      const existing = this.rowToPendingReview(row)
      const existingText = `${existing.title}\n${existing.pitfallTrigger ?? ''}\n${existing.pitfallFix ?? ''}\n${existing.content}`
      if (
        existing.scope === scope &&
        existing.workspaceId === workspaceId &&
        samePersona(existing.personaId, personaId) &&
        existing.topicKey === topicKey &&
        computeDuplicateSimilarity(incomingText, existingText, null, null) >= 0.72
      ) {
        return existing
      }
    }

    // Skip queueing if already covered by an active memory in the same scope/global pool
    const activeRows = this.db
      .prepare(
        `SELECT * FROM memories
          WHERE profile = ? AND status = 'active' AND (scope = 'global' OR workspace_id = ?)
         ORDER BY updated_at DESC LIMIT 120`,
      )
      .all(profile, workspaceId) as unknown as RawMemoryRow[]
    for (const row of activeRows) {
      const activeText = `${row.title}\n${row.pitfall_trigger ?? ''}\n${row.pitfall_fix ?? ''}\n${row.content}`
      if (
        (row.scope === scope || row.scope === 'global') &&
        (row.scope === 'global' || row.workspace_id === workspaceId) &&
        samePersona(row.persona_id || 'all', personaId) &&
        Boolean(row.session_only) === Boolean(input.sessionOnly) &&
        (!input.sessionOnly || row.source_session_id === (input.sourceSessionId ?? null)) &&
        computeDuplicateSimilarity(incomingText, activeText, null, null) >= 0.75
      ) {
        return null
      }
    }

    const id = `rev_${randomBytes(6).toString('hex')}`
    const now = Date.now()
    const tags = Array.isArray(input.tags) ? input.tags.filter(t => typeof t === 'string' && t.trim()) : []
    const confidence = Math.max(0.1, Math.min(1, input.confidence ?? 0.78))
    const target = input.supersedesId ? this.getById(input.supersedesId) : null
    const targetRevision = target?.revision ?? null
    const exactTopicTarget = topicKey
      ? this.db.prepare(`SELECT revision FROM memories WHERE profile = ? AND status = 'active' AND scope = ? AND workspace_id = ? AND COALESCE(persona_id, 'all') = ? AND topic_key = ? ORDER BY updated_at DESC LIMIT 1`)
          .get(profile, scope, workspaceId, personaId, topicKey) as { revision: number } | undefined
      : undefined

    this.db
      .prepare(
        `INSERT INTO pending_reviews (
          id, profile, workspace_id, tier, category, scope, persona_id,
              title, content, pitfall_trigger, pitfall_fix, tags_json, confidence, source_session_id,
              topic_key, supersedes_id, session_only, source_kind, target_revision, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        profile,
        workspaceId,
        tier,
        category,
        scope,
        personaId,
        titleSanitized,
        contentSanitized,
        triggerSanitized,
        fixSanitized,
        JSON.stringify(tags),
        confidence,
        input.sourceSessionId ?? null,
        topicKey,
        input.supersedesId ?? null,
        input.sessionOnly ? 1 : 0,
        sourceKind,
        targetRevision ?? exactTopicTarget?.revision ?? null,
        now,
      )

    return {
      id,
      profile,
      workspaceId,
      tier,
      category,
      scope,
      personaId,
      title: titleSanitized,
      content: contentSanitized,
      pitfallTrigger: triggerSanitized,
      pitfallFix: fixSanitized,
      tags,
      confidence,
      sourceSessionId: input.sourceSessionId ?? null,
      sourceKind,
      topicKey,
      supersedesId: input.supersedesId ?? null,
      sessionOnly: Boolean(input.sessionOnly),
      confirmed: false,
      lastValidatedAt: null,
      targetRevision: targetRevision ?? exactTopicTarget?.revision ?? null,
      createdAt: now,
    }
  }

  private rowToPendingReview(row: Record<string, unknown>): PendingMemoryReview {
    let tags: string[] = []
    try {
      const parsed = JSON.parse(String(row['tags_json'] ?? '[]'))
      if (Array.isArray(parsed)) tags = parsed.filter(t => typeof t === 'string')
    } catch {
      tags = []
    }
    return {
      id: String(row['id']),
      profile: String(row['profile']),
      workspaceId: String(row['workspace_id']),
      tier: String(row['tier']) as MemoryTier,
      category: String(row['category']) as PendingMemoryReview['category'],
      scope: String(row['scope']) as MemoryScope,
      personaId: String(row['persona_id']),
      title: String(row['title']),
      content: String(row['content']),
      pitfallTrigger: row['pitfall_trigger'] != null ? String(row['pitfall_trigger']) : null,
      pitfallFix: row['pitfall_fix'] != null ? String(row['pitfall_fix']) : null,
      tags,
      confidence: Number(row['confidence'] ?? 0.78),
      sourceSessionId: row['source_session_id'] != null ? String(row['source_session_id']) : null,
      sourceKind: String(row['source_kind'] ?? 'inferred') as PendingMemoryReview['sourceKind'],
      topicKey: row['topic_key'] != null ? String(row['topic_key']) : null,
      supersedesId: row['supersedes_id'] != null ? String(row['supersedes_id']) : null,
      sessionOnly: Boolean(row['session_only']),
      confirmed: false,
      lastValidatedAt: null,
      targetRevision: row['target_revision'] != null ? Number(row['target_revision']) : null,
      createdAt: Number(row['created_at']),
    }
  }

  listPendingReviews(profile?: string): PendingMemoryReview[] {
    this.assertOpen()
    const targetProfile = profile ?? this.config.profile
    const rows = this.db
      .prepare('SELECT * FROM pending_reviews WHERE profile = ? ORDER BY created_at DESC LIMIT 100')
      .all(targetProfile) as Array<Record<string, unknown>>
    return rows.map(r => this.rowToPendingReview(r))
  }

  getPendingReviewById(id: string): PendingMemoryReview | null {
    this.assertOpen()
    const row = this.db.prepare('SELECT * FROM pending_reviews WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined
    return row ? this.rowToPendingReview(row) : null
  }

  deletePendingReview(id: string): boolean {
    this.assertOpen()
    const res = this.db.prepare('DELETE FROM pending_reviews WHERE id = ?').run(id)
    return Number(res.changes) > 0
  }

  getSetting<T>(key: string): T | null {
    this.assertOpen()
    const row = this.db.prepare('SELECT value_json FROM settings_kv WHERE key = ?').get(key) as
      | { value_json: string }
      | undefined
    if (!row) return null
    try {
      return JSON.parse(row.value_json) as T
    } catch {
      return null
    }
  }

  setSetting(key: string, value: unknown, now = Date.now()): void {
    this.assertOpen()
    this.db
      .prepare(
        `INSERT INTO settings_kv (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), now)
  }

  getEngineMode(): EngineMode {
    return this.cachedEngineMode
  }

  setEngineMode(mode: EngineMode): EngineMode {
    this.cachedEngineMode = mode
    this.setSetting('engine_mode', mode)
    return mode
  }

  getUiLanguage(): UiLanguage {
    return this.cachedUiLanguage
  }

  setUiLanguage(lang: UiLanguage): UiLanguage {
    this.cachedUiLanguage = lang
    this.setSetting('ui_lang', lang)
    return lang
  }

  getActivePersona(): string {
    return this.cachedActivePersona
  }

  setActivePersona(personaId: string): PersonaMode {
    this.assertOpen()
    const row = this.db.prepare('SELECT * FROM personas WHERE id = ?').get(personaId) as
      | { id: string; icon: string; name_zh: string; name_en: string; builtin: number; sort_order: number; created_at: number }
      | undefined
    if (!row) {
      throw new Error(`Persona mode "${personaId}" not found`)
    }
    this.cachedActivePersona = row.id
    this.bumpMutation()
    this.setSetting('active_persona', row.id)
    return {
      id: row.id,
      icon: row.icon,
      nameZh: row.name_zh,
      nameEn: row.name_en,
      builtin: row.builtin === 1,
      sortOrder: row.sort_order,
      createdAt: row.created_at,
    }
  }

  listPersonas(): PersonaMode[] {
    this.assertOpen()
    const rows = this.db
      .prepare('SELECT * FROM personas ORDER BY sort_order ASC, created_at ASC')
      .all() as Array<{
      id: string
      icon: string
      name_zh: string
      name_en: string
      builtin: number
      sort_order: number
      created_at: number
    }>
    return rows.map(r => ({
      id: r.id,
      icon: r.icon,
      nameZh: r.name_zh,
      nameEn: r.name_en,
      builtin: r.builtin === 1,
      sortOrder: r.sort_order,
      createdAt: r.created_at,
    }))
  }

  createPersona(input: { icon: string; nameZh: string; nameEn?: string }, now = Date.now()): PersonaMode {
    this.assertOpen()
    const id = `mode_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
    const icon = input.icon.trim()
    const nameZh = input.nameZh.trim()
    const nameEn = (input.nameEn ?? nameZh).trim()
    this.db
      .prepare(
        `INSERT INTO personas (id, icon, name_zh, name_en, builtin, sort_order, created_at)
         VALUES (?, ?, ?, ?, 0, 100, ?)`,
      )
      .run(id, icon, nameZh, nameEn, now)
    return { id, icon, nameZh, nameEn, builtin: false, sortOrder: 100, createdAt: now }
  }

  deletePersona(personaId: string): boolean {
    this.assertOpen()
    if (!personaId || personaId === 'general') return false
    return this.runInTransaction(() => {
      const existing = this.db.prepare('SELECT id FROM personas WHERE id = ?').get(personaId) as
        | { id: string }
        | undefined
      if (!existing) return false
      this.db.prepare("UPDATE memories SET persona_id = 'general' WHERE persona_id = ?").run(personaId)
      this.db.prepare('UPDATE sessions SET persona_override = NULL WHERE persona_override = ?').run(personaId)
      this.db.prepare('DELETE FROM personas WHERE id = ?').run(personaId)
      if (this.cachedActivePersona === personaId) {
        this.cachedActivePersona = 'general'
        this.setSetting('active_persona', 'general')
      }
      this.bumpMutation()
      return true
    })
  }

  incrementPreventedCount(memoryIds: readonly string[], now = Date.now()): void {
    this.assertOpen()
    if (memoryIds.length === 0) return
    const titles: string[] = []
    this.runInTransaction(() => {
      const selectStmt = this.db.prepare("SELECT title FROM memories WHERE id = ? AND category = 'pitfall'")
      const stmt = this.db.prepare(
        "UPDATE memories SET prevented_count = prevented_count + 1, last_accessed_at = ? WHERE id = ? AND category = 'pitfall'",
      )
      for (const id of memoryIds) {
        const row = selectStmt.get(id) as { title: string } | undefined
        if (row) titles.push(row.title)
        stmt.run(now, id)
      }
      this.bumpMutation()
    })
    for (const title of titles) {
      this.logActivity(
        {
          kind: 'pitfall_prevented',
          title,
          detailZh: `触发避坑提醒：${title}`,
          detailEn: `Triggered warning: ${title}`,
        },
        now,
      )
    }
  }

  recordHabitSignal(
    params: {
      profile: string
      habitKey: string
      titleZh: string
      titleEn: string
      ruleZh: string
      ruleEn: string
      threshold?: number
    },
    now = Date.now(),
  ): HabitSuggestion {
    this.assertOpen()
    const threshold = params.threshold ?? 3
    return this.runInTransaction(() => {
      const existing = this.db
        .prepare('SELECT * FROM habit_signals WHERE profile = ? AND habit_key = ?')
        .get(params.profile, params.habitKey) as
        | {
            profile: string
            habit_key: string
            count: number
            title_zh: string
            title_en: string
            rule_zh: string
            rule_en: string
            status: HabitSuggestion['status']
            updated_at: number
          }
        | undefined

      const nextCount = (existing?.count ?? 0) + 1
      let nextStatus: HabitSuggestion['status'] = existing?.status ?? 'observing'
      if (nextStatus === 'observing' && nextCount >= threshold) {
        nextStatus = 'pending'
      }

      this.db
        .prepare(
          `INSERT INTO habit_signals (profile, habit_key, count, title_zh, title_en, rule_zh, rule_en, status, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(profile, habit_key) DO UPDATE SET
             count = excluded.count,
             title_zh = excluded.title_zh,
             title_en = excluded.title_en,
             rule_zh = excluded.rule_zh,
             rule_en = excluded.rule_en,
             status = excluded.status,
             updated_at = excluded.updated_at`,
        )
        .run(
          params.profile,
          params.habitKey,
          nextCount,
          params.titleZh,
          params.titleEn,
          params.ruleZh,
          params.ruleEn,
          nextStatus,
          now,
        )

      return {
        habitKey: params.habitKey,
        profile: params.profile,
        count: nextCount,
        titleZh: params.titleZh,
        titleEn: params.titleEn,
        ruleZh: params.ruleZh,
        ruleEn: params.ruleEn,
        status: nextStatus,
        updatedAt: now,
      }
    })
  }

  listPendingHabits(profile = this.config.profile): HabitSuggestion[] {
    this.assertOpen()
    const rows = this.db
      .prepare("SELECT * FROM habit_signals WHERE profile = ? AND status = 'pending' ORDER BY updated_at DESC")
      .all(profile) as Array<{
      profile: string
      habit_key: string
      count: number
      title_zh: string
      title_en: string
      rule_zh: string
      rule_en: string
      status: HabitSuggestion['status']
      updated_at: number
    }>
    return rows.map(r => ({
      habitKey: r.habit_key,
      profile: r.profile,
      count: r.count,
      titleZh: r.title_zh,
      titleEn: r.title_en,
      ruleZh: r.rule_zh,
      ruleEn: r.rule_en,
      status: r.status,
      updatedAt: r.updated_at,
    }))
  }

  getHabitByKey(habitKey: string, profile = this.config.profile): HabitSuggestion | null {
    this.assertOpen()
    const r = this.db
      .prepare('SELECT * FROM habit_signals WHERE profile = ? AND habit_key = ?')
      .get(profile, habitKey) as
      | {
          profile: string
          habit_key: string
          count: number
          title_zh: string
          title_en: string
          rule_zh: string
          rule_en: string
          status: HabitSuggestion['status']
          updated_at: number
        }
      | undefined
    if (!r) return null
    return {
      habitKey: r.habit_key,
      profile: r.profile,
      count: r.count,
      titleZh: r.title_zh,
      titleEn: r.title_en,
      ruleZh: r.rule_zh,
      ruleEn: r.rule_en,
      status: r.status,
      updatedAt: r.updated_at,
    }
  }

  updateHabitStatus(habitKey: string, status: HabitSuggestion['status'], profile = this.config.profile, now = Date.now()): void {
    this.assertOpen()
    this.db
      .prepare('UPDATE habit_signals SET status = ?, updated_at = ? WHERE profile = ? AND habit_key = ?')
      .run(status, now, profile, habitKey)
  }

  createRuleConflict(
    params: {
      profile: string
      leftMemoryId: string
      rightMemoryId: string
      topicZh: string
      topicEn: string
      reasonZh: string
      reasonEn: string
    },
    now = Date.now(),
  ): RuleConflict | null {
    this.assertOpen()
    if (params.leftMemoryId === params.rightMemoryId) return null

    // Avoid duplicate or previously-dismissed conflict pair in either order
    const existing = this.db
      .prepare(
        `SELECT * FROM rule_conflicts
         WHERE profile = ?
           AND ((left_memory_id = ? AND right_memory_id = ?) OR (left_memory_id = ? AND right_memory_id = ?))
           AND status IN ('pending', 'dismissed')
         LIMIT 1`,
      )
      .get(
        params.profile,
        params.leftMemoryId,
        params.rightMemoryId,
        params.rightMemoryId,
        params.leftMemoryId,
      ) as { id: string } | undefined
    if (existing) return null

    const id = `cf_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
    this.db
      .prepare(
        `INSERT INTO rule_conflicts (id, profile, left_memory_id, right_memory_id, topic_zh, topic_en, reason_zh, reason_en, status, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL)`,
      )
      .run(
        id,
        params.profile,
        params.leftMemoryId,
        params.rightMemoryId,
        params.topicZh,
        params.topicEn,
        params.reasonZh,
        params.reasonEn,
        now,
      )

    return {
      id,
      profile: params.profile,
      leftMemoryId: params.leftMemoryId,
      rightMemoryId: params.rightMemoryId,
      topicZh: params.topicZh,
      topicEn: params.topicEn,
      reasonZh: params.reasonZh,
      reasonEn: params.reasonEn,
      status: 'pending',
      createdAt: now,
      resolvedAt: null,
    }
  }

  listPendingConflicts(profile = this.config.profile): RuleConflict[] {
    this.assertOpen()
    const rows = this.db
      .prepare(
        `SELECT rc.* FROM rule_conflicts rc
         JOIN memories ml ON ml.id = rc.left_memory_id AND ml.status = 'active'
         JOIN memories mr ON mr.id = rc.right_memory_id AND mr.status = 'active'
         WHERE rc.profile = ? AND rc.status = 'pending'
         ORDER BY rc.created_at DESC`,
      )
      .all(profile) as Array<{
      id: string
      profile: string
      left_memory_id: string
      right_memory_id: string
      topic_zh: string
      topic_en: string
      reason_zh: string
      reason_en: string
      status: RuleConflict['status']
      created_at: number
      resolved_at: number | null
    }>
    return rows.map(r => ({
      id: r.id,
      profile: r.profile,
      leftMemoryId: r.left_memory_id,
      rightMemoryId: r.right_memory_id,
      topicZh: r.topic_zh,
      topicEn: r.topic_en,
      reasonZh: r.reason_zh,
      reasonEn: r.reason_en,
      status: r.status,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
    }))
  }

  resolveRuleConflict(
    conflictId: string,
    decision: 'keep_left' | 'keep_right' | 'keep_both',
    now = Date.now(),
  ): RuleConflict | null {
    this.assertOpen()
    const row = this.db.prepare('SELECT * FROM rule_conflicts WHERE id = ?').get(conflictId) as
      | {
          id: string
          profile: string
          left_memory_id: string
          right_memory_id: string
          topic_zh: string
          topic_en: string
          reason_zh: string
          reason_en: string
          status: RuleConflict['status']
          created_at: number
          resolved_at: number | null
        }
      | undefined
    if (!row) return null

    if (decision === 'keep_left') {
      this.trashMemory(row.right_memory_id, 'Resolved rule clash (kept left rule)', now)
    } else if (decision === 'keep_right') {
      this.trashMemory(row.left_memory_id, 'Resolved rule clash (kept right rule)', now)
    }

    const nextStatus: RuleConflict['status'] =
      decision === 'keep_left'
        ? 'resolved_left'
        : decision === 'keep_right'
          ? 'resolved_right'
          : 'dismissed'

    this.db
      .prepare('UPDATE rule_conflicts SET status = ?, resolved_at = ? WHERE id = ?')
      .run(nextStatus, now, conflictId)

    return {
      id: row.id,
      profile: row.profile,
      leftMemoryId: row.left_memory_id,
      rightMemoryId: row.right_memory_id,
      topicZh: row.topic_zh,
      topicEn: row.topic_en,
      reasonZh: row.reason_zh,
      reasonEn: row.reason_en,
      status: nextStatus,
      createdAt: row.created_at,
      resolvedAt: now,
    }
  }

  private sleepSync(ms: number): void {
    try {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
    } catch {
      // Fallback if SharedArrayBuffer is unavailable in restricted environments
    }
  }

  private isSqliteBusyError(error: unknown): boolean {
    const msg = error instanceof Error ? error.message : String(error ?? '')
    return /SQLITE_BUSY|database is locked|database table is locked/i.test(msg)
  }

  private runInTransaction<T>(fn: () => T): T {
    if (this.txDepth === 0) {
      const backoffs = [25, 60, 120]
      for (let attempt = 0; attempt <= backoffs.length; attempt += 1) {
        try {
          this.db.exec('BEGIN IMMEDIATE')
          this.txDepth = 1
          try {
            const result = fn()
            this.db.exec('COMMIT')
            return result
          } catch (error) {
            try {
              this.db.exec('ROLLBACK')
            } catch {
              // Ignore rollback failure if transaction already aborted
            }
            throw error
          } finally {
            this.txDepth = 0
          }
        } catch (error) {
          if (attempt < backoffs.length && this.isSqliteBusyError(error)) {
            this.sleepSync(backoffs[attempt]!)
            continue
          }
          throw error
        }
      }
    }
    const sp = `sp_${this.txDepth}`
    this.txDepth += 1
    this.db.exec(`SAVEPOINT ${sp}`)
    try {
      const result = fn()
      this.db.exec(`RELEASE SAVEPOINT ${sp}`)
      return result
    } catch (error) {
      try {
        this.db.exec(`ROLLBACK TO SAVEPOINT ${sp}`)
        this.db.exec(`RELEASE SAVEPOINT ${sp}`)
      } catch {
        // Ignore savepoint rollback failure
      }
      throw error
    } finally {
      this.txDepth -= 1
    }
  }

  private indexFts(row: {
    id: string
    title: string
    summary: string
    content: string
    tags: readonly string[]
    cjkGrams: string
  }): void {
    const tagsStr = row.tags.join(' ')
    const titleGrams = buildCjkGrams(row.title)
    this.removeFts(row.id)
    this.stmtInsertFtsUnicode.run(row.id, row.title, row.summary, row.content, tagsStr)
    this.stmtInsertFtsTrigram.run(row.id, row.title, row.summary, row.content, tagsStr)
    this.stmtInsertFtsCjk.run(row.id, titleGrams, row.cjkGrams, tagsStr)
  }

  private removeFts(memoryId: string): void {
    this.stmtDeleteFtsUnicode.run(memoryId)
    this.stmtDeleteFtsTrigram.run(memoryId)
    this.stmtDeleteFtsCjk.run(memoryId)
  }

  private logRevision(params: {
    memoryId: string
    action: RevisionAction
    prevStatus: MemoryStatus | null
    nextStatus: MemoryStatus
    relatedMemoryId?: string | null
    reason?: string | null
    now: number
  }): void {
    this.stmtInsertRevision.run(
      params.memoryId,
      params.action,
      params.prevStatus,
      params.nextStatus,
      params.relatedMemoryId ?? null,
      params.reason ?? null,
      params.now,
    )
  }

  /**
   * Create, merge-reinforce, or atomically supersede a memory record.
   * All fields pass through PrivacyGuard before touching SQLite.
   */
  async upsertMemory(input: UpsertMemoryInput, now = Date.now()): Promise<UpsertMemoryResult> {
    this.assertOpen()
    const poisonCheck = detectMemoryPoisoning(
      [input.title, input.content, input.summary ?? '', input.pitfallTrigger ?? '', input.pitfallFix ?? ''].join('\n'),
    )
    if (!poisonCheck.safe) {
      const ruleName = `ASI06_${(poisonCheck.category ?? 'poisoning').toUpperCase()}`
      this.logActivity(
        {
          kind: 'paused',
          title: input.title.slice(0, 48) || '安全拦截',
          detailZh: `安全拦截疑似提示词投毒内容（${poisonCheck.category ?? 'unsafe'}），已拒绝写入`,
          detailEn: `Blocked suspected memory poisoning payload (${poisonCheck.category ?? 'unsafe'})`,
        },
        now,
      )
      throw new PrivacyInterceptError(
        [{ rule: ruleName, count: 1, preview: poisonCheck.reason ?? 'unsafe payload' }],
        `Unsafe memory payload blocked: ${poisonCheck.reason ?? 'suspected injection'}`,
      )
    }
    const titleSan = this.privacy.sanitize(input.title.trim(), input.privacyModeOverride)
    const contentSan = this.privacy.sanitize(input.content.trim(), input.privacyModeOverride)
    const rawSummary = input.summary?.trim() || buildAutoSummary(titleSan.text, contentSan.text)
    const summarySan = this.privacy.sanitize(rawSummary, input.privacyModeOverride)
    const pitfallTriggerSan = input.pitfallTrigger
      ? this.privacy.sanitize(input.pitfallTrigger.trim(), input.privacyModeOverride)
      : null
    const pitfallFixSan = input.pitfallFix
      ? this.privacy.sanitize(input.pitfallFix.trim(), input.privacyModeOverride)
      : null
    const cleanTags = mergeTags(
      [],
      (input.tags ?? []).map(t => this.privacy.sanitize(t, input.privacyModeOverride).text),
    )
    const combinedText = [
      titleSan.text,
      summarySan.text,
      contentSan.text,
      pitfallTriggerSan?.text ?? '',
      pitfallFixSan?.text ?? '',
      cleanTags.join(' '),
    ]
      .filter(Boolean)
      .join('\n')
    const embeddingVec = await this.embedder.embed(combinedText)
    return this.upsertMemoryWithEmbedding(input, embeddingVec, now)
  }

  /**
   * Synchronous upsert accepting a precomputed embedding vector (used by `upsertMemory` and batch `importJson`).
   */
  upsertMemoryWithEmbedding(
    input: UpsertMemoryInput,
    embeddingVec: Float32Array,
    now = Date.now(),
  ): UpsertMemoryResult {
    this.assertOpen()

    const titleSan = this.privacy.sanitize(input.title.trim(), input.privacyModeOverride)
    const contentSan = this.privacy.sanitize(input.content.trim(), input.privacyModeOverride)
    const rawSummary = input.summary?.trim() || buildAutoSummary(titleSan.text, contentSan.text)
    const summarySan = this.privacy.sanitize(rawSummary, input.privacyModeOverride)
    const pitfallTriggerSan = input.pitfallTrigger
      ? this.privacy.sanitize(input.pitfallTrigger.trim(), input.privacyModeOverride)
      : null
    const pitfallFixSan = input.pitfallFix
      ? this.privacy.sanitize(input.pitfallFix.trim(), input.privacyModeOverride)
      : null

    const cleanTags = mergeTags(
      [],
      (input.tags ?? []).map(t => this.privacy.sanitize(t, input.privacyModeOverride).text),
    )

    const findings: RedactionFinding[] = [
      ...titleSan.findings,
      ...contentSan.findings,
      ...summarySan.findings,
      ...(pitfallTriggerSan?.findings ?? []),
      ...(pitfallFixSan?.findings ?? []),
    ]
    const totalRedactions =
      titleSan.totalRedactions +
      contentSan.totalRedactions +
      summarySan.totalRedactions +
      (pitfallTriggerSan?.totalRedactions ?? 0) +
      (pitfallFixSan?.totalRedactions ?? 0)

    const tier: MemoryTier = input.tier ?? 'L2'
    const category: MemoryCategory = input.category ?? (tier === 'L0' ? 'rule' : 'experience')
    const scope: MemoryScope = input.scope ?? (tier === 'L1' ? 'workspace' : 'global')
    const workspaceId = scope === 'global' ? 'global' : (input.workspaceId ?? 'global')
    const profile = input.profile ?? this.config.profile
    const personaId = input.personaId?.trim() || this.cachedActivePersona || 'general'
      const topicKey = input.topicKey?.trim() ? input.topicKey.trim().toLowerCase() : null
    const projectKey = input.projectKey?.trim() || null
    const sourceKind: MemorySourceKind = input.sourceKind ?? 'user_confirmed'
    const dbSourceKind: MemorySourceKind =
      sourceKind === 'external_tool' && !this.supportsExternalToolSourceKind ? 'tool_result' : sourceKind
    const confirmed = input.confirmed ?? sourceKind === 'user_confirmed'
    const lastValidatedAt = input.lastValidatedAt === undefined ? (confirmed ? now : null) : input.lastValidatedAt
    const rawConfidence = input.confidence ?? (tier === 'L0' ? 1.0 : 0.8)
    const confidence = applyProvenanceConfidenceCap(rawConfidence, sourceKind, confirmed)
    const tainted = !confirmed && (Boolean(input.tainted) || sourceKind === 'external_tool')
    const triggerJson = input.triggerCondition ? JSON.stringify(input.triggerCondition) : null
    const importance = Math.max(0.1, Math.min(3.0, input.importance ?? (tier === 'L0' ? 2.0 : 1.0)))
    const resolvedExpiresAt: number | null =
      tier === 'L0'
        ? null
        : input.expiresAt !== undefined
          ? input.expiresAt
          : typeof input.ttlDays === 'number' && input.ttlDays > 0
            ? now + Math.round(input.ttlDays * 86_400_000)
            : null

    const combinedText = [
      titleSan.text,
      summarySan.text,
      contentSan.text,
      pitfallTriggerSan?.text ?? '',
      pitfallFixSan?.text ?? '',
      cleanTags.join(' '),
    ]
      .filter(Boolean)
      .join('\n')
    const cjkGrams = buildCjkGrams(combinedText)
    const fingerprint = computeFingerprint(titleSan.text, contentSan.text)
    const embeddingBlob = serializeEmbedding(embeddingVec)

    return this.runInTransaction(() => {
      this.bumpMutation(tier !== 'L2')
      // 1. Check explicit supersession or same-topicKey conflict first
      let targetToSupersede: RawMemoryRow | undefined
      if (input.supersedesId) {
        const found = this.db
          .prepare('SELECT * FROM memories WHERE id = ?')
          .get(input.supersedesId) as RawMemoryRow | undefined
        const samePartition =
          found &&
          found.profile === profile &&
          (input.allowScopeMigration || found.scope === scope) &&
          (input.allowScopeMigration || found.workspace_id === workspaceId) &&
          (input.allowScopeMigration || Boolean(found.session_only) === Boolean(input.sessionOnly)) &&
          (input.allowScopeMigration || !input.sessionOnly || found.source_session_id === (input.sourceSessionId ?? null))
        if (found && found.status === 'active' && samePartition && (!found.confirmed || confirmed || input.allowUnconfirmedSupersede)) {
          targetToSupersede = found
        } else {
          if (found && found.status === 'active' && found.profile === profile && found.scope === scope && found.workspace_id === workspaceId && !confirmed && found.confirmed && !input.allowUnconfirmedSupersede) {
            throw new Error('An unconfirmed memory cannot replace a confirmed memory')
          }
          throw new Error('Cannot supersede a memory outside this scope')
        }
      } else if (topicKey) {
        const found = this.db
          .prepare(
             `SELECT * FROM memories
              WHERE profile = ? AND status = 'active' AND scope = ? AND workspace_id = ?
                AND COALESCE(persona_id, 'all') = ? AND COALESCE(session_only, 0) = ?
                AND (? = 0 OR source_session_id = ?) AND topic_key = ?
              ORDER BY revision DESC, updated_at DESC LIMIT 1`,
           )
           .get(
             profile,
             scope,
             workspaceId,
             personaId,
             input.sessionOnly ? 1 : 0,
             input.sessionOnly ? 1 : 0,
             input.sourceSessionId ?? null,
             topicKey,
           ) as RawMemoryRow | undefined
        if (found) {
          if (found.confirmed && !confirmed) {
            throw new Error('An unconfirmed memory cannot replace a confirmed memory on the same topic')
          }
          if (found.fingerprint === fingerprint) {
            // Identical content on same topicKey -> reinforce in place
            const mergedTags = mergeTags(rowToRecord(found).tags, cleanTags)
            const newConf = reinforceConfidence(found.confidence, confidence)
            this.db
              .prepare(
                `UPDATE memories
                 SET confidence = ?, tags_json = ?, hit_count = hit_count + 1,
                     updated_at = ?, last_accessed_at = ?, redaction_count = redaction_count + ?
                 WHERE id = ?`,
              )
              .run(newConf, JSON.stringify(mergedTags), now, now, totalRedactions, found.id)
            this.indexFts({
              id: found.id,
              title: found.title,
              summary: found.summary,
              content: found.content,
              tags: mergedTags,
              cjkGrams: found.cjk_grams,
            })
            this.logRevision({
              memoryId: found.id,
              action: 'merge',
              prevStatus: 'active',
              nextStatus: 'active',
              reason: 'Identical topicKey fingerprint reinforcement',
              now,
            })
            const updated = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(found.id) as unknown as RawMemoryRow
            return {
              outcome: 'merged',
              record: rowToRecord(updated),
              redactions: findings,
            }
          }
          targetToSupersede = found
        }
      }

      // 2. If not superseding, check exact fingerprint or near-duplicate merge
      if (!targetToSupersede) {
        const exact = this.db
          .prepare(
          `SELECT * FROM memories
           WHERE profile = ? AND status = 'active' AND scope = ? AND workspace_id = ?
             AND COALESCE(persona_id, 'all') = ? AND COALESCE(session_only, 0) = ?
             AND (? = 0 OR source_session_id = ?) AND fingerprint = ?
           LIMIT 1`,
        )
        .get(
          profile,
          scope,
          workspaceId,
          personaId,
          input.sessionOnly ? 1 : 0,
          input.sessionOnly ? 1 : 0,
          input.sourceSessionId ?? null,
          fingerprint,
        ) as RawMemoryRow | undefined

        let mergeTarget: RawMemoryRow | undefined = exact

        if (!mergeTarget) {
          const candidates = this.db
            .prepare(
              `SELECT * FROM memories
               WHERE profile = ? AND status = 'active'
                 AND COALESCE(persona_id, 'all') = ?
                 AND COALESCE(session_only, 0) = ?
                 AND ((scope = ? AND workspace_id = ?) OR (scope = 'global' AND ? = 'global'))
               ORDER BY updated_at DESC LIMIT 120`,
            )
            .all(profile, personaId, input.sessionOnly ? 1 : 0, scope, workspaceId, scope) as unknown as RawMemoryRow[]

          const incomingCompare = `${titleSan.text}\n${pitfallTriggerSan?.text ?? ''}\n${pitfallFixSan?.text ?? ''}\n${contentSan.text}`
          let bestSim = 0
          for (const cand of candidates) {
            if (input.sessionOnly && cand.source_session_id !== (input.sourceSessionId ?? null)) continue
            const candText = `${cand.title}\n${cand.pitfall_trigger ?? ''}\n${cand.pitfall_fix ?? ''}\n${cand.content}`
            const candVec = deserializeEmbedding(cand.embedding)
            const sim = computeDuplicateSimilarity(incomingCompare, candText, embeddingVec, candVec)

            // Distinct explicit topicKeys require stronger similarity (>=0.85) to collapse LLM-invented aliases
            if (topicKey && cand.topic_key && cand.topic_key !== topicKey && sim < 0.85) continue

             const sameScope =
              cand.scope === scope &&
              cand.workspace_id === workspaceId &&
              (cand.persona_id || 'all') === personaId &&
              Boolean(cand.session_only) === Boolean(input.sessionOnly) &&
              (!input.sessionOnly || cand.source_session_id === (input.sourceSessionId ?? null))
            if (!sameScope) continue
             const requiredThreshold = cand.tier === tier
               ? this.config.metabolism.nearDuplicateThreshold
               : Math.max(this.config.metabolism.nearDuplicateThreshold, 0.82)

            if (sim >= requiredThreshold && sim > bestSim) {
              bestSim = sim
              mergeTarget = cand
            }
          }
        }

        if (mergeTarget) {
          const mergedTags = mergeTags(rowToRecord(mergeTarget).tags, cleanTags)
          const newConf = mergeTarget.confirmed && !confirmed
            ? mergeTarget.confidence
            : reinforceConfidence(mergeTarget.confidence, confidence)
          const nextTier = tierRank(tier) > tierRank(mergeTarget.tier) ? tier : mergeTarget.tier
          const nextImportance = Math.max(mergeTarget.importance, importance)
          const nextScope: MemoryScope =
            mergeTarget.scope === 'global' || scope === 'global' ? 'global' : mergeTarget.scope
          const nextWorkspaceId = nextScope === 'global' ? 'global' : mergeTarget.workspace_id
          const existingRichness = extractSimilarityShingles(
            stripBoilerplateForDedup(`${mergeTarget.title}\n${mergeTarget.content}`),
          ).size
          const incomingRichness = extractSimilarityShingles(
            stripBoilerplateForDedup(`${titleSan.text}\n${contentSan.text}`),
          ).size
           const useIncoming =
             (!mergeTarget.confirmed || confirmed) &&
             (incomingRichness > existingRichness ||
               incomingRichness === existingRichness &&
               contentSan.text.length > mergeTarget.content.length)
          const richerTitle = useIncoming ? titleSan.text : mergeTarget.title
          const richerContent = useIncoming ? contentSan.text : mergeTarget.content
          const richerSummary = useIncoming ? summarySan.text : mergeTarget.summary
          const richerTrigger = useIncoming
            ? (pitfallTriggerSan?.text ?? mergeTarget.pitfall_trigger)
            : (mergeTarget.pitfall_trigger ?? pitfallTriggerSan?.text ?? null)
          const richerFix = useIncoming
            ? (pitfallFixSan?.text ?? mergeTarget.pitfall_fix)
            : (mergeTarget.pitfall_fix ?? pitfallFixSan?.text ?? null)
          const richerGrams = buildCjkGrams(
            `${richerTitle}\n${richerSummary}\n${richerContent}\n${richerTrigger ?? ''}\n${richerFix ?? ''}\n${mergedTags.join(' ')}`,
          )
          const nextExpiresAt: number | null =
            nextTier === 'L0'
              ? null
              : input.expiresAt !== undefined
                ? input.expiresAt
                : resolvedExpiresAt !== null && mergeTarget.expires_at != null
                  ? Math.max(mergeTarget.expires_at, resolvedExpiresAt)
                  : mergeTarget.expires_at == null || resolvedExpiresAt === null
                    ? null
                    : resolvedExpiresAt
          this.db
            .prepare(
              `UPDATE memories
       SET tier = ?, scope = ?, workspace_id = ?, importance = ?, project_key = COALESCE(?, project_key),
                   title = ?, content = ?, summary = ?, pitfall_trigger = ?, pitfall_fix = ?,
                   tags_json = ?, cjk_grams = ?,
                    confidence = ?, hit_count = hit_count + 1,
                    source_kind = CASE WHEN ? = 1 THEN ? ELSE source_kind END,
                    confirmed = CASE WHEN ? = 1 THEN 1 ELSE confirmed END,
                    last_validated_at = CASE WHEN ? = 1 THEN ? ELSE last_validated_at END,
               updated_at = ?, last_accessed_at = ?, redaction_count = redaction_count + ?,
                expires_at = ?
               WHERE id = ?`,
            )
            .run(
              nextTier,
              nextScope,
              nextWorkspaceId,
              nextImportance,
              projectKey,
              richerTitle,
              richerContent,
              richerSummary,
              richerTrigger,
              richerFix,
              JSON.stringify(mergedTags),
              richerGrams,
               newConf,
               confirmed ? 1 : 0,
               sourceKind,
               confirmed ? 1 : 0,
               confirmed ? 1 : 0,
               lastValidatedAt,
               now,
               now,
               totalRedactions,
               nextExpiresAt,
              mergeTarget.id,
            )
          this.indexFts({
            id: mergeTarget.id,
            title: richerTitle,
            summary: richerSummary,
            content: richerContent,
            tags: mergedTags,
            cjkGrams: richerGrams,
          })
          this.logRevision({
            memoryId: mergeTarget.id,
            action: 'merge',
            prevStatus: 'active',
            nextStatus: 'active',
            reason: 'Near-duplicate memory merged and reinforced',
            now,
          })
          this.logActivity(
            {
              kind: 'updated',
              title: richerTitle,
              detailZh: `合并重复：${richerTitle}`,
              detailEn: `Merged duplicate: ${richerTitle}`,
            },
            now,
          )
          const updated = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(mergeTarget.id) as unknown as RawMemoryRow
          return {
            outcome: 'merged',
            record: rowToRecord(updated),
            redactions: findings,
          }
        }
      }

      // 3. Insert new record (and atomically supersede old record if applicable)
      const newId = generateMemoryId()
      const nextRevision = targetToSupersede ? targetToSupersede.revision + 1 : 1
      const supersedesId = targetToSupersede ? targetToSupersede.id : null
      const changeReason =
        input.changeReason ??
        (targetToSupersede
          ? topicKey
            ? `Superseded active memory on topic "${topicKey}"`
            : `Superseded memory ${targetToSupersede.id}`
          : null)

      this.db
        .prepare(
          `INSERT INTO memories (
             id, tier, category, scope, workspace_id, profile, persona_id, topic_key,
             title, content, summary, pitfall_trigger, pitfall_fix, prevented_count,
             tags_json, cjk_grams, fingerprint, embedding,
             confidence, importance, hit_count, revision, status,
             supersedes_id, superseded_by, change_reason, source_session_id, session_only, paused,
              redaction_count, created_at, updated_at, last_accessed_at, trashed_at, expires_at,
              source_kind, confirmed, last_validated_at, project_key, tainted, trigger_condition
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 0, ?, 'active', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          newId,
          tier,
          category,
          scope,
          workspaceId,
          profile,
          personaId,
          topicKey,
          titleSan.text,
          contentSan.text,
          summarySan.text,
          pitfallTriggerSan?.text ?? null,
          pitfallFixSan?.text ?? null,
          JSON.stringify(cleanTags),
          cjkGrams,
          fingerprint,
          embeddingBlob,
          confidence,
          importance,
          nextRevision,
          supersedesId,
          changeReason,
          input.sourceSessionId ?? null,
          input.sessionOnly ? 1 : 0,
          input.paused ? 1 : 0,
          totalRedactions,
          now,
          now,
          now,
          resolvedExpiresAt,
          dbSourceKind,
          confirmed ? 1 : 0,
          lastValidatedAt,
          projectKey,
          tainted ? 1 : 0,
          triggerJson,
        )

      if (category === 'pitfall') {
        const sig = computeErrorSimHash(pitfallTriggerSan?.text || contentSan.text)
        if (sig) {
          this.db
            .prepare('UPDATE memories SET err_sig_hi = ?, err_sig_lo = ? WHERE id = ?')
            .run(sig.hi, sig.lo, newId)
        }
      }
      if (sourceKind === 'user_confirmed') {
        this.clearMatchingTombstones({
          profile,
          scope,
          workspaceId,
          projectKey,
          title: titleSan.text,
          content: contentSan.text,
        })
      }

      // Auto-link with up to 3 recent active memories in the same session or sharing a visible tag
      this.autoLinkNewMemory(newId, profile, personaId, input.sourceSessionId ?? null, cleanTags, now)

      this.indexFts({
        id: newId,
        title: titleSan.text,
        summary: summarySan.text,
        content: contentSan.text,
        tags: cleanTags,
        cjkGrams,
      })

      let supersededRecord: MemoryRecord | undefined
      if (targetToSupersede) {
        this.db
          .prepare(
            `UPDATE memories
             SET status = 'superseded', superseded_by = ?, updated_at = ?
             WHERE id = ?`,
          )
          .run(newId, now, targetToSupersede.id)
        this.removeFts(targetToSupersede.id)

        this.logRevision({
          memoryId: targetToSupersede.id,
          action: 'supersede',
          prevStatus: 'active',
          nextStatus: 'superseded',
          relatedMemoryId: newId,
          reason: changeReason,
          now,
        })
        this.logRevision({
          memoryId: newId,
          action: 'create',
          prevStatus: null,
          nextStatus: 'active',
          relatedMemoryId: targetToSupersede.id,
          reason: changeReason,
          now,
        })
        const oldUpdated = this.db
          .prepare('SELECT * FROM memories WHERE id = ?')
          .get(targetToSupersede.id) as unknown as RawMemoryRow
        supersededRecord = rowToRecord(oldUpdated)
      } else {
        this.logRevision({
          memoryId: newId,
          action: 'create',
          prevStatus: null,
          nextStatus: 'active',
          reason: changeReason,
          now,
        })
      }

      const created = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(newId) as unknown as RawMemoryRow
      const createdRecord = rowToRecord(created)
      if (totalRedactions > 0) {
        this.logActivity(
          {
            kind: 'privacy_masked',
            title: createdRecord.title,
            detailZh: `脱敏 ${totalRedactions} 处敏感信息：${createdRecord.title}`,
            detailEn: `Masked ${totalRedactions} secret(s) in: ${createdRecord.title}`,
          },
          now,
        )
      }
      this.logActivity(
        {
          kind: targetToSupersede ? 'updated' : 'saved',
          title: createdRecord.title,
          detailZh: targetToSupersede ? `更新：${createdRecord.title}` : `新增：${createdRecord.title}`,
          detailEn: targetToSupersede ? `Updated: ${createdRecord.title}` : `Saved: ${createdRecord.title}`,
        },
        now,
      )
      return {
        outcome: targetToSupersede ? 'superseded' : 'created',
        record: createdRecord,
        supersededRecord,
        redactions: findings,
      }
    })
  }

  /**
   * 4-arm hybrid CJK + lexical + semantic RRF retrieval.
   * Arms: (1) FTS5 unicode61, (2) FTS5 trigram (>=3 chars), (3) FTS5 CJK unigram+bigram,
   * (4) Parameterized LIKE safety net + Semantic vector cosine reranking.
   */
  async search(options: SearchOptions): Promise<SearchResult[]> {
    this.assertOpen()
    return executeHybridSearch(
      {
        db: this.db,
        config: this.config,
        embedder: this.embedder,
        embeddingProvider: this.activeEmbeddingConfig.provider,
        stmtSearchUnicode: this.stmtSearchUnicode,
        stmtSearchTrigram: this.stmtSearchTrigram,
        stmtSearchCjk: this.stmtSearchCjk,
        stmtRecordHit: this.stmtRecordHit,
        runInTransaction: fn => this.runInTransaction(fn),
        linkMemories: (a, b, w, n) => this.linkMemories(a, b, w, n),
      },
      options,
    )
  }

  /** Soft-delete a memory into the recycle bin. */
  trashMemory(id: string, reason = 'Deleted by user/agent', now = Date.now()): boolean {
    this.assertOpen()
    return this.runInTransaction(() => {
      const existing = this.stmtGetById.get(id) as RawMemoryRow | undefined
      if (!existing || existing.status === 'trashed') return false
      this.bumpMutation()
      this.db
        .prepare("UPDATE memories SET status = 'trashed', trashed_at = ?, updated_at = ?, change_reason = ? WHERE id = ?")
        .run(now, now, reason, id)
      this.removeFts(id)
      const normText = `${existing.title}\n${existing.content}`.trim()
      this.db
        .prepare(
          `INSERT OR REPLACE INTO memory_tombstones (
             id, profile, scope, workspace_id, project_key, fingerprint, title, norm_text, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          `tomb_${existing.id}`,
          existing.profile,
          existing.scope,
          existing.workspace_id,
          existing.project_key ?? null,
          existing.fingerprint,
          existing.title,
          normText,
          now,
        )
      this.logRevision({
        memoryId: id,
        action: 'trash',
        prevStatus: existing.status,
        nextStatus: 'trashed',
        reason,
        now,
      })
      this.logActivity(
        {
          kind: 'trashed',
          title: existing.title,
          detailZh: `移入回收站：${existing.title}`,
          detailEn: `Moved to Trash: ${existing.title}`,
        },
        now,
      )
      return true
    })
  }

  /** Restore a soft-deleted memory from the recycle bin. */
  restoreMemory(id: string, reason = 'Restored from recycle bin', now = Date.now()): MemoryRecord | null {
    this.assertOpen()
    return this.runInTransaction(() => {
      const existing = this.stmtGetById.get(id) as RawMemoryRow | undefined
      if (!existing || existing.status !== 'trashed') return null
      this.bumpMutation()
      this.db
        .prepare("UPDATE memories SET status = 'active', trashed_at = NULL, updated_at = ?, last_accessed_at = ? WHERE id = ?")
        .run(now, now, id)
      const restored = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as unknown as RawMemoryRow
      const record = rowToRecord(restored)
      this.indexFts({
        id: record.id,
        title: record.title,
        summary: record.summary,
        content: record.content,
        tags: record.tags,
        cjkGrams: restored.cjk_grams,
      })
      this.clearMatchingTombstones({
        profile: record.profile,
        scope: record.scope,
        workspaceId: record.workspaceId,
        projectKey: record.projectKey,
        title: record.title,
        content: record.content,
      })
      this.logRevision({
        memoryId: id,
        action: 'restore',
        prevStatus: 'trashed',
        nextStatus: 'active',
        reason,
        now,
      })
      this.logActivity(
        {
          kind: 'restored',
          title: record.title,
          detailZh: `从回收站还原：${record.title}`,
          detailEn: `Restored from Trash: ${record.title}`,
        },
        now,
      )
      return record
    })
  }

  /**
   * Transactionally roll back a memory:
   * - If `id` is trashed -> restores it to active.
   * - If `id` is active and has `supersedes_id` -> trashes `id` and reactivates its predecessor.
   * - If `id` is superseded -> trashes its active descendant(s) in the chain and reactivates `id`.
   */
  rollbackMemory(id: string, reason = 'Rolled back revision', now = Date.now()): MemoryRecord | null {
    this.assertOpen()
    return this.runInTransaction(() => {
      const target = this.stmtGetById.get(id) as RawMemoryRow | undefined
      if (!target) return null
      this.bumpMutation()

      if (target.status === 'trashed') {
        this.db
          .prepare("UPDATE memories SET status = 'active', trashed_at = NULL, updated_at = ?, last_accessed_at = ? WHERE id = ?")
          .run(now, now, target.id)
        const restored = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(target.id) as unknown as RawMemoryRow
        const record = rowToRecord(restored)
        this.indexFts({
          id: record.id,
          title: record.title,
          summary: record.summary,
          content: record.content,
          tags: record.tags,
          cjkGrams: restored.cjk_grams,
        })
        this.logRevision({
          memoryId: target.id,
          action: 'rollback',
          prevStatus: 'trashed',
          nextStatus: 'active',
          reason,
          now,
        })
        return record
      }

      if (target.status === 'active' && target.supersedes_id) {
        const predecessor = this.db
          .prepare('SELECT * FROM memories WHERE id = ?')
          .get(target.supersedes_id) as RawMemoryRow | undefined
        if (!predecessor) return null

        this.db
          .prepare("UPDATE memories SET status = 'trashed', trashed_at = ?, updated_at = ?, change_reason = ? WHERE id = ?")
          .run(now, now, reason, target.id)
        this.removeFts(target.id)

        this.db
          .prepare(
            "UPDATE memories SET status = 'active', superseded_by = NULL, trashed_at = NULL, updated_at = ?, last_accessed_at = ? WHERE id = ?",
          )
          .run(now, now, predecessor.id)
        const reactivated = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(predecessor.id) as unknown as RawMemoryRow
        const record = rowToRecord(reactivated)
        this.indexFts({
          id: record.id,
          title: record.title,
          summary: record.summary,
          content: record.content,
          tags: record.tags,
          cjkGrams: reactivated.cjk_grams,
        })
        this.logRevision({
          memoryId: target.id,
          action: 'rollback',
          prevStatus: 'active',
          nextStatus: 'trashed',
          relatedMemoryId: predecessor.id,
          reason,
          now,
        })
        this.logRevision({
          memoryId: predecessor.id,
          action: 'rollback',
          prevStatus: predecessor.status,
          nextStatus: 'active',
          relatedMemoryId: target.id,
          reason,
          now,
        })
        return record
      }

      if (target.status === 'superseded') {
        // Walk forward along superseded_by chain and trash newer descendants
        let cursorId = target.superseded_by
        const visited = new Set<string>([target.id])
        while (cursorId && !visited.has(cursorId)) {
          visited.add(cursorId)
          const child = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(cursorId) as RawMemoryRow | undefined
          if (!child) break
          if (child.status !== 'trashed') {
            this.db
              .prepare("UPDATE memories SET status = 'trashed', trashed_at = ?, updated_at = ?, change_reason = ? WHERE id = ?")
              .run(now, now, reason, child.id)
            this.removeFts(child.id)
            this.logRevision({
              memoryId: child.id,
              action: 'rollback',
              prevStatus: child.status,
              nextStatus: 'trashed',
              relatedMemoryId: target.id,
              reason,
              now,
            })
          }
          cursorId = child.superseded_by
        }

        this.db
          .prepare(
            "UPDATE memories SET status = 'active', superseded_by = NULL, trashed_at = NULL, updated_at = ?, last_accessed_at = ? WHERE id = ?",
          )
          .run(now, now, target.id)
        const reactivated = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(target.id) as unknown as RawMemoryRow
        const record = rowToRecord(reactivated)
        this.indexFts({
          id: record.id,
          title: record.title,
          summary: record.summary,
          content: record.content,
          tags: record.tags,
          cjkGrams: reactivated.cjk_grams,
        })
        this.logRevision({
          memoryId: target.id,
          action: 'rollback',
          prevStatus: 'superseded',
          nextStatus: 'active',
          reason,
          now,
        })
        return record
      }

      return null
    })
  }

  getById(id: string): MemoryRecord | null {
    this.assertOpen()
    if (this.hasPendingStats()) this.flushPendingStats()
    const row = this.stmtGetById.get(id) as RawMemoryRow | undefined
    return row ? rowToRecord(row) : null
  }

  listMemoryAudit(options?: { status?: MemoryStatus; limit?: number }): MemoryAuditEntry[] {
    this.assertOpen()
    const status = options?.status ?? 'active'
    const limit = Math.max(1, Math.min(200, Math.floor(options?.limit ?? 50)))
    const rows = this.db.prepare(
      'SELECT id, title, source_kind, confirmed, topic_key, status, created_at, updated_at FROM memories WHERE profile = ? AND status = ? ORDER BY updated_at DESC LIMIT ?',
    ).all(this.config.profile, status, limit) as Array<Record<string, unknown>>
    return rows.map(row => ({
      id: String(row['id']),
      title: String(row['title']),
      sourceKind: String(row['source_kind'] ?? 'legacy') as MemoryAuditEntry['sourceKind'],
      confirmed: Boolean(row['confirmed']),
      topicKey: row['topic_key'] == null ? null : String(row['topic_key']),
      status: String(row['status']) as MemoryStatus,
      createdAt: Number(row['created_at']),
      updatedAt: Number(row['updated_at']),
    }))
  }

  /** Lightweight tag enrichment helper (updates tags_json + FTS without creating a revision). */
  appendTags(id: string, extraTags: readonly string[]): MemoryRecord | null {
    this.assertOpen()
    if (extraTags.length === 0) return this.getById(id)
    const row = this.stmtGetById.get(id) as RawMemoryRow | undefined
    if (!row || row.status !== 'active') return null
    const existing = rowToRecord(row)
    const merged = mergeTags(existing.tags, extraTags)
    if (merged.length === existing.tags.length) return existing
    const updatedGrams = buildCjkGrams(
      `${row.title}\n${row.summary}\n${row.content}\n${row.pitfall_trigger ?? ''}\n${row.pitfall_fix ?? ''}\n${merged.join(' ')}`,
    )
    this.db
      .prepare('UPDATE memories SET tags_json = ?, cjk_grams = ? WHERE id = ?')
      .run(JSON.stringify(merged), updatedGrams, id)
    this.indexFts({
      id: row.id,
      title: row.title,
      summary: row.summary,
      content: row.content,
      tags: merged,
      cjkGrams: updatedGrams,
    })
    this.bumpMutation()
    const refreshed = this.stmtGetById.get(id) as unknown as RawMemoryRow
    return rowToRecord(refreshed)
  }

  /**
   * Follow `superseded_by` links and `merge` revision records to locate the current
   * active memory replacing a stale ID (returns null if purged or still trashed with no replacement).
   */
  resolveActiveReplacement(id: string): MemoryRecord | null {
    this.assertOpen()
    const visited = new Set<string>()
    let cursor: string | null = id
    for (let hop = 0; hop < 16 && cursor && !visited.has(cursor); hop += 1) {
      visited.add(cursor)
      const row = this.stmtGetById.get(cursor) as RawMemoryRow | undefined
      if (!row) return null
      if (row.status === 'active') return rowToRecord(row)
      if (row.status === 'superseded' && row.superseded_by && !visited.has(row.superseded_by)) {
        cursor = row.superseded_by
        continue
      }
      const mergeRev = this.db
        .prepare(
          "SELECT related_memory_id FROM memory_revisions WHERE memory_id = ? AND action = 'merge' AND related_memory_id IS NOT NULL ORDER BY id DESC LIMIT 1",
        )
        .get(cursor) as { related_memory_id: string } | undefined
      if (mergeRev?.related_memory_id && !visited.has(mergeRev.related_memory_id)) {
        cursor = mergeRev.related_memory_id
        continue
      }
      return null
    }
    return null
  }

  getByIds(ids: readonly string[]): MemoryRecord[] {
    this.assertOpen()
    if (this.hasPendingStats()) this.flushPendingStats()
    const clean = [...new Set(ids.filter(id => typeof id === 'string' && id.trim().length > 0))].slice(0, 20)
    if (clean.length === 0) return []
    const placeholders = clean.map(() => '?').join(',')
    const rows = this.db
      .prepare(`SELECT * FROM memories WHERE id IN (${placeholders})`)
      .all(...clean) as unknown as RawMemoryRow[]
    const byId = new Map(rows.map(r => [r.id, rowToRecord(r)]))
    return clean.map(id => byId.get(id)).filter((r): r is MemoryRecord => Boolean(r))
  }

  /** Strengthen bidirectional associative link between two memories (weight capped at 10.0). */
  linkMemories(idA: string, idB: string, weightDelta = 1.0, now = Date.now()): void {
    if (!idA || !idB || idA === idB) return
    this.stmtUpsertLink.run(idA, idB, weightDelta, now)
    this.stmtUpsertLink.run(idB, idA, weightDelta, now)
  }

  private autoLinkNewMemory(
    newId: string,
    profile: string,
    personaId: string,
    sourceSessionId: string | null,
    cleanTags: readonly string[],
    now: number,
  ): void {
    const visibleTags = new Set(
      cleanTags.filter(
        t => t && !t.startsWith('auto-') && !t.startsWith('tpl:') && t !== 'habit-observed' && t !== 'pitfall-vaccine' && t !== 'tool',
      ),
    )
    if (!sourceSessionId && visibleTags.size === 0) return
    const candidates = this.db
      .prepare(
        `SELECT id, source_session_id, tags_json FROM memories
         WHERE id != ? AND profile = ? AND status = 'active' AND COALESCE(persona_id, 'all') = ?
         ORDER BY updated_at DESC LIMIT 30`,
      )
      .all(newId, profile, personaId) as Array<{
      id: string
      source_session_id: string | null
      tags_json: string
    }>

    let linked = 0
    for (const c of candidates) {
      if (linked >= 3) break
      const sameSession = Boolean(sourceSessionId && c.source_session_id === sourceSessionId)
      let sharedTag = false
      if (!sameSession && visibleTags.size > 0) {
        try {
          const tags = JSON.parse(c.tags_json) as unknown
          if (Array.isArray(tags)) {
            sharedTag = tags.some(t => typeof t === 'string' && visibleTags.has(t))
          }
        } catch {
          sharedTag = false
        }
      }
      if (sameSession || sharedTag) {
        this.linkMemories(newId, c.id, sameSession ? 0.9 : 0.6, now)
        linked += 1
      }
    }
  }

  /**
   * SYNAPSE 2-Hop Spreading Activation + Fan-Out Dampening + Lateral Inhibition.
   * Discovers both direct (1-hop) and bridge-node (2-hop) associative memories while preventing hub explosion.
   */
  getRelatedMemories(
    memoryId: string,
    options?: {
      workspaceId?: string
      projectKey?: string | null
      personaId?: string
      sessionId?: string | null
      limit?: number
      now?: number
      skipFlush?: boolean
    },
  ): MemoryRecord[] {
    this.assertOpen()
    if (!options?.skipFlush && this.hasPendingStats()) this.flushPendingStats()
    const limit = Math.max(1, Math.min(8, options?.limit ?? 2))
    const now = options?.now ?? Date.now()

    const hop1Rows = this.db
      .prepare(
        `SELECT target_id, weight FROM memory_links
         WHERE source_id = ?
         ORDER BY weight DESC, updated_at DESC
         LIMIT 12`,
      )
      .all(memoryId) as Array<{ target_id: string; weight: number }>
    if (hop1Rows.length === 0) return []

    const degreeCache = new Map<string, number>()
    const getDegree = (id: string): number => {
      const cached = degreeCache.get(id)
      if (cached !== undefined) return cached
      const row = this.db
        .prepare('SELECT COUNT(*) AS deg FROM memory_links WHERE source_id = ?')
        .get(id) as { deg?: number } | undefined
      const deg = Math.max(1, Number(row?.deg ?? 1))
      degreeCache.set(id, deg)
      return deg
    }

    const activation = new Map<string, number>()
    const seedFan = Math.sqrt(getDegree(memoryId))
    for (const r1 of hop1Rows) {
      if (r1.target_id === memoryId) continue
      const energy = Number(r1.weight) / seedFan
      activation.set(r1.target_id, (activation.get(r1.target_id) ?? 0) + energy)
    }

    // 2nd hop spreading (S = 0.65) from top 6 1-hop bridge nodes, dampened by bridge node fan-out
    const hop2Stmt = this.db.prepare(
      `SELECT target_id, weight FROM memory_links
       WHERE source_id = ?
       ORDER BY weight DESC, updated_at DESC
       LIMIT 6`,
    )
    const bridgeNodes = [...activation.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
    for (const [midId, midEnergy] of bridgeNodes) {
      const midFan = Math.sqrt(getDegree(midId))
      const hop2Rows = hop2Stmt.all(midId) as Array<{ target_id: string; weight: number }>
      for (const r2 of hop2Rows) {
        if (r2.target_id === memoryId || r2.target_id === midId) continue
        const spread = (midEnergy * 0.65 * Math.min(2.5, Number(r2.weight))) / midFan
        activation.set(r2.target_id, (activation.get(r2.target_id) ?? 0) + spread)
      }
    }

    const sortedCandidates = [...activation.entries()].sort((a, b) => b[1] - a[1])
    const maxAct = sortedCandidates[0]?.[1] ?? 0
    if (maxAct <= 0) return []

    // Lateral inhibition: suppress weak background activations (< 25% of strongest neighbor)
    const minAct = maxAct * 0.25
    const results: MemoryRecord[] = []
    for (const [candId, score] of sortedCandidates) {
      if (score < minAct) break
      const raw = this.stmtGetById.get(candId) as RawMemoryRow | undefined
      const rec = raw ? rowToRecord(raw) : null
      if (!rec || rec.status !== 'active' || rec.paused) continue
      if (rec.expiresAt != null && rec.expiresAt <= now) continue
      const sharedProjectMatch = Boolean(
        options?.projectKey && rec.projectKey === options.projectKey && !rec.sessionOnly && rec.category !== 'todo',
      )
      if (options?.workspaceId && rec.scope === 'workspace' && rec.workspaceId !== options.workspaceId && !sharedProjectMatch) continue
      if (options?.personaId && options.personaId !== 'all' && rec.personaId !== 'all' && rec.personaId !== options.personaId) continue
      if (rec.sessionOnly && rec.sourceSessionId !== (options?.sessionId ?? null)) continue
      results.push(rec)
      if (results.length >= limit) break
    }
    return results
  }

  /** Match active unfired prospective triggers against user query or tool command/file path. */
  findMatchingProspectiveTrigger(params: {
    readonly queryText?: string
    readonly pathHint?: string
    readonly workspaceId: string
    readonly projectKey?: string | null
    readonly personaId?: string
    readonly sessionId?: string | null
    readonly now?: number
  }): MemoryRecord | null {
    this.assertOpen()
    const now = params.now ?? Date.now()
    const hay = `${params.queryText ?? ''}\n${params.pathHint ?? ''}`.toLowerCase()
    if (hay.trim().length < 2) return null

    if (
      this.cachedProspectiveActive &&
      this.cachedProspectiveActive.version === this._mutationVersion &&
      !this.cachedProspectiveActive.hasActive
    ) {
      return null
    }

    const rows = this.db
      .prepare(
        `SELECT * FROM memories
         WHERE profile = ? AND status = 'active' AND paused = 0
           AND trigger_condition IS NOT NULL
           AND (expires_at IS NULL OR expires_at > ?)
         ORDER BY updated_at DESC
         LIMIT 40`,
      )
      .all(this.config.profile, now) as unknown as RawMemoryRow[]

    let hasUnfired = false
    for (const row of rows) {
      const rec = rowToRecord(row)
      const trig = rec.triggerCondition
      if (!trig || trig.fired) continue
      hasUnfired = true
      if (typeof trig.afterTs === 'number' && now < trig.afterTs) continue

      const sharedProjectMatch = Boolean(params.projectKey && rec.projectKey === params.projectKey && !rec.sessionOnly)
      if (rec.scope === 'workspace' && rec.workspaceId !== params.workspaceId && !sharedProjectMatch) continue
      if (params.personaId && params.personaId !== 'all' && rec.personaId !== 'all' && rec.personaId !== params.personaId) continue
      if (rec.sessionOnly && rec.sourceSessionId !== (params.sessionId ?? null)) continue

      const kwMatch = (trig.keywords ?? []).some(k => {
        const needle = k.trim().toLowerCase()
        return needle.length >= 2 && hay.includes(needle)
      })
      const pathMatch = Boolean(
        trig.pathPattern &&
          params.pathHint &&
          params.pathHint.toLowerCase().includes(trig.pathPattern.trim().toLowerCase()),
      )
      if (kwMatch || pathMatch) {
        this.cachedProspectiveActive = { version: this._mutationVersion, hasActive: true }
        return rec
      }
    }
    this.cachedProspectiveActive = { version: this._mutationVersion, hasActive: hasUnfired }
    return null
  }

  /** Mark a prospective trigger as fired (one-shot consumption so it never nags repeatedly). */
  markProspectiveTriggerFired(memoryId: string, now = Date.now()): void {
    this.assertOpen()
    const row = this.stmtGetById.get(memoryId) as RawMemoryRow | undefined
    if (!row || !row.trigger_condition) return
    try {
      const parsed = JSON.parse(row.trigger_condition) as ProspectiveTrigger
      const next: ProspectiveTrigger = { ...parsed, fired: true }
      this.db
        .prepare('UPDATE memories SET trigger_condition = ?, last_accessed_at = MAX(last_accessed_at, ?) WHERE id = ?')
        .run(JSON.stringify(next), now, memoryId)
      this.cachedProspectiveActive = null
    } catch {
      // ignore malformed trigger json
    }
  }

  /** Compute lightweight observability health metrics (hit rate, helpfulness, 7d growth, prospective & tainted counts). */
  getObservabilityMetrics(now = Date.now()): MemoryObservabilityMetrics {
    this.assertOpen()
    if (this.hasPendingStats()) this.flushPendingStats()
    const tel = this.getSetting<{ totalQueries?: number; hitQueries?: number }>('recall_telemetry')
    const totalQueries = Number(tel?.totalQueries ?? 0)
    const hitQueries = Number(tel?.hitQueries ?? 0)
    const hitRatePercent = totalQueries >= 5 ? Math.round((hitQueries / totalQueries) * 100) : null
    const hitRateStatus: MemoryObservabilityMetrics['hitRateStatus'] =
      hitRatePercent === null
        ? 'warming'
        : hitRatePercent < 30
          ? 'low'
          : hitRatePercent > 90
            ? 'high'
            : 'healthy'

    const agg = this.db
      .prepare(
        `SELECT
           COALESCE(SUM(helpful_count), 0) AS helpful_total,
           COALESCE(SUM(harmful_count), 0) AS harmful_total,
           SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS growth_7d,
           SUM(CASE WHEN tainted = 1 AND confirmed = 0 THEN 1 ELSE 0 END) AS tainted_cnt
         FROM memories
         WHERE profile = ? AND status = 'active'`,
      )
      .get(now - 7 * 86_400_000, this.config.profile) as
      | { helpful_total?: number; harmful_total?: number; growth_7d?: number; tainted_cnt?: number }
      | undefined

    const helpfulTotal = Number(agg?.helpful_total ?? 0)
    const harmfulTotal = Number(agg?.harmful_total ?? 0)
    const totalFeedback = helpfulTotal + harmfulTotal
    const helpfulRatePercent = totalFeedback > 0 ? Math.round((helpfulTotal / totalFeedback) * 100) : null

    const prospRows = this.db
      .prepare(
        `SELECT trigger_condition FROM memories
         WHERE profile = ? AND status = 'active' AND paused = 0 AND trigger_condition IS NOT NULL`,
      )
      .all(this.config.profile) as Array<{ trigger_condition: string }>
    let prospectivePending = 0
    for (const r of prospRows) {
      try {
        const p = JSON.parse(r.trigger_condition) as ProspectiveTrigger
        if (!p.fired) prospectivePending += 1
      } catch {
        // ignore
      }
    }

    return {
      totalQueries,
      hitQueries,
      hitRatePercent,
      hitRateStatus,
      helpfulTotal,
      harmfulTotal,
      helpfulRatePercent,
      growthLast7d: Number(agg?.growth_7d ?? 0),
      prospectivePending,
      taintedCount: Number(agg?.tainted_cnt ?? 0),
    }
  }

  list(filter?: {
    workspaceId?: string
    projectKey?: string | null
    profile?: string
    personaId?: string
    tier?: MemoryTier
    category?: MemoryCategory
    status?: MemoryStatus
    scope?: MemoryScope | 'all'
    sessionId?: string | null
    onlySessionMemories?: boolean
    includePaused?: boolean
    includeExpired?: boolean
    now?: number
    limit?: number
    offset?: number
  }): MemoryRecord[] {
    this.assertOpen()
    if (this.hasPendingStats()) this.flushPendingStats()
    const profile = filter?.profile ?? this.config.profile
    const status = filter?.status ?? 'active'
    const limit = Math.max(1, Math.min(500, filter?.limit ?? 100))
    const offset = Math.max(0, Math.floor(filter?.offset ?? 0))

    const where: string[] = ['profile = ?', 'status = ?']
    const params: Array<string | number> = [profile, status]

    if (!filter?.includePaused && status === 'active') {
      where.push('COALESCE(paused, 0) = 0')
    }

    if (!filter?.includeExpired && status === 'active') {
      where.push('(expires_at IS NULL OR expires_at > ?)')
      params.push(filter?.now ?? Date.now())
    }

    if (filter?.tier) {
      where.push('tier = ?')
      params.push(filter.tier)
    }

    if (filter?.category) {
      where.push('category = ?')
      params.push(filter.category)
    }

    if (filter?.personaId && filter.personaId !== 'all') {
      where.push("(persona_id = 'all' OR persona_id = ?)")
      params.push(filter.personaId)
    }

    if (filter?.onlySessionMemories && filter.sessionId) {
      where.push('source_session_id = ?')
      params.push(filter.sessionId)
    } else if (filter?.sessionId) {
      where.push('(COALESCE(session_only, 0) = 0 OR source_session_id = ?)')
      params.push(filter.sessionId)
    } else {
      where.push('COALESCE(session_only, 0) = 0')
    }

    if (filter?.scope === 'global') {
      where.push("scope = 'global'")
    } else if (filter?.scope === 'workspace') {
      where.push("scope = 'workspace'")
      if (filter.workspaceId) {
        if (filter.projectKey) {
          where.push("(workspace_id = ? OR (project_key = ? AND COALESCE(session_only, 0) = 0 AND category != 'todo'))")
          params.push(filter.workspaceId, filter.projectKey)
        } else {
          where.push('workspace_id = ?')
          params.push(filter.workspaceId)
        }
      }
    } else if (filter?.workspaceId) {
      if (filter.projectKey) {
        where.push("(scope = 'global' OR workspace_id = ? OR (scope = 'workspace' AND project_key = ? AND COALESCE(session_only, 0) = 0 AND category != 'todo'))")
        params.push(filter.workspaceId, filter.projectKey)
      } else {
        where.push("(scope = 'global' OR workspace_id = ?)")
        params.push(filter.workspaceId)
      }
    }

    params.push(limit, offset)
    const rows = this.db
      .prepare(
        `SELECT * FROM memories
         WHERE ${where.join(' AND ')}
         ORDER BY importance DESC, confidence DESC, updated_at DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params) as unknown as RawMemoryRow[]
    return rows.map(rowToRecord)
  }

  getRevisions(memoryId: string): MemoryRevision[] {
    this.assertOpen()
    const rows = this.db
      .prepare('SELECT * FROM memory_revisions WHERE memory_id = ? ORDER BY id ASC')
      .all(memoryId) as unknown as RawRevisionRow[]
    return rows.map(rowToRevision)
  }

  private rowToSession(row: Record<string, unknown>): ChatSessionInfo {
    return {
      sessionId: String(row['session_id']),
      workspaceId: String(row['workspace_id']),
      title: String(row['title']),
      memoryPaused: Boolean(row['memory_paused']),
      personaOverride: row['persona_override'] != null ? String(row['persona_override']) : null,
      lastSeenAt: Number(row['last_seen_at']),
      summary: row['summary'] != null ? String(row['summary']) : null,
    }
  }

  upsertSession(input: {
    sessionId: string
    workspaceId?: string
    title?: string
    isExplicitTitle?: boolean
    now?: number
    sortOrder?: number
    archived?: boolean
  }): ChatSessionInfo {
    this.assertOpen()
    const now = input.now ?? Date.now()
    const cleanId = input.sessionId.trim()
    const cleanWs = input.workspaceId?.trim() || 'global'
    const cleanTitle = (input.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 48)
    const archivedVal = input.archived ? 1 : 0
    const sortOrderVal = typeof input.sortOrder === 'number' ? input.sortOrder : 0
    const existingRow = this.stmtGetSession.get(cleanId) as Record<string, unknown> | undefined

    if (!existingRow) {
      const initialTitle = cleanTitle || `会话 ${cleanId.slice(-6)}`
      this.db
        .prepare(
          `INSERT INTO sessions (session_id, workspace_id, title, memory_paused, persona_override, last_seen_at, archived, sort_order)
           VALUES (?, ?, ?, 0, NULL, ?, ?, ?)`,
        )
        .run(cleanId, cleanWs, initialTitle, now, archivedVal, sortOrderVal)
      return {
        sessionId: cleanId,
        workspaceId: cleanWs,
        title: initialTitle,
        memoryPaused: false,
        personaOverride: null,
        lastSeenAt: now,
      }
    }

    const existing = this.rowToSession(existingRow)
    const existingArchived = Number(existingRow['archived'] ?? 0)
    const existingSortOrder = Number(existingRow['sort_order'] ?? 0)
    const nextWs = cleanWs !== 'global' ? cleanWs : existing.workspaceId
    const existingIsGeneric =
      (existing.title.startsWith('对话 ') || existing.title.startsWith('会话 ')) && existing.title.length <= 16
    const nextTitle =
      cleanTitle && (input.isExplicitTitle || existingIsGeneric) ? cleanTitle : existing.title
    const nextSeen = Math.max(existing.lastSeenAt, now)
    const nextSortOrder = sortOrderVal > 0 ? sortOrderVal : existingSortOrder

    // Skip redundant SQLite write on hot-path events when metadata is unchanged
    if (
      nextWs === existing.workspaceId &&
      nextTitle === existing.title &&
      archivedVal === existingArchived &&
      nextSortOrder === existingSortOrder &&
      now - existing.lastSeenAt < 30_000
    ) {
      return existing
    }

    this.db
      .prepare(
        'UPDATE sessions SET workspace_id = ?, title = ?, last_seen_at = ?, archived = ?, sort_order = ? WHERE session_id = ?',
      )
      .run(nextWs, nextTitle, nextSeen, archivedVal, nextSortOrder, cleanId)

    return {
      ...existing,
      workspaceId: nextWs,
      title: nextTitle,
      lastSeenAt: nextSeen,
    }
  }

  markMissingSessionsArchived(activeIds: ReadonlySet<string>): void {
    this.assertOpen()
    this.runInTransaction(() => {
      if (activeIds.size === 0) {
        this.db.exec('UPDATE sessions SET archived = 1;')
        return
      }
      const rows = this.db.prepare('SELECT session_id FROM sessions').all() as Array<{ session_id: string }>
      const archiveStmt = this.db.prepare('UPDATE sessions SET archived = 1 WHERE session_id = ?')
      const unarchiveStmt = this.db.prepare('UPDATE sessions SET archived = 0 WHERE session_id = ?')
      for (const r of rows) {
        if (activeIds.has(r.session_id)) {
          unarchiveStmt.run(r.session_id)
        } else {
          archiveStmt.run(r.session_id)
        }
      }
    })
  }

  getSession(sessionId: string): ChatSessionInfo | null {
    this.assertOpen()
    const row = this.stmtGetSession.get(sessionId) as Record<string, unknown> | undefined
    return row ? this.rowToSession(row) : null
  }

  listSessions(workspaceId?: string): ChatSessionInfo[] {
    this.assertOpen()
    const rows = workspaceId
      ? (this.db
          .prepare(
            `SELECT * FROM sessions
             WHERE COALESCE(archived, 0) = 0 AND (workspace_id = ? OR workspace_id = ?)
             ORDER BY CASE WHEN COALESCE(sort_order, 0) > 0 THEN 0 ELSE 1 END ASC, COALESCE(sort_order, 0) ASC, last_seen_at DESC
             LIMIT 200`,
          )
          .all(workspaceId, 'global') as Array<Record<string, unknown>>)
      : (this.db
          .prepare(
            `SELECT * FROM sessions
             WHERE COALESCE(archived, 0) = 0
             ORDER BY CASE WHEN COALESCE(sort_order, 0) > 0 THEN 0 ELSE 1 END ASC, COALESCE(sort_order, 0) ASC, last_seen_at DESC
             LIMIT 200`,
          )
          .all() as Array<Record<string, unknown>>)
    return rows.map(r => this.rowToSession(r))
  }

  updateSession(
    sessionId: string,
    patch: { title?: string; memoryPaused?: boolean; personaOverride?: string | null },
  ): ChatSessionInfo | null {
    this.assertOpen()
    const existing = this.getSession(sessionId)
    if (!existing) return null
    const nextTitle = patch.title !== undefined && patch.title.trim() ? patch.title.trim().slice(0, 48) : existing.title
    const nextPaused = patch.memoryPaused !== undefined ? Boolean(patch.memoryPaused) : existing.memoryPaused
    const nextPersona =
      patch.personaOverride === undefined
        ? existing.personaOverride
        : patch.personaOverride === null || patch.personaOverride === '' || patch.personaOverride === 'follow'
          ? null
          : patch.personaOverride
    this.db
      .prepare('UPDATE sessions SET title = ?, memory_paused = ?, persona_override = ? WHERE session_id = ?')
      .run(nextTitle, nextPaused ? 1 : 0, nextPersona, sessionId)
    this.bumpMutation()
    return {
      ...existing,
      title: nextTitle,
      memoryPaused: nextPaused,
      personaOverride: nextPersona,
    }
  }

  updateSessionSummary(
    sessionId: string,
    summary: string,
    workspaceId?: string,
    now = Date.now(),
  ): ChatSessionInfo | null {
    this.assertOpen()
    const cleanId = sessionId.trim()
    if (!cleanId) return null
    const collapsed = summary.replace(/\s+/g, ' ').trim()
    if (!collapsed) return null
    const sanitized = this.privacy.sanitize(collapsed, 'redact').text.trim().slice(0, 90)
    if (!sanitized) return null

    const existingRow = this.stmtGetSession.get(cleanId) as Record<string, unknown> | undefined
    if (!existingRow) {
      this.upsertSession({
        sessionId: cleanId,
        workspaceId,
        title: sanitized.slice(0, 26),
        isExplicitTitle: false,
        now,
      })
    }

    this.db
      .prepare('UPDATE sessions SET summary = ?, last_seen_at = MAX(last_seen_at, ?) WHERE session_id = ?')
      .run(sanitized, now, cleanId)
    this.bumpMutation(false)
    return this.getSession(cleanId)
  }

  listRecentSessionSummaries(options?: {
    workspaceId?: string
    excludeSessionId?: string | null
    limit?: number
    maxAgeDays?: number
    now?: number
  }): ChatSessionInfo[] {
    this.assertOpen()
    const now = options?.now ?? Date.now()
    const maxAgeDays = options?.maxAgeDays ?? 14
    const minTs = now - maxAgeDays * 86_400_000
    const limit = Math.max(1, Math.min(10, Math.floor(options?.limit ?? 5)))

    const where: string[] = [
      'archived = 0',
      'memory_paused = 0',
      'summary IS NOT NULL',
      "TRIM(summary) != ''",
      'last_seen_at >= ?',
    ]
    const params: Array<string | number> = [minTs]

    if (options?.excludeSessionId) {
      where.push('session_id != ?')
      params.push(options.excludeSessionId)
    }

    if (options?.workspaceId && options.workspaceId !== 'global') {
      where.push("(workspace_id = ? OR workspace_id = 'global')")
      params.push(options.workspaceId)
    }

    params.push(limit)
    const rows = this.db
      .prepare(
        `SELECT * FROM sessions
         WHERE ${where.join(' AND ')}
         ORDER BY last_seen_at DESC
         LIMIT ?`,
      )
      .all(...params) as Array<Record<string, unknown>>
    return rows.map(r => this.rowToSession(r))
  }

  listHistoricalReferences(options?: {
    workspaceId?: string
    excludeSessionId?: string | null
    limit?: number
    maxAgeDays?: number
    now?: number
  }): HistoricalReference[] {
    return this.listRecentSessionSummaries(options).map(session => ({
      kind: 'history_reference' as const,
      sessionId: session.sessionId,
      workspaceId: session.workspaceId,
      title: session.title,
      summary: session.summary ?? '',
      occurredAt: session.lastSeenAt,
      ref: { sessionId: session.sessionId },
    }))
  }

  /** Record human-friendly folder metadata for an internal workspace key. */
  upsertWorkspace(workspaceId: string, folderPath: string, now = Date.now()): void {
    this.assertOpen()
    if (!workspaceId || workspaceId === 'global') return
    if (isInternalDshDir(folderPath)) return
    const trimmed = folderPath.trim()
    const isWindowsPath = /^[a-zA-Z]:[\\/]|^\\\\/.test(trimmed)
    const resolved = isWindowsPath ? trimmed : resolve(trimmed)
    const rawName = extractCrossPlatformFolderName(resolved) || resolved
    this.db
      .prepare(
        `INSERT INTO workspaces (workspace_id, folder_name, folder_path, last_seen_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(workspace_id) DO UPDATE SET
           folder_name = excluded.folder_name,
           folder_path = excluded.folder_path,
           last_seen_at = excluded.last_seen_at`,
      )
      .run(workspaceId, rawName, resolved, now)
  }

  /** List known project folders with human-friendly names (disambiguated when two folders share a basename). */
  listWorkspaces(): WorkspaceFolderInfo[] {
    this.assertOpen()
    const rawRows = this.db
      .prepare('SELECT workspace_id, folder_name, folder_path, last_seen_at FROM workspaces ORDER BY last_seen_at DESC')
      .all() as Array<{ workspace_id: string; folder_name: string; folder_path: string; last_seen_at: number }>

    const rows = rawRows.filter(r => !isInternalDshDir(r.folder_path))

    const nameCounts = new Map<string, number>()
    for (const r of rows) {
      nameCounts.set(r.folder_name, (nameCounts.get(r.folder_name) ?? 0) + 1)
    }

    return rows.map(r => {
      let displayName = r.folder_name
      if ((nameCounts.get(r.folder_name) ?? 0) > 1) {
        const parent = extractCrossPlatformParentName(r.folder_path)
        if (parent) displayName = `${parent} / ${r.folder_name}`
      }
      return {
        workspaceId: r.workspace_id,
        folderName: displayName,
        folderPath: r.folder_path,
        lastSeenAt: r.last_seen_at,
      }
    })
  }

  /** Walk supersedes_id / superseded_by links to return full version lineage oldest -> newest. */
  getVersionChain(id: string): MemoryRecord[] {
    this.assertOpen()
    const start = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as unknown as RawMemoryRow | undefined
    if (!start) return []

    const visited = new Set<string>([start.id])
    const backward: RawMemoryRow[] = []
    let cursorPrev = start.supersedes_id
    while (cursorPrev && !visited.has(cursorPrev)) {
      visited.add(cursorPrev)
      const prev = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(cursorPrev) as unknown as RawMemoryRow | undefined
      if (!prev) break
      backward.push(prev)
      cursorPrev = prev.supersedes_id
    }

    const forward: RawMemoryRow[] = []
    let cursorNext = start.superseded_by
    while (cursorNext && !visited.has(cursorNext)) {
      visited.add(cursorNext)
      const next = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(cursorNext) as unknown as RawMemoryRow | undefined
      if (!next) break
      forward.push(next)
      cursorNext = next.superseded_by
    }

    return [...backward.reverse(), start, ...forward].map(rowToRecord)
  }

  /** Permanently remove one trashed item (or all trashed items when id is omitted). */
  purgeTrashed(id?: string): number {
    this.assertOpen()
    return this.runInTransaction(() => {
      if (id) {
        const existing = this.db
          .prepare("SELECT id FROM memories WHERE id = ? AND status = 'trashed'")
          .get(id) as { id: string } | undefined
        if (!existing) return 0
        this.db.prepare('DELETE FROM memories WHERE id = ?').run(id)
        this.removeFts(id)
        this.stmtDeleteLinksForMemory.run(id, id)
        this.bumpMutation()
        return 1
      }
      const rows = this.db
        .prepare("SELECT id FROM memories WHERE status = 'trashed'")
        .all() as Array<{ id: string }>
      for (const r of rows) {
        this.db.prepare('DELETE FROM memories WHERE id = ?').run(r.id)
        this.removeFts(r.id)
        this.stmtDeleteLinksForMemory.run(r.id, r.id)
      }
      if (rows.length > 0) this.bumpMutation()
      return rows.length
    })
  }

  /**
   * One-click tidy: merges near-duplicate active memories (keeping the stronger/newer entry)
   * and executes standard confidence-decay archival + expired recycle-bin purge.
   */
  tidy(workspaceId?: string, now = Date.now()): TidyReport {
    this.assertOpen()
    if (this.hasPendingStats()) this.flushPendingStats()
    const activeCountRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM memories WHERE profile = ? AND status = 'active'`)
      .get(this.config.profile) as { cnt?: number } | undefined
    if (Number(activeCountRow?.cnt ?? 0) > 0) {
      try {
        this.captureKnownGoodSnapshot('tidy', now)
      } catch {
        // Non-fatal: snapshot failure must never block tidy
      }
    }
    return executeBucketedTidy(
      {
        db: this.db,
        config: this.config,
        runInTransaction: fn => this.runInTransaction(fn),
        indexFts: r => this.indexFts(r),
        removeFts: id => this.removeFts(id),
        logRevision: p => this.logRevision(p),
        logActivity: (kind, title, detailZh, detailEn, ts) =>
          this.logActivity({ kind, title, detailZh, detailEn }, ts),
        bumpMutation: () => this.bumpMutation(),
      },
      workspaceId,
      now,
    )
  }

  runMaintenance(now = Date.now()): MaintenanceReport {
    this.assertOpen()
    if (this.hasPendingStats()) this.flushPendingStats()
    const report = executeMaintenance(
      {
        db: this.db,
        config: this.config,
        runInTransaction: fn => this.runInTransaction(fn),
        indexFts: r => this.indexFts(r),
        removeFts: id => this.removeFts(id),
        logRevision: p => this.logRevision(p),
        logActivity: (kind, title, detailZh, detailEn, ts) =>
          this.logActivity({ kind, title, detailZh, detailEn }, ts),
        bumpMutation: () => this.bumpMutation(),
      },
      now,
    )
    for (const pid of this.listEnabledSoulIds()) {
      const sp = this.getSoulProfile(pid)
      if (sp.pendingTurns >= 6) {
        this.crystallizeSoul(pid, { now })
      }
    }
    return report
  }

  /** Update timestamps for a record (primarily used for deterministic decay testing & migration). */
  touchTimestamps(id: string, timestamps: { createdAt?: number; updatedAt?: number; lastAccessedAt?: number; trashedAt?: number | null }): void {
    this.assertOpen()
    const sets: string[] = []
    const params: Array<number | string | null> = []
    if (timestamps.createdAt !== undefined) {
      sets.push('created_at = ?')
      params.push(timestamps.createdAt)
    }
    if (timestamps.updatedAt !== undefined) {
      sets.push('updated_at = ?')
      params.push(timestamps.updatedAt)
    }
    if (timestamps.lastAccessedAt !== undefined) {
      sets.push('last_accessed_at = ?')
      params.push(timestamps.lastAccessedAt)
    }
    if (timestamps.trashedAt !== undefined) {
      sets.push('trashed_at = ?')
      params.push(timestamps.trashedAt)
    }
    if (sets.length === 0) return
    params.push(id)
    this.db.prepare(`UPDATE memories SET ${sets.join(', ')} WHERE id = ?`).run(...params)
  }

  stats(): StoreStats {
    this.assertOpen()
    if (this.hasPendingStats()) this.flushPendingStats()
    const byStatus: Record<MemoryStatus, number> = { active: 0, superseded: 0, trashed: 0 }
    const byTier: Record<MemoryTier, number> = { L0: 0, L1: 0, L2: 0 }
    const byScope: Record<MemoryScope, number> = { global: 0, workspace: 0 }

    const statusRows = this.db
      .prepare('SELECT status, COUNT(*) AS cnt FROM memories GROUP BY status')
      .all() as Array<{ status: MemoryStatus; cnt: number }>
    for (const r of statusRows) byStatus[r.status] = Number(r.cnt)

    const tierRows = this.db
      .prepare("SELECT tier, COUNT(*) AS cnt FROM memories WHERE status = 'active' GROUP BY tier")
      .all() as Array<{ tier: MemoryTier; cnt: number }>
    for (const r of tierRows) byTier[r.tier] = Number(r.cnt)

    const scopeRows = this.db
      .prepare("SELECT scope, COUNT(*) AS cnt FROM memories WHERE status = 'active' GROUP BY scope")
      .all() as Array<{ scope: MemoryScope; cnt: number }>
    for (const r of scopeRows) byScope[r.scope] = Number(r.cnt)

    const redRow = this.db
      .prepare('SELECT COALESCE(SUM(redaction_count), 0) AS total FROM memories')
      .get() as { total: number }

    return {
      total: byStatus.active + byStatus.superseded + byStatus.trashed,
      byStatus,
      byTier,
      byScope,
      totalRedactions: Number(redRow.total),
      dbPath: this.dbPath,
    }
  }

  /** Merge all memories and sessions from an old workspace ID into an existing target workspace. */
  mergeWorkspace(
    fromWorkspaceId: string,
    toWorkspaceId: string,
    now = Date.now(),
  ): { movedMemories: number; movedSessions: number } {
    this.assertOpen()
    const fromId = fromWorkspaceId.trim()
    const toId = toWorkspaceId.trim()
    if (!fromId || !toId || fromId === 'global' || toId === 'global' || fromId === toId) {
      throw new Error('Cannot merge workspace: please provide two distinct non-global workspace IDs')
    }
    const targetRow = this.db
      .prepare('SELECT folder_name FROM workspaces WHERE workspace_id = ?')
      .get(toId) as { folder_name: string } | undefined
    if (!targetRow) {
      throw new Error(`Target workspace "${toId}" not found`)
    }

    let movedMemories = 0
    let movedSessions = 0
    this.runInTransaction(() => {
      const memRes = this.db
        .prepare('UPDATE memories SET workspace_id = ?, updated_at = ? WHERE workspace_id = ?')
        .run(toId, now, fromId)
      movedMemories = Number(memRes.changes ?? 0)
      const sessRes = this.db
        .prepare('UPDATE sessions SET workspace_id = ? WHERE workspace_id = ?')
        .run(toId, fromId)
      movedSessions = Number(sessRes.changes ?? 0)
      this.db.prepare('DELETE FROM workspaces WHERE workspace_id = ?').run(fromId)
      this.bumpMutation()
    })

    this.logActivity(
      {
        kind: 'updated',
        title: targetRow.folder_name,
        detailZh: `合并工作区：已将 ${movedMemories} 条记忆迁移至「${targetRow.folder_name}」`,
        detailEn: `Merged workspace: moved ${movedMemories} item(s) to "${targetRow.folder_name}"`,
      },
      now,
    )
    return { movedMemories, movedSessions }
  }

  /**
   * Incrementally reindex active memory embeddings when provider/model/dimensions change.
   */
  async reindexEmbeddingsIfNeeded(batchSize = 80): Promise<{ reindexed: number; skipped: number }> {
    if (this.closed) return { reindexed: 0, skipped: 0 }
    const sig = `${this.activeEmbeddingConfig.provider}:${this.activeEmbeddingConfig.model ?? 'local'}:${this.embedder.dimensions}`
    const expectedBytes = this.embedder.dimensions * 4
    const prevSig = this.getSetting<string>('embedding_signature')

    type ReindexRow = {
      id: string
      title: string
      summary: string
      content: string
      pitfall_trigger: string | null
      pitfall_fix: string | null
      tags_json: string
    }
    const rows =
      prevSig && prevSig !== sig
        ? (this.db
            .prepare(
              "SELECT id, title, summary, content, pitfall_trigger, pitfall_fix, tags_json FROM memories WHERE status = 'active'",
            )
            .all() as ReindexRow[])
        : (this.db
            .prepare(
              "SELECT id, title, summary, content, pitfall_trigger, pitfall_fix, tags_json FROM memories WHERE status = 'active' AND (embedding IS NULL OR length(embedding) != ?)",
            )
            .all(expectedBytes) as ReindexRow[])

    if (rows.length === 0) {
      if (prevSig !== sig) {
        this.setSetting('embedding_signature', sig)
      }
      return { reindexed: 0, skipped: 0 }
    }

    let reindexed = 0
    let skipped = 0
    let hadRemoteFailure = false
    const updateStmt = this.db.prepare('UPDATE memories SET embedding = ? WHERE id = ?')
    const step = Math.max(10, Math.min(200, Math.floor(batchSize)))

    for (let i = 0; i < rows.length; i += step) {
      if (this.closed) return { reindexed, skipped: skipped + (rows.length - i) }
      const batch = rows.slice(i, i + step)
      const updates: Array<{ id: string; blob: Uint8Array }> = []
      for (let j = 0; j < batch.length; j += 1) {
        const r = batch[j]!
        let tags: string[] = []
        try {
          const parsed = JSON.parse(r.tags_json) as unknown
          if (Array.isArray(parsed)) tags = parsed.filter((x): x is string => typeof x === 'string')
        } catch {
          tags = []
        }
        const combined = [
          r.title,
          r.summary,
          r.content,
          r.pitfall_trigger ?? '',
          r.pitfall_fix ?? '',
          tags.join(' '),
        ]
          .filter(Boolean)
          .join('\n')
        try {
          const vec = this.embedder.embedStrict
            ? await this.embedder.embedStrict(combined)
            : await this.embedder.embed(combined)
          if (this.closed) return { reindexed, skipped: skipped + (rows.length - i - j) }
          updates.push({ id: r.id, blob: serializeEmbedding(vec) })
        } catch (err) {
          if (err instanceof Error && /blocked by strict privacy policy/i.test(err.message)) {
            skipped += 1
            continue
          }
          if (updates.length > 0 && !this.closed) {
            this.runInTransaction(() => {
              for (const u of updates) {
                updateStmt.run(u.blob, u.id)
              }
            })
            reindexed += updates.length
          }
          hadRemoteFailure = true
          skipped += 1
          return { reindexed, skipped: skipped + (rows.length - (i + j + 1)) }
        }
      }
      if (updates.length > 0 && !this.closed) {
        this.runInTransaction(() => {
          for (const u of updates) {
            updateStmt.run(u.blob, u.id)
          }
        })
        reindexed += updates.length
      }
    }

    if (!this.closed && !hadRemoteFailure) {
      this.setSetting('embedding_signature', sig)
    }
    return { reindexed, skipped }
  }

  exportJson(workspaceId?: string): string {
    this.assertOpen()
    if (this.hasPendingStats()) this.flushPendingStats()
    return executeExportJson(
      {
        db: this.db,
        config: this.config,
        embedder: this.embedder,
        privacy: this.privacy,
        listWorkspaces: () => this.listWorkspaces(),
        runInTransaction: fn => this.runInTransaction(fn),
        upsertMemoryWithEmbedding: (inp, vec, n) => this.upsertMemoryWithEmbedding(inp, vec, n),
        linkMemories: (a, b, w, n) => this.linkMemories(a, b, w, n),
        bumpMutation: () => this.bumpMutation(),
      },
      workspaceId,
    )
  }

  async importJson(jsonText: string): Promise<{ imported: number; skipped: number }> {
    this.assertOpen()
    try {
      this.captureKnownGoodSnapshot('import')
    } catch {
      // Non-fatal: snapshot failure must never block import
    }
    return executeImportJson(
      {
        db: this.db,
        config: this.config,
        embedder: this.embedder,
        privacy: this.privacy,
        listWorkspaces: () => this.listWorkspaces(),
        runInTransaction: fn => this.runInTransaction(fn),
        upsertMemoryWithEmbedding: (inp, vec, n) => this.upsertMemoryWithEmbedding(inp, vec, n),
        linkMemories: (a, b, w, n) => this.linkMemories(a, b, w, n),
        bumpMutation: () => this.bumpMutation(),
      },
      jsonText,
    )
  }

  /**
   * Capture a Known-Good full JSON snapshot in plugin_settings before destructive/batch operations
   * (capped at 4 MB so very large databases never bloat settings storage).
   */
  captureKnownGoodSnapshot(
    reason: 'tidy' | 'import' | 'manual',
    now = Date.now(),
  ): { createdAt: number; reason: 'tidy' | 'import' | 'manual'; memoryCount: number; bytes: number } | null {
    this.assertOpen()
    const json = this.exportJson()
    const bytes = Buffer.byteLength(json, 'utf8')
    if (bytes > 4 * 1024 * 1024) return null
    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM memories WHERE profile = ? AND status != 'trashed'`)
      .get(this.config.profile) as { cnt?: number } | undefined
    const memoryCount = Number(countRow?.cnt ?? 0)
    const payload = { createdAt: now, reason, memoryCount, bytes, json }
    this.setSetting('last_known_good_snapshot', payload, now)
    return { createdAt: now, reason, memoryCount, bytes }
  }

  /** Read metadata of the latest Known-Good rollback snapshot, if any. */
  getLastSnapshotInfo(): { createdAt: number; reason: 'tidy' | 'import' | 'manual'; memoryCount: number; bytes: number } | null {
    this.assertOpen()
    const parsed = this.getSetting<{
      createdAt?: number
      reason?: 'tidy' | 'import' | 'manual'
      memoryCount?: number
      bytes?: number
    }>('last_known_good_snapshot')
    if (!parsed || typeof parsed.createdAt !== 'number') return null
    return {
      createdAt: parsed.createdAt,
      reason: parsed.reason ?? 'manual',
      memoryCount: Number(parsed.memoryCount ?? 0),
      bytes: Number(parsed.bytes ?? 0),
    }
  }

  /**
   * Atomically roll back active memories to the latest Known-Good snapshot captured before tidy/import.
   * Snapshot JSON validation and embedding precomputation finish BEFORE opening the SQLite write
   * transaction, and both deleting old rows/FTS5 entries and inserting restored rows commit inside
   * a single SQLite transaction (so malformed JSON, embedder failures, or crashes never lose data).
   */
  async rollbackToLastSnapshot(): Promise<{ restored: boolean; imported: number; skipped: number; reason?: string }> {
    this.assertOpen()
    if (this.hasPendingStats()) this.flushPendingStats()
    const parsed = this.getSetting<{ json?: string; reason?: string }>('last_known_good_snapshot')
    if (!parsed?.json) return { restored: false, imported: 0, skipped: 0 }

    const res = await executeImportJson(
      {
        db: this.db,
        config: this.config,
        embedder: this.embedder,
        privacy: this.privacy,
        listWorkspaces: () => this.listWorkspaces(),
        runInTransaction: fn => this.runInTransaction(fn),
        upsertMemoryWithEmbedding: (inp, vec, n) => this.upsertMemoryWithEmbedding(inp, vec, n),
        linkMemories: (a, b, w, n) => this.linkMemories(a, b, w, n),
        bumpMutation: () => this.bumpMutation(),
      },
      parsed.json,
      {
        beforeImportInTransaction: () => {
          this.db
            .prepare('DELETE FROM fts_unicode WHERE memory_id IN (SELECT id FROM memories WHERE profile = ?)')
            .run(this.config.profile)
          this.db
            .prepare('DELETE FROM fts_trigram WHERE memory_id IN (SELECT id FROM memories WHERE profile = ?)')
            .run(this.config.profile)
          this.db
            .prepare('DELETE FROM fts_cjk_gram WHERE memory_id IN (SELECT id FROM memories WHERE profile = ?)')
            .run(this.config.profile)
          this.db
            .prepare(
              'DELETE FROM memory_links WHERE source_id IN (SELECT id FROM memories WHERE profile = ?) OR target_id IN (SELECT id FROM memories WHERE profile = ?)',
            )
            .run(this.config.profile, this.config.profile)
          this.db
            .prepare('DELETE FROM memory_revisions WHERE memory_id IN (SELECT id FROM memories WHERE profile = ?)')
            .run(this.config.profile)
          this.db.prepare('DELETE FROM memories WHERE profile = ?').run(this.config.profile)
        },
      },
    )
    this.bumpMutation(true)
    this.logActivity({
      kind: 'restored',
      title: '快照回滚',
      detailZh: `已从上次自动快照还原 ${res.imported} 条记忆`,
      detailEn: `Rolled back ${res.imported} memory item(s) from last safety snapshot`,
    })
    return { restored: true, imported: res.imported, skipped: res.skipped, reason: parsed.reason }
  }

  /** Safe WAL-consistent hot backup using SQLite VACUUM INTO (never raw file copy). */
  vacuumBackupTo(destPath: string): void {
    this.assertOpen()
    const trimmed = String(destPath ?? '').trim()
    if (!trimmed) throw new Error('Backup destination path is required')
    if (trimmed.includes('\0') || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(trimmed)) {
      throw new Error('Invalid backup destination path')
    }
    if (this.hasPendingStats()) this.flushPendingStats()
    const absDest = resolve(trimmed)
    mkdirSync(dirname(absDest), { recursive: true })
    const escaped = absDest.replace(/'/g, "''")
    this.db.exec(`VACUUM INTO '${escaped}'`)
  }

  close(): void {
    if (this.closed) return
    try {
      this.flushPendingStats()
    } catch {
      // ignore flush errors during shutdown
    }
    this.closed = true
    clearDocPhoneticCache()
    if (this.dbPath !== ':memory:') {
      try {
        this.db.exec('PRAGMA optimize; PRAGMA wal_checkpoint(PASSIVE);')
      } catch {
        // ignore optimization/checkpoint errors during shutdown
      }
    }
    this.db.close()
  }
}
