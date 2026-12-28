import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  MemoryCategory,
  MemoryRecord,
  MemoryRevision,
  MemoryScope,
  MemorySourceKind,
  MemoryStatus,
  MemoryTier,
  RevisionAction,
} from '../types.js'

export interface RawMemoryRow {
  id: string
  tier: MemoryTier
  category: MemoryCategory
  scope: MemoryScope
  workspace_id: string
  project_key?: string | null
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
  source_kind?: MemorySourceKind | null
  confirmed?: number | null
  last_validated_at?: number | null
  session_only?: number | null
  paused?: number | null
  redaction_count: number
  created_at: number
  updated_at: number
  last_accessed_at: number
  trashed_at: number | null
  expires_at?: number | null
  followup_done?: number | null
  err_sig_hi?: number | null
  err_sig_lo?: number | null
  helpful_count?: number | null
  harmful_count?: number | null
  tainted?: number | null
  trigger_condition?: string | null
}

export interface RawRevisionRow {
  id: number
  memory_id: string
  action: RevisionAction
  prev_status: MemoryStatus | null
  next_status: MemoryStatus
  related_memory_id: string | null
  reason: string | null
  created_at: number
}

export function generateMemoryId(): string {
  const ts = Date.now().toString(36)
  const rand = randomBytes(4).toString('hex')
  return `mem_${ts}_${rand}`
}

export function rowToRecord(row: RawMemoryRow): MemoryRecord {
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
    projectKey: row.project_key ?? null,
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
    sourceKind: row.source_kind ?? 'user_confirmed',
    confirmed: row.confirmed == null ? true : Boolean(row.confirmed),
    lastValidatedAt: row.last_validated_at != null ? Number(row.last_validated_at) : null,
    sessionOnly: Boolean(row.session_only),
    paused: Boolean(row.paused),
    redactionCount: row.redaction_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastAccessedAt: row.last_accessed_at,
    trashedAt: row.trashed_at,
    expiresAt: row.expires_at != null ? Number(row.expires_at) : null,
    followupDone: Boolean(row.followup_done),
    errSigHi: row.err_sig_hi != null ? Number(row.err_sig_hi) : null,
    errSigLo: row.err_sig_lo != null ? Number(row.err_sig_lo) : null,
    helpfulCount: Number(row.helpful_count ?? 0),
    harmfulCount: Number(row.harmful_count ?? 0),
    tainted: Boolean(row.tainted),
    triggerCondition: (() => {
      if (!row.trigger_condition) return null
      try {
        const parsed = JSON.parse(row.trigger_condition) as Record<string, unknown>
        if (!parsed || typeof parsed !== 'object') return null
        return {
          keywords: Array.isArray(parsed['keywords'])
            ? parsed['keywords'].filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
            : undefined,
          pathPattern: typeof parsed['pathPattern'] === 'string' ? parsed['pathPattern'] : undefined,
          afterTs: typeof parsed['afterTs'] === 'number' ? parsed['afterTs'] : undefined,
          fired: Boolean(parsed['fired']),
        }
      } catch {
        return null
      }
    })(),
  }
}

export function rowToRevision(row: RawRevisionRow): MemoryRevision {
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

export function buildAutoSummary(title: string, content: string): string {
  void title
  const clean = content.replace(/\s+/g, ' ').trim()
  if (clean.length <= 160) return clean
  return `${clean.slice(0, 157)}…`
}

export function tierRank(tier: MemoryTier): number {
  if (tier === 'L0') return 3
  if (tier === 'L1') return 2
  return 1
}

export function isInternalDshDir(folderPath: string): boolean {
  const norm = folderPath.replace(/\\/g, '/').toLowerCase()
  if (norm.includes('/.dsh/profiles/')) return true
  const dshHome = process.env['DSH_HOME']?.trim()
  if (dshHome) {
    const homeNorm = dshHome.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '')
    if (norm.startsWith(`${homeNorm}/profiles/`)) return true
  }
  return false
}

/** Extract the leaf folder name across Windows (`\`) and POSIX (`/`) paths. */
export function extractCrossPlatformFolderName(folderPath: string): string {
  const parts = folderPath.replace(/[\\/]+$/, '').split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] ?? folderPath.trim()
}

/** Extract the parent folder name across Windows (`\`) and POSIX (`/`) paths. */
export function extractCrossPlatformParentName(folderPath: string): string {
  const parts = folderPath.replace(/[\\/]+$/, '').split(/[\\/]+/).filter(Boolean)
  return parts.length >= 2 ? (parts[parts.length - 2] ?? '') : ''
}

export function initStoreSchema(db: DatabaseSync, dbPath: string): void {
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;')
  }
  db.exec(`
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -8000;

    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      tier TEXT NOT NULL CHECK (tier IN ('L0', 'L1', 'L2')),
      category TEXT NOT NULL,
      scope TEXT NOT NULL CHECK (scope IN ('global', 'workspace')),
      workspace_id TEXT NOT NULL,
      project_key TEXT,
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
      source_kind TEXT NOT NULL DEFAULT 'user_confirmed' CHECK (source_kind IN ('user_confirmed', 'session_summary', 'tool_result', 'inferred', 'imported', 'legacy', 'external_tool')),
      confirmed INTEGER NOT NULL DEFAULT 1,
      last_validated_at INTEGER,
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

    CREATE TABLE IF NOT EXISTS soul_profiles (
      persona_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      seed_type TEXT NOT NULL DEFAULT 'partner',
      custom_seed_text TEXT NOT NULL DEFAULT '',
      rapport_mode TEXT NOT NULL DEFAULT 'natural',
      rapport_stage TEXT NOT NULL DEFAULT 'stranger',
      banter_level TEXT NOT NULL DEFAULT 'natural',
      pushback_level TEXT NOT NULL DEFAULT 'candid',
      interaction_turns INTEGER NOT NULL DEFAULT 0,
      pending_turns INTEGER NOT NULL DEFAULT 0,
      positive_signals INTEGER NOT NULL DEFAULT 0,
      joint_pitfall_fixes INTEGER NOT NULL DEFAULT 0,
      memory_hits INTEGER NOT NULL DEFAULT 0,
      traits_json TEXT NOT NULL DEFAULT '[]',
      dismissed_trait_keys_json TEXT NOT NULL DEFAULT '[]',
      user_portrait TEXT NOT NULL DEFAULT '',
      portrait_locked INTEGER NOT NULL DEFAULT 0,
      signals_json TEXT NOT NULL DEFAULT '{}',
      last_crystallized_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS memory_tombstones (
      id TEXT PRIMARY KEY,
      profile TEXT NOT NULL,
      scope TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      project_key TEXT,
      fingerprint TEXT NOT NULL,
      title TEXT NOT NULL,
      norm_text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tombstones_scope
      ON memory_tombstones (profile, scope, workspace_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS session_dead_ends (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      compacted INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dead_ends_session
      ON session_dead_ends (session_id, updated_at DESC);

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
export function migrateStoreSchema(db: DatabaseSync): void {
  const columns = db.prepare('PRAGMA table_info(memories)').all() as Array<{ name: string }>
  const colSet = new Set(columns.map(c => c.name))

  if (!colSet.has('persona_id')) {
    db.exec("ALTER TABLE memories ADD COLUMN persona_id TEXT NOT NULL DEFAULT 'all';")
  }
  if (!colSet.has('session_only')) {
    db.exec('ALTER TABLE memories ADD COLUMN session_only INTEGER NOT NULL DEFAULT 0;')
  }
  if (!colSet.has('paused')) {
    db.exec('ALTER TABLE memories ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;')
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_memories_session
      ON memories (profile, status, session_only, source_session_id);
  `)
  const sessCols = db.prepare('PRAGMA table_info(sessions)').all() as Array<{ name: string }>
  const sessColSet = new Set(sessCols.map(c => c.name))
  if (!sessColSet.has('archived')) {
    db.exec('ALTER TABLE sessions ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;')
  }
  if (!sessColSet.has('sort_order')) {
    db.exec('ALTER TABLE sessions ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;')
  }
  if (!sessColSet.has('summary')) {
    db.exec('ALTER TABLE sessions ADD COLUMN summary TEXT;')
  }
  if (!colSet.has('pitfall_trigger')) {
    db.exec('ALTER TABLE memories ADD COLUMN pitfall_trigger TEXT;')
  }
  if (!colSet.has('pitfall_fix')) {
    db.exec('ALTER TABLE memories ADD COLUMN pitfall_fix TEXT;')
  }
  if (!colSet.has('prevented_count')) {
    db.exec('ALTER TABLE memories ADD COLUMN prevented_count INTEGER NOT NULL DEFAULT 0;')
  }
  if (!colSet.has('expires_at')) {
    db.exec('ALTER TABLE memories ADD COLUMN expires_at INTEGER;')
  }
  if (!colSet.has('source_kind')) {
    db.exec("ALTER TABLE memories ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'legacy';")
  }
  if (!colSet.has('confirmed')) {
    db.exec('ALTER TABLE memories ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 0;')
  }
  if (!colSet.has('last_validated_at')) {
    db.exec('ALTER TABLE memories ADD COLUMN last_validated_at INTEGER;')
  }
  if (!colSet.has('project_key')) db.exec('ALTER TABLE memories ADD COLUMN project_key TEXT;')
  if (!colSet.has('followup_done')) db.exec('ALTER TABLE memories ADD COLUMN followup_done INTEGER NOT NULL DEFAULT 0;')
  if (!colSet.has('err_sig_hi')) db.exec('ALTER TABLE memories ADD COLUMN err_sig_hi INTEGER;')
  if (!colSet.has('err_sig_lo')) db.exec('ALTER TABLE memories ADD COLUMN err_sig_lo INTEGER;')
  if (!colSet.has('helpful_count')) db.exec('ALTER TABLE memories ADD COLUMN helpful_count INTEGER NOT NULL DEFAULT 0;')
  if (!colSet.has('harmful_count')) db.exec('ALTER TABLE memories ADD COLUMN harmful_count INTEGER NOT NULL DEFAULT 0;')
  if (!colSet.has('tainted')) db.exec('ALTER TABLE memories ADD COLUMN tainted INTEGER NOT NULL DEFAULT 0;')
  if (!colSet.has('trigger_condition')) db.exec('ALTER TABLE memories ADD COLUMN trigger_condition TEXT;')
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_tombstones (
      id TEXT PRIMARY KEY,
      profile TEXT NOT NULL,
      scope TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      project_key TEXT,
      fingerprint TEXT NOT NULL,
      title TEXT NOT NULL,
      norm_text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tombstones_scope
      ON memory_tombstones (profile, scope, workspace_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS session_dead_ends (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      compacted INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_dead_ends_session
      ON session_dead_ends (session_id, updated_at DESC);
  `)
  db.exec(`
    CREATE TABLE IF NOT EXISTS soul_profiles (
      persona_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      seed_type TEXT NOT NULL DEFAULT 'partner',
      custom_seed_text TEXT NOT NULL DEFAULT '',
      rapport_mode TEXT NOT NULL DEFAULT 'natural',
      rapport_stage TEXT NOT NULL DEFAULT 'stranger',
      banter_level TEXT NOT NULL DEFAULT 'natural',
      pushback_level TEXT NOT NULL DEFAULT 'candid',
      interaction_turns INTEGER NOT NULL DEFAULT 0,
      pending_turns INTEGER NOT NULL DEFAULT 0,
      positive_signals INTEGER NOT NULL DEFAULT 0,
      joint_pitfall_fixes INTEGER NOT NULL DEFAULT 0,
      memory_hits INTEGER NOT NULL DEFAULT 0,
      traits_json TEXT NOT NULL DEFAULT '[]',
      dismissed_trait_keys_json TEXT NOT NULL DEFAULT '[]',
      user_portrait TEXT NOT NULL DEFAULT '',
      portrait_locked INTEGER NOT NULL DEFAULT 0,
      signals_json TEXT NOT NULL DEFAULT '{}',
      last_crystallized_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS memory_tombstones (
      id TEXT PRIMARY KEY,
      profile TEXT NOT NULL,
      scope TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      project_key TEXT,
      fingerprint TEXT NOT NULL,
      title TEXT NOT NULL,
      norm_text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tombstones_scope
      ON memory_tombstones (profile, scope, workspace_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS session_dead_ends (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      compacted INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dead_ends_session
      ON session_dead_ends (session_id, updated_at DESC);
  `)
  const soulCols = db.prepare('PRAGMA table_info(soul_profiles)').all() as Array<{ name: string }>
  const soulSet = new Set(soulCols.map(c => c.name))
  if (!soulSet.has('banter_level')) {
    db.exec("ALTER TABLE soul_profiles ADD COLUMN banter_level TEXT NOT NULL DEFAULT 'natural';")
  }
  if (!soulSet.has('pushback_level')) {
    db.exec("ALTER TABLE soul_profiles ADD COLUMN pushback_level TEXT NOT NULL DEFAULT 'candid';")
  }

  const pendingCols = db.prepare('PRAGMA table_info(pending_reviews)').all() as Array<{ name: string }>
  const pendingSet = new Set(pendingCols.map(c => c.name))
  if (!pendingSet.has('topic_key')) db.exec('ALTER TABLE pending_reviews ADD COLUMN topic_key TEXT;')
  if (!pendingSet.has('supersedes_id')) db.exec('ALTER TABLE pending_reviews ADD COLUMN supersedes_id TEXT;')
  if (!pendingSet.has('session_only')) db.exec('ALTER TABLE pending_reviews ADD COLUMN session_only INTEGER NOT NULL DEFAULT 0;')
  if (!pendingSet.has('source_kind')) db.exec("ALTER TABLE pending_reviews ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'inferred';")
  if (!pendingSet.has('target_revision')) db.exec('ALTER TABLE pending_reviews ADD COLUMN target_revision INTEGER;')

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_memories_persona
      ON memories (profile, status, persona_id, tier);
    CREATE INDEX IF NOT EXISTS idx_memories_dedup
      ON memories (profile, status, persona_id, session_only, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_memories_expires
      ON memories (status, expires_at);
    CREATE INDEX IF NOT EXISTS idx_memories_updated
      ON memories (profile, status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_memories_pitfall
      ON memories (profile, status, category, paused, importance DESC);
    CREATE INDEX IF NOT EXISTS idx_memories_project
      ON memories (profile, status, project_key);
    CREATE INDEX IF NOT EXISTS idx_memories_prospective
      ON memories (profile, status, paused, updated_at DESC)
      WHERE trigger_condition IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_sessions_recent
      ON sessions (archived, memory_paused, last_seen_at DESC);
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

  const now = Date.now()
  const seedPersona = db.prepare(
    `INSERT OR IGNORE INTO personas (id, icon, name_zh, name_en, builtin, sort_order, created_at)
     VALUES (?, ?, ?, ?, 1, ?, ?)`,
  )
  seedPersona.run('general', '', '默认配置', 'Default', 10, now)
  db
    .prepare(
      "UPDATE personas SET icon = '', name_zh = '默认配置', name_en = 'Default' WHERE id = 'general' AND (name_zh = '日常通用' OR name_en = 'Everyday')",
    )
    .run()

  const migratedRow = db
    .prepare("SELECT value_json FROM settings_kv WHERE key = 'migrated_config_v110'")
    .get() as { value_json: string } | undefined
  if (!migratedRow) {
    db.exec(
      "UPDATE memories SET persona_id = 'general' WHERE persona_id = 'all' OR persona_id IS NULL OR persona_id = '';",
    )
    for (const legacyId of ['work', 'casual']) {
      const memRef = db
        .prepare('SELECT COUNT(*) AS cnt FROM memories WHERE persona_id = ?')
        .get(legacyId) as { cnt: number }
      const sessRef = db
        .prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE persona_override = ?')
        .get(legacyId) as { cnt: number }
      if (Number(memRef.cnt) === 0 && Number(sessRef.cnt) === 0) {
        db.prepare('DELETE FROM personas WHERE id = ? AND builtin = 1').run(legacyId)
      }
    }
    const activeRow = db
      .prepare("SELECT value_json FROM settings_kv WHERE key = 'active_persona'")
      .get() as { value_json: string } | undefined
    if (activeRow) {
      try {
        const activeId = JSON.parse(activeRow.value_json) as string
        const stillExists = db.prepare('SELECT id FROM personas WHERE id = ?').get(activeId)
        if (!stillExists) {
          db
            .prepare(
              "INSERT INTO settings_kv (key, value_json, updated_at) VALUES ('active_persona', ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            )
            .run(JSON.stringify('general'), now)
        }
      } catch {
        // ignore
      }
    }
    db
      .prepare(
        "INSERT INTO settings_kv (key, value_json, updated_at) VALUES ('migrated_config_v110', 'true', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
      )
      .run(now)
  }

  const wsRows = db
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
  const moveToTargetStmt = db.prepare('UPDATE memories SET workspace_id = ? WHERE workspace_id = ?')
  const moveToGlobalStmt = db.prepare(
    "UPDATE memories SET scope = 'global', workspace_id = 'global' WHERE workspace_id = ?",
  )
  const deleteWsStmt = db.prepare('DELETE FROM workspaces WHERE workspace_id = ?')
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
