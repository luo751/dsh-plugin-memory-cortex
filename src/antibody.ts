import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PrivacyGuard } from './privacy.js'
import type { UiLanguage } from './types.js'

const BIDI_AND_CONTROL_RE = /[\u0000-\u001F\u007F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]+/g
const ANSI_ESCAPE_RE = /\x1B\[[0-9;?]*[ -/]*[@-~]/g

/**
 * Strip newlines, ASCII control characters, and Unicode Bidi directional overrides
 * so injected memories / reflex cues cannot forge multi-line prompts or spoof text.
 */
export function sanitizeControlAndBidi(text: string): string {
  return String(text || '')
    .replace(ANSI_ESCAPE_RE, '')
    .replace(BIDI_AND_CONTROL_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Normalize an error output or stack trace into a stable frame signature:
 * strips ANSI escapes, ISO/Unix timestamps, durations, UUIDs, hex addresses,
 * PIDs, Windows/Unix temp prefixes, and `:line:col` numbers while preserving
 * error types, messages, and business paths/frames.
 */
export function normalizeErrorFrame(raw: string): string {
  return String(raw || '')
    .replace(ANSI_ESCAPE_RE, '')
    .replace(/\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g, '<TS>')
    .replace(/\b1[6789]\d{8,11}\b/g, '<EPOCH>')
    .replace(/\b\d+(?:\.\d+)?\s*(?:ms|s|sec|seconds)\b/gi, '<DUR>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<UUID>')
    .replace(/\b0x[0-9a-f]{4,16}\b/gi, '<HEX>')
    .replace(/\b(?:pid|node|tid)[:=\s]+\d+\b/gi, '<PID>')
    .replace(/[A-Za-z]:\\Users\\[^\\]+\\AppData\\Local\\Temp\\[^\s'":)]+/gi, '<TMP>')
    .replace(/(?:\/private)?\/(?:tmp|var\/folders\/[^\s'":)]+)\/[^\s'":)]+/gi, '<TMP>')
    .replace(/:\d+(?::\d+)?\b/g, '')
    .replace(/\bline\s+\d+\b/gi, 'line')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function fnv1a32(str: string, seed: number): number {
  let hash = seed >>> 0
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

/**
 * Pure TypeScript 64-bit FNV-1a SimHash split into two 32-bit signed integers
 * for compact SQLite storage and instant SWAR Hamming distance comparison.
 */
export function computeErrorSimHash(raw: string): { hi: number; lo: number } | null {
  const norm = normalizeErrorFrame(raw)
  if (norm.length < 8) return null

  const tokens: string[] = []
  const words = norm.match(/[a-z0-9_./@-]{2,}|[\u3400-\u9FFF]{2,}/g) ?? []
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i]!
    if (w === '<ts>' || w === '<epoch>' || w === '<dur>' || w === '<uuid>' || w === '<hex>' || w === '<pid>' || w === '<tmp>') {
      continue
    }
    tokens.push(w)
    if (i + 1 < words.length) {
      tokens.push(`${w}|${words[i + 1]!}`)
    }
  }
  if (tokens.length === 0) return null

  const acc = new Int32Array(64)
  for (const tok of tokens) {
    const hHi = fnv1a32(tok, 0x811c9dc5)
    const hLo = fnv1a32(tok, 0x9e3779b9)
    for (let b = 0; b < 32; b += 1) {
      acc[b] = (acc[b] ?? 0) + (((hHi >>> b) & 1) === 1 ? 1 : -1)
      acc[32 + b] = (acc[32 + b] ?? 0) + (((hLo >>> b) & 1) === 1 ? 1 : -1)
    }
  }

  let hi = 0
  let lo = 0
  for (let b = 0; b < 32; b += 1) {
    if ((acc[b] ?? 0) >= 0) hi |= 1 << b
    if ((acc[32 + b] ?? 0) >= 0) lo |= 1 << b
  }
  return { hi: hi | 0, lo: lo | 0 }
}

function popcount32(x: number): number {
  let v = x >>> 0
  v = v - ((v >>> 1) & 0x55555555)
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333)
  return (Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24)
}

/** Branchless 64-bit Hamming distance using 32-bit SWAR popcount. */
export function hammingDistance64(hiA: number, loA: number, hiB: number, loB: number): number {
  return popcount32((hiA ^ hiB) >>> 0) + popcount32((loA ^ loB) >>> 0)
}

const TRANSIENT_NETWORK_TOOL_RE =
  /^(?:search_web|web_search|web_fetch|fetch_url|http_get|browser_|curl_web|read_url)/i

const SHELL_TOOL_RE = /(?:command|bash|shell|exec|terminal|powershell|pwsh|run_cmd)/i

export interface ExtractedToolContext {
  readonly commandHead?: string
  readonly filePath?: string
  readonly isTransientNetworkTool: boolean
}

/**
 * Extract lightweight sanitized command head / target file path from tool arguments
 * so pitfall triggers carry concrete context without leaking secrets or noisy web timeouts.
 */
export function extractToolContext(
  toolName: string,
  args: unknown,
  privacy?: PrivacyGuard,
): ExtractedToolContext {
  const lower = toolName.trim().toLowerCase()
  const isTransientNetworkTool = TRANSIENT_NETWORK_TOOL_RE.test(lower)
  if (!args || typeof args !== 'object') {
    return { isTransientNetworkTool }
  }
  const obj = args as Record<string, unknown>
  let commandHead: string | undefined
  let filePath: string | undefined

  if (SHELL_TOOL_RE.test(lower)) {
    const rawCmd = obj['command'] ?? obj['CommandLine'] ?? obj['cmd'] ?? obj['script']
    if (typeof rawCmd === 'string' && rawCmd.trim()) {
      const firstLine = rawCmd.trim().split(/[\r\n]/)[0]?.trim() ?? ''
      const clean = sanitizeControlAndBidi(privacy ? privacy.sanitize(firstLine, 'redact').text : firstLine)
      if (clean) commandHead = clean.slice(0, 72)
    }
  }

  const rawPath = obj['path'] ?? obj['Path'] ?? obj['filePath'] ?? obj['file_path'] ?? obj['target']
  if (typeof rawPath === 'string' && rawPath.trim()) {
    const clean = sanitizeControlAndBidi(privacy ? privacy.sanitize(rawPath.trim(), 'redact').text : rawPath.trim())
    if (clean) filePath = clean.slice(0, 96)
  }

  return { commandHead, filePath, isTransientNetworkTool }
}

interface AgentsCacheEntry {
  readonly mtimes: string
  readonly entries: string[]
}

const agentsReadCache = new Map<string, AgentsCacheEntry>()

/**
 * Read-only, mtime-cached extraction of rule/bullet lines from workspace `AGENTS.md` / `CLAUDE.md`.
 * Never creates or modifies any file in the user's repository.
 */
export function readProjectAgentsEntries(workspacePath?: string | null): string[] {
  if (!workspacePath || !workspacePath.trim()) return []
  const root = workspacePath.trim()
  const files = ['AGENTS.md', 'CLAUDE.md'].map(f => join(root, f))
  const mtimeParts: string[] = []
  const existing: string[] = []
  for (const fp of files) {
    try {
      if (existsSync(fp)) {
        const st = statSync(fp)
        if (st.isFile() && st.size <= 512_000) {
          mtimeParts.push(`${fp}:${st.mtimeMs}:${st.size}`)
          existing.push(fp)
        }
      }
    } catch {
      // ignore unreadable files
    }
  }
  if (existing.length === 0) return []

  const sig = mtimeParts.join('|')
  const cached = agentsReadCache.get(root)
  if (cached && cached.mtimes === sig) return cached.entries

  const entries: string[] = []
  for (const fp of existing) {
    try {
      const text = readFileSync(fp, 'utf8')
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim()
        if (!line || line.startsWith('<!--')) continue
        const bullet = line.replace(/^(?:[-*+]|\d+\.)\s+/, '').trim()
        if (bullet.length >= 10 && bullet.length <= 240 && !bullet.startsWith('#')) {
          entries.push(bullet)
        }
      }
    } catch {
      // ignore
    }
  }

  if (agentsReadCache.size >= 64) {
    const oldest = agentsReadCache.keys().next().value
    if (oldest !== undefined) agentsReadCache.delete(oldest)
  }
  agentsReadCache.set(root, { mtimes: sig, entries })
  return entries
}

const AGENTS_BEGIN = '<!-- dsh-memory-cortex:begin -->'
const AGENTS_END = '<!-- dsh-memory-cortex:end -->'

/**
 * Idempotently sync confirmed workspace rules & proven pitfalls into `<workspace>/AGENTS.md`
 * inside explicit marker comments, preserving 100% of manual content outside the block.
 */
export function syncProjectAgentsFile(
  workspacePath: string,
  bullets: readonly string[],
  lang: UiLanguage,
  privacy: PrivacyGuard,
): { filePath: string; writtenCount: number } {
  const filePath = join(workspacePath, 'AGENTS.md')
  const cleanBullets = bullets
    .map(b => sanitizeControlAndBidi(privacy.sanitizeForEgress(b).text))
    .filter(b => b.length >= 4)
    .slice(0, 30)

  const heading = lang === 'en' ? '## Synced Project Rules & Pitfalls' : '## 同步的项目核心规则与避坑经验'
  const emptyLine = lang === 'en' ? '- (No confirmed project rules yet.)' : '- （暂无已确认的项目规则。）'
  const bodyLines = cleanBullets.length > 0 ? cleanBullets.map(b => `- ${b}`) : [emptyLine]
  const managedBlock = [AGENTS_BEGIN, heading, '', ...bodyLines, AGENTS_END].join('\n')

  let existing = ''
  if (existsSync(filePath)) {
    existing = readFileSync(filePath, 'utf8')
  }

  let nextContent: string
  const startIdx = existing.indexOf(AGENTS_BEGIN)
  const endIdx = existing.indexOf(AGENTS_END)
  if (startIdx >= 0 && endIdx > startIdx) {
    const before = existing.slice(0, startIdx)
    const after = existing.slice(endIdx + AGENTS_END.length)
    nextContent = `${before}${managedBlock}${after}`
  } else if (existing.trim().length > 0) {
    nextContent = `${existing.replace(/\s+$/, '')}\n\n${managedBlock}\n`
  } else {
    nextContent = `# AGENTS.md\n\n${managedBlock}\n`
  }

  writeFileSync(filePath, nextContent, 'utf8')
  agentsReadCache.delete(workspacePath)
  return { filePath, writtenCount: cleanBullets.length }
}
