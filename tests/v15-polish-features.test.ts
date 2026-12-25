import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import memoryCortex, { resolveConfig } from '../src/index.js'
import { WEBUI_I18N } from '../src/webui-i18n.js'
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

function makeTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

describe('v1.5.0 Polish & Contradiction Elimination', () => {
  it('master memory switch suppresses injection, recall, and auto-distillation until resumed', async () => {
    const dir = makeTempDir('cortex-v15-master-')
    const ctx = new Context()
    let fork: ReturnType<Context['plugin']> | null = null
    try {
      fork = ctx.plugin(
        memoryCortex,
        resolveConfig({
          dbPath: join(dir, 'memory.sqlite'),
          workspaceRoot: dir,
          metabolism: { maintenanceIntervalMs: 0 },
          webUi: { enabled: true, standalone: true, host: '127.0.0.1', port: 0 },
        }),
      )
      await fork

      const svc = ctx.get('memoryCortex')!
      await svc.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        title: '简短直接回答',
        content: '每次回答先给重点结论。',
      })
      await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        title: '使用 pnpm',
        content: '本仓库统一使用 pnpm 安装依赖。',
      })
      await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'global',
        title: '构建验证经验',
        content: '发布前先运行完整构建和检查。',
      })

      assert.equal(svc.getMasterEnabled(), true)
      assert.match(svc.renderPinnedSection(), /简短直接回答/)
      assert.match(svc.renderWorkingContext(), /使用 pnpm/)

      // Pause globally via Web UI endpoint
      const base = svc.webUiUrl!
      const offRes = await fetch(`${base}/api/master-toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      })
      assert.equal(offRes.status, 200)
      const offJson = (await offRes.json()) as { masterEnabled: boolean }
      assert.equal(offJson.masterEnabled, false)

      assert.equal(svc.renderPinnedSection(), '')
      assert.equal(svc.renderWorkingContext(), '')
      const recallWhileOff = await svc.buildRecallReminder({
        sessionId: 's1',
        workspaceId: svc.workspaceId,
        query: '构建验证经验',
      })
      assert.equal(recallWhileOff.text, null)

      const previewWhileOff = (await (await fetch(`${base}/api/preview?folder=${svc.workspaceId}`)).json()) as {
        masterPaused: boolean
        pinnedItems: unknown[]
      }
      assert.equal(previewWhileOff.masterPaused, true)
      assert.equal(previewWhileOff.pinnedItems.length, 0)

      // Resume globally
      const onRes = await fetch(`${base}/api/master-toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true }),
      })
      assert.equal(onRes.status, 200)
      assert.match(svc.renderPinnedSection(), /简短直接回答/)
    } finally {
      if (fork) await fork.dispose()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('per-memory pause hides item from AI context and preview while keeping it visible in UI list', async () => {
    const dir = makeTempDir('cortex-v15-pause-')
    const ctx = new Context()
    let fork: ReturnType<Context['plugin']> | null = null
    try {
      fork = ctx.plugin(
        memoryCortex,
        resolveConfig({
          dbPath: join(dir, 'memory.sqlite'),
          workspaceRoot: dir,
          metabolism: { maintenanceIntervalMs: 0 },
          webUi: { enabled: true, standalone: true, host: '127.0.0.1', port: 0 },
        }),
      )
      await fork

      const svc = ctx.get('memoryCortex')!
      const base = svc.webUiUrl!
      const created = await svc.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        title: '临时暂停的规矩',
        content: '这条规矩只在特定时候启用。',
      })

      assert.match(svc.renderPinnedSection(), /临时暂停的规矩/)

      // Pause single memory
      const pauseRes = await fetch(`${base}/api/memories/${created.record.id}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: true }),
      })
      assert.equal(pauseRes.status, 200)

      // Excluded from AI injection, default search, and AI View preview
      assert.doesNotMatch(svc.renderPinnedSection(), /临时暂停的规矩/)
      const defaultSearch = await svc.search({ query: '临时暂停的规矩' })
      assert.equal(defaultSearch.length, 0)
      const preview = (await (await fetch(`${base}/api/preview?folder=${svc.workspaceId}`)).json()) as {
        pinnedItems: Array<{ id: string }>
      }
      assert.equal(preview.pinnedItems.some(i => i.id === created.record.id), false)

      // Still visible in UI list with paused: true
      const listData = (await (
        await fetch(`${base}/api/memories?folder=${svc.workspaceId}&group=permanent`)
      ).json()) as { items: Array<{ id: string; paused: boolean }> }
      const item = listData.items.find(i => i.id === created.record.id)
      assert.ok(item)
      assert.equal(item.paused, true)

      // Resume restores immediately
      const resumeRes = await fetch(`${base}/api/memories/${created.record.id}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: false }),
      })
      assert.equal(resumeRes.status, 200)
      assert.match(svc.renderPinnedSection(), /临时暂停的规矩/)
    } finally {
      if (fork) await fork.dispose()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rule templates apply once and prevent duplicates, and activity log records plain-language events', async () => {
    const dir = makeTempDir('cortex-v15-tpl-')
    const ctx = new Context()
    let fork: ReturnType<Context['plugin']> | null = null
    try {
      fork = ctx.plugin(
        memoryCortex,
        resolveConfig({
          dbPath: join(dir, 'memory.sqlite'),
          workspaceRoot: dir,
          metabolism: { maintenanceIntervalMs: 0 },
          webUi: { enabled: true, standalone: true, host: '127.0.0.1', port: 0 },
        }),
      )
      await fork

      const svc = ctx.get('memoryCortex')!
      const base = svc.webUiUrl!

      // Default config only, create custom config, isolate memories strictly, and delete safely
      const defaultConfigs = svc.listPersonas()
      assert.equal(defaultConfigs.length, 1)
      assert.equal(defaultConfigs[0]!.nameZh, '默认配置')

      await svc.save({
        tier: 'L2',
        scope: 'global',
        title: '默认配置记忆',
        content: '只在默认配置下可见。',
      })

      const createCfgRes = await fetch(`${base}/api/personas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ icon: '', nameZh: '配置二', nameEn: 'Config 2', activate: true }),
      })
      assert.equal(createCfgRes.status, 201)
      const createdCfg = (await createCfgRes.json()) as { persona: { id: string } }

      // Newly created Config 2 is clean (default config memory does NOT leak into it)
      const cfg2List = (await (
        await fetch(`${base}/api/memories?folder=${svc.workspaceId}&group=experience`)
      ).json()) as { items: Array<{ title: string }> }
      assert.equal(cfg2List.items.length, 0)

      // Deleting Config 2 succeeds and switches back to 默认配置
      const delCfgRes = await fetch(`${base}/api/personas/${encodeURIComponent(createdCfg.persona.id)}`, {
        method: 'DELETE',
      })
      assert.equal(delCfgRes.status, 200)
      assert.equal(svc.getActivePersona(), 'general')

      // Templates endpoint was intentionally removed in v1.10.0
      const tplRemoved = await fetch(`${base}/api/templates`)
      assert.equal(tplRemoved.status, 404)

      // Global folder + session contradiction guard
      svc.registerSession({ sessionId: 'sess_ws', workspaceId: svc.workspaceId, title: '某工作区对话' })
      const globalOv = (await (await fetch(`${base}/api/overview?folder=global&session=sess_ws`)).json()) as {
        selectedSession: unknown
        sessions: unknown[]
      }
      assert.equal(globalOv.selectedSession, null)
      assert.equal(globalOv.sessions.length, 0)

      // Activity feed returns plain-language events with zero jargon
      const actData = (await (await fetch(`${base}/api/activity?lang=zh`)).json()) as {
        items: Array<{ kind: string; detail: string }>
      }
      assert.ok(actData.items.length >= 1)
      for (const a of actData.items) {
        for (const pat of BANNED_JARGON) {
          assert.doesNotMatch(a.detail, pat)
        }
      }

      // Check both ZH and EN dictionaries and rendered HTML for zero banned jargon
      for (const lang of ['zh', 'en'] as const) {
        for (const [k, val] of Object.entries(WEBUI_I18N[lang])) {
          for (const pat of BANNED_JARGON) {
            assert.doesNotMatch(val, pat, `Banned jargon found in ${lang}.${k}: ${val}`)
          }
        }
        const html = renderWebUiHtml(lang)
        for (const pat of BANNED_JARGON) {
          assert.doesNotMatch(html, pat, `Banned jargon found in rendered HTML (${lang})`)
        }
        // Native UI: no decorative emoji spam in primary chrome or dictionaries
        for (const emoji of ['📌', '🧹', '🧠', '🛡️', '🙈', '⏪', '👉', '👈', '🎉', '✨']) {
          assert.ok(!html.includes(emoji), `Unexpected decorative emoji "${emoji}" in ${lang} HTML`)
        }
      }

      // Bug regression: editing a paused memory must preserve its paused state
      const pausedRec = await svc.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        title: '暂停中的规则',
        content: '原始内容',
      })
      svc.setMemoryPaused(pausedRec.record.id, true)
      const editedPaused = await svc.correct({
        targetId: pausedRec.record.id,
        newContent: '修改后的内容',
        reason: 'edit while paused',
      })
      assert.equal(editedPaused.record.paused, true, 'Editing a paused memory must preserve paused=true')

      // Bug regression: overview tab counts must honor onlyThisChat=1 filter
      svc.registerSession({ sessionId: 'sess_only', workspaceId: svc.workspaceId, title: '单独对话' })
      await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        sourceSessionId: 'sess_only',
        sessionOnly: true,
        title: '仅此对话决定',
        content: '只在 sess_only 中生效',
      })
      const ovOnly = (await (
        await fetch(`${base}/api/overview?folder=${svc.workspaceId}&session=sess_only&onlyThisChat=1`)
      ).json()) as { counts: { permanent: number; project: number } }
      assert.equal(ovOnly.counts.project, 1)
      assert.equal(ovOnly.counts.permanent, 0)
    } finally {
      if (fork) await fork.dispose()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
