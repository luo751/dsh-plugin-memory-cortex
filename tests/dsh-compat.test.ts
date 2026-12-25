import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import vm from 'node:vm'
import { Context } from '@deepseek-ai/cordis'
import * as MemoryCortexPlugin from '../src/index.js'
import { createMemoryTools } from '../src/tools.js'
import type { DshToolDefinition, DshWebServerRoute } from '../src/types.js'

/**
 * Strict validator mirroring DSH 0.4.0 `assertSupportedJsonSchema` & `assertObjectJsonSchema`.
 */
function assertValidDshJsonSchema(node: unknown, path = '$', requireObjectRoot = false): void {
  assert.ok(node && typeof node === 'object' && !Array.isArray(node), `${path} must be a plain object`)
  const obj = node as Record<string, unknown>

  if (requireObjectRoot) {
    assert.equal(obj['type'], 'object', `${path}.type must be "object"`)
  }

  // Child nodes must NEVER carry `required: true` (boolean) — only parent objects carry `required: string[]`.
  if ('required' in obj) {
    assert.equal(obj['type'], 'object', `${path}.required is only allowed on type="object"`)
    assert.ok(Array.isArray(obj['required']), `${path}.required must be a string array`)
    const props = (obj['properties'] ?? {}) as Record<string, unknown>
    for (const key of obj['required'] as unknown[]) {
      assert.equal(typeof key, 'string', `${path}.required entries must be strings`)
      assert.ok((key as string) in props, `${path}.required key "${String(key)}" must exist in properties`)
    }
  }

  if (obj['type'] === 'object' && obj['properties'] !== undefined) {
    assert.ok(
      obj['properties'] && typeof obj['properties'] === 'object' && !Array.isArray(obj['properties']),
      `${path}.properties must be a plain object`,
    )
    for (const [k, child] of Object.entries(obj['properties'] as Record<string, unknown>)) {
      assertValidDshJsonSchema(child, `${path}.properties.${k}`, false)
    }
  }

  if (obj['type'] === 'array' && obj['items'] !== undefined) {
    assertValidDshJsonSchema(obj['items'], `${path}.items`, false)
  }

  if (Array.isArray(obj['oneOf'])) {
    assert.ok(obj['oneOf'].length >= 2, `${path}.oneOf must have at least 2 branches`)
    obj['oneOf'].forEach((branch, idx) => assertValidDshJsonSchema(branch, `${path}.oneOf[${idx}]`, false))
  }
}

describe('DSH 0.4.0 Compatibility & Embedded UI', () => {
  it('registers 4 tools with strict DSH 0.4.0 JSON Schema and host: independent', async () => {
    const ctx = new Context()
    const registered: DshToolDefinition<any, any>[] = []
    ctx.provide('tools', {
      register(tool: DshToolDefinition<any, any>) {
        registered.push(tool)
        return () => {
          const i = registered.indexOf(tool)
          if (i >= 0) registered.splice(i, 1)
        }
      },
    })

    const fork = ctx.plugin(
      MemoryCortexPlugin,
      MemoryCortexPlugin.resolveConfig({
        dbPath: ':memory:',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: false },
      }),
    )
    await fork

    assert.equal(registered.length, 4)
    for (const tool of registered) {
      assert.equal(tool.host, 'independent', `${tool.name} should be host: independent`)
      assert.equal(tool.guidance, undefined, `${tool.name} must not emit legacy numeric guidance`)
      assertValidDshJsonSchema(tool.parameters, `${tool.name}.parameters`, true)
      assert.ok(tool.output && typeof tool.output.render === 'function', `${tool.name} must define output.render`)
      assertValidDshJsonSchema(tool.output.schema, `${tool.name}.output.schema`, true)
    }

    // Also validate createMemoryTools helper directly
    const directTools = createMemoryTools(ctx.get('memoryCortex')!)
    assert.equal(directTools.length, 4)

    await fork.dispose()
    assert.equal(registered.length, 0)
  })

  it('mounts embedded UI on ctx.webServer without opening an extra port, and disposes cleanly', async () => {
    const ctx = new Context()
    const routes: DshWebServerRoute[] = []
    ctx.provide('webServer', {
      register(route: DshWebServerRoute) {
        routes.push(route)
        return () => {
          const i = routes.indexOf(route)
          if (i >= 0) routes.splice(i, 1)
        }
      },
    })

    const fork = ctx.plugin(
      MemoryCortexPlugin,
      MemoryCortexPlugin.resolveConfig({
        dbPath: ':memory:',
        profile: 'embed-test',
        workspaceRoot: '/projects/demo-app',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: true, standalone: false },
      }),
    )
    await fork

    const cortex = ctx.get('memoryCortex')!
    assert.equal(cortex.webUiUrl, '/dsh-memory-cortex/')
    assert.equal(routes.length, 1)
    assert.equal(routes[0]!.kind, 'prefix')
    assert.equal(routes[0]!.path, '/dsh-memory-cortex')

    // Mirror DSH 0.4.0 dsh-host-webserver exact match() logic:
    // prefix routes match `pathname === prefix || pathname.startsWith(prefix + '/')`
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const match =
        routes.find(r => r.kind === 'exact' && r.path === url.pathname) ??
        routes.find(r => r.kind === 'prefix' && (url.pathname === r.path || url.pathname.startsWith(`${r.path}/`)))
      if (match) {
        void match.handler(req, res)
      } else {
        res.writeHead(404)
        res.end('not found')
      }
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as AddressInfo).port
    const base = `http://127.0.0.1:${port}`

    try {
      // Exact path serves HTML with API_BASE auto-detection
      const htmlRes = await fetch(`${base}/dsh-memory-cortex?embedded=1&theme=dark`)
      assert.equal(htmlRes.status, 200)
      const html = await htmlRes.text()
      assert.ok(html.includes("const API_BASE ="))
      assert.ok(html.includes("is-embedded"))

      // Prefix API path works seamlessly
      const ovRes = await fetch(`${base}/dsh-memory-cortex/api/overview?lang=zh`)
      assert.equal(ovRes.status, 200)
      const ov = (await ovRes.json()) as { counts: { permanent: number } }
      assert.equal(typeof ov.counts.permanent, 'number')

      // POST via mounted prefix
      const postRes = await fetch(`${base}/dsh-memory-cortex/api/memories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          group: 'permanent',
          scope: 'global',
          title: '保持简短回答',
          content: '每次回答先给结论，不超过三句话。',
        }),
      })
      assert.equal(postRes.status, 201)

      const listRes = await fetch(`${base}/dsh-memory-cortex/api/memories?group=permanent&lang=zh`)
      assert.equal(listRes.status, 200)
      const list = (await listRes.json()) as { items: Array<{ title: string }> }
      assert.ok(list.items.some(i => i.title === '保持简短回答'))

      // Switching engine gear (fast <-> smart) works via mounted prefix route
      const smartRes = await fetch(`${base}/dsh-memory-cortex/api/engine-mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'smart' }),
      })
      assert.equal(smartRes.status, 200)
      const smartData = (await smartRes.json()) as { mode: string }
      assert.equal(smartData.mode, 'smart')

      const fastRes = await fetch(`${base}/dsh-memory-cortex/api/engine-mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'fast' }),
      })
      assert.equal(fastRes.status, 200)
      const fastData = (await fastRes.json()) as { mode: string }
      assert.equal(fastData.mode, 'fast')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await fork.dispose()
    }

    assert.equal(routes.length, 0, 'All webServer routes must be disposed on unload')
  })

  it('captures tool/call -> tool/result failure recovery loops into Pitfall Shield', async () => {
    const ctx = new Context()
    const fork = ctx.plugin(
      MemoryCortexPlugin,
      MemoryCortexPlugin.resolveConfig({
        dbPath: ':memory:',
        workspaceRoot: '/projects/pitfall-demo',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: false },
      }),
    )
    await fork

    const cortex = ctx.get('memoryCortex')!
    const fakeSession = { id: 'sess-pitfall', cwd: '/projects/pitfall-demo' }

    ctx.emit('session/event', fakeSession, {
      type: 'user/message',
      data: {
        source: { kind: 'user' },
        content: [{ type: 'text', text: 'Please run pnpm build and fix any missing dependency errors' }],
      },
    })
    ctx.emit('session/event', fakeSession, {
      type: 'tool/call',
      data: { callId: 'c1', name: 'bash' },
    })
    ctx.emit('session/event', fakeSession, {
      type: 'tool/result',
      data: {
        callId: 'c1',
        isError: true,
        content: [{ type: 'text', text: 'ENOENT: command pnpm build failed because node_modules missing' }],
      },
    })
    ctx.emit('session/event', fakeSession, {
      type: 'tool/call',
      data: { callId: 'c2', name: 'bash' },
    })
    ctx.emit('session/event', fakeSession, {
      type: 'tool/result',
      data: {
        callId: 'c2',
        isError: false,
        content: [{ type: 'text', text: 'Ran pnpm install first and build succeeded cleanly' }],
      },
    })
    ctx.emit('session/event', fakeSession, {
      type: 'assistant/message',
      data: {
        interrupted: false,
        message: { content: [{ type: 'text', text: 'I ran pnpm install first and then pnpm build succeeded cleanly.' }] },
      },
    })

    ctx.emit('agent/turn-stopping', { agent: { id: 'a1', session: fakeSession }, turn: 1 })
    await cortex.drainBackgroundTasks()

    const pitfalls = cortex.list({ category: 'pitfall', status: 'active' })
    assert.ok(pitfalls.length >= 1, 'Expected automatic pitfall card from fail->fix tool trajectory')

    // Verify agent/pre-step reminder carries a non-empty id field
    const res = await ctx.waterfall(
      'agent/pre-step',
      {
        agent: { id: 'a1', session: fakeSession },
        messages: [{ role: 'user', content: 'pnpm build 报错 missing node_modules', source: { kind: 'user' } }],
        turn: 2,
        step: 1,
      },
      async () => ({
        kind: 'enter' as const,
        messages: [{ role: 'user' as const, content: 'pnpm build 报错 missing node_modules', source: { kind: 'user' } }],
      }),
    )
    assert.equal(res.kind, 'enter')
    if (res.kind === 'enter' && res.messages.length > 1) {
      const injected = res.messages[res.messages.length - 1]!
      assert.ok(typeof injected.id === 'string' && injected.id.length > 0, 'Injected UserMessage must carry id')
      assert.equal(injected.role, 'user')
    }

    await fork.dispose()
  })

  it('dist/client.js embeds exclusively in plugin settings (plugins.bundle.config)', () => {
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
      location: { pathname: '/' },
      document: {
        baseURI: 'http://127.0.0.1:3000/',
        documentElement: {
          getAttribute: () => 'dark',
          classList: { contains: () => false },
        },
      },
    }
    vm.runInNewContext(clientCode, sandbox)
    assert.ok(loadedSpec !== null, 'client.js must call window.__ModuleLoader__.load')
    const spec = loadedSpec as LoadedSpec
    assert.equal(spec.id, 'dsh-memory-cortex')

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
    assert.equal(mod['name'], 'dsh-memory-cortex')
    assert.deepEqual(Array.from(mod['inject'] as string[]), ['slots'])
    assert.equal(typeof mod['apply'], 'function')

    const injectedSlots: string[] = []
    const registered: Array<{ name: string; id?: string; key?: string; label?: string }> = []
    const mockCtx = {
      slots: {
        inject(slotName: string, fn: () => unknown) {
          injectedSlots.push(slotName)
          return fn()
        },
        register(meta: { name: string; id?: string; key?: string; label?: string }, render: (props?: unknown) => unknown) {
          registered.push(meta)
          assert.equal(render({ view: 'summary' }), null, 'Summary view must return null')
          const el = render({})
          assert.ok(el)
          return () => {}
        },
      },
      effect(fn: () => unknown) {
        fn()
      },
    }

    ;(mod['apply'] as (ctx: unknown) => void)(mockCtx)
    assert.ok(injectedSlots.includes('plugins.bundle.config'))
    assert.ok(!injectedSlots.includes('sidebar.panellist'), 'Must not clutter left sidebar')
    assert.ok(!injectedSlots.includes('settings.section'), 'Must not clutter global Settings menu')
    assert.ok(registered.some(r => r.name === 'plugins.bundle.config' && r.key === 'dsh-memory-cortex'))
  })

  it('ignores internal DSH profile dirs (desktop) and formats default-workspace cleanly', async () => {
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
        workspaceRoot: 'C:\\Users\\demo\\.dsh\\profiles\\desktop',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: true, standalone: false },
      }),
    )
    await fork

    const cortex = ctx.get('memoryCortex')!
    assert.equal(
      cortex.listWorkspaces().length,
      0,
      'Internal .dsh/profiles/desktop directory must not appear in workspace list',
    )

    cortex.registerWorkspace('C:\\Users\\demo\\.dsh\\default-workspace')
    const workspaces = cortex.listWorkspaces()
    assert.equal(workspaces.length, 1)
    assert.equal(workspaces[0]!.folderName, 'default-workspace')

    // Verify Web UI overview shows friendly label "默认工作区" / "Default Workspace"
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      void routes[0]!.handler(req, res)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as AddressInfo).port
    try {
      const zhRes = await fetch(`http://127.0.0.1:${port}/dsh-memory-cortex/api/overview?lang=zh`)
      const zhOv = (await zhRes.json()) as { folders: Array<{ name: string }> }
      assert.deepEqual(
        zhOv.folders.map(f => f.name),
        ['默认工作区'],
      )
      const enRes = await fetch(`http://127.0.0.1:${port}/dsh-memory-cortex/api/overview?lang=en`)
      const enOv = (await enRes.json()) as { folders: Array<{ name: string }> }
      assert.deepEqual(
        enOv.folders.map(f => f.name),
        ['Default Workspace'],
      )
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await fork.dispose()
    }
  })

  it('migrates legacy memories off internal .dsh/profiles/desktop to default-workspace', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { DatabaseSync } = await import('node:sqlite')
    const dir = mkdtempSync(join(tmpdir(), 'dsh-ws-migrate-'))
    const dbPath = join(dir, 'memories.sqlite')

    try {
      // Create an initial DB using the plugin
      const ctx1 = new Context()
      const fork1 = ctx1.plugin(
        MemoryCortexPlugin,
        MemoryCortexPlugin.resolveConfig({
          dbPath,
          workspaceRoot: 'C:\\Users\\demo\\Documents\\deepseek-harness\\default-workspace',
          metabolism: { maintenanceIntervalMs: 0 },
          webUi: { enabled: false },
        }),
      )
      await fork1
      const c1 = ctx1.get('memoryCortex')!
      const defaultWsId = c1.workspaceId
      const saved = await c1.save({
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        title: '误存记录',
        content: '这条记录模拟之前误存在 desktop 目录下的记忆',
      })
      await fork1.dispose()

      // Inject a fake internal desktop workspace row and move the memory under it
      const db = new DatabaseSync(dbPath)
      db.prepare(
        'INSERT OR REPLACE INTO workspaces (workspace_id, folder_name, folder_path, last_seen_at) VALUES (?, ?, ?, ?)',
      ).run('ws_desktop_fake', 'desktop', 'C:\\Users\\demo\\.dsh\\profiles\\desktop', Date.now() + 1000)
      db.prepare('UPDATE memories SET workspace_id = ? WHERE id = ?').run('ws_desktop_fake', saved.record.id)
      db.close()

      // Reopen plugin: should migrate the memory to default-workspace and delete desktop
      const ctx2 = new Context()
      const fork2 = ctx2.plugin(
        MemoryCortexPlugin,
        MemoryCortexPlugin.resolveConfig({
          dbPath,
          workspaceRoot: 'C:\\Users\\demo\\.dsh\\profiles\\desktop',
          metabolism: { maintenanceIntervalMs: 0 },
          webUi: { enabled: false },
        }),
      )
      await fork2
      const c2 = ctx2.get('memoryCortex')!
      const wsList = c2.listWorkspaces()
      assert.equal(wsList.length, 1)
      assert.equal(wsList[0]!.folderName, 'default-workspace')
      const migrated = c2.getById(saved.record.id)
      assert.ok(migrated)
      assert.equal(migrated!.workspaceId, defaultWsId)
      await fork2.dispose()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('isolates host service registration errors without crashing apply', async () => {
    const ctx = new Context()
    ctx.provide('tools', {
      register() {
        throw new Error('simulated DSH tools rejection')
      },
    })
    ctx.provide('systemPrompt', {
      section() {
        throw new Error('simulated systemPrompt rejection')
      },
      context() {
        throw new Error('simulated systemPrompt context rejection')
      },
    })

    const fork = ctx.plugin(
      MemoryCortexPlugin,
      MemoryCortexPlugin.resolveConfig({
        dbPath: ':memory:',
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { enabled: false },
      }),
    )
    await fork
    const cortex = ctx.get('memoryCortex')!
    assert.ok(cortex && !cortex.disposed)
    await fork.dispose()
  })
})
