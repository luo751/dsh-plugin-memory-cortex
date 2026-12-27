import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createMemoryTools, MemoryCortexService, PrivacyGuard, resolveConfig, TurnCapture } from '../src/index.js'
import { MemoryWebUiServer } from '../src/webui.js'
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

  it('memory_correct follows stale/merged IDs and gracefully saves when targetId was purged', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const correctTool = createMemoryTools(svc).find(t => t.name === 'memory_correct')!
      // Create v1 -> supersede with v2 -> call memory_correct on stale v1 ID
      const v1 = await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'global',
        title: '旧版本记录',
        content: '最初的内容',
      })
      const v2 = await svc.correct({
        targetId: v1.record.id,
        newContent: '更新后的内容',
        reason: 'v2',
      })
      const resStale = (await correctTool.execute(
        { action: 'supersede', targetId: v1.record.id, newContent: '基于旧ID的再次补充', reason: 'stale follow' },
        { sessionId: 's1' },
      )) as { activeId: string; revision: number }
      assert.ok(resStale.activeId && resStale.activeId !== v2.record.id)
      assert.equal(resStale.revision, 3)

      // Purged / nonexistent ID must gracefully save instead of throwing "record not found"
      const resMissing = (await correctTool.execute(
        {
          action: 'supersede',
          targetId: 'mem_does_not_exist_1234',
          newTitle: '用户基本信息',
          newContent: '测试自动兜底保存，不再报错。',
          reason: 'fallback save',
        },
        { sessionId: 's1' },
      )) as { activeId: string; revision: number }
      assert.ok(resMissing.activeId)
      assert.equal(svc.getById(resMissing.activeId)?.title, '用户基本信息')
    } finally {
      await svc.dispose()
    }
  })

  it('blocks memory tools from mutating another workspace while allowing current and global records', async () => {
    const svc = new MemoryCortexService(resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }))
    try {
      const tools = createMemoryTools(svc)
      const correctTool = tools.find(t => t.name === 'memory_correct')!
      const forgetTool = tools.find(t => t.name === 'memory_forget')!
      const foreignWorkspaceId = svc.resolveWorkspaceId('/repos/foreign-workspace')
      const foreign = await svc.save({
        title: '外部工作区记忆',
        content: '这条记录不应被当前 workspace 的工具改写。',
        scope: 'workspace',
        workspaceId: foreignWorkspaceId,
        sourceKind: 'user_confirmed',
        confirmed: true,
      })
      const deniedCorrect = await correctTool.execute(
        { targetId: foreign.record.id, newContent: '跨区覆盖', reason: '权限边界测试' },
        { cwd: '/repos/current-workspace' },
      ) as { activeId: string | null }
      assert.equal(deniedCorrect.activeId, null)
      const deniedForget = await forgetTool.execute(
        { id: foreign.record.id, action: 'trash', reason: '权限边界测试' },
        { cwd: '/repos/current-workspace' },
      ) as { success: boolean }
      assert.equal(deniedForget.success, false)
      assert.equal(svc.getById(foreign.record.id)?.status, 'active')

      const global = await svc.save({ title: '全局记忆', content: '当前工作区可访问 global。', scope: 'global' })
      const globalCorrect = await correctTool.execute(
        { targetId: global.record.id, newContent: '修改全局内容', reason: 'global 可见性测试' },
        { cwd: '/repos/current-workspace' },
      ) as { activeId: string | null }
      assert.ok(globalCorrect.activeId)
    } finally {
      await svc.dispose()
    }
  })

  it('excludes self memory_* tool errors from Pitfall Vaccine and hides internal tags in Web UI', async () => {
    const cfg = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      webUi: { port: 0 },
    })
    const svc = new MemoryCortexService(cfg)
    const webUi = new MemoryWebUiServer(svc, cfg)
    const capturedSteps: Array<{ toolName: string }> = []
    const capture = new TurnCapture({
      onToolStep: step => capturedSteps.push({ toolName: step.toolName }),
    })

    try {
      const fakeSession = { id: 's_self', cwd: process.cwd(), header: { origin: 'main' } }
      capture.onSessionEvent(fakeSession, {
        type: 'tool/call',
        data: { callId: 'c1', name: 'memory_correct' },
      })
      capture.onSessionEvent(fakeSession, {
        type: 'tool/result',
        data: { callId: 'c1', isError: true, content: 'Error: Cannot correct memory "x": record not found' },
      })
      assert.equal(capturedSteps.length, 0, 'TurnCapture must skip memory_* tool events')

      // Direct call into intelligence engine must also filter self-errors
      svc.recordToolStep({
        sessionId: 's_self',
        workspaceId: svc.workspaceId,
        toolName: 'memory_correct',
        isError: true,
        summary: 'Cannot correct memory: record not found',
      })
      svc.recordToolStep({
        sessionId: 's_self',
        workspaceId: svc.workspaceId,
        toolName: 'memory_search',
        isError: false,
        summary: 'Found matching record',
      })
      const pit = await svc.intelligence.extractPitfallVaccine({
        sessionId: 's_self',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '帮我更新一下记忆',
      })
      assert.equal(pit, null, 'Pitfall Vaccine must ignore memory_* self-referential failures')

      const timelineNoise = await svc.intelligence.extractPitfallVaccine({
        sessionId: 's_noise',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '继续处理任务',
        toolSteps: [
          {
            sessionId: 's_noise',
            toolName: 'timeline_tasks',
            isError: true,
            summary: 'tool: {"tree":"tree-ccd96e3ddbc8fecd","timeout_ms":5}',
          },
          {
            sessionId: 's_noise',
            toolName: 'timeline_tasks',
            isError: false,
            summary: '{"tree":{"id":"tree-ccd96e3ddbc8fecd","progress":{"bloc..."}',
          },
        ],
      })
      assert.equal(timelineNoise, null, 'Pitfall Vaccine must ignore internal timeline JSON and truncated logs')

      const realPitfall = await svc.intelligence.extractPitfallVaccine({
        sessionId: 's_real',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '继续修复项目',
        toolSteps: [
          { sessionId: 's_real', toolName: 'npm test', isError: true, summary: '测试失败：缺少 dist 文件' },
          { sessionId: 's_real', toolName: 'npm run build', isError: false, summary: '重新构建 dist 后测试通过' },
        ],
      })
      assert.ok(realPitfall, 'Pitfall Vaccine must retain a concrete user-facing failure and fix')
      assert.match(realPitfall!.trigger, /缺少 dist/)

      // Internal tags (`pitfall-vaccine`, `tool`) must be hidden from Web UI cards
      await svc.save({
        tier: 'L1',
        category: 'pitfall',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '路径空格问题',
        content: '路径加引号即可解决',
        pitfallTrigger: 'Windows 路径带空格未加引号',
        pitfallFix: '统一加上双引号',
        tags: ['pitfall-vaccine', 'tool', 'windows'],
      })
      const url = await webUi.start()
      const res = await fetch(`${url}/api/memories?folder=${encodeURIComponent(svc.workspaceId)}&group=pitfalls`)
      const data = (await res.json()) as { items: Array<{ tags: string[] }> }
      assert.equal(data.items.length, 1)
      assert.deepEqual(data.items[0]!.tags, ['windows'])
    } finally {
      await webUi.stop()
      await svc.dispose()
    }
  })

  it('keeps pitfalls out of fixed context (0 fixed tokens) while recalling them on demand', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      for (let i = 1; i <= 15; i += 1) {
        await svc.save({
          tier: i <= 5 ? 'L1' : 'L2',
          category: 'pitfall',
          scope: 'workspace',
          workspaceId: svc.workspaceId,
          title: `打包避坑 ${i}`,
          content: `使用 vite 构建子模块 ${i} 时报错，需要加 base 配置。`,
          pitfallTrigger: `vite 构建子模块 ${i} 路径异常`,
          pitfallFix: `在 vite.config 中显式设置 base: './'`,
        })
      }

      assert.equal(svc.renderPinnedSection(), '')
      assert.equal(svc.renderWorkingContext(), '', 'Pitfalls must consume 0 fixed working-context tokens')

      const recalled = await svc.buildRecallReminder({
        sessionId: 'sess-on-demand',
        workspaceId: svc.workspaceId,
        query: 'vite 构建子模块 3 报错',
        turn: 1,
      })
      assert.ok(recalled.text && recalled.text.includes('Pitfall Warning'))
      assert.ok(recalled.estimatedTokens <= svc.config.budgets.recallTokens)
    } finally {
      await svc.dispose()
    }
  })
})
