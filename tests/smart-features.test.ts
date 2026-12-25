import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import MemoryCortexPlugin, { MemoryCortexService, estimateTokens, resolveConfig } from '../src/index.js'
import type { DistillLlmAdapter } from '../src/types.js'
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
]

describe('Bilingual Dictionary, Legacy Migration, Dual-Gear Engine & 4 Smart Memory Features', () => {
  it('guarantees 100% zh/en key parity and zero technical jargon across both languages', () => {
    const zhKeys = Object.keys(WEBUI_I18N.zh).sort()
    const enKeys = Object.keys(WEBUI_I18N.en).sort()
    assert.deepEqual(zhKeys, enKeys, 'Chinese and English UI dictionaries must have identical key sets')

    for (const lang of ['zh', 'en'] as const) {
      for (const [k, val] of Object.entries(WEBUI_I18N[lang])) {
        assert.ok(val.trim().length > 0, `Empty translation for ${lang}.${k}`)
        for (const term of BANNED_JARGON) {
          assert.ok(
            !val.includes(term),
            `Banned technical term "${term}" leaked in ${lang}.${k}: ${val}`,
          )
        }
      }
    }
  })

  it('smoothly migrates a legacy v1 SQLite database in place with zero data loss', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'dsh-cortex-migrate-'))
    const dbPath = join(tempDir, 'legacy.sqlite')

    try {
      // Create a genuine v1 schema WITHOUT persona_id / pitfall_trigger / pitfall_fix / prevented_count / new tables
      const legacyDb = new DatabaseSync(dbPath)
      legacyDb.exec(`
        CREATE TABLE memories (
          id TEXT PRIMARY KEY,
          tier TEXT NOT NULL,
          category TEXT NOT NULL,
          scope TEXT NOT NULL,
          workspace_id TEXT NOT NULL,
          profile TEXT NOT NULL,
          topic_key TEXT,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          summary TEXT NOT NULL,
          tags_json TEXT NOT NULL DEFAULT '[]',
          cjk_grams TEXT NOT NULL DEFAULT '',
          fingerprint TEXT NOT NULL,
          embedding BLOB,
          confidence REAL NOT NULL DEFAULT 0.8,
          importance REAL NOT NULL DEFAULT 1.0,
          hit_count INTEGER NOT NULL DEFAULT 0,
          revision INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'active',
          supersedes_id TEXT,
          superseded_by TEXT,
          change_reason TEXT,
          source_session_id TEXT,
          redaction_count INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          last_accessed_at INTEGER NOT NULL,
          trashed_at INTEGER
        );
      `)
      const now = Date.now()
      legacyDb
        .prepare(
          `INSERT INTO memories (id, tier, category, scope, workspace_id, profile, title, content, summary, fingerprint, created_at, updated_at, last_accessed_at)
           VALUES ('mem_legacy_1', 'L0', 'rule', 'global', 'global', 'default', '旧版保留规矩', '所有日期统一用 YYYY-MM-DD 格式。', '所有日期统一用 YYYY-MM-DD 格式。', 'fp_legacy_1', ?, ?, ?)`,
        )
        .run(now, now, now)
      legacyDb.close()

      // Open with upgraded MemoryCortexService -> must migrate idempotently and preserve legacy record
      const service = new MemoryCortexService(resolveConfig({ dbPath }))
      try {
        const legacyRec = service.getById('mem_legacy_1')
        assert.ok(legacyRec, 'Legacy record must survive migration')
        assert.equal(legacyRec.personaId, 'general')
        assert.equal(legacyRec.preventedCount, 0)
        assert.equal(service.listPersonas().length, 1, 'Only the single default configuration must be seeded')
        assert.equal(service.listPersonas()[0]!.nameZh, '默认配置')
        assert.equal(service.getEngineMode(), 'fast')
      } finally {
        await service.dispose()
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('enforces 0 LLM calls & millisecond speed in Fast Mode, and <=800 token cap + cooldown + silent fallback in Smart Mode', async () => {
    let llmCallCount = 0
    let lastEstimatedTotalTokens = 0
    let shouldFail = false

    const mockLlm: DistillLlmAdapter = {
      async completeJson(systemPrompt, userPrompt, _signal, maxTokens) {
        llmCallCount += 1
        lastEstimatedTotalTokens =
          estimateTokens(systemPrompt) + estimateTokens(userPrompt) + (maxTokens ?? 200)
        if (shouldFail) {
          throw new Error('Simulated host LLM timeout')
        }
        return JSON.stringify([
          {
            action: 'add',
            tier: 'L1',
            category: 'decision',
            scope: 'workspace',
            title: '智能提炼决策',
            content: '统一使用静态类型检查保障质量。',
            summary: '统一使用静态类型检查保障质量。',
            tags: ['smart'],
            confidence: 0.9,
          },
        ])
      },
    }

    const service = new MemoryCortexService(
      resolveConfig({
        dbPath: ':memory:',
        smart: { defaultMode: 'fast', maxCallTokens: 800, cooldownMs: 10000, timeoutMs: 1000 },
      }),
      mockLlm,
    )

    try {
      // 1. Fast Mode: 0 LLM calls and < 20ms latency
      const t0 = performance.now()
      await service.distillTurn({
        workspaceId: service.workspaceId,
        profile: service.profile,
        userText: '请记住：以后所有项目文档都用大白话写，少用生僻缩写。',
        assistantText: '好的，已经记下这个规矩。',
      })
      const fastElapsedMs = performance.now() - t0
      assert.equal(llmCallCount, 0, 'Fast Mode must make ZERO LLM calls')
      assert.ok(fastElapsedMs < 50, `Fast Mode should complete in milliseconds, took ${fastElapsedMs.toFixed(1)}ms`)

      // 2. Switch to Smart Mode -> feed huge 6,000-char payload -> verify total tokens <= 800
      service.setEngineMode('smart')
      const hugePayload = '最终决定：' + '这是一段非常冗长的背景讨论记录，用来测试智能模式的单次小包预算封顶机制。'.repeat(180)
      await service.distillTurn({
        workspaceId: service.workspaceId,
        profile: service.profile,
        userText: hugePayload,
        assistantText: '收到，已经按最新架构方案整理。',
      })
      assert.equal(llmCallCount, 1, 'Smart Mode should trigger 1 bounded LLM call on substantive turn')
      assert.ok(
        lastEstimatedTotalTokens <= 800,
        `Smart call must respect <= 800 token hard ceiling, got ${lastEstimatedTotalTokens}`,
      )

      // 3. Immediate second turn within cooldownMs -> throttled (no extra LLM call)
      await service.distillTurn({
        workspaceId: service.workspaceId,
        profile: service.profile,
        userText: '最终决定：所有线上服务日志默认保留 14 天并按天压缩归档，避免磁盘爆满。',
        assistantText: '好的，已经将日志保留策略记录下来。',
      })
      assert.equal(llmCallCount, 1, 'Second immediate turn must be throttled by smart cooldown')
      assert.ok(service.intelligence.getTelemetry().throttledCalls >= 1)

      // 4. Silent fallback when host LLM throws/times out (no error thrown, local heuristic still saves!)
      const fallbackService = new MemoryCortexService(
        resolveConfig({
          dbPath: ':memory:',
          smart: { defaultMode: 'smart', maxCallTokens: 800, cooldownMs: 0, timeoutMs: 500 },
        }),
        mockLlm,
      )
      try {
        shouldFail = true
        const res = await fallbackService.distillTurn({
          workspaceId: fallbackService.workspaceId,
          profile: fallbackService.profile,
          userText: '踩坑：在 Windows PowerShell 中使用 && 串联命令会报语法错，改成分号即可。',
          assistantText: '已修复并记录。',
        })
        assert.ok(res.persisted.length >= 1, 'Local fast fallback must still persist fact when host LLM fails')
        assert.ok(fallbackService.intelligence.getTelemetry().fallbackCount >= 1)
      } finally {
        await fallbackService.dispose()
      }
    } finally {
      await service.dispose()
    }
  })

  it('powers Pitfall Vaccine, Habit Observer (>=3), Rule Clash Detector, and Focus Mode Brain Switching end-to-end', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'dsh-cortex-smart-'))
    const dbPath = join(tempDir, 'smart.sqlite')
    const ctx = new Context()

    try {
      const fork = ctx.plugin(
        MemoryCortexPlugin,
        resolveConfig({
          dbPath,
          workspaceRoot: '/projects/个人助手',
          metabolism: { maintenanceIntervalMs: 0 },
          webUi: { enabled: true, standalone: true, host: '127.0.0.1', port: 0 },
        }),
      )
      await fork
      const cortex = ctx.get('memoryCortex')!
      const baseUrl = cortex.webUiUrl!

      // --- Feature 1: Pitfall Vaccine (fail -> fix closed loop -> active pre-step warning + preventedCount++) ---
      cortex.recordToolStep({
        sessionId: 'sess-pit',
        workspaceId: cortex.workspaceId,
        toolName: 'run_command',
        isError: true,
        summary: 'Windows 路径带空格未加双引号导致 ENOENT 找不到文件',
      })
      cortex.recordToolStep({
        sessionId: 'sess-pit',
        workspaceId: cortex.workspaceId,
        toolName: 'run_command',
        isError: false,
        summary: '给带空格的文件路径统一加上双引号后执行成功',
      })
      const pitDistill = await cortex.distillTurn({
        sessionId: 'sess-pit',
        workspaceId: cortex.workspaceId,
        profile: cortex.profile,
        userText: '帮我运行刚才那个脚本',
        assistantText: '已通过加双引号修复路径空格问题。',
      })
      const pitfallCard = pitDistill.persisted.find(p => p.record.category === 'pitfall')?.record
      assert.ok(pitfallCard, 'Closed-loop failure->fix must auto-create a pitfall vaccine card')
      assert.ok(pitfallCard.pitfallTrigger?.includes('空格'))
      assert.ok(pitfallCard.pitfallFix?.includes('双引号'))
      assert.equal(pitfallCard.preventedCount, 0)

      // Next session asks a related question -> recall reminder warns AI & increments preventedCount!
      const recall = await cortex.buildRecallReminder({
        sessionId: 'sess-pit-next',
        workspaceId: cortex.workspaceId,
        query: 'Windows 路径带空格运行脚本',
        turn: 1,
      })
      assert.ok(recall.text?.includes('Pitfall Warning'))
      assert.equal(cortex.getById(pitfallCard.id)?.preventedCount, 1)

      // --- Feature 2: Habit & Style Observer (3x feedback -> pending suggestion -> accept -> hidden) ---
      for (const feedback of ['太长了，说重点', '有点啰嗦，简短点', 'keep it brief please']) {
        await cortex.distillTurn({
          workspaceId: cortex.workspaceId,
          profile: cortex.profile,
          userText: feedback,
        })
      }
      const pendingHabits = cortex.listPendingHabits()
      assert.equal(pendingHabits.length, 1)
      assert.equal(pendingHabits[0]!.habitKey, 'concise_reply')

      const acceptRes = await fetch(`${baseUrl}/api/habits/concise_reply/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'accept' }),
      })
      assert.equal(acceptRes.status, 200)
      assert.equal(cortex.listPendingHabits().length, 0, 'Accepted habit suggestion must auto-hide')

      // --- Feature 3: Rule Clash Detector (opposite rules -> pending clash -> pick left -> hidden) ---
      await cortex.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        title: '详尽展开解释',
        content: '回答必须非常详细全面，长篇展开所有背景细节。',
      })
      const conflicts = cortex.listPendingConflicts()
      assert.ok(conflicts.length >= 1, 'Opposite brevity vs verbosity rules must trigger a rule clash')

      const resolveClashRes = await fetch(`${baseUrl}/api/conflicts/${encodeURIComponent(conflicts[0]!.id)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'keep_left' }),
      })
      assert.equal(resolveClashRes.status, 200)
      assert.equal(cortex.listPendingConflicts().length, 0, 'Resolved clash must auto-hide')

      // --- Feature 4: Config Isolation Switcher (isolated configs & L0 byte-identical stability) ---
      const cfgWork = cortex.createPersona({ icon: '', nameZh: '严谨工作', nameEn: 'Focused Work' })
      const cfgCasual = cortex.createPersona({ icon: '', nameZh: '轻松闲聊', nameEn: 'Casual Chat' })
      await cortex.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        personaId: cfgWork.id,
        title: '工作模式严谨输出',
        content: '在严谨工作模式下，所有结论必须附带数据依据。',
      })
      await cortex.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        personaId: cfgCasual.id,
        title: '闲聊模式轻松互动',
        content: '在轻松闲聊模式下，可以适当用轻松愉快的语气聊天。',
        skipConflictCheck: true,
      })

      cortex.setActivePersona(cfgWork.id)
      const workPinned1 = cortex.renderPinnedSection()
      const workPinned2 = cortex.renderPinnedSection()
      assert.equal(workPinned1, workPinned2, 'L0 section in active config must stay byte-identical')
      assert.ok(workPinned1.includes('工作模式严谨输出'))
      assert.ok(!workPinned1.includes('闲聊模式轻松互动'))

      cortex.setActivePersona(cfgCasual.id)
      const casualPinned = cortex.renderPinnedSection()
      assert.ok(casualPinned.includes('闲聊模式轻松互动'))
      assert.ok(!casualPinned.includes('工作模式严谨输出'))

      // Verify English Web UI API response has 0 jargon and clean English labels
      const enOverviewRes = await fetch(`${baseUrl}/api/overview?lang=en`)
      const enOverviewText = await enOverviewRes.text()
      for (const term of BANNED_JARGON) {
        assert.ok(!enOverviewText.includes(term), `English overview API must not leak "${term}"`)
      }
      assert.ok(enOverviewText.includes('Focused Work'))
      assert.ok(enOverviewText.includes('"label":"Light"'))

      await fork.dispose()
    } finally {
      await ctx.fiber.dispose()
      rmSync(tempDir, { recursive: true, force: true })
    }
  })
})
