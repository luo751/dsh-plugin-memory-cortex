import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import vm from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import * as MemoryCortexPlugin from '../src/index.js'
import type { DshWebServerRoute } from '../src/types.js'

describe('Cross-Version DSH Compatibility Matrix (0.1.x - 0.4.0+)', () => {
  it('adapts real DSH streaming ctx.llm.stream() when llm.complete() is absent', async () => {
    const ctx = new Context()
    let streamCalled = 0
    ctx.provide('llm', {
      async *stream(options: { provider: string; model: string }) {
        streamCalled += 1
        assert.equal(options.provider, 'deepseek-account')
        assert.equal(options.model, 'deepseek-flash')
        yield {
          type: 'text-delta',
          text: '[{"tier":"L0","category":"rule","scope":"global","title":"简洁回答","content":"先给结论再展开细节。","tags":["style"],"confidence":0.9}]',
        }
      },
    })

    const fork = ctx.plugin(
      MemoryCortexPlugin,
      MemoryCortexPlugin.resolveConfig({
        dbPath: ':memory:',
        smart: { defaultMode: 'smart', cooldownMs: 0, maxCallTokens: 800, timeoutMs: 3000 },
        distill: { enabled: true, useLlm: true, minTurnChars: 10 },
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: false },
      }),
    )
    await fork

    const cortex = ctx.get('memoryCortex')!
    // Capture current model route via pre-step just like real DSH agent-loop
    await ctx.waterfall(
      'agent/pre-step',
      {
        agent: {
          id: 'a-stream',
          session: { id: 's-stream', cwd: 'C:\\projects\\app' },
          model: { current: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) },
        },
        messages: [{ role: 'user', content: '以后请先给结论再展开细节', source: { kind: 'user' } }],
        turn: 1,
        step: 1,
      },
      async () => ({
        kind: 'enter' as const,
        messages: [{ role: 'user' as const, content: '以后请先给结论再展开细节', source: { kind: 'user' } }],
      }),
    )

    const res = await cortex.distillTurn({
      sessionId: 's-stream',
      workspaceId: cortex.workspaceId,
      profile: cortex.profile,
      userText: '请记住以后回答先给结论再展开细节，保持精简。',
      assistantText: '好的，我记住了：先给结论再展开细节。',
    })
    assert.ok(streamCalled >= 1, 'Expected real DSH ctx.llm.stream() to be called')
    assert.ok(res.persisted.some(p => p.record.title === '简洁回答'))
    await fork.dispose()
  })

  it('supports DSH 0.1.x - 0.2.2 legacy host (requestRejection + ctx.sessions fallback)', async () => {
    const ctx = new Context()
    const routes: DshWebServerRoute[] = []
    ctx.provide('webServer', {
      register(route: DshWebServerRoute) {
        routes.push(route)
        return () => {}
      },
    })
    ctx.provide('connection', {
      requestRejection(req: IncomingMessage) {
        return req.headers['x-reject-test'] === '1' ? 403 : undefined
      },
    })
    ctx.provide('sessions', {
      list() {
        return [
          {
            id: 'legacy-chat-1',
            cwd: 'C:\\projects\\legacy-app',
            title: '旧版对话标题',
            header: { createdAt: Date.now() - 2000 },
          },
        ]
      },
    })

    const fork = ctx.plugin(
      MemoryCortexPlugin,
      MemoryCortexPlugin.resolveConfig({
        dbPath: ':memory:',
        workspaceRoot: 'C:\\projects\\legacy-app',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: true, standalone: false },
      }),
    )
    await fork

    assert.equal(routes.length, 1)
    assert.equal(routes[0]!.auth, undefined, 'Legacy 0.2.2 host should not require auth field')

    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      void routes[0]!.handler(req, res)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as AddressInfo).port
    try {
      const blocked = await fetch(`http://127.0.0.1:${port}/dsh-memory-cortex/api/overview`, {
        headers: { 'x-reject-test': '1' },
      })
      assert.equal(blocked.status, 403)

      const allowed = await fetch(`http://127.0.0.1:${port}/dsh-memory-cortex/api/overview`)
      assert.equal(allowed.status, 200)
      const ov = (await allowed.json()) as { sessions: Array<{ title: string }> }
      assert.ok(ov.sessions.some(s => s.title === '旧版对话标题'))
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await fork.dispose()
    }
  })

  it('passes auth: "required" on DSH 0.2.3+ / 0.3.x / 0.4.0+ hosts with connection.admit', async () => {
    const ctx = new Context()
    const routes: DshWebServerRoute[] = []
    ctx.provide('webServer', {
      register(route: DshWebServerRoute) {
        routes.push(route)
        return () => {}
      },
    })
    ctx.provide('connection', {
      admit() {
        return { kind: 'allow' }
      },
    })

    const fork = ctx.plugin(
      MemoryCortexPlugin,
      MemoryCortexPlugin.resolveConfig({
        dbPath: ':memory:',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: true, standalone: false },
      }),
    )
    await fork

    assert.equal(routes.length, 1)
    assert.equal(routes[0]!.kind, 'prefix')
    assert.equal(routes[0]!.path, '/dsh-memory-cortex')
    assert.equal(routes[0]!.auth, 'required')
    await fork.dispose()
  })

  it('resolves reverse-proxy subpath iframe URL via document.baseURI in dist/client.js', () => {
    const clientCode = readFileSync(join(process.cwd(), 'dist', 'client.js'), 'utf8')
    type LoadedSpec = { id: string; factory: (req: (id: string) => unknown) => Record<string, unknown> }
    let loadedSpec: LoadedSpec | null = null

    const sandbox: Record<string, unknown> = {
      URL,
      window: {
        __ModuleLoader__: {
          load(spec: LoadedSpec) {
            loadedSpec = spec
          },
        },
      },
      location: { pathname: '/', origin: 'https://nas.local' },
      document: {
        baseURI: 'https://nas.local/app/fn-deepseek-harness/',
        documentElement: {
          getAttribute: () => 'light',
          classList: { contains: () => false },
        },
      },
    }
    vm.runInNewContext(clientCode, sandbox)
    const spec = loadedSpec as unknown as LoadedSpec
    assert.ok(spec)

    const mockReact = {
      createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }),
      useState: (init: unknown) => [init, () => {}],
      useRef: (init: unknown) => ({ current: init }),
      useEffect: () => {},
    }
    const mod = spec.factory((id: string) => {
      if (id === 'react') return mockReact
      throw new Error(`Unexpected require(${id})`)
    })
    const Panel = mod['MemoryEmbeddedPanel'] as (props: { fullPage?: boolean }) => {
      children: Array<{ type: string; props: { src?: string } }>
    }
    const tree = Panel({ fullPage: true })
    const iframe = tree.children.find(c => c.type === 'iframe')
    assert.ok(iframe && iframe.props.src)
    assert.ok(
      iframe.props.src!.startsWith('/app/fn-deepseek-harness/dsh-memory-cortex/?embedded=1'),
      `Unexpected subpath src: ${iframe.props.src}`,
    )
  })

  it('declares wide cross-version engines.dsh and peerDependencies ranges in package.json', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
      engines?: { dsh?: string; node?: string }
      peerDependencies?: Record<string, string>
    }
    assert.ok(pkg.engines?.dsh?.includes('>=0.1.0-rc.7'))
    assert.ok(pkg.engines?.dsh?.includes('>=0.2.0-rc.0'))
    assert.ok(pkg.engines?.dsh?.includes('>=0.3.0-rc.0'))
    assert.ok(pkg.engines?.dsh?.includes('>=0.4.0-rc.0'))
    assert.equal(pkg.peerDependencies?.['@deepseek-ai/cordis'], '>=4.0.0-0 <5.0.0')
    assert.equal(pkg.peerDependencies?.['@deepseek-ai/schemastery'], '>=3.18.0-0 <5.0.0')
  })
})
