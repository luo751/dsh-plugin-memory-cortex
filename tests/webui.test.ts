import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import vm from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import MemoryCortexPlugin, { resolveConfig } from '../src/index.js'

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
  'DLP',
  '信息熵',
  'CRUD',
]

describe('Visual Memory Management Web UI (100% Plain-Chinese UX & Cordis Port Reversibility)', () => {
  it('serves a jargon-free Chinese Web UI, supports all visual workflows, and cleanly releases/rebinds port on reload', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'dsh-memory-webui-'))
    const dbPath = join(tempDir, 'webui.sqlite')
    const ctx = new Context()

    try {
      const fork = ctx.plugin(
        MemoryCortexPlugin,
        resolveConfig({
          dbPath,
          profile: 'webui-test',
          workspaceRoot: '/projects/我的博客项目',
          metabolism: { maintenanceIntervalMs: 0 },
          webUi: { enabled: true, standalone: true, host: '127.0.0.1', port: 0 },
        }),
      )
      await fork

      const cortex = ctx.get('memoryCortex')!
      assert.ok(cortex.webUiUrl, 'Web UI URL should be populated after plugin startup')
      const baseUrl = cortex.webUiUrl!
      assert.ok(baseUrl.startsWith('http://127.0.0.1:'), `Expected 127.0.0.1 binding, got ${baseUrl}`)

      // 1. Verify HTML page loads and enforces the zero-jargon plain-Chinese rule
      const pageRes = await fetch(`${baseUrl}/`)
      assert.equal(pageRes.status, 200)
      const html = await pageRes.text()
      const zhScriptMatch = html.match(/<script>([\s\S]*?)<\/script>/)
      assert.ok(zhScriptMatch, 'Web UI HTML must include an inline client script')
      assert.doesNotThrow(() => new vm.Script(zhScriptMatch[1]!, { filename: 'webui-zh.js' }), 'Client script (zh) must have valid JS syntax')
      const enHtml = await (await fetch(`${baseUrl}/?lang=en`)).text()
      const enScriptMatch = enHtml.match(/<script>([\s\S]*?)<\/script>/)
      assert.ok(enScriptMatch, 'English Web UI HTML must include an inline client script')
      assert.doesNotThrow(() => new vm.Script(enScriptMatch[1]!, { filename: 'webui-en.js' }), 'Client script (en) must have valid JS syntax')
      assert.ok(html.includes('常驻规则'))
      assert.ok(html.includes('工作区备忘'))
      assert.ok(html.includes('长期经验'))
      assert.ok(html.includes('避坑经验'))
      assert.ok(html.includes('常驻上下文占用'))
      assert.ok(html.includes('敏感信息自动脱敏'))
      assert.ok(html.includes('去重清理'))
      assert.ok(html.includes('回收站'))
      assert.ok(html.includes('新建'))
      assert.ok(html.includes('搜索记忆…'))

      for (const term of BANNED_JARGON) {
        assert.ok(!html.includes(term), `Web UI HTML must NOT expose technical term "${term}"`)
      }

      // 2. Verify overview returns friendly folder name (never raw hash as display name) and brain health
      const ovRes = await fetch(`${baseUrl}/api/overview`)
      assert.equal(ovRes.status, 200)
      const ov = (await ovRes.json()) as {
        currentFolderKey: string
        folders: Array<{ key: string; name: string }>
        health: { level: string; label: string; description: string }
        counts: { permanent: number; project: number; experience: number; trash: number }
        privacy: { enabled: boolean; strictBlock: boolean; totalRedactions: number }
      }
      assert.ok(ov.folders.some(f => f.name === '我的博客项目'), 'Folder dropdown must display human-friendly folder name')
      assert.equal(ov.health.label, '轻')
      assert.equal(ov.privacy.enabled, true)

      // 3. Create memory via visual panel (`POST /api/memories`)
      const createRes = await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '发布文章前检查清单',
          content: '每次发博客前都要检查封面图比例和错别字。',
          group: 'project',
          scope: 'folder',
          folderKey: ov.currentFolderKey,
        }),
      })
      assert.equal(createRes.status, 201)
      const created = (await createRes.json()) as {
        item: { id: string; group: string; scopeLabel: string; vitalityLabel: string; personaLabel: string | null }
      }
      assert.equal(created.item.group, 'project')
      assert.equal(created.item.scopeLabel, '我的博客项目')
      assert.equal(created.item.vitalityLabel, '正常')
      assert.equal(created.item.personaLabel, null, 'Active config badge must not repeat redundantly on cards')

      const inferredSaved = await cortex.save({ title: '待确认偏好', content: '自动推断出的偏好内容。', category: 'preference', scope: 'workspace', workspaceId: ov.currentFolderKey, sourceKind: 'inferred', confirmed: false })
      const inferredListRes = await fetch(`${baseUrl}/api/memories?folder=${encodeURIComponent(ov.currentFolderKey)}&q=${encodeURIComponent('自动推断出的偏好内容')}`)
      const inferredList = (await inferredListRes.json()) as { items: Array<{ id: string; confirmed: boolean; provenanceLabel: string }> }
      const inferred = inferredList.items.find(item => item.id === inferredSaved.record.id)!
      assert.equal(inferred.confirmed, false)
      assert.equal(inferred.provenanceLabel, '未确认')
      const confirmRes = await fetch(`${baseUrl}/api/memories/${encodeURIComponent(inferred.id)}/confirm`, { method: 'POST' })
      assert.equal(confirmRes.status, 200)
      const confirmed = (await confirmRes.json()) as { item: { confirmed: boolean; sourceKind: string } }
      assert.equal(confirmed.item.confirmed, true)
      assert.equal(confirmed.item.sourceKind, 'user_confirmed')

      cortex.registerSession({ sessionId: 'ui-history-session', workspaceId: ov.currentFolderKey, title: '旧会话' })
      cortex.updateSessionSummary('ui-history-session', '讨论了历史摘要转长期记忆。', ov.currentFolderKey)
      const refsRes = await fetch(`${baseUrl}/api/historical-references?folder=${encodeURIComponent(ov.currentFolderKey)}`)
      assert.equal(refsRes.status, 200)
      const refs = (await refsRes.json()) as { items: Array<{ sessionId: string; workspaceId: string; summary: string }> }
      const ref = refs.items.find(x => x.sessionId === 'ui-history-session')!
      assert.ok(ref)
      const promoteRes = await fetch(`${baseUrl}/api/historical-references/save`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: ref.sessionId, workspaceId: ref.workspaceId, expectedSummary: ref.summary, memory: { title: '历史摘要记忆', content: ref.summary } }),
      })
      assert.equal(promoteRes.status, 201)
      const promoted = (await promoteRes.json()) as { item: { sourceKind: string; confirmed: boolean } }
      assert.equal(promoted.item.sourceKind, 'session_summary')
      assert.equal(promoted.item.confirmed, true)

      // 4. Edit memory (`PUT /api/memories/:id`) -> creates version 2
      const editRes = await fetch(`${baseUrl}/api/memories/${encodeURIComponent(created.item.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '发布文章前检查清单',
          content: '每次发博客前都要检查封面图比例、错别字以及外链是否失效。',
          group: 'project',
          scope: 'folder',
          folderKey: ov.currentFolderKey,
        }),
      })
      assert.equal(editRes.status, 200)
      const edited = (await editRes.json()) as { item: { id: string; updateCount: number } }
      assert.equal(edited.item.updateCount, 1)

      // 5. Promote to permanent rule (`POST /api/memories/:id/pin`) -> creates version 3
      const pinRes = await fetch(`${baseUrl}/api/memories/${encodeURIComponent(edited.item.id)}/pin`, {
        method: 'POST',
      })
      assert.equal(pinRes.status, 200)
      const pinned = (await pinRes.json()) as { item: { id: string; group: string; updateCount: number; vitalityLabel: string } }
      assert.equal(pinned.item.group, 'permanent')
      assert.equal(pinned.item.updateCount, 2)
      assert.equal(pinned.item.vitalityLabel, '常驻')

      // 5b. Global-scope card must label scope as 全部工作区 (not 全局通用)
      const globalCardRes = await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '跨工作区规则',
          content: '所有工作区都保持简洁输出。',
          group: 'experience',
          scope: 'global',
          folderKey: 'global',
        }),
      })
      assert.equal(globalCardRes.status, 201)
      const globalCard = (await globalCardRes.json()) as {
        item: { id: string; scopeLabel: string; personaLabel: string | null }
      }
      assert.equal(globalCard.item.scopeLabel, '全部工作区')
      assert.equal(globalCard.item.personaLabel, null)
      await fetch(`${baseUrl}/api/memories/${encodeURIComponent(globalCard.item.id)}?permanent=1`, {
        method: 'DELETE',
      })

      // 6. Short-word Chinese search (`GET /api/memories?q=外链`) -> returns friendly relevance badge
      const searchRes = await fetch(
        `${baseUrl}/api/memories?folder=${encodeURIComponent(ov.currentFolderKey)}&q=${encodeURIComponent('外链')}`,
      )
      assert.equal(searchRes.status, 200)
      const searchData = (await searchRes.json()) as {
        items: Array<{ id: string; relevanceLabel: string | null }>
      }
      assert.ok(searchData.items.length >= 1)
      assert.equal(searchData.items[0]!.id, pinned.item.id)
      assert.ok(
        searchData.items[0]!.relevanceLabel === '高度相关' ||
          searchData.items[0]!.relevanceLabel === '相关',
      )

      // 7. View version history diff & rollback to version 1
      const histRes = await fetch(`${baseUrl}/api/memories/${encodeURIComponent(pinned.item.id)}/history`)
      assert.equal(histRes.status, 200)
      const hist = (await histRes.json()) as {
        versions: Array<{ id: string; versionNumber: number; content: string; isCurrent: boolean }>
      }
      assert.equal(hist.versions.length, 3)
      assert.ok(hist.versions[0]!.content.includes('封面图比例和错别字'))

      const rbRes = await fetch(`${baseUrl}/api/memories/${encodeURIComponent(hist.versions[0]!.id)}/rollback`, {
        method: 'POST',
      })
      assert.equal(rbRes.status, 200)
      const rolled = (await rbRes.json()) as { item: { id: string; content: string } }
      assert.equal(rolled.item.id, hist.versions[0]!.id)
      assert.ok(rolled.item.content.includes('封面图比例和错别字'))

      // 8. Delete to recycle bin & restore from recycle bin
      const delRes = await fetch(`${baseUrl}/api/memories/${encodeURIComponent(rolled.item.id)}`, {
        method: 'DELETE',
      })
      assert.equal(delRes.status, 200)

      const trashListRes = await fetch(
        `${baseUrl}/api/memories?folder=${encodeURIComponent(ov.currentFolderKey)}&group=trash`,
      )
      const trashList = (await trashListRes.json()) as { items: Array<{ id: string }> }
      assert.ok(trashList.items.some(i => i.id === rolled.item.id))

      const restoreRes = await fetch(`${baseUrl}/api/memories/${encodeURIComponent(rolled.item.id)}/restore`, {
        method: 'POST',
      })
      assert.equal(restoreRes.status, 200)

      // 9. One-click tidy (`POST /api/tidy`) merges near-duplicate active memories
      await cortex.save({
        tier: 'L2',
        scope: 'workspace',
        workspaceId: ov.currentFolderKey,
        title: '图片压缩建议',
        content: '上传博客配图之前先用 WebP 格式压缩体积，加载更快。',
      })
      await cortex.save({
        tier: 'L2',
        scope: 'workspace',
        workspaceId: ov.currentFolderKey,
        title: '图片压缩建议',
        content: '上传博客配图之前先用 WebP 格式压缩一下体积，页面打开更快。',
        topicKey: 'img:compress-v2',
      })
      const tidyRes = await fetch(`${baseUrl}/api/tidy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderKey: ov.currentFolderKey }),
      })
      assert.equal(tidyRes.status, 200)
      const tidyData = (await tidyRes.json()) as { report: { merged: number }; message: string }
      assert.ok(tidyData.message.includes('清理'))

      // 10. Privacy shield: automatic masking in default mode + friendly Chinese alert in strict block mode
      const maskedRes = await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '图床配置备忘',
          content: '图床令牌是 sk-deepseek-9f8e7d6c5b4a3210fedcba9876543210，别忘了更新。',
          group: 'experience',
          scope: 'folder',
          folderKey: ov.currentFolderKey,
        }),
      })
      assert.equal(maskedRes.status, 201)
      const maskedData = (await maskedRes.json()) as {
        item: { content: string }
        privacyNotice: string | null
      }
      assert.ok(maskedData.privacyNotice && maskedData.privacyNotice.includes('脱敏'))
      assert.ok(!maskedData.item.content.includes('sk-deepseek-9f8e7d6c5b4a3210fedcba9876543210'))
      assert.ok(maskedData.item.content.includes('[已脱敏]'))

      // Toggle strict block mode -> submitting secret returns friendly Chinese 422 alert (no raw error code)
      const privToggleRes = await fetch(`${baseUrl}/api/privacy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true, strictBlock: true }),
      })
      assert.equal(privToggleRes.status, 200)

      const blockedRes = await fetch(`${baseUrl}/api/memories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '误粘密码测试',
          content: '我的 GitHub 令牌是 ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
          group: 'experience',
          scope: 'folder',
          folderKey: ov.currentFolderKey,
        }),
      })
      assert.equal(blockedRes.status, 422)
      const blockedBody = (await blockedRes.json()) as { blockedByPrivacy: boolean; message: string }
      assert.equal(blockedBody.blockedByPrivacy, true)
      assert.ok(blockedBody.message.includes('隐私保护拦截'))
      assert.ok(!blockedBody.message.includes('MEMORY_PRIVACY_INTERCEPTED'))

      // 11. Cordis unload must immediately release TCP port, and hot-reload can rebind the exact same port!
      const boundPort = Number(new URL(baseUrl).port)
      await fork.dispose()

      await assert.rejects(
        () => fetch(`${baseUrl}/api/overview`),
        'Disposed Web UI server must refuse connections immediately',
      )

      const reloadedFork = ctx.plugin(
        MemoryCortexPlugin,
        resolveConfig({
          dbPath,
          profile: 'webui-test',
          workspaceRoot: '/projects/我的博客项目',
          metabolism: { maintenanceIntervalMs: 0 },
          webUi: { enabled: true, standalone: true, host: '127.0.0.1', port: boundPort },
        }),
      )
      await reloadedFork

      const reloadRes = await fetch(`http://127.0.0.1:${boundPort}/api/overview`)
      assert.equal(reloadRes.status, 200, 'Hot-reloaded plugin must cleanly rebind the exact same port')

      await reloadedFork.dispose()
    } finally {
      await ctx.fiber.dispose()
      rmSync(tempDir, { recursive: true, force: true })
    }
  })
})
