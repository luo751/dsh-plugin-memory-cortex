import { deserializeEmbedding } from '../embedding.js';
import { computeDuplicateSimilarity, extractCanonicalConcepts, mergeTags, reinforceConfidence, shouldAutoArchive, shouldPurgeTrashed, stripBoilerplateForDedup, } from '../metabolism.js';
import { buildCjkGrams, extractSimilarityShingles } from '../tokenizer.js';
import { rowToRecord, tierRank } from './schema.js';
/**
 * One-click tidy: merges near-duplicate active memories (bucket-indexed per persona/session partition)
 * and executes standard confidence-decay archival + expired recycle-bin purge.
 */
export function executeBucketedTidy(ctx, workspaceId, now = Date.now()) {
    const start = Date.now();
    let merged = 0;
    ctx.runInTransaction(() => {
        const where = workspaceId
            ? "profile = ? AND status = 'active' AND (scope = 'global' OR workspace_id = ?)"
            : "profile = ? AND status = 'active'";
        const params = workspaceId ? [ctx.config.profile, workspaceId] : [ctx.config.profile];
        const rawRows = ctx.db
            .prepare(`SELECT * FROM memories WHERE ${where} ORDER BY importance DESC, confidence DESC, updated_at DESC LIMIT 600`)
            .all(...params);
        const prepared = rawRows.map(r => {
            const text = `${r.title}\n${r.pitfall_trigger ?? ''}\n${r.pitfall_fix ?? ''}\n${r.content}`;
            const cleanText = stripBoilerplateForDedup(`${r.title}\n${r.content}`);
            const shingles = extractSimilarityShingles(cleanText || text);
            return {
                row: r,
                vec: deserializeEmbedding(r.embedding),
                text,
                richness: shingles.size,
                shingles,
                concepts: extractCanonicalConcepts(text),
                tags: rowToRecord(r).tags,
            };
        });
        prepared.sort((a, b) => {
            const rankDiff = tierRank(b.row.tier) - tierRank(a.row.tier);
            if (rankDiff !== 0)
                return rankDiff;
            if (b.richness !== a.richness)
                return b.richness - a.richness;
            if (b.row.importance !== a.row.importance)
                return b.row.importance - a.row.importance;
            if (b.row.confidence !== a.row.confidence)
                return b.row.confidence - a.row.confidence;
            return b.row.updated_at - a.row.updated_at;
        });
        const bucketToIndices = new Map();
        const pushBucket = (key, idx) => {
            let list = bucketToIndices.get(key);
            if (!list) {
                list = [];
                bucketToIndices.set(key, list);
            }
            list.push(idx);
        };
        for (let idx = 0; idx < prepared.length; idx += 1) {
            const entry = prepared[idx];
            const partition = `${entry.row.persona_id || 'all'}|${entry.row.session_only ? 1 : 0}`;
            let added = 0;
            for (const s of entry.shingles) {
                pushBucket(`${partition}|s:${s}`, idx);
                added += 1;
                if (added >= 24)
                    break;
            }
            for (const c of entry.concepts) {
                pushBucket(`${partition}|c:${c}`, idx);
            }
        }
        const consumed = new Set();
        const sameScopeThreshold = Math.min(ctx.config.metabolism.nearDuplicateThreshold, 0.72);
        const crossScopeThreshold = 0.8;
        for (let i = 0; i < prepared.length; i += 1) {
            const keepEntry = prepared[i];
            const keep = keepEntry.row;
            if (consumed.has(keep.id))
                continue;
            const partition = `${keep.persona_id || 'all'}|${keep.session_only ? 1 : 0}`;
            const candidateSet = new Set();
            let scannedShingles = 0;
            for (const s of keepEntry.shingles) {
                const list = bucketToIndices.get(`${partition}|s:${s}`);
                if (list) {
                    for (const j of list) {
                        if (j > i)
                            candidateSet.add(j);
                    }
                }
                scannedShingles += 1;
                if (scannedShingles >= 24)
                    break;
            }
            for (const c of keepEntry.concepts) {
                const list = bucketToIndices.get(`${partition}|c:${c}`);
                if (list) {
                    for (const j of list) {
                        if (j > i)
                            candidateSet.add(j);
                    }
                }
            }
            const candidates = [...candidateSet].sort((a, b) => a - b);
            for (const j of candidates) {
                const dupEntry = prepared[j];
                const dup = dupEntry.row;
                if (consumed.has(dup.id))
                    continue;
                if ((dup.persona_id || 'all') !== (keep.persona_id || 'all'))
                    continue;
                if (Boolean(dup.session_only) !== Boolean(keep.session_only))
                    continue;
                if (Boolean(dup.session_only) && dup.source_session_id !== keep.source_session_id)
                    continue;
                const sameScope = dup.scope === keep.scope && dup.workspace_id === keep.workspace_id;
                const canAbsorbIntoGlobal = keep.scope === 'global' && dup.scope === 'workspace';
                if (!sameScope && !canAbsorbIntoGlobal)
                    continue;
                const sim = computeDuplicateSimilarity(keepEntry.text, dupEntry.text, keepEntry.vec, dupEntry.vec);
                if (keep.topic_key && dup.topic_key && keep.topic_key !== dup.topic_key && sim < 0.88)
                    continue;
                const required = sameScope ? sameScopeThreshold : crossScopeThreshold;
                if (sim >= required) {
                    consumed.add(dup.id);
                    const mergedTags = mergeTags(keepEntry.tags, dupEntry.tags);
                    const preferDuplicate = dup.confirmed && !keep.confirmed;
                    const newConf = keep.confirmed && !dup.confirmed
                        ? keep.confidence
                        : reinforceConfidence(keep.confidence, dup.confidence);
                    const useDup = preferDuplicate || ((!keep.confirmed || dup.confirmed) && dupEntry.richness > keepEntry.richness);
                    const nextTitle = useDup ? dup.title : keep.title;
                    const nextContent = useDup ? dup.content : keep.content;
                    const nextSummary = useDup ? dup.summary : keep.summary;
                    const nextGrams = buildCjkGrams(`${nextTitle}\n${nextSummary}\n${nextContent}\n${mergedTags.join(' ')}`);
                    ctx.db
                        .prepare(`UPDATE memories
               SET title = ?, content = ?, summary = ?, cjk_grams = ?,
                    confidence = ?, tags_json = ?, hit_count = hit_count + ?, updated_at = ?,
                     source_kind = CASE WHEN ? = 1 THEN ? ELSE source_kind END,
                     confirmed = CASE WHEN ? = 1 THEN ? ELSE confirmed END,
                     last_validated_at = CASE WHEN ? = 1 THEN ? ELSE last_validated_at END
                WHERE id = ?`)
                        .run(nextTitle, nextContent, nextSummary, nextGrams, newConf, JSON.stringify(mergedTags), dup.hit_count + 1, now, preferDuplicate ? 1 : 0, dup.source_kind ?? 'legacy', preferDuplicate ? 1 : 0, dup.confirmed ? 1 : 0, preferDuplicate ? 1 : 0, dup.last_validated_at ?? null, keep.id);
                    keepEntry.tags = mergedTags;
                    if (useDup) {
                        keepEntry.text = dupEntry.text;
                        keepEntry.richness = dupEntry.richness;
                        keepEntry.vec = dupEntry.vec;
                    }
                    if (preferDuplicate) {
                        keep.confirmed = dup.confirmed;
                        keep.source_kind = dup.source_kind;
                        keep.last_validated_at = dup.last_validated_at;
                        keep.confidence = dup.confidence;
                    }
                    ctx.indexFts({
                        id: keep.id,
                        title: nextTitle,
                        summary: nextSummary,
                        content: nextContent,
                        tags: mergedTags,
                        cjkGrams: nextGrams,
                    });
                    ctx.db
                        .prepare("UPDATE memories SET status = 'trashed', trashed_at = ?, updated_at = ?, change_reason = ? WHERE id = ?")
                        .run(now, now, `Merged into duplicate ${keep.id}`, dup.id);
                    ctx.removeFts(dup.id);
                    ctx.logRevision({
                        memoryId: dup.id,
                        action: 'merge',
                        prevStatus: 'active',
                        nextStatus: 'trashed',
                        relatedMemoryId: keep.id,
                        reason: 'Merged during one-click tidy',
                        now,
                    });
                    merged += 1;
                }
            }
        }
        if (merged > 0)
            ctx.bumpMutation();
    });
    const maint = executeMaintenance(ctx, now);
    return {
        merged,
        archived: maint.archived,
        purged: maint.purged,
        durationMs: Date.now() - start,
    };
}
/**
 * Run periodic metabolism maintenance:
 * - Archive stale/expired L2/L1 memories into recycle bin
 * - Physically purge trashed memories older than recycleBinRetentionDays
 */
export function executeMaintenance(ctx, now = Date.now()) {
    const start = Date.now();
    let evaluated = 0;
    let archived = 0;
    let purged = 0;
    ctx.runInTransaction(() => {
        const activeRows = ctx.db
            .prepare("SELECT * FROM memories WHERE status = 'active' AND tier != 'L0'")
            .all();
        evaluated = activeRows.length;
        for (const row of activeRows) {
            const record = rowToRecord(row);
            const isExpired = record.expiresAt != null && record.expiresAt <= now;
            if (isExpired || shouldAutoArchive(record, ctx.config.metabolism, now)) {
                const reason = isExpired ? 'Expired temporary memory' : 'Auto-archived due to confidence decay';
                ctx.db
                    .prepare("UPDATE memories SET status = 'trashed', trashed_at = ?, updated_at = ?, change_reason = ? WHERE id = ?")
                    .run(now, now, reason, record.id);
                ctx.removeFts(record.id);
                ctx.logRevision({
                    memoryId: record.id,
                    action: 'archive',
                    prevStatus: 'active',
                    nextStatus: 'trashed',
                    reason,
                    now,
                });
                archived += 1;
            }
        }
        const trashedRows = ctx.db
            .prepare("SELECT * FROM memories WHERE status = 'trashed'")
            .all();
        for (const row of trashedRows) {
            const record = rowToRecord(row);
            if (shouldPurgeTrashed(record, ctx.config.metabolism, now)) {
                ctx.db.prepare('DELETE FROM memories WHERE id = ?').run(record.id);
                ctx.removeFts(record.id);
                purged += 1;
            }
        }
        if (archived > 0 || purged > 0)
            ctx.bumpMutation();
    });
    return {
        evaluated,
        archived,
        purged,
        durationMs: Date.now() - start,
    };
}
//# sourceMappingURL=maintenance.js.map