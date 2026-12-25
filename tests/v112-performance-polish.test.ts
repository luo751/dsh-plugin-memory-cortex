import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createMemoryTools, MemoryCortexService, PrivacyGuard, resolveConfig } from '../src/index.js'
import { renderWebUiHtml } from '../src/webui-page.js'

const BANNED_JARGON = [
  /\bL0\b/,
  /\bL1\b/,
  /\bL2\b/,
  /KV-Cache/i,
  /\bToken Budget\b/i,
  /\bworkspaceId\b/,
  /\btopicKey\b/,
  /\bunicode61\b/i,
  /\btrigram\b/i,
  /\bcjk_gram\b/i,
  /\bRRF\b/,
  /\bBM25\b/,
  /\bDLP\b/,
  /信息熵/,
  /\bCRUD\b/,
]

describe('v1.12.0 Performance, Caching & Tool Isolation Optimizations', () => {
  it('memory_search tool honors active config isolation, master pause, and session pause', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const cfg2 = svc.createPersona({ icon: '', nameZh: '工作配置', nameEn: 'Work' })
      await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'global',
        personaId: 'general',
        title: '默认配置专属决策',
        content: '默认配置下使用 pnpm 打包项目。',
      })
      await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'global',
        personaId: cfg2.id,
        title: '工作配置专属决策',
        content: '工作配置下使用 yarn 打包项目。',
      })

      const searchTool = createMemoryTools(svc).find(t => t.name === 'memory_search')!
      const resDefault = (await searchTool.execute({ query: '打包项目' }, { sessionId: 's1' })) as {
        count: number
        items: Array<{ title: string }>
      }
      assert.equal(resDefault.count, 1)
      assert.equal(resDefault.items[0]!.title, '默认配置专属决策')

      svc.setActivePersona(cfg2.id)
      const resCfg2 = (await searchTool.execute({ query: '打包项目' }, { sessionId: 's1' })) as {
        count: number
        items: Array<{ title: string }>
      }
      assert.equal(resCfg2.count, 1)
      assert.equal(resCfg2.items[0]!.title, '工作配置专属决策')

      svc.registerSession({ sessionId: 's_paused', workspaceId: svc.workspaceId, title: 'Paused' })
      svc.updateSessionSettings('s_paused', { memoryPaused: true })
      const resSessPaused = (await searchTool.execute({ query: '打包项目' }, { sessionId: 's_paused' })) as {
        count: number
      }
      assert.equal(resSessPaused.count, 0)

      svc.setMasterEnabled(false)
      const resMasterOff = (await searchTool.execute({ query: '打包项目' }, { sessionId: 's1' })) as {
        count: number
      }
      assert.equal(resMasterOff.count, 0)
    } finally {
      await svc.dispose()
    }
  })

  it('PrivacyGuard fast-path keeps full detection accuracy with low overhead', () => {
    const guard = new PrivacyGuard({ mode: 'redact', entropyThreshold: 3.6, customPatterns: [] })
    const secretSample = [
      'key=sk-deepseek-9f8e7d6c5b4a3210fedcba9876543210',
      'ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'postgres://admin:S3cr3t!P@ss@db.local:5432/app',
    ].join('\n')
    const sanitized = guard.sanitize(secretSample)
    assert.ok(sanitized.totalRedactions >= 3)
    assert.ok(!sanitized.text.includes('sk-deepseek-'))
    assert.ok(!sanitized.text.includes('ghp_AbCd'))

    const prose = '回答请简短直接，先给出核心结论，修改重要文件前先简要说明原因和影响范围。'
    const t0 = performance.now()
    for (let i = 0; i < 1000; i += 1) {
      const r = guard.sanitize(prose)
      assert.equal(r.totalRedactions, 0)
    }
    const elapsed = performance.now() - t0
    assert.ok(elapsed < 100, `Expected 1000 clean prose scans < 100ms, got ${elapsed.toFixed(1)}ms`)
  })

  it('caches renderPinnedSection by mutationVersion and invalidates immediately on changes', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const v0 = svc.store.mutationVersion
      assert.equal(svc.renderPinnedSection(), '')
      const saved = await svc.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        title: '缓存校验规则',
        content: '每次修改后必须即时刷新常驻规则缓存。',
      })
      assert.ok(svc.store.mutationVersion > v0)
      const p1 = svc.renderPinnedSection()
      const p2 = svc.renderPinnedSection()
      assert.equal(p1, p2)
      assert.ok(p1.includes('缓存校验规则'))

      svc.setMemoryPaused(saved.record.id, true)
      assert.equal(svc.renderPinnedSection(), '')

      svc.setMemoryPaused(saved.record.id, false)
      assert.ok(svc.renderPinnedSection().includes('缓存校验规则'))

      svc.setMasterEnabled(false)
      assert.equal(svc.renderPinnedSection(), '')
    } finally {
      await svc.dispose()
    }
  })

  it('memoizes rendered Web UI HTML cleanly with zero banned jargon or decorative emojis', () => {
    const zh1 = renderWebUiHtml('zh')
    const zh2 = renderWebUiHtml('zh')
    assert.equal(zh1, zh2)
    for (const pat of BANNED_JARGON) {
      assert.doesNotMatch(zh1, pat)
    }
    for (const emoji of ['📌', '🧹', '🧠', '🛡️', '🙈', '⏪', '👉', '👈', '🎉', '✨']) {
      assert.ok(!zh1.includes(emoji), `Unexpected decorative emoji "${emoji}"`)
    }
  })
})
