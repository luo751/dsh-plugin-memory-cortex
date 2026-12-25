import type { DatabaseSync, StatementSync } from 'node:sqlite';
import type { Config } from '../config.js';
import { type EmbeddingProvider } from '../embedding.js';
import type { SearchOptions, SearchResult } from '../types.js';
export interface StoreSearchContext {
    readonly db: DatabaseSync;
    readonly config: Config;
    readonly embedder: EmbeddingProvider;
    readonly stmtSearchUnicode: StatementSync;
    readonly stmtSearchTrigram: StatementSync;
    readonly stmtSearchCjk: StatementSync;
    readonly stmtRecordHit: StatementSync;
    runInTransaction<T>(fn: () => T): T;
    linkMemories(idA: string, idB: string, weightDelta?: number, now?: number): void;
}
/**
 * 4-arm hybrid CJK + lexical + semantic RRF retrieval.
 * Arms: (1) FTS5 unicode61, (2) FTS5 trigram (>=3 chars), (3) FTS5 CJK unigram+bigram,
 * (4) Parameterized LIKE safety net + Semantic vector cosine reranking.
 */
export declare function executeHybridSearch(ctx: StoreSearchContext, options: SearchOptions): Promise<SearchResult[]>;
//# sourceMappingURL=search.d.ts.map