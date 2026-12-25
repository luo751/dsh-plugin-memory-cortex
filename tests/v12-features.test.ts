import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import * as MemoryCortexPlugin from '../src/index.js'
import type { DshWebServerRoute } from '../src/types.js'

describe('v1.2.0 Features (AI View Preview, Review Gate, Tags, Backup/Export)', () => {
  it('supports review-before-save gate, approve/reject/approve-all, AI view preview, tag filter, and JSON/MD export-import', async () => {
    const ctx = new Context()
    const routes: DshWebServerRoute[] = []
    ctx.provide('webServer', {
      register(route: DshWebServerRoute) {
        routes.push(route)
        return () => {}
      },
    })

    const fork = ctx.plugin(
      MemoryCortexPlugin,
      MemoryCortexPlugin.resolveConfig({
        dbPath: ':memory:',
        profile: 'v12-test',
        workspaceRoot: 'C:\\Users\\demo\\Documents\\deepseek-harness\\default-workspace',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: true, standalone: false },
      }),
    )
    await fork

    const cortex = ctx.get('memoryCortex')!
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      void routes[0]!.handler(req, res)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as AddressInfo).port
    const base = `http://127.0.0.1:${port}/dsh-memory-cortex`

    try {
      // 1. Enable review-before-save via API
      const reviewToggleRes = await fetch(`${base}/api/review-setting`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true }),
      })
      assert.equal(reviewToggleRes.status, 200)
      assert.equal(cortex.getReviewBeforeSave(), true)

      // 2. Auto-distill turn should queue in pending_reviews instead of writing active memories
      await cortex.distillTurn({
        sessionId: 's-review',
        workspaceId: cortex.workspaceId,
        profile: cortex.profile,
        userText: '请记住：以后所有技术方案先给总结再给步骤，不要废话。',
        assistantText: '好的，我已记住：所有技术方案先给总结再给步骤，保持精炼直接。',
      })
      const pending = cortex.listPendingReviews()
      assert.ok(pending.length >= 1, 'Expected distilled note to enter pending review queue')
      assert.equal(
        cortex.list({ status: 'active' }).length,
        0,
        'Active memories must remain untouched while review gate is enabled',
      )

      // 3. Approve first pending review via API
      const approveRes = await fetch(`${base}/api/reviews/${encodeURIComponent(pending[0]!.id)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'approve' }),
      })
      assert.equal(approveRes.status, 200)
      assert.ok(cortex.list({ status: 'active' }).length >= 1)

      // 4. Save tagged memories and verify tag filtering + topTags in overview
      const tagSaveRes = await fetch(`${base}/api/memories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          group: 'experience',
          scope: 'global',
          title: '发布前检查脚本',
          content: '每次发版前先运行类型检查和全部单元测试，确保构建产物是最新状态。',
          tags: '发布流程, 质量检查',
        }),
      })
      assert.equal(tagSaveRes.status, 201)
      const savedCard = (await tagSaveRes.json()) as { item: { tags: string[] } }
      assert.deepEqual(savedCard.item.tags, ['发布流程', '质量检查'])

      const ovRes = await fetch(`${base}/api/overview?lang=zh`)
      const ov = (await ovRes.json()) as {
        topTags: Array<{ tag: string; count: number }>
        tagsByGroup: Record<string, Array<{ tag: string; count: number }>>
      }
      assert.ok(ov.topTags.some(t => t.tag === '发布流程'))
      assert.ok(ov.tagsByGroup['experience']!.some(t => t.tag === '发布流程'))
      assert.equal(ov.tagsByGroup['project']!.some(t => t.tag === '发布流程'), false)

      const filteredRes = await fetch(`${base}/api/memories?group=experience&tag=${encodeURIComponent('发布流程')}`)
      const filtered = (await filteredRes.json()) as { items: Array<{ title: string }> }
      assert.equal(filtered.items.length, 1)
      assert.equal(filtered.items[0]!.title, '发布前检查脚本')

      // 5. Preview AI View (with simulated question recall)
      const previewRes = await fetch(`${base}/api/preview?q=${encodeURIComponent('发布前')}&lang=zh`)
      assert.equal(previewRes.status, 200)
      const preview = (await previewRes.json()) as {
        pinnedItems: unknown[]
        workingItems: unknown[]
        recalledItems: Array<{ title: string }>
      }
      assert.ok(Array.isArray(preview.pinnedItems))
      assert.ok(preview.recalledItems.some(i => i.title === '发布前检查脚本'))

      // 6. Export Markdown and JSON, then verify JSON import endpoint
      const mdRes = await fetch(`${base}/api/export?format=md&lang=zh`)
      assert.equal(mdRes.status, 200)
      const mdText = await mdRes.text()
      assert.ok(mdText.includes('# 记忆导出'))
      assert.ok(mdText.includes('发布前检查脚本'))

      const jsonRes = await fetch(`${base}/api/export?format=json&lang=zh`)
      assert.equal(jsonRes.status, 200)
      const backupJson = await jsonRes.text()
      assert.ok(backupJson.includes('发布前检查脚本'))

      const importRes = await fetch(`${base}/api/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonText: backupJson }),
      })
      assert.equal(importRes.status, 200)
      const importData = (await importRes.json()) as { imported: number; message: string }
      assert.ok(typeof importData.imported === 'number')
      assert.ok(importData.message.length > 0)
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await fork.dispose()
    }
  })
})
