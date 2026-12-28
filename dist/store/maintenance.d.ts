import type { DatabaseSync } from 'node:sqlite';
import type { Config } from '../config.js';
import type { ActivityKind, MaintenanceReport, MemoryStatus, RevisionAction, TidyReport } from '../types.js';
export interface StoreMaintenanceContext {
    readonly db: DatabaseSync;
    readonly config: Config;
    runInTransaction<T>(fn: () => T): T;
    indexFts(row: {
        id: string;
        title: string;
        summary: string;
        content: string;
        tags: readonly string[];
        cjkGrams: string;
    }): void;
    removeFts(memoryId: string): void;
    logRevision(params: {
        memoryId: string;
        action: RevisionAction;
        prevStatus: MemoryStatus | null;
        nextStatus: MemoryStatus;
        relatedMemoryId?: string | null;
        reason?: string | null;
        now: number;
    }): void;
    logActivity?(kind: ActivityKind, title: string, detailZh: string, detailEn: string, now?: number): void;
    bumpMutation(): void;
}
/**
 * One-click tidy: merges near-duplicate active memories (bucket-indexed per persona/session partition)
 * and executes standard confidence-decay archival + expired recycle-bin purge.
 */
export declare function executeBucketedTidy(ctx: StoreMaintenanceContext, workspaceId?: string, now?: number): TidyReport;
/**
 * Run periodic metabolism maintenance (Dream Consolidation):
 * - Archive stale/expired L2/L1 memories into recycle bin
 * - Physically purge trashed memories older than recycleBinRetentionDays
 * - Promote frequently helpful workspace L2 experiences to L1 (never pitfalls or soul highlights)
 * - Demote cold, unconfirmed, unused L1 memos (>=14d, 0 hits) to L2 on-demand recall
 */
export declare function executeMaintenance(ctx: StoreMaintenanceContext, now?: number): MaintenanceReport;
//# sourceMappingURL=maintenance.d.ts.map