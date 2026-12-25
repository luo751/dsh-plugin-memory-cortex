import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import memoryCortex, { resolveConfig } from '../src/index.js'

describe('v1.8.0 - v1.9.0 LLM Token Usage & Selectable Model Routing', () => {
  it('tracks exact streaming usage, discovers models across DSH APIs, routes to selected model, and resets cleanly', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cortex-v18-usage-'))
    const ctx = new Context()
    let emitUsage = true
    const seenStreamRoutes: Array<{ provider: string; model: string }> = []
    let fork: ReturnType<Context['plugin']> | null = null

    try {
      ctx.provide('llm', {
        async listProviders() {
          return [{ id: 'deepseek' }, { id: 'openai' }, { id: 'broken-provider' }]
        },
        async listModels(provider?: string) {
          if (provider === 'broken-provider') throw new Error('provider offline')
          if (provider === 'deepseek') return [{ id: 'deepseek-chat', label: 'DeepSeek Chat' }, 'deepseek-reasoner']
          if (provider === 'openai') return [{ id: 'gpt-4o-mini', name: 'GPT-4o mini' }]
          return []
        },
        async *stream(opts: { provider: string; model: string }) {
          seenStreamRoutes.push({ provider: opts.provider, model: opts.model })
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
        currentSelection: () => ({ provider: 'deepseek', model: 'deepseek-chat' }),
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

      // 2. Discover models cleanly even when one provider throws
      const modelsRes = (await (await fetch(`${base}/api/models?refresh=1`)).json()) as {
        models: Array<{ provider: string; model: string }>
        selectedModel: unknown
        activeModel: { provider: string; model: string }
      }
      assert.ok(modelsRes.models.some(m => m.provider === 'deepseek' && m.model === 'deepseek-chat'))
      assert.ok(modelsRes.models.some(m => m.provider === 'deepseek' && m.model === 'deepseek-reasoner'))
      assert.ok(modelsRes.models.some(m => m.provider === 'openai' && m.model === 'gpt-4o-mini'))
      assert.equal(modelsRes.selectedModel, null)
      assert.equal(modelsRes.activeModel.model, 'deepseek-chat')

      // 3. Smart mode with exact streaming usage metadata (follows default deepseek-chat)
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

      // 4. Select a specific model via POST /api/smart-model -> routes next smart call to gpt-4o-mini
      const pickRes = await fetch(`${base}/api/smart-model`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'openai', model: 'gpt-4o-mini' }),
      })
      assert.equal(pickRes.status, 200)
      assert.deepEqual(svc.getSmartModel(), { provider: 'openai', model: 'gpt-4o-mini' })

      // 5. Smart mode when stream omits usage -> calibrated estimate fallback on chosen model
      emitUsage = false
      await svc.distillTurn({
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '最终决定：日志按天切分并保留最近 14 天压缩归档。',
        assistantText: '好的，已记下日志保留策略。',
      })

      assert.deepEqual(seenStreamRoutes[1], { provider: 'openai', model: 'gpt-4o-mini' })
      const afterEst = svc.getLlmUsage()
      assert.equal(afterEst.totalCalls, 2)
      assert.ok(afterEst.totalTokens > 165)
      assert.equal(afterEst.recent[0]?.estimated, true)
      assert.equal(afterEst.recent[0]?.model, 'gpt-4o-mini')
      assert.equal(afterEst.byModel.length, 2)

      // Reset model selection back to follow active chat
      await fetch(`${base}/api/smart-model`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: '', model: '' }),
      })
      assert.equal(svc.getSmartModel(), null)

      // 6. Verify Web UI overview summary + /api/usage + /api/usage/reset
      const ov = (await (await fetch(`${base}/api/overview`)).json()) as {
        usage: { totalCalls: number; totalTokens: number; lastModel: string }
        availableModels: Array<{ provider: string; model: string }>
      }
      assert.equal(ov.usage.totalCalls, 2)
      assert.equal(ov.usage.lastModel, 'gpt-4o-mini')
      assert.ok(ov.availableModels.length >= 3)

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
