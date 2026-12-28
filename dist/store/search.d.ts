import type { DatabaseSync, StatementSync } from 'node:sqlite';
import type { Config, EmbeddingConfig } from '../config.js';
import { type EmbeddingProvider } from '../embedding.js';
import type { SearchOptions, SearchResult } from '../types.js';
export interface StoreSearchContext {
    readonly db: DatabaseSync;
    readonly config: Config;
    readonly embedder: EmbeddingProvider;
    readonly embeddingProvider?: EmbeddingConfig['provider'];
    readonly stmtSearchUnicode: StatementSync;
    readonly stmtSearchTrigram: StatementSync;
    readonly stmtSearchCjk: StatementSync;
    readonly stmtRecordHit: StatementSync;
    runInTransaction<T>(fn: () => T): T;
    linkMemories(idA: string, idB: string, weightDelta?: number, now?: number): void;
}
/** Clear cached document phonetic phrases (called on MemoryStore.close()). */
export declare function clearDocPhoneticCache(): void;
/**
 * 4-arm hybrid CJK + lexical + semantic Proposal retrieval with dynamic CRAG abstention.
 * Arms: (1) FTS5 unicode61, (2) FTS5 trigram (>=3 chars), (3) FTS5 CJK unigram+bigram,
 * (4) Parameterized LIKE safety net + Semantic Proposal / Tie-break layer.
 */
export declare function executeHybridSearch(ctx: StoreSearchContext, options: SearchOptions): Promise<SearchResult[]>;
//# sourceMappingURL=search.d.ts.map