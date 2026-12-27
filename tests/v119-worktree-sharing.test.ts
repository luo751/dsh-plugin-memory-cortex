import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  MemoryCortexService,
  computeProjectMemoryKey,
  resolveConfig,
} from '../src/index.js'
import { createMemoryTools } from '../src/tools.js'
import { MemoryWebUiServer } from '../src/webui.js'

function tryGit(args: string[], cwd: string): boolean {
  try {
    execFileSync('git', args, { cwd, stdio: 'ignore', timeout: 5000 })
    return true
  } catch {
    return false
  }
}

describe('v1.19 Git Worktree Project-Level Memory Sharing', () => {
  it('computes the same projectKey for linked Git worktrees and a distinct key for unrelated repos', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-wt-key-'))
    const repoMain = join(root, 'repo-main')
    const repoSub = join(repoMain, 'packages', 'app')
    const worktreeB = join(root, 'repo-wt-b')
    const otherDir = join(root, 'unrelated-project')
    mkdirSync(repoSub, { recursive: true })
    mkdirSync(otherDir, { recursive: true })

    try {
      const hasGit = tryGit(['init'], repoMain)
      if (hasGit) {
        tryGit(['config', 'user.email', 'test@example.com'], repoMain)
        tryGit(['config', 'user.name', 'Test User'], repoMain)
        writeFileSync(join(repoMain, 'README.md'), '# demo\n', 'utf8')
        tryGit(['add', 'README.md'], repoMain)
        tryGit(['commit', '-m', 'init'], repoMain)

        const keyMain = computeProjectMemoryKey(repoMain)
        const keySub = computeProjectMemoryKey(repoSub)
        const keyOther = computeProjectMemoryKey(otherDir)

        assert.equal(keyMain, keySub, 'Subdirectory of the same Git repo must share projectKey')
        assert.notEqual(keyMain, keyOther, 'Unrelated directory must have a distinct projectKey')

        if (tryGit(['worktree', 'add', '-b', 'feat-b', worktreeB], repoMain)) {
          const keyWtB = computeProjectMemoryKey(worktreeB)
          assert.equal(keyMain, keyWtB, 'Linked Git worktree must share projectKey with main worktree')
        }
      } else {
        // Fallback assertion when git binary is unavailable in environment
        assert.notEqual(computeProjectMemoryKey(repoMain), computeProjectMemoryKey(otherDir))
      }
    } finally {
      tryGit(['worktree', 'remove', '--force', worktreeB], repoMain)
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('shares decisions and pitfalls across worktrees while keeping todos and session-only notes isolated', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({
        dbPath: ':memory:',
        metabolism: { maintenanceIntervalMs: 0 },
      }),
    )
    const tools = createMemoryTools(svc)
    const memorySearch = tools.find(t => t.name === 'memory_search')!

    try {
      const wsA = svc.registerWorkspace('/repos/my-app-main')
      const wsB = svc.registerWorkspace('/repos/my-app-feature')
      const wsC = svc.registerWorkspace('/repos/other-client')
      const pkShared = 'project_shared_myapp01'
      const pkOther = 'project_other_client02'

      // Worktree A saves 4 memories:
      // 1. L1 decision (shared)
      const decision = await svc.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        workspaceId: wsA,
        projectKey: pkShared,
        title: '状态管理统一使用 Zustand',
        content: '前端模块统一采用 Zustand 管理跨组件状态，不再引入 Redux。',
      })
      // 2. L2 pitfall (shared)
      const pitfall = await svc.save({
        tier: 'L2',
        category: 'pitfall',
        scope: 'workspace',
        workspaceId: wsA,
        projectKey: pkShared,
        title: 'Windows 构建路径分隔符坑',
        content: '路径比较必须先将反斜杠归一化为正斜杠。',
        pitfallTrigger: 'Windows 上直接用字符串比较路径导致失败',
        pitfallFix: '先执行 path.replace(/\\\\/g, "/") 再比较',
      })
      // 3. L1 todo (worktree-local — must NOT share)
      const todo = await svc.save({
        tier: 'L1',
        category: 'todo',
        scope: 'workspace',
        workspaceId: wsA,
        projectKey: pkShared,
        title: 'main 分支重构待办',
        content: '记得在 main 分支下删除旧版兼容层代码。',
      })
      // 4. L2 session-only experience (session-local — must NOT share)
      const sessionOnly = await svc.save({
        tier: 'L2',
        category: 'experience',
        scope: 'workspace',
        workspaceId: wsA,
        projectKey: pkShared,
        sessionOnly: true,
        sourceSessionId: 'session-wt-a',
        title: '当前对话临时笔记',
        content: '仅限当前对话使用的临时排查结论 Zustand。',
      })

      assert.equal(decision.record.projectKey, pkShared)
      assert.equal(pitfall.record.projectKey, pkShared)
      assert.equal(todo.record.projectKey, null, 'todo must never receive a shared projectKey')
      assert.equal(sessionOnly.record.projectKey, null, 'sessionOnly must never receive a shared projectKey')

      // Worktree B searches with shared projectKey -> sees decision & pitfall, NOT todo or sessionOnly
      const searchB = await svc.search({
        query: 'Zustand Windows 路径 待办 临时笔记',
        workspaceId: wsB,
        projectKey: pkShared,
        sessionId: 'session-wt-b',
        limit: 10,
      })
      const idsB = searchB.map(r => r.record.id)
      assert.ok(idsB.includes(decision.record.id), 'Worktree B should recall shared decision')
      assert.ok(idsB.includes(pitfall.record.id), 'Worktree B should recall shared pitfall')
      assert.ok(!idsB.includes(todo.record.id), 'Worktree B must NOT see Worktree A todo')
      assert.ok(!idsB.includes(sessionOnly.record.id), 'Worktree B must NOT see Worktree A sessionOnly note')

      // Worktree B working context includes decision, excludes todo
      const workingB = svc.renderWorkingContext(wsB, undefined, 'session-wt-b', pkShared)
      assert.ok(workingB.includes('状态管理统一使用 Zustand'), 'Working context in Worktree B should include shared decision')
      assert.ok(!workingB.includes('main 分支重构待办'), 'Working context in Worktree B must NOT include Worktree A todo')

      // Worktree B recall reminder finds shared pitfall
      const recallB = await svc.buildRecallReminder({
        sessionId: 'session-wt-b',
        workspaceId: wsB,
        projectKey: pkShared,
        query: 'Windows 路径分隔符报错怎么办',
        turn: 1,
      })
      assert.ok(recallB.text?.includes('Windows') || recallB.injectedIds.includes(pitfall.record.id), 'Recall reminder in Worktree B should include shared pitfall')
      assert.ok(!recallB.injectedIds.includes(todo.record.id), 'Open todo from Worktree A must NOT leak into Worktree B turn 1 reminder')

      // memory_search tool with ids expansion honors shared projectKey
      const origResolveWs = svc.resolveWorkspaceId.bind(svc)
      const origResolvePk = svc.resolveProjectMemoryKey.bind(svc)
      svc.resolveWorkspaceId = () => wsB
      svc.resolveProjectMemoryKey = () => pkShared
      try {
        const expanded = (await memorySearch.execute(
          { ids: [decision.record.id, pitfall.record.id, todo.record.id, sessionOnly.record.id] },
          { sessionId: 'session-wt-b', cwd: '/repos/my-app-feature' },
        )) as { count: number; items: Array<{ id: string }> }
        const expIds = expanded.items.map(i => i.id)
        assert.ok(expIds.includes(decision.record.id))
        assert.ok(expIds.includes(pitfall.record.id))
        assert.ok(!expIds.includes(todo.record.id))
        assert.ok(!expIds.includes(sessionOnly.record.id))
      } finally {
        svc.resolveWorkspaceId = origResolveWs
        svc.resolveProjectMemoryKey = origResolvePk
      }

      // Unrelated Repo C with different projectKey sees NONE of Worktree A's memories
      const searchC = await svc.search({
        query: 'Zustand Windows 路径 待办',
        workspaceId: wsC,
        projectKey: pkOther,
        sessionId: 'session-repo-c',
        limit: 10,
      })
      assert.equal(searchC.length, 0, 'Unrelated repository must never see Worktree A memories')
      const workingC = svc.renderWorkingContext(wsC, undefined, 'session-repo-c', pkOther)
      assert.ok(!workingC.includes('Zustand'), 'Unrelated repo working context must not leak shared decision')
    } finally {
      await svc.dispose()
    }
  })

  it('caches projectKey lookups and bypasses deferred buffering for identity/explicit rules while flushing short sessions on drain', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({
        dbPath: ':memory:',
        metabolism: { maintenanceIntervalMs: 0 },
      }),
    )
    try {
      const k1 = svc.resolveProjectMemoryKey(process.cwd())
      const t0 = performance.now()
      const k2 = svc.resolveProjectMemoryKey(process.cwd())
      const elapsedMs = performance.now() - t0
      assert.equal(k1, k2)
      assert.ok(elapsedMs < 15, `Cached projectKey lookup should avoid spawning git (took ${elapsedMs.toFixed(2)}ms)`)

      // Core identity bypasses deferred turn aggregation immediately
      const idRes = await svc.distillTurn({
        sessionId: 's-bypass-id',
        workspaceId: svc.workspaceId,
        projectKey: k1,
        profile: svc.profile,
        userText: '以后叫我阿哲。',
        deferPersistence: true,
      })
      assert.equal(idRes.skipped, false)
      assert.ok(idRes.persisted.some(p => p.record.tier === 'L0' && p.record.content.includes('阿哲')))

      // Explicit rule bypasses deferred turn aggregation immediately
      const ruleRes = await svc.distillTurn({
        sessionId: 's-bypass-rule',
        workspaceId: svc.workspaceId,
        projectKey: k1,
        profile: svc.profile,
        userText: '请记住：写 TypeScript 代码时禁止使用 any 类型。',
        deferPersistence: true,
      })
      assert.equal(ruleRes.skipped, false)
      assert.ok(ruleRes.persisted.length >= 1)

      // Ordinary single turn is buffered, then flushed cleanly on drain()
      const buffered = await svc.distillTurn({
        sessionId: 's-short-flush',
        workspaceId: svc.workspaceId,
        projectKey: k1,
        profile: svc.profile,
        userText: '最终决定：新接口统一采用分页返回结构并带上总数。',
        deferPersistence: true,
      })
      assert.equal(buffered.reason, 'deferred-turn-aggregation')
      await svc.distiller.drain()
      const flushedDecisions = svc.list({ status: 'active', category: 'decision' })
      assert.ok(flushedDecisions.some(d => d.content.includes('分页返回结构')))
    } finally {
      await svc.dispose()
    }
  })

  it('returns rawSummary on preview recentSessions so redacted summaries save cleanly via historical-references API', async () => {
    const cfg = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      webUi: { port: 0 },
    })
    const svc = new MemoryCortexService(cfg)
    const webUi = new MemoryWebUiServer(svc, cfg)
    const url = await webUi.start()
    try {
      const rawSummary = '部署配置使用密钥 [REDACTED:API_KEY] 完成鉴权'
      svc.registerSession({ sessionId: 's-redacted-ref', workspaceId: svc.workspaceId, title: '部署鉴权讨论' })
      svc.updateSessionSummary('s-redacted-ref', rawSummary, svc.workspaceId)

      const prevRes = await fetch(`${url}/api/preview?folder=${encodeURIComponent(svc.workspaceId)}&lang=zh`)
      assert.equal(prevRes.status, 200)
      const prev = (await prevRes.json()) as {
        recentSessions: Array<{ sessionId: string; folderKey: string; summary: string; rawSummary: string }>
      }
      const ref = prev.recentSessions.find(s => s.sessionId === 's-redacted-ref')
      assert.ok(ref, 'Expected session summary in preview recentSessions')
      assert.ok(ref.summary.includes('[已脱敏]'), 'Display summary should be humanized')
      assert.equal(ref.rawSummary, rawSummary, 'rawSummary must preserve exact DB string')

      const saveRes = await fetch(`${url}/api/historical-references/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dsh-memory-cortex' },
        body: JSON.stringify({
          sessionId: ref.sessionId,
          workspaceId: ref.folderKey,
          expectedSummary: ref.rawSummary,
          memory: { title: '部署鉴权讨论', content: ref.rawSummary, scope: 'workspace', category: 'experience' },
        }),
      })
      assert.equal(saveRes.status, 201, 'Saving redacted history reference with rawSummary must succeed')
    } finally {
      await webUi.stop()
      await svc.dispose()
    }
  })
})
