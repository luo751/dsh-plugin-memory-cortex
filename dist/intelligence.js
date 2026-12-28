import { cleanSessionSummaryText, isNoiseSessionSummary } from './distiller.js';
import { computeDuplicateSimilarity } from './metabolism.js';
import { computeJaccardSimilarity, estimateTokens, truncateToTokenBudget } from './tokenizer.js';
/** Built-in bilingual user style/preference signals for zero-prompt habit induction. */
const OBSERVABLE_HABITS = [
    {
        key: 'concise_reply',
        regex: /(?:太长了|别废话|说重点|简短点|少说客套|精简一点|直接给结论|too long|keep it brief|be concise|shorter|tl;?dr|get to the point)/i,
        titleZh: '回答尽量简短直接',
        titleEn: 'Keep Answers Brief & Direct',
        ruleZh: '回答请尽量简短直接，少说客套话，先把核心结论放前面。',
        ruleEn: 'Keep answers brief and direct — lead with the main takeaway and skip filler.',
    },
    {
        key: 'give_examples',
        regex: /(?:举个例子|给个示例|打个比方|来个例子|give an example|show an example|for instance|with an example)/i,
        titleZh: '解释时主动举例子',
        titleEn: 'Include Concrete Examples',
        ruleZh: '解释概念或方案时，主动配一个贴近生活的小例子帮助理解。',
        ruleEn: 'Include a clear, concrete example whenever explaining concepts or solutions.',
    },
    {
        key: 'plain_language',
        regex: /(?:说人话|通俗点|别拽术语|听不懂术语|讲简单点|plain english|plain language|no jargon|explain simply|like i'?m 5)/i,
        titleZh: '用大白话通俗解释',
        titleEn: 'Explain in Plain Language',
        ruleZh: '尽量用通俗大白话解释，少用晦涩难懂的专业缩写和术语。',
        ruleEn: 'Use plain, everyday language and avoid unnecessary technical jargon.',
    },
    {
        key: 'step_by_step',
        regex: /(?:一步一步|分步骤|列个清单|按步骤来|step by step|break it down|numbered steps|checklist)/i,
        titleZh: '复杂事情分步骤列清单',
        titleEn: 'Break Steps Into a Checklist',
        ruleZh: '遇到多步骤操作时，请按清晰的 1-2-3 清单一步步列出。',
        ruleEn: 'Break multi-step instructions into a clear, numbered checklist.',
    },
    {
        key: 'ask_before_edit',
        regex: /(?:改之前先问|先问我再改|别直接改|先确认再动手|ask before changing|confirm before editing|ask me first)/i,
        titleZh: '大改动前先征求确认',
        titleEn: 'Confirm Before Major Edits',
        ruleZh: '修改重要文件或大范围内容前，先简要说明打算改哪里，确认后再动手。',
        ruleEn: 'Briefly explain planned changes and ask for confirmation before major edits.',
    },
    {
        key: 'chinese_reply',
        regex: /(?:请用中文|用中文回答|说中文|回复中文|reply in chinese|answer in chinese|speak chinese)/i,
        titleZh: '默认使用简体中文回复',
        titleEn: 'Reply in Simplified Chinese',
        ruleZh: '默认统一使用自然亲切的简体中文回答。',
        ruleEn: 'Always reply in natural Simplified Chinese by default.',
    },
    {
        key: 'english_reply',
        regex: /(?:请用英文|用英文回答|reply in english|answer in english|speak english)/i,
        titleZh: '默认使用英文回复',
        titleEn: 'Reply in English',
        ruleZh: '默认统一使用自然清晰的英文回答。',
        ruleEn: 'Always reply in clear, natural English by default.',
    },
    {
        key: 'pros_and_cons',
        regex: /(?:对比优缺点|说说利弊|优缺点对比|pros and cons|compare trade-?offs)/i,
        titleZh: '给建议时顺带对比利弊',
        titleEn: 'Compare Pros and Cons',
        ruleZh: '推荐方案或做选择时，顺带简明对比一下优缺点。',
        ruleEn: 'Briefly compare pros and cons whenever recommending an option.',
    },
];
/** Bilingual opposite-polarity dimensions for millisecond local rule-clash detection. */
const POLARITY_DIMENSIONS = [
    {
        topicZh: '回答详略程度',
        topicEn: 'Answer Length & Detail',
        reasonZh: '一条希望回答简短精炼，另一条要求非常详细展开，两者方向相反。',
        reasonEn: 'One rule asks for brief answers while the other asks for exhaustive detail.',
        sideA: /(?:简短|精简|少说|只给结论|别啰嗦|brief|concise|short|tldr|succinct)/i,
        sideB: /(?:非常详细|详细展开|详尽|长篇|面面俱到|全面展开|detailed|exhaustive|verbose|thorough|in-depth)/i,
    },
    {
        topicZh: '回复语言',
        topicEn: 'Reply Language',
        reasonZh: '一条要求全程使用中文回复，另一条要求全程使用英文回复。',
        reasonEn: 'One rule requires replying in Chinese while the other requires English.',
        sideA: /(?:只用中文|必须中文|全程中文|一律中文|用中文回答|always chinese|chinese only|reply in chinese)/i,
        sideB: /(?:只用英文|必须英文|全程英文|一律英文|用英文回答|always english|english only|reply in english)/i,
    },
    {
        topicZh: '修改前是否需要确认',
        topicEn: 'Confirm Before Editing',
        reasonZh: '一条要求直接自动修改，另一条要求动手前必须先征求确认。',
        reasonEn: 'One rule allows direct automatic edits while the other requires asking first.',
        sideA: /(?:直接修改|无需确认|不用问我|自动修改|直接动手|edit directly|without asking|auto-?apply|no confirmation)/i,
        sideB: /(?:先询问|必须确认|不要直接改|改之前先说|征求确认|ask first|confirm before|never edit without|ask before)/i,
    },
    {
        topicZh: '沟通语气风格',
        topicEn: 'Conversation Tone',
        reasonZh: '一条要求严肃正式的语气，另一条要求轻松幽默口语化。',
        reasonEn: 'One rule requests a strictly formal tone while the other asks for casual humor.',
        sideA: /(?:严肃正式|学术书面|严谨正式|禁止开玩笑|strictly formal|formal tone|academic tone|no jokes)/i,
        sideB: /(?:轻松幽默|幽默风趣|多开玩笑|口语化|像朋友聊天|casual|humorous|playful|witty|joke around)/i,
    },
    {
        topicZh: '代码注释习惯',
        topicEn: 'Code Commenting Style',
        reasonZh: '一条要求不要写注释，另一条要求详细写满注释。',
        reasonEn: 'One rule forbids comments while the other requires detailed comments.',
        sideA: /(?:不要写注释|禁止注释|不加注释|no comments|never add comments|omit comments)/i,
        sideB: /(?:必须写注释|详细注释|每行加注释|多写注释|detailed comments|comment everything|always comment)/i,
    },
    {
        topicZh: '包管理器选型',
        topicEn: 'Package Manager Choice',
        reasonZh: '两条规矩分别指定了不同的包管理工具，容易造成混用。',
        reasonEn: 'Two rules mandate different package managers for the same workflow.',
        sideA: /(?:必须用\s*pnpm|统一使用\s*pnpm|always use pnpm|only pnpm)/i,
        sideB: /(?:必须用\s*npm|统一使用\s*npm|always use npm|only npm)/i,
    },
];
const STRONG_FORBID_RE = /(?:严禁|禁止|绝不|千万不要|不要使用|never|forbid|do not use|must not)/i;
const STRONG_REQUIRE_RE = /(?:必须使用|一律使用|强制使用|一定要用|务必使用|always use|must use|strictly use|require)/i;
function isSelfMemoryStep(step) {
    if (step.toolName.toLowerCase().startsWith('memory_'))
        return true;
    return /\bmemory_(?:save|search|correct|forget)\b|Cannot correct memory/i.test(step.summary);
}
/** Internal orchestration tools produce transient logs, not reusable user-facing pitfalls. */
function isInternalToolStep(step) {
    const toolName = step.toolName.trim().toLowerCase();
    if (/^(?:timeline_|session_|job_|schedule_|subagent|send_message|wait_agent|list_agents|cordis_inspect|create_goal|update_goal|get_goal|load_workspace_dependencies)/.test(toolName)) {
        return true;
    }
    const summary = step.summary.trim();
    return (/\b(?:tree|task)\s*[-:]\s*\{?"?tree"?\s*[:=]\s*"?tree-[a-z0-9]+/i.test(summary) ||
        /(?:\{\s*"(?:tree|tasks|questions)"\s*:|\b(?:next|counts|progress)\s*:\s*\{)/i.test(summary) ||
        /(?:\.{3}|…|\[truncated\]|\b(?:truncated|截断|被截断)\b)/i.test(summary));
}
/** Reject generic or malformed candidates before they enter review or long-term memory. */
function isLowQualityPitfall(candidate) {
    const text = `${candidate.title}\n${candidate.trigger}\n${candidate.fix}`.trim();
    if (text.length < 24 || text.length > 700)
        return true;
    if (/^(?:tool|unknown|command)\s*(?:避坑经验|pitfall|fix)?$/i.test(candidate.title.trim()))
        return true;
    if (/tree-[a-z0-9]{8,}|\b(?:timeline|session_event|wait_agent|job_output)\b/i.test(text))
        return true;
    if (/(?:\.{3}|…|\[truncated\]|\b(?:truncated|截断|被截断)\b)/i.test(text))
        return true;
    if (/\{\s*"|\}\s*$|```|\b(?:tool|error)\s*:\s*\{?/i.test(candidate.trigger) && /\b(?:tool|error)\s*:\s*\{?/i.test(candidate.fix))
        return true;
    return false;
}
/**
 * Dual-Gear Hybrid Intelligence Engine powering:
 * - Zero-Token Fast Mode vs. Bounded Smart Hybrid Mode (<= 800 tokens/call + cooldown + silent fallback)
 * - Pitfall Vaccine (tool failure -> recovery closed loop)
 * - Habit & Style Observer (cross-turn >= 3 preference induction)
 * - Rule Clash Detector (antonym polarity + optional LLM micro-verdict)
 */
export class IntelligenceEngine {
    config;
    store;
    llmAdapter;
    privacy;
    sessionTrajectories = new Map();
    lastSmartCallAt = 0;
    smartCalls = 0;
    throttledCalls = 0;
    fallbackCount = 0;
    lastCallTokens = 0;
    constructor(config, store, llmAdapter, privacy) {
        this.config = config;
        this.store = store;
        this.llmAdapter = llmAdapter;
        this.privacy = privacy;
    }
    getTelemetry() {
        return {
            smartCalls: this.smartCalls,
            throttledCalls: this.throttledCalls,
            fallbackCount: this.fallbackCount,
            lastCallTokens: this.lastCallTokens,
        };
    }
    /** Record a tool execution step for closed-loop failure -> fix detection. */
    recordToolStep(step) {
        if (isSelfMemoryStep(step))
            return;
        const sid = step.sessionId ?? 'default-session';
        let list = this.sessionTrajectories.get(sid);
        if (!list) {
            if (this.sessionTrajectories.size >= 100) {
                const oldest = this.sessionTrajectories.keys().next().value;
                if (oldest !== undefined)
                    this.sessionTrajectories.delete(oldest);
            }
            list = [];
        }
        list.push({ ...step, timestamp: step.timestamp ?? Date.now() });
        // Keep bounded window per session
        if (list.length > 20)
            list.shift();
        this.sessionTrajectories.set(sid, list);
    }
    consumeSessionTrajectory(sessionId) {
        if (!sessionId)
            return [];
        const steps = this.sessionTrajectories.get(sessionId) ?? [];
        this.sessionTrajectories.delete(sessionId);
        return steps;
    }
    clearTrajectories() {
        this.sessionTrajectories.clear();
    }
    /**
     * Invoke host LLM strictly within Smart Mode guardrails:
     * - Never runs in 'fast' mode
     * - Enforces cooldownMs throttle
     * - Hard-caps system + user + output tokens <= config.maxCallTokens (default 800)
     * - Enforces timeoutMs and silently falls back to null on any error/timeout
     */
    async invokeBoundedSmartJson(systemPrompt, userSnippet, now = Date.now(), purpose = 'distill') {
        if (this.store.getEngineMode() !== 'smart' || !this.llmAdapter) {
            return null;
        }
        if (this.config.cooldownMs > 0 && this.lastSmartCallAt > 0 && now - this.lastSmartCallAt < this.config.cooldownMs) {
            this.throttledCalls += 1;
            return null;
        }
        let safeSys = systemPrompt;
        let safeUser = userSnippet;
        if (this.privacy) {
            const sysSan = this.privacy.sanitizeForEgress(systemPrompt);
            const userSan = this.privacy.sanitizeForEgress(userSnippet);
            if (this.privacy.getPolicy().mode === 'reject' && (sysSan.totalRedactions > 0 || userSan.totalRedactions > 0)) {
                this.fallbackCount += 1;
                return null;
            }
            safeSys = sysSan.text;
            safeUser = userSan.text;
        }
        const outputBudget = Math.min(200, Math.floor(this.config.maxCallTokens * 0.25));
        const sysTokens = estimateTokens(safeSys);
        const maxInputTokens = Math.max(80, this.config.maxCallTokens - outputBudget - sysTokens);
        const boundedUser = truncateToTokenBudget(safeUser, maxInputTokens);
        const totalEstimated = sysTokens + estimateTokens(boundedUser) + outputBudget;
        this.lastSmartCallAt = now;
        this.smartCalls += 1;
        this.lastCallTokens = totalEstimated;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
        timer.unref?.();
        try {
            const raw = await this.llmAdapter.completeJson(safeSys, boundedUser, controller.signal, outputBudget);
            const recordedUsage = this.llmAdapter.getLastCallUsage?.();
            if (recordedUsage) {
                this.store.recordLlmUsage({ purpose, ...recordedUsage }, now);
            }
            else {
                const route = this.llmAdapter.getActiveRoute?.() ?? null;
                this.store.recordLlmUsage({
                    purpose,
                    provider: route?.provider ?? 'host',
                    model: route?.model ?? 'default',
                    inputTokens: sysTokens + estimateTokens(boundedUser),
                    outputTokens: estimateTokens(raw),
                    estimated: true,
                }, now);
            }
            return raw;
        }
        catch {
            this.fallbackCount += 1;
            return null;
        }
        finally {
            clearTimeout(timer);
        }
    }
    /**
     * 1. Pitfall Vaccine: extract failure -> recovery vaccine cards from tool trajectory or dialogue.
     */
    async extractPitfallVaccine(payload, now = Date.now()) {
        const steps = [
            ...this.consumeSessionTrajectory(payload.sessionId),
            ...(payload.toolSteps ?? []),
        ].filter(s => !isSelfMemoryStep(s) && !isInternalToolStep(s));
        // Find closed loop: an error step followed later by a succeeding step
        let failStep = null;
        let fixStep = null;
        for (const step of steps) {
            if (step.isError && !failStep) {
                failStep = step;
            }
            else if (failStep && !step.isError) {
                fixStep = step;
            }
        }
        if (failStep && fixStep) {
            const toolTag = failStep.toolName.trim().toLowerCase();
            const localCandidate = {
                title: `${failStep.toolName} 避坑经验`,
                trigger: `${failStep.toolName}: ${failStep.summary.trim().slice(0, 140)}`,
                fix: `${fixStep.toolName}: ${fixStep.summary.trim().slice(0, 160)}`,
                tags: toolTag && toolTag !== 'tool' ? ['pitfall-vaccine', toolTag] : ['pitfall-vaccine'],
            };
            if (this.store.getEngineMode() === 'smart') {
                const isZh = this.store.getUiLanguage() !== 'en';
                const smartRaw = await this.invokeBoundedSmartJson(isZh
                    ? 'Summarize this tool failure and fix into JSON {"title":"<=20 chars","trigger":"what failed","fix":"what worked"}. Write title, trigger, and fix in concise Simplified Chinese. Plain language only.'
                    : 'Summarize this tool failure and fix into JSON {"title":"<=20 chars","trigger":"what failed","fix":"what worked"}. Write in concise plain English.', `Failed: ${localCandidate.trigger}\nFixed: ${localCandidate.fix}`, now, 'pitfall');
                if (smartRaw) {
                    try {
                        const match = smartRaw.match(/\{[\s\S]*\}/);
                        if (match) {
                            const parsed = JSON.parse(match[0]);
                            if (typeof parsed['trigger'] === 'string' && typeof parsed['fix'] === 'string') {
                                const candidate = {
                                    title: typeof parsed['title'] === 'string' && parsed['title'].trim() ? parsed['title'].trim() : localCandidate.title,
                                    trigger: parsed['trigger'].trim(),
                                    fix: parsed['fix'].trim(),
                                    tags: localCandidate.tags,
                                };
                                if (!isLowQualityPitfall(candidate))
                                    return candidate;
                            }
                        }
                    }
                    catch {
                        this.fallbackCount += 1;
                    }
                }
            }
            return isLowQualityPitfall(localCandidate) ? null : localCandidate;
        }
        // Conversational fallback: explicit "报错/失败 ... 改成/解决 ..." closed-loop in turn text
        const combined = `${payload.userText}\n${payload.assistantText ?? ''}`;
        const convMatch = combined.match(/(?:报错|失败|出错|踩坑|failed with|error:)([^。\n]{6,120})[。\n,，;\s]*(?:后来|改为|换成|正确做法|解决方式|fixed by|switched to|solution:)[:：,\s]*([^。\n]{6,140})/i);
        if (convMatch) {
            const trigger = convMatch[1].trim();
            const fix = convMatch[2].trim();
            const candidate = {
                title: trigger.length <= 24 ? `${trigger}避坑` : `${trigger.slice(0, 22)}…避坑`,
                trigger,
                fix,
                tags: ['pitfall-vaccine'],
            };
            return isLowQualityPitfall(candidate) ? null : candidate;
        }
        return null;
    }
    /**
     * 2. Habit & Style Observer: observe repeated user feedback signals (>= 3 -> pending suggestion).
     */
    observeUserHabits(userText, profile, workspaceId, now = Date.now()) {
        const clean = userText.trim();
        if (clean.length < 3)
            return [];
        const activeMemories = this.store.list({
            workspaceId,
            profile,
            status: 'active',
            includePaused: true,
            limit: 100,
        });
        const newlyPending = [];
        for (const pattern of OBSERVABLE_HABITS) {
            if (!pattern.regex.test(clean))
                continue;
            // Skip if user already has an active memory (any tier) covering this habit
            const alreadyCovered = activeMemories.some(rec => rec.tags.includes(pattern.key) ||
                computeDuplicateSimilarity(`${rec.title}\n${rec.content}`, `${pattern.titleZh}\n${pattern.ruleZh}`, null, null) >= 0.72 ||
                computeDuplicateSimilarity(`${rec.title}\n${rec.content}`, `${pattern.titleEn}\n${pattern.ruleEn}`, null, null) >= 0.72);
            if (alreadyCovered)
                continue;
            const updated = this.store.recordHabitSignal({
                profile,
                habitKey: pattern.key,
                titleZh: pattern.titleZh,
                titleEn: pattern.titleEn,
                ruleZh: pattern.ruleZh,
                ruleEn: pattern.ruleEn,
                threshold: 3,
            }, now);
            if (updated.status === 'pending') {
                newlyPending.push(updated);
            }
        }
        return newlyPending;
    }
    /**
     * 3. Rule Clash Detector: check whether a newly saved rule clashes with existing active rules.
     */
    async detectRuleClashes(newRecord, now = Date.now()) {
        // Only check rules (L0 or category 'rule')
        if (newRecord.tier !== 'L0' && newRecord.category !== 'rule')
            return [];
        const activeRules = this.store
            .list({
            workspaceId: newRecord.scope === 'workspace' ? newRecord.workspaceId : undefined,
            profile: newRecord.profile,
            status: 'active',
            limit: 80,
        })
            .filter(r => r.id !== newRecord.id &&
            (r.tier === 'L0' || r.category === 'rule') &&
            (r.personaId === 'all' || newRecord.personaId === 'all' || r.personaId === newRecord.personaId));
        const newText = `${newRecord.title}\n${newRecord.content}`;
        const detected = [];
        for (const existing of activeRules) {
            const existingText = `${existing.title}\n${existing.content}`;
            const localClash = this.detectLocalPolarityClash(existingText, newText);
            if (localClash) {
                const created = this.store.createRuleConflict({
                    profile: newRecord.profile,
                    leftMemoryId: existing.id,
                    rightMemoryId: newRecord.id,
                    topicZh: localClash.topicZh,
                    topicEn: localClash.topicEn,
                    reasonZh: localClash.reasonZh,
                    reasonEn: localClash.reasonEn,
                }, now);
                if (created)
                    detected.push(created);
                continue;
            }
            // Smart mode: only ask bounded LLM verdict when subject overlap is moderate-high
            if (this.store.getEngineMode() === 'smart') {
                const sim = computeJaccardSimilarity(existingText, newText);
                if (sim >= 0.25 && sim < 0.85) {
                    const smartRaw = await this.invokeBoundedSmartJson('Do these two user rules contradict each other? Reply JSON {"clash":true|false,"topicZh":"","topicEn":"","reasonZh":"","reasonEn":""}.', `Rule A: ${existingText.slice(0, 200)}\nRule B: ${newText.slice(0, 200)}`, now, 'conflict');
                    if (smartRaw) {
                        try {
                            const m = smartRaw.match(/\{[\s\S]*\}/);
                            if (m) {
                                const parsed = JSON.parse(m[0]);
                                if (parsed['clash'] === true) {
                                    const created = this.store.createRuleConflict({
                                        profile: newRecord.profile,
                                        leftMemoryId: existing.id,
                                        rightMemoryId: newRecord.id,
                                        topicZh: typeof parsed['topicZh'] === 'string' && parsed['topicZh'] ? parsed['topicZh'] : '规则方向冲突',
                                        topicEn: typeof parsed['topicEn'] === 'string' && parsed['topicEn'] ? parsed['topicEn'] : 'Conflicting Rules',
                                        reasonZh: typeof parsed['reasonZh'] === 'string' && parsed['reasonZh'] ? parsed['reasonZh'] : '两条规矩的要求互相矛盾，建议挑选一条保留。',
                                        reasonEn: typeof parsed['reasonEn'] === 'string' && parsed['reasonEn'] ? parsed['reasonEn'] : 'These two rules give opposite instructions.',
                                    }, now);
                                    if (created)
                                        detected.push(created);
                                }
                            }
                        }
                        catch {
                            this.fallbackCount += 1;
                        }
                    }
                }
            }
        }
        return detected;
    }
    detectLocalPolarityClash(textA, textB) {
        for (const dim of POLARITY_DIMENSIONS) {
            const aLeft = dim.sideA.test(textA);
            const aRight = dim.sideB.test(textA);
            const bLeft = dim.sideA.test(textB);
            const bRight = dim.sideB.test(textB);
            if ((aLeft && !aRight && bRight && !bLeft) || (aRight && !aLeft && bLeft && !bRight)) {
                return {
                    topicZh: dim.topicZh,
                    topicEn: dim.topicEn,
                    reasonZh: dim.reasonZh,
                    reasonEn: dim.reasonEn,
                };
            }
        }
        // Generic opposite mandate vs prohibition on overlapping subject
        const sim = computeJaccardSimilarity(textA, textB);
        if (sim >= 0.28) {
            const aForbid = STRONG_FORBID_RE.test(textA);
            const aRequire = STRONG_REQUIRE_RE.test(textA);
            const bForbid = STRONG_FORBID_RE.test(textB);
            const bRequire = STRONG_REQUIRE_RE.test(textB);
            if ((aForbid && !aRequire && bRequire && !bForbid) || (aRequire && !aForbid && bForbid && !bRequire)) {
                return {
                    topicZh: '同一事项要求相反',
                    topicEn: 'Opposite Instructions',
                    reasonZh: '一条明确要求必须这么做，另一条却明确禁止，建议挑一条保留。',
                    reasonEn: 'One rule mandates this action while the other forbids it.',
                };
            }
        }
        return null;
    }
    /**
     * 4. Smart-Mode Semantic Recall Fallback:
     * Called ONLY when local 4-arm search + broad-intent routing returned 0 hits.
     * Uses a tiny bounded prompt over title/tag index lines so common-sense links
     * (e.g. "吃日料刺身" -> "对海鲜过敏") still recall accurately.
     */
    async selectRelevantByLlm(query, candidates, now = Date.now()) {
        if (this.store.getEngineMode() !== 'smart' || !this.llmAdapter)
            return [];
        const cleanQuery = query.trim();
        if (cleanQuery.length < 3 || candidates.length === 0)
            return [];
        const pool = candidates.slice(0, 25);
        const indexLines = pool.map(c => {
            const tags = c.tags
                .filter(t => t &&
                !t.startsWith('auto-') &&
                !t.startsWith('tpl:') &&
                t !== 'habit-observed' &&
                t !== 'pitfall-vaccine' &&
                t !== 'tool')
                .slice(0, 4)
                .join(',');
            return `${c.id}|${c.title}|${tags}`;
        });
        const raw = await this.invokeBoundedSmartJson('Given a user message and a compact list of saved memory titles/tags, return a JSON array of up to 2 memory IDs that are genuinely relevant using common sense (e.g. seafood allergy for sushi). Return [] if none apply. Output JSON array only.', `User: ${cleanQuery.slice(0, 200)}\nMemories:\n${indexLines.join('\n')}`, now, 'recall');
        if (!raw)
            return [];
        try {
            const match = raw.match(/\[[\s\S]*?\]/);
            if (!match)
                return [];
            const ids = JSON.parse(match[0]);
            if (!Array.isArray(ids))
                return [];
            const byId = new Map(pool.map(c => [c.id, c]));
            const picked = [];
            for (const id of ids) {
                if (typeof id !== 'string')
                    continue;
                const found = byId.get(id.trim());
                if (found && !picked.some(p => p.id === found.id)) {
                    picked.push(found);
                }
                if (picked.length >= 2)
                    break;
            }
            return picked;
        }
        catch {
            return [];
        }
    }
    /**
     * 5. Smart-Mode Write-Time Associative Tag Enrichment:
     * Generates 3-5 intuitive everyday scene/synonym tags once at write time so
     * future indirect queries hit immediately via 0-token local search.
     */
    async enrichMemoryTags(record, now = Date.now()) {
        if (this.store.getEngineMode() !== 'smart' || !this.llmAdapter)
            return [];
        const snippet = `${record.title}\n${record.content}`.slice(0, 260);
        const raw = await this.invokeBoundedSmartJson('Generate 3 to 5 concise everyday scene/synonym tags (same language as the note) that help find this memory later when asked indirectly (e.g. seafood allergy -> ["饮食禁忌","日料","餐厅","食物"]). Return strict JSON string array only.', snippet, now, 'enrich');
        if (!raw)
            return [];
        try {
            const match = raw.match(/\[[\s\S]*?\]/);
            if (!match)
                return [];
            const parsed = JSON.parse(match[0]);
            if (!Array.isArray(parsed))
                return [];
            const clean = parsed
                .filter((t) => typeof t === 'string')
                .map(t => t.trim())
                .filter(t => t.length >= 2 && t.length <= 14)
                .slice(0, 5);
            if (clean.length === 0)
                return [];
            this.store.appendTags(record.id, clean);
            return clean;
        }
        catch {
            return [];
        }
    }
    /**
     * 6. Smart-Mode Session Wrap-Up Summary Polish:
     * Called ONLY on session idle flush or pre-compaction wrap-up when engineMode === 'smart'.
     * Produces 1 crisp "topic + conclusion" sentence within strict token/privacy/cooldown guardrails,
     * silently returning null so callers keep the zero-token local summary on any failure.
     */
    async polishSessionSummary(params, now = Date.now()) {
        if (this.store.getEngineMode() !== 'smart' || !this.llmAdapter)
            return null;
        const isEn = params.lang === 'en';
        const parts = [];
        if (params.factTitles && params.factTitles.length > 0) {
            parts.push(`Key points: ${params.factTitles.slice(0, 4).join('; ')}`);
        }
        if (params.currentSummary) {
            parts.push(`Draft: ${params.currentSummary}`);
        }
        const cleanUser = cleanSessionSummaryText(params.userText).slice(0, 220);
        if (cleanUser)
            parts.push(`User: ${cleanUser}`);
        const cleanAssistant = params.assistantText
            ? cleanSessionSummaryText(params.assistantText).slice(0, 220)
            : '';
        if (cleanAssistant)
            parts.push(`Assistant: ${cleanAssistant}`);
        if (parts.length === 0)
            return null;
        const sysPrompt = isEn
            ? 'Summarize this coding/chat session into ONE crisp sentence (<= 14 words) covering topic + outcome. No greetings, no markdown, no process narration. Return strict JSON: {"summary":"..."}'
            : '请用一句话（不超过35个汉字）总结本次对话的「主题+结论」，不要寒暄、不要Markdown、不要过程描述。仅返回严格JSON：{"summary":"..."}';
        const raw = await this.invokeBoundedSmartJson(sysPrompt, parts.join('\n'), now, 'distill');
        if (!raw)
            return null;
        try {
            const match = raw.match(/\{[\s\S]*\}/);
            if (!match)
                return null;
            const parsed = JSON.parse(match[0]);
            if (typeof parsed['summary'] !== 'string')
                return null;
            const cleaned = cleanSessionSummaryText(parsed['summary']);
            if (isNoiseSessionSummary(cleaned))
                return null;
            return cleaned.length <= 64 ? cleaned : `${cleaned.slice(0, 61)}…`;
        }
        catch {
            return null;
        }
    }
}
//# sourceMappingURL=intelligence.js.map