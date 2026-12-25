const TRIVIAL_UTTERANCE_RE = /^(?:好的|好|谢谢|多谢|收到|明白了|知道了|可以|行|继续|ok|okay|thanks|thank you|got it|sure|yes|no|lgtm|continue)[!！。.\s]*$/i;
const HEURISTIC_RULES = [
    {
        regex: /(?:请?记住|以后都|永远不要|严禁|必须遵守|硬性规定|remember(?:\s+that)?|always\s+use|never\s+modify|strict\s+rule)[:：,\s]*(.{8,260})/i,
        tier: 'L0',
        category: 'rule',
        scope: 'workspace',
        confidence: 0.95,
        tag: 'explicit-rule',
    },
    {
        regex: /(?:最终决定|架构选型|技术选型|决定采用|已迁移至|we\s+decided\s+to|architecture\s+decision|migrated\s+to)[:：,\s]*(.{8,260})/i,
        tier: 'L1',
        category: 'decision',
        scope: 'workspace',
        confidence: 0.88,
        tag: 'decision',
    },
    {
        regex: /(?:踩坑|根因是|排查发现|避坑|教训|root\s+cause(?:\s+was|\s+is)?|pitfall|lesson\s+learned)[:：,\s]*(.{8,260})/i,
        tier: 'L2',
        category: 'pitfall',
        scope: 'workspace',
        confidence: 0.86,
        tag: 'pitfall',
    },
    {
        regex: /(?:待办|下一步需要|后续要|todo|follow[- ]?up)[:：,\s]*(.{8,220})/i,
        tier: 'L1',
        category: 'todo',
        scope: 'workspace',
        confidence: 0.8,
        tag: 'todo',
    },
    {
        regex: /(?:我习惯|我的偏好|默认请用|prefer\s+using|my\s+preference)[:：,\s]*(.{8,220})/i,
        tier: 'L2',
        category: 'preference',
        scope: 'global',
        confidence: 0.85,
        tag: 'preference',
    },
];
const LLM_DISTILL_SYSTEM_PROMPT = `You are a concise long-term memory distiller for an AI coding agent.
Extract ONLY high-signal, reusable facts (hard rules, architectural decisions, bug root-cause pitfalls, persistent user preferences, or unfinished cross-session todos).
Ignore greetings, transient file dumps, and one-off chatter.
Never include secrets, API keys, or passwords.
Return strict JSON array:
[{"action":"add"|"supersede"|"skip","tier":"L0"|"L1"|"L2","category":"rule"|"decision"|"pitfall"|"todo"|"preference"|"experience","scope":"global"|"workspace","topicKey":null|"kebab:key","title":"short title","content":"concise structured fact","summary":"<=120 char summary","tags":["tag"],"confidence":0.85}]
Include 3-5 intuitive everyday scene/synonym tags in "tags" so the memory is easy to recall indirectly (e.g. seafood allergy -> ["饮食禁忌","食物","餐厅","海鲜"]).
Return [] if nothing is worth persisting.`;
function deriveTitle(category, text) {
    const firstClause = text.split(/[。！？!?\n;；]/)[0]?.trim() ?? text.trim();
    if (firstClause.length <= 42)
        return firstClause;
    return `${firstClause.slice(0, 39)}…`;
}
function inferTopicKey(text) {
    const lower = text.toLowerCase();
    if (/(?:postgres|mysql|sqlite|mongodb|数据库|database)/i.test(lower))
        return 'infra:database';
    if (/(?:jwt|oauth|鉴权|认证|auth)/i.test(lower))
        return 'infra:auth';
    if (/(?:redis|缓存|cache)/i.test(lower))
        return 'infra:cache';
    if (/(?:pnpm|npm|yarn|bun|包管理)/i.test(lower))
        return 'build:package-manager';
    if (/(?:vitest|jest|pytest|测试框架)/i.test(lower))
        return 'build:test-runner';
    return null;
}
/** Infer temporary expiration TTL (in days) from natural short-term time cues. */
export function inferTtlDays(text, category) {
    if (category === 'rule')
        return null;
    if (/(?:今天|今晚|本日|今日|\btoday\b|\btonight\b)/i.test(text))
        return 1;
    if (/(?:明天|明日|\btomorrow\b)/i.test(text))
        return 2;
    if (/(?:后天|两三天|2天内|3天内|2\s*days|3\s*days)/i.test(text))
        return 3;
    if (/(?:这周|本周|近期|临时|暂时|\bthis\s+week\b|\btemporarily\b|\bfor\s+now\b)/i.test(text))
        return 7;
    if (/(?:下周|两周内|\bnext\s+week\b|2\s*weeks)/i.test(text))
        return 14;
    if (category === 'todo' && /(?:这个月|本月|\bthis\s+month\b)/i.test(text))
        return 30;
    return null;
}
/**
 * Dual-mode non-blocking asynchronous distiller:
 * - Stage A: zero-LLM deterministic bilingual high-signal extractor
 * - Stage B: optional background LLM JSON distiller
 * Tracks all in-flight promises so plugin teardown can cleanly drain them.
 */
export class AsyncDistiller {
    config;
    store;
    llmAdapter;
    intelligence;
    activeTasks = new Set();
    disposed = false;
    constructor(config, store, llmAdapter, intelligence) {
        this.config = config;
        this.store = store;
        this.llmAdapter = llmAdapter;
        this.intelligence = intelligence;
    }
    get pendingCount() {
        return this.activeTasks.size;
    }
    markDisposed() {
        this.disposed = true;
    }
    /** Wait for all in-flight background distillation jobs to settle. */
    async drain() {
        if (this.activeTasks.size === 0)
            return;
        await Promise.allSettled([...this.activeTasks]);
    }
    /** Enqueue a turn for non-blocking background distillation. */
    enqueue(payload) {
        if (this.disposed || !this.config.enabled)
            return;
        if (this.activeTasks.size >= this.config.maxPendingTasks)
            return;
        const task = this.distillTurn(payload)
            .then(() => undefined)
            .catch(() => undefined);
        this.activeTasks.add(task);
        void task.finally(() => {
            this.activeTasks.delete(task);
        });
    }
    /** Synchronously await distillation of one turn (useful for `/memory distill` and tests). */
    async distillTurn(payload, signal) {
        if (this.disposed || this.store.isClosed) {
            return { skipped: true, reason: 'disposed', persisted: [] };
        }
        const userText = payload.userText.trim();
        const assistantText = payload.assistantText?.trim() ?? '';
        // Always observe user style/habit feedback signals first (even on short complaints like "太长了，说重点")
        if (this.intelligence && userText.length >= 3) {
            this.intelligence.observeUserHabits(userText, payload.profile, payload.workspaceId);
        }
        const persisted = [];
        // Check for failure -> recovery Pitfall Vaccine trajectory
        const effectiveConfig = (payload.sessionId ? this.store.getSession(payload.sessionId)?.personaOverride : null) ??
            this.store.getActivePersona();
        const reviewMode = this.store.getReviewBeforeSave();
        if (this.intelligence) {
            const pitfall = await this.intelligence.extractPitfallVaccine(payload);
            if (pitfall && !this.disposed && !this.store.isClosed) {
                try {
                    const pitfallInput = {
                        tier: 'L2',
                        category: 'pitfall',
                        scope: 'workspace',
                        workspaceId: payload.workspaceId,
                        profile: payload.profile,
                        personaId: effectiveConfig,
                        title: pitfall.title,
                        content: `问题：${pitfall.trigger}\n做法：${pitfall.fix}`,
                        summary: `${pitfall.trigger} → ${pitfall.fix}`.slice(0, 150),
                        pitfallTrigger: pitfall.trigger,
                        pitfallFix: pitfall.fix,
                        tags: pitfall.tags,
                        confidence: 0.9,
                        importance: 1.3,
                        changeReason: 'Auto-extracted from failure-to-recovery trajectory',
                        sourceSessionId: payload.sessionId ?? null,
                    };
                    if (reviewMode) {
                        this.store.addPendingReview(pitfallInput);
                    }
                    else {
                        const pitfallRes = await this.store.upsertMemory(pitfallInput);
                        persisted.push(pitfallRes);
                    }
                }
                catch {
                    // Ignore privacy rejection or shutdown
                }
            }
        }
        if (userText.length < this.config.minTurnChars && assistantText.length < this.config.minTurnChars) {
            return { skipped: persisted.length === 0, reason: persisted.length === 0 ? 'below-min-length' : undefined, persisted };
        }
        if (TRIVIAL_UTTERANCE_RE.test(userText) && assistantText.length < 80) {
            return { skipped: persisted.length === 0, reason: persisted.length === 0 ? 'trivial-utterance' : undefined, persisted };
        }
        let candidates = this.extractHeuristicCandidates(userText, assistantText);
        const shouldUseSmartLlm = (this.store.getEngineMode() === 'smart' || this.config.useLlm) &&
            this.llmAdapter &&
            !signal?.aborted;
        if (shouldUseSmartLlm) {
            const llmCandidates = await this.extractLlmCandidates(payload, signal);
            if (llmCandidates.length > 0) {
                candidates = llmCandidates;
            }
        }
        if (candidates.length === 0) {
            return { skipped: persisted.length === 0, reason: persisted.length === 0 ? 'no-high-signal-facts' : undefined, persisted };
        }
        for (const cand of candidates) {
            if (cand.action === 'skip' || this.disposed || this.store.isClosed)
                continue;
            try {
                const ttlDays = cand.tier === 'L0' ? null : inferTtlDays(`${cand.title}\n${cand.content}`, cand.category);
                const candInput = {
                    tier: cand.tier,
                    category: cand.category,
                    scope: cand.scope,
                    workspaceId: cand.scope === 'workspace' ? payload.workspaceId : 'global',
                    profile: payload.profile,
                    personaId: effectiveConfig,
                    topicKey: cand.topicKey ?? null,
                    title: cand.title,
                    content: cand.content,
                    summary: cand.summary,
                    tags: cand.tags,
                    confidence: cand.confidence,
                    ttlDays,
                    changeReason: cand.reason ?? 'Async turn distillation',
                    sourceSessionId: payload.sessionId ?? null,
                };
                if (reviewMode) {
                    this.store.addPendingReview(candInput);
                }
                else {
                    const res = await this.store.upsertMemory(candInput);
                    persisted.push(res);
                    if (this.intelligence && res.outcome === 'created') {
                        await this.intelligence.detectRuleClashes(res.record);
                    }
                }
            }
            catch {
                // Privacy rejection or store shutdown on one candidate does not crash other candidates
            }
        }
        return { skipped: persisted.length === 0, persisted };
    }
    extractHeuristicCandidates(userText, assistantText) {
        const combined = assistantText ? `${userText}\n${assistantText}` : userText;
        const candidates = [];
        const seenSnippets = new Set();
        for (const rule of HEURISTIC_RULES) {
            const match = combined.match(rule.regex);
            if (!match)
                continue;
            const extracted = (match[1] ?? match[0]).trim().replace(/^[:：,，\s]+/, '');
            if (extracted.length < 8)
                continue;
            const dedupKey = extracted.slice(0, 48).toLowerCase();
            if (seenSnippets.has(dedupKey))
                continue;
            seenSnippets.add(dedupKey);
            const topicKey = rule.category === 'decision' ? inferTopicKey(extracted) : null;
            candidates.push({
                action: topicKey ? 'supersede' : 'add',
                tier: rule.tier,
                category: rule.category,
                scope: rule.scope,
                topicKey,
                title: deriveTitle(rule.category, extracted),
                content: extracted,
                summary: extracted.length <= 120 ? extracted : `${extracted.slice(0, 117)}…`,
                tags: ['auto-distilled', rule.tag],
                confidence: rule.confidence,
                reason: `Heuristic signal match (${rule.tag})`,
            });
        }
        return candidates.slice(0, 4);
    }
    async extractLlmCandidates(payload, signal) {
        if (!this.llmAdapter)
            return [];
        try {
            const prompt = [
                `User:\n${payload.userText.slice(0, 1200)}`,
                payload.assistantText ? `Assistant:\n${payload.assistantText.slice(0, 1200)}` : '',
                payload.toolSummaries && payload.toolSummaries.length > 0
                    ? `Tool summaries:\n${payload.toolSummaries.slice(0, 4).join('\n')}`
                    : '',
            ]
                .filter(Boolean)
                .join('\n\n');
            const isZh = this.store.getUiLanguage() !== 'en';
            const langRule = isZh
                ? '\nWrite title, content, and summary in concise Simplified Chinese.'
                : '\nWrite title, content, and summary in concise English.';
            const sysPrompt = LLM_DISTILL_SYSTEM_PROMPT + langRule;
            const raw = this.intelligence
                ? await this.intelligence.invokeBoundedSmartJson(sysPrompt, prompt, Date.now(), 'distill')
                : await this.llmAdapter.completeJson(sysPrompt, prompt, signal, 200);
            if (!raw)
                return [];
            const jsonMatch = raw.match(/\[[\s\S]*\]/);
            if (!jsonMatch)
                return [];
            const parsed = JSON.parse(jsonMatch[0]);
            if (!Array.isArray(parsed))
                return [];
            const valid = [];
            for (const item of parsed) {
                if (!item || typeof item !== 'object')
                    continue;
                const obj = item;
                if (typeof obj['title'] !== 'string' || typeof obj['content'] !== 'string')
                    continue;
                const tier = obj['tier'] === 'L0' || obj['tier'] === 'L1' || obj['tier'] === 'L2' ? obj['tier'] : 'L2';
                const scope = obj['scope'] === 'global' || obj['scope'] === 'workspace' ? obj['scope'] : 'workspace';
                const category = typeof obj['category'] === 'string' &&
                    ['rule', 'decision', 'pitfall', 'todo', 'preference', 'fact', 'experience'].includes(obj['category'])
                    ? obj['category']
                    : 'experience';
                valid.push({
                    action: obj['action'] === 'supersede' || obj['action'] === 'skip' ? obj['action'] : 'add',
                    tier,
                    category,
                    scope,
                    topicKey: typeof obj['topicKey'] === 'string' ? obj['topicKey'] : null,
                    title: obj['title'].trim(),
                    content: obj['content'].trim(),
                    summary: typeof obj['summary'] === 'string' ? obj['summary'].trim() : obj['content'].trim().slice(0, 120),
                    tags: Array.isArray(obj['tags']) ? obj['tags'].filter((t) => typeof t === 'string') : ['llm-distilled'],
                    confidence: typeof obj['confidence'] === 'number' ? obj['confidence'] : 0.82,
                    reason: 'LLM background distillation',
                });
            }
            return valid.slice(0, 5);
        }
        catch {
            return [];
        }
    }
}
//# sourceMappingURL=distiller.js.map