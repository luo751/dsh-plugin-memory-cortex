import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import MemoryCortexPlugin, { resolveConfig } from '../src/index.js'
import type {
  DshPreStepDecision,
  DshPromptContext,
  DshPromptSection,
  DshToolDefinition,
} from '../src/types.js'

/** Minimal faithful host harness mirroring DSH 0.3.0-rc.4 Cordis services. */
function createMockDshHost(ctx: Context) {
  const sections = new Map<string, DshPromptSection>()
  const contexts = new Map<string, DshPromptContext>()
  const tools = new Map<string, DshToolDefinition>()

  ctx.provide('systemPrompt', {
    section(sec: DshPromptSection) {
      sections.set(sec.name, sec)
      return () => {
        sections.delete(sec.name)
      }
    },
    context(c: DshPromptContext) {
      contexts.set(c.name, c)
      return () => {
        contexts.delete(c.name)
      }
    },
  })

  ctx.provide('tools', {
    register(tool: DshToolDefinition) {
      tools.set(tool.name, tool)
      return () => {
        tools.delete(tool.name)
      }
    },
  })

  return { sections, contexts, tools }
}

describe('Cordis Plugin Lifecycle, Schema Validation & Reversibility', () => {
  it('validates configuration via @deepseek-ai/schemastery and rejects invalid bounds', () => {
    const defaults = resolveConfig({})
    assert.equal(defaults.profile, 'default')
    assert.equal(defaults.budgets.pinnedTokens, 400)
    assert.equal(defaults.privacy.mode, 'redact')

    assert.throws(() => {
      resolveConfig({ privacy: { mode: 'invalid-mode' as 'redact', entropyThreshold: 3.6, customPatterns: [] } })
    })
  })

  it('mounts cleanly in real Cordis container, runs end-to-end flows, and reverses 100% on dispose & reload', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'dsh-memory-cortex-'))
    const dbPath = join(tempDir, 'cortex.sqlite')

    const ctx = new Context()
    const host = createMockDshHost(ctx)

    try {
      const fork = ctx.plugin(
        MemoryCortexPlugin,
        resolveConfig({
          dbPath,
          profile: 'dev-test',
          workspaceRoot: '/repos/cordis-e2e',
          metabolism: { maintenanceIntervalMs: 0 },
          webUi: { enabled: false },
        }),
      )

      await fork

      // 1. Verify all DSH extension surfaces mounted
      const cortex = ctx.get('memoryCortex')
      assert.ok(cortex, 'ctx.get("memoryCortex") service should be mounted')
      assert.ok(host.sections.has('memory-cortex:pinned'))
      assert.ok(host.contexts.has('memory-cortex:working'))
      assert.deepEqual(
        [...host.tools.keys()].sort(),
        ['memory_correct', 'memory_forget', 'memory_save', 'memory_search'],
      )

      // 2. Exercise model-callable tools (`memory_save` & `memory_search`)
      const saveTool = host.tools.get('memory_save')!
      const saveOut = (await saveTool.execute(
        {
          title: '金额字段单位规范',
          content: '所有对外结算金额必须以整数分（cent）传输，严禁使用浮点元。',
          tier: 'L0',
          category: 'rule',
          scope: 'workspace',
          topicKey: 'billing:unit',
        },
        { cwd: '/repos/cordis-e2e', sessionId: 'sess-e2e' },
      )) as { id: string; outcome: string }
      assert.equal(saveOut.outcome, 'created')

      // Verify L0 SystemPrompt section renders the pinned rule
      const pinnedProvider = host.sections.get('memory-cortex:pinned')!.text
      const pinnedRendered =
        typeof pinnedProvider === 'function'
          ? pinnedProvider({ session: { id: 'sess-e2e', cwd: '/repos/cordis-e2e' } })
          : pinnedProvider
      assert.ok(pinnedRendered.includes('金额字段单位规范'))

      // 3. Exercise non-blocking async distillation via `agent/turn-stopping`
      ctx.emit('agent/turn-stopping', {
        turn: 1,
        agent: { id: 'agent-1', session: { id: 'sess-e2e', cwd: '/repos/cordis-e2e' } },
        userText: '排查发现：Windows 上子进程管道未关闭会导致单测挂起，根因是定时器没有调用 unref()。',
        assistantText: '已记录该踩坑根因并修复。',
      })
      await cortex.drainBackgroundTasks()

      const searchTool = host.tools.get('memory_search')!
      const searchOut = (await searchTool.execute(
        { query: '定时器 unref 挂起' },
        { cwd: '/repos/cordis-e2e' },
      )) as { count: number; items: Array<{ title: string }> }
      assert.ok(searchOut.count >= 1, 'Async-distilled pitfall should be searchable')

      // 4. Exercise `agent/pre-step` dynamic L2/L1 recall on user message vs tool-result step skip
      const userStepDecision = (await ctx.waterfall(
        'agent/pre-step',
        {
          agent: { id: 'agent-1', session: { id: 'sess-e2e', cwd: '/repos/cordis-e2e' } },
          messages: [{ role: 'user', content: [{ type: 'text', text: '为什么 Windows 单测会挂起？' }], source: { kind: 'user' } }],
          turn: 2,
          step: 1,
        },
        async (): Promise<DshPreStepDecision> => ({
          kind: 'enter',
          messages: [{ role: 'user', content: [{ type: 'text', text: '为什么 Windows 单测会挂起？' }], source: { kind: 'user' } }],
        }),
      )) as DshPreStepDecision
      assert.equal(userStepDecision.kind, 'enter')
      assert.equal(userStepDecision.messages.length, 2, 'Should append recall reminder behind user message')
      assert.equal(userStepDecision.messages[1]!.source?.kind, 'memory-cortex-recall')

      // Tool-result step (source.kind !== 'user') must NOT inject duplicate memory reminder
      const toolStepDecision = (await ctx.waterfall(
        'agent/pre-step',
        {
          agent: { id: 'agent-1', session: { id: 'sess-e2e', cwd: '/repos/cordis-e2e' } },
          messages: [{ role: 'user', content: [{ type: 'text', text: 'tool output' }], source: { kind: 'tool-result' } }],
          turn: 2,
          step: 2,
        },
        async (): Promise<DshPreStepDecision> => ({
          kind: 'enter',
          messages: [{ role: 'user', content: [{ type: 'text', text: 'tool output' }], source: { kind: 'tool-result' } }],
        }),
      )) as DshPreStepDecision
      assert.equal(toolStepDecision.kind, 'enter')
      assert.equal(toolStepDecision.messages.length, 1, 'Tool-result steps must not be polluted with memory reminders')

      // 5. Dispose plugin -> verify 100% reversible teardown!
      const prevService = cortex
      await fork.dispose()

      assert.equal(ctx.get('memoryCortex'), undefined, 'memoryCortex service must be unregistered on dispose')
      assert.equal(host.sections.size, 0, 'SystemPrompt sections must be unregistered on dispose')
      assert.equal(host.contexts.size, 0, 'SystemPrompt contexts must be unregistered on dispose')
      assert.equal(host.tools.size, 0, 'All memory_* tools must be unregistered on dispose')
      assert.equal(prevService.disposed, true, 'MemoryCortexService must be marked disposed')

      // 6. Hot-reload plugin against same SQLite file -> verify lossless state recovery
      const reloadedFork = ctx.plugin(
        MemoryCortexPlugin,
        resolveConfig({
          dbPath,
          profile: 'dev-test',
          workspaceRoot: '/repos/cordis-e2e',
          metabolism: { maintenanceIntervalMs: 0 },
          webUi: { enabled: false },
        }),
      )
      await reloadedFork

      assert.equal(host.tools.size, 4, 'Tools should re-register cleanly on reload')
      const reloadedCortex = ctx.get('memoryCortex')!
      assert.ok(reloadedCortex, 'memoryCortex service should remount on reload')
      const reloadedHits = await reloadedCortex.search({ query: '金额字段 整数分' })
      assert.equal(reloadedHits.length, 1, 'Persisted SQLite memories must survive plugin reload')

      await reloadedFork.dispose()
    } finally {
      await ctx.fiber.dispose()
      rmSync(tempDir, { recursive: true, force: true })
    }
  })
})
