import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import memoryCortex, { resolveConfig } from '../src/index.js'

describe('v1.8.0 LLM Token & Model Usage Tracking', () => {
  it('tracks exact streaming usage, falls back to estimates when omitted, and exposes /api/usage + reset', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cortex-v18-usage-'))
    const ctx = new Context()
    let emitUsage = true
    let fork: ReturnType<Context['plugin']> | null = null

    try {
      ctx.provide('llm', {
        async *stream() {
          yield {
            type: 'text-delta',
            text: JSON.stringify([
              {
                action: 'add',
                tier: 'L1',
                category: 'decision',
                scope: 'workspace',
                title: '接口超时配置',
                content: '所有外部请求超时设为 10 秒。',
              },
            ]),
          }
          if (emitUsage) {
            yield {
              type: 'usage',
              usage: { inputTokens: 120, outputTokens: 45 },
            }
          }
        },
      })
      ctx.provide('agentDefaultModel', {
        current: () => ({ provider: 'deepseek', model: 'deepseek-chat' }),
      } as never)

      fork = ctx.plugin(
        memoryCortex,
        resolveConfig({
          dbPath: join(dir, 'memory.sqlite'),
          workspaceRoot: dir,
          metabolism: { maintenanceIntervalMs: 0 },
          smart: { defaultMode: 'fast', maxCallTokens: 800, cooldownMs: 0, timeoutMs: 2000 },
          webUi: { enabled: true, standalone: true, host: '127.0.0.1', port: 0 },
        }),
      )
      await fork
      const svc = ctx.get('memoryCortex')!
      const base = svc.webUiUrl!

      // 1. Local mode must stay strictly 0 calls / 0 tokens
      await svc.distillTurn({
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '请记住：以后本地构建都先清理旧产物再编译。',
      })
      assert.equal(svc.getLlmUsage().totalCalls, 0)
      assert.equal(svc.getLlmUsage().totalTokens, 0)

      // 2. Smart mode with exact streaming usage metadata
      svc.setEngineMode('smart')
      await svc.distillTurn({
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '最终决定：所有外部接口请求超时统一设置为 10 秒。',
        assistantText: '已记录接口超时设置。',
      })

      const exactUsage = svc.getLlmUsage()
      assert.equal(exactUsage.totalCalls, 1)
      assert.equal(exactUsage.totalInputTokens, 120)
      assert.equal(exactUsage.totalOutputTokens, 45)
      assert.equal(exactUsage.totalTokens, 165)
      assert.equal(exactUsage.currentModel?.model, 'deepseek-chat')
      assert.equal(exactUsage.recent[0]?.estimated, false)
      assert.equal(exactUsage.recent[0]?.model, 'deepseek-chat')
      assert.equal(exactUsage.byModel.length, 1)

      // 3. Smart mode when stream omits usage -> calibrated estimate fallback
      emitUsage = false
      await svc.distillTurn({
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '最终决定：日志按天切分并保留最近 14 天压缩归档。',
        assistantText: '好的，已记下日志保留策略。',
      })

      const afterEst = svc.getLlmUsage()
      assert.equal(afterEst.totalCalls, 2)
      assert.ok(afterEst.totalTokens > 165)
      assert.equal(afterEst.recent[0]?.estimated, true)

      // 4. Verify Web UI overview summary + /api/usage + /api/usage/reset
      const ov = (await (await fetch(`${base}/api/overview`)).json()) as {
        usage: { totalCalls: number; totalTokens: number; lastModel: string }
      }
      assert.equal(ov.usage.totalCalls, 2)
      assert.equal(ov.usage.lastModel, 'deepseek-chat')

      const usageApi = (await (await fetch(`${base}/api/usage`)).json()) as {
        totalCalls: number
        recent: Array<{ model: string; estimated: boolean }>
      }
      assert.equal(usageApi.totalCalls, 2)
      assert.equal(usageApi.recent.length, 2)

      const resetRes = await fetch(`${base}/api/usage/reset`, { method: 'POST' })
      assert.equal(resetRes.status, 200)
      assert.equal(svc.getLlmUsage().totalCalls, 0)
      assert.equal(svc.getLlmUsage().totalTokens, 0)
    } finally {
      if (fork) await fork.dispose()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
