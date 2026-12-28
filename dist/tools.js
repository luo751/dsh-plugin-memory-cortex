function resolveExecWorkspace(api, exec) {
    const cwd = exec?.cwd ?? exec?.agent?.session?.cwd;
    return cwd ? api.resolveWorkspaceId(cwd) : api.workspaceId;
}
function resolveExecProjectKey(api, exec) {
    const cwd = exec?.cwd ?? exec?.agent?.session?.cwd;
    return cwd ? api.resolveProjectMemoryKey(cwd) : api.projectMemoryKey;
}
function resolveExecSessionId(exec) {
    return exec?.sessionId ?? exec?.agent?.session?.id ?? exec?.agent?.id ?? null;
}
function isSubagentExec(exec) {
    return exec?.agent?.session?.header?.origin === 'subagent';
}
function canAccessMemory(api, id, workspaceId, sessionId, includeTrashed = false, projectKey) {
    const record = api.getById(id);
    // Missing IDs may be stale references; callers can safely create a fresh item in the current workspace.
    if (!record)
        return true;
    if (!includeTrashed && record.status === 'trashed')
        return false;
    if (record.profile !== api.profile)
        return false;
    const sharedProjectMatch = Boolean(projectKey && record.projectKey === projectKey && !record.sessionOnly && record.category !== 'todo');
    if (record.scope === 'workspace' && record.workspaceId !== workspaceId && !sharedProjectMatch)
        return false;
    if (record.sessionOnly && record.sourceSessionId !== sessionId)
        return false;
    const session = sessionId ? api.getSessionSettings(sessionId) : null;
    if (session?.memoryPaused)
        return false;
    const activePersona = session?.personaOverride ?? api.getActivePersona();
    if (activePersona !== 'all' && record.personaId !== 'all' && record.personaId !== activePersona)
        return false;
    return true;
}
/**
 * Create the 4 compact, high-cohesion model-callable memory tools (<550 schema tokens total).
 * Strictly conforms to DSH 0.4.0 JSON Schema subset (object-rooted parameters/output,
 * required arrays on parent object nodes only, no invalid numeric guidance orders, host: 'independent').
 */
export function createMemoryTools(api) {
    const memorySave = {
        name: 'memory_save',
        host: 'independent',
        description: 'Persist a durable long-term memory (L0 pinned rule, L1 project working decision/pitfall/todo, or L2 reusable experience). Use tier="L0" and scope="global" for core user identity, preferred form of address, or mandatory rules. AVOID duplicates: check existing context or memory_search first, use memory_correct to update existing entries, and combine related user profile details (e.g. name + preferred way to be addressed) into a single concise memory. Do NOT append date/provenance chatter like "(2026-xx-xx 自述)". Never store raw secrets, API keys, or passwords.',
        isConcurrencySafe: () => false,
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                title: { type: 'string', description: 'Short descriptive title' },
                content: { type: 'string', description: 'Concise factual conclusion or rule' },
                tier: {
                    type: 'string',
                    enum: ['L0', 'L1', 'L2'],
                    description: 'L0=mandatory rule, L1=project working memory, L2=long-term experience (default L2)',
                },
                category: {
                    type: 'string',
                    enum: ['rule', 'decision', 'pitfall', 'todo', 'preference', 'fact', 'experience'],
                    description: 'Semantic category',
                },
                scope: {
                    type: 'string',
                    enum: ['workspace', 'global'],
                    description: 'workspace (repo-isolated) or global',
                },
                topicKey: {
                    type: 'string',
                    description: 'Optional stable topic key (e.g. "db:primary") to auto-supersede older conflicting facts',
                },
                tags: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Optional search tags',
                },
                confidence: {
                    type: 'number',
                    description: 'Initial confidence in [0.1, 1.0]',
                },
                ttlDays: {
                    type: 'number',
                    description: 'Optional expiration in days for temporary notes or short-term todos',
                },
            },
            required: ['title', 'content'],
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    outcome: { type: 'string' },
                    id: { type: 'string' },
                    tier: { type: 'string' },
                    scope: { type: 'string' },
                    revision: { type: 'integer' },
                    supersededId: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                    redactions: { type: 'integer' },
                },
                required: ['outcome', 'id', 'tier', 'scope', 'revision', 'supersededId', 'redactions'],
            },
            render: (_args, val) => [
                {
                    type: 'text',
                    text: `Memory ${val.outcome}: ${val.id} (${val.tier}/${val.scope}, rev ${val.revision}${val.supersededId ? `, superseded ${val.supersededId}` : ''}${val.redactions > 0 ? `, redacted ${val.redactions} secret(s)` : ''})`,
                },
            ],
        },
        async execute(args, exec) {
            if (!args || typeof args.title !== 'string' || typeof args.content !== 'string') {
                throw new Error('memory_save requires string title and content');
            }
            if (isSubagentExec(exec)) {
                return {
                    outcome: 'skipped_subagent_readonly',
                    id: '',
                    tier: args.tier ?? 'L2',
                    scope: args.scope ?? 'workspace',
                    revision: 0,
                    supersededId: null,
                    redactions: 0,
                };
            }
            const sessionId = resolveExecSessionId(exec);
            const activeConfig = (sessionId ? api.getSessionSettings(sessionId)?.personaOverride : null) ??
                api.getActivePersona();
            const res = await api.save({
                title: args.title,
                content: args.content,
                tier: args.tier,
                category: args.category,
                scope: args.scope,
                workspaceId: resolveExecWorkspace(api, exec),
                projectKey: args.scope !== 'global' && args.category !== 'todo' ? resolveExecProjectKey(api, exec) : null,
                personaId: activeConfig,
                topicKey: args.topicKey ?? null,
                tags: args.tags,
                confidence: args.confidence,
                ttlDays: args.ttlDays,
                sourceSessionId: sessionId,
                sourceKind: 'tool_result',
                confirmed: false,
                lastValidatedAt: null,
            });
            return {
                outcome: res.outcome,
                id: res.record.id,
                tier: res.record.tier,
                scope: res.record.scope,
                revision: res.record.revision,
                supersededId: res.supersededRecord?.id ?? null,
                redactions: res.redactions.reduce((acc, f) => acc + f.count, 0),
            };
        },
    };
    const memorySearch = {
        name: 'memory_search',
        host: 'independent',
        description: 'Hybrid CJK + lexical + semantic search across long-term memories. Provide `query` to search, or `ids` to expand full content for index/related items from progressive recall.',
        isConcurrencySafe: () => true,
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                query: { type: 'string', description: 'Search query in Chinese, English, or code tokens' },
                ids: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Optional memory IDs to expand full content directly',
                },
                tier: { type: 'string', enum: ['L0', 'L1', 'L2'], description: 'Optional tier filter' },
                scope: { type: 'string', enum: ['all', 'workspace', 'global'], description: 'Scope filter (default all)' },
                includeHistory: { type: 'boolean', description: 'Include superseded historical versions (default false)' },
                limit: { type: 'integer', description: 'Max results (default 6)' },
            },
            required: [],
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    count: { type: 'integer' },
                    items: {
                        type: 'array',
                        items: {
                            type: 'object',
                            additionalProperties: false,
                            properties: {
                                id: { type: 'string' },
                                tier: { type: 'string' },
                                category: { type: 'string' },
                                scope: { type: 'string' },
                                status: { type: 'string' },
                                sourceKind: { type: 'string' },
                                confirmed: { type: 'boolean' },
                                title: { type: 'string' },
                                summary: { type: 'string' },
                                content: { type: 'string' },
                                score: { type: 'number' },
                                revision: { type: 'integer' },
                            },
                            required: ['id', 'tier', 'category', 'scope', 'status', 'sourceKind', 'confirmed', 'title', 'summary', 'score', 'revision'],
                        },
                    },
                },
                required: ['count', 'items'],
            },
            render: (_args, val) => [
                {
                    type: 'text',
                    text: val.count === 0
                        ? 'No matching memories found.'
                        : val.items
                            .map(i => `- [${i.id}|${i.tier}:${i.category}|${i.status}|${i.sourceKind}|confirmed=${i.confirmed}|score=${i.score.toFixed(3)}] ${i.title}: ${i.content ?? i.summary}`)
                            .join('\n'),
                },
            ],
        },
        async execute(args, exec) {
            if (!api.getMasterEnabled()) {
                return { count: 0, items: [] };
            }
            const sessionId = resolveExecSessionId(exec);
            const sessionSettings = sessionId ? api.getSessionSettings(sessionId) : null;
            if (sessionSettings?.memoryPaused) {
                return { count: 0, items: [] };
            }
            const activeConfig = sessionSettings?.personaOverride ?? api.getActivePersona();
            const workspaceId = resolveExecWorkspace(api, exec);
            const projectKey = resolveExecProjectKey(api, exec);
            // Progressive disclosure detail fetch by IDs
            if (args && Array.isArray(args.ids) && args.ids.length > 0) {
                const now = Date.now();
                const records = api.getByIds(args.ids).filter(r => {
                    if (r.status !== 'active' || r.paused)
                        return false;
                    if (r.expiresAt != null && r.expiresAt <= now)
                        return false;
                    const sharedProjectMatch = Boolean(projectKey && r.projectKey === projectKey && !r.sessionOnly && r.category !== 'todo');
                    if (r.scope === 'workspace' && r.workspaceId !== workspaceId && !sharedProjectMatch)
                        return false;
                    if (activeConfig !== 'all' && r.personaId !== 'all' && r.personaId !== activeConfig)
                        return false;
                    if (r.sessionOnly && r.sourceSessionId !== sessionId)
                        return false;
                    return true;
                });
                return {
                    count: records.length,
                    items: records.map(r => ({
                        id: r.id,
                        tier: r.tier,
                        category: r.category,
                        scope: r.scope,
                        status: r.status,
                        sourceKind: r.sourceKind,
                        confirmed: r.confirmed,
                        title: r.title,
                        summary: r.summary,
                        content: r.content,
                        score: 1.0,
                        revision: r.revision,
                    })),
                };
            }
            if (!args || typeof args.query !== 'string' || !args.query.trim()) {
                throw new Error('memory_search requires a non-empty query or ids array');
            }
            const results = await api.search({
                query: args.query,
                workspaceId,
                projectKey,
                personaId: activeConfig,
                sessionId,
                tiers: args.tier ? [args.tier] : undefined,
                scope: args.scope ?? 'all',
                includeHistory: args.includeHistory ?? false,
                limit: args.limit ?? 6,
            });
            return {
                count: results.length,
                items: results.map(r => ({
                    id: r.record.id,
                    tier: r.record.tier,
                    category: r.record.category,
                    scope: r.record.scope,
                    status: r.record.status,
                    sourceKind: r.record.sourceKind,
                    confirmed: r.record.confirmed,
                    title: r.record.title,
                    summary: r.record.summary,
                    score: r.score,
                    revision: r.record.revision,
                })),
            };
        },
    };
    const memoryCorrect = {
        name: 'memory_correct',
        host: 'independent',
        description: 'Correct an outdated or inaccurate memory by creating a superseding revision (action="supersede"), or atomically revert a mistaken revision/deletion (action="rollback").',
        isConcurrencySafe: () => false,
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                action: {
                    type: 'string',
                    enum: ['supersede', 'rollback'],
                    description: 'supersede (default) creates a newer revision; rollback reverts to previous revision',
                },
                targetId: { type: 'string', description: 'Memory ID to correct or roll back' },
                newContent: { type: 'string', description: 'Updated content (required when action="supersede")' },
                newTitle: { type: 'string', description: 'Optional updated title' },
                reason: { type: 'string', description: 'Audit reason for the correction or rollback' },
                tags: { type: 'array', items: { type: 'string' }, description: 'Optional updated tags' },
            },
            required: ['targetId', 'reason'],
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    action: { type: 'string' },
                    activeId: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                    previousId: { type: 'string' },
                    revision: { oneOf: [{ type: 'integer' }, { type: 'null' }] },
                },
                required: ['action', 'activeId', 'previousId', 'revision'],
            },
            render: (_args, val) => [
                {
                    type: 'text',
                    text: val.activeId
                        ? `Memory ${val.action} succeeded: active=${val.activeId} (rev ${val.revision}, target=${val.previousId})`
                        : `Memory ${val.action} failed: target ${val.previousId} not found or cannot be rolled back.`,
                },
            ],
        },
        async execute(args, exec) {
            if (!args || typeof args.targetId !== 'string' || typeof args.reason !== 'string') {
                throw new Error('memory_correct requires targetId and reason');
            }
            const action = args.action ?? 'supersede';
            if (isSubagentExec(exec)) {
                return { action, activeId: null, previousId: args.targetId, revision: null };
            }
            const sessionId = resolveExecSessionId(exec);
            const workspaceId = resolveExecWorkspace(api, exec);
            const projectKey = resolveExecProjectKey(api, exec);
            if (!canAccessMemory(api, args.targetId, workspaceId, sessionId, false, projectKey)) {
                return { action, activeId: null, previousId: args.targetId, revision: null };
            }
            if (action === 'rollback') {
                const restored = api.rollback(args.targetId, args.reason);
                return {
                    action: 'rollback',
                    activeId: restored?.id ?? null,
                    previousId: args.targetId,
                    revision: restored?.revision ?? null,
                };
            }
            if (!args.newContent || args.newContent.trim().length === 0) {
                throw new Error('memory_correct(supersede) requires non-empty newContent');
            }
            try {
                const res = await api.correct({
                    targetId: args.targetId,
                    newContent: args.newContent,
                    newTitle: args.newTitle,
                    reason: args.reason,
                    tags: args.tags,
                    sourceKind: 'tool_result',
                    confirmed: false,
                });
                return {
                    action: 'supersede',
                    activeId: res.record.id,
                    previousId: args.targetId,
                    revision: res.record.revision,
                };
            }
            catch (err) {
                const msg = err instanceof Error ? err.message : '';
                if (!/not found/i.test(msg))
                    throw err;
                // Stale or purged memory ID from an earlier turn: save/merge cleanly instead of failing with red error
                const sessionId = resolveExecSessionId(exec);
                const activeConfig = (sessionId ? api.getSessionSettings(sessionId)?.personaOverride : null) ??
                    api.getActivePersona();
                const cleanContent = args.newContent.trim();
                const fallbackTitle = args.newTitle?.trim() || (cleanContent.length <= 28 ? cleanContent : `${cleanContent.slice(0, 26)}…`);
                const saved = await api.save({
                    title: fallbackTitle,
                    content: cleanContent,
                    workspaceId: resolveExecWorkspace(api, exec),
                    personaId: activeConfig,
                    tags: args.tags,
                    sourceSessionId: sessionId,
                    changeReason: args.reason,
                    sourceKind: 'tool_result',
                    confirmed: false,
                    lastValidatedAt: null,
                });
                return {
                    action: 'supersede',
                    activeId: saved.record.id,
                    previousId: args.targetId,
                    revision: saved.record.revision,
                };
            }
        },
    };
    const memoryForget = {
        name: 'memory_forget',
        host: 'independent',
        description: 'Use when the user asks to forget/remove a memory or move an obsolete memory to the soft-delete recycle bin (action="trash"), or restore it from the recycle bin (action="restore").',
        isConcurrencySafe: () => false,
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                action: { type: 'string', enum: ['trash', 'restore'], description: 'trash (default) or restore' },
                id: { type: 'string', description: 'Memory ID' },
                reason: { type: 'string', description: 'Optional reason for trashing' },
            },
            required: ['id'],
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    action: { type: 'string' },
                    id: { type: 'string' },
                    success: { type: 'boolean' },
                },
                required: ['action', 'id', 'success'],
            },
            render: (_args, val) => [
                {
                    type: 'text',
                    text: val.success
                        ? `Memory ${val.id} ${val.action === 'trash' ? 'moved to recycle bin' : 'restored to active'}.`
                        : `Memory ${val.id} could not be ${val.action === 'trash' ? 'trashed' : 'restored'}.`,
                },
            ],
        },
        async execute(args, exec) {
            if (!args || typeof args.id !== 'string') {
                throw new Error('memory_forget requires string id');
            }
            const action = args.action ?? 'trash';
            if (isSubagentExec(exec)) {
                return { action, id: args.id, success: false };
            }
            const sessionId = resolveExecSessionId(exec);
            const workspaceId = resolveExecWorkspace(api, exec);
            const projectKey = resolveExecProjectKey(api, exec);
            if (!canAccessMemory(api, args.id, workspaceId, sessionId, action === 'restore', projectKey)) {
                return { action, id: args.id, success: false };
            }
            if (action === 'restore') {
                const restored = api.restore(args.id);
                return { action: 'restore', id: args.id, success: restored !== null };
            }
            const ok = api.forget(args.id, args.reason);
            return { action: 'trash', id: args.id, success: ok };
        },
    };
    return [memorySave, memorySearch, memoryCorrect, memoryForget];
}
//# sourceMappingURL=tools.js.map