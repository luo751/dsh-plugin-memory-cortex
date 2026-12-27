import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'node:test'
import {
  MemoryCortexService,
  OpenAICompatibleEmbedder,
  PrivacyGuard,
  resolveConfig,
} from '../src/index.js'
import type { DistillLlmAdapter } from '../src/types.js'
import { MemoryWebUiServer } from '../src/webui.js'

describe('v1.18.0 Egress Privacy Guard & Workspace-Scoped JSON Export', () => {
  it('tracks provenance, keeps inferred memories unconfirmed, and exposes read-only history references', async () => {
    const svc = new MemoryCortexService(resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }))
    try {
      const inferred = await svc.save({
        title: '自动推断偏好',
        content: '用户可能偏好简短回答',
        category: 'preference',
        topicKey: 'preference:reply-style',
        sourceKind: 'inferred',
        confirmed: false,
      })
      assert.equal(inferred.record.sourceKind, 'inferred')
      assert.equal(inferred.record.confirmed, false)
      assert.equal(inferred.record.lastValidatedAt, null)

      const confirmed = await svc.save({
        title: '回答风格',
        content: '回答请简短直接',
        category: 'preference',
        topicKey: 'preference:reply-style',
        sourceKind: 'user_confirmed',
        confirmed: true,
      })
      assert.equal(confirmed.record.confirmed, true)
      assert.equal(confirmed.record.supersedesId, inferred.record.id)

      svc.registerSession({ sessionId: 'history-1', workspaceId: svc.workspaceId, title: '旧会话' })
      svc.updateSessionSummary('history-1', '讨论了发布流程', svc.workspaceId)
      const refs = svc.listHistoricalReferences({ workspaceId: svc.workspaceId, now: Date.now(), maxAgeDays: 1 })
      assert.equal(refs.length, 1)
      assert.equal(refs[0]!.kind, 'history_reference')
      assert.equal(refs[0]!.sessionId, 'history-1')

      const audit = svc.listMemoryAudit()
      assert.equal(audit.length, 1)
      assert.equal(audit[0]!.sourceKind, 'user_confirmed')
      assert.equal(audit[0]!.confirmed, true)
    } finally {
      await svc.dispose()
    }
  })

  it('uses one resolved correction source for confirmation and scope migration policy', async () => {
    const svc = new MemoryCortexService(resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }))
    try {
      const item = await svc.save({ title: '作用域迁移测试', content: '原本属于当前 workspace。', scope: 'workspace' })
      const moved = await svc.correct({
        targetId: item.record.id,
        newContent: '用户确认后迁移到全局。',
        newScope: 'global',
        reason: '人工确认迁移',
      })
      assert.equal(moved.record.scope, 'global')
      assert.equal(moved.record.sourceKind, 'user_confirmed')
      assert.equal(moved.record.confirmed, true)
    } finally {
      await svc.dispose()
    }
  })

  it('aggregates deferred turns before persisting and keeps explicit distillation immediate', async () => {
    const svc = new MemoryCortexService(resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }))
    try {
      const base = { sessionId: 'aggregate-session', workspaceId: svc.workspaceId, profile: svc.profile, deferPersistence: true }
      const first = await svc.distillTurn({ ...base, userText: '最终决定：项目使用 pnpm 安装依赖。' })
      const second = await svc.distillTurn({ ...base, userText: '最终决定：项目使用 pnpm 安装依赖并锁定版本。' })
      assert.equal(first.reason, 'deferred-turn-aggregation')
      assert.equal(second.reason, 'deferred-turn-aggregation')
      assert.equal(svc.list({ status: 'active', category: 'decision' }).length, 0)

      const third = await svc.distillTurn({ ...base, userText: '最终决定：项目使用 pnpm 安装依赖，锁定版本并提交 lockfile。' })
      assert.equal(third.skipped, false)
      assert.ok(svc.list({ status: 'active', category: 'decision' }).length >= 1)

      const immediate = new MemoryCortexService(resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }))
      try {
        const result = await immediate.distillTurn({ sessionId: 'immediate', workspaceId: immediate.workspaceId, profile: immediate.profile, userText: '最终决定：测试项目默认使用 pnpm 安装依赖。' })
        assert.equal(result.skipped, false)
      } finally {
        await immediate.dispose()
      }
    } finally {
      await svc.dispose()
    }
  })

  it('sanitizes outbound Smart-mode LLM prompts in redact mode and blocks them outright in reject mode', async () => {
    const capturedPrompts: string[] = []
    const spyLlm: DistillLlmAdapter = {
      async completeJson(_sys, userPrompt) {
        capturedPrompts.push(userPrompt)
        return '[]'
      },
    }

    const svc = new MemoryCortexService(
      resolveConfig({
        dbPath: ':memory:',
        metabolism: { maintenanceIntervalMs: 0 },
        smart: { defaultMode: 'smart', maxCallTokens: 800, cooldownMs: 0, timeoutMs: 2000 },
        privacy: { mode: 'redact', entropyThreshold: 3.6, customPatterns: [] },
      }),
      spyLlm,
    )

    try {
      const apiKey = 'sk-deepseek-9f8e7d6c5b4a3210fedcba9876543210'
      const ghToken = 'ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'
      const dbUri = 'postgres://admin:SuperSecretPass99@db.internal:5432/prod'

      // 1. Redact mode: outbound prompt must replace all raw secrets with [REDACTED:...]
      await svc.distillTurn({
        sessionId: 's-egress-redact',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: `请记住部署配置：key=${apiKey}, token=${ghToken}, db=${dbUri}`,
        assistantText: '好的，我已收到配置。',
      })
      assert.ok(capturedPrompts.length >= 1, 'Expected outbound LLM call in redact mode')
      const joined = capturedPrompts.join('\n')
      assert.ok(!joined.includes(apiKey), 'Raw DeepSeek API key must never leave to remote LLM')
      assert.ok(!joined.includes(ghToken), 'Raw GitHub token must never leave to remote LLM')
      assert.ok(!joined.includes('SuperSecretPass99'), 'Raw DB password must never leave to remote LLM')
      assert.ok(joined.includes('[REDACTED:'), 'Redacted placeholders should be sent instead')

      // 2. Reject mode: outbound remote LLM call must be completely blocked when secrets are detected
      capturedPrompts.length = 0
      svc.setPrivacyPolicy({ mode: 'reject' })
      await svc.distillTurn({
        sessionId: 's-egress-reject',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: `部署密钥是 ${apiKey}，请帮我记住这个地址配置。`,
        assistantText: '已收到。',
      })
      assert.equal(capturedPrompts.length, 0, 'Reject mode must block outbound remote LLM calls containing secrets')

      // Also verify Smart-mode recall fallback blocks outbound query containing secrets in reject mode
      await svc.save({
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        title: '无关条目',
        content: '这是一条用于触发兜底路径的记录。',
      })
      await svc.drainBackgroundTasks()
      capturedPrompts.length = 0
      await svc.buildRecallReminder({
        sessionId: 's-egress-recall',
        workspaceId: svc.workspaceId,
        query: `查询密钥 ${ghToken} 的用途`,
        turn: 1,
      })
      assert.equal(capturedPrompts.length, 0, 'Reject mode must block outbound LLM recall fallback containing secrets')
    } finally {
      await svc.dispose()
    }
  })

  it('sanitizes outbound HTTP requests in OpenAICompatibleEmbedder and blocks them in reject mode', async () => {
    const receivedInputs: string[] = []
    const stubServer = createServer(async (req, res) => {
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { input: string }
      receivedInputs.push(body.input)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data: [{ embedding: [0.6, 0.8, 0, 0] }] }))
    })
    await new Promise<void>(resolve => stubServer.listen(0, '127.0.0.1', () => resolve()))
    const addr = stubServer.address() as AddressInfo

    try {
      const guard = new PrivacyGuard({ mode: 'redact', entropyThreshold: 3.6, customPatterns: [] })
      const embedder = new OpenAICompatibleEmbedder(
        {
          provider: 'openai-compatible',
          dimensions: 4,
          endpoint: `http://127.0.0.1:${addr.port}/v1/embeddings`,
          model: 'test-embed',
        },
        guard,
      )

      const secret = 'sk-deepseek-1234567890abcdef1234567890abcdef'
      await embedder.embed(`配置令牌 ${secret}`)
      assert.equal(receivedInputs.length, 1)
      assert.ok(!receivedInputs[0]!.includes(secret), 'Raw secret must never be POSTed to remote embedding endpoint')
      assert.ok(receivedInputs[0]!.includes('[REDACTED:'))

      // Reject mode: 0 outbound HTTP calls when secret is present
      guard.setPolicy({ mode: 'reject' })
      const vec = await embedder.embed(`配置令牌 ${secret}`)
      assert.equal(receivedInputs.length, 1, 'Reject mode must block remote embedding HTTP call')
      assert.equal(vec.length, 4, 'Local fallback vector must still be returned')
    } finally {
      await new Promise<void>(resolve => stubServer.close(() => resolve()))
    }
  })

  it('enforces strict workspace isolation on JSON export while supporting explicit full-DB export', async () => {
    const cfg = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      webUi: { port: 0 },
    })
    const svc = new MemoryCortexService(cfg)
    const webUi = new MemoryWebUiServer(svc, cfg)

    try {
      const wsA = svc.registerWorkspace('/projects/client-a')
      const wsB = svc.registerWorkspace('/projects/client-b')

      await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        workspaceId: wsA,
        title: 'Client A 私有约定',
        content: '仅属于 Client A 工作区的内部部署说明。',
      })
      await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        workspaceId: wsB,
        title: 'Client B 私有约定',
        content: '仅属于 Client B 工作区的内部计费规则。',
      })
      await svc.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        title: '全局输出风格',
        content: '回答保持简洁直接。',
      })

      const url = await webUi.start()

      // 1. Export Client A only -> contains Client A + global, MUST NOT leak Client B
      const resA = await fetch(`${url}/api/export?format=json&folder=${encodeURIComponent(wsA)}`)
      assert.equal(resA.status, 200)
      const jsonA = await resA.text()
      assert.ok(jsonA.includes('Client A 私有约定'))
      assert.ok(jsonA.includes('全局输出风格'))
      assert.ok(!jsonA.includes('Client B 私有约定'), 'Scoped workspace export must not leak another workspace')

      // 2. Export global only -> contains global only, neither A nor B
      const resGlobal = await fetch(`${url}/api/export?format=json&folder=global`)
      assert.equal(resGlobal.status, 200)
      const jsonGlobal = await resGlobal.text()
      assert.ok(jsonGlobal.includes('全局输出风格'))
      assert.ok(!jsonGlobal.includes('Client A 私有约定'))
      assert.ok(!jsonGlobal.includes('Client B 私有约定'))

      // 3. Explicit full backup (scope=all) -> contains A, B, and global
      const resAll = await fetch(`${url}/api/export?format=json&scope=all`)
      assert.equal(resAll.status, 200)
      const jsonAll = await resAll.text()
      assert.ok(jsonAll.includes('Client A 私有约定'))
      assert.ok(jsonAll.includes('Client B 私有约定'))
      assert.ok(jsonAll.includes('全局输出风格'))
    } finally {
      await webUi.stop()
      await svc.dispose()
    }
  })

  it('does not mark embedding_signature complete when remote embedding server is offline, and retries once online', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'dsh-memory-offline-emb-'))
    const dbPath = join(tempDir, 'offline-emb.sqlite')

    // Reserve an unused port by listening then immediately closing
    const probe = createServer()
    await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', () => resolve()))
    const unusedPort = (probe.address() as AddressInfo).port
    await new Promise<void>(resolve => probe.close(() => resolve()))

    let stubServer: ReturnType<typeof createServer> | null = null
    try {
      // Seed DB with local-hash 256-dim embedding
      const svcSeed = new MemoryCortexService(
        resolveConfig({
          dbPath,
          metabolism: { maintenanceIntervalMs: 0 },
          embedding: { provider: 'local-hash', dimensions: 256 },
        }),
      )
      await svcSeed.save({
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        title: '离线重试测试条目',
        content: '远程向量服务恢复后必须重新计算真实向量。',
      })
      await svcSeed.dispose()

      // Attempt reindex while remote endpoint is offline -> must skip, NOT persist signature
      const svcOffline = new MemoryCortexService(
        resolveConfig({
          dbPath,
          metabolism: { maintenanceIntervalMs: 0 },
          embedding: {
            provider: 'openai-compatible',
            dimensions: 32,
            endpoint: `http://127.0.0.1:${unusedPort}/v1/embeddings`,
            model: 'stub-32d',
          },
        }),
      )
      const offlineReport = await svcOffline.reindexEmbeddings()
      assert.equal(offlineReport.reindexed, 0)
      assert.equal(offlineReport.skipped, 1)
      assert.equal(svcOffline.store.getSetting<string>('embedding_signature'), null)
      await svcOffline.dispose()

      // Bring stub remote embedding server online -> reindex must now succeed and persist signature
      const stubVec = Array.from({ length: 32 }, (_, i) => (i === 0 ? 1 : 0))
      stubServer = createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: [{ embedding: stubVec }] }))
      })
      await new Promise<void>(resolve => stubServer!.listen(0, '127.0.0.1', () => resolve()))
      const livePort = (stubServer.address() as AddressInfo).port

      const svcOnline = new MemoryCortexService(
        resolveConfig({
          dbPath,
          metabolism: { maintenanceIntervalMs: 0 },
          embedding: {
            provider: 'openai-compatible',
            dimensions: 32,
            endpoint: `http://127.0.0.1:${livePort}/v1/embeddings`,
            model: 'stub-32d',
          },
        }),
      )
      const onlineReport = await svcOnline.reindexEmbeddings()
      assert.equal(onlineReport.reindexed, 1)
      assert.equal(onlineReport.skipped, 0)
      assert.equal(svcOnline.store.getSetting<string>('embedding_signature'), 'openai-compatible:stub-32d:32')

      // Subsequent run sees signature match and performs 0 redundant calls
      const noopReport = await svcOnline.reindexEmbeddings()
      assert.equal(noopReport.reindexed, 0)
      assert.equal(noopReport.skipped, 0)
      await svcOnline.dispose()
    } finally {
      if (stubServer) await new Promise<void>(resolve => stubServer!.close(() => resolve()))
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('preserves local core identity L0 candidates in Smart mode even when LLM omits them', async () => {
    const partialLlm: DistillLlmAdapter = {
      async completeJson(systemPrompt) {
        if (systemPrompt.includes('long-term memory distiller')) {
          return JSON.stringify([
            {
              action: 'add',
              tier: 'L1',
              category: 'decision',
              scope: 'workspace',
              title: '迁移至 PostgreSQL 16',
              content: '后端统一迁移到 PostgreSQL 16。',
              summary: '后端迁移至 PostgreSQL 16',
              tags: ['database', 'migration'],
              confidence: 0.9,
            },
          ])
        }
        return '[]'
      },
    }

    const svc = new MemoryCortexService(
      resolveConfig({
        dbPath: ':memory:',
        metabolism: { maintenanceIntervalMs: 0 },
        smart: { defaultMode: 'smart', maxCallTokens: 800, cooldownMs: 0, timeoutMs: 2000 },
      }),
      partialLlm,
    )
    try {
      const res = await svc.distillTurn({
        sessionId: 's-smart-core-id',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '以后请叫我主人。另外最终决定：后端统一迁移到 PostgreSQL 16。',
      })
      assert.ok(res.persisted.length >= 2, 'Expected both core identity L0 and LLM decision to persist')
      assert.ok(
        res.persisted.some(p => p.record.tier === 'L0' && p.record.scope === 'global' && p.record.content.includes('主人')),
        'Core identity L0 candidate must not be dropped by Smart LLM output',
      )
      assert.ok(
        res.persisted.some(p => p.record.title.includes('PostgreSQL 16')),
        'LLM-distilled project decision must also be persisted',
      )
    } finally {
      await svc.dispose()
    }
  })

  it('skips only secret-bearing records during remote reindex in reject mode and still persists signature', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'dsh-memory-reject-reindex-'))
    const dbPath = join(tempDir, 'reject-reindex.sqlite')
    const secret = 'sk-deepseek-9f8e7d6c5b4a3210fedcba9876543210'
    const stubVec = Array.from({ length: 32 }, (_, i) => (i === 1 ? 1 : 0))
    const receivedInputs: string[] = []
    const stubServer = createServer(async (req, res) => {
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { input: string }
      receivedInputs.push(body.input)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data: [{ embedding: stubVec }] }))
    })
    await new Promise<void>(resolve => stubServer.listen(0, '127.0.0.1', () => resolve()))
    const livePort = (stubServer.address() as AddressInfo).port

    try {
      // Seed DB with 1 record containing a raw secret (bypassing guard via direct SQLite insert) and 1 clean record
      const svcSeed = new MemoryCortexService(
        resolveConfig({
          dbPath,
          metabolism: { maintenanceIntervalMs: 0 },
          embedding: { provider: 'local-hash', dimensions: 256 },
        }),
      )
      const clean = await svcSeed.save({
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        title: '常规构建说明',
        content: '本地开发使用 Node.js 22 运行自动化测试。',
      })
      const secretRow = await svcSeed.save({
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        title: '旧版接口配置备注',
        content: '这是一条待替换内容的旧记录。',
      })
      await svcSeed.dispose()

      // Inject raw secret directly into DB to simulate legacy data written before strict privacy
      const rawDb = new DatabaseSync(dbPath)
      try {
        rawDb
          .prepare('UPDATE memories SET content = ?, created_at = ? WHERE id = ?')
          .run(`legacy key=${secret}`, 1, secretRow.record.id)
        rawDb
          .prepare('UPDATE memories SET created_at = ? WHERE id = ?')
          .run(2, clean.record.id)
        rawDb.prepare('UPDATE memories SET embedding = NULL').run()
      } finally {
        rawDb.close()
      }

      const svcReject = new MemoryCortexService(
        resolveConfig({
          dbPath,
          metabolism: { maintenanceIntervalMs: 0 },
          privacy: { mode: 'reject', entropyThreshold: 3.6, customPatterns: [] },
          embedding: {
            provider: 'openai-compatible',
            dimensions: 32,
            endpoint: `http://127.0.0.1:${livePort}/v1/embeddings`,
            model: 'stub-32d',
          },
        }),
      )
      const report = await svcReject.reindexEmbeddings()
      assert.equal(report.reindexed, 1, 'Clean record must still be reindexed despite secret-bearing sibling')
      assert.equal(report.skipped, 1, 'Secret-bearing record must be skipped individually')
      assert.equal(receivedInputs.length, 1, 'Only clean record should be sent to remote embedding server')
      assert.ok(!receivedInputs[0]!.includes(secret), 'Secret must never leave to remote embedding server')
      assert.equal(svcReject.store.getSetting<string>('embedding_signature'), 'openai-compatible:stub-32d:32')
      await svcReject.dispose()
    } finally {
      await new Promise<void>(resolve => stubServer.close(() => resolve()))
      rmSync(tempDir, { recursive: true, force: true })
    }
  })
})
