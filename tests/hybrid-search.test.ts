import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MemoryCortexService, resolveConfig } from '../src/index.js'

describe('Four-Arm CJK & Bilingual Hybrid Retrieval', () => {
  it('recalls 1-2 char Chinese terms, 3+ char Chinese phrases, code identifiers, and cross-language queries', async () => {
    const service = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', workspaceRoot: '/repos/alpha' }),
    )

    try {
      await service.save({
        tier: 'L1',
        category: 'pitfall',
        scope: 'workspace',
        title: 'SQLite WAL 读写死锁排查',
        content: '在 Windows 上并发开启多个 DatabaseSync 事务会导致读写死锁与 ERR_SQLITE_BUSY，必须设置 busy_timeout=3000 并使用 BEGIN IMMEDIATE。',
        tags: ['sqlite', '死锁', 'wal'],
      })

      await service.save({
        tier: 'L2',
        category: 'decision',
        scope: 'workspace',
        title: 'JWT 鉴权中间件超时重试策略',
        content: '网关层接入 JWT 鉴权中间件，远程公钥拉取超时设为 3s 并开启指数退避重试，同时缓存 JWKS 10 分钟。',
        tags: ['jwt', '鉴权', '网关'],
      })

      await service.save({
        tier: 'L2',
        category: 'experience',
        scope: 'global',
        title: 'Cordis 插件热重载清理规范',
        content: '在 @deepseek-ai/cordis 中所有事件与定时器都必须挂载在 ctx.effect 内，保证插件卸载与热重载完全可逆。',
        tags: ['cordis', 'lifecycle'],
      })

      await service.save({
        tier: 'L2',
        category: 'experience',
        scope: 'global',
        title: '前端 CSS 暗色主题配色',
        content: '仪表盘采用深灰背景配合青色高亮按钮，提升夜间可读性。',
        tags: ['ui', 'css'],
      })

      // 1. 2-char Chinese short term ("死锁")
      const twoCharHits = await service.search({ query: '死锁', limit: 3 })
      assert.ok(twoCharHits.length > 0, 'Expected hits for 2-char Chinese query "死锁"')
      assert.equal(twoCharHits[0]!.record.title, 'SQLite WAL 读写死锁排查')
      assert.ok(twoCharHits[0]!.breakdown.cjkGramRank !== null, 'Expected CJK gram FTS5 arm to rank 2-char query')

      // 2. 1-char Chinese term ("锁")
      const oneCharHits = await service.search({ query: '锁', limit: 3 })
      assert.ok(oneCharHits.length > 0, 'Expected hits for 1-char Chinese query "锁"')
      assert.equal(oneCharHits[0]!.record.title, 'SQLite WAL 读写死锁排查')

      // 3. 2-char Chinese term ("网关")
      const gatewayHits = await service.search({ query: '网关', limit: 3 })
      assert.ok(gatewayHits.length > 0)
      assert.equal(gatewayHits[0]!.record.title, 'JWT 鉴权中间件超时重试策略')

      // 4. >=3-char continuous Chinese phrase ("鉴权中间件")
      const phraseHits = await service.search({ query: '鉴权中间件', limit: 3 })
      assert.ok(phraseHits.length > 0)
      assert.equal(phraseHits[0]!.record.title, 'JWT 鉴权中间件超时重试策略')
      assert.ok(phraseHits[0]!.breakdown.trigramRank !== null, 'Expected FTS5 trigram arm to match 5-char CJK phrase')

      // 5. Mixed code identifier + Chinese ("DatabaseSync WAL 锁")
      const mixedHits = await service.search({ query: 'DatabaseSync WAL 锁', limit: 3 })
      assert.ok(mixedHits.length > 0)
      assert.equal(mixedHits[0]!.record.title, 'SQLite WAL 读写死锁排查')
      assert.ok(mixedHits[0]!.breakdown.unicodeRank !== null)

      // 6. Pure cross-language English -> Chinese semantic recall ("authentication timeout retry")
      const crossLangHits = await service.search({ query: 'authentication timeout retry', limit: 3 })
      assert.ok(crossLangHits.length > 0, 'Expected cross-language semantic recall for "authentication timeout retry"')
      assert.equal(crossLangHits[0]!.record.title, 'JWT 鉴权中间件超时重试策略')
      assert.ok(crossLangHits[0]!.breakdown.semanticScore > 0.25)
    } finally {
      await service.dispose()
    }
  })

  it('strictly isolates workspace memories while sharing global memories with workspace boost', async () => {
    const service = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', workspaceRoot: '/repos/repo-a' }),
    )

    try {
      const wsA = service.resolveWorkspaceId('/repos/repo-a')
      const wsB = service.resolveWorkspaceId('/repos/repo-b')

      await service.save({
        tier: 'L1',
        scope: 'workspace',
        workspaceId: wsA,
        title: 'Repo A 专用 Redis 缓存前缀',
        content: '仓库 A 所有 Redis 缓存键必须以 alpha:v2: 开头。',
      })

      await service.save({
        tier: 'L1',
        scope: 'workspace',
        workspaceId: wsB,
        title: 'Repo B 专用 Redis 缓存前缀',
        content: '仓库 B 所有 Redis 缓存键必须以 beta:v9: 开头。',
      })

      await service.save({
        tier: 'L2',
        scope: 'global',
        title: '全局 Redis 缓存通用约定',
        content: 'Redis 缓存键统一采用冒号分层命名并显式设置 TTL。',
      })

      const hitsA = await service.search({ query: 'Redis 缓存', workspaceId: wsA, limit: 5 })
      const titlesA = hitsA.map(h => h.record.title)
      assert.ok(titlesA.includes('Repo A 专用 Redis 缓存前缀'))
      assert.ok(titlesA.includes('全局 Redis 缓存通用约定'))
      assert.ok(!titlesA.includes('Repo B 专用 Redis 缓存前缀'), 'Repo B private memory must never leak into Repo A')
      assert.equal(hitsA[0]!.record.title, 'Repo A 专用 Redis 缓存前缀', 'Workspace match should rank above global match')
      assert.ok(hitsA[0]!.breakdown.scopeBoost > 1.0)

      const hitsB = await service.search({ query: 'Redis 缓存', workspaceId: wsB, limit: 5 })
      const titlesB = hitsB.map(h => h.record.title)
      assert.ok(titlesB.includes('Repo B 专用 Redis 缓存前缀'))
      assert.ok(!titlesB.includes('Repo A 专用 Redis 缓存前缀'))
    } finally {
      await service.dispose()
    }
  })
})
