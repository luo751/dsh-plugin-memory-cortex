import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'node:test'
import vm from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import MemoryCortexPlugin, {
  buildFactBasedSessionSummary,
  buildLocalSessionSummary,
  cleanSessionSummaryText,
  MemoryCortexService,
  resolveConfig,
  toPinyinSyllables,
} from '../src/index.js'
import { MemoryWebUiServer } from '../src/webui.js'
import { WEBUI_I18N } from '../src/webui-i18n.js'

const BANNED_JARGON = [
  'L0',
  'L1',
  'L2',
  'KV-Cache',
  'Token Budget',
  'workspaceId',
  'topicKey',
  'unicode61',
  'trigram',
  'cjk_gram',
  'RRF',
  'BM25',
  'DLP',
  '信息熵',
  'CRUD',
  'SimHash',
  'MemRL',
  'Tombstone',
  'Bitemporal',
  'Collator',
  'Tool Tax',
  'OOV',
  'Phonetic',
  'Write-Behind',
  'SQLITE_BUSY',
  'WAL',
  'SPA',
]

const DECORATIVE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

describe('v1.24.0 Performance Hardening, Write-Behind, KV-Cache Freeze, SQL Indexes, Coexistence & Pagination', () => {
  it('1. verifies v1.23.0 edge fixes: e-syllable phonetics, cross-workspace phonetic fallback & evolved trait retention', async () => {
    assert.deepEqual(toPinyinSyllables('鹅额恶俄'), ['e', 'e', 'e', 'e'])
    assert.deepEqual(toPinyinSyllables('额定功率'), toPinyinSyllables('鹅定功率'))

    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      await svc.save({
        tier: 'L2',
        category: 'fact',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '逆变器额定功率参数',
        content: '逆变器额定功率上限为 3200W，严禁长期超载运行。',
      })
      // Unrelated workspace contains literal "鹅定功率" to verify FTS hit in another workspace does NOT suppress fallback
      await svc.save({
        tier: 'L2',
        category: 'fact',
        scope: 'workspace',
        workspaceId: 'ws-other-e-test',
        title: '鹅定功率占位记录',
        content: '另一个工作区的占位记录。',
      })

      const hits = await svc.search({
        query: '鹅定功率是多少',
        workspaceId: svc.workspaceId,
        limit: 5,
        recordHits: false,
      })
      assert.ok(hits.length >= 1, 'Expected phonetic recall for e-syllable typo "鹅定功率"')
      assert.equal(hits[0]!.record.title, '逆变器额定功率参数')

      // Evolved traits + interactionTurns survive importing a new SOUL.md card
      svc.updateSoulProfile('general', { enabled: true, seedType: 'partner' })
      svc.store.recordSoulInteraction('general', { turns: 5, lateNight: true })
      svc.store.recordSoulInteraction('general', { turns: 4, lateNight: true })
      svc.store.recordSoulInteraction('general', { turns: 3, lateNight: true })
      svc.crystallizeSoul('general')
      const before = svc.getSoulProfile('general')
      assert.equal(before.interactionTurns, 12)
      assert.ok(before.traits.some(t => t.origin === 'evolved'))

      const imported = svc.importSoulMarkdown('general', '# SOUL.md\n沉稳干练。\n- 回答直给不绕弯')
      assert.equal(imported.interactionTurns, 12)
      assert.ok(imported.traits.some(t => t.origin === 'evolved'), 'Evolved traits must survive SOUL.md import')
    } finally {
      await svc.dispose()
    }
  })

  it('2. buffers hot-path recall stats with 0 sync disk writes and guarantees Read-Your-Writes strong consistency', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const m1 = await svc.save({
        tier: 'L2',
        category: 'decision',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '热路径异步落盘规范',
        content: '热路径检索命中计数与关联边先写内存缓冲再批量提交。',
        confirmed: false,
        sourceKind: 'inferred',
      })
      const m2 = await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '热路径批量事务提交',
        content: '热路径单次批量事务提交可显著降低磁盘 P95 延迟。',
        confirmed: false,
        sourceKind: 'inferred',
      })

      const recall = await svc.buildRecallReminder({
        sessionId: 's-wb',
        workspaceId: svc.workspaceId,
        query: '热路径批量提交规范',
        turn: 1,
      })
      assert.ok(recall.injectedIds.includes(m1.record.id))
      assert.ok(recall.injectedIds.includes(m2.record.id))
      // Immediately after buildRecallReminder, stats are buffered in memory (not yet flushed synchronously!)
      assert.equal(svc.store.hasPendingStats(), true, 'Hot-path stats should be buffered in Write-Behind queue')

      // Rapid-fire second buildRecallReminder (<1.5s) calling getRelatedMemories(skipFlush: true) must still NOT flush synchronously
      await svc.buildRecallReminder({
        sessionId: 's-wb-burst',
        workspaceId: svc.workspaceId,
        query: '热路径批量提交规范',
        turn: 1,
      })
      assert.equal(svc.store.hasPendingStats(), true, 'Rapid-fire buildRecallReminder must keep Write-Behind queue unflushed')

      // Enqueue an outcome as well, then read via getById -> Read-Your-Writes automatically flushes!
      svc.enqueueHotPathStats({ outcome: { ids: [m1.record.id], kind: 'helpful' } })
      const refreshed1 = svc.getById(m1.record.id)!
      assert.equal(svc.store.hasPendingStats(), false, 'getById must flush pending stats (Read-Your-Writes)')
      assert.equal(refreshed1.hitCount, 2)
      assert.equal(refreshed1.helpfulCount ?? 0, 1)

      const related = svc.store.getRelatedMemories(m1.record.id, { workspaceId: svc.workspaceId })
      assert.ok(related.some(r => r.id === m2.record.id), 'Co-occurrence link must be flushed and queryable')
    } finally {
      await svc.dispose()
    }
  })

  it('3. freezes renderWorkingContext per session for KV-Cache stability across background L2 & summary writes', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '主数据库选型',
        content: '项目使用内置 node:sqlite 存储。',
      })
      await svc.save({
        tier: 'L2',
        category: 'fact',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '初始背景经验',
        content: '前期调研记录。',
        tags: ['调研'],
      })

      const sid = 'sess-freeze-1'
      const snap1 = svc.renderWorkingContext(svc.workspaceId, undefined, sid)
      assert.ok(snap1.includes('主数据库选型'))

      // Background L2 write + another session summary update MUST NOT mutate ongoing session's frozen workingContext!
      await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '后台新增的 L2 经验',
        content: '这条新 L2 不应该击穿进行中会话的 KV-Cache。',
        tags: ['新话题'],
      })
      svc.store.updateSessionSummary('sess-other-window', '另一个窗口刚聊完部署流水线', svc.workspaceId)

      const snap2 = svc.renderWorkingContext(svc.workspaceId, undefined, sid)
      assert.equal(snap2, snap1, 'Ongoing session workingContext must remain byte-identical across L2 & summary writes')

      // New session ID gets fresh workingContext immediately (including new L2 topic + other session summary)
      const newSessSnap = svc.renderWorkingContext(svc.workspaceId, undefined, 'sess-freeze-2')
      assert.ok(newSessSnap.includes('新话题') || newSessSnap.includes('另一个窗口'))

      // Modifying L1 or triggering compaction dead-ends immediately invalidates the ongoing session's frozen snapshot
      await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '新增 L1 关键决策',
        content: '必须启用严格类型检查。',
      })
      const snapAfterL1 = svc.renderWorkingContext(svc.workspaceId, undefined, sid)
      assert.notEqual(snapAfterL1, snap1)
      assert.ok(snapAfterL1.includes('新增 L1 关键决策'))

      svc.recordSessionDeadEnd(sid, svc.workspaceId, '死路：直接替换全局 fetch 导致异常')
      svc.markSessionCompacted(sid)
      const snapAfterCompact = svc.renderWorkingContext(svc.workspaceId, undefined, sid)
      assert.ok(snapAfterCompact.includes('直接替换全局 fetch 导致异常'))
    } finally {
      await svc.dispose()
    }
  })

  it('4. creates composite SQLite indexes, sets busy_timeout=5000, and supports paginated /api/memories', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'dsh-v124-sql-'))
    const dbPath = join(tmpDir, 'test.sqlite')
    const cfg = resolveConfig({
      dbPath,
      metabolism: { maintenanceIntervalMs: 0 },
      webUi: { port: 0 },
    })
    const svc = new MemoryCortexService(cfg)
    const webUi = new MemoryWebUiServer(svc, cfg)
    const url = await webUi.start()

    try {
      // Write 65 distinct L2 memories (distinct topicKeys prevent near-duplicate merging)
      for (let i = 1; i <= 65; i += 1) {
        const code = (i * 2654435761 >>> 0).toString(36)
        await svc.save({
          tier: 'L2',
          category: 'experience',
          scope: 'workspace',
          workspaceId: svc.workspaceId,
          topicKey: `page-item-${i}`,
          title: `item_${i}_${code}`,
          content: `unique payload ${code}_${i * 97} for record ${i}.`,
        })
      }

      const seenIds = new Set<string>()
      let offset = 0
      let total = 0
      let pages = 0
      while (true) {
        const res = await fetch(
          `${url}/api/memories?folder=${encodeURIComponent(svc.workspaceId)}&group=experience&limit=20&offset=${offset}`,
        )
        assert.equal(res.status, 200)
        const data = (await res.json()) as { items: Array<{ id: string }>; total: number; hasMore: boolean }
        total = data.total
        pages += 1
        if (offset === 0) {
          assert.equal(data.items.length, 20)
          assert.equal(data.hasMore, true)
        }
        for (const item of data.items) {
          assert.ok(!seenIds.has(item.id), `Duplicate item ${item.id} across pages`)
          seenIds.add(item.id)
        }
        if (!data.hasMore) break
        offset += data.items.length
      }
      assert.equal(total, 65)
      assert.equal(seenIds.size, 65)
      assert.equal(pages, 4)
    } finally {
      await webUi.stop()
      await svc.dispose()
    }

    // Inspect SQLite file directly for PRAGMA busy_timeout=5000 & EXPLAIN QUERY PLAN index hit
    const db = new DatabaseSync(dbPath)
    try {
      const indexes = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
        .all() as Array<{ name: string }>
      const idxNames = new Set(indexes.map(i => i.name))
      assert.ok(idxNames.has('idx_sessions_recent'))
      assert.ok(idxNames.has('idx_memories_updated'))
      assert.ok(idxNames.has('idx_memories_pitfall'))
      assert.ok(idxNames.has('idx_memories_project'))

      const plan = db
        .prepare(
          `EXPLAIN QUERY PLAN
           SELECT session_id, workspace_id, title, memory_paused, persona_override, last_seen_at, summary
           FROM sessions
           WHERE archived = 0 AND memory_paused = 0 AND last_seen_at >= 0
           ORDER BY last_seen_at DESC
           LIMIT 5`,
        )
        .all() as Array<{ detail: string }>
      const planText = plan.map(p => p.detail).join(' ')
      assert.ok(
        planText.includes('idx_sessions_recent'),
        `Expected query plan to use idx_sessions_recent, got: ${planText}`,
      )
      assert.ok(!planText.includes('SCAN sessions'), `Must not full-scan sessions table: ${planText}`)

      const pitfallPlan = db
        .prepare(
          `EXPLAIN QUERY PLAN
           SELECT * FROM memories
           WHERE profile = 'default' AND status = 'active' AND category = 'pitfall' AND paused = 0
           ORDER BY importance DESC LIMIT 80`,
        )
        .all() as Array<{ detail: string }>
      const pitfallPlanText = pitfallPlan.map(p => p.detail).join(' ')
      assert.ok(
        pitfallPlanText.includes('idx_memories_pitfall'),
        `Expected pitfall query plan to use idx_memories_pitfall, got: ${pitfallPlanText}`,
      )
    } finally {
      db.close()
      rmSync(tmpDir, { recursive: true, force: true })
    }

    // Also verify live busy_timeout PRAGMA on a fresh MemoryStore instance
    const liveSvc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const bt = (liveSvc.store as unknown as { db: DatabaseSync }).db
        .prepare('PRAGMA busy_timeout')
        .get() as { timeout?: number; busy_timeout?: number }
      const val = bt.timeout ?? bt.busy_timeout
      assert.equal(val, 5000, `Expected PRAGMA busy_timeout = 5000, got ${val}`)
    } finally {
      await liveSvc.dispose()
    }
  })

  it('5. guards multi-plugin coexistence, fixes client.js SPA routing & passes all Web UI gates', async () => {
    // 5a. tools/post-execute must NOT append duplicate [避坑提醒] when another plugin already attached [Antibody] or [避坑提醒]
    const ctx = new Context()
    ctx.provide('soul' as never, { active: true } as never)
    const fork = ctx.plugin(
      MemoryCortexPlugin,
      resolveConfig({
        dbPath: ':memory:',
        workspaceRoot: '/repos/v124-coexist',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: false, standalone: false },
      }),
    )
    await fork

    try {
      const svc = ctx.get('memoryCortex')!
      assert.ok(
        svc.getCoexistingPlugins?.().includes('dsh-soul'),
        'Expected read-only detection of coexisting soul service',
      )

      await svc.save({
        tier: 'L2',
        category: 'pitfall',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '端口占用冲突',
        content: 'Error: EADDRINUSE address already in use 127.0.0.1:7999',
        pitfallTrigger: 'Error: EADDRINUSE address already in use 127.0.0.1:7999',
        pitfallFix: '释放占用端口或改用 0 自动分配端口',
      })

      const alreadyTagged = (await (ctx as unknown as { waterfall: (...args: unknown[]) => Promise<unknown> }).waterfall(
        'tools/post-execute',
        { name: 'run_shell', args: { cmd: 'npm start' }, cwd: '/repos/v124-coexist', sessionId: 's-dup' },
        { isError: true, content: [{ type: 'text', text: 'Error: EADDRINUSE address already in use 127.0.0.1:7999' }] },
        async () => ({
          kind: 'accept',
          content: [{ type: 'text', text: 'Error: EADDRINUSE\n[Antibody] Another plugin already warned you.' }],
        }),
      )) as { content: Array<{ text: string }> }
      const joined = alreadyTagged.content.map(c => c.text).join('\n')
      assert.ok(!joined.includes('[避坑提醒]'), 'Must skip appending duplicate pitfall cue when [Antibody] is already present')
    } finally {
      await fork.dispose()
    }

    // 5b. client.js SPA route without <base> tag must anchor to /dsh-memory-cortex/... (NOT /settings/plugins/dsh-memory-cortex/...)
    const clientCode = readFileSync(join(process.cwd(), 'dist', 'client.js'), 'utf8')
    type LoadedSpec = { id: string; factory: (req: (id: string) => unknown) => Record<string, unknown> }
    let loadedSpec: LoadedSpec | null = null
    const sandbox: Record<string, unknown> = {
      URL,
      window: {
        __ModuleLoader__: {
          load(spec: LoadedSpec) {
            loadedSpec = spec
          },
        },
      },
      location: { pathname: '/settings/plugins/dsh-memory-cortex', origin: 'http://127.0.0.1:3000' },
      document: {
        baseURI: 'http://127.0.0.1:3000/settings/plugins/dsh-memory-cortex',
        querySelector: () => null,
        documentElement: {
          getAttribute: () => 'dark',
          classList: { contains: () => false },
        },
      },
    }
    vm.runInNewContext(clientCode, sandbox)
    const spec = loadedSpec as unknown as LoadedSpec
    assert.ok(spec)
    const mockReact = {
      createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }),
      useState: (init: unknown) => [init, () => {}],
      useRef: (init: unknown) => ({ current: init }),
      useEffect: () => {},
    }
    const mod = spec.factory((id: string) => {
      if (id === 'react') return mockReact
      throw new Error(`Unexpected require(${id})`)
    })
    const Panel = mod['MemoryEmbeddedPanel'] as (props: { fullPage?: boolean }) => {
      children: Array<{ type: string; props: { src?: string } }>
    }
    const tree = Panel({ fullPage: false })
    const iframe = tree.children.find(c => c.type === 'iframe')
    assert.ok(iframe?.props.src)
    assert.ok(
      iframe!.props.src!.startsWith('/dsh-memory-cortex/?'),
      `SPA route must anchor iframe to /dsh-memory-cortex/?..., got: ${iframe!.props.src}`,
    )

    // 5c. Web UI 4-gate check (ZH/EN parity, 0 banned jargon incl. Write-Behind/SQLITE_BUSY/WAL/SPA, 0 emoji, valid vm.Script)
    const cfg = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      webUi: { port: 0 },
    })
    const uiSvc = new MemoryCortexService(cfg)
    const webUi = new MemoryWebUiServer(uiSvc, cfg)
    const uiUrl = await webUi.start()
    try {
      assert.deepEqual(Object.keys(WEBUI_I18N.zh).sort(), Object.keys(WEBUI_I18N.en).sort())
      for (const lang of ['zh', 'en'] as const) {
        for (const [k, val] of Object.entries(WEBUI_I18N[lang])) {
          assert.ok(!DECORATIVE_EMOJI_RE.test(val), `Emoji leaked in ${lang}.${k}`)
          for (const term of BANNED_JARGON) {
            assert.ok(!val.includes(term), `Jargon "${term}" leaked in ${lang}.${k}: ${val}`)
          }
        }
        const html = await (await fetch(`${uiUrl}/?lang=${lang}`)).text()
        assert.ok(
          html.includes('<textarea id="soulCustomSeedInput"'),
          `Expected multi-line textarea for soulCustomSeedInput in ${lang} HTML`,
        )
        const match = html.match(/<script>([\s\S]*?)<\/script>/)
        assert.ok(match)
        assert.doesNotThrow(() => new vm.Script(match[1]!, { filename: `v124-${lang}.js` }))
        for (const term of BANNED_JARGON) {
          assert.ok(!html.includes(term), `Jargon "${term}" leaked in rendered ${lang} HTML`)
        }
      }

      // 5d. Session summary sanitization: strips <thinking>, Markdown noise, and AI process-narration openers
      assert.equal(
        buildLocalSessionSummary('<thinking>**Planning next priorities from review****Assessing...'),
        null,
      )
      assert.equal(
        buildLocalSessionSummary('', '我看一下这条报错对应的会话记录：先定位它出现在哪次运行、那个 `tool_use` 后面到底缺了什么'),
        null,
      )
      assert.equal(
        buildLocalSessionSummary('', '删不掉的话，说明锁确实还捏在某个进程手里'),
        null,
      )
      assert.equal(
        buildLocalSessionSummary(
          '',
          '<thinking>Inspecting logs</thinking>\n我看一下这条报错对应的会话记录。最终定位是端口被占用，改为动态端口即可恢复。',
        ),
        '最终定位是端口被占用，改为动态端口即可恢复',
      )
      assert.equal(
        cleanSessionSummaryText('<thinking>hidden</thinking> **修复** `SQLite` 索引'),
        '修复 SQLite 索引',
      )

      // Legacy dirty summaries in DB are filtered out of both working context and /api/preview
      uiSvc.registerSession({ sessionId: 's-dirty-think', workspaceId: uiSvc.workspaceId, title: '旧会话1' })
      uiSvc.store.updateSessionSummary('s-dirty-think', '<thinking>**Planning next priorities from review')
      uiSvc.registerSession({ sessionId: 's-dirty-proc', workspaceId: uiSvc.workspaceId, title: '旧会话2' })
      uiSvc.store.updateSessionSummary('s-dirty-proc', '我看一下这条报错对应的会话记录：先定位它出现在哪次运行')
      uiSvc.registerSession({ sessionId: 's-clean-ok', workspaceId: uiSvc.workspaceId, title: '部署排查' })
      uiSvc.store.updateSessionSummary('s-clean-ok', '排查并修复了端口占用导致的启动失败问题')

      const working = uiSvc.renderWorkingContext(uiSvc.workspaceId, undefined, 's-current')
      assert.ok(!working.includes('<thinking>'), 'Dirty <thinking> summary must be filtered from workingContext')
      assert.ok(!working.includes('我看一下这条报错'), 'Process narration summary must be filtered from workingContext')
      assert.ok(working.includes('排查并修复了端口占用导致的启动失败问题'), 'Clean session summary must still appear')

      const previewRes = await fetch(`${uiUrl}/api/preview?folderKey=${encodeURIComponent(uiSvc.workspaceId)}&sessionId=s-current`)
      const previewJson = (await previewRes.json()) as {
        recentSessions: Array<{ sessionId: string; summary: string }>
        injectionSummary?: { usedTokens: number; capTokens: number; recentSessionsTokens: number }
        rawInjectedText?: string
      }
      assert.equal(previewJson.recentSessions.length, 1)
      assert.equal(previewJson.recentSessions[0]?.sessionId, 's-clean-ok')
      assert.ok(previewJson.injectionSummary && previewJson.injectionSummary.capTokens > 0)
      assert.ok(typeof previewJson.rawInjectedText === 'string' && previewJson.rawInjectedText.includes('排查并修复了端口占用'))

      const ovRes = await fetch(`${uiUrl}/api/overview?folder=${encodeURIComponent(uiSvc.workspaceId)}`)
      const ovJson = (await ovRes.json()) as {
        health: { usedTokens?: number; capTokens?: number; breakdown?: { recentSessionsTokens: number } }
      }
      assert.ok(typeof ovJson.health.usedTokens === 'number' && typeof ovJson.health.capTokens === 'number')
      assert.ok(ovJson.health.breakdown && typeof ovJson.health.breakdown.recentSessionsTokens === 'number')

      // 5e. Hybrid 3-tier session summary: fact-based local synthesis (0 tokens) + Smart-mode wrap-up polish
      assert.equal(
        buildFactBasedSessionSummary(
          [
            { title: '轻松接梗瞬间', category: 'experience', tags: ['soul-highlight'] },
            { title: '改用动态端口启动', category: 'decision' },
            { title: '端口占用冲突避坑', category: 'pitfall' },
          ],
          '原始兜底',
        ),
        '端口占用冲突避坑；改用动态端口启动',
      )

      // Fast mode: fact-based summary synthesis runs with 0 LLM calls
      let smartCalls = 0
      const smartSvc = new MemoryCortexService(
        resolveConfig({
          dbPath: ':memory:',
          metabolism: { maintenanceIntervalMs: 0 },
          smart: { cooldownMs: 0, maxCallTokens: 800 },
        }),
        {
          completeJson: async (sys) => {
            smartCalls += 1
            if (sys.includes('主题+结论') || sys.includes('topic + outcome')) {
              return JSON.stringify({ summary: '统一改用 pnpm 管理依赖并完成构建验证' })
            }
            return '[]'
          },
        },
      )
      try {
        smartSvc.setEngineMode('fast')
        smartSvc.registerSession({ sessionId: 's-fast-fact', workspaceId: smartSvc.workspaceId, title: '依赖迁移' })
        await smartSvc.distillTurn({
          sessionId: 's-fast-fact',
          workspaceId: smartSvc.workspaceId,
          profile: smartSvc.profile,
          userText: '以后统一使用 pnpm 来管理这个项目的依赖，不要用 npm 了。',
          assistantText: '好的，已经切到 pnpm。',
          forcePersistence: true,
        })
        assert.equal(smartCalls, 0, 'Fast mode must make 0 LLM calls for session summary')
        const fastSess = smartSvc.store.getSession('s-fast-fact')
        assert.ok(fastSess?.summary?.includes('pnpm'), `Expected fact-based summary in Fast mode, got: ${fastSess?.summary}`)

        // Smart mode: wrap-up polish runs on forcePersistence and updates session summary cleanly
        smartSvc.setEngineMode('smart')
        smartSvc.registerSession({ sessionId: 's-smart-wrap', workspaceId: smartSvc.workspaceId, title: '构建升级' })
        await smartSvc.distillTurn({
          sessionId: 's-smart-wrap',
          workspaceId: smartSvc.workspaceId,
          profile: smartSvc.profile,
          userText: '帮我把整个项目的构建流程统一改成 pnpm，并且把旧的 lock 文件都清理掉，确保 CI 也能通过。',
          assistantText: '已完成 pnpm 切换并验证构建通过。',
          forcePersistence: true,
        })
        assert.ok(smartCalls >= 1, 'Smart mode wrap-up should invoke bounded LLM polish')
        const smartSess = smartSvc.store.getSession('s-smart-wrap')
        assert.equal(smartSess?.summary, '统一改用 pnpm 管理依赖并完成构建验证')
      } finally {
        await smartSvc.dispose()
      }
    } finally {
      await webUi.stop()
      await uiSvc.dispose()
    }
  })
})
