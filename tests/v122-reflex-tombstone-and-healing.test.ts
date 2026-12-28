import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import vm from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import {
  computeErrorSimHash,
  hammingDistance64,
  normalizeErrorFrame,
  sanitizeControlAndBidi,
} from '../src/antibody.js'
import MemoryCortexPlugin, {
  MemoryCortexService,
  computeProjectMemoryKey,
  estimateTokens,
  resolveConfig,
} from '../src/index.js'
import { createMemoryTools } from '../src/tools.js'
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
]

const DECORATIVE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

describe('v1.22.0 Instant Pitfall Reflex, Tombstones, Outcome Self-Healing & Soul Polish', () => {
  it('computes identical projectKey via pure node:fs for repo root, subdir, and linked worktree without git binary', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-v122-fsgit-'))
    const repoMain = join(root, 'repo-main')
    const repoSub = join(repoMain, 'src', 'nested')
    const gitDir = join(repoMain, '.git')
    const wtMetaDir = join(gitDir, 'worktrees', 'feat-x')
    const wtDir = join(root, 'repo-wt-x')
    const plainDir = join(root, 'no-git-here')

    mkdirSync(repoSub, { recursive: true })
    mkdirSync(wtMetaDir, { recursive: true })
    mkdirSync(wtDir, { recursive: true })
    mkdirSync(plainDir, { recursive: true })

    try {
      // Simulate real .git/config and linked worktree .git file + commondir
      writeFileSync(
        join(gitDir, 'config'),
        '[core]\n\trepositoryformatversion = 0\n[remote "origin"]\n\turl = git@github.com:demo/Sample-Repo.git\n',
        'utf8',
      )
      writeFileSync(join(wtMetaDir, 'commondir'), '../..\n', 'utf8')
      writeFileSync(join(wtDir, '.git'), `gitdir: ${wtMetaDir}\n`, 'utf8')

      const kMain = computeProjectMemoryKey(repoMain)
      const kSub = computeProjectMemoryKey(repoSub)
      const kWt = computeProjectMemoryKey(wtDir)
      const kPlain = computeProjectMemoryKey(plainDir)

      assert.equal(kMain, kSub, 'Subdirectory must share projectKey with repo root')
      assert.equal(kMain, kWt, 'Linked worktree must share projectKey via pure node:fs')
      assert.notEqual(kMain, kPlain, 'Non-git folder must have distinct projectKey')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('matches 64-bit SimHash errors across timestamps/line numbers and appends reflex cure on tools/post-execute without breaking structured values or L0 cache', async () => {
    const errA =
      '2026-12-28T05:10:01.123Z Error: ERR_MODULE_NOT_FOUND Cannot find package "@deepseek-ai/cordis" imported from C:\\Users\\alice\\AppData\\Local\\Temp\\run-1\\dist\\index.js:42:17 (120ms)'
    const errB =
      '2026-12-28T09:55:44.987Z Error: ERR_MODULE_NOT_FOUND Cannot find package "@deepseek-ai/cordis" imported from C:\\Users\\bob\\AppData\\Local\\Temp\\run-99\\dist\\index.js:118:9 (45ms)'
    const errUnrelated =
      'SyntaxError: Unexpected token "}" in JSON at position 55 while parsing package.json'

    const sigA = computeErrorSimHash(errA)
    const sigB = computeErrorSimHash(errB)
    const sigUnrel = computeErrorSimHash(errUnrelated)
    assert.ok(sigA && sigB && sigUnrel)
    assert.ok(
      hammingDistance64(sigA.hi, sigA.lo, sigB.hi, sigB.lo) <= 4,
      `Similar normalized errors should have Hamming distance <= 4 (normA=${normalizeErrorFrame(errA)})`,
    )
    assert.ok(
      hammingDistance64(sigA.hi, sigA.lo, sigUnrel.hi, sigUnrel.lo) > 8,
      'Unrelated errors must not collide',
    )

    // Verify Bidi & control sanitization
    assert.equal(sanitizeControlAndBidi('hello\u202E\nworld\r\t!'), 'hello world !')

    const ctx = new Context()
    const fork = ctx.plugin(
      MemoryCortexPlugin,
      resolveConfig({
        dbPath: ':memory:',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: false, standalone: false },
      }),
    )
    await fork

    try {
      const svc = ctx.get('memoryCortex')!
      await svc.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        title: '常驻规则',
        content: '回答保持简洁。',
      })
      const pitfall = await svc.save({
        tier: 'L2',
        category: 'pitfall',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: 'Cordis 模块未安装报错',
        content: '先运行 npm ci 再构建。',
        pitfallTrigger: errA,
        pitfallFix: '在项目根目录执行 npm ci 后重新运行 npm run build',
      })

      const pinnedBefore = svc.renderPinnedSection(svc.workspaceId, undefined, 's-reflex')

      // Trigger tools/post-execute on a matching shell error -> appends [避坑提醒]
      const accepted = await ctx.waterfall(
        'tools/post-execute',
        { name: 'run_command', sessionId: 's-reflex', cwd: process.cwd() },
        { isError: true, content: [{ type: 'text', text: errB }] },
        async () => ({ kind: 'accept', content: [{ type: 'text', text: errB }] }),
      )
      assert.equal(accepted.kind, 'accept')
      assert.ok(
        accepted.content?.some(c => c.text?.includes('[避坑提醒]') && c.text?.includes('npm ci')),
        'Matching tool error must append [避坑提醒] cure block',
      )
      assert.equal(svc.getById(pitfall.record.id)?.preventedCount, 1)

      // Pinned L0 section must stay byte-identical
      const pinnedAfter = svc.renderPinnedSection(svc.workspaceId, undefined, 's-reflex')
      assert.equal(pinnedAfter, pinnedBefore, 'Tool reflex must never mutate L0 pinned prefix')

      // Structured decision with `value` MUST NOT be modified
      const structured = await ctx.waterfall(
        'tools/post-execute',
        { name: 'run_command', sessionId: 's-reflex-2', cwd: process.cwd() },
        { isError: true, content: [{ type: 'text', text: errB }] },
        async () => ({ kind: 'accept', value: { exitCode: 1 }, content: [{ type: 'text', text: errB }] }),
      )
      assert.equal(structured.content?.length, 1, 'Structured tool decision carrying value must remain untouched')
    } finally {
      await fork.dispose()
    }
  })

  it('prevents re-learning trashed memories via tombstones and clears tombstones on restore or manual save', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const saved = await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '部署端口约定',
        content: '最终决定：本地调试端口统一使用 8787。',
      })
      assert.equal(svc.forget(saved.record.id, 'No longer needed'), true)

      // Background auto-distillation must NOT re-add tombstoned fact
      const distillBlocked = await svc.distillTurn({
        sessionId: 's-tomb-1',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '最终决定：本地调试端口统一使用 8787。',
      })
      assert.equal(distillBlocked.persisted.length, 0, 'Tombstoned memory must not be re-learned automatically')

      // Restoring from Trash clears the tombstone
      const restored = svc.restore(saved.record.id)
      assert.ok(restored && restored.status === 'active')
      assert.equal(
        svc.store.isTombstoned({
          profile: svc.profile,
          scope: 'workspace',
          workspaceId: svc.workspaceId,
          title: '部署端口约定',
          content: '最终决定：本地调试端口统一使用 8787。',
        }),
        false,
        'Restoring memory must clear matching tombstone',
      )
    } finally {
      await svc.dispose()
    }
  })

  it('auto-pauses unconfirmed memories after 3 harmful outcomes while strictly protecting confirmed and L0 rules', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      const unconfirmed = await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '未经确认的旧配置技巧',
        content: '用旧参数 --legacy-peer 可以跳过检查。',
        confidence: 0.6,
        sourceKind: 'inferred',
        confirmed: false,
      })
      const confirmedRec = await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '人工确认的发布流程',
        content: '发布前必须运行完整单元测试。',
        confidence: 0.6,
        sourceKind: 'user_confirmed',
        confirmed: true,
      })
      const pinnedL0 = await svc.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        title: '代码注释规范',
        content: '关键算法保留简洁英文注释。',
        confidence: 0.6,
        sourceKind: 'inferred',
        confirmed: false,
      })

      const ids = [unconfirmed.record.id, confirmedRec.record.id, pinnedL0.record.id]
      svc.recordRecallOutcome(ids, 'harmful')
      svc.recordRecallOutcome(ids, 'harmful')
      const third = svc.recordRecallOutcome(ids, 'harmful')

      assert.ok(third.pausedIds.includes(unconfirmed.record.id), 'Unconfirmed L2 must auto-pause after 3 harmful turns')
      assert.equal(svc.getById(unconfirmed.record.id)?.paused, true)
      assert.equal(svc.getById(confirmedRec.record.id)?.paused, false, 'Confirmed memory must be 100% immune')
      assert.equal(svc.getById(confirmedRec.record.id)?.harmfulCount, 0)
      assert.equal(svc.getById(pinnedL0.record.id)?.paused, false, 'L0 pinned rule must be 100% immune')
      assert.equal(svc.getById(pinnedL0.record.id)?.harmfulCount, 0)
    } finally {
      await svc.dispose()
    }
  })

  it('preserves session dead-ends across compaction, enforces subagent read-only isolation, and syncs/dedups AGENTS.md', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'dsh-v122-agents-'))
    try {
      // Pre-existing manual AGENTS.md content
      writeFileSync(
        join(tempDir, 'AGENTS.md'),
        '# My Project Guide\n\n- Keep all API handlers under src/api.\n- 最终决定：后端统一使用 Node 22 原生 sqlite 模块。\n',
        'utf8',
      )

      const svc = new MemoryCortexService(
        resolveConfig({
          dbPath: ':memory:',
          workspaceRoot: tempDir,
          metabolism: { maintenanceIntervalMs: 0 },
        }),
      )
      const tools = createMemoryTools(svc)
      const saveTool = tools.find(t => t.name === 'memory_save')!
      const searchTool = tools.find(t => t.name === 'memory_search')!

      try {
        // 1. Read-only AGENTS.md dedup skips already-documented workspace decision
        const dedupRes = await svc.distillTurn({
          sessionId: 's-agents',
          workspaceId: svc.workspaceId,
          profile: svc.profile,
          userText: '最终决定：后端统一使用 Node 22 原生 sqlite 模块。',
        })
        assert.equal(dedupRes.persisted.length, 0, 'Duplicate workspace decision already in AGENTS.md must be skipped')

        // 2. Sync confirmed workspace rule to AGENTS.md idempotently without losing manual content
        await svc.save({
          tier: 'L0',
          category: 'rule',
          scope: 'workspace',
          workspaceId: svc.workspaceId,
          title: '零第三方运行时依赖',
          content: '禁止引入重型第三方运行时依赖。',
          sourceKind: 'user_confirmed',
          confirmed: true,
        })
        const sync1 = svc.syncProjectAgentsMd(svc.workspaceId, 'zh')
        assert.equal(sync1.writtenCount, 1)
        assert.ok(existsSync(sync1.filePath))
        const content1 = readFileSync(sync1.filePath, 'utf8')
        assert.ok(content1.includes('Keep all API handlers under src/api.'), 'Manual AGENTS.md lines must be preserved')
        assert.ok(content1.includes('<!-- dsh-memory-cortex:begin -->'))
        assert.ok(content1.includes('零第三方运行时依赖'))

        // Idempotent second sync does not duplicate marker block
        svc.syncProjectAgentsMd(svc.workspaceId, 'zh')
        const content2 = readFileSync(sync1.filePath, 'utf8')
        assert.equal(content2.split('<!-- dsh-memory-cortex:begin -->').length - 1, 1)

        // 3. Dead-ends appear in working context ONLY after compaction
        svc.recordSessionDeadEnd('s-compact', svc.workspaceId, '方案 A 直接修改全局 prototype 走不通')
        const beforeCompaction = svc.renderWorkingContext(svc.workspaceId, undefined, 's-compact')
        assert.ok(!beforeCompaction.includes('方案 A 直接修改全局 prototype 走不通'))
        svc.markSessionCompacted('s-compact')
        const afterCompaction = svc.renderWorkingContext(svc.workspaceId, undefined, 's-compact')
        assert.ok(afterCompaction.includes('方案 A 直接修改全局 prototype 走不通'))

        // 4. Subagent isolation: strips soul & recent sessions, refuses memory_save, allows memory_search
        svc.updateSoulProfile('general', { enabled: true, seedType: 'witty_friend' })
        const subPinned = svc.renderPinnedSection(svc.workspaceId, 'general', 's-sub', undefined, true)
        assert.ok(!subPinned.includes('犀利损友'), 'Subagent pinned prompt must strip personal soul block')
        assert.ok(subPinned.includes('零第三方运行时依赖'), 'Subagent pinned prompt must keep technical rules')

        const subSave = (await saveTool.execute(
          { title: '子智能体写入尝试', content: '不应写入主记忆库。' },
          { agent: { session: { id: 's-sub', cwd: tempDir, header: { origin: 'subagent' } } } },
        )) as { outcome: string }
        assert.equal(subSave.outcome, 'skipped_subagent_readonly')

        const subSearch = (await searchTool.execute(
          { query: '零第三方运行时依赖' },
          { agent: { session: { id: 's-sub', cwd: tempDir, header: { origin: 'subagent' } } } },
        )) as { count: number }
        assert.ok(subSearch.count >= 1, 'Subagent must still have read-only memory_search access')
      } finally {
        await svc.dispose()
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('tracks accurate merged turns & assistant context for soul highlights and passes all Web UI gates', async () => {
    const cfg = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      webUi: { port: 0 },
    })
    const svc = new MemoryCortexService(cfg)
    const webUi = new MemoryWebUiServer(svc, cfg)
    const url = await webUi.start()

    try {
      svc.updateSoulProfile('general', { enabled: true, seedType: 'partner' })

      // 3 deferred turns: turn 1 has praise + assistant context -> merged count must be 3 and highlight preserves context
      await svc.distillTurn({
        sessionId: 's-soul-agg',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '哈哈哈绝了，这个思路太清晰了',
        assistantText: '我们可以把数据库迁移拆成两步来做。其余细节稍后补齐。',
        deferPersistence: true,
      })
      await svc.distillTurn({
        sessionId: 's-soul-agg',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '那第二阶段什么时候开始比较稳？',
        assistantText: '等测试跑绿之后再切。',
        deferPersistence: true,
      })
      await svc.distillTurn({
        sessionId: 's-soul-agg',
        workspaceId: svc.workspaceId,
        profile: svc.profile,
        userText: '好的，那就按这个节奏推进。',
        assistantText: '没问题。',
        deferPersistence: true,
      })

      const sp = svc.getSoulProfile('general')
      assert.equal(sp.interactionTurns, 3, 'Merged 3-turn batch must count as 3 real turns, not 1')
      const highlights = svc.list({ status: 'active' }).filter(m => m.tags.includes('soul-highlight'))
      assert.ok(highlights.length >= 1, 'Expected soul-highlight captured from turn 1 praise')
      assert.ok(
        highlights[0]!.content.includes('数据库迁移'),
        'Highlight must include assistant first-sentence context',
      )

      // Web UI gates: ZH/EN parity, 0 banned jargon (including SimHash/MemRL/Tombstone), 0 emoji, valid vm.Script
      assert.deepEqual(Object.keys(WEBUI_I18N.zh).sort(), Object.keys(WEBUI_I18N.en).sort())
      for (const lang of ['zh', 'en'] as const) {
        for (const [k, val] of Object.entries(WEBUI_I18N[lang])) {
          assert.ok(!DECORATIVE_EMOJI_RE.test(val), `Emoji leaked in ${lang}.${k}`)
          for (const term of BANNED_JARGON) {
            assert.ok(!val.includes(term), `Jargon "${term}" leaked in ${lang}.${k}: ${val}`)
          }
        }
        const html = await (await fetch(`${url}/?lang=${lang}`)).text()
        const match = html.match(/<script>([\s\S]*?)<\/script>/)
        assert.ok(match)
        assert.doesNotThrow(() => new vm.Script(match[1]!, { filename: `v122-${lang}.js` }))
        for (const term of BANNED_JARGON) {
          assert.ok(!html.includes(term), `Jargon "${term}" leaked in rendered ${lang} HTML`)
        }
      }
    } finally {
      await webUi.stop()
      await svc.dispose()
    }
  })

  it('v1.22.2: settles recall outcome against the PREVIOUS turn on agent/pre-step without blaming newly recalled memories', async () => {
    const ctx = new Context()
    const fork = ctx.plugin(
      MemoryCortexPlugin,
      resolveConfig({
        dbPath: ':memory:',
        workspaceRoot: '/repos/v1222-causal',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: false, standalone: false },
      }),
    )
    await fork

    try {
      const svc = ctx.get('memoryCortex')!
      const memA = await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '缓存序列化二进制协议',
        content: '缓存序列化二进制协议使用旧版定长报文头。',
        confirmed: false,
        sourceKind: 'inferred',
      })
      const memB = await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '增量分块同步策略',
        content: '增量分块同步策略按校验和差量下发，避免全量覆盖。',
        confirmed: false,
        sourceKind: 'inferred',
      })

      const session = { id: 'sess-causal', cwd: '/repos/v1222-causal' }
      const runPreStep = async (text: string, turn: number) => {
        const messages = [{ role: 'user' as const, content: [{ type: 'text' as const, text }], source: { kind: 'user' } }]
        return (ctx as unknown as { waterfall: (...args: unknown[]) => Promise<unknown> }).waterfall(
          'agent/pre-step',
          { agent: { id: 'agent-1', session }, messages, turn, step: 1 },
          async () => ({ kind: 'enter', messages }),
        )
      }

      // Turn 1: user asks about 缓存序列化二进制协议 -> recalls ONLY memA
      await runPreStep('帮我查一下缓存序列化二进制协议怎么配的', 1)
      ;(ctx as unknown as { emit: (...args: unknown[]) => void }).emit('agent/turn-stopping', {
        agent: { id: 'agent-1', session },
        turn: 1,
        userText: '帮我查一下缓存序列化二进制协议怎么配的',
        assistantText: '按缓存序列化二进制协议处理。',
      })
      // After Turn 1 stopping (before Turn 2 feedback), memA must still have 0 helpful and 0 harmful
      const aAfterT1 = svc.getById(memA.record.id)!
      assert.equal(aAfterT1.helpfulCount ?? 0, 0)
      assert.equal(aAfterT1.harmfulCount ?? 0, 0)

      // Turn 2: user corrects Turn 1 AND mentions 增量分块同步策略 (recalling memB in Turn 2)
      await runPreStep('不对，别这么改，换用增量分块同步策略', 2)
      const aAfterT2 = svc.getById(memA.record.id)!
      const bAfterT2 = svc.getById(memB.record.id)!
      assert.equal(aAfterT2.harmfulCount ?? 0, 1, 'memA from Turn 1 must receive harmfulCount === 1 on Turn 2 correction')
      assert.equal(bAfterT2.harmfulCount ?? 0, 0, 'memB newly recalled in Turn 2 must NOT take blame for Turn 1')

      // Turn 3: normal continuation -> settles memB from Turn 2 as helpful
      await runPreStep('好的，那继续完善测试', 3)
      const bAfterT3 = svc.getById(memB.record.id)!
      assert.equal(bAfterT3.helpfulCount ?? 0, 1, 'memB from Turn 2 must receive helpfulCount === 1 on Turn 3 continuation')
      assert.equal(bAfterT3.harmfulCount ?? 0, 0)
    } finally {
      await fork.dispose()
    }
  })

  it('v1.22.2: auto-crystallizes soul on the 12th casual turn even when distillTurn returns early with no structured facts', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      svc.updateSoulProfile('general', { enabled: true, seedType: 'partner', rapportMode: 'natural' })
      assert.equal(svc.getSoulProfile('general').pendingTurns, 0)
      assert.equal(svc.getSoulProfile('general').lastCrystallizedAt, null)

      // 12 short casual turns (hitting below-min-length / trivial-utterance / no-high-signal-facts early returns)
      const casualLines = [
        '好的',
        '行',
        '收到',
        '嗯嗯',
        '知道了',
        '先这样吧',
        '今天天气还行',
        '午饭吃面条',
        '稍微歇会儿',
        '继续看看',
        '差不多了',
        '收工啦',
      ]
      for (let i = 0; i < 12; i += 1) {
        await svc.distillTurn({
          sessionId: 's-casual-12',
          workspaceId: svc.workspaceId,
          profile: svc.profile,
          userText: casualLines[i]!,
          assistantText: '好。',
        })
      }

      const after12 = svc.getSoulProfile('general')
      assert.equal(after12.interactionTurns, 12)
      assert.equal(after12.pendingTurns, 0, 'Soul must crystallize immediately on reaching 12 pendingTurns')
      assert.ok(after12.lastCrystallizedAt !== null, 'lastCrystallizedAt must be populated right after 12th turn')
    } finally {
      await svc.dispose()
    }
  })

  it('v1.22.2: strictly enforces workingTokens ceiling after compaction and prioritizes Dead-Ends over Topic Map', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({
        dbPath: ':memory:',
        budgets: { workingTokens: 120 },
        metabolism: { maintenanceIntervalMs: 0 },
      }),
    )
    try {
      await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        workspaceId: svc.workspaceId,
        title: '构建脚本规范',
        content: '统一用 npm run build 输出 dist。',
      })
      for (let i = 1; i <= 5; i += 1) {
        await svc.save({
          tier: 'L2',
          category: 'fact',
          scope: 'workspace',
          workspaceId: svc.workspaceId,
          title: `长期主题条目${i}`,
          content: `用于验证主题地图在紧凑预算下让位给已排除死路的背景信息${i}。`,
          tags: [`主题标签${i}`],
        })
      }

      const sid = 's-tight-compact'
      svc.recordSessionDeadEnd(sid, svc.workspaceId, '死路一：直接改写全局原型链导致宿主崩溃')
      svc.recordSessionDeadEnd(sid, svc.workspaceId, '死路二：同步阻塞执行外部脚本触发超时')
      svc.recordSessionDeadEnd(sid, svc.workspaceId, '死路三：绕过事务直接写库导致锁冲突')
      svc.recordSessionDeadEnd(sid, svc.workspaceId, '死路四：硬编码本地绝对路径在容器里失效')
      svc.markSessionCompacted(sid)

      const rendered = svc.renderWorkingContext(svc.workspaceId, undefined, sid)
      const tokens = estimateTokens(rendered)
      assert.ok(tokens <= 120, `Expected renderWorkingContext <= 120 tokens, got ${tokens}`)
      assert.ok(rendered.includes('已排除的尝试'), 'Dead-Ends must be prioritized into working context')
      const deIdx = rendered.indexOf('已排除的尝试')
      const mapIdx = rendered.indexOf('Long-Term Memory Topic Map')
      if (mapIdx !== -1) {
        assert.ok(deIdx < mapIdx, 'Dead-Ends block must appear before Topic Map')
      }
    } finally {
      await svc.dispose()
    }
  })
})
