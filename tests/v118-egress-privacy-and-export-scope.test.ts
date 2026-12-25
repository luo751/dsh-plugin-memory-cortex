import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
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
})
