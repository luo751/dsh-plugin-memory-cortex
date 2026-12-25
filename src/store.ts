import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import type { Config } from './config.js'
import { resolveDefaultDbPath } from './config.js'
import {
  cosineSimilarity,
  deserializeEmbedding,
  serializeEmbedding,
  type EmbeddingProvider,
} from './embedding.js'
import {
  computeDuplicateSimilarity,
  computeEffectiveConfidence,
  extractCanonicalConcepts,
  mergeTags,
  reinforceConfidence,
  shouldAutoArchive,
  shouldPurgeTrashed,
  stripBoilerplateForDedup,
} from './metabolism.js'
import type { PrivacyGuard } from './privacy.js'
import {
  buildCjkGramFtsQuery,
  buildCjkGrams,
  buildTrigramFtsQuery,
  buildUnicodeFtsQuery,
  computeFingerprint,
  extractLikeFallbackTerms,
  extractSimilarityShingles,
} from './tokenizer.js'
import type {
  ActivityKind,
  ActivityLogEntry,
  ChatSessionInfo,
  EngineMode,
  HabitSuggestion,
  LlmModelUsageSummary,
  LlmUsagePurpose,
  LlmUsageRecord,
  LlmUsageSummary,
  MaintenanceReport,
  MemoryCategory,
  MemoryRecord,
  MemoryRevision,
  MemoryScope,
  MemoryStatus,
  MemoryTier,
  PendingMemoryReview,
  PersonaMode,
  RedactionFinding,
  RevisionAction,
  RuleConflict,
  SearchOptions,
  SearchResult,
  StoreStats,
  TidyReport,
  UiLanguage,
  UpsertMemoryInput,
  UpsertMemoryResult,
  WorkspaceFolderInfo,
} from './types.js'

interface RawMemoryRow {
  id: string
  tier: MemoryTier
  category: MemoryCategory
  scope: MemoryScope
  workspace_id: string
  profile: string
  persona_id: string | null
  topic_key: string | null
  title: string
  content: string
  summary: string
  pitfall_trigger: string | null
  pitfall_fix: string | null
  prevented_count: number | null
  tags_json: string
  cjk_grams: string
  fingerprint: string
  embedding: Uint8Array | null
  confidence: number
  importance: number
  hit_count: number
  revision: number
  status: MemoryStatus
  supersedes_id: string | null
  superseded_by: string | null
  change_reason: string | null
  source_session_id: string | null
  session_only?: number | null
  paused?: number | null
  redaction_count: number
  created_at: number
  updated_at: number
  last_accessed_at: number
  trashed_at: number | null
  expires_at?: number | null
}

interface RawRevisionRow {
  id: number
  memory_id: string
  action: RevisionAction
  prev_status: MemoryStatus | null
  next_status: MemoryStatus
  related_memory_id: string | null
  reason: string | null
  created_at: number
}

function generateMemoryId(): string {
  const ts = Date.now().toString(36)
  const rand = randomBytes(4).toString('hex')
  return `mem_${ts}_${rand}`
}

function rowToRecord(row: RawMemoryRow): MemoryRecord {
  let tags: string[] = []
  try {
    const parsed = JSON.parse(row.tags_json) as unknown
    if (Array.isArray(parsed)) tags = parsed.filter((x): x is string => typeof x === 'string')
  } catch {
    tags = []
  }
  return {
    id: row.id,
    tier: row.tier,
    category: row.category,
    scope: row.scope,
    workspaceId: row.workspace_id,
    profile: row.profile,
    personaId: row.persona_id || 'all',
    topicKey: row.topic_key,
    title: row.title,
    content: row.content,
    summary: row.summary,
    pitfallTrigger: row.pitfall_trigger ?? null,
    pitfallFix: row.pitfall_fix ?? null,
    preventedCount: Number(row.prevented_count ?? 0),
    tags,
    fingerprint: row.fingerprint,
    confidence: row.confidence,
    importance: row.importance,
    hitCount: row.hit_count,
    revision: row.revision,
    status: row.status,
    supersedesId: row.supersedes_id,
    supersededBy: row.superseded_by,
    changeReason: row.change_reason,
    sourceSessionId: row.source_session_id,
    sessionOnly: Boolean(row.session_only),
    paused: Boolean(row.paused),
    redactionCount: row.redaction_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastAccessedAt: row.last_accessed_at,
    trashedAt: row.trashed_at,
    expiresAt: row.expires_at != null ? Number(row.expires_at) : null,
  }
}

function rowToRevision(row: RawRevisionRow): MemoryRevision {
  return {
    id: row.id,
    memoryId: row.memory_id,
    action: row.action,
    prevStatus: row.prev_status,
    nextStatus: row.next_status,
    relatedMemoryId: row.related_memory_id,
    reason: row.reason,
    createdAt: row.created_at,
  }
}

function buildAutoSummary(title: string, content: string): string {
  const clean = content.replace(/\s+/g, ' ').trim()
  if (clean.length <= 160) return clean
  return `${clean.slice(0, 157)}…`
}

function tierRank(tier: MemoryTier): number {
  if (tier === 'L0') return 3
  if (tier === 'L1') return 2
  return 1
}

/**
 * Production SQLite storage & 4-arm CJK hybrid retrieval engine built on Node's native `node:sqlite`.
 */
function isInternalDshDir(folderPath: string): boolean {
  const norm = folderPath.replace(/\\/g, '/').toLowerCase()
  if (norm.includes('/.dsh/profiles/')) return true
  const dshHome = process.env['DSH_HOME']?.trim()
  if (dshHome) {
    const homeNorm = dshHome.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '')
    if (norm.startsWith(`${homeNorm}/profiles/`)) return true
  }
  return false
}

export class MemoryStore {
  readonly dbPath: string
  private readonly db: DatabaseSync
  private readonly config: Config
  private readonly privacy: PrivacyGuard
  private readonly embedder: EmbeddingProvider
  private closed = false
  private cachedEngineMode: EngineMode
  private cachedActivePersona: string
  private cachedUiLanguage: UiLanguage
  private cachedReviewBeforeSave: boolean
  private cachedMasterEnabled: boolean
  private cachedReferenceChatHistory = true
  private cachedSmartModel: { provider: string; model: string } | null = null
  private _mutationVersion = 0
  private cachedTotalRedactions: { version: number; total: number } | null = null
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
    this.dbPath = resolveDefaultDbPath(config.dbPath)
    this.cachedEngineMode = config.smart.defaultMode
    this.cachedActivePersona = 'general'
    this.cachedUiLanguage = 'zh'
    this.cachedReviewBeforeSave = false
    this.cachedMasterEnabled = true

    if (this.dbPath !== ':memory:') {
      mkdirSync(dirname(this.dbPath), { recursive: true })
    }

    this.db = new DatabaseSync(this.dbPath)
    this.initSchema()
    this.migrateSchema()
    this.initPreparedStatements()
    this.loadCachedSettings()
  }

  get mutationVersion(): number {
    return this._mutationVersion
  }

  private bumpMutation(): void {
    this._mutationVersion += 1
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
    if (this.dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;')
    }
    this.db.exec(`
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 3000;
      PRAGMA temp_store = MEMORY;
      PRAGMA cache_size = -8000;

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        tier TEXT NOT NULL CHECK (tier IN ('L0', 'L1', 'L2')),
        category TEXT NOT NULL,
        scope TEXT NOT NULL CHECK (scope IN ('global', 'workspace')),
        workspace_id TEXT NOT NULL,
        profile TEXT NOT NULL,
        topic_key TEXT,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        summary TEXT NOT NULL,
        tags_json TEXT NOT NULL DEFAULT '[]',
        cjk_grams TEXT NOT NULL DEFAULT '',
        fingerprint TEXT NOT NULL,
        embedding BLOB,
        confidence REAL NOT NULL DEFAULT 0.8,
        importance REAL NOT NULL DEFAULT 1.0,
        hit_count INTEGER NOT NULL DEFAULT 0,
        revision INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'superseded', 'trashed')),
        supersedes_id TEXT,
        superseded_by TEXT,
        change_reason TEXT,
        source_session_id TEXT,
        redaction_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_accessed_at INTEGER NOT NULL,
        trashed_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_memories_scope_active
        ON memories (profile, status, scope, workspace_id, tier);
      CREATE INDEX IF NOT EXISTS idx_memories_topic
        ON memories (profile, status, scope, workspace_id, topic_key);
      CREATE INDEX IF NOT EXISTS idx_memories_fingerprint
        ON memories (profile, status, scope, workspace_id, fingerprint);

      CREATE TABLE IF NOT EXISTS memory_revisions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        memory_id TEXT NOT NULL,
        action TEXT NOT NULL,
        prev_status TEXT,
        next_status TEXT NOT NULL,
        related_memory_id TEXT,
        reason TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_revisions_memory_id
        ON memory_revisions (memory_id, id DESC);

      CREATE TABLE IF NOT EXISTS workspaces (
        workspace_id TEXT PRIMARY KEY,
        folder_name TEXT NOT NULL,
        folder_path TEXT NOT NULL,
        last_seen_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings_kv (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS personas (
        id TEXT PRIMARY KEY,
        icon TEXT NOT NULL,
        name_zh TEXT NOT NULL,
        name_en TEXT NOT NULL,
        builtin INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 100,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS habit_signals (
        profile TEXT NOT NULL,
        habit_key TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        title_zh TEXT NOT NULL,
        title_en TEXT NOT NULL,
        rule_zh TEXT NOT NULL,
        rule_en TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'observing' CHECK (status IN ('observing', 'pending', 'accepted', 'dismissed')),
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (profile, habit_key)
      );

      CREATE TABLE IF NOT EXISTS rule_conflicts (
        id TEXT PRIMARY KEY,
        profile TEXT NOT NULL,
        left_memory_id TEXT NOT NULL,
        right_memory_id TEXT NOT NULL,
        topic_zh TEXT NOT NULL,
        topic_en TEXT NOT NULL,
        reason_zh TEXT NOT NULL,
        reason_en TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved_left', 'resolved_right', 'dismissed')),
        created_at INTEGER NOT NULL,
        resolved_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_conflicts_pending
        ON rule_conflicts (profile, status, created_at DESC);

      CREATE TABLE IF NOT EXISTS pending_reviews (
        id TEXT PRIMARY KEY,
        profile TEXT NOT NULL DEFAULT 'default',
        workspace_id TEXT NOT NULL DEFAULT 'global',
        tier TEXT NOT NULL DEFAULT 'L2',
        category TEXT NOT NULL DEFAULT 'experience',
        scope TEXT NOT NULL DEFAULT 'workspace',
        persona_id TEXT NOT NULL DEFAULT 'all',
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        pitfall_trigger TEXT,
        pitfall_fix TEXT,
        tags_json TEXT NOT NULL DEFAULT '[]',
        confidence REAL NOT NULL DEFAULT 0.78,
        source_session_id TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_pending_reviews_profile
        ON pending_reviews (profile, created_at DESC);

      CREATE TABLE IF NOT EXISTS sessions (
        session_id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL DEFAULT 'global',
        title TEXT NOT NULL,
        memory_paused INTEGER NOT NULL DEFAULT 0,
        persona_override TEXT,
        last_seen_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_workspace
        ON sessions (workspace_id, last_seen_at DESC);

      CREATE TABLE IF NOT EXISTS activity_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        detail_zh TEXT NOT NULL,
        detail_en TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_activity_created
        ON activity_log (created_at DESC);

      CREATE TABLE IF NOT EXISTS llm_usage_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purpose TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        input_tokens INTEGER NOT NULL,
        output_tokens INTEGER NOT NULL,
        total_tokens INTEGER NOT NULL,
        estimated INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_llm_usage_created
        ON llm_usage_log (created_at DESC);

      CREATE VIRTUAL TABLE IF NOT EXISTS fts_unicode USING fts5(
        memory_id UNINDEXED,
        title,
        summary,
        content,
        tags,
        tokenize = 'unicode61'
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS fts_trigram USING fts5(
        memory_id UNINDEXED,
        title,
        summary,
        content,
        tags,
        tokenize = 'trigram'
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS fts_cjk_gram USING fts5(
        memory_id UNINDEXED,
        title_grams,
        body_grams,
        tags,
        tokenize = 'unicode61'
      );
    `)
  }

  /** Idempotently migrate legacy v1 databases without data loss. */
  private migrateSchema(): void {
    const columns = this.db.prepare('PRAGMA table_info(memories)').all() as Array<{ name: string }>
    const colSet = new Set(columns.map(c => c.name))

    if (!colSet.has('persona_id')) {
      this.db.exec("ALTER TABLE memories ADD COLUMN persona_id TEXT NOT NULL DEFAULT 'all';")
    }
    if (!colSet.has('session_only')) {
      this.db.exec('ALTER TABLE memories ADD COLUMN session_only INTEGER NOT NULL DEFAULT 0;')
    }
    if (!colSet.has('paused')) {
      this.db.exec('ALTER TABLE memories ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;')
    }
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_memories_session
        ON memories (profile, status, session_only, source_session_id);
    `)
    const sessCols = this.db.prepare('PRAGMA table_info(sessions)').all() as Array<{ name: string }>
    const sessColSet = new Set(sessCols.map(c => c.name))
    if (!sessColSet.has('archived')) {
      this.db.exec('ALTER TABLE sessions ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;')
    }
    if (!sessColSet.has('sort_order')) {
      this.db.exec('ALTER TABLE sessions ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;')
    }
    if (!sessColSet.has('summary')) {
      this.db.exec('ALTER TABLE sessions ADD COLUMN summary TEXT;')
    }
    if (!colSet.has('pitfall_trigger')) {
      this.db.exec('ALTER TABLE memories ADD COLUMN pitfall_trigger TEXT;')
    }
    if (!colSet.has('pitfall_fix')) {
      this.db.exec('ALTER TABLE memories ADD COLUMN pitfall_fix TEXT;')
    }
    if (!colSet.has('prevented_count')) {
      this.db.exec('ALTER TABLE memories ADD COLUMN prevented_count INTEGER NOT NULL DEFAULT 0;')
    }
    if (!colSet.has('expires_at')) {
      this.db.exec('ALTER TABLE memories ADD COLUMN expires_at INTEGER;')
    }

    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_memories_persona
        ON memories (profile, status, persona_id, tier);
      CREATE INDEX IF NOT EXISTS idx_memories_dedup
        ON memories (profile, status, persona_id, session_only, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_memories_expires
        ON memories (status, expires_at);
      CREATE TABLE IF NOT EXISTS memory_links (
        source_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        weight REAL NOT NULL DEFAULT 1.0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (source_id, target_id)
      );
      CREATE INDEX IF NOT EXISTS idx_memory_links_source
        ON memory_links (source_id, weight DESC);
    `)

    // Seed the single default memory configuration idempotently
    const now = Date.now()
    const seedPersona = this.db.prepare(
      `INSERT OR IGNORE INTO personas (id, icon, name_zh, name_en, builtin, sort_order, created_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
    )
    seedPersona.run('general', '', '默认配置', 'Default', 10, now)
    this.db
      .prepare("UPDATE personas SET icon = '', name_zh = '默认配置', name_en = 'Default' WHERE id = 'general' AND (name_zh = '日常通用' OR name_en = 'Everyday')")
      .run()

    // One-time idempotent migration to clean config isolation (v1.10.0):
    // move legacy 'all' memories into 'general' (默认配置) and drop unused legacy built-in 'work'/'casual'
    const migratedRow = this.db
      .prepare("SELECT value_json FROM settings_kv WHERE key = 'migrated_config_v110'")
      .get() as { value_json: string } | undefined
    if (!migratedRow) {
      this.db.exec("UPDATE memories SET persona_id = 'general' WHERE persona_id = 'all' OR persona_id IS NULL OR persona_id = '';")
      for (const legacyId of ['work', 'casual']) {
        const memRef = this.db
          .prepare('SELECT COUNT(*) AS cnt FROM memories WHERE persona_id = ?')
          .get(legacyId) as { cnt: number }
        const sessRef = this.db
          .prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE persona_override = ?')
          .get(legacyId) as { cnt: number }
        if (Number(memRef.cnt) === 0 && Number(sessRef.cnt) === 0) {
          this.db.prepare('DELETE FROM personas WHERE id = ? AND builtin = 1').run(legacyId)
        }
      }
      const activeRow = this.db
        .prepare("SELECT value_json FROM settings_kv WHERE key = 'active_persona'")
        .get() as { value_json: string } | undefined
      if (activeRow) {
        try {
          const activeId = JSON.parse(activeRow.value_json) as string
          const stillExists = this.db.prepare('SELECT id FROM personas WHERE id = ?').get(activeId)
          if (!stillExists) {
            this.db
              .prepare(
                "INSERT INTO settings_kv (key, value_json, updated_at) VALUES ('active_persona', ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
              )
              .run(JSON.stringify('general'), now)
          }
        } catch {
          // ignore
        }
      }
      this.db
        .prepare(
          "INSERT INTO settings_kv (key, value_json, updated_at) VALUES ('migrated_config_v110', 'true', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
        )
        .run(now)
    }

    // Clean up any stale internal DSH profile directory entries (e.g. ~/.dsh/profiles/desktop).
    // Any memories mistakenly stored under them are safely migrated to default-workspace
    // (or the most recently seen real workspace, or global if none exists yet).
    const wsRows = this.db
      .prepare(
        'SELECT workspace_id, folder_name, folder_path, last_seen_at FROM workspaces ORDER BY last_seen_at DESC',
      )
      .all() as Array<{
      workspace_id: string
      folder_name: string
      folder_path: string
      last_seen_at: number
    }>
    const realRows = wsRows.filter(r => !isInternalDshDir(r.folder_path))
    const targetWs =
      realRows.find(r => r.folder_name.toLowerCase() === 'default-workspace') ?? realRows[0] ?? null
    const moveToTargetStmt = this.db.prepare('UPDATE memories SET workspace_id = ? WHERE workspace_id = ?')
    const moveToGlobalStmt = this.db.prepare(
      "UPDATE memories SET scope = 'global', workspace_id = 'global' WHERE workspace_id = ?",
    )
    const deleteWsStmt = this.db.prepare('DELETE FROM workspaces WHERE workspace_id = ?')
    for (const row of wsRows) {
      if (isInternalDshDir(row.folder_path)) {
        if (targetWs) {
          moveToTargetStmt.run(targetWs.workspace_id, row.workspace_id)
        } else {
          moveToGlobalStmt.run(row.workspace_id)
        }
        deleteWsStmt.run(row.workspace_id)
      }
    }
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
      if (computeDuplicateSimilarity(incomingText, existingText, null, null) >= 0.72) {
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
      if (computeDuplicateSimilarity(incomingText, activeText, null, null) >= 0.75) {
        return null
      }
    }

    const id = `rev_${randomBytes(6).toString('hex')}`
    const now = Date.now()
    const tags = Array.isArray(input.tags) ? input.tags.filter(t => typeof t === 'string' && t.trim()) : []
    const confidence = Math.max(0.1, Math.min(1, input.confidence ?? 0.78))

    this.db
      .prepare(
        `INSERT INTO pending_reviews (
          id, profile, workspace_id, tier, category, scope, persona_id,
          title, content, pitfall_trigger, pitfall_fix, tags_json, confidence, source_session_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

  private runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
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
    const confidence = Math.max(0.1, Math.min(1.0, input.confidence ?? (tier === 'L0' ? 1.0 : 0.8)))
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
    const embeddingVec = await this.embedder.embed(combinedText)
    const embeddingBlob = serializeEmbedding(embeddingVec)

    return this.runInTransaction(() => {
      this.bumpMutation()
      // 1. Check explicit supersession or same-topicKey conflict first
      let targetToSupersede: RawMemoryRow | undefined
      if (input.supersedesId) {
        const found = this.db
          .prepare('SELECT * FROM memories WHERE id = ?')
          .get(input.supersedesId) as RawMemoryRow | undefined
        if (found && found.status === 'active') {
          targetToSupersede = found
        }
      } else if (topicKey) {
        const found = this.db
          .prepare(
            `SELECT * FROM memories
             WHERE profile = ? AND status = 'active' AND scope = ? AND workspace_id = ? AND topic_key = ?
             ORDER BY revision DESC, updated_at DESC LIMIT 1`,
          )
          .get(profile, scope, workspaceId, topicKey) as RawMemoryRow | undefined
        if (found) {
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
             WHERE profile = ? AND status = 'active' AND scope = ? AND workspace_id = ? AND fingerprint = ?
             LIMIT 1`,
          )
          .get(profile, scope, workspaceId, fingerprint) as RawMemoryRow | undefined

        let mergeTarget: RawMemoryRow | undefined = exact

        if (!mergeTarget) {
          const candidates = this.db
            .prepare(
              `SELECT * FROM memories
               WHERE profile = ? AND status = 'active'
                 AND COALESCE(persona_id, 'all') = ?
                 AND COALESCE(session_only, 0) = ?
                 AND ((scope = ? AND workspace_id = ?) OR scope = 'global')
               ORDER BY updated_at DESC LIMIT 120`,
            )
            .all(profile, personaId, input.sessionOnly ? 1 : 0, scope, workspaceId) as unknown as RawMemoryRow[]

          const incomingCompare = `${titleSan.text}\n${pitfallTriggerSan?.text ?? ''}\n${pitfallFixSan?.text ?? ''}\n${contentSan.text}`
          let bestSim = 0
          for (const cand of candidates) {
            if (input.sessionOnly && cand.source_session_id !== (input.sourceSessionId ?? null)) continue
            const candText = `${cand.title}\n${cand.pitfall_trigger ?? ''}\n${cand.pitfall_fix ?? ''}\n${cand.content}`
            const candVec = deserializeEmbedding(cand.embedding)
            const sim = computeDuplicateSimilarity(incomingCompare, candText, embeddingVec, candVec)

            // Distinct explicit topicKeys require stronger similarity (>=0.85) to collapse LLM-invented aliases
            if (topicKey && cand.topic_key && cand.topic_key !== topicKey && sim < 0.85) continue

            const sameScope = cand.scope === scope && cand.workspace_id === workspaceId
            const requiredThreshold = sameScope
              ? cand.tier === tier
                ? this.config.metabolism.nearDuplicateThreshold
                : Math.max(this.config.metabolism.nearDuplicateThreshold, 0.82)
              : 0.85

            if (sim >= requiredThreshold && sim > bestSim) {
              bestSim = sim
              mergeTarget = cand
            }
          }
        }

        if (mergeTarget) {
          const mergedTags = mergeTags(rowToRecord(mergeTarget).tags, cleanTags)
          const newConf = reinforceConfidence(mergeTarget.confidence, confidence)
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
            incomingRichness > existingRichness ||
            (incomingRichness === existingRichness && contentSan.text.length > mergeTarget.content.length)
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
               SET tier = ?, scope = ?, workspace_id = ?, importance = ?,
                   title = ?, content = ?, summary = ?, pitfall_trigger = ?, pitfall_fix = ?,
                   tags_json = ?, cjk_grams = ?,
                   confidence = ?, hit_count = hit_count + 1,
                   updated_at = ?, last_accessed_at = ?, redaction_count = redaction_count + ?,
                   expires_at = ?
               WHERE id = ?`,
            )
            .run(
              nextTier,
              nextScope,
              nextWorkspaceId,
              nextImportance,
              richerTitle,
              richerContent,
              richerSummary,
              richerTrigger,
              richerFix,
              JSON.stringify(mergedTags),
              richerGrams,
              newConf,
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
             redaction_count, created_at, updated_at, last_accessed_at, trashed_at, expires_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 0, ?, 'active', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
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
        )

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
    const query = options.query.trim()
    if (!query) return []

    const profile = options.profile ?? this.config.profile
    const workspaceId = options.workspaceId ?? 'global'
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

    // Arm 1: FTS5 unicode61 (weighted: title 3.0, summary 2.0, content 1.0, tags 2.5)
    runFtsArm(this.stmtSearchUnicode, buildUnicodeFtsQuery(query), unicodeRanks)

    // Arm 2: FTS5 trigram (>=3 char continuous CJK phrases & substrings)
    runFtsArm(this.stmtSearchTrigram, buildTrigramFtsQuery(query), trigramRanks)

    // Arm 3: FTS5 CJK Unigram+Bigram inverted index (fast BM25 for 1-2 char Chinese terms)
    runFtsArm(this.stmtSearchCjk, buildCjkGramFtsQuery(query), cjkGramRanks)

    // Arm 3b: Parameterized LIKE safety net for 1-2 char terms or symbol queries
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
      const likeRows = this.db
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

    // Collect candidate rows (lexical union + bounded active pool for cross-language semantic arm)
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
      const fetched = this.db
        .prepare(`SELECT * FROM memories WHERE id IN (${placeholders})`)
        .all(...ids) as unknown as RawMemoryRow[]
      for (const row of fetched) rowsById.set(row.id, row)
    }

    // Add bounded scoped pool so pure cross-language semantic queries (Arm 4) can still recall
    const semanticLimit = candidateIds.size >= limit * 2 ? 80 : 300
    const statusClause = includeHistory ? "status != 'trashed'" : "status = 'active'"
    const semanticPool = this.db
      .prepare(
        `SELECT * FROM memories
         WHERE profile = ? AND ${statusClause} AND (scope = 'global' OR workspace_id = ?)
         ORDER BY updated_at DESC LIMIT ?`,
      )
      .all(profile, workspaceId, semanticLimit) as unknown as RawMemoryRow[]
    for (const row of semanticPool) {
      if (!rowsById.has(row.id)) rowsById.set(row.id, row)
    }

    const queryVec = await this.embedder.embed(query)
    const {
      rrfK,
      lexicalWeight,
      trigramWeight,
      cjkGramWeight,
      semanticWeight,
      workspaceBoost,
    } = this.config.retrieval

    const results: SearchResult[] = []

    for (const row of rowsById.values()) {
      if (row.profile !== profile) continue
      if (!includeHistory && row.status !== 'active') continue
      if (includeHistory && row.status === 'trashed') continue
      if (!options.includePaused && row.status === 'active' && Boolean(row.paused)) continue
      if (!options.includeExpired && row.status === 'active' && row.expires_at != null && Number(row.expires_at) <= now) continue

      // Scope, Persona & Per-Chat isolation
      if (row.scope === 'workspace' && row.workspace_id !== workspaceId) continue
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
      const effectiveConfidence = computeEffectiveConfidence(record, this.config.metabolism, now)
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

      // Skip entries that matched neither lexical arms nor meaningful semantic similarity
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
      this.runInTransaction(() => {
        for (const item of topResults) {
          this.stmtRecordHit.run(now, item.record.id)
        }
        // Strengthen associative co-recall link between top-2 results
        if (topResults.length >= 2) {
          this.linkMemories(topResults[0]!.record.id, topResults[1]!.record.id, 0.4, now)
        }
      })
    }

    return topResults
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
    const row = this.stmtGetById.get(id) as RawMemoryRow | undefined
    return row ? rowToRecord(row) : null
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

  /** Retrieve strongly associated memories linked via co-occurrence, same session, or shared tags. */
  getRelatedMemories(
    memoryId: string,
    options?: {
      workspaceId?: string
      personaId?: string
      sessionId?: string | null
      limit?: number
      now?: number
    },
  ): MemoryRecord[] {
    this.assertOpen()
    const limit = Math.max(1, Math.min(8, options?.limit ?? 2))
    const now = options?.now ?? Date.now()
    const linkRows = this.stmtGetRelatedIds.all(memoryId, limit * 4) as Array<{ target_id: string }>
    if (linkRows.length === 0) return []
    const results: MemoryRecord[] = []
    for (const lr of linkRows) {
      const rec = this.getById(lr.target_id)
      if (!rec || rec.status !== 'active' || rec.paused) continue
      if (rec.expiresAt != null && rec.expiresAt <= now) continue
      if (options?.workspaceId && rec.scope === 'workspace' && rec.workspaceId !== options.workspaceId) continue
      if (options?.personaId && options.personaId !== 'all' && rec.personaId !== 'all' && rec.personaId !== options.personaId) continue
      if (rec.sessionOnly && rec.sourceSessionId !== (options?.sessionId ?? null)) continue
      results.push(rec)
      if (results.length >= limit) break
    }
    return results
  }

  list(filter?: {
    workspaceId?: string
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
  }): MemoryRecord[] {
    this.assertOpen()
    const profile = filter?.profile ?? this.config.profile
    const status = filter?.status ?? 'active'
    const limit = Math.max(1, Math.min(500, filter?.limit ?? 100))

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
        where.push('workspace_id = ?')
        params.push(filter.workspaceId)
      }
    } else if (filter?.workspaceId) {
      where.push("(scope = 'global' OR workspace_id = ?)")
      params.push(filter.workspaceId)
    }

    params.push(limit)
    const rows = this.db
      .prepare(
        `SELECT * FROM memories
         WHERE ${where.join(' AND ')}
         ORDER BY importance DESC, confidence DESC, updated_at DESC
         LIMIT ?`,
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
    this.bumpMutation()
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
      'COALESCE(archived, 0) = 0',
      'COALESCE(memory_paused, 0) = 0',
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

  /** Record human-friendly folder metadata for an internal workspace key. */
  upsertWorkspace(workspaceId: string, folderPath: string, now = Date.now()): void {
    this.assertOpen()
    if (!workspaceId || workspaceId === 'global') return
    if (isInternalDshDir(folderPath)) return
    const resolved = resolve(folderPath)
    const rawName = basename(resolved) || resolved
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
        const parent = basename(dirname(r.folder_path))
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
    const start = Date.now()
    let merged = 0

    this.runInTransaction(() => {
      const where = workspaceId
        ? "profile = ? AND status = 'active' AND (scope = 'global' OR workspace_id = ?)"
        : "profile = ? AND status = 'active'"
      const params = workspaceId ? [this.config.profile, workspaceId] : [this.config.profile]
      const rawRows = this.db
        .prepare(`SELECT * FROM memories WHERE ${where} ORDER BY importance DESC, confidence DESC, updated_at DESC LIMIT 600`)
        .all(...params) as unknown as RawMemoryRow[]

      // Precompute embeddings, text, richness, shingles, concepts, and tags once
      interface PreparedTidyRow {
        row: RawMemoryRow
        vec: Float32Array | null
        text: string
        richness: number
        shingles: Set<string>
        concepts: Set<string>
        tags: readonly string[]
      }
      const prepared: PreparedTidyRow[] = rawRows.map(r => {
        const text = `${r.title}\n${r.pitfall_trigger ?? ''}\n${r.pitfall_fix ?? ''}\n${r.content}`
        const cleanText = stripBoilerplateForDedup(`${r.title}\n${r.content}`)
        const shingles = extractSimilarityShingles(cleanText || text)
        return {
          row: r,
          vec: deserializeEmbedding(r.embedding),
          text,
          richness: shingles.size,
          shingles,
          concepts: extractCanonicalConcepts(text),
          tags: rowToRecord(r).tags,
        }
      })

      // Sort by tier priority first, then semantic richness so higher-tier/complete entries survive
      prepared.sort((a, b) => {
        const rankDiff = tierRank(b.row.tier) - tierRank(a.row.tier)
        if (rankDiff !== 0) return rankDiff
        if (b.richness !== a.richness) return b.richness - a.richness
        if (b.row.importance !== a.row.importance) return b.row.importance - a.row.importance
        if (b.row.confidence !== a.row.confidence) return b.row.confidence - a.row.confidence
        return b.row.updated_at - a.row.updated_at
      })

      // Build lightweight inverted bucket index per (persona, session_only) to avoid blind O(N^2) scans
      const bucketToIndices = new Map<string, number[]>()
      const pushBucket = (key: string, idx: number): void => {
        let list = bucketToIndices.get(key)
        if (!list) {
          list = []
          bucketToIndices.set(key, list)
        }
        list.push(idx)
      }
      for (let idx = 0; idx < prepared.length; idx += 1) {
        const entry = prepared[idx]!
        const partition = `${entry.row.persona_id || 'all'}|${entry.row.session_only ? 1 : 0}`
        let added = 0
        for (const s of entry.shingles) {
          pushBucket(`${partition}|s:${s}`, idx)
          added += 1
          if (added >= 24) break
        }
        for (const c of entry.concepts) {
          pushBucket(`${partition}|c:${c}`, idx)
        }
      }

      const consumed = new Set<string>()
      const sameScopeThreshold = Math.min(this.config.metabolism.nearDuplicateThreshold, 0.72)
      const crossScopeThreshold = 0.8

      for (let i = 0; i < prepared.length; i += 1) {
        const keepEntry = prepared[i]!
        const keep = keepEntry.row
        if (consumed.has(keep.id)) continue

        const partition = `${keep.persona_id || 'all'}|${keep.session_only ? 1 : 0}`
        const candidateSet = new Set<number>()
        let scannedShingles = 0
        for (const s of keepEntry.shingles) {
          const list = bucketToIndices.get(`${partition}|s:${s}`)
          if (list) {
            for (const j of list) {
              if (j > i) candidateSet.add(j)
            }
          }
          scannedShingles += 1
          if (scannedShingles >= 24) break
        }
        for (const c of keepEntry.concepts) {
          const list = bucketToIndices.get(`${partition}|c:${c}`)
          if (list) {
            for (const j of list) {
              if (j > i) candidateSet.add(j)
            }
          }
        }
        const candidates = [...candidateSet].sort((a, b) => a - b)

        for (const j of candidates) {
          const dupEntry = prepared[j]!
          const dup = dupEntry.row
          if (consumed.has(dup.id)) continue
          if ((dup.persona_id || 'all') !== (keep.persona_id || 'all')) continue
          if (Boolean(dup.session_only) !== Boolean(keep.session_only)) continue
          if (Boolean(dup.session_only) && dup.source_session_id !== keep.source_session_id) continue

          const sameScope = dup.scope === keep.scope && dup.workspace_id === keep.workspace_id
          const canAbsorbIntoGlobal = keep.scope === 'global' && dup.scope === 'workspace'
          if (!sameScope && !canAbsorbIntoGlobal) continue

          const sim = computeDuplicateSimilarity(keepEntry.text, dupEntry.text, keepEntry.vec, dupEntry.vec)
          if (keep.topic_key && dup.topic_key && keep.topic_key !== dup.topic_key && sim < 0.88) continue

          const required = sameScope ? sameScopeThreshold : crossScopeThreshold
          if (sim >= required) {
            consumed.add(dup.id)
            const mergedTags = mergeTags(keepEntry.tags, dupEntry.tags)
            const newConf = reinforceConfidence(keep.confidence, dup.confidence)
            const useDup = dupEntry.richness > keepEntry.richness
            const nextTitle = useDup ? dup.title : keep.title
            const nextContent = useDup ? dup.content : keep.content
            const nextSummary = useDup ? dup.summary : keep.summary
            const nextGrams = buildCjkGrams(`${nextTitle}\n${nextSummary}\n${nextContent}\n${mergedTags.join(' ')}`)
            this.db
              .prepare(
                `UPDATE memories
                 SET title = ?, content = ?, summary = ?, cjk_grams = ?,
                     confidence = ?, tags_json = ?, hit_count = hit_count + ?, updated_at = ?
                 WHERE id = ?`,
              )
              .run(
                nextTitle,
                nextContent,
                nextSummary,
                nextGrams,
                newConf,
                JSON.stringify(mergedTags),
                dup.hit_count + 1,
                now,
                keep.id,
              )
            keepEntry.tags = mergedTags
            if (useDup) {
              keepEntry.text = dupEntry.text
              keepEntry.richness = dupEntry.richness
              keepEntry.vec = dupEntry.vec
            }
            this.indexFts({
              id: keep.id,
              title: nextTitle,
              summary: nextSummary,
              content: nextContent,
              tags: mergedTags,
              cjkGrams: nextGrams,
            })
            this.db
              .prepare(
                "UPDATE memories SET status = 'trashed', trashed_at = ?, updated_at = ?, change_reason = ? WHERE id = ?",
              )
              .run(now, now, `Merged into duplicate ${keep.id}`, dup.id)
            this.removeFts(dup.id)
            this.logRevision({
              memoryId: dup.id,
              action: 'merge',
              prevStatus: 'active',
              nextStatus: 'trashed',
              relatedMemoryId: keep.id,
              reason: 'Merged during one-click tidy',
              now,
            })
            merged += 1
          }
        }
      }
      if (merged > 0) this.bumpMutation()
    })

    const maint = this.runMaintenance(now)
    return {
      merged,
      archived: maint.archived,
      purged: maint.purged,
      durationMs: Date.now() - start,
    }
  }

  /**
   * Run periodic metabolism maintenance:
   * - Archive stale L2/L1 memories whose effective confidence decayed below autoArchiveThreshold
   * - Physically purge trashed memories older than recycleBinRetentionDays
   */
  runMaintenance(now = Date.now()): MaintenanceReport {
    this.assertOpen()
    const start = Date.now()
    let evaluated = 0
    let archived = 0
    let purged = 0

    this.runInTransaction(() => {
      const activeRows = this.db
        .prepare("SELECT * FROM memories WHERE status = 'active' AND tier != 'L0'")
        .all() as unknown as RawMemoryRow[]
      evaluated = activeRows.length

      for (const row of activeRows) {
        const record = rowToRecord(row)
        const isExpired = record.expiresAt != null && record.expiresAt <= now
        if (isExpired || shouldAutoArchive(record, this.config.metabolism, now)) {
          const reason = isExpired ? 'Expired temporary memory' : 'Auto-archived due to confidence decay'
          this.db
            .prepare("UPDATE memories SET status = 'trashed', trashed_at = ?, updated_at = ?, change_reason = ? WHERE id = ?")
            .run(now, now, reason, record.id)
          this.removeFts(record.id)
          this.logRevision({
            memoryId: record.id,
            action: 'archive',
            prevStatus: 'active',
            nextStatus: 'trashed',
            reason,
            now,
          })
          archived += 1
        }
      }

      const trashedRows = this.db
        .prepare("SELECT * FROM memories WHERE status = 'trashed'")
        .all() as unknown as RawMemoryRow[]
      for (const row of trashedRows) {
        const record = rowToRecord(row)
        if (shouldPurgeTrashed(record, this.config.metabolism, now)) {
          this.db.prepare('DELETE FROM memories WHERE id = ?').run(record.id)
          this.removeFts(record.id)
          purged += 1
        }
      }
      if (archived > 0 || purged > 0) this.bumpMutation()
    })

    return {
      evaluated,
      archived,
      purged,
      durationMs: Date.now() - start,
    }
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

  exportJson(workspaceId?: string): string {
    this.assertOpen()
    const rawRows =
      workspaceId && workspaceId !== 'all'
        ? (this.db
            .prepare(
              `SELECT * FROM memories
               WHERE profile = ? AND status = 'active' AND (scope = 'global' OR workspace_id = ?)
               ORDER BY updated_at DESC`,
            )
            .all(this.config.profile, workspaceId) as unknown as RawMemoryRow[])
        : (this.db
            .prepare(
              `SELECT * FROM memories
               WHERE profile = ? AND status = 'active'
               ORDER BY updated_at DESC`,
            )
            .all(this.config.profile) as unknown as RawMemoryRow[])

    const rows = rawRows.map(rowToRecord)
    const idSet = new Set(rows.map(r => r.id))

    const personaRows = this.db
      .prepare('SELECT id, icon, name_zh, name_en, builtin, sort_order, created_at FROM personas WHERE builtin = 0 ORDER BY sort_order ASC, created_at ASC')
      .all() as Array<{
      id: string
      icon: string
      name_zh: string
      name_en: string
      builtin: number
      sort_order: number
      created_at: number
    }>
    const personas = personaRows.map(p => ({
      id: p.id,
      icon: p.icon,
      nameZh: p.name_zh,
      nameEn: p.name_en,
      builtin: false,
      sortOrder: p.sort_order,
      createdAt: p.created_at,
    }))

    const linkRows = this.db
      .prepare('SELECT source_id, target_id, weight FROM memory_links WHERE source_id < target_id')
      .all() as Array<{ source_id: string; target_id: string; weight: number }>
    const links = linkRows
      .filter(l => idSet.has(l.source_id) && idSet.has(l.target_id))
      .map(l => ({
        sourceId: l.source_id,
        targetId: l.target_id,
        weight: Number(l.weight),
      }))

    const workspaceRows = this.db
      .prepare('SELECT workspace_id, folder_name, folder_path, last_seen_at FROM workspaces ORDER BY last_seen_at DESC')
      .all() as Array<{
      workspace_id: string
      folder_name: string
      folder_path: string
      last_seen_at: number
    }>
    const workspaces = workspaceRows
      .filter(w => !isInternalDshDir(w.folder_path))
      .filter(w => !workspaceId || workspaceId === 'all' || w.workspace_id === workspaceId)
      .map(w => ({
        workspaceId: w.workspace_id,
        folderName: w.folder_name,
        folderPath: w.folder_path,
        lastSeenAt: Number(w.last_seen_at),
      }))

    return JSON.stringify(
      {
        format: 'dsh-memory-cortex/v2',
        exportedAt: new Date().toISOString(),
        profile: this.config.profile,
        count: rows.length,
        workspaces,
        personas,
        links,
        memories: rows,
      },
      null,
      2,
    )
  }

  async importJson(jsonText: string): Promise<{ imported: number; skipped: number }> {
    this.assertOpen()
    type ImportMemoryItem = UpsertMemoryInput & {
      id?: string
      preventedCount?: number
      hitCount?: number
    }
    type ImportWorkspaceItem = {
      workspaceId?: string
      folderName?: string
      folderPath?: string
      lastSeenAt?: number
    }
    type ImportPersonaItem = {
      id?: string
      icon?: string
      nameZh?: string
      nameEn?: string
      sortOrder?: number
      createdAt?: number
    }
    type ImportLinkItem = {
      sourceId?: string
      targetId?: string
      weight?: number
    }
    const parsed = JSON.parse(jsonText) as {
      memories?: ImportMemoryItem[]
      workspaces?: ImportWorkspaceItem[]
      personas?: ImportPersonaItem[]
      links?: ImportLinkItem[]
    }
    if (!Array.isArray(parsed.memories)) {
      throw new Error('Invalid memory export JSON: missing "memories" array')
    }

    let restoredMeta = false
    if (Array.isArray(parsed.workspaces) && parsed.workspaces.length > 0) {
      const insertWs = this.db.prepare(
        `INSERT OR IGNORE INTO workspaces (workspace_id, folder_name, folder_path, last_seen_at)
         VALUES (?, ?, ?, ?)`,
      )
      for (const w of parsed.workspaces) {
        if (!w || typeof w.workspaceId !== 'string' || !w.workspaceId.trim() || w.workspaceId === 'global') {
          continue
        }
        const folderPath = typeof w.folderPath === 'string' ? w.folderPath.trim() : ''
        if (!folderPath || isInternalDshDir(folderPath)) continue
        const folderName =
          typeof w.folderName === 'string' && w.folderName.trim() ? w.folderName.trim() : basename(folderPath)
        insertWs.run(
          w.workspaceId.trim(),
          folderName,
          folderPath,
          typeof w.lastSeenAt === 'number' ? w.lastSeenAt : Date.now(),
        )
        restoredMeta = true
      }
    }

    if (Array.isArray(parsed.personas) && parsed.personas.length > 0) {
      const insertPersona = this.db.prepare(
        `INSERT OR IGNORE INTO personas (id, icon, name_zh, name_en, builtin, sort_order, created_at)
         VALUES (?, ?, ?, ?, 0, ?, ?)`,
      )
      for (const p of parsed.personas) {
        if (!p || typeof p.id !== 'string' || !p.id.trim() || typeof p.nameZh !== 'string' || !p.nameZh.trim()) {
          continue
        }
        insertPersona.run(
          p.id.trim(),
          typeof p.icon === 'string' ? p.icon : '',
          p.nameZh.trim(),
          typeof p.nameEn === 'string' && p.nameEn.trim() ? p.nameEn.trim() : p.nameZh.trim(),
          typeof p.sortOrder === 'number' ? p.sortOrder : 100,
          typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
        )
        restoredMeta = true
      }
    }

    let imported = 0
    let skipped = 0
    const idMap = new Map<string, string>()
    const metaUpdateStmt = this.db.prepare(
      'UPDATE memories SET prevented_count = MAX(prevented_count, ?), hit_count = MAX(hit_count, ?), paused = ? WHERE id = ?',
    )

    for (const item of parsed.memories) {
      if (!item || typeof item.title !== 'string' || typeof item.content !== 'string') {
        skipped += 1
        continue
      }
      const res = await this.upsertMemory({
        ...item,
        skipConflictCheck: true,
      })
      if (typeof item.id === 'string' && item.id.trim()) {
        idMap.set(item.id.trim(), res.record.id)
      }
      if (
        (typeof item.preventedCount === 'number' && item.preventedCount > 0) ||
        (typeof item.hitCount === 'number' && item.hitCount > 0) ||
        item.paused === true
      ) {
        metaUpdateStmt.run(
          Math.max(0, Math.round(item.preventedCount ?? 0)),
          Math.max(0, Math.round(item.hitCount ?? 0)),
          item.paused ? 1 : 0,
          res.record.id,
        )
      }
      imported += 1
    }

    if (Array.isArray(parsed.links) && parsed.links.length > 0) {
      this.runInTransaction(() => {
        for (const l of parsed.links!) {
          if (!l || typeof l.sourceId !== 'string' || typeof l.targetId !== 'string') continue
          const src = idMap.get(l.sourceId) ?? l.sourceId
          const dst = idMap.get(l.targetId) ?? l.targetId
          if (src === dst) continue
          const weight = typeof l.weight === 'number' && Number.isFinite(l.weight) ? Math.max(0.1, l.weight) : 1.0
          this.linkMemories(src, dst, weight)
          restoredMeta = true
        }
      })
    }

    if (imported > 0 || restoredMeta) {
      this.bumpMutation()
    }
    return { imported, skipped }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.db.close()
  }
}
