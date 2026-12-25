import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  MemoryCortexService,
  PrivacyInterceptError,
  estimateTokens,
  resolveConfig,
} from '../src/index.js'

describe('Token Budget Truncation, KV-Cache Stability & DLP Privacy Guard', () => {
  it('enforces strict L0/L1/L2 token budgets, keeps L0 byte-identical for KV-cache, and deduplicates session recalls', async () => {
    const config = resolveConfig({
      dbPath: ':memory:',
      workspaceRoot: '/repos/budget',
      budgets: {
        pinnedTokens: 110,
        workingTokens: 130,
        recallTokens: 140,
        maxRecallItems: 6,
      },
      retrieval: {
        rrfK: 60,
        lexicalWeight: 1.0,
        trigramWeight: 1.1,
        cjkGramWeight: 1.05,
        semanticWeight: 0.45,
        workspaceBoost: 1.25,
        minRecallConfidence: 0.2,
        dedupCooldownTurns: 4,
      },
    })
    const service = new MemoryCortexService(config)

    try {
      // Seed many L0 rules exceeding 110 tokens total
      for (let i = 1; i <= 8; i += 1) {
        await service.save({
          tier: 'L0',
          category: 'rule',
          scope: 'workspace',
          title: `架构红线规则 ${i}`,
          content: `第 ${i} 条强制约束：所有对外接口必须经过参数校验、链路追踪埋点以及统一的错误码封装，禁止直接抛出裸异常。`,
          importance: 2.0 - i * 0.05,
        })
      }

      const l0SnapshotBefore = service.renderPinnedSection()
      assert.ok(l0SnapshotBefore.length > 0)
      assert.ok(
        estimateTokens(l0SnapshotBefore) <= config.budgets.pinnedTokens,
        `L0 section exceeded token budget: ${estimateTokens(l0SnapshotBefore)} > ${config.budgets.pinnedTokens}`,
      )

      // Seed many L1 & L2 entries
      for (let i = 1; i <= 10; i += 1) {
        await service.save({
          tier: i <= 5 ? 'L1' : 'L2',
          category: i <= 5 ? 'decision' : 'pitfall',
          scope: 'workspace',
          title: `分布式缓存击穿排障经验 ${i}`,
          content: `针对高并发热点缓存 key_${i}，必须使用互斥锁 singleflight 回源并设置随机 TTL 抖动防止雪崩。`,
          tags: ['cache', '缓存'],
        })
      }

      // L0 MUST remain byte-identical after adding L1/L2 memories (KV-Cache prefix stability)
      const l0SnapshotAfter = service.renderPinnedSection()
      assert.equal(l0SnapshotAfter, l0SnapshotBefore)

      const l1Text = service.renderWorkingContext()
      assert.ok(l1Text.length > 0)
      assert.ok(estimateTokens(l1Text) <= config.budgets.workingTokens)

      // L2 dynamic recall respects recallTokens ceiling
      const turn1 = await service.buildRecallReminder({
        sessionId: 'sess_1',
        workspaceId: service.workspaceId,
        query: '缓存击穿 singleflight',
        turn: 1,
      })
      assert.ok(turn1.text !== null)
      assert.ok(turn1.injectedIds.length > 0)
      assert.ok(
        estimateTokens(turn1.text) <= config.budgets.recallTokens,
        `L2 recall exceeded budget: ${estimateTokens(turn1.text)} > ${config.budgets.recallTokens}`,
      )

      // Turn 2 with same query in same session should NOT re-inject the same IDs (cooldown = 4 turns)
      const turn2 = await service.buildRecallReminder({
        sessionId: 'sess_1',
        workspaceId: service.workspaceId,
        query: '缓存击穿 singleflight',
        turn: 2,
      })
      for (const id of turn1.injectedIds) {
        assert.ok(!turn2.injectedIds.includes(id), `Memory ${id} should be cooled down in turn 2`)
      }

      // Turn 6 (turn1 + 5 >= cooldown 4) allows re-injection again
      const turn6 = await service.buildRecallReminder({
        sessionId: 'sess_1',
        workspaceId: service.workspaceId,
        query: '缓存击穿 singleflight',
        turn: 6,
      })
      assert.ok(turn6.injectedIds.length > 0)
    } finally {
      await service.dispose()
    }
  })

  it('redacts API keys, GitHub tokens, AWS keys, PEM private keys, DB URIs, and high-entropy secrets in redact mode', async () => {
    const service = new MemoryCortexService(
      resolveConfig({
        dbPath: ':memory:',
        privacy: { mode: 'redact', entropyThreshold: 3.5, customPatterns: [] },
      }),
    )

    try {
      const secretPayload = [
        'DeepSeek key: sk-deepseek-9f8e7d6c5b4a3210fedcba9876543210',
        'GitHub PAT: ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
        'AWS key: AKIAIOSFODNN7EXAMPLE',
        'DB URL: postgres://admin:S3cr3tP@ss99!@db.internal:5432/prod',
        'Private key:\n-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEAn9x8...\n-----END RSA PRIVATE KEY-----',
        'Custom secret: api_secret = "X9kL2mP7qR4tV8wZ1bN5cM0j"',
        'Safe placeholder: password = "placeholder"',
      ].join('\n')

      const res = await service.save({
        tier: 'L2',
        scope: 'workspace',
        title: '部署环境变量备忘',
        content: secretPayload,
      })

      assert.ok(res.redactions.length >= 5)
      const stored = service.getById(res.record.id)!
      assert.ok(!stored.content.includes('sk-deepseek-9f8e7d6c5b4a3210fedcba9876543210'))
      assert.ok(!stored.content.includes('ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'))
      assert.ok(!stored.content.includes('AKIAIOSFODNN7EXAMPLE'))
      assert.ok(!stored.content.includes('S3cr3tP@ss99!'))
      assert.ok(!stored.content.includes('MIIEpAIBAAKCAQEAn9x8'))
      assert.ok(!stored.content.includes('X9kL2mP7qR4tV8wZ1bN5cM0j'))
      assert.ok(stored.content.includes('[REDACTED:OPENAI_OR_DEEPSEEK_KEY]'))
      assert.ok(stored.content.includes('[REDACTED:GITHUB_TOKEN]'))
      assert.ok(stored.content.includes('[REDACTED:AWS_ACCESS_KEY]'))
      assert.ok(stored.content.includes('[REDACTED:CONNECTION_URI_SECRET]'))
      assert.ok(stored.content.includes('[REDACTED:PEM_PRIVATE_KEY]'))
      // Safe placeholder must NOT be false-positived
      assert.ok(stored.content.includes('password = "placeholder"'))
      assert.ok(service.stats().totalRedactions >= 6)
    } finally {
      await service.dispose()
    }
  })

  it('blocks persistence outright with PrivacyInterceptError in strict reject mode', async () => {
    const service = new MemoryCortexService(
      resolveConfig({
        dbPath: ':memory:',
        privacy: { mode: 'reject', entropyThreshold: 3.6, customPatterns: [] },
      }),
    )

    try {
      await assert.rejects(
        () =>
          service.save({
            tier: 'L2',
            scope: 'global',
            title: '泄露的密钥',
            content: '请使用 sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ123456 调用接口',
          }),
        (err: unknown) => {
          assert.ok(err instanceof PrivacyInterceptError)
          assert.equal(err.code, 'MEMORY_PRIVACY_INTERCEPTED')
          assert.ok(err.findings.length > 0)
          return true
        },
      )
      assert.equal(service.stats().total, 0)
    } finally {
      await service.dispose()
    }
  })
})
