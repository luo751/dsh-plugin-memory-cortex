import type { DatabaseSync } from 'node:sqlite';
import type { Config } from '../config.js';
import type { EmbeddingProvider } from '../embedding.js';
import type { PrivacyGuard } from '../privacy.js';
import type { UpsertMemoryInput, UpsertMemoryResult, WorkspaceFolderInfo } from '../types.js';
export interface StoreBackupContext {
    readonly db: DatabaseSync;
    readonly config: Config;
    readonly embedder: EmbeddingProvider;
    readonly privacy: PrivacyGuard;
    listWorkspaces(): WorkspaceFolderInfo[];
    runInTransaction<T>(fn: () => T): T;
    upsertMemoryWithEmbedding(input: UpsertMemoryInput, embeddingVec: Float32Array, now?: number): UpsertMemoryResult;
    linkMemories(idA: string, idB: string, weightDelta?: number, now?: number): void;
    bumpMutation(): void;
}
/** Export lossless `dsh-memory-cortex/v2` JSON backup (active + paused + workspaces + personas + links). */
export declare function executeExportJson(ctx: StoreBackupContext, workspaceId?: string): string;
/**
 * Restore `v1` or `v2` JSON backup inside a single outer SQLite transaction.
 * Automatically remaps imported workspaces to unique same-named local folders
 * when migrating across machines or directory paths.
 */
export declare function executeImportJson(ctx: StoreBackupContext, jsonText: string, options?: {
    readonly beforeImportInTransaction?: () => void;
}): Promise<{
    imported: number;
    skipped: number;
}>;
//# sourceMappingURL=backup.d.ts.map