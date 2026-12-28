import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  MemoryCortexService,
  MemoryStore,
  PrivacyGuard,
  buildCjkGramFtsQuery,
  buildTrigramFtsQuery,
  extractCjkContentTerms,
  resolveConfig,
} from '../src/index.js'
import type { EmbeddingProvider } from '../src/embedding.js'

/**
 * Deterministic unit-vector constructor in R^32:
 * For query vector q = [1, 0, ..., 0], makeUnitVec(c, slot) has exact cosine = c with q.
 */
function makeUnitVec(targetCosine: number, orthoSlot = 1): Float32Array {
  const vec = new Float32Array(32)
  const c = Math.max(-1, Math.min(1, targetCosine))
  vec[0] = c
  vec[orthoSlot] = Math.sqrt(Math.max(0, 1 - c * c))
  return vec
}

/**
 * Simulates a narrow-cone, high-noise-floor dense embedding model (like BGE / MiniLM / nomic)
 * where unrelated documents all sit in the 0.52 ~ 0.57 cosine band and truly relevant docs sit at 0.74.
 */
class NarrowConeMockEmbedder implements EmbeddingProvider {
  readonly dimensions = 32
  private readonly queryCosineMap = new Map<string, number>()

  constructor(private readonly cosineByKeyword: ReadonlyArray<readonly [string, number]>) {}

  setQueryOverrides(entries: ReadonlyArray<readonly [string, number]>): void {
    this.queryCosineMap.clear()
    for (const [k, v] of entries) this.queryCosineMap.set(k, v)
  }

  async embed(text: string): Promise<Float32Array> {
    if (this.queryCosineMap.has(text)) {
      return makeUnitVec(this.queryCosineMap.get(text)!, 1)
    }
    for (let i = 0; i < this.cosineByKeyword.length; i += 1) {
      const [kw, cos] = this.cosineByKeyword[i]!
      if (text.includes(kw)) {
        return makeUnitVec(cos, 1 + (i % 7))
      }
    }
    // Default query basis vector q = [1, 0, ..., 0]
    return makeUnitVec(1.0, 1)
  }
}

describe('v1.22 Hybrid Retrieval Anti-Vector-Paradox & CRAG Gate', () => {
  it('strips Chinese colloquial question shells, extracts core content terms, and blocks pure-stopword lexical recall', () => {
    assert.deepEqual(extractCjkContentTerms('放映会改到哪里了'), ['放映会'])
    assert.deepEqual(extractCjkContentTerms('请问之前那个放映会后来改到哪里去了？'), ['放映会'])
    assert.deepEqual(extractCjkContentTerms('请问之前那个后来改到哪里去了？'), [])

    // 4~8 char colloquial short sentence keeps both stripped >=3-char content term and original phrase
    const shortTri = buildTrigramFtsQuery('放映会改到哪里了')
    assert.ok(shortTri?.includes('"放映会"'), `Expected "放映会" in trigram query, got: ${shortTri}`)
    assert.ok(shortTri?.includes('"放映会改到哪里了"'), `Expected original phrase in trigram query, got: ${shortTri}`)

    // Long colloquial question extracts "放映会" for trigram and filters out pure stopword bigrams
    const longTri = buildTrigramFtsQuery('请问之前那个放映会后来改到哪里去了？')
    assert.ok(longTri?.includes('"放映会"'), `Expected "放映会" in long trigram query, got: ${longTri}`)

    const longCjk = buildCjkGramFtsQuery('请问之前那个放映会后来改到哪里去了？')
    assert.ok(longCjk?.includes('"放映"') && longCjk.includes('"映会"'))
    assert.ok(!longCjk?.includes('"之前"'), 'Must not include stopword bigram "之前"')
    assert.ok(!longCjk?.includes('"那个"'), 'Must not include stopword bigram "那个"')
    assert.ok(!longCjk?.includes('"哪里"'), 'Must not include stopword bigram "哪里"')

    // Pure functional / interrogative question must yield null on both CJK lexical arms
    assert.equal(buildTrigramFtsQuery('请问之前那个后来改到哪里去了？'), null)
    assert.equal(buildCjkGramFtsQuery('请问之前那个后来改到哪里去了？'), null)

    // Long Chinese question preserves trailing content terms up to 24 CJK tokens
    const trailingQuery =
      '请问一下帮我看看之前那个关于前端构建工具打包优化和后端接口限流熔断以及数据库读写死锁排查到底怎么弄'
    const trailingCjk = buildCjkGramFtsQuery(trailingQuery)
    assert.ok(trailingCjk !== null)
    const tokenCount = trailingCjk.split(' OR ').length
    assert.ok(tokenCount <= 24, `Expected <= 24 CJK tokens, got ${tokenCount}`)
    assert.ok(trailingCjk.includes('"死锁"') || trailingCjk.includes('"锁排"'), 'Trailing content terms must survive')
  })

  it('recalls "放映会改去海岸邮局" on long colloquial query while returning 0 on pure-stopword question', async () => {
    const svc = new MemoryCortexService(
      resolveConfig({ dbPath: ':memory:', metabolism: { maintenanceIntervalMs: 0 } }),
    )
    try {
      await svc.save({
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        title: '放映会改去海岸邮局',
        content: '周五晚上的露天电影放映会从操场改去海岸邮局天台举行。',
      })
      await svc.save({
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        title: '之前那个旧方案备忘',
        content: '之前讨论的那个草稿后来没有采用，具体放哪里了也不重要。',
      })

      const hits = await svc.search({
        query: '请问之前那个放映会后来改到哪里去了？',
        workspaceId: svc.workspaceId,
        limit: 5,
        recordHits: false,
      })
      assert.ok(hits.length >= 1, 'Expected lexical hit for colloquial screening question')
      assert.equal(hits[0]!.record.title, '放映会改去海岸邮局')
      assert.ok(hits[0]!.breakdown.trigramRank !== null, 'Expected trigram arm to match stripped "放映会"')
      assert.equal(hits[0]!.breakdown.retrievalLayer, 'lexical')

      // Pure stopword question must NOT falsely pull the memo containing "之前/那个/哪里"
      const stopHits = await svc.search({
        query: '请问之前那个后来改到哪里去了？',
        workspaceId: svc.workspaceId,
        limit: 5,
        recordHits: false,
      })
      assert.equal(stopHits.length, 0, `Pure stopword question must return 0 hits, got: ${stopHits.map(h => h.record.title).join(', ')}`)

      // Local-hash cross-language & self-reference recall still works while unrelated chitchat returns 0
      await svc.save({
        tier: 'L2',
        category: 'decision',
        scope: 'global',
        title: '网关 JWT 鉴权规范',
        content: '所有后台接口必须经过 JWT 鉴权中间件校验令牌。',
        tags: ['jwt', '鉴权'],
      })
      await svc.save({
        tier: 'L0',
        category: 'rule',
        scope: 'global',
        title: '用户姓名与称呼',
        content: '用户姓名是林深，请直接称呼林深。',
        tags: ['姓名', '称呼'],
      })

      const crossLang = await svc.search({
        query: 'auth',
        workspaceId: svc.workspaceId,
        limit: 3,
        recordHits: false,
      })
      assert.ok(crossLang.some(h => h.record.title === '网关 JWT 鉴权规范'), 'Expected local-hash cross-language recall for "auth"')

      const whoAmI = await svc.search({
        query: '我是谁',
        workspaceId: svc.workspaceId,
        limit: 3,
        recordHits: false,
      })
      assert.ok(whoAmI.some(h => h.record.title === '用户姓名与称呼'), 'Expected self-reference recall for "我是谁"')

      const unrelated = await svc.search({
        query: '今天中午吃拉面还是盖浇饭',
        workspaceId: svc.workspaceId,
        limit: 5,
        recordHits: false,
      })
      assert.equal(unrelated.length, 0, 'Unrelated chitchat must honestly return 0 hits')
    } finally {
      await svc.dispose()
    }
  })

  it('prevents high-floor narrow-cone vectors from overtaking lexical hits, allows true Proposal push-in, and triggers CRAG abstention on flat noise', async () => {
    const config = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      embedding: {
        provider: 'openai-compatible',
        dimensions: 32,
        endpoint: 'http://127.0.0.1:11434/v1/embeddings',
        model: 'bge-small-zh',
      },
    })

    // 8 unrelated narrow-cone docs (0.52 ~ 0.57) + 1 lexical target (0.52) + 1 semantic-only target (0.74)
    const mockEmbedder = new NarrowConeMockEmbedder([
      ['海岸邮局', 0.52], // Lexical hit with LOW cosine (0.52)
      ['星际航行燃料配比', 0.74], // Pure semantic synonym hit with HIGH cosine (0.74 vs ~0.54 baseline)
      ['噪声文档A', 0.57],
      ['噪声文档B', 0.56],
      ['噪声文档C', 0.56],
      ['噪声文档D', 0.55],
      ['噪声文档E', 0.55],
      ['噪声文档F', 0.54],
      ['噪声文档G', 0.53],
      ['噪声文档H', 0.52],
    ])

    const store = new MemoryStore(config, new PrivacyGuard(config.privacy), mockEmbedder)
    try {
      await store.upsertMemory({
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        title: '放映会改去海岸邮局',
        content: '露天放映会最终改去海岸邮局天台。',
        importance: 0.4,
      })
      await store.upsertMemory({
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        title: '星际航行燃料配比',
        content: '液态甲烷与液氧按固定摩尔比注入主推进器。',
        importance: 0.6,
      })

      const noiseDocs: ReadonlyArray<readonly [string, string]> = [
        ['噪声文档A', '手冲咖啡豆烘焙曲线与水温萃取参数备忘。'],
        ['噪声文档B', '周末骑行环湖绿道补给站与胎压检查清单。'],
        ['噪声文档C', '阳台多肉植物秋季换盆配土与浇水频率记录。'],
        ['噪声文档D', '钢琴琶音指法练习曲速与节拍器递增表。'],
        ['噪声文档E', '国际象棋西西里防御开局变例复盘笔记。'],
        ['噪声文档F', '法式可颂黄油折叠层数与醒发湿度控制。'],
        ['噪声文档G', '手工折纸千纸鹤纸张克重与折痕压线技巧。'],
        ['噪声文档H', '天文望远镜赤道仪极轴校准与目镜倍率换算。'],
      ]
      for (const [title, content] of noiseDocs) {
        await store.upsertMemory({
          tier: 'L2',
          category: 'experience',
          scope: 'workspace',
          workspaceId: 'ws-test',
          title,
          content,
          importance: 1.0, // Max importance + workspace boost to stress-test anti-overtaking
        })
      }

      // 1. Lexical hit (cosine 0.52, global, low importance) MUST NOT be overtaken by 0.57 workspace noise
      //    AND must rank strictly above 0-lexical semantic proposals
      const lexHits = await store.search({
        query: '放映会改到哪里了',
        workspaceId: 'ws-test',
        limit: 5,
        recordHits: false,
      })
      assert.ok(lexHits.length >= 1)
      assert.equal(lexHits[0]!.record.title, '放映会改去海岸邮局')
      assert.equal(lexHits[0]!.breakdown.retrievalLayer, 'lexical')
      assert.ok(lexHits[0]!.breakdown.rrfScore > 0)
      assert.ok(
        !lexHits.some(h => h.record.title.startsWith('噪声文档')),
        'High-floor 0.57 noise docs must be rejected by CRAG and never enter results',
      )

      // 2. Pure synonymous query (zero lexical overlap) with standout relGap (0.74 vs ~0.545 median)
      //    succeeds via Proposal push-in while all 0.52~0.57 noise docs are blocked
      const proposalHits = await store.search({
        query: 'rocket propellant ratio',
        workspaceId: 'ws-test',
        limit: 5,
        recordHits: false,
      })
      assert.equal(proposalHits.length, 1, `Expected only the 0.74 semantic proposal, got ${proposalHits.length}`)
      assert.equal(proposalHits[0]!.record.title, '星际航行燃料配比')
      assert.equal(proposalHits[0]!.breakdown.rrfScore, 0)
      assert.equal(proposalHits[0]!.breakdown.retrievalLayer, 'semantic_proposal')
      assert.ok((proposalHits[0]!.breakdown.relGap ?? 0) >= 0.12)
      assert.ok((proposalHits[0]!.breakdown.zScore ?? 0) >= 2.0)
      // Proposal score must stay strictly below lexical hit score
      assert.ok(
        proposalHits[0]!.score < lexHits[0]!.score,
        `Proposal score (${proposalHits[0]!.score}) must stay strictly below lexical hit score (${lexHits[0]!.score})`,
      )

      // 3. Completely unrelated query where EVERY doc sits in 0.52 ~ 0.57 (relGap < 0.05):
      //    CRAG gate must honestly abstain and return 0 items!
      //    Replace query vector with orthogonal-leaning vector so even the 0.74 doc drops to 0.54
      const flatNoiseStore = new MemoryStore(
        config,
        new PrivacyGuard(config.privacy),
        new NarrowConeMockEmbedder([
          ['噪声文档A', 0.57],
          ['噪声文档B', 0.56],
          ['噪声文档C', 0.56],
          ['噪声文档D', 0.55],
          ['噪声文档E', 0.54],
          ['噪声文档F', 0.54],
          ['噪声文档G', 0.53],
          ['噪声文档H', 0.52],
        ]),
      )
      try {
        for (const [title, content] of noiseDocs) {
          await flatNoiseStore.upsertMemory({
            tier: 'L2',
            category: 'experience',
            scope: 'global',
            title,
            content,
          })
        }
        const abstained = await flatNoiseStore.search({
          query: 'quantum horticulture recipe',
          workspaceId: 'ws-test',
          limit: 5,
          recordHits: false,
        })
        assert.equal(
          abstained.length,
          0,
          `CRAG must abstain (0 hits) when all pool cosines sit in 0.52~0.57, got ${abstained.length}`,
        )
      } finally {
        flatNoiseStore.close()
      }
    } finally {
      store.close()
    }
  })

  it('handles tiny pools (<= 4 docs) safely under narrow-cone dense embeddings', async () => {
    const config = resolveConfig({
      dbPath: ':memory:',
      metabolism: { maintenanceIntervalMs: 0 },
      embedding: {
        provider: 'openai-compatible',
        dimensions: 32,
        endpoint: 'http://127.0.0.1:11434/v1/embeddings',
        model: 'bge-small-zh',
      },
    })

    // 3 noise docs only -> must abstain (0 hits)
    const tinyNoiseStore = new MemoryStore(
      config,
      new PrivacyGuard(config.privacy),
      new NarrowConeMockEmbedder([
        ['条目一', 0.56],
        ['条目二', 0.54],
        ['条目三', 0.53],
      ]),
    )
    try {
      for (const t of ['条目一', '条目二', '条目三']) {
        await tinyNoiseStore.upsertMemory({ tier: 'L2', category: 'fact', scope: 'global', title: t, content: t })
      }
      const res = await tinyNoiseStore.search({ query: 'unrelated', limit: 5, recordHits: false })
      assert.equal(res.length, 0)
    } finally {
      tinyNoiseStore.close()
    }

    // 3 noise docs + 1 standout 0.74 doc -> standout passes Proposal gate
    const tinyStandoutStore = new MemoryStore(
      config,
      new PrivacyGuard(config.privacy),
      new NarrowConeMockEmbedder([
        ['条目一', 0.56],
        ['条目二', 0.54],
        ['条目三', 0.53],
        ['核心答案', 0.74],
      ]),
    )
    try {
      for (const t of ['条目一', '条目二', '条目三', '核心答案']) {
        await tinyStandoutStore.upsertMemory({ tier: 'L2', category: 'fact', scope: 'global', title: t, content: t })
      }
      const res = await tinyStandoutStore.search({ query: 'synonym query', limit: 5, recordHits: false })
      assert.equal(res.length, 1)
      assert.equal(res[0]!.record.title, '核心答案')
      assert.equal(res[0]!.breakdown.retrievalLayer, 'semantic_proposal')
    } finally {
      tinyStandoutStore.close()
    }
  })
})
