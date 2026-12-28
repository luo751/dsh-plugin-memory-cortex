import { basename } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Config } from '../config.js'
import type { EmbeddingProvider } from '../embedding.js'
import { mergeTags } from '../metabolism.js'
import type { PrivacyGuard } from '../privacy.js'
import type { SoulProfile, SoulTrait, UpsertMemoryInput, UpsertMemoryResult, WorkspaceFolderInfo } from '../types.js'
import {
  buildAutoSummary,
  extractCrossPlatformFolderName,
  isInternalDshDir,
  rowToRecord,
  type RawMemoryRow,
} from './schema.js'

export interface StoreBackupContext {
  readonly db: DatabaseSync
  readonly config: Config
  readonly embedder: EmbeddingProvider
  readonly privacy: PrivacyGuard
  listWorkspaces(): WorkspaceFolderInfo[]
  runInTransaction<T>(fn: () => T): T
  upsertMemoryWithEmbedding(input: UpsertMemoryInput, embeddingVec: Float32Array, now?: number): UpsertMemoryResult
  linkMemories(idA: string, idB: string, weightDelta?: number, now?: number): void
  bumpMutation(): void
}

/** Export lossless `dsh-memory-cortex/v2` JSON backup (active + paused + workspaces + personas + links). */
export function executeExportJson(ctx: StoreBackupContext, workspaceId?: string): string {
  const isGlobalOnly = workspaceId === 'global'
  const isSpecificWs = Boolean(workspaceId && workspaceId !== 'all' && workspaceId !== 'global')
  const rawRows = isGlobalOnly
    ? (ctx.db
        .prepare(
          `SELECT * FROM memories
           WHERE profile = ? AND status = 'active' AND scope = 'global'
           ORDER BY updated_at DESC`,
        )
        .all(ctx.config.profile) as unknown as RawMemoryRow[])
    : isSpecificWs
      ? (ctx.db
          .prepare(
            `SELECT * FROM memories
             WHERE profile = ? AND status = 'active' AND (scope = 'global' OR workspace_id = ?)
             ORDER BY updated_at DESC`,
          )
          .all(ctx.config.profile, workspaceId!) as unknown as RawMemoryRow[])
      : (ctx.db
          .prepare(
            `SELECT * FROM memories
             WHERE profile = ? AND status = 'active'
             ORDER BY updated_at DESC`,
          )
          .all(ctx.config.profile) as unknown as RawMemoryRow[])

  const rows = rawRows.map(rowToRecord).map(record => {
    const title = ctx.privacy.sanitizeForEgress(record.title).text
    const content = ctx.privacy.sanitizeForEgress(record.content).text
    const summary = ctx.privacy.sanitizeForEgress(record.summary).text
    const pitfallTrigger = record.pitfallTrigger ? ctx.privacy.sanitizeForEgress(record.pitfallTrigger).text : null
    const pitfallFix = record.pitfallFix ? ctx.privacy.sanitizeForEgress(record.pitfallFix).text : null
    const tags = record.tags.map(tag => ctx.privacy.sanitizeForEgress(tag).text)
    return { ...record, title, content, summary, pitfallTrigger, pitfallFix, tags }
  })
  const idSet = new Set(rows.map(r => r.id))

  const personaRows = ctx.db
    .prepare(
      'SELECT id, icon, name_zh, name_en, builtin, sort_order, created_at FROM personas WHERE builtin = 0 ORDER BY sort_order ASC, created_at ASC',
    )
    .all() as Array<{
    id: string
    icon: string
    name_zh: string
    name_en: string
    builtin: number
    sort_order: number
    created_at: number
  }>
  const personaIds = new Set(rows.map(r => r.personaId))
  const personas = personaRows.filter(p => personaIds.has(p.id)).map(p => ({
    id: p.id,
    icon: p.icon,
    nameZh: p.name_zh,
    nameEn: p.name_en,
    builtin: false,
    sortOrder: p.sort_order,
    createdAt: p.created_at,
  }))

  const linkRows = ctx.db
    .prepare('SELECT source_id, target_id, weight FROM memory_links WHERE source_id < target_id')
    .all() as Array<{ source_id: string; target_id: string; weight: number }>
  const links = linkRows
    .filter(l => idSet.has(l.source_id) && idSet.has(l.target_id))
    .map(l => ({
      sourceId: l.source_id,
      targetId: l.target_id,
      weight: Number(l.weight),
    }))

  const workspaceRows = ctx.db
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

  const soulRows = ctx.db
    .prepare('SELECT * FROM soul_profiles ORDER BY persona_id ASC')
    .all() as Array<Record<string, unknown>>
  const soulProfiles = soulRows.map(r => {
    let traits: SoulTrait[] = []
    let dismissedTraitKeys: string[] = []
    let signals: Record<string, number> = {}
    try {
      const p = JSON.parse(String(r['traits_json'] ?? '[]')) as unknown
      if (Array.isArray(p)) {
        traits = p
          .filter((x): x is SoulTrait => Boolean(x && typeof x === 'object' && typeof (x as SoulTrait).text === 'string'))
          .map(t => ({
            ...t,
            text: ctx.privacy.sanitizeForEgress(t.text).text,
            reason: t.reason ? ctx.privacy.sanitizeForEgress(t.reason).text : undefined,
          }))
      }
    } catch {
      traits = []
    }
    try {
      const d = JSON.parse(String(r['dismissed_trait_keys_json'] ?? '[]')) as unknown
      if (Array.isArray(d)) dismissedTraitKeys = d.filter((x): x is string => typeof x === 'string')
    } catch {
      dismissedTraitKeys = []
    }
    try {
      const s = JSON.parse(String(r['signals_json'] ?? '{}')) as unknown
      if (s && typeof s === 'object') signals = s as Record<string, number>
    } catch {
      signals = {}
    }
    return {
      personaId: String(r['persona_id']),
      enabled: Boolean(r['enabled']),
      seedType: String(r['seed_type'] ?? 'partner'),
      customSeedText: ctx.privacy.sanitizeForEgress(String(r['custom_seed_text'] ?? '')).text,
      rapportMode: String(r['rapport_mode'] ?? 'natural'),
      rapportStage: String(r['rapport_stage'] ?? 'stranger'),
      banterLevel:
        r['banter_level'] === 'restrained' || r['banter_level'] === 'lively' ? r['banter_level'] : 'natural',
      pushbackLevel:
        r['pushback_level'] === 'gentle' || r['pushback_level'] === 'sharp' ? r['pushback_level'] : 'candid',
      interactionTurns: Number(r['interaction_turns'] ?? 0),
      pendingTurns: Number(r['pending_turns'] ?? 0),
      positiveSignals: Number(r['positive_signals'] ?? 0),
      jointPitfallFixes: Number(r['joint_pitfall_fixes'] ?? 0),
      memoryHits: Number(r['memory_hits'] ?? 0),
      traits,
      dismissedTraitKeys,
      userPortrait: ctx.privacy.sanitizeForEgress(String(r['user_portrait'] ?? '')).text,
      portraitLocked: Boolean(r['portrait_locked']),
      signals,
      lastCrystallizedAt: r['last_crystallized_at'] != null ? Number(r['last_crystallized_at']) : null,
      createdAt: Number(r['created_at'] ?? Date.now()),
      updatedAt: Number(r['updated_at'] ?? Date.now()),
    }
  })

  const tombstoneRows = ctx.db
    .prepare('SELECT * FROM memory_tombstones WHERE profile = ? ORDER BY created_at DESC LIMIT 300')
    .all(ctx.config.profile) as Array<Record<string, unknown>>
  const tombstones = tombstoneRows.map(r => ({
    id: String(r['id']),
    profile: String(r['profile']),
    scope: String(r['scope']),
    workspaceId: String(r['workspace_id']),
    projectKey: r['project_key'] != null ? String(r['project_key']) : null,
    fingerprint: String(r['fingerprint']),
    title: ctx.privacy.sanitizeForEgress(String(r['title'] ?? '')).text,
    normText: ctx.privacy.sanitizeForEgress(String(r['norm_text'] ?? '')).text,
    createdAt: Number(r['created_at'] ?? Date.now()),
  }))

  return JSON.stringify(
    {
      format: 'dsh-memory-cortex/v2',
      exportedAt: new Date().toISOString(),
      profile: ctx.config.profile,
      count: rows.length,
      workspaces,
      personas,
      soulProfiles,
      tombstones,
      links,
      memories: rows,
    },
    null,
    2,
  )
}

/**
 * Restore `v1` or `v2` JSON backup inside a single outer SQLite transaction.
 * Automatically remaps imported workspaces to unique same-named local folders
 * when migrating across machines or directory paths.
 */
export async function executeImportJson(
  ctx: StoreBackupContext,
  jsonText: string,
  options?: { readonly beforeImportInTransaction?: () => void },
): Promise<{ imported: number; skipped: number }> {
  type ImportMemoryItem = UpsertMemoryInput & {
    id?: string
    preventedCount?: number
    hitCount?: number
    followupDone?: boolean
    errSigHi?: number | null
    errSigLo?: number | null
    helpfulCount?: number
    harmfulCount?: number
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
    soulProfiles?: Array<Partial<SoulProfile>>
    tombstones?: Array<{
      id?: string
      profile?: string
      scope?: string
      workspaceId?: string
      projectKey?: string | null
      fingerprint?: string
      title?: string
      normText?: string
      createdAt?: number
    }>
    links?: ImportLinkItem[]
  }
  if (!Array.isArray(parsed.memories)) {
    throw new Error('Invalid memory export JSON: missing "memories" array')
  }

  // Filter valid items & precompute embeddings in bounded parallel chunks before opening SQLite write lock
  const validItems: ImportMemoryItem[] = []
  let skipped = 0
  for (const item of parsed.memories) {
    if (!item || typeof item.title !== 'string' || typeof item.content !== 'string') {
      skipped += 1
      continue
    }
    validItems.push(item)
  }

  const embeddings: Float32Array[] = new Array(validItems.length)
  const chunkSize = 16
  for (let start = 0; start < validItems.length; start += chunkSize) {
    const end = Math.min(validItems.length, start + chunkSize)
    const slice = validItems.slice(start, end)
    const vecs = await Promise.all(
      slice.map(async item => {
        const titleSan = ctx.privacy.sanitize(item.title.trim(), item.privacyModeOverride)
        const contentSan = ctx.privacy.sanitize(item.content.trim(), item.privacyModeOverride)
        const rawSummary = item.summary?.trim() || buildAutoSummary(titleSan.text, contentSan.text)
        const summarySan = ctx.privacy.sanitize(rawSummary, item.privacyModeOverride)
        const pitfallTriggerSan = item.pitfallTrigger
          ? ctx.privacy.sanitize(item.pitfallTrigger.trim(), item.privacyModeOverride)
          : null
        const pitfallFixSan = item.pitfallFix
          ? ctx.privacy.sanitize(item.pitfallFix.trim(), item.privacyModeOverride)
          : null
        const cleanTags = mergeTags(
          [],
          (item.tags ?? []).map(t => ctx.privacy.sanitize(t, item.privacyModeOverride).text),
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
        return ctx.embedder.embed(combinedText)
      }),
    )
    for (let k = 0; k < vecs.length; k += 1) {
      embeddings[start + k] = vecs[k]!
    }
  }

  let imported = 0
  let restoredMeta = false

  ctx.runInTransaction(() => {
    options?.beforeImportInTransaction?.()

    // 1. Cross-machine workspace auto-remap by unique folderName
    const localWorkspaces = ctx.listWorkspaces()
    const localIds = new Set(localWorkspaces.map(w => w.workspaceId))
    const localNameCounts = new Map<string, number>()
    for (const lw of localWorkspaces) {
      const k = lw.folderName.trim().toLowerCase()
      localNameCounts.set(k, (localNameCounts.get(k) ?? 0) + 1)
    }
    const uniqueLocalByName = new Map<string, string>()
    for (const lw of localWorkspaces) {
      const k = lw.folderName.trim().toLowerCase()
      if (localNameCounts.get(k) === 1) {
        uniqueLocalByName.set(k, lw.workspaceId)
      }
    }

    const wsIdRemap = new Map<string, string>()
    if (Array.isArray(parsed.workspaces) && parsed.workspaces.length > 0) {
      const importedNameCounts = new Map<string, number>()
      for (const w of parsed.workspaces) {
        if (!w || typeof w.workspaceId !== 'string' || !w.workspaceId.trim() || w.workspaceId === 'global') continue
        const fp = typeof w.folderPath === 'string' ? w.folderPath.trim() : ''
        if (!fp || isInternalDshDir(fp)) continue
        const fn =
          typeof w.folderName === 'string' && w.folderName.trim()
            ? w.folderName.trim()
            : extractCrossPlatformFolderName(fp)
        const k = fn.toLowerCase()
        importedNameCounts.set(k, (importedNameCounts.get(k) ?? 0) + 1)
      }

      const insertWs = ctx.db.prepare(
        `INSERT OR IGNORE INTO workspaces (workspace_id, folder_name, folder_path, last_seen_at)
         VALUES (?, ?, ?, ?)`,
      )
      for (const w of parsed.workspaces) {
        if (!w || typeof w.workspaceId !== 'string' || !w.workspaceId.trim() || w.workspaceId === 'global') continue
        const wid = w.workspaceId.trim()
        const folderPath = typeof w.folderPath === 'string' ? w.folderPath.trim() : ''
        if (!folderPath || isInternalDshDir(folderPath)) continue
        const folderName =
          typeof w.folderName === 'string' && w.folderName.trim()
            ? w.folderName.trim()
            : extractCrossPlatformFolderName(folderPath)
        const lowerName = folderName.toLowerCase()

        if (!localIds.has(wid) && importedNameCounts.get(lowerName) === 1 && uniqueLocalByName.has(lowerName)) {
          wsIdRemap.set(wid, uniqueLocalByName.get(lowerName)!)
          restoredMeta = true
          continue
        }

        insertWs.run(wid, folderName, folderPath, typeof w.lastSeenAt === 'number' ? w.lastSeenAt : Date.now())
        localIds.add(wid)
        restoredMeta = true
      }
    }

    // 2. Restore custom personas
    if (Array.isArray(parsed.personas) && parsed.personas.length > 0) {
      const insertPersona = ctx.db.prepare(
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

    // 3. Batch upsert memories inside the single outer transaction
    const idMap = new Map<string, string>()
    const metaUpdateStmt = ctx.db.prepare(
      `UPDATE memories
       SET prevented_count = MAX(prevented_count, ?),
           hit_count = MAX(hit_count, ?),
           paused = ?,
           followup_done = MAX(followup_done, ?),
           helpful_count = MAX(helpful_count, ?),
           harmful_count = MAX(harmful_count, ?),
           err_sig_hi = COALESCE(err_sig_hi, ?),
           err_sig_lo = COALESCE(err_sig_lo, ?),
           tainted = CASE WHEN ? = 1 THEN 1 ELSE tainted END,
           trigger_condition = COALESCE(trigger_condition, ?)
       WHERE id = ?`,
    )

    for (let i = 0; i < validItems.length; i += 1) {
      const item = validItems[i]!
      const mappedWsId =
        item.scope === 'workspace' && item.workspaceId && wsIdRemap.has(item.workspaceId)
          ? wsIdRemap.get(item.workspaceId)!
          : item.workspaceId
      const res = ctx.upsertMemoryWithEmbedding(
        {
          ...item,
          // A backup may preserve that a record was confirmed, but it cannot claim a fresh
          // user confirmation or supersede a local record merely by supplying metadata.
          sourceKind: item.sourceKind === 'user_confirmed' ? 'imported' : item.sourceKind,
          confirmed: item.confirmed === true && item.sourceKind === 'user_confirmed',
          lastValidatedAt: item.confirmed === true && item.sourceKind === 'user_confirmed'
            ? (typeof item.lastValidatedAt === 'number' ? item.lastValidatedAt : null)
            : null,
          supersedesId: null,
          workspaceId: mappedWsId,
          skipConflictCheck: true,
        },
        embeddings[i]!,
      )
      if (typeof item.id === 'string' && item.id.trim()) {
        idMap.set(item.id.trim(), res.record.id)
      }
      if (
        (typeof item.preventedCount === 'number' && item.preventedCount > 0) ||
        (typeof item.hitCount === 'number' && item.hitCount > 0) ||
        item.paused === true ||
        item.followupDone === true ||
        (typeof item.helpfulCount === 'number' && item.helpfulCount > 0) ||
        (typeof item.harmfulCount === 'number' && item.harmfulCount > 0) ||
        typeof item.errSigHi === 'number' ||
        item.tainted === true ||
        Boolean(item.triggerCondition)
      ) {
        metaUpdateStmt.run(
          Math.max(0, Math.round(item.preventedCount ?? 0)),
          Math.max(0, Math.round(item.hitCount ?? 0)),
          item.paused ? 1 : 0,
          item.followupDone ? 1 : 0,
          Math.max(0, Math.round(item.helpfulCount ?? 0)),
          Math.max(0, Math.round(item.harmfulCount ?? 0)),
          typeof item.errSigHi === 'number' ? item.errSigHi : null,
          typeof item.errSigLo === 'number' ? item.errSigLo : null,
          item.tainted ? 1 : 0,
          item.triggerCondition ? JSON.stringify(item.triggerCondition) : null,
          res.record.id,
        )
      }
      imported += 1
    }

    // 4. Restore associative memory links
    if (Array.isArray(parsed.links) && parsed.links.length > 0) {
      for (const l of parsed.links) {
        if (!l || typeof l.sourceId !== 'string' || typeof l.targetId !== 'string') continue
        const src = idMap.get(l.sourceId) ?? l.sourceId
        const dst = idMap.get(l.targetId) ?? l.targetId
        if (src === dst) continue
        const weight = typeof l.weight === 'number' && Number.isFinite(l.weight) ? Math.max(0.1, l.weight) : 1.0
        ctx.linkMemories(src, dst, weight)
        restoredMeta = true
      }
    }

    // 5. Restore soul profiles (sanitized)
    if (Array.isArray(parsed.soulProfiles) && parsed.soulProfiles.length > 0) {
      const upsertSoul = ctx.db.prepare(
        `INSERT OR REPLACE INTO soul_profiles (
           persona_id, enabled, seed_type, custom_seed_text, rapport_mode, rapport_stage,
           banter_level, pushback_level,
           interaction_turns, pending_turns, positive_signals, joint_pitfall_fixes, memory_hits,
           traits_json, dismissed_trait_keys_json, user_portrait, portrait_locked,
           signals_json, last_crystallized_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (const sp of parsed.soulProfiles) {
        if (!sp || typeof sp.personaId !== 'string' || !sp.personaId.trim()) continue
        const safeSeedText = ctx.privacy.sanitize(String(sp.customSeedText ?? ''), 'redact').text
        const safePortrait = ctx.privacy.sanitize(String(sp.userPortrait ?? ''), 'redact').text
        const safeTraits = Array.isArray(sp.traits)
          ? sp.traits
              .filter((t): t is SoulTrait => Boolean(t && typeof t === 'object' && typeof t.text === 'string'))
              .map(t => ({
                ...t,
                text: ctx.privacy.sanitize(t.text, 'redact').text,
                reason: t.reason ? ctx.privacy.sanitize(t.reason, 'redact').text : undefined,
              }))
          : []
        const dismissed = Array.isArray(sp.dismissedTraitKeys)
          ? sp.dismissedTraitKeys.filter((k): k is string => typeof k === 'string')
          : []
        const nowTs = Date.now()
        upsertSoul.run(
          sp.personaId.trim(),
          sp.enabled ? 1 : 0,
          typeof sp.seedType === 'string' ? sp.seedType : 'partner',
          safeSeedText,
          sp.rapportMode === 'instant_close' ? 'instant_close' : 'natural',
          sp.rapportStage === 'close' || sp.rapportStage === 'familiar' ? sp.rapportStage : 'stranger',
          sp.banterLevel === 'restrained' || sp.banterLevel === 'lively' ? sp.banterLevel : 'natural',
          sp.pushbackLevel === 'gentle' || sp.pushbackLevel === 'sharp' ? sp.pushbackLevel : 'candid',
          Math.max(0, Math.round(Number(sp.interactionTurns ?? 0))),
          Math.max(0, Math.round(Number(sp.pendingTurns ?? 0))),
          Math.max(0, Math.round(Number(sp.positiveSignals ?? 0))),
          Math.max(0, Math.round(Number(sp.jointPitfallFixes ?? 0))),
          Math.max(0, Math.round(Number(sp.memoryHits ?? 0))),
          JSON.stringify(safeTraits),
          JSON.stringify(dismissed),
          safePortrait,
          sp.portraitLocked ? 1 : 0,
          JSON.stringify(sp.signals && typeof sp.signals === 'object' ? sp.signals : {}),
          typeof sp.lastCrystallizedAt === 'number' ? sp.lastCrystallizedAt : null,
          typeof sp.createdAt === 'number' ? sp.createdAt : nowTs,
          typeof sp.updatedAt === 'number' ? sp.updatedAt : nowTs,
        )
        restoredMeta = true
      }
    }

    // 6. Restore anti-relearning tombstones
    if (Array.isArray(parsed.tombstones) && parsed.tombstones.length > 0) {
      const insertTomb = ctx.db.prepare(
        `INSERT OR IGNORE INTO memory_tombstones (
           id, profile, scope, workspace_id, project_key, fingerprint, title, norm_text, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (const tb of parsed.tombstones) {
        if (!tb || typeof tb.id !== 'string' || typeof tb.fingerprint !== 'string') continue
        insertTomb.run(
          tb.id,
          typeof tb.profile === 'string' ? tb.profile : ctx.config.profile,
          tb.scope === 'global' ? 'global' : 'workspace',
          typeof tb.workspaceId === 'string' ? tb.workspaceId : 'global',
          typeof tb.projectKey === 'string' ? tb.projectKey : null,
          tb.fingerprint,
          ctx.privacy.sanitize(String(tb.title ?? ''), 'redact').text,
          ctx.privacy.sanitize(String(tb.normText ?? ''), 'redact').text,
          typeof tb.createdAt === 'number' ? tb.createdAt : Date.now(),
        )
        restoredMeta = true
      }
    }

    if (imported > 0 || restoredMeta) {
      ctx.bumpMutation()
    }
  })

  return { imported, skipped }
}
