import Schema from '@deepseek-ai/schemastery'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

export interface BudgetConfig {
  /** Maximum tokens for L0 pinned hard rules in system prompt (KV-cache stable). */
  pinnedTokens: number
  /** Maximum tokens for L1 workspace working memory context. */
  workingTokens: number
  /** Maximum tokens for L2 per-turn dynamic recall reminder. */
  recallTokens: number
  /** Maximum number of L2 items injected in a single turn. */
  maxRecallItems: number
}

export interface RetrievalConfig {
  /** Reciprocal Rank Fusion constant k (default 60). */
  rrfK: number
  /** Weight for FTS5 unicode61 lexical arm. */
  lexicalWeight: number
  /** Weight for FTS5 trigram CJK phrase arm. */
  trigramWeight: number
  /** Weight for FTS5 CJK unigram+bigram arm. */
  cjkGramWeight: number
  /** Weight for semantic vector cosine reranking arm. */
  semanticWeight: number
  /** Multiplier for same-workspace memories vs global memories. */
  workspaceBoost: number
  /** Minimum effective confidence required for auto-recall. */
  minRecallConfidence: number
  /** Number of turns before an already-injected memory ID can be re-injected in the same session. */
  dedupCooldownTurns: number
}

export interface MetabolismConfig {
  /** Half-life in days for L1 working memories. */
  workingHalfLifeDays: number
  /** Half-life in days for L2 episodic memories. */
  episodicHalfLifeDays: number
  /** Floor confidence value during time decay. */
  minConfidence: number
  /** Effective confidence threshold below which stale L2 memories are auto-archived to recycle bin. */
  autoArchiveThreshold: number
  /** Similarity threshold (0-1) above which near-duplicate memories merge & reinforce. */
  nearDuplicateThreshold: number
  /** Retention period in days for soft-deleted recycle bin entries before physical purge. */
  recycleBinRetentionDays: number
  /** Background maintenance interval in milliseconds (0 disables timer). */
  maintenanceIntervalMs: number
}

export interface DistillConfig {
  /** Enable asynchronous turn capture & distillation. */
  enabled: boolean
  /** Enable Stage-B background LLM distillation when ctx.llm or custom adapter is available. */
  useLlm: boolean
  /** Minimum user text length to consider for distillation. */
  minTurnChars: number
  /** Maximum concurrent/queued background distillation tasks. */
  maxPendingTasks: number
}

export interface PrivacyConfig {
  /** 'redact' replaces detected secrets with [REDACTED:<RULE>]; 'reject' blocks persistence outright. */
  mode: 'redact' | 'reject'
  /** Minimum Shannon entropy (bits/char) for generic secret key=value assignments. */
  entropyThreshold: number
  /** Additional user-supplied RegExp source patterns to treat as secrets. */
  customPatterns: string[]
}

export interface EmbeddingConfig {
  /** 'local-hash' (zero-dep bilingual feature hashing) or 'openai-compatible' HTTP API. */
  provider: 'local-hash' | 'openai-compatible'
  /** Vector dimensionality for local-hash embedder. */
  dimensions: number
  /** Endpoint URL when provider is 'openai-compatible'. */
  endpoint?: string
  /** Environment variable holding the API key for 'openai-compatible'. */
  apiKeyEnv?: string
  /** Embedding model name when provider is 'openai-compatible'. */
  model?: string
}

export interface SmartEngineConfig {
  /** Initial compute gear: 'fast' (zero-token local) or 'smart' (hybrid local + bounded AI). */
  defaultMode: 'fast' | 'smart'
  /** Hard ceiling for total tokens (input + output) per single background smart call. */
  maxCallTokens: number
  /** Minimum cooldown interval in milliseconds between background smart LLM calls. */
  cooldownMs: number
  /** Timeout in milliseconds before seamlessly falling back to local fast mode. */
  timeoutMs: number
}

export interface WebUiConfig {
  /** Enable built-in visual memory management UI (mounted on DSH webServer by default). */
  enabled: boolean
  /** Start a separate standalone HTTP server on host:port when true (default false inside DSH). */
  standalone: boolean
  /** Bind address for standalone mode; defaults to '127.0.0.1' for strict local-only security. */
  host: string
  /** Listen port for standalone mode; defaults to 7999 (set 0 for OS-assigned ephemeral port). */
  port: number
}

export interface Config {
  /** Path to SQLite database file, or ':memory:'. Defaults to $DSH_HOME/data/memory-cortex/memories.sqlite. */
  dbPath?: string
  /** Isolation profile name (e.g. 'default', 'work', 'personal'). */
  profile: string
  /** Explicit workspace directory override; defaults to session cwd or process.cwd(). */
  workspaceRoot?: string
  budgets: BudgetConfig
  retrieval: RetrievalConfig
  metabolism: MetabolismConfig
  distill: DistillConfig
  privacy: PrivacyConfig
  embedding: EmbeddingConfig
  smart: SmartEngineConfig
  webUi: WebUiConfig
}

export const Config: Schema<Config> = Schema.object({
  dbPath: Schema.string().description('SQLite database path or :memory:'),
  profile: Schema.string().default('default').description('Memory profile isolation namespace'),
  workspaceRoot: Schema.string().description('Optional explicit workspace root path'),
  budgets: Schema.object({
    pinnedTokens: Schema.number().min(32).default(400),
    workingTokens: Schema.number().min(32).default(600),
    recallTokens: Schema.number().min(32).default(500),
    maxRecallItems: Schema.number().min(1).max(32).default(6),
  }).default({
    pinnedTokens: 400,
    workingTokens: 600,
    recallTokens: 500,
    maxRecallItems: 6,
  }),
  retrieval: Schema.object({
    rrfK: Schema.number().min(1).default(60),
    lexicalWeight: Schema.number().min(0).default(1.0),
    trigramWeight: Schema.number().min(0).default(1.1),
    cjkGramWeight: Schema.number().min(0).default(1.05),
    semanticWeight: Schema.number().min(0).default(0.45),
    workspaceBoost: Schema.number().min(1).default(1.25),
    minRecallConfidence: Schema.number().min(0).max(1).default(0.25),
    dedupCooldownTurns: Schema.number().min(0).default(4),
  }).default({
    rrfK: 60,
    lexicalWeight: 1.0,
    trigramWeight: 1.1,
    cjkGramWeight: 1.05,
    semanticWeight: 0.45,
    workspaceBoost: 1.25,
    minRecallConfidence: 0.25,
    dedupCooldownTurns: 4,
  }),
  metabolism: Schema.object({
    workingHalfLifeDays: Schema.number().min(1).default(45),
    episodicHalfLifeDays: Schema.number().min(1).default(90),
    minConfidence: Schema.number().min(0.01).max(1).default(0.1),
    autoArchiveThreshold: Schema.number().min(0).max(1).default(0.15),
    nearDuplicateThreshold: Schema.number().min(0.5).max(1).default(0.78),
    recycleBinRetentionDays: Schema.number().min(1).default(30),
    maintenanceIntervalMs: Schema.number().min(0).default(3600000),
  }).default({
    workingHalfLifeDays: 45,
    episodicHalfLifeDays: 90,
    minConfidence: 0.1,
    autoArchiveThreshold: 0.15,
    nearDuplicateThreshold: 0.78,
    recycleBinRetentionDays: 30,
    maintenanceIntervalMs: 3600000,
  }),
  distill: Schema.object({
    enabled: Schema.boolean().default(true),
    useLlm: Schema.boolean().default(false),
    minTurnChars: Schema.number().min(1).default(24),
    maxPendingTasks: Schema.number().min(1).max(64).default(8),
  }).default({
    enabled: true,
    useLlm: false,
    minTurnChars: 24,
    maxPendingTasks: 8,
  }),
  privacy: Schema.object({
    mode: Schema.union(['redact', 'reject']).default('redact'),
    entropyThreshold: Schema.number().min(1).max(8).default(3.6),
    customPatterns: Schema.array(Schema.string()).default([]),
  }).default({
    mode: 'redact',
    entropyThreshold: 3.6,
    customPatterns: [],
  }),
  embedding: Schema.object({
    provider: Schema.union(['local-hash', 'openai-compatible']).default('local-hash'),
    dimensions: Schema.number().min(32).max(2048).default(256),
    endpoint: Schema.string(),
    apiKeyEnv: Schema.string(),
    model: Schema.string(),
  }).default({
    provider: 'local-hash',
    dimensions: 256,
  }),
  smart: Schema.object({
    defaultMode: Schema.union(['fast', 'smart']).default('fast'),
    maxCallTokens: Schema.number().min(200).max(1200).default(800),
    cooldownMs: Schema.number().min(0).default(15000),
    timeoutMs: Schema.number().min(200).max(30000).default(4500),
  }).default({
    defaultMode: 'fast',
    maxCallTokens: 800,
    cooldownMs: 15000,
    timeoutMs: 4500,
  }),
  webUi: Schema.object({
    enabled: Schema.boolean().default(true),
    standalone: Schema.boolean().default(false),
    host: Schema.string().default('127.0.0.1'),
    port: Schema.number().min(0).max(65535).default(7999),
  }).default({
    enabled: true,
    standalone: false,
    host: '127.0.0.1',
    port: 7999,
  }),
})

/** Resolve default SQLite path following DSH XDG category layout ($DSH_HOME/data/memory-cortex). */
export function resolveDefaultDbPath(configured?: string): string {
  if (configured && configured.trim().length > 0) {
    const trimmed = configured.trim()
    if (trimmed === ':memory:') return ':memory:'
    if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
      return resolve(homedir(), trimmed.slice(2))
    }
    return resolve(trimmed)
  }
  const dshHomeEnv = process.env['DSH_HOME']?.trim()
  const dshHome = dshHomeEnv && dshHomeEnv.length > 0 ? resolve(dshHomeEnv) : join(homedir(), '.dsh')
  return join(dshHome, 'data', 'memory-cortex', 'memories.sqlite')
}

/** Deterministically derive a canonical workspace ID from a directory path. */
export function computeWorkspaceId(cwd?: string): string {
  const target = cwd && cwd.trim().length > 0 ? cwd.trim() : process.cwd()
  const normalized = resolve(target).replace(/\\/g, '/').toLowerCase()
  const digest = createHash('sha256').update(normalized).digest('hex').slice(0, 12)
  return `ws_${digest}`
}

function parseOriginUrlFromGitConfig(configPath: string): string {
  try {
    if (!existsSync(configPath)) return ''
    const raw = readFileSync(configPath, 'utf8')
    let inOrigin = false
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#') || line.startsWith(';')) continue
      if (line.startsWith('[')) {
        inOrigin = /^\[\s*remote\s+"origin"\s*\]$/i.test(line)
        continue
      }
      if (inOrigin) {
        const match = line.match(/^url\s*=\s*(.+)$/i)
        if (match && match[1]) {
          return match[1].trim().replace(/^["']|["']$/g, '')
        }
      }
    }
  } catch {
    // ignore unreadable git config
  }
  return ''
}

function locateSharedGitDir(startDir: string): string | null {
  let cursor = resolve(startDir)
  for (let depth = 0; depth < 32; depth += 1) {
    const dotGit = join(cursor, '.git')
    try {
      if (existsSync(dotGit)) {
        const st = statSync(dotGit)
        if (st.isDirectory()) {
          return dotGit
        }
        if (st.isFile()) {
          const text = readFileSync(dotGit, 'utf8')
          const m = text.match(/^\s*gitdir:\s*(.+)$/im)
          if (m && m[1]) {
            const worktreeGitDir = resolve(cursor, m[1].trim())
            const commonDirFile = join(worktreeGitDir, 'commondir')
            if (existsSync(commonDirFile)) {
              const relCommon = readFileSync(commonDirFile, 'utf8').trim()
              if (relCommon) return resolve(worktreeGitDir, relCommon)
            }
            return worktreeGitDir
          }
        }
      }
    } catch {
      // ignore permission/stat errors and continue upward
    }
    const parent = dirname(cursor)
    if (parent === cursor) break
    cursor = parent
  }
  return null
}

/** Stable repository key shared by linked Git worktrees; pure node:fs with zero subprocesses. */
export function computeProjectMemoryKey(cwd?: string): string {
  const target = cwd && cwd.trim() ? resolve(cwd.trim()) : process.cwd()
  const canonicalize = (p: string): string => {
    const abs = resolve(p)
    try {
      if (existsSync(abs)) {
        return (typeof realpathSync.native === 'function' ? realpathSync.native(abs) : realpathSync(abs))
          .replace(/\\/g, '/')
          .toLowerCase()
      }
    } catch {
      // fall through
    }
    return abs.replace(/\\/g, '/').toLowerCase()
  }

  const commonGitDir = locateSharedGitDir(target)
  const remote = commonGitDir ? parseOriginUrlFromGitConfig(join(commonGitDir, 'config')) : ''
  const normalizedRemote = remote
    .replace(/^git@([^:]+):/, 'https://$1/')
    .replace(/^ssh:\/\//, 'https://')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
    .toLowerCase()

  const identity = normalizedRemote || (commonGitDir ? canonicalize(commonGitDir) : canonicalize(target))
  return `project_${createHash('sha256').update(identity).digest('hex').slice(0, 16)}`
}

export type PartialConfig = {
  dbPath?: string
  profile?: string
  workspaceRoot?: string
  budgets?: Partial<BudgetConfig>
  retrieval?: Partial<RetrievalConfig>
  metabolism?: Partial<MetabolismConfig>
  distill?: Partial<DistillConfig>
  privacy?: Partial<PrivacyConfig>
  embedding?: Partial<EmbeddingConfig>
  smart?: Partial<SmartEngineConfig>
  webUi?: Partial<WebUiConfig>
}

/** Validate and resolve partial user config into a complete Config object using Schemastery. */
export function resolveConfig(raw?: PartialConfig): Config {
  return Config((raw ?? {}) as Config)
}
