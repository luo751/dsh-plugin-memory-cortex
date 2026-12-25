import type { PrivacyConfig } from './config.js'
import type { RedactionFinding } from './types.js'

/** Thrown when PrivacyGuard runs in 'reject' mode and detects sensitive credentials. */
export class PrivacyInterceptError extends Error {
  readonly code = 'MEMORY_PRIVACY_INTERCEPTED'
  readonly findings: readonly RedactionFinding[]

  constructor(findings: readonly RedactionFinding[]) {
    const rules = findings.map(f => `${f.rule}(x${f.count})`).join(', ')
    super(`Sensitive credential detected and blocked by PrivacyGuard: ${rules}`)
    this.name = 'PrivacyInterceptError'
    this.findings = findings
  }
}

interface BuiltinRule {
  readonly name: string
  readonly regex: RegExp
  readonly mode: 'full' | 'uri-password' | 'generic-kv'
  readonly fastHint?: (s: string) => boolean
}

const PLACEHOLDER_TOKENS = new Set([
  'redacted',
  'placeholder',
  'example',
  'changeme',
  'your_api_key',
  'your_api_key_here',
  'your_password',
  'your_secret',
  'secret_here',
  'password123',
  'test_token',
  'dummy_key',
  'xxxxxxxx',
  '********',
])

const BUILTIN_RULES: readonly BuiltinRule[] = [
  {
    name: 'PEM_PRIVATE_KEY',
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    mode: 'full',
    fastHint: s => s.includes('PRIVATE KEY'),
  },
  {
    name: 'OPENAI_OR_DEEPSEEK_KEY',
    regex: /\bsk-(?:proj-|ant-api\d+-|deepseek-)?[A-Za-z0-9_-]{20,}\b/g,
    mode: 'full',
    fastHint: s => s.includes('sk-'),
  },
  {
    name: 'GITHUB_TOKEN',
    regex: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,})\b/g,
    mode: 'full',
    fastHint: s => s.includes('gh') || s.includes('github_pat_'),
  },
  {
    name: 'GITLAB_HF_NPM_TOKEN',
    regex: /\b(?:glpat-[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{20,})\b/g,
    mode: 'full',
    fastHint: s => s.includes('glpat-') || s.includes('hf_') || s.includes('npm_'),
  },
  {
    name: 'AWS_ACCESS_KEY',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    mode: 'full',
    fastHint: s => s.includes('AKIA') || s.includes('ASIA'),
  },
  {
    name: 'GOOGLE_API_KEY',
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    mode: 'full',
    fastHint: s => s.includes('AIza'),
  },
  {
    name: 'SLACK_TOKEN',
    regex: /\bxox[baprs]-[0-9A-Za-z-]{18,}\b/g,
    mode: 'full',
    fastHint: s => s.includes('xox'),
  },
  {
    name: 'JWT_TOKEN',
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    mode: 'full',
    fastHint: s => s.includes('eyJ'),
  },
  {
    name: 'CONNECTION_URI_SECRET',
    regex: /\b((?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp|amqps):\/\/[^:\s/@]+:)([^@\s]+)(@)/gi,
    mode: 'uri-password',
    fastHint: s => s.includes('://'),
  },
  {
    name: 'GENERIC_SECRET_ASSIGNMENT',
    regex: /\b([A-Za-z0-9_]*(?:password|passwd|pwd|secret|api[_-]?key|apikey|access[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key|bearer)\s*[:=]\s*)(['"]?)([^\s'",;]{8,})\2(?=(?:[\s,;)\]}]|$))(?!\s*=)/gi,
    mode: 'generic-kv',
    fastHint: s => s.includes(':') || s.includes('='),
  },
]

/** Compute Shannon entropy in bits per character. */
export function shannonEntropy(input: string): number {
  if (input.length === 0) return 0
  const counts = new Map<string, number>()
  for (const ch of input) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1)
  }
  let entropy = 0
  const len = input.length
  for (const count of counts.values()) {
    const p = count / len
    entropy -= p * Math.log2(p)
  }
  return entropy
}

function isSafePlaceholder(value: string): boolean {
  const lower = value.toLowerCase().trim()
  if (lower.startsWith('[redacted')) return true
  if (lower.startsWith('${') || lower.startsWith('process.env.')) return true
  if (PLACEHOLDER_TOKENS.has(lower)) return true
  if (/^[*xX._-]+$/.test(lower)) return true
  return false
}

function maskPreview(secret: string): string {
  if (secret.length <= 8) return '***'
  return `${secret.slice(0, 4)}...${secret.slice(-2)}`
}

export interface SanitizeResult {
  readonly text: string
  readonly findings: readonly RedactionFinding[]
  readonly totalRedactions: number
}

/**
 * Local-first DLP privacy guard protecting both storage writes and prompt injections.
 */
export class PrivacyGuard {
  private readonly config: PrivacyConfig
  private readonly customRules: readonly { name: string; regex: RegExp }[]
  private enabled = true
  private mode: 'redact' | 'reject'

  constructor(config: PrivacyConfig) {
    this.config = config
    this.mode = config.mode
    this.customRules = config.customPatterns.map((pattern, idx) => ({
      name: `CUSTOM_SECRET_${idx + 1}`,
      regex: new RegExp(pattern, 'g'),
    }))
  }

  getPolicy(): { enabled: boolean; mode: 'redact' | 'reject' } {
    return { enabled: this.enabled, mode: this.mode }
  }

  setPolicy(update: { enabled?: boolean; mode?: 'redact' | 'reject' }): { enabled: boolean; mode: 'redact' | 'reject' } {
    if (typeof update.enabled === 'boolean') this.enabled = update.enabled
    if (update.mode === 'redact' || update.mode === 'reject') this.mode = update.mode
    return this.getPolicy()
  }

  /** Inspect text without mutating it. */
  inspect(text: string): readonly RedactionFinding[] {
    return this.runScan(text).findings
  }

  /** Sanitize text according to configured policy ('redact' or 'reject'). */
  sanitize(text: string, modeOverride?: 'redact' | 'reject'): SanitizeResult {
    if (!this.enabled) {
      return { text, findings: [], totalRedactions: 0 }
    }
    const mode = modeOverride ?? this.mode
    const result = this.runScan(text)
    if (mode === 'reject' && result.totalRedactions > 0) {
      throw new PrivacyInterceptError(result.findings)
    }
    return result
  }

  /** Sanitize data leaving the process, even when local persistence protection is disabled. */
  sanitizeForEgress(text: string): SanitizeResult {
    return this.runScan(text)
  }

  private runScan(input: string): SanitizeResult {
    if (!input) {
      return { text: input, findings: [], totalRedactions: 0 }
    }

    let current = input
    const findingsMap = new Map<string, { count: number; preview: string }>()

    const record = (ruleName: string, matchedSecret: string): void => {
      const existing = findingsMap.get(ruleName)
      if (existing) {
        existing.count += 1
      } else {
        findingsMap.set(ruleName, { count: 1, preview: maskPreview(matchedSecret) })
      }
    }

    for (const rule of BUILTIN_RULES) {
      if (rule.fastHint && !rule.fastHint(current)) continue
      rule.regex.lastIndex = 0
      if (rule.mode === 'full') {
        current = current.replace(rule.regex, (match) => {
          if (isSafePlaceholder(match)) return match
          record(rule.name, match)
          return `[REDACTED:${rule.name}]`
        })
      } else if (rule.mode === 'uri-password') {
        current = current.replace(rule.regex, (full, prefix: string, secret: string, at: string) => {
          if (isSafePlaceholder(secret)) return full
          record(rule.name, secret)
          return `${prefix}[REDACTED:${rule.name}]${at}`
        })
      } else if (rule.mode === 'generic-kv') {
        current = current.replace(rule.regex, (full, prefix: string, quote: string, secret: string) => {
          if (isSafePlaceholder(secret)) return full
          const entropy = shannonEntropy(secret)
          const hasMixedClasses =
            (/[a-z]/.test(secret) && /[A-Z]/.test(secret) && /\d/.test(secret)) ||
            (/[A-Za-z]/.test(secret) && /\d/.test(secret) && /[^A-Za-z0-9]/.test(secret))
          if (entropy < this.config.entropyThreshold && !(secret.length >= 16 && hasMixedClasses)) {
            return full
          }
          record(rule.name, secret)
          return `${prefix}${quote}[REDACTED:${rule.name}]${quote}`
        })
      }
    }

    for (const custom of this.customRules) {
      custom.regex.lastIndex = 0
      current = current.replace(custom.regex, (match) => {
        if (isSafePlaceholder(match)) return match
        record(custom.name, match)
        return `[REDACTED:${custom.name}]`
      })
    }

    const findings: RedactionFinding[] = []
    let totalRedactions = 0
    for (const [rule, meta] of findingsMap.entries()) {
      findings.push({ rule, count: meta.count, preview: meta.preview })
      totalRedactions += meta.count
    }

    return { text: current, findings, totalRedactions }
  }
}
