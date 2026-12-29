import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import * as MemoryCortexPlugin from '../src/index.js'
import type { DshWebServerRoute } from '../src/types.js'

describe('v1.3.0 Per-Chat (Session) Memory Controls', () => {
  it('captures chat titles, isolates chat-only memories, honors Clean Mode & per-chat persona override', async () => {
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
        profile: 'v13-test',
        workspaceRoot: 'C:\\Users\\demo\\Documents\\deepseek-harness\\default-workspace',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: true, standalone: false },
      }),
    )
    await fork

    const cortex = ctx.get('memoryCortex')!
    const wsCwd = 'C:\\Users\\demo\\Documents\\deepseek-harness\\default-workspace'
    const chatA = { id: 'sess-alpha', cwd: wsCwd }
    const chatB = { id: 'sess-beta', cwd: wsCwd }

    // 1. Register chats via real DSH session/event (user/message + session/title)
    ctx.emit('session/event', chatA, {
      type: 'user/message',
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: '帮我写一份周报草稿' }] },
    })
    ctx.emit('session/event', chatA, {
      type: 'session/title',
      data: { title: '本周工作周报' },
    })
    ctx.emit('session/event', chatB, {
      type: 'user/message',
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: '一起聊聊周末去哪玩' }] },
    })

    const sessions = cortex.listSessions(cortex.workspaceId)
    assert.equal(sessions.length, 2)
    assert.equal(sessions.find(s => s.sessionId === 'sess-alpha')?.title, '本周工作周报')
    assert.equal(sessions.find(s => s.sessionId === 'sess-beta')?.title, '一起聊聊周末去哪玩')

    // 2. Save a workspace-wide rule, a custom-config rule, and a chat-A-only rule
    const workConfig = cortex.createPersona({ icon: '', nameZh: '工作配置', nameEn: 'Work Config' })
    await cortex.save({
      tier: 'L0',
      category: 'rule',
      scope: 'global',
      personaId: 'all',
      title: '全局习惯',
      content: '回答请简短直接。',
    })
    await cortex.save({
      tier: 'L0',
      category: 'rule',
      scope: 'global',
      personaId: workConfig.id,
      title: '工作模式规则',
      content: '列出要点和风险评估。',
    })
    await cortex.save({
      tier: 'L0',
      category: 'rule',
      scope: 'workspace',
      personaId: 'all',
      sessionOnly: true,
      sourceSessionId: 'sess-alpha',
      title: '周报专属格式',
      content: '本次周报统一按【本周完成 / 下周计划】两段输出。',
    })

    // Chat A sees its own chat-only rule; Chat B does NOT
    const pinnedA = cortex.renderPinnedSection(cortex.workspaceId, undefined, 'sess-alpha')
    const pinnedB = cortex.renderPinnedSection(cortex.workspaceId, undefined, 'sess-beta')
    assert.ok(pinnedA.includes('周报专属格式'))
    assert.ok(!pinnedB.includes('周报专属格式'))
    assert.ok(pinnedA.includes('全局习惯') && pinnedB.includes('全局习惯'))

    // 3. Per-chat persona override on Chat A -> sees '工作模式规则'; Chat B stays 'general'
    cortex.updateSessionSettings('sess-alpha', { personaOverride: workConfig.id })
    const pinnedAWork = cortex.renderPinnedSection(cortex.workspaceId, undefined, 'sess-alpha')
    const pinnedBGen = cortex.renderPinnedSection(cortex.workspaceId, undefined, 'sess-beta')
    assert.ok(pinnedAWork.includes('工作模式规则'))
    assert.ok(!pinnedBGen.includes('工作模式规则'))

    // 4. Clean Mode (memoryPaused) on Chat A suppresses ALL injection & auto-distillation
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      void routes[0]!.handler(req, res)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as AddressInfo).port
    const base = `http://127.0.0.1:${port}/dsh-memory-cortex`

    try {
      const pauseRes = await fetch(`${base}/api/sessions/sess-alpha`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memoryPaused: true }),
      })
      assert.equal(pauseRes.status, 200)
      assert.equal(cortex.renderPinnedSection(cortex.workspaceId, undefined, 'sess-alpha'), '')
      assert.equal(cortex.renderWorkingContext(cortex.workspaceId, undefined, 'sess-alpha'), '')
      const recallPaused = await cortex.buildRecallReminder({
        sessionId: 'sess-alpha',
        workspaceId: cortex.workspaceId,
        query: '周报',
      })
      assert.equal(recallPaused.text, null)

      // Preview API reflects Clean Mode
      const prevRes = await fetch(`${base}/api/preview?session=sess-alpha&lang=zh`)
      const prev = (await prevRes.json()) as { memoryPaused: boolean; pinnedItems: unknown[] }
      assert.equal(prev.memoryPaused, true)
      assert.equal(prev.pinnedItems.length, 0)

      // Chat B is completely unaffected
      assert.ok(cortex.renderPinnedSection(cortex.workspaceId, undefined, 'sess-beta').includes('全局习惯'))

      // Save chat-only note through Web UI API (scope: 'chat')
      const chatSaveRes = await fetch(`${base}/api/memories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          group: 'project',
          scope: 'chat',
          sessionId: 'sess-beta',
          title: '周末想去海边',
          content: '预算控制在 1000 元以内。',
        }),
      })
      assert.equal(chatSaveRes.status, 201)

      const onlyBRes = await fetch(`${base}/api/memories?group=project&session=sess-beta&onlyThisChat=1&lang=zh`)
      const onlyB = (await onlyBRes.json()) as { items: Array<{ title: string; sessionOnly: boolean }> }
      assert.equal(onlyB.items.length, 1)
      assert.equal(onlyB.items[0]!.title, '周末想去海边')
      assert.equal(onlyB.items[0]!.sessionOnly, true)

      // Chat A turn-stopping skips auto-distill while paused
      const countBefore = cortex.list({ status: 'active' }).length
      ctx.emit('agent/turn-stopping', {
        agent: { id: 'a1', session: chatA },
        turn: 2,
        userText: '请记住：以后周报全用英文写，不要用中文。',
        assistantText: '好的，以后周报全用英文写。',
      })
      await cortex.drainBackgroundTasks()
      assert.equal(cortex.list({ status: 'active' }).length, countBefore)
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await fork.dispose()
    }
  })

  it('syncs existing non-subagent DSH chats with real titles from ctx.sessionQuery', async () => {
    const ctx = new Context()
    const routes: DshWebServerRoute[] = []
    ctx.provide('webServer', {
      register(route: DshWebServerRoute) {
        routes.push(route)
        return () => {}
      },
    })
    ctx.provide('sessionQuery', {
      async listSessions() {
        return [
          {
            header: {
              id: 'hist-1',
              createdAt: Date.now() - 1000,
              cwd: 'C:\\Users\\demo\\Documents\\deepseek-harness\\default-workspace',
            },
          },
          {
            header: {
              id: 'hist-sub',
              createdAt: Date.now(),
              cwd: 'C:\\Users\\demo\\Documents\\deepseek-harness\\default-workspace',
              origin: 'subagent',
            },
          },
        ]
      },
      async readTitleSnapshots(ids: readonly string[]) {
        return ids.map(id => ({
          sessionId: id,
          status: 'fulfilled' as const,
          value: { title: id === 'hist-1' ? { text: '历史项目讨论' } : { text: '子代理内部任务' } },
        }))
      },
    })

    const fork = ctx.plugin(
      MemoryCortexPlugin,
      MemoryCortexPlugin.resolveConfig({
        dbPath: ':memory:',
        workspaceRoot: 'C:\\Users\\demo\\Documents\\deepseek-harness\\default-workspace',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: true, standalone: false },
      }),
    )
    await fork

    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      void routes[0]!.handler(req, res)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as AddressInfo).port
    try {
      const ovRes = await fetch(`http://127.0.0.1:${port}/dsh-memory-cortex/api/overview?lang=zh`)
      const ov = (await ovRes.json()) as { sessions: Array<{ sessionId: string; title: string }> }
      assert.equal(ov.sessions.length, 1)
      assert.equal(ov.sessions[0]!.sessionId, 'hist-1')
      assert.equal(ov.sessions[0]!.title, '历史项目讨论')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await fork.dispose()
    }
  })

  it('hides archived and side chats and matches DSH sidebar pinned/recency order 1:1', async () => {
    const ctx = new Context()
    const wsCwd = 'C:\\Users\\demo\\Documents\\deepseek-harness\\default-workspace'
    ctx.provide('workspaceRegistry', {
      archivedSessionIds: ['chat-archived'],
      pinnedSessionIds: ['chat-pinned'],
    })
    ctx.provide('sessionQuery', {
      async listSessions() {
        return [
          { header: { id: 'chat-recent', createdAt: 1000, cwd: wsCwd } },
          { header: { id: 'chat-archived', createdAt: 2000, cwd: wsCwd } },
          { header: { id: 'chat-side', createdAt: 3000, cwd: wsCwd, origin: 'side' } },
          { header: { id: 'chat-pinned', createdAt: 500, cwd: wsCwd } },
          { header: { id: 'chat-older', createdAt: 900, cwd: wsCwd } },
        ]
      },
      async readTitleSnapshots(ids: readonly string[]) {
        const map: Record<string, string> = {
          'chat-recent': '最近对话',
          'chat-archived': '已归档对话',
          'chat-side': '侧边对话',
          'chat-pinned': '主对话',
          'chat-older': '较早对话',
        }
        return ids.map(id => ({
          sessionId: id,
          status: 'fulfilled' as const,
          value: { title: map[id] ?? id },
        }))
      },
    })

    const fork = ctx.plugin(
      MemoryCortexPlugin,
      MemoryCortexPlugin.resolveConfig({
        dbPath: ':memory:',
        profile: 'v1101-test',
        workspaceRoot: wsCwd,
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: false, standalone: false },
      }),
    )
    await fork
    const cortex = ctx.get('memoryCortex')!
    try {
      // Seed a previously-cached archived session to prove sync hides it
      cortex.registerSession({ sessionId: 'chat-archived', workspaceId: cortex.workspaceId, title: '已归档对话' })
      await cortex.syncHostSessions(true)
      const list = cortex.listSessions(cortex.workspaceId)
      assert.deepEqual(
        list.map(s => s.title),
        ['主对话', '最近对话', '较早对话'],
      )
    } finally {
      await fork.dispose()
    }
  })

  it('hides blank/unstarted DSH sessions (null titleSnapshot or blank metadata) and shows them once started', async () => {
    const ctx = new Context()
    const wsCwd = 'C:\\Users\\demo\\Documents\\deepseek-harness\\default-workspace'
    let blankStarted = false
    ctx.provide('sessionQuery', {
      async listSessions() {
        return [
          { header: { id: 'chat-main', createdAt: 1000, cwd: wsCwd }, pinned: true },
          { header: { id: 'chat-blank-null-title', createdAt: 2000, cwd: wsCwd } },
          {
            header: { id: 'chat-blank-flag', createdAt: 2500, cwd: wsCwd },
            sessionListMetadata: { blank: true, lastPromptAt: null },
          },
          { header: { id: 'chat-real', createdAt: 1500, cwd: wsCwd } },
        ]
      },
      async readTitleSnapshots(ids: readonly string[]) {
        return ids.map(id => {
          if (id === 'chat-main') return { sessionId: id, status: 'fulfilled' as const, value: { title: '主对话' } }
          if (id === 'chat-real') return { sessionId: id, status: 'fulfilled' as const, value: { title: '真实对话' } }
          if (id === 'chat-blank-null-title') {
            return {
              sessionId: id,
              status: 'fulfilled' as const,
              value: { title: blankStarted ? '刚发出的新话题' : null },
            }
          }
          return { sessionId: id, status: 'fulfilled' as const, value: { title: null } }
        })
      },
    })

    const fork = ctx.plugin(
      MemoryCortexPlugin,
      MemoryCortexPlugin.resolveConfig({
        dbPath: ':memory:',
        profile: 'v1263-blank-test',
        workspaceRoot: wsCwd,
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: false, standalone: false },
      }),
    )
    await fork
    const cortex = ctx.get('memoryCortex')!
    try {
      // Simulate previously cached fallback row ("会话 12-28 22:22") from an older version
      cortex.registerSession({
        sessionId: 'chat-blank-null-title',
        workspaceId: cortex.workspaceId,
        title: '会话 12-28 22:22',
      })
      await cortex.syncHostSessions(true)
      const list1 = cortex.listSessions(cortex.workspaceId)
      assert.deepEqual(
        list1.map(s => s.title),
        ['主对话', '真实对话'],
      )

      // Once user actually sends a message and DSH assigns a title, next sync restores it automatically
      blankStarted = true
      await cortex.syncHostSessions(true)
      const list2 = cortex.listSessions(cortex.workspaceId)
      assert.deepEqual(
        list2.map(s => s.title),
        ['主对话', '刚发出的新话题', '真实对话'],
      )
    } finally {
      await fork.dispose()
    }
  })
})
