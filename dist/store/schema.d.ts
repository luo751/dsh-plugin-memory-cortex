import type { DatabaseSync } from 'node:sqlite';
import type { MemoryCategory, MemoryRecord, MemoryRevision, MemoryScope, MemorySourceKind, MemoryStatus, MemoryTier, RevisionAction } from '../types.js';
export interface RawMemoryRow {
    id: string;
    tier: MemoryTier;
    category: MemoryCategory;
    scope: MemoryScope;
    workspace_id: string;
    project_key?: string | null;
    profile: string;
    persona_id: string | null;
    topic_key: string | null;
    title: string;
    content: string;
    summary: string;
    pitfall_trigger: string | null;
    pitfall_fix: string | null;
    prevented_count: number | null;
    tags_json: string;
    cjk_grams: string;
    fingerprint: string;
    embedding: Uint8Array | null;
    confidence: number;
    importance: number;
    hit_count: number;
    revision: number;
    status: MemoryStatus;
    supersedes_id: string | null;
    superseded_by: string | null;
    change_reason: string | null;
    source_session_id: string | null;
    source_kind?: MemorySourceKind | null;
    confirmed?: number | null;
    last_validated_at?: number | null;
    session_only?: number | null;
    paused?: number | null;
    redaction_count: number;
    created_at: number;
    updated_at: number;
    last_accessed_at: number;
    trashed_at: number | null;
    expires_at?: number | null;
    followup_done?: number | null;
    err_sig_hi?: number | null;
    err_sig_lo?: number | null;
    helpful_count?: number | null;
    harmful_count?: number | null;
    tainted?: number | null;
    trigger_condition?: string | null;
}
export interface RawRevisionRow {
    id: number;
    memory_id: string;
    action: RevisionAction;
    prev_status: MemoryStatus | null;
    next_status: MemoryStatus;
    related_memory_id: string | null;
    reason: string | null;
    created_at: number;
}
export declare function generateMemoryId(): string;
export declare function rowToRecord(row: RawMemoryRow): MemoryRecord;
export declare function rowToRevision(row: RawRevisionRow): MemoryRevision;
export declare function buildAutoSummary(title: string, content: string): string;
export declare function tierRank(tier: MemoryTier): number;
export declare function isInternalDshDir(folderPath: string): boolean;
/** Extract the leaf folder name across Windows (`\`) and POSIX (`/`) paths. */
export declare function extractCrossPlatformFolderName(folderPath: string): string;
/** Extract the parent folder name across Windows (`\`) and POSIX (`/`) paths. */
export declare function extractCrossPlatformParentName(folderPath: string): string;
export declare function initStoreSchema(db: DatabaseSync, dbPath: string): void;
/** Idempotently migrate legacy v1 databases without data loss. */
export declare function migrateStoreSchema(db: DatabaseSync): void;
//# sourceMappingURL=schema.d.ts.map