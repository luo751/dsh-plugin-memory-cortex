import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { estimateTokens, MemoryCortexService, resolveConfig } from '../src/index.js'
import { detectBroadIntent } from '../src/injector.js'
import type { DistillLlmAdapter } from '../src/types.js'
import { MemoryWebUiServer } from '../src/webui.js'

describe('v1.14.0 Precision AI-Enhanced Recall (Topic Map, Broad Intent, Smart Fallback & Tag Enrichment)', () => {
  it('renders a compact Topic Map for non-pitfall L2 memories within budget while keeping pitfalls at 0 fixed tokens', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      // Pitfall-only store must still emit empty working context
      await svc.save({
        tier: 'L2',
        category: 'pitfall',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '避坑测试条目',
        content: '路径加引号即可解决。',
        pitfallTrigger: '路径空格报错',
        pitfallFix: '路径加引号',
      })
      assert.equal(svc.renderWorkingContext(), '')

      // Non-pitfall L2 memory surfaces a compact Topic Map (<= workingTokens)
      await svc.save({
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        title: '海鲜过敏提醒',
        content: '用户对虾蟹贝类海鲜过敏，点餐时需避开。',
        tags: ['饮食禁忌', '过敏'],
      })
      const ctxText = svc.renderWorkingContext()
      assert.ok(ctxText.includes('Long-Term Memory Topic Map'))
      assert.ok(ctxText.includes('饮食禁忌'))
      assert.ok(ctxText.includes('海鲜过敏提醒'))
      assert.ok(!ctxText.includes('避坑测试条目'), 'Pitfalls must stay excluded from Topic Map')
      assert.ok(estimateTokens(ctxText) <= svc.config.budgets.workingTokens)
    } finally {
      await svc.dispose()
    }
  })

  it('routes broad meta-questions directly by category/recency with 0 LLM calls', async () => {
    assert.equal(detectBroadIntent('还有什么没做完？'), 'todo')
    assert.equal(detectBroadIntent('之前踩过什么坑'), 'pitfall')
    assert.equal(detectBroadIntent('你记得我什么'), 'overview')
    assert.equal(detectBroadIntent('what do you remember'), 'overview')

    const cfg = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      webUi: { port: 0 },
    })
    const svc = new MemoryCortexService(cfg)
    const webUi = new MemoryWebUiServer(svc, cfg)
    try {
      await svc.save({
        tier: 'L2',
        category: 'pitfall',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: 'PowerShell 分号语法',
        content: '旧版 PowerShell 使用分号分隔命令。',
        pitfallTrigger: '使用 && 报错',
        pitfallFix: '改用分号分隔',
      })
      await svc.save({
        tier: 'L1',
        category: 'todo',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '整理期末实验报告',
        content: '周五前把电路仿真截图放进实验报告。',
      })

      const pitfallRecall = await svc.buildRecallReminder({
        sessionId: 's-intent',
        workspaceId: svc.workspaceId,
        query: '之前踩过什么坑',
        turn: 1,
      })
      assert.ok(pitfallRecall.text?.includes('改用分号分隔'))

      const url = await webUi.start()
      const previewRes = await fetch(`${url}/api/preview?q=${encodeURIComponent('还有什么没做完')}&lang=zh`)
      const preview = (await previewRes.json()) as { recalledItems: Array<{ title: string }> }
      assert.ok(preview.recalledItems.some(i => i.title.includes('期末实验报告')))
    } finally {
      await webUi.stop()
      await svc.dispose()
    }
  })

  it('uses Smart-mode LLM fallback ONLY on local miss and enriches tags for future 0-token recall', async () => {
    let recallCalls = 0
    let targetId = ''
    const mockLlm: DistillLlmAdapter = {
      async completeJson(systemPrompt) {
        if (systemPrompt.includes('Generate 3 to 5')) {
          return JSON.stringify(['饮食禁忌', '日料', '餐厅', '海鲜'])
        }
        recallCalls += 1
        return JSON.stringify([targetId])
      },
    }

    const svc = new MemoryCortexService(
      resolveConfig({
        dbPath: ':memory:',
        metabolism: { maintenanceIntervalMs: 0 },
        smart: { defaultMode: 'fast', maxCallTokens: 800, cooldownMs: 0, timeoutMs: 2000 },
      }),
      mockLlm,
    )
    try {
      const saved = await svc.save({
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        title: '对虾蟹过敏',
        content: '吃虾蟹会起疹子。',
      })
      targetId = saved.record.id

      // Fast Mode: 0 LLM calls even on indirect zero-overlap query
      await svc.buildRecallReminder({
        sessionId: 's-fast',
        workspaceId: svc.workspaceId,
        query: '今晚约日料刺身行吗',
        turn: 1,
      })
      assert.equal(recallCalls, 0)

      // Smart Mode: local miss triggers bounded LLM semantic recall fallback
      svc.setEngineMode('smart')
      const smartRecall = await svc.buildRecallReminder({
        sessionId: 's-smart',
        workspaceId: svc.workspaceId,
        query: '今晚约日料刺身行吗',
        turn: 1,
      })
      assert.equal(recallCalls, 1)
      assert.ok(smartRecall.text?.includes('对虾蟹过敏'))

      // Enrich tags -> subsequent 0-token local search for "日料" hits directly!
      const addedTags = await svc.intelligence.enrichMemoryTags(saved.record)
      assert.ok(addedTags.includes('日料'))

      svc.setEngineMode('fast')
      const localAfterEnrich = await svc.search({
        query: '日料',
        workspaceId: svc.workspaceId,
        recordHits: false,
      })
      assert.ok(localAfterEnrich.some(h => h.record.id === targetId))
    } finally {
      await svc.dispose()
    }
  })
})
