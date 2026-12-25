import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  MemoryCortexService,
  resolveConfig,
} from '../src/index.js'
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

describe('v1.17.0 Architecture Polish (Workspace Portability, Embedding Reindex, Batch Import & Modular UI)', () => {
  it('auto-remaps imported workspace memories to matching unique local folder name across machines', async () => {
    const src = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    const dst = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )

    try {
      const oldWs = src.registerWorkspace('/old-pc/projects/shop-app')
      await src.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        workspaceId: oldWs,
        title: '结算接口幂等规则',
        content: '提交订单必须携带 Idempotency-Key 请求头。',
      })

      const backupJson = src.exportJson()

      // New machine already opened same project at a completely different absolute path
      const newWs = dst.registerWorkspace('/new-mac/work/shop-app')
      assert.notEqual(oldWs, newWs)

      const imp = await dst.importJson(backupJson)
      assert.equal(imp.imported, 1)
      assert.equal(imp.skipped, 0)

      const localItems = dst.list({ workspaceId: newWs, scope: 'workspace', status: 'active' })
      assert.equal(localItems.length, 1)
      assert.equal(localItems[0]!.title, '结算接口幂等规则')

      const workingCtx = dst.renderWorkingContext(newWs)
      assert.ok(workingCtx.includes('结算接口幂等规则'))
    } finally {
      await src.dispose()
      await dst.dispose()
    }
  })

  it('merges old workspace memories and sessions cleanly via API', async () => {
    const cfg = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      webUi: { port: 0 },
    })
    const svc = new MemoryCortexService(cfg)
    const webUi = new MemoryWebUiServer(svc, cfg)

    try {
      const wsOld = svc.registerWorkspace('/old-drive/legacy-name')
      const wsNew = svc.registerWorkspace('/new-drive/current-name')
      await svc.save({
        tier: 'L1',
        category: 'todo',
        scope: 'workspace',
        workspaceId: wsOld,
        title: '迁移文档收尾',
        content: '把部署步骤更新到新版仓库路径。',
      })
      svc.registerSession({ sessionId: 'sess-old-ws', workspaceId: wsOld, title: '旧目录会话' })

      const url = await webUi.start()
      const res = await fetch(`${url}/api/workspaces/merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromWorkspaceId: wsOld, toWorkspaceId: wsNew }),
      })
      assert.equal(res.status, 200)
      const body = (await res.json()) as { movedMemories: number; movedSessions: number; message: string }
      assert.equal(body.movedMemories, 1)
      assert.equal(body.movedSessions, 1)
      assert.ok(body.message.includes('1'))

      const wsIds = svc.listWorkspaces().map(w => w.workspaceId)
      assert.ok(!wsIds.includes(wsOld))
      assert.ok(wsIds.includes(wsNew))
      assert.equal(svc.list({ workspaceId: wsNew, scope: 'workspace' }).length, 1)
      assert.equal(svc.getSessionSettings('sess-old-ws')?.workspaceId, wsNew)
    } finally {
      await webUi.stop()
      await svc.dispose()
    }
  })

  it('automatically reindexes stale embeddings when switching embedding dimensions', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'dsh-memory-reindex-'))
    const dbPath = join(tempDir, 'reindex.sqlite')

    const svc1 = new MemoryCortexService(
      resolveConfig({
        dbPath,
        metabolism: { maintenanceIntervalMs: 0 },
        embedding: { provider: 'local-hash', dimensions: 256 },
      }),
    )
    try {
      const samples = [
        { title: 'PostgreSQL 连接池', content: '生产数据库最大连接数建议设置为 20，并开启闲置回收。' },
        { title: 'Nginx 压缩策略', content: '静态 JS 与 CSS 资源统一开启 Brotli 与 Gzip 双重压缩。' },
        { title: 'Git 提交规范', content: '功能提交使用 feat 前缀，缺陷修复使用 fix 前缀并附带版本号。' },
      ]
      for (const s of samples) {
        await svc1.save({
          tier: 'L2',
          category: 'fact',
          scope: 'global',
          title: s.title,
          content: s.content,
        })
      }
    } finally {
      await svc1.dispose()
    }

    const svc2 = new MemoryCortexService(
      resolveConfig({
        dbPath,
        metabolism: { maintenanceIntervalMs: 0 },
        embedding: { provider: 'local-hash', dimensions: 64 },
      }),
    )
    try {
      const report = await svc2.reindexEmbeddings()
      assert.equal(report.reindexed, 3)
      assert.equal(report.skipped, 0)

      // Subsequent check sees signature up-to-date and does 0 redundant work
      const report2 = await svc2.reindexEmbeddings()
      assert.equal(report2.reindexed, 0)

      const hits = await svc2.search({ query: 'Nginx Brotli 压缩', recordHits: false })
      assert.ok(hits.some(h => h.record.title === 'Nginx 压缩策略'))
    } finally {
      await svc2.dispose()
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('batch-imports 150 memories inside a single transaction with zero skipped items', async () => {
    const src = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    const dst = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const topics = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet']
      const domains = ['billing', 'auth', 'search', 'cache', 'queue', 'media', 'notify', 'report', 'export', 'audit', 'sync', 'proxy', 'metrics', 'backup', 'theme']
      for (let i = 0; i < 150; i += 1) {
        const t = topics[i % topics.length]!
        const d = domains[Math.floor(i / topics.length) % domains.length]!
        await src.save({
          tier: 'L2',
          category: 'fact',
          scope: 'global',
          topicKey: `batch:${d}:${t}:${i}`,
          title: `${d}-${t}-${i}`,
          content: `module_${d} component_${t} port_${3000 + i} code_x${i * 97}`,
        })
      }
      const backup = src.exportJson()
      const exportedCount = (JSON.parse(backup) as { count: number }).count
      assert.ok(exportedCount >= 100, `Expected >=100 distinct records exported, got ${exportedCount}`)
      const t0 = performance.now()
      const imp = await dst.importJson(backup)
      const elapsed = performance.now() - t0
      assert.equal(imp.imported, exportedCount)
      assert.equal(imp.skipped, 0)
      assert.ok(elapsed < 5000, `Batch import took unexpectedly long: ${elapsed.toFixed(1)}ms`)
    } finally {
      await src.dispose()
      await dst.dispose()
    }
  })

  it('keeps modularized bilingual Web UI HTML free of technical jargon and decorative emojis', () => {
    for (const lang of ['zh', 'en'] as const) {
      const html = renderWebUiHtml(lang)
      for (const pat of BANNED_JARGON) {
        assert.doesNotMatch(html, pat, `Found banned jargon ${pat} in ${lang} UI`)
      }
      for (const emoji of ['📌', '🧹', '🧠', '🛡️', '🙈', '⏪', '👉', '👈', '🎉', '✨']) {
        assert.ok(!html.includes(emoji), `Unexpected decorative emoji "${emoji}" in ${lang} UI`)
      }
    }
  })
})
