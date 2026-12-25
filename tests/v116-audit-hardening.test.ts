import assert from 'node:assert/strict'
import { request as httpRequest } from 'node:http'
import vm from 'node:vm'
import { describe, it } from 'node:test'
import {
  extractForgetQuery,
  isQuestionClause,
  MemoryCortexService,
  resolveConfig,
} from '../src/index.js'
import { MemoryWebUiServer } from '../src/webui.js'
import { renderWebUiHtml } from '../src/webui-page.js'

function sendRawHttp(
  urlStr: string,
  options: {
    method: string
    headers?: Record<string, string>
    body?: string
  },
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr)
    const req = httpRequest(
      {
        hostname: parsed.hostname,
        port: Number(parsed.port),
        path: parsed.pathname + parsed.search,
        method: options.method,
        headers: options.headers,
      },
      res => {
        const chunks: Buffer[] = []
        res.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })
        })
      },
    )
    req.on('error', reject)
    if (options.body) req.write(options.body)
    req.end()
  })
}

describe('v1.16.0 Independent Code Audit Hardening', () => {
  it('prevents AI assistant self-pollution, filters interrogative questions, and captures natural declarative user facts', async () => {
    assert.equal(isQuestionClause('请记住登录状态一般用 Cookie 还是 Token？'), true)
    assert.equal(isQuestionClause('技术选型：选 Redis 还是 Memcached？'), true)
    assert.equal(isQuestionClause('我的名字是什么？'), true)
    assert.equal(isQuestionClause('以后请叫我主人'), false)
    assert.equal(isQuestionClause('我主力机器是 Windows 11，后端统一写 Rust'), false)

    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      // 1. AI assistant headings ("请记住：" / "待办：" / "踩坑：") must NEVER be persisted from assistantText
      const aiOnly = await svc.distillTurn({
        sessionId: 's-ai',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '帮我简单介绍一下前端构建工具的常见问题。',
        assistantText:
          '请记住：每次发布前都要仔细检查打包产物。\n待办：升级所有开发依赖到最新版。\n踩坑：Windows 路径未加引号会报错。',
      })
      assert.equal(aiOnly.persisted.length, 0, 'Heuristic rules must never extract from assistantText')

      // 2. Questions containing trigger keywords must NEVER be saved as rules/decisions/identity
      const q1 = await svc.distillTurn({
        sessionId: 's-q1',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '请记住登录状态一般用 Cookie 还是 Token？',
      })
      assert.equal(q1.persisted.length, 0)

      const q2 = await svc.distillTurn({
        sessionId: 's-q2',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '技术选型：选 Redis 还是 Memcached？',
      })
      assert.equal(q2.persisted.length, 0)

      const q3 = await svc.distillTurn({
        sessionId: 's-q3',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '我的名字是什么？',
      })
      assert.equal(q3.persisted.length, 0)

      // 3. Natural declarative user facts ARE captured cleanly in Fast Mode
      const factRes = await svc.distillTurn({
        sessionId: 's-fact',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '我主力机器是 Windows 11，后端统一写 Rust。',
      })
      assert.equal(factRes.persisted.length, 1)
      assert.equal(factRes.persisted[0]!.record.tier, 'L2')
      assert.equal(factRes.persisted[0]!.record.category, 'fact')
      assert.ok(factRes.persisted[0]!.record.content.includes('Windows 11'))

      // 4. Coding commands ("删除/清除/移除...") must NOT trigger natural forget or trash memories
      assert.equal(extractForgetQuery('删除登录模块的旧兼容代码'), null)
      assert.equal(extractForgetQuery('清除缓存目录下的临时文件'), null)
      assert.equal(extractForgetQuery('移除多余的鉴权日志'), null)
      assert.equal(extractForgetQuery('删除关于旧公司的记忆'), '旧公司')
      assert.equal(extractForgetQuery('从记忆里删除旧公司地址'), '旧公司地址')

      const loginRule = await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '登录模块规范',
        content: '登录模块使用 HttpOnly Cookie 保存会话。',
      })
      const codingCmd = await svc.distillTurn({
        sessionId: 's-code-del',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '删除登录模块的旧兼容代码',
      })
      assert.notEqual(codingCmd.reason, 'natural-forget')
      assert.equal(svc.getById(loginRule.record.id)?.status, 'active')

      // 5. Declarative rules containing subordinate "为什么/怎么/如何" MUST still be saved
      assert.equal(isQuestionClause('请记住：报错提示里必须写清楚为什么失败以及怎么修复。'), false)
      assert.equal(isQuestionClause('最终决定：文档开头统一先讲如何本地启动。'), false)

      const ruleWithWhy = await svc.distillTurn({
        sessionId: 's-why',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '请记住：报错提示里必须写清楚为什么失败以及怎么修复。',
      })
      assert.equal(ruleWithWhy.persisted.length, 1)
      assert.equal(ruleWithWhy.persisted[0]!.record.tier, 'L0')

      const decWithHow = await svc.distillTurn({
        sessionId: 's-how',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '最终决定：所有项目文档开头统一先讲如何本地启动与运行。',
      })
      assert.equal(decWithHow.persisted.length, 1)
      assert.equal(decWithHow.persisted[0]!.record.tier, 'L1')
    } finally {
      await svc.dispose()
    }
  })

  it('performs lossless v2 JSON backup & restore preserving paused items, multi-workspace notes, custom personas, pitfall counts, session-only items, and links', async () => {
    const src = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    const dst = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )

    try {
      const wsA = src.registerWorkspace('/projects/alpha-app')
      const wsB = src.registerWorkspace('/projects/beta-api')
      const customPersona = src.createPersona({ icon: '', nameZh: '研发专用', nameEn: 'Dev Only' })

      const mPaused = await src.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        workspaceId: wsA,
        personaId: customPersona.id,
        title: '暂停中的决定',
        content: '暂时保留这条决定但先不注入。',
      })
      src.setMemoryPaused(mPaused.record.id, true)

      const mWsB = await src.save({
        tier: 'L2',
        category: 'fact',
        scope: 'workspace',
        workspaceId: wsB,
        personaId: customPersona.id,
        title: 'Beta 服务端口约定',
        content: 'Beta API 本地固定监听 8088 端口。',
      })

      const mPitfall = await src.save({
        tier: 'L2',
        category: 'pitfall',
        scope: 'workspace',
        workspaceId: wsA,
        title: '端口冲突排查',
        content: '先查占用再重启。',
        pitfallTrigger: '端口被旧进程占用',
        pitfallFix: '先结束残留进程或改用动态端口',
      })
      src.store.incrementPreventedCount([mPitfall.record.id])
      src.store.incrementPreventedCount([mPitfall.record.id])
      src.store.incrementPreventedCount([mPitfall.record.id])
      src.store.incrementPreventedCount([mPitfall.record.id])

      await src.save({
        tier: 'L2',
        category: 'fact',
        scope: 'workspace',
        workspaceId: wsA,
        sourceSessionId: 'sess-only-1',
        sessionOnly: true,
        title: '单会话临时备注',
        content: '只在 sess-only-1 会话里可见的临时信息。',
      })

      src.store.linkMemories(mWsB.record.id, mPitfall.record.id, 2.5)

      const backupJson = src.exportJson()
      const parsed = JSON.parse(backupJson) as {
        format: string
        count: number
        workspaces: Array<{ workspaceId: string; folderName: string }>
        personas: Array<{ id: string }>
        links: Array<{ sourceId: string; targetId: string }>
      }
      assert.equal(parsed.format, 'dsh-memory-cortex/v2')
      assert.equal(parsed.count, 4)
      assert.ok(parsed.workspaces.some(w => w.folderName === 'alpha-app'))
      assert.ok(parsed.workspaces.some(w => w.folderName === 'beta-api'))
      assert.ok(parsed.personas.some(p => p.id === customPersona.id))
      assert.ok(parsed.links.length >= 1)

      const imp = await dst.importJson(backupJson)
      assert.equal(imp.imported, 4)
      assert.equal(imp.skipped, 0)

      // Workspaces folder-name mapping restored
      const restoredWsNames = dst.listWorkspaces().map(w => w.folderName)
      assert.ok(restoredWsNames.includes('alpha-app'))
      assert.ok(restoredWsNames.includes('beta-api'))

      // Custom persona restored
      assert.ok(dst.listPersonas().some(p => p.id === customPersona.id))

      // Paused memory restored with paused=true
      const dstAll = dst.list({
        workspaceId: wsA,
        personaId: customPersona.id,
        status: 'active',
        includePaused: true,
        scope: 'all',
      })
      const restoredPaused = dstAll.find(r => r.title === '暂停中的决定')
      assert.ok(restoredPaused?.paused === true, 'Paused memory must be preserved across backup/restore')

      // Pitfall preventedCount restored
      const dstPitfalls = dst.list({ workspaceId: wsA, category: 'pitfall', status: 'active' })
      const restoredPitfall = dstPitfalls.find(r => r.title === '端口冲突排查')
      assert.equal(restoredPitfall?.preventedCount, 4)

      // Cross-workspace memory restored and linked to pitfall
      const dstWsB = dst.list({ workspaceId: wsB, personaId: customPersona.id, scope: 'workspace' })
      const restoredWsB = dstWsB.find(r => r.title === 'Beta 服务端口约定')
      assert.ok(restoredWsB)
      const related = dst.getRelatedMemories(restoredWsB!.id, { workspaceId: wsA })
      assert.ok(related.some(r => r.title === '端口冲突排查'), 'Associative memory links must survive restore')
    } finally {
      await src.dispose()
      await dst.dispose()
    }
  })

  it('enforces standalone CSRF / Host DNS-rebinding guards and falls back gracefully on EADDRINUSE', async () => {
    const cfg1 = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      webUi: { enabled: true, standalone: true, host: '127.0.0.1', port: 0 },
    })
    const svc1 = new MemoryCortexService(cfg1)
    const server1 = new MemoryWebUiServer(svc1, cfg1)

    const url1 = await server1.start()
    const port1 = server1.port!
    const cfg2 = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      webUi: { enabled: true, standalone: true, host: '127.0.0.1', port: port1 },
    })
    const svc2 = new MemoryCortexService(cfg2)
    const server2 = new MemoryWebUiServer(svc2, cfg2)

    try {
      // 1. Cross-origin POST blocked (403)
      const badOrigin = await sendRawHttp(`${url1}/api/memories`, {
        method: 'POST',
        headers: {
          Host: `127.0.0.1:${port1}`,
          Origin: 'https://evil.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content: 'evil prompt injection' }),
      })
      assert.equal(badOrigin.status, 403)

      // 2. Cross-site Sec-Fetch-Site blocked (403)
      const badFetchSite = await sendRawHttp(`${url1}/api/memories`, {
        method: 'POST',
        headers: {
          Host: `127.0.0.1:${port1}`,
          'Sec-Fetch-Site': 'cross-site',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content: 'evil prompt injection' }),
      })
      assert.equal(badFetchSite.status, 403)

      // 3. no-cors text/plain POST blocked (415)
      const badCt = await sendRawHttp(`${url1}/api/memories`, {
        method: 'POST',
        headers: {
          Host: `127.0.0.1:${port1}`,
          'Content-Type': 'text/plain',
        },
        body: JSON.stringify({ content: 'evil prompt injection' }),
      })
      assert.equal(badCt.status, 415)

      // 4. DNS rebinding foreign Host header blocked (403)
      const badHost = await sendRawHttp(`${url1}/api/overview`, {
        method: 'GET',
        headers: { Host: `attacker.example:${port1}` },
      })
      assert.equal(badHost.status, 403)

      // 5. Same-origin JSON POST succeeds (201)
      const goodPost = await sendRawHttp(`${url1}/api/memories`, {
        method: 'POST',
        headers: {
          Host: `127.0.0.1:${port1}`,
          Origin: `http://127.0.0.1:${port1}`,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: '合法写入', content: '同源请求正常保存。', group: 'experience' }),
      })
      assert.equal(goodPost.status, 201)

      // 5b. Bodyless browser POST without JSON Content-Type or X-Requested-With is blocked (415)
      const bodylessNoHeader = await sendRawHttp(`${url1}/api/usage/reset`, {
        method: 'POST',
        headers: {
          Host: `127.0.0.1:${port1}`,
          Origin: `http://127.0.0.1:${port1}`,
        },
      })
      assert.equal(bodylessNoHeader.status, 415)

      const bodylessWithHeader = await sendRawHttp(`${url1}/api/usage/reset`, {
        method: 'POST',
        headers: {
          Host: `127.0.0.1:${port1}`,
          Origin: `http://127.0.0.1:${port1}`,
          'X-Requested-With': 'dsh-memory-cortex',
        },
      })
      assert.equal(bodylessWithHeader.status, 200)

      // 6. Second server on occupied port gracefully falls back to an ephemeral port instead of crashing
      const url2 = await server2.start()
      assert.ok(url2.startsWith('http://127.0.0.1:'))
      assert.notEqual(server2.port, port1)
    } finally {
      await server2.stop()
      await server1.stop()
      await svc2.dispose()
      await svc1.dispose()
    }
  })

  it('escapes HTML entities safely in highlightText without corrupting &amp;, &lt;, &gt;, &quot;', () => {
    const html = renderWebUiHtml('zh')
    const escMatch = html.match(/function escapeHtml\(str\)\s*\{[\s\S]*?\n    \}/)
    const hlMatch = html.match(/function highlightText\(text, query\)\s*\{[\s\S]*?\n    \}/)
    assert.ok(escMatch && hlMatch, 'Expected escapeHtml and highlightText in rendered HTML')

    const sandbox: Record<string, unknown> = {}
    vm.runInNewContext(`${escMatch[0]}\n${hlMatch[0]}`, sandbox)
    const highlightText = sandbox['highlightText'] as (text: string, query: string) => string

    const sample = 'A & B < C > "D"'
    assert.equal(
      highlightText(sample, 'amp lt gt quot'),
      'A &amp; B &lt; C &gt; &quot;D&quot;',
      'Searching entity names must never corrupt escaped HTML entities',
    )
    assert.equal(
      highlightText(sample, 'A & B'),
      '<mark>A</mark> <mark>&amp;</mark> <mark>B</mark> &lt; C &gt; &quot;D&quot;',
    )
  })

  it('runs bucket-indexed tidy() fast while merging near-duplicates accurately', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      for (let i = 0; i < 110; i += 1) {
        await svc.save({
          tier: 'L2',
          category: 'fact',
          scope: 'global',
          title: `独立条目编号 ${i}`,
          content: `这是彼此无关的测试记录内容编号_${i}_tok_${i * 17}。`,
        })
      }
      const d1 = await svc.save({
        tier: 'L2',
        scope: 'global',
        title: '图片压缩建议',
        content: '上传配图之前先用 WebP 格式压缩体积，加载速度更快。',
      })
      const d2 = await svc.save({
        tier: 'L2',
        scope: 'global',
        personaId: 'temp_other_cfg',
        title: '图片压缩建议',
        content: '上传配图之前先用 WebP 格式压缩一下体积，页面打开速度更快。',
      })
      // Move both into the same active persona so tidy() (not upsertMemory) must merge them
      await svc.correct({
        targetId: d2.record.id,
        newContent: d2.record.content,
        newPersonaId: d1.record.personaId,
        reason: 'simulate pre-existing duplicate',
      })

      const t0 = performance.now()
      const report = svc.tidy()
      const elapsed = performance.now() - t0
      assert.ok(report.merged >= 1, 'Expected near-duplicate entry to be merged by bucketed tidy()')
      assert.ok(elapsed < 1000, `Expected tidy() to complete quickly, took ${elapsed.toFixed(1)}ms`)
    } finally {
      await svc.dispose()
    }
  })
})
