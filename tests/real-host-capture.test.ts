import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import MemoryCortexPlugin, { TurnCapture, contentToText, resolveConfig } from '../src/index.js'

describe('Real DSH turn capture (session/event -> agent/turn-stopping)', () => {
  it('flattens string and content-block messages to text', () => {
    assert.equal(contentToText('你好'), '你好')
    assert.equal(
      contentToText([
        { type: 'text', text: 'A' },
        { type: 'image', url: 'x' },
        { type: 'text', text: 'B' },
      ]),
      'A\nB',
    )
    assert.equal(contentToText(undefined), '')
  })

  it('captures only human user messages and non-interrupted assistant text, then clears', () => {
    const cap = new TurnCapture()
    const session = { id: 's1', header: { origin: 'user' } }
    cap.onSessionEvent(session, { type: 'user/message', data: { source: { kind: 'agent-instructions' }, content: 'IGNORED' } })
    cap.onSessionEvent(session, { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '记住：叫我老板' }] } })
    cap.onSessionEvent(session, { type: 'assistant/message', data: { turn: 1, interrupted: true, message: { content: [{ type: 'text', text: 'PARTIAL' }] } } })
    cap.onSessionEvent(session, { type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: '好的老板' }] } } })
    const out = cap.flush(session)
    assert.deepEqual(out, { userText: '记住：叫我老板', assistantText: '好的老板' })
    assert.equal(cap.flush(session), null)
  })

  it('ignores subagent sessions', () => {
    const cap = new TurnCapture()
    const sub = { header: { origin: 'subagent' } }
    cap.onSessionEvent(sub, { type: 'user/message', data: { source: { kind: 'user' }, content: 'x' } })
    assert.equal(cap.flush(sub), null)
  })

  it('stores a memory when turn-stopping carries ONLY { agent, turn } like the real host', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'dsh-memory-cortex-real-'))
    const ctx = new Context()
    ctx.provide('systemPrompt', { section: () => () => {}, context: () => () => {} })
    ctx.provide('tools', { register: () => () => {} })

    await ctx.plugin(
      MemoryCortexPlugin,
      resolveConfig({
        dbPath: join(tempDir, 'cortex.sqlite'),
        profile: 'real-shape',
        workspaceRoot: '/repos/real-shape',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: false },
      }),
    )
    const cortex = ctx.get('memoryCortex')!

    const session = { id: 'sess-real', cwd: '/repos/real-shape', header: { origin: 'user' } }
    ctx.emit('session/event', session, {
      type: 'user/message',
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: '请记住：以后叫我老板，每次回答结尾都加一个笑脸。' }] },
    })
    ctx.emit('session/event', session, {
      type: 'assistant/message',
      data: { turn: 1, step: 1, message: { content: [{ type: 'text', text: '好的老板，已经记下这个规矩。' }] } },
    })
    ctx.emit('agent/turn-stopping', { agent: { id: 'a1', session }, turn: 1 })
    await cortex.drainBackgroundTasks()

    const hits = await cortex.search({ query: '老板', limit: 5 })
    assert.ok(hits.length >= 1, 'memory distilled from real-shaped events must be searchable')
  })
})
