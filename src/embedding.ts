import type { EmbeddingConfig } from './config.js'
import type { PrivacyGuard } from './privacy.js'
import { extractAsciiTokens, isCjkStopBigram, isCjkStopChar } from './tokenizer.js'

/** Pluggable semantic embedding interface. */
export interface EmbeddingProvider {
  readonly dimensions: number
  embed(text: string, signal?: AbortSignal): Promise<Float32Array>
  embedStrict?(text: string, signal?: AbortSignal): Promise<Float32Array>
  embedSync?(text: string): Float32Array
}

/**
 * Bilingual software-engineering synonym clusters enabling cross-language
 * (English <-> Chinese) semantic recall with zero external model downloads.
 */
const BILINGUAL_CONCEPT_CLUSTERS: readonly (readonly string[])[] = [
  ['auth', 'authentication', 'authorize', 'authorization', 'jwt', 'oauth', 'token', 'login', 'session', '鉴权', '认证', '授权', '登录', '权限', '令牌'],
  ['database', 'db', 'sql', 'sqlite', 'postgres', 'postgresql', 'mysql', 'mariadb', 'mongo', 'mongodb', '数据库', '落库', '持久层', '关系库'],
  ['cache', 'redis', 'memcached', 'lru', 'kv', 'ttl', '缓存', '命中率', '预热', '前缀缓存'],
  ['deadlock', 'lock', 'mutex', 'race', 'concurrency', 'transaction', 'wal', 'busy', '死锁', '锁冲突', '并发', '竞态', '事务', '读写锁'],
  ['timeout', 'retry', 'backoff', 'circuit', 'latency', 'slow', '超时', '重试', '退避', '熔断', '延迟', '慢查询'],
  ['memory', 'oom', 'leak', 'heap', 'gc', 'buffer', '内存', '内存泄漏', '内存溢出', '垃圾回收'],
  ['error', 'exception', 'crash', 'panic', 'bug', 'fix', 'rootcause', 'pitfall', '报错', '异常', '崩溃', '踩坑', '根因', '修复'],
  ['deploy', 'deployment', 'docker', 'container', 'k8s', 'kubernetes', 'ci', 'cd', 'pipeline', '部署', '容器', '流水线', '发布'],
  ['test', 'testing', 'unit', 'integration', 'e2e', 'mock', 'vitest', 'jest', 'pytest', '测试', '单元测试', '集成测试', '回归'],
  ['security', 'secret', 'password', 'credential', 'encrypt', 'privacy', 'dlp', 'redact', '安全', '密钥', '密码', '脱敏', '隐私', '私钥'],
  ['api', 'http', 'https', 'rest', 'grpc', 'graphql', 'webhook', 'endpoint', 'gateway', '接口', '网关', '请求', '路由'],
  ['frontend', 'ui', 'react', 'vue', 'css', 'dom', 'render', 'component', '前端', '界面', '组件', '渲染'],
  ['backend', 'server', 'service', 'worker', 'queue', 'async', 'scheduler', '后端', '服务', '异步', '队列', '调度'],
  ['build', 'compile', 'bundle', 'tsc', 'typescript', 'webpack', 'vite', 'npm', 'pnpm', '构建', '编译', '打包', '依赖'],
  ['git', 'branch', 'merge', 'rebase', 'commit', 'pr', 'worktree', '分支', '合并', '提交', '仓库'],
  ['migration', 'schema', 'table', 'column', 'index', 'fts', 'fts5', '迁移', '表结构', '索引', '全文检索'],
  ['config', 'configuration', 'env', 'dotenv', 'yaml', 'json', 'profile', '配置', '环境变量', '参数'],
  ['log', 'logging', 'trace', 'otel', 'metric', 'monitor', 'alert', '日志', '链路', '监控', '告警'],
  ['plugin', 'cordis', 'harness', 'dsh', 'hook', 'lifecycle', 'dispose', 'hmr', '插件', '钩子', '生命周期', '卸载', '热重载'],
  ['prompt', 'context', 'token', 'budget', 'truncate', 'distill', 'summary', '提示词', '上下文', '预算', '截断', '蒸馏', '摘要'],
  ['file', 'fs', 'path', 'sandbox', 'permission', 'directory', '文件', '路径', '沙箱', '目录'],
  ['payment', 'money', 'currency', 'cent', 'decimal', 'billing', '金额', '支付', '精度', '整数分', '计费'],
  ['search', 'query', 'recall', 'rank', 'rrf', 'vector', 'embedding', 'bm25', '检索', '查询', '召回', '排序', '向量', '语义'],
  ['todo', 'task', 'roadmap', 'plan', 'milestone', '待办', '任务', '计划', '里程碑'],
  ['rule', 'constraint', 'forbidden', 'never', 'must', 'always', '规则', '约束', '禁止', '必须', '红线'],
  // Everyday personal & conversational concept clusters (0-token local self-reference recall)
  ['whoami', 'identity', 'profile', 'username', 'nickname', 'addressing', 'name', '我是谁', '我叫什么', '我叫', '名字', '姓名', '用户姓名', '称呼', '叫我', '怎么称呼', '你记得我吗', '记得我', '认识我', '关于我', '个人信息', '个人资料', '自我介绍', '我的信息', '我是', '本人'],
  ['student', 'class', 'dorm', 'dormitory', 'roommate', 'school', 'university', 'college', 'major', 'course', 'homework', 'exam', '学号', '班级', '几班', '哪班', '宿舍', '寝室', '舍友', '室友', '学校', '大学', '学院', '专业', '年级', '同学', '课程', '作业', '考试'],
  ['job', 'career', 'company', 'team', 'colleague', 'role', 'office', '职业', '工作', '公司', '岗位', '职位', '部门', '同事', '团队'],
  ['preference', 'habit', 'favorite', 'style', 'tone', '偏好', '习惯', '喜欢', '讨厌', '风格', '语气', '要求'],
  ['family', 'parent', 'friend', 'partner', 'contact', '家人', '父母', '爸妈', '朋友', '同学', '对象', '联系人'],
  ['city', 'hometown', 'location', 'address', 'timezone', '住在', '城市', '老家', '家乡', '地址', '哪里人', '时区'],
]

const IDENTITY_CLUSTER_IDX = BILINGUAL_CONCEPT_CLUSTERS.length - 6
const CAMPUS_CLUSTER_IDX = BILINGUAL_CONCEPT_CLUSTERS.length - 5

const PHRASE_CONCEPT_CLUSTERS: ReadonlyArray<readonly [string, number]> = [
  ['who am i', IDENTITY_CLUSTER_IDX],
  ['what is my name', IDENTITY_CLUSTER_IDX],
  ['my name', IDENTITY_CLUSTER_IDX],
  ['call me', IDENTITY_CLUSTER_IDX],
  ['address me', IDENTITY_CLUSTER_IDX],
  ['remember me', IDENTITY_CLUSTER_IDX],
  ['about me', IDENTITY_CLUSTER_IDX],
  ['who i am', IDENTITY_CLUSTER_IDX],
  ['student id', CAMPUS_CLUSTER_IDX],
  ['my class', CAMPUS_CLUSTER_IDX],
  ['my dorm', CAMPUS_CLUSTER_IDX],
  ['my roommate', CAMPUS_CLUSTER_IDX],
]

const TERM_TO_CLUSTERS = new Map<string, number[]>()
for (let cid = 0; cid < BILINGUAL_CONCEPT_CLUSTERS.length; cid += 1) {
  for (const term of BILINGUAL_CONCEPT_CLUSTERS[cid]!) {
    const existing = TERM_TO_CLUSTERS.get(term)
    if (existing) existing.push(cid)
    else TERM_TO_CLUSTERS.set(term, [cid])
  }
}

const CJK_TERM_CLUSTERS: ReadonlyArray<readonly [string, readonly number[]]> = [
  ...TERM_TO_CLUSTERS.entries(),
].filter(([term]) => /[\u3400-\u9FFF]/.test(term))

/** Deterministic 32-bit FNV-1a hash with seed. */
function fnv1a(str: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

/**
 * Zero-dependency bilingual feature-hashing embedder.
 * Combines ASCII tokens, CJK bigrams, and bilingual engineering concept clusters
 * into an L2-normalized Float32Array in <0.3ms.
 */
export class LocalFeatureEmbedder implements EmbeddingProvider {
  readonly dimensions: number

  constructor(dimensions = 256) {
    this.dimensions = dimensions
  }

  embedSync(text: string): Float32Array {
    const vec = new Float32Array(this.dimensions)
    if (!text) return vec

    const addFeature = (feature: string, weight: number): void => {
      const h1 = fnv1a(feature, 0x811c9dc5)
      const h2 = fnv1a(feature, 0x9e3779b9)
      const idx = h1 % this.dimensions
      const sign = (h2 & 1) === 0 ? 1 : -1
      vec[idx] = (vec[idx] ?? 0) + sign * weight
    }

    const lower = text.toLowerCase()
    const matchedClusters = new Set<number>()

    // 1. ASCII tokens + concept cluster lookup
    for (const token of extractAsciiTokens(lower)) {
      addFeature(`w:${token}`, 1.0)
      const clusters = TERM_TO_CLUSTERS.get(token)
      if (clusters) {
        for (const cid of clusters) matchedClusters.add(cid)
      }
    }

    // 2. CJK bigrams + unigrams (excluding pure functional stopwords) + concept cluster substring matching
    const cjkRuns = text.match(/[\u3400-\u9FFF\uF900-\uFAFF]+/g) ?? []
    for (const run of cjkRuns) {
      const chars = Array.from(run)
      for (let i = 0; i < chars.length; i += 1) {
        const ch = chars[i]!
        if (!isCjkStopChar(ch)) {
          addFeature(`c1:${ch}`, 0.35)
        }
        if (i + 1 < chars.length) {
          const bg = ch + chars[i + 1]!
          if (!isCjkStopBigram(bg)) {
            addFeature(`c2:${bg}`, 1.1)
          }
        }
      }
      for (let t = 0; t < CJK_TERM_CLUSTERS.length; t += 1) {
        const [term, clusters] = CJK_TERM_CLUSTERS[t]!
        if (run.includes(term)) {
          for (const cid of clusters) matchedClusters.add(cid)
        }
      }
    }

    // 2b. Multi-word English conversational phrase matching
    for (let p = 0; p < PHRASE_CONCEPT_CLUSTERS.length; p += 1) {
      const [phrase, cid] = PHRASE_CONCEPT_CLUSTERS[p]!
      if (lower.includes(phrase)) {
        matchedClusters.add(cid)
      }
    }

    // 3. Length-balanced bilingual concept cluster projection (strong cross-language & self-reference bridge)
    if (matchedClusters.size > 0) {
      let lexNormSq = 0
      for (let i = 0; i < vec.length; i += 1) {
        const v = vec[i]!
        lexNormSq += v * v
      }
      const conceptScale = Math.max(1, Math.sqrt(lexNormSq / 10))
      for (const cid of matchedClusters) {
        addFeature(`concept:${cid}:a`, 2.2 * conceptScale)
        addFeature(`concept:${cid}:b`, 1.6 * conceptScale)
      }
    }

    // L2 normalize
    let normSq = 0
    for (let i = 0; i < vec.length; i += 1) {
      const v = vec[i]!
      normSq += v * v
    }
    if (normSq > 0) {
      const invNorm = 1 / Math.sqrt(normSq)
      for (let i = 0; i < vec.length; i += 1) {
        vec[i] = vec[i]! * invNorm
      }
    }
    return vec
  }

  async embed(text: string): Promise<Float32Array> {
    return this.embedSync(text)
  }
}

/**
 * Optional OpenAI-compatible HTTP Embedding provider (supports DeepSeek, OpenAI,
 * SiliconFlow bge-m3, local Ollama /v1/embeddings) with automatic local fallback on failure.
 */
export class OpenAICompatibleEmbedder implements EmbeddingProvider {
  readonly dimensions: number
  private readonly endpoint: string
  private readonly apiKeyEnv?: string
  private readonly model: string
  private readonly fallback: LocalFeatureEmbedder
  private readonly privacy?: PrivacyGuard

  constructor(config: EmbeddingConfig, privacy?: PrivacyGuard) {
    this.dimensions = config.dimensions
    this.endpoint = config.endpoint ?? 'http://127.0.0.1:11434/v1/embeddings'
    this.apiKeyEnv = config.apiKeyEnv
    this.model = config.model ?? 'bge-m3'
    this.fallback = new LocalFeatureEmbedder(config.dimensions)
    this.privacy = privacy
  }

  async embedStrict(text: string, signal?: AbortSignal): Promise<Float32Array> {
    let outboundText = text
    if (this.privacy) {
      const sanitized = this.privacy.sanitizeForEgress(text)
      if (this.privacy.getPolicy().mode === 'reject' && sanitized.totalRedactions > 0) {
        throw new Error('Remote embedding blocked by strict privacy policy')
      }
      outboundText = sanitized.text
    }
    const apiKey = this.apiKeyEnv ? process.env[this.apiKeyEnv] : undefined
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`
    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: this.model, input: outboundText }),
      signal,
    })
    if (!res.ok) {
      throw new Error(`Remote embedding HTTP ${res.status}`)
    }
    const data = (await res.json()) as { data?: Array<{ embedding?: number[] }> }
    const raw = data.data?.[0]?.embedding
    if (!Array.isArray(raw) || raw.length === 0) {
      throw new Error('Remote embedding returned empty vector')
    }
    const vec = new Float32Array(raw)
    let normSq = 0
    for (let i = 0; i < vec.length; i += 1) normSq += vec[i]! * vec[i]!
    if (normSq > 0) {
      const inv = 1 / Math.sqrt(normSq)
      for (let i = 0; i < vec.length; i += 1) vec[i] = vec[i]! * inv
    }
    return vec
  }

  async embed(text: string, signal?: AbortSignal): Promise<Float32Array> {
    let fallbackText = text
    if (this.privacy) {
      fallbackText = this.privacy.sanitizeForEgress(text).text
    }
    try {
      return await this.embedStrict(text, signal)
    } catch {
      return this.fallback.embedSync(fallbackText)
    }
  }
}

export function createEmbeddingProvider(config: EmbeddingConfig, privacy?: PrivacyGuard): EmbeddingProvider {
  if (config.provider === 'openai-compatible' && config.endpoint) {
    return new OpenAICompatibleEmbedder(config, privacy)
  }
  return new LocalFeatureEmbedder(config.dimensions)
}

export function serializeEmbedding(vec: Float32Array): Uint8Array {
  return new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength)
}

export function deserializeEmbedding(blob: Uint8Array | null | undefined): Float32Array | null {
  if (!blob || blob.byteLength === 0 || blob.byteLength % 4 !== 0) return null
  if (blob.byteOffset % 4 === 0) {
    return new Float32Array(blob.buffer, blob.byteOffset, blob.byteLength / 4)
  }
  const copy = new Uint8Array(blob.byteLength)
  copy.set(blob)
  return new Float32Array(copy.buffer)
}

export function cosineSimilarity(a: Float32Array | null, b: Float32Array | null): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0
  let dot = 0
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i]! * b[i]!
  }
  return Math.max(-1, Math.min(1, dot))
}
