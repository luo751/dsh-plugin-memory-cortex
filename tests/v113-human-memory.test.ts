import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { inferTtlDays } from '../src/distiller.js'
import { createMemoryTools, MemoryCortexService, resolveConfig, TurnCapture } from '../src/index.js'
import { MemoryWebUiServer } from '../src/webui.js'

describe('v1.13.0 Human-Like Memory Upgrades (Progressive Disclosure, Expiry, Pre-Compaction, Links, Open Loops)', () => {
  it('applies progressive disclosure on recall (top-2 full, rest compact index) and expands via memory_search(ids)', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const savedIds: string[] = []
      const topics = [
        ['数据库索引设计', '联合索引遵循最左前缀原则，避免在索引列上使用函数计算。'],
        ['数据库连接池调优', '合理设置最大连接数与空闲超时，防止突发流量打满数据库。'],
        ['数据库慢查询分析', '定期开启慢查询日志并用执行计划定位全表扫描问题。'],
        ['数据库分库分表方案', '按订单时间或用户哈希分片，减少单表写入锁竞争。'],
        ['数据库读写分离架构', '查询报表路由到只读副本，主库专注处理事务写入。'],
      ] as const
      for (const [title, content] of topics) {
        const res = await svc.save({
          tier: 'L2',
          category: 'experience',
          scope: 'global',
          title,
          content,
        })
        savedIds.push(res.record.id)
      }

      const recall = await svc.buildRecallReminder({
        sessionId: 'sess-prog',
        workspaceId: svc.workspaceId,
        query: '数据库 索引 连接池 慢查询 分库分表 读写分离',
        turn: 1,
      })
      assert.ok(recall.text)
      assert.ok(recall.text.includes('|index|'), 'Extra hits beyond top 2 must render as compact index lines')
      assert.ok(recall.text.includes('today'), 'Dynamic recall should carry natural relative time cues')

      // Expand full content via memory_search({ ids })
      const searchTool = createMemoryTools(svc).find(t => t.name === 'memory_search')!
      const expanded = (await searchTool.execute(
        { ids: [savedIds[4]!] },
        { sessionId: 'sess-prog' },
      )) as { count: number; items: Array<{ id: string; content?: string }> }
      assert.equal(expanded.count, 1)
      assert.equal(expanded.items[0]!.id, savedIds[4])
      assert.ok(expanded.items[0]!.content?.includes('查询报表路由到只读副本'))
    } finally {
      await svc.dispose()
    }
  })

  it('auto-expires temporary memories (ttlDays / inferTtlDays), excludes them from recall, and auto-trashes on maintenance', async () => {
    assert.equal(inferTtlDays('今天要把 PPT 交了', 'todo'), 1)
    assert.equal(inferTtlDays('这周临时用这个测试地址', 'decision'), 7)
    assert.equal(inferTtlDays('永远不要删测试文件', 'rule'), null)

    const cfg = resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } })
    const svc = new MemoryCortexService(cfg)
    const webUi = new MemoryWebUiServer(svc, cfg)
    try {
      const now = Date.now()
      // L0 rule ignores ttlDays (never expires)
      const perm = await svc.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        title: '永久规范',
        content: '始终保持输出清晰直接。',
        ttlDays: 1,
      })
      assert.equal(perm.record.expiresAt, null)

      // Expired L1 temporary note
      const expired = await svc.save({
        tier: 'L1',
        category: 'todo',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '昨天到期的临时待办',
        content: '临时提交一份测试报表。',
        expiresAt: now - 10_000,
      })

      assert.ok(!svc.list({ category: 'todo' }).some(r => r.id === expired.record.id))
      assert.ok(!svc.renderWorkingContext().includes('昨天到期的临时待办'))

      const maint = svc.runMaintenance(now)
      assert.equal(maint.archived, 1)
      assert.equal(svc.getById(expired.record.id)?.status, 'trashed')

      // Web UI returns expiryLabel for active temporary memory
      const url = await webUi.start()
      const createRes = await fetch(`${url}/api/memories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '本周待办',
          content: '本周完成实验报告整理。',
          group: 'project',
          scope: 'folder',
          folderKey: svc.workspaceId,
          ttlDays: 7,
        }),
      })
      assert.equal(createRes.status, 201)
      const created = (await createRes.json()) as { item: { expiresAt: number | null; expiryLabel: string | null } }
      assert.ok(created.item.expiresAt && created.item.expiryLabel?.includes('7'))
    } finally {
      await webUi.stop()
      await svc.dispose()
    }
  })

  it('rescues rolling conversation context on DSH compaction/* events (Pre-Compaction Flush)', async () => {
    const flushed: Array<{ sessionId: string; userText: string; assistantText: string }> = []
    const capture = new TurnCapture({
      onCompaction: info => flushed.push(info),
    })

    const fakeSession = { id: 'sess-long', cwd: process.cwd(), header: { origin: 'main' } }
    capture.onSessionEvent(fakeSession, {
      type: 'user/message',
      data: { source: { kind: 'user' }, content: '请记住：发布前必须先检查版本号。' },
    })
    capture.onSessionEvent(fakeSession, {
      type: 'assistant/message',
      data: { message: { content: '好的，已记下发布前检查版本号的规矩。' } },
    })
    // Normal turn flush clears per-turn buffer, NOT rolling compaction buffer
    const turn = capture.flush(fakeSession)
    assert.ok(turn?.userText.includes('检查版本号'))

    capture.onSessionEvent(fakeSession, {
      type: 'compaction/start',
      data: {},
    })
    assert.equal(flushed.length, 1)
    assert.ok(flushed[0]!.userText.includes('检查版本号'))
  })

  it('builds associative memory links, surfaces related items on recall, and preserves L0 byte-stability with open-loop todo', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      await svc.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        title: '稳定常驻规则',
        content: '每次回答先给重点。',
      })
      const p1 = svc.renderPinnedSection()

      // Two memories in the same session auto-link in memory_links
      const memA = await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'global',
        title: 'Nginx 反向代理配置',
        content: '反向代理需要保留 Host 和 X-Forwarded-For 请求头。',
        sourceSessionId: 'sess-origin',
      })
      const memB = await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'global',
        title: '证书自动续签安排',
        content: '每月一日凌晨检查并更新线上域名加密凭证。',
        sourceSessionId: 'sess-origin',
      })
      const related = svc.getRelatedMemories(memA.record.id)
      assert.ok(related.some(r => r.id === memB.record.id), 'Same-session memories should auto-link')

      // Recent unfinished todo surfaces gently on turn 1 of a new session
      await svc.save({
        tier: 'L1',
        category: 'todo',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '整理周会演示幻灯片',
        content: '下周一例会前把进度图表放进演示文稿。',
      })

      const recall = await svc.buildRecallReminder({
        sessionId: 'sess-fresh',
        workspaceId: svc.workspaceId,
        query: 'Nginx 反向代理请求头',
        turn: 1,
      })
      assert.ok(recall.text)
      assert.ok(recall.text.includes('|related|'), 'Associative recall should pull linked memory')
      assert.ok(
        recall.text.includes('|open-todo|') || recall.text.includes('整理周会演示幻灯片'),
        'Turn 1 should surface recent unfinished todo',
      )

      // L0 stays 100% byte-identical (no relative timestamps injected into L0)
      assert.equal(svc.renderPinnedSection(), p1)
    } finally {
      await svc.dispose()
    }
  })

  it('recalls user profile memory on natural self-reference questions like "我是谁" / "who am i"', async () => {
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
        category: 'experience',
        scope: 'global',
        title: '用户刘俊豪（25物联网一班）',
        content: '用户姓名：刘俊豪。学号：20251204061022。班级：25物联网一班。宿舍：209宿舍。舍友：刘航岐、刘亚萱、李搁、李孜洽、孟令焜。称呼偏好：请称呼其为「主人」。',
        tags: ['姓名', '称呼', '偏好', '学号', '班级', '宿舍', '舍友'],
      })

      for (const q of ['我是谁', '我叫什么', '你记得我吗', '我几班', 'who am i']) {
        const hits = await svc.search({
          query: q,
          workspaceId: svc.workspaceId,
          tiers: ['L1', 'L2'],
          limit: 5,
          recordHits: false,
        })
        assert.ok(hits.length >= 1, `Expected profile memory recall for "${q}"`)
        assert.ok(hits[0]!.record.title.includes('刘俊豪'), `Unexpected top hit for "${q}"`)
      }

      const url = await webUi.start()
      const previewRes = await fetch(`${url}/api/preview?q=${encodeURIComponent('我是谁')}&lang=zh`)
      const preview = (await previewRes.json()) as { recalledItems: Array<{ title: string }> }
      assert.ok(preview.recalledItems.some(i => i.title.includes('刘俊豪')))
    } finally {
      await webUi.stop()
      await svc.dispose()
    }
  })
})
