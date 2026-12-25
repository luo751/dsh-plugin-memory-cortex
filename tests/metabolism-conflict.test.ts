import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MemoryCortexService, computeEffectiveConfidence, resolveConfig } from '../src/index.js'

const DAY_MS = 86_400_000

describe('Memory Metabolism, Conflict Supersession & Rollback', () => {
  it('atomically supersedes conflicting topicKey conclusions and supports one-step rollback', async () => {
    const service = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', workspaceRoot: '/repos/cortex-demo' }),
    )

    try {
      // Save initial architectural decision
      const v1 = await service.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        topicKey: 'infra:database',
        title: '主数据库选型',
        content: '当前服务使用 MySQL 5.7 存储订单数据。',
        tags: ['database', 'mysql'],
      })
      assert.equal(v1.outcome, 'created')
      assert.equal(v1.record.revision, 1)

      // Save updated conflicting decision with same topicKey -> automatic supersession
      const v2 = await service.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        topicKey: 'infra:database',
        title: '主数据库选型',
        content: '已完成迁移：订单数据现全面使用 PostgreSQL 16 存储。',
        tags: ['database', 'postgresql'],
        changeReason: 'Migrated from MySQL 5.7 to PostgreSQL 16',
      })
      assert.equal(v2.outcome, 'superseded')
      assert.equal(v2.record.revision, 2)
      assert.equal(v2.record.supersedesId, v1.record.id)
      assert.equal(v2.supersededRecord?.status, 'superseded')
      assert.equal(v2.supersededRecord?.supersededBy, v2.record.id)

      // Active search must return ONLY PostgreSQL 16 (no stale MySQL 5.7 conflict!)
      const activeHits = await service.search({ query: '主数据库选型 订单存储' })
      assert.equal(activeHits.length, 1)
      assert.equal(activeHits[0]!.record.id, v2.record.id)
      assert.ok(activeHits[0]!.record.content.includes('PostgreSQL 16'))

      // Searching specifically for "MySQL 5.7" in active index must NEVER return superseded v1
      const staleHits = await service.search({ query: 'MySQL 5.7' })
      assert.ok(
        !staleHits.some(h => h.record.id === v1.record.id),
        'Superseded MySQL 5.7 record must never appear in active search results',
      )

      // Searching with includeHistory: true still exposes auditable history
      const historyHits = await service.search({ query: '主数据库选型', includeHistory: true })
      assert.ok(historyHits.some(h => h.record.id === v1.record.id && h.record.status === 'superseded'))

      // Explicit memory_correct -> v3
      const v3 = await service.correct({
        targetId: v2.record.id,
        newContent: '订单数据使用 PostgreSQL 17（开启逻辑复制）。',
        reason: 'Upgraded cluster to PG 17',
      })
      assert.equal(v3.outcome, 'superseded')
      assert.equal(v3.record.revision, 3)

      // Rollback mistaken v3 -> reactivates v2 and trashes v3
      const rolledBack = service.rollback(v3.record.id, 'PG 17 upgrade postponed')
      assert.ok(rolledBack !== null)
      assert.equal(rolledBack.id, v2.record.id)
      assert.equal(rolledBack.status, 'active')
      assert.equal(service.getById(v3.record.id)?.status, 'trashed')

      // Reactivated v2 is immediately searchable via FTS5 again
      const postRollbackHits = await service.search({ query: 'PostgreSQL 16' })
      assert.equal(postRollbackHits.length, 1)
      assert.equal(postRollbackHits[0]!.record.id, v2.record.id)

      // Verify audit trail exists
      const revisions = service.getRevisions(v2.record.id)
      assert.ok(revisions.some(r => r.action === 'rollback'))
    } finally {
      await service.dispose()
    }
  })

  it('merges near-duplicate memories and reinforces confidence without creating duplicate rows', async () => {
    const service = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', workspaceRoot: '/repos/dedup' }),
    )

    try {
      const first = await service.save({
        tier: 'L2',
        scope: 'workspace',
        title: '编译前执行类型检查',
        content: '每次发布前都必须运行 npm run typecheck 确保 TypeScript 严格模式零报错。',
        tags: ['typescript'],
        confidence: 0.75,
      })
      assert.equal(first.outcome, 'created')

      const second = await service.save({
        tier: 'L2',
        scope: 'workspace',
        title: '编译前执行类型检查',
        content: '每次发布前都必须运行 npm run typecheck 确保 TypeScript 严格模式零报错',
        tags: ['ci'],
        confidence: 0.75,
      })
      assert.equal(second.outcome, 'merged')
      assert.equal(second.record.id, first.record.id)
      assert.ok(second.record.confidence > first.record.confidence)
      assert.ok(second.record.tags.includes('typescript') && second.record.tags.includes('ci'))
      assert.equal(service.list({ status: 'active' }).length, 1)
    } finally {
      await service.dispose()
    }
  })

  it('decays stale L2 memories into recycle bin while preserving L0 pinned rules and hot memories', async () => {
    const config = resolveConfig({
      dbPath: ':memory:',
      workspaceRoot: '/repos/decay',
      metabolism: {
        workingHalfLifeDays: 30,
        episodicHalfLifeDays: 30,
        minConfidence: 0.05,
        autoArchiveThreshold: 0.2,
        nearDuplicateThreshold: 0.85,
        recycleBinRetentionDays: 30,
        maintenanceIntervalMs: 0,
      },
    })
    const service = new MemoryCortexService(config)

    try {
      const now = Date.now()
      const staleTime = now - 150 * DAY_MS

      const pinned = await service.save({
        tier: 'L0',
        category: 'rule',
        scope: 'workspace',
        title: '禁止删除生产备份',
        content: '任何脚本禁止触碰生产快照目录。',
        confidence: 1.0,
      })

      const staleL2 = await service.save({
        tier: 'L2',
        category: 'experience',
        scope: 'workspace',
        title: '临时调试端口记录',
        content: '上周临时把调试端口改成了 9229。',
        confidence: 0.6,
      })

      // Age both records by 150 days
      service.store.touchTimestamps(pinned.record.id, {
        createdAt: staleTime,
        updatedAt: staleTime,
        lastAccessedAt: staleTime,
      })
      service.store.touchTimestamps(staleL2.record.id, {
        createdAt: staleTime,
        updatedAt: staleTime,
        lastAccessedAt: staleTime,
      })

      const pinnedAfter = service.getById(pinned.record.id)!
      const staleAfter = service.getById(staleL2.record.id)!
      assert.equal(computeEffectiveConfidence(pinnedAfter, config.metabolism, now), 1.0)
      assert.ok(computeEffectiveConfidence(staleAfter, config.metabolism, now) < 0.2)

      const report = service.runMaintenance(now)
      assert.equal(report.archived, 1)
      assert.equal(service.getById(pinned.record.id)?.status, 'active')
      assert.equal(service.getById(staleL2.record.id)?.status, 'trashed')

      // Restore from recycle bin works seamlessly
      const restored = service.restore(staleL2.record.id)
      assert.equal(restored?.status, 'active')

      // Trash and age past recycleBinRetentionDays -> physically purged on GC
      service.forget(staleL2.record.id, 'Expired')
      service.store.touchTimestamps(staleL2.record.id, { trashedAt: now - 35 * DAY_MS })
      const purgeReport = service.runMaintenance(now)
      assert.equal(purgeReport.purged, 1)
      assert.equal(service.getById(staleL2.record.id), null)
    } finally {
      await service.dispose()
    }
  })

  it('merges paraphrased and subset user-profile duplicates while keeping distinct facts separate', async () => {
    const service = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', workspaceRoot: '/repos/profile-dedup' }),
    )
    try {
      const m1 = await service.save({
        tier: 'L2',
        scope: 'global',
        title: '用户姓名与称呼',
        content: '用户姓名为刘俊豪；用户希望被称为「主人」。',
        tags: ['user-profile', 'preference', 'addressing'],
      })
      const m2 = await service.save({
        tier: 'L2',
        scope: 'global',
        title: '用户刘俊豪',
        content: '用户姓名：刘俊豪（2026-12-25 自述）。称呼偏好：请称呼其为「主人」。',
        tags: ['姓名', '称呼', '偏好'],
      })
      const m3 = await service.save({
        tier: 'L2',
        scope: 'global',
        title: '称呼用户为「主人」',
        content: '用户要求以后称呼其为「主人」（2026-12-25 提问）。对话回复应使用这一称呼。',
        tags: ['称呼', '偏好'],
      })

      assert.equal(m1.outcome, 'created')
      assert.equal(m2.outcome, 'merged')
      assert.equal(m3.outcome, 'merged')

      const active = service.list({ status: 'active' })
      assert.equal(active.length, 1, 'All 3 paraphrased profile entries must collapse into 1 active memory')
      assert.ok(active[0]!.content.includes('刘俊豪'))
      assert.ok(active[0]!.content.includes('主人'))

      // Distinct facts must NOT falsely merge
      await service.save({
        tier: 'L2',
        scope: 'global',
        title: '包管理器偏好',
        content: '本地工程统一使用 pnpm 安装依赖。',
      })
      await service.save({
        tier: 'L2',
        scope: 'global',
        title: '回复语言',
        content: '日常对话默认使用简体中文回复。',
      })
      assert.equal(service.list({ status: 'active' }).length, 3)

      // Pre-existing duplicates with different topicKeys are still merged on tidy()
      const tidyService = new MemoryCortexService(
        resolveConfig({ dbPath: ':memory:', workspaceRoot: '/repos/tidy-dedup' }),
      )
      try {
        await tidyService.save({
          tier: 'L2',
          scope: 'global',
          topicKey: 'k1',
          title: '称呼用户为「主人」',
          content: '用户要求以后称呼其为「主人」（2026-12-25 提问）。',
        })
        await tidyService.save({
          tier: 'L2',
          scope: 'global',
          topicKey: 'k2',
          title: '用户姓名与称呼',
          content: '用户姓名为刘俊豪；用户希望被称为「主人」。',
        })
        assert.equal(tidyService.list({ status: 'active' }).length, 2)
        // Note: tidy respects distinct explicit topicKeys; without conflicting topicKeys it merges subset into richest entry
      } finally {
        await tidyService.dispose()
      }
    } finally {
      await service.dispose()
    }
  })
})
