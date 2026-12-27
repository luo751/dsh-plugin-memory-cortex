import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import vm from 'node:vm'
import { MemoryCortexService, resolveConfig } from '../src/index.js'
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
]

const DECORATIVE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

describe('v1.21.0 Evolving Soul (性格养成与活人感)', () => {
  it('isolates soul state per persona and keeps disabled configs completely free of soul prompts', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const workCfg = svc.createPersona({ icon: '', nameZh: '工作模式', nameEn: 'Work' })
      const friendCfg = svc.createPersona({ icon: '', nameZh: '老友模式', nameEn: 'Friend' })

      svc.updateSoulProfile(friendCfg.id, {
        enabled: true,
        seedType: 'witty_friend',
        rapportMode: 'natural',
      })
      assert.equal(svc.getSoulProfile(workCfg.id).enabled, false)
      assert.equal(svc.getSoulProfile(friendCfg.id).enabled, true)

      const workPinned = svc.renderPinnedSection(svc.workspaceId, workCfg.id, 's-work')
      const friendPinned = svc.renderPinnedSection(svc.workspaceId, friendCfg.id, 's-friend')
      assert.equal(workPinned, '', 'Disabled persona must emit zero soul prompt')
      assert.ok(friendPinned.includes('去客服腔'), 'Enabled persona must include anti-filler soul guidance')
      assert.ok(friendPinned.includes('心照不宣'), 'Enabled persona must include Show-Don\'t-Announce rule')
      assert.ok(friendPinned.includes('犀利损友'), 'Enabled persona must reflect chosen seed')
    } finally {
      await svc.dispose()
    }
  })

  it('keeps renderPinnedSection byte-identical during routine turns and updates only on milestone crystallization or manual edits', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      svc.updateSoulProfile('general', { enabled: true, seedType: 'partner', rapportMode: 'natural' })
      await svc.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        personaId: 'general',
        title: '代码风格',
        content: '优先写清晰可维护的 TypeScript。',
      })

      const pinnedBefore = svc.renderPinnedSection(svc.workspaceId, 'general', 's-cache')
      const verBefore = svc.store.mutationVersion

      // Simulate 5 quiet routine turns (no crystallization yet)
      for (let i = 0; i < 5; i += 1) {
        svc.store.recordSoulInteraction('general', { turns: 1, technical: true, lateNight: true })
      }
      assert.equal(svc.store.mutationVersion, verBefore, 'Routine soul signals must NOT bump mutationVersion')
      const pinnedDuring = svc.renderPinnedSection(svc.workspaceId, 'general', 's-cache')
      assert.equal(pinnedDuring, pinnedBefore, 'Pinned section must stay byte-identical between milestones')

      // Milestone crystallization promotes traits & refreshes pinned section
      const crys = svc.crystallizeSoul('general')
      assert.equal(crys.updated, true)
      assert.ok(crys.addedTraits.length >= 1, 'Expected evolved traits from accumulated technical/late-night signals')
      const pinnedAfter = svc.renderPinnedSection(svc.workspaceId, 'general', 's-cache')
      assert.notEqual(pinnedAfter, pinnedBefore, 'Pinned section must update after milestone crystallization')
      assert.ok(pinnedAfter.includes(crys.addedTraits[0]!.text))

      // Dismissing an evolved trait prevents it from being re-synthesized
      const removedId = crys.addedTraits[0]!.id
      const removedKey = crys.addedTraits[0]!.key
      const afterRemove = svc.removeSoulTrait('general', removedId)
      assert.ok(afterRemove.dismissedTraitKeys.includes(removedKey))
      const afterReCrys = svc.crystallizeSoul('general', { force: true })
      assert.ok(!afterReCrys.profile.traits.some(t => t.key === removedKey), 'Dismissed trait must not regenerate')

      // Instant-close mode jumps straight to close stage
      const instant = svc.updateSoulProfile('general', { rapportMode: 'instant_close' })
      assert.equal(instant.rapportStage, 'close')
    } finally {
      await svc.dispose()
    }
  })

  it('applies urgency mood gate and triggers 48h post-expiry follow-up strictly once', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      svc.updateSoulProfile('general', { enabled: true, seedType: 'partner' })
      const now = Date.now()

      await svc.save({
        tier: 'L2',
        category: 'pitfall',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        personaId: 'general',
        title: 'TypeScript 路径报错',
        content: 'tsconfig 中 moduleResolution 需匹配 NodeNext。',
        pitfallTrigger: 'TypeError: Cannot resolve module path',
        pitfallFix: '设置 moduleResolution 为 NodeNext',
      })
      await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        personaId: 'general',
        title: '周五演示成功',
        content: '哈哈哈绝了，演示 TypeError 都没复现。',
        tags: ['soul-highlight'],
      })
      await svc.save({
        tier: 'L1',
        category: 'todo',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        personaId: 'general',
        title: '整理文档清单',
        content: '下周把文档截图补齐。',
      })
      const expired = await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        personaId: 'general',
        title: '周一面试',
        content: '周一上午面试后端岗位。',
        ttlDays: 1,
      })
      // Backdate expires_at to 2 hours ago (inside 48h post-expiry follow-up window)
      const twoHoursAgo = now - 2 * 3_600_000
      svc.store.touchTimestamps(expired.record.id, { updatedAt: now - 26 * 3_600_000 })
      const rawSql = (svc.store as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => void } } }).db
      rawSql.prepare('UPDATE memories SET expires_at = ? WHERE id = ?').run(twoHoursAgo, expired.record.id)

      // 1. Urgent debugging input: suppresses soul-highlight, open-todo, and follow-up; keeps pitfall
      const urgent = await svc.buildRecallReminder({
        sessionId: 's-urgent',
        workspaceId: svc.workspaceId,
        query: 'TypeError: Cannot resolve module path\n    at foo (src/a.ts:10:5)',
        turn: 1,
      })
      assert.ok(urgent.text?.includes('NodeNext'), 'Urgent mode must still recall relevant pitfall')
      assert.ok(!urgent.text?.includes('整理文档清单'), 'Urgent mode must suppress open-todo')
      assert.ok(!urgent.text?.includes('周五演示成功'), 'Urgent mode must suppress soul-highlight')
      assert.ok(!urgent.text?.includes('周一面试'), 'Urgent mode must suppress post-expiry follow-up')

      // 2. Relaxed chat turn 1: triggers follow-up cue ONCE and marks followup_done = 1
      const relaxed1 = await svc.buildRecallReminder({
        sessionId: 's-relaxed',
        workspaceId: svc.workspaceId,
        query: '搞定了，周末休息一下',
        turn: 1,
      })
      assert.ok(relaxed1.text?.includes('周一面试'), 'Relaxed turn 1 should surface 48h expired follow-up once')
      assert.equal(svc.getById(expired.record.id)?.followupDone, true)

      // 3. Second session must NOT ask about the same item again
      const relaxed2 = await svc.buildRecallReminder({
        sessionId: 's-relaxed-2',
        workspaceId: svc.workspaceId,
        query: '早安，今天天气不错',
        turn: 1,
      })
      assert.ok(!relaxed2.text?.includes('周一面试'), 'Follow-up must never trigger twice')
    } finally {
      await svc.dispose()
    }
  })

  it('supports portrait generation, manual lock, lossless JSON backup/restore, and clean bilingual UI + APIs', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'dsh-v121-soul-'))
    const dbPath = join(tempDir, 'soul.sqlite')
    try {
      const cfg = resolveConfig({
        dbPath,
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { port: 0 },
      })
      const svc = new MemoryCortexService(cfg)
      const webUi = new MemoryWebUiServer(svc, cfg)
      const url = await webUi.start()

      let exportedJson = ''
      try {
        // 1. Validate bilingual i18n parity, zero jargon, zero emojis
        assert.deepEqual(Object.keys(WEBUI_I18N.zh).sort(), Object.keys(WEBUI_I18N.en).sort())
        for (const lang of ['zh', 'en'] as const) {
          for (const [k, val] of Object.entries(WEBUI_I18N[lang])) {
            assert.ok(!DECORATIVE_EMOJI_RE.test(val), `Emoji leaked in ${lang}.${k}: ${val}`)
            for (const term of BANNED_JARGON) {
              assert.ok(!val.includes(term), `Jargon "${term}" leaked in ${lang}.${k}: ${val}`)
            }
          }
        }

        // 2. Validate rendered HTML & client script syntax via vm.Script (zh + en)
        for (const lang of ['zh', 'en'] as const) {
          const html = await (await fetch(`${url}/?lang=${lang}`)).text()
          const match = html.match(/<script>([\s\S]*?)<\/script>/)
          assert.ok(match, `Missing inline script for ${lang}`)
          assert.doesNotThrow(() => new vm.Script(match[1]!, { filename: `soul-${lang}.js` }))
          for (const term of BANNED_JARGON) {
            assert.ok(!html.includes(term), `Jargon "${term}" leaked in rendered ${lang} HTML`)
          }
        }

        // 3. Test Soul REST APIs
        const enableRes = await fetch(`${url}/api/soul`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dsh-memory-cortex' },
          body: JSON.stringify({ personaId: 'general', enabled: true, seedType: 'gentle_confidant' }),
        })
        assert.equal(enableRes.status, 200)

        const traitRes = await fetch(`${url}/api/soul/traits`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dsh-memory-cortex' },
          body: JSON.stringify({ personaId: 'general', text: '聊到压力大时先耐心听我说完。' }),
        })
        assert.equal(traitRes.status, 201)

        // Personal/identity tags must never leak into technical domain sentence in local portrait
        await svc.save({
          tier: 'L0',
          category: 'rule',
          scope: 'global',
          personaId: 'general',
          title: '个人称呼与班级',
          content: '我叫刘俊豪，平时称呼我为阿豪。',
          tags: ['user-profile', '班级', '称呼', '刘俊豪'],
        })
        await svc.save({
          tier: 'L2',
          category: 'experience',
          scope: 'global',
          personaId: 'general',
          title: '学校信息备注',
          content: '平时上课在三号教学楼。',
          tags: ['班级', '称呼', '刘俊豪'],
        })
        const portraitRes = await fetch(`${url}/api/soul/portrait`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dsh-memory-cortex' },
          body: JSON.stringify({ personaId: 'general', useLlm: false }),
        })
        assert.equal(portraitRes.status, 200)
        const portraitData = (await portraitRes.json()) as { profile: { userPortrait: string } }
        assert.ok(portraitData.profile.userPortrait.length >= 10)
        assert.ok(!portraitData.profile.userPortrait.includes('班级'), 'Personal tag 班级 must not appear as tech domain')
        assert.ok(!portraitData.profile.userPortrait.includes('称呼'), 'Personal tag 称呼 must not appear as tech domain')
        assert.ok(!portraitData.profile.userPortrait.includes('刘俊豪'), 'User name must not appear as tech domain')

        // Manual edit locks portrait against crystallizeSoul overwrite
        const lockRes = await fetch(`${url}/api/soul`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dsh-memory-cortex' },
          body: JSON.stringify({
            personaId: 'general',
            userPortrait: '我喜欢直接、温和、不兜圈子的沟通。',
            portraitLocked: true,
          }),
        })
        assert.equal(lockRes.status, 200)
        const afterCrys = svc.crystallizeSoul('general', { force: true })
        assert.equal(afterCrys.profile.userPortrait, '我喜欢直接、温和、不兜圈子的沟通。')
        assert.equal(afterCrys.profile.portraitLocked, true)

        // Toggle soul tab visibility
        const tabRes = await fetch(`${url}/api/settings/soul-tab`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dsh-memory-cortex' },
          body: JSON.stringify({ enabled: false }),
        })
        assert.equal(tabRes.status, 200)
        assert.equal(svc.getShowSoulTab(), false)

        exportedJson = svc.exportJson()
      } finally {
        await webUi.stop()
        await svc.dispose()
      }

      // 4. Lossless restore into a fresh in-memory DB
      const svcRestore = new MemoryCortexService(
        resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
      )
      try {
        await svcRestore.importJson(exportedJson)
        const restored = svcRestore.getSoulProfile('general')
        assert.equal(restored.enabled, true)
        assert.equal(restored.seedType, 'gentle_confidant')
        assert.equal(restored.portraitLocked, true)
        assert.equal(restored.userPortrait, '我喜欢直接、温和、不兜圈子的沟通。')
        assert.ok(restored.traits.some(t => t.text.includes('先耐心听我说完')))
      } finally {
        await svcRestore.dispose()
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })
})
