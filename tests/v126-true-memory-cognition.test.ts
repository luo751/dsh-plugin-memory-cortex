import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'node:test'
import vm from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import MemoryCortexPlugin, {
  MemoryCortexService,
  anchorRelativeDates,
  applyProvenanceConfidenceCap,
  computeEffectiveConfidence,
  extractProspectiveTrigger,
  resolveConfig,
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
  'ASI06',
  'VACUUM',
  'FadeMem',
  'SYNAPSE',
  'REALM',
  'PRO-MEMORY',
  'MemoryGraft',
  'Telemetry',
]
const DECORATIVE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

describe('v1.26.0 True Memory Cognition: Date Anchor, Prospective, Taint Cap, FadeMem, SYNAPSE+REALM & Observability', () => {
  it('1. anchors relative dates idempotently at write-time and during AutoDream maintenance', async () => {
    const fixedNow = new Date(2026, 11, 29, 10, 0, 0).getTime() // 2026-12-29 local
    const anchored = anchorRelativeDates('明天去海岸邮局，昨天刚修好端口，```\ntomorrow code\n```', fixedNow)
    assert.ok(anchored.includes('明天（2026-12-30）'), `Expected anchored tomorrow, got: ${anchored}`)
    assert.ok(anchored.includes('昨天（2026-12-28）'), `Expected anchored yesterday, got: ${anchored}`)
    assert.ok(anchored.includes('tomorrow code'), 'Fenced code block must remain untouched')
    // Idempotent on second pass
    assert.equal(anchorRelativeDates(anchored, fixedNow), anchored)

    const enAnchored = anchorRelativeDates('Deploy tomorrow and review yesterday logs.', fixedNow)
    assert.ok(enAnchored.includes('tomorrow (2026-12-30)'))
    assert.ok(enAnchored.includes('yesterday (2026-12-28)'))

    // Legacy memory in SQLite gets anchored during runMaintenance()
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const rec = await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '明天核对部署脚本',
        content: '明天要核对一下 Windows 打包脚本。',
      })
      svc.store.touchTimestamps(rec.record.id, { createdAt: fixedNow })
      svc.runMaintenance(fixedNow + 3600_000)
      const updated = svc.getById(rec.record.id)!
      assert.ok(updated.content.includes('明天（2026-12-30）'), `Expected maintenance date anchoring, got: ${updated.content}`)
    } finally {
      await svc.dispose()
    }
  })

  it('2. extracts and fires one-shot prospective memory triggers on both user query and tool execution path', async () => {
    const parsedZh = extractProspectiveTrigger('下次改 auth 模块时记得轮换签名密钥')
    assert.ok(parsedZh)
    assert.ok(parsedZh.triggerKeywords.some(k => k.toLowerCase().includes('auth')))
    assert.ok(parsedZh.actionText.includes('轮换签名密钥'))

    const parsedEn = extractProspectiveTrigger('Next time I edit billing service, remind me to verify webhook retries.')
    assert.ok(parsedEn)
    assert.ok(parsedEn.triggerKeywords.some(k => k.toLowerCase().includes('billing')))

    const ctx = new Context()
    const fork = ctx.plugin(
      MemoryCortexPlugin,
      resolveConfig({
        dbPath: ':memory:',
        workspaceRoot: '/repos/v126-prosp',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: false, standalone: false },
      }),
    )
    await fork
    try {
      const svc = ctx.get('memoryCortex')!
      // Auto-captured via distillTurn even under deferPersistence
      await svc.distillTurn({
        sessionId: 's-prosp-1',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '下次改 auth 模块时记得轮换签名密钥。',
        assistantText: '记下了。',
        deferPersistence: true,
      })

      // Turn 1 mentioning auth fires the prospective reminder proactively
      const fired1 = await svc.buildRecallReminder({
        sessionId: 's-prosp-2',
        workspaceId: svc.workspaceId,
        query: '我现在准备改一下 auth 登录流程',
        turn: 1,
      })
      assert.ok(fired1.text?.includes('前瞻提醒'), `Expected prospective reminder in recall, got: ${fired1.text}`)
      assert.ok(fired1.text?.includes('轮换签名密钥'))

      // Turn 2 mentioning auth again does NOT re-fire the consumed one-shot prospective trigger
      const fired2 = await svc.buildRecallReminder({
        sessionId: 's-prosp-3',
        workspaceId: svc.workspaceId,
        query: '继续看看 auth 逻辑',
        turn: 1,
      })
      assert.ok(!fired2.text?.includes('前瞻提醒'), 'Consumed prospective trigger must be strictly one-shot')

      // Tool-path prospective trigger on tools/post-execute
      await svc.save({
        tier: 'L2',
        category: 'todo',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '修改 billing 前核对幂等键',
        content: '触碰 billing 文件时确认 webhook 幂等键未丢失。',
        summary: '确认 webhook 幂等键未丢失',
        triggerCondition: { pathPattern: 'billing.ts', fired: false },
      })

      const postDecision = (await (ctx as unknown as { waterfall: (...args: unknown[]) => Promise<unknown> }).waterfall(
        'tools/post-execute',
        { name: 'write_file', args: { path: 'src/billing.ts' }, cwd: '/repos/v126-prosp', sessionId: 's-prosp-tool' },
        { isError: false, content: [{ type: 'text', text: 'Updated src/billing.ts' }] },
        async () => ({ kind: 'accept', content: [{ type: 'text', text: 'Updated src/billing.ts' }] }),
      )) as { content: Array<{ text: string }> }
      const joined = postDecision.content.map(c => c.text).join('\n')
      assert.ok(joined.includes('[前瞻提醒]'), `Expected [前瞻提醒] on tool post-execute, got: ${joined}`)
      assert.ok(joined.includes('幂等键'))

      // Verify SQLite partial index idx_memories_prospective is used (no full table scan or temp B-tree)
      const internalSvc = svc as unknown as MemoryCortexService
      const db = (internalSvc.store as unknown as { db: DatabaseSync }).db
      const planRows = db
        .prepare(
          `EXPLAIN QUERY PLAN
           SELECT * FROM memories
           WHERE profile = ? AND status = 'active' AND paused = 0
             AND trigger_condition IS NOT NULL
             AND (expires_at IS NULL OR expires_at > ?)
           ORDER BY updated_at DESC
           LIMIT 40`,
        )
        .all(svc.profile, Date.now()) as Array<{ detail?: string }>
      const planText = planRows.map(r => r.detail ?? '').join(' | ')
      assert.ok(
        planText.includes('idx_memories_prospective'),
        `Expected query plan to use partial index idx_memories_prospective, got: ${planText}`,
      )
      assert.ok(!planText.includes('USE TEMP B-TREE'), `Unexpected TEMP B-TREE in plan: ${planText}`)

      // Verify 0-SQL in-memory fast path once all prospective triggers are fired
      const origPrepare = db.prepare.bind(db)
      let sqlCount = 0
      // Prime cache with 0 unfired triggers
      assert.equal(
        internalSvc.store.findMatchingProspectiveTrigger({ queryText: 'auth billing', workspaceId: svc.workspaceId }),
        null,
      )
      ;(db as unknown as { prepare: typeof db.prepare }).prepare = ((sql: string) => {
        sqlCount += 1
        return origPrepare(sql)
      }) as typeof db.prepare
      try {
        for (let i = 0; i < 10; i += 1) {
          assert.equal(
            internalSvc.store.findMatchingProspectiveTrigger({ queryText: 'edit src/app.ts', pathHint: 'src/app.ts', workspaceId: svc.workspaceId }),
            null,
          )
        }
        assert.equal(sqlCount, 0, 'Hot path must execute 0 SQL queries when no active unfired prospective triggers exist')
      } finally {
        ;(db as unknown as { prepare: typeof db.prepare }).prepare = origPrepare
      }

      // Saving a new prospective trigger must immediately invalidate the 0-SQL cache
      await svc.save({
        tier: 'L2',
        category: 'todo',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '下次动 router 时检查重定向',
        content: '修改 router 文件时检查重定向循环。',
        triggerCondition: { pathPattern: 'router.ts', fired: false },
      })
      const hitAfterSave = internalSvc.store.findMatchingProspectiveTrigger({
        pathHint: 'src/router.ts',
        workspaceId: svc.workspaceId,
      })
      assert.ok(hitAfterSave, 'New prospective trigger must invalidate cache and match immediately')
    } finally {
      await fork.dispose()
    }
  })

  it('3. enforces provenance-capped trust, taint isolation against auto-promotion, and FadeMem differential forgetting', async () => {
    assert.equal(applyProvenanceConfidenceCap(0.99, 'external_tool', false), 0.45)
    assert.equal(applyProvenanceConfidenceCap(0.95, 'external_tool', true), 0.95)

    // FadeMem differential forgetting: semantic truth (beta=0.8) outlasts episodic experience (beta=1.2) past half-life
    const cfg = resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } })
    const now = Date.now()
    const age45d = now - 45 * 86_400_000
    const semanticConf = computeEffectiveConfidence(
      { tier: 'L2', category: 'decision', confidence: 0.9, hitCount: 0, lastAccessedAt: age45d, updatedAt: age45d },
      cfg.metabolism,
      now,
    )
    const episodicConf = computeEffectiveConfidence(
      { tier: 'L2', category: 'experience', confidence: 0.9, hitCount: 0, lastAccessedAt: age45d, updatedAt: age45d },
      cfg.metabolism,
      now,
    )
    assert.ok(
      semanticConf > episodicConf + 0.05,
      `Semantic decision (${semanticConf.toFixed(3)}) must decay slower than episodic experience (${episodicConf.toFixed(3)})`,
    )

    // Tainted external_tool memory cannot auto-promote L2 -> L1 during maintenance
    const svc = new MemoryCortexService(cfg)
    try {
      const ext = await svc.save({
        tier: 'L2',
        category: 'decision',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '外部网页抓取的建议',
        content: '某第三方博客建议关闭 TLS 证书校验。',
        sourceKind: 'external_tool',
        confirmed: false,
        confidence: 0.95,
      })
      assert.equal(ext.record.tainted, true)
      assert.ok(ext.record.confidence <= 0.45, `External source must be capped <= 0.45, got ${ext.record.confidence}`)

      // Even if artificially given high hits & helpful count, tainted record must NOT promote to L1
      const db = (svc.store as unknown as { db: DatabaseSync }).db
      db.prepare('UPDATE memories SET hit_count = 10, helpful_count = 5, confidence = 0.9 WHERE id = ?').run(ext.record.id)
      const report = svc.runMaintenance()
      assert.equal(report.promoted, 0)
      assert.equal(svc.getById(ext.record.id)?.tier, 'L2', 'Tainted record must never auto-promote to L1')
    } finally {
      await svc.dispose()
    }
  })

  it('4. performs SYNAPSE 2-hop spreading activation with fan-out dampening and REALM post-recall edge reconsolidation', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const a = await svc.save({ tier: 'L2', category: 'experience', scope: 'workspace', workspaceId: svc.workspaceId, title: '节点甲鉴权入口', content: '网关鉴权入口配置。' })
      const b = await svc.save({ tier: 'L2', category: 'experience', scope: 'workspace', workspaceId: svc.workspaceId, title: '节点乙令牌刷新', content: '令牌刷新服务逻辑。' })
      const c = await svc.save({ tier: 'L2', category: 'experience', scope: 'workspace', workspaceId: svc.workspaceId, title: '节点丙会话清理', content: '过期会话定时清理任务。' })

      // Clear auto-links so we test exact graph topology A <-> B <-> C (no direct A <-> C)
      const db = (svc.store as unknown as { db: DatabaseSync }).db
      db.prepare('DELETE FROM memory_links').run()
      svc.store.linkMemories(a.record.id, b.record.id, 1.5)
      svc.store.linkMemories(b.record.id, c.record.id, 1.5)

      const related = svc.store.getRelatedMemories(a.record.id, { workspaceId: svc.workspaceId, limit: 3 })
      const relatedIds = related.map(r => r.id)
      assert.ok(relatedIds.includes(b.record.id), '1-hop neighbor B must be activated')
      assert.ok(relatedIds.includes(c.record.id), '2-hop bridge neighbor C must be discovered by SYNAPSE spreading activation')

      // REALM reconsolidation: helpful outcome strengthens link A<->B, harmful outcome weakens it
      const getWeight = () => {
        const row = db
          .prepare('SELECT weight FROM memory_links WHERE source_id = ? AND target_id = ?')
          .get(a.record.id, b.record.id) as { weight: number } | undefined
        return row?.weight ?? 0
      }
      const w0 = getWeight()
      svc.recordRecallOutcome([a.record.id, b.record.id], 'helpful')
      const wAfterHelpful = getWeight()
      assert.ok(wAfterHelpful > w0, `Helpful outcome must strengthen link weight (${w0} -> ${wAfterHelpful})`)

      svc.recordRecallOutcome([a.record.id, b.record.id], 'harmful')
      const wAfterHarmful = getWeight()
      assert.ok(wAfterHarmful < wAfterHelpful, `Harmful outcome must weaken link weight (${wAfterHelpful} -> ${wAfterHarmful})`)
    } finally {
      await svc.dispose()
    }
  })

  it('5. supports breathing retrieval re-entry widening, observability telemetry & passes all Web UI gates', async () => {
    const cfg = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      retrieval: { dedupCooldownTurns: 0 },
      budgets: { maxRecallItems: 1 },
      webUi: { port: 0 },
    })
    const svc = new MemoryCortexService(cfg)
    const webUi = new MemoryWebUiServer(svc, cfg)
    const uiUrl = await webUi.start()
    try {
      await svc.save({
        tier: 'L2',
        category: 'decision',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '云端部署证书轮换流程',
        content: '云端部署每月一号通过自动化脚本更新 TLS 证书并校验链完整性。',
      })
      await svc.save({
        tier: 'L2',
        category: 'decision',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '云端部署灰度回滚策略',
        content: '云端部署发布前先放量 5% 观察错误率，异常立即切回旧镜像。',
      })

      const t0 = Date.now()
      const burst1 = await svc.buildRecallReminder({
        sessionId: 's-breath',
        workspaceId: svc.workspaceId,
        query: '云端部署流程和回滚策略',
        turn: 1,
        now: t0,
      })
      assert.equal(burst1.injectedIds.length, 1, 'Normal burst recall respects maxRecallItems=1')

      // After a 3-hour idle gap, breathing retrieval widens maxRecallItems by +1 to help reconnect context
      const reentry = await svc.buildRecallReminder({
        sessionId: 's-breath',
        workspaceId: svc.workspaceId,
        query: '云端部署流程和回滚策略',
        turn: 2,
        now: t0 + 3 * 3_600_000,
      })
      assert.equal(reentry.injectedIds.length, 2, 'Re-entry after >=2h idle gap must widen recall depth by +1')

      // Trigger 3 more misses to cross >= 5 total queries for hitRatePercent computation
      for (let i = 0; i < 3; i += 1) {
        await svc.buildRecallReminder({
          sessionId: 's-breath',
          workspaceId: svc.workspaceId,
          query: '今天中午吃什么面条',
          turn: 3 + i,
          now: t0 + 3 * 3_600_000 + (i + 1) * 1000,
        })
      }

      const ov = (await (await fetch(`${uiUrl}/api/overview?folder=${encodeURIComponent(svc.workspaceId)}`)).json()) as {
        observability: {
          totalQueries: number
          hitQueries: number
          hitRatePercent: number | null
          hitRateStatus: string
          growthLast7d: number
        } | null
      }
      assert.ok(ov.observability, '/api/overview must expose observability telemetry')
      assert.equal(ov.observability!.totalQueries, 5)
      assert.equal(ov.observability!.hitQueries, 2)
      assert.equal(ov.observability!.hitRatePercent, 40)
      assert.equal(ov.observability!.hitRateStatus, 'healthy')
      assert.ok(ov.observability!.growthLast7d >= 2)

      // Web UI 4-gate verification (ZH/EN parity, 0 emoji, 0 banned jargon, valid vm.Script)
      assert.deepEqual(Object.keys(WEBUI_I18N.zh).sort(), Object.keys(WEBUI_I18N.en).sort())
      for (const lang of ['zh', 'en'] as const) {
        for (const [k, val] of Object.entries(WEBUI_I18N[lang])) {
          assert.ok(!DECORATIVE_EMOJI_RE.test(val), `Emoji leaked in ${lang}.${k}`)
          for (const term of BANNED_JARGON) {
            assert.ok(!val.includes(term), `Jargon "${term}" leaked in ${lang}.${k}: ${val}`)
          }
        }
        const html = await (await fetch(`${uiUrl}/?lang=${lang}`)).text()
        const match = html.match(/<script>([\s\S]*?)<\/script>/)
        assert.ok(match)
        assert.doesNotThrow(() => new vm.Script(match[1]!, { filename: `v126-${lang}.js` }))
        for (const term of BANNED_JARGON) {
          assert.ok(!html.includes(term), `Jargon "${term}" leaked in rendered ${lang} HTML`)
        }
      }
    } finally {
      await webUi.stop()
      await svc.dispose()
    }
  })
})
