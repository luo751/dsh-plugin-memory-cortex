import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { MemoryCortexService, resolveConfig } from '../src/index.js'
import { MemoryWebUiServer } from '../src/webui.js'

describe('v1.20 Runtime Embedding Advanced Settings & Hot-Swap UI API', () => {
  it('defaults to local-hash, auto-detects remote dimensions, persists across restart, and validates endpoints', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'dsh-v120-emb-'))
    const dbPath = join(tempDir, 'emb-settings.sqlite')

    const stubVec = Array.from({ length: 64 }, (_, i) => (i === 0 ? 1 : 0))
    let stubHits = 0
    const stubServer = createServer((_req, res) => {
      stubHits += 1
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data: [{ embedding: stubVec }] }))
    })
    await new Promise<void>(resolve => stubServer.listen(0, '127.0.0.1', () => resolve()))
    const livePort = (stubServer.address() as AddressInfo).port
    const endpoint = `http://127.0.0.1:${livePort}/v1/embeddings`

    try {
      const cfg = resolveConfig({
        dbPath,
        metabolism: { maintenanceIntervalMs: 0 },
        webUi: { port: 0 },
      })
      const svc = new MemoryCortexService(cfg)
      const webUi = new MemoryWebUiServer(svc, cfg)
      const url = await webUi.start()

      try {
        // Seed one memory
        await svc.save({
          tier: 'L2',
          category: 'fact',
          scope: 'global',
          title: '本地向量测试条目',
          content: '用于验证切换外部模型后自动重建索引。',
        })

        // 1. Default state is local-hash
        const getRes = await fetch(`${url}/api/embedding`)
        assert.equal(getRes.status, 200)
        const initial = (await getRes.json()) as {
          settings: { provider: string; preset: string; dimensions: number }
          isLocalEndpoint: boolean
        }
        assert.equal(initial.settings.provider, 'local-hash')
        assert.equal(initial.settings.preset, 'local')
        assert.equal(initial.isLocalEndpoint, true)

        // 2. Reject invalid non-http endpoint with 400
        const badRes = await fetch(`${url}/api/embedding`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dsh-memory-cortex' },
          body: JSON.stringify({
            preset: 'openai-compatible',
            provider: 'openai-compatible',
            endpoint: 'ftp://invalid.local/embed',
            dimensions: 64,
          }),
        })
        assert.equal(badRes.status, 400)

        // 3. Auto-detect dimensions from stub server
        const detectRes = await fetch(`${url}/api/embedding/detect`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dsh-memory-cortex' },
          body: JSON.stringify({ endpoint, model: 'stub-64d' }),
        })
        assert.equal(detectRes.status, 200)
        const detected = (await detectRes.json()) as { ok: boolean; dimensions: number }
        assert.equal(detected.ok, true)
        assert.equal(detected.dimensions, 64)

        // 4. Switch to external provider and reindex
        const saveRes = await fetch(`${url}/api/embedding`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dsh-memory-cortex' },
          body: JSON.stringify({
            preset: 'openai-compatible',
            provider: 'openai-compatible',
            endpoint,
            model: 'stub-64d',
            dimensions: 64,
            reindex: true,
          }),
        })
        assert.equal(saveRes.status, 200)
        const saved = (await saveRes.json()) as {
          settings: { provider: string; model: string; dimensions: number }
          isLocalEndpoint: boolean
          reindex: { reindexed: number; skipped: number }
        }
        assert.equal(saved.settings.provider, 'openai-compatible')
        assert.equal(saved.settings.model, 'stub-64d')
        assert.equal(saved.settings.dimensions, 64)
        assert.equal(saved.isLocalEndpoint, true)
        assert.equal(saved.reindex.reindexed, 1)
        assert.equal(saved.reindex.skipped, 0)
        assert.ok(stubHits >= 2, 'Expected both detect probe and reindex call')

        // 5. Manual reindex endpoint works cleanly
        const reindexRes = await fetch(`${url}/api/embedding/reindex`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dsh-memory-cortex' },
          body: '{}',
        })
        assert.equal(reindexRes.status, 200)
      } finally {
        await webUi.stop()
        await svc.dispose()
      }

      // 6. Verify settings persist across restart on the same SQLite DB
      const svcRestart = new MemoryCortexService(
        resolveConfig({
          dbPath,
          metabolism: { maintenanceIntervalMs: 0 },
        }),
      )
      try {
        const persisted = svcRestart.getEmbeddingSettings()
        assert.equal(persisted.provider, 'openai-compatible')
        assert.equal(persisted.model, 'stub-64d')
        assert.equal(persisted.dimensions, 64)

        // 7. Switch cleanly back to local-hash
        const reverted = svcRestart.updateEmbeddingSettings({ preset: 'local', provider: 'local-hash', dimensions: 256 })
        assert.equal(reverted.provider, 'local-hash')
        assert.equal(reverted.dimensions, 256)
      } finally {
        await svcRestart.dispose()
      }
    } finally {
      await new Promise<void>(resolve => stubServer.close(() => resolve()))
      rmSync(tempDir, { recursive: true, force: true })
    }
  })
})
