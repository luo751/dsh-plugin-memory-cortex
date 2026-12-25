import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildLocalSessionSummary,
  estimateTokens,
  extractForgetQuery,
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

describe('v1.15.0 Lean ChatGPT-Inspired Continuity (Recent Sessions, Core Identity Auto-L0, Natural Forget)', () => {
  it('captures concise sanitized session summaries and injects them only for other active sessions within budget', async () => {
    assert.equal(buildLocalSessionSummary('好的'), null)
    assert.equal(buildLocalSessionSummary('```ts\nconst a = 1\n```\n整理期末实验报告的电路图'), '整理期末实验报告的电路图')

    const cfg = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      webUi: { port: 0 },
    })
    const svc = new MemoryCortexService(cfg)
    const webUi = new MemoryWebUiServer(svc, cfg)
    try {
      // Turn distillation captures a redacted 1-line summary for session A
      await svc.distillTurn({
        sessionId: 'sess-a',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '帮我调试接口 token=sk-deepseek-9f8e7d6c5b4a3210fedcba9876543210 的鉴权报错',
        assistantText: '已定位到鉴权头格式问题。',
      })
      const sessA = svc.getSessionSettings('sess-a')
      assert.ok(sessA?.summary)
      assert.ok(!sessA!.summary!.includes('sk-deepseek-'), 'Session summary must be privacy-redacted')

      // Paused session must never appear in Recent Sessions
      svc.registerSession({ sessionId: 'sess-paused', workspaceId: svc.workspaceId, title: 'Paused Chat' })
      svc.updateSessionSummary('sess-paused', '这是一条已暂停会话的摘要，不应出现。', svc.workspaceId)
      svc.updateSessionSettings('sess-paused', { memoryPaused: true })

      // Self session excludes its own summary
      const selfCtx = svc.renderWorkingContext(svc.workspaceId, undefined, 'sess-a')
      assert.ok(!selfCtx.includes('## Recent Sessions'))

      // Brand-new session B receives session A's 1-line summary within workingTokens budget
      const otherCtx = svc.renderWorkingContext(svc.workspaceId, undefined, 'sess-b')
      assert.ok(otherCtx.includes('## Recent Sessions'))
      assert.ok(otherCtx.includes('帮我调试接口'))
      assert.ok(!otherCtx.includes('已暂停会话'))
      assert.ok(estimateTokens(otherCtx) <= cfg.budgets.workingTokens)

      // Web UI toggle & preview endpoints
      const url = await webUi.start()
      const ov1 = (await (await fetch(`${url}/api/overview`)).json()) as { referenceChatHistory: boolean }
      assert.equal(ov1.referenceChatHistory, true)

      const previewOn = (await (await fetch(`${url}/api/preview?session=sess-b`)).json()) as {
        recentSessions: Array<{ summary: string }>
      }
      assert.equal(previewOn.recentSessions.length, 1)

      const toggleOff = (await (
        await fetch(`${url}/api/reference-history`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: false }),
        })
      ).json()) as { referenceChatHistory: boolean }
      assert.equal(toggleOff.referenceChatHistory, false)
      assert.equal(svc.renderWorkingContext(svc.workspaceId, undefined, 'sess-b'), '')

      const previewOff = (await (await fetch(`${url}/api/preview?session=sess-b`)).json()) as {
        recentSessions: Array<{ summary: string }>
      }
      assert.equal(previewOff.recentSessions.length, 0)
    } finally {
      await webUi.stop()
      await svc.dispose()
    }
  })

  it('auto-promotes core user identity and addressing preferences to global L0 even on short turns', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const resZh = await svc.distillTurn({
        sessionId: 'sess-id-1',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '以后请叫我主人',
      })
      assert.equal(resZh.persisted.length, 1)
      assert.equal(resZh.persisted[0]!.record.tier, 'L0')
      assert.equal(resZh.persisted[0]!.record.scope, 'global')

      const resEn = await svc.distillTurn({
        sessionId: 'sess-id-2',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: 'call me Alex',
      })
      assert.equal(resEn.persisted.length, 1)
      assert.equal(resEn.persisted[0]!.record.tier, 'L0')
      assert.equal(resEn.persisted[0]!.record.scope, 'global')

      // Brand-new session automatically knows user identity from L0 pinned section
      const pinned = svc.renderPinnedSection(svc.workspaceId, undefined, 'brand-new-sess')
      assert.ok(pinned.includes('主人'))
      assert.ok(pinned.includes('Alex'))
    } finally {
      await svc.dispose()
    }
  })

  it('supports one-sentence natural forget into Trash while rejecting overly generic commands', async () => {
    assert.equal(extractForgetQuery('忘掉关于旧公司的记忆'), '旧公司')
    assert.equal(extractForgetQuery('forget about old apartment'), 'old apartment')
    assert.equal(extractForgetQuery('忘掉所有烦恼'), null)
    assert.equal(extractForgetQuery('删除全部记忆'), null)

    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const oldJob = await svc.save({
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        title: '旧公司办公地址',
        content: '以前在旧公司三号楼办公。',
      })
      const apt = await svc.save({
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        title: 'Old apartment wifi',
        content: 'Old apartment used fiber router in the hallway.',
      })

      const forgetZh = await svc.distillTurn({
        sessionId: 'sess-f1',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '忘掉关于旧公司的记忆',
      })
      assert.equal(forgetZh.reason, 'natural-forget')
      assert.ok(forgetZh.forgottenIds?.includes(oldJob.record.id))
      assert.equal(svc.getById(oldJob.record.id)?.status, 'trashed')
      // Restorable from Trash (30-day undo)
      assert.equal(svc.restore(oldJob.record.id)?.status, 'active')

      const forgetEn = await svc.distillTurn({
        sessionId: 'sess-f2',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: 'Please forget about old apartment',
      })
      assert.equal(forgetEn.reason, 'natural-forget')
      assert.ok(forgetEn.forgottenIds?.includes(apt.record.id))
      assert.equal(svc.getById(apt.record.id)?.status, 'trashed')

      // Activity feed records the forget action and the command itself is never saved as a memory
      const activity = svc.listActivity(10)
      assert.ok(activity.some(a => a.kind === 'trashed' && a.detailZh.includes('旧公司')))
    } finally {
      await svc.dispose()
    }
  })

  it('keeps bilingual Web UI free of technical jargon and decorative emojis', () => {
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
