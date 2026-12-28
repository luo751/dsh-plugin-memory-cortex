import { readProjectAgentsEntries, sanitizeControlAndBidi } from './antibody.js';
import { computeDuplicateSimilarity } from './metabolism.js';
import { detectSoulSignals } from './soul.js';
const TRIVIAL_UTTERANCE_RE = /^(?:好的|好|谢谢|多谢|收到|明白了|知道了|可以|行|继续|ok|okay|thanks|thank you|got it|sure|yes|no|lgtm|continue)[!！。.\s]*$/i;
const CORE_IDENTITY_RE = /(?:(?:请?以后)?(?:请)?(?:叫我|称呼我(?:为)?)|我的名字(?:是|叫)|(?:以后)?我叫(?!什么|啥)|我对[^\n。！？!?]{1,16}过敏|我的忌口(?:是)?|call me\s+|address me as\s+|my name is\s+|i(?:'m| am) allergic to\s+)[^\n。！？!?]{1,140}/i;
const FORGET_ZH_MEMORY_VERB_RE = /(?:忘掉|忘记|别再记(?:着|得)?|不要再记(?:着|得)?|以后别再提|别再提)(?:关于|有关)?\s*[「『"“']?([^，。！？!?\n」』"”']{2,40}?)[」』"”']?(?:的?记忆|的?记录|的?信息|的?事情?|这件事|这个|了吧|了|吧)?(?:[，。！？!?\s]|$)/i;
const FORGET_ZH_DELETE_EXPLICIT_RE = /(?:(?:从记忆[里中]|把记忆[里中](?:关于|有关)?)\s*(?:删除|删掉|移除|清除)(?:关于|有关)?\s*[「『"“']?([^，。！？!?\n」』"”']{2,40}?)[」』"”']?(?:的?记忆|的?记录|了吧|了|吧)?|(?:删除|删掉|移除|清除)(?:关于|有关)?\s*[「『"“']?([^，。！？!?\n」』"”']{2,40}?)[」』"”']?(?:的?记忆|的?记录|这条备忘|这条规矩|这条规则|这条经验))(?:[，。！？!?\s]|$)/i;
const FORGET_EN_RE = /(?:forget(?:\s+about)?|delete\s+(?:the\s+)?memor(?:y|ies)\s+(?:about|of)|remove\s+(?:the\s+)?memor(?:y|ies)\s+(?:about|of)|stop\s+remembering|don'?t\s+remember)\s+["']?([^,.!?\n"']{2,50}?)(?:\s+anymore|\s+from\s+memory)?(?:[,.!?]|$)/i;
const GENERIC_FORGET_TARGETS = new Set([
    '全部',
    '所有',
    '一切',
    '所有记忆',
    '全部记忆',
    '所有记录',
    '所有烦恼',
    '烦恼',
    '记忆',
    '记录',
    '信息',
    '事情',
    '这个',
    '这件事',
    'all',
    'everything',
    'all memories',
    'memories',
    'memory',
    'anything',
    'it',
    'that',
    'this',
]);
const ASSISTANT_PROCESS_OPEN_RE = /^(?:(?:好的|好|行|收到|明白|没问题)[，,。！!：:\s]*)?(?:我(?:先|来|这就|马上)?(?:看一下|看看|查一下|查查|排查一下|检查一下|定位一下|读一下|翻一下|搜一下|核对一下|分析一下)|先(?:定位|看|查|检查|排查|分析|确认|翻看|读一下)|让我(?:先)?(?:看|查|检查|定位|分析)|正在(?:检查|排查|定位|查看|分析|读取)|接下来(?:我)?(?:会|先|来)?(?:看|查|检查|定位|排查)|let me (?:check|inspect|look|read|trace|search|verify|investigate)|i(?:'ll| will) (?:check|inspect|look|read|trace|search|first)|checking |looking into |inspecting )/i;
const ASSISTANT_MID_FRAGMENT_RE = /^(?:(?:如果|要是|假如|倘若|若是|万一|除非|否则|不然|还可以|你(?:可以|先|试试|不妨|直接)|请先|试试|下一步|接下来|说明|意思是|也就是说|看来|大概|应该|可能是|if |otherwise|you can |try |next,|that means |looks like )|[^。！？!?，,]{1,12}的话[，,])/i;
/** Strip internal thinking tags, fenced code, and raw Markdown formatting from session summaries. */
export function cleanSessionSummaryText(raw) {
    return raw
        .replace(/<(?:thinking|think|thought|system-reminder)\b[^>]*>[\s\S]*?<\/(?:thinking|think|thought|system-reminder)>/gi, ' ')
        .replace(/<(?:thinking|think|thought|system-reminder)\b[^>]*>[\s\S]*$/gi, ' ')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/^\s*#{1,6}\s+/gm, '')
        .replace(/^\s*>\s*/gm, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/(\*\*|__)([^*_]+)\1/g, '$2')
        .replace(/^\*+\s*/g, '')
        .replace(/\s*\*+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}
/** Detect low-signal, thinking-leak, or AI process-narration snippets unfit for session summaries. */
export function isNoiseSessionSummary(cleaned) {
    if (!cleaned || cleaned.length < 6)
        return true;
    if (TRIVIAL_UTTERANCE_RE.test(cleaned))
        return true;
    if (ASSISTANT_PROCESS_OPEN_RE.test(cleaned))
        return true;
    if (ASSISTANT_MID_FRAGMENT_RE.test(cleaned))
        return true;
    if (/^<\s*\/?\s*(?:thinking|think|thought|system-reminder)\b/i.test(cleaned))
        return true;
    return false;
}
/**
 * Synthesize a clean 1-line session summary from structured memories extracted during the session.
 * Prefers high-signal categories (pitfall, decision, todo, rule) over raw conversational snippets.
 */
export function buildFactBasedSessionSummary(records, fallback) {
    const priority = {
        pitfall: 6,
        decision: 5,
        todo: 4,
        rule: 3,
        preference: 2,
        experience: 1,
        fact: 1,
    };
    const ranked = [...records]
        .filter(r => !(r.tags ?? []).includes('soul-highlight'))
        .map(r => ({
        title: cleanSessionSummaryText(r.title),
        rank: priority[r.category] ?? 0,
    }))
        .filter(item => item.title.length >= 4 && !isNoiseSessionSummary(item.title))
        .sort((a, b) => b.rank - a.rank);
    const picked = [];
    const seen = new Set();
    for (const item of ranked) {
        const key = item.title.toLowerCase();
        if (seen.has(key))
            continue;
        seen.add(key);
        picked.push(item.title);
        if (picked.length >= 2)
            break;
    }
    if (picked.length === 0) {
        return fallback ?? null;
    }
    const isAsciiOnly = picked.every(p => /^[\x00-\x7F]+$/.test(p));
    const joined = picked.join(isAsciiOnly ? '; ' : '；');
    return joined.length <= 64 ? joined : `${joined.slice(0, 61)}…`;
}
/** Build a concise one-line session summary locally (zero LLM tokens). */
export function buildLocalSessionSummary(userText, assistantText) {
    const stripBlocks = (raw) => raw
        .replace(/<(?:thinking|think|thought|system-reminder)\b[^>]*>[\s\S]*?<\/(?:thinking|think|thought|system-reminder)>/gi, '\n')
        .replace(/<(?:thinking|think|thought|system-reminder)\b[^>]*>[\s\S]*$/gi, '\n')
        .replace(/```[\s\S]*?```/g, '\n');
    const pickFirstUserLine = (raw) => {
        const lines = stripBlocks(raw).split(/[\r\n]+/);
        for (const line of lines) {
            const cleaned = cleanSessionSummaryText(line);
            if (!isNoiseSessionSummary(cleaned)) {
                return cleaned;
            }
        }
        return '';
    };
    let candidate = pickFirstUserLine(userText);
    if (!candidate && assistantText) {
        const cleanedAssistant = cleanSessionSummaryText(assistantText);
        const sentences = cleanedAssistant.split(/[。！？!?；;\r\n]+/);
        for (const sent of sentences) {
            const trimmed = sent.trim();
            if (!isNoiseSessionSummary(trimmed)) {
                candidate = trimmed;
                break;
            }
        }
    }
    if (!candidate || isNoiseSessionSummary(candidate)) {
        return null;
    }
    return candidate.length <= 64 ? candidate : `${candidate.slice(0, 61)}…`;
}
/** Extract a specific forget target from natural ZH/EN forget commands, rejecting overly generic words. */
export function extractForgetQuery(userText) {
    const clean = userText.trim();
    if (clean.length < 4)
        return null;
    const memVerbMatch = clean.match(FORGET_ZH_MEMORY_VERB_RE);
    const delExplicitMatch = !memVerbMatch ? clean.match(FORGET_ZH_DELETE_EXPLICIT_RE) : null;
    const enMatch = !memVerbMatch && !delExplicitMatch ? clean.match(FORGET_EN_RE) : null;
    const rawTarget = (memVerbMatch?.[1] ??
        delExplicitMatch?.[1] ??
        delExplicitMatch?.[2] ??
        enMatch?.[1] ??
        '').trim();
    if (!rawTarget)
        return null;
    const normalized = rawTarget
        .replace(/(?:的记忆|的记录|的信息|记忆|记录|信息)$/i, '')
        .replace(/[的了吧啊呀]+$/i, '')
        .replace(/^[「『"“'\s]+|[」』"”'\s]+$/g, '')
        .trim();
    if (normalized.length < 2)
        return null;
    if (GENERIC_FORGET_TARGETS.has(normalized.toLowerCase()))
        return null;
    if (/^(?:全部|所有|一切)/.test(normalized) && normalized.length <= 4)
        return null;
    return normalized;
}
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
    {
        regex: /(?:我(?:的)?主力(?:机|机器|电脑|系统)|我的电脑是|我平时(?:主要)?用|我(?:现在|目前)?(?:主要)?(?:写|用|在做)|后端统一(?:用|写)|前端统一(?:用|写)|项目统一(?:用|使用)|my\s+main\s+(?:machine|os|setup)\s+is|i\s+(?:usually|mainly)\s+use)\s*[:：]?\s*([^\n。！？!?]{2,160})/i,
        tier: 'L2',
        category: 'fact',
        scope: 'global',
        confidence: 0.82,
        tag: 'user-fact',
        useFullMatch: true,
        minChars: 6,
    },
];
const STRONG_DECLARATIVE_PREFIX_RE = /^(?:请?记住|以后都|永远不要|严禁|必须遵守|硬性规定|最终决定|架构选型|技术选型|决定采用|已迁移至|踩坑|根因是|排查发现|避坑|教训|待办|下一步需要|后续要|我习惯|我的偏好|默认请用)[:：,\s]/i;
const ZH_CHOICE_QUESTION_RE = /(?:一般用|通常用|选|用|是)[^，。！!]{1,20}还是[^，。！!]{1,24}$/;
const ZH_FINAL_INTERROGATIVE_RE = /(?:是什么|叫什么|是谁|在哪(?:里|儿)?|怎么办|为什么|为啥|怎么用|哪个更好|哪种更好)$/;
const ZH_QUESTION_RE = /^(?:怎么|如何|为什么|为啥|请问|能不能|可不可以|是不是|有没有|什么|哪个|哪种)|(?:一般用|通常用|是不是|能不能|可不可以|有没有|什么(?:更好|区别|原因|方案|意思|时候))/;
const EN_QUESTION_RE = /^(?:what|how|why|which|where|when|who|should|could|would|can|is|are|do|does|did)\b/i;
const EN_CHOICE_QUESTION_RE = /\bwhich\s+is\s+better\b/i;
/** Detect Chinese/English interrogative or choice questions so they are never distilled as rules or facts. */
export function isQuestionClause(text) {
    const clean = text.trim();
    if (!clean)
        return false;
    if (clean.endsWith('?') || clean.endsWith('？'))
        return true;
    const body = clean.replace(/[。！!]+$/, '').trim();
    if (/(?:吗|呢|么)$/.test(body))
        return true;
    if (ZH_CHOICE_QUESTION_RE.test(body))
        return true;
    if (ZH_FINAL_INTERROGATIVE_RE.test(body))
        return true;
    if (EN_CHOICE_QUESTION_RE.test(body))
        return true;
    if (STRONG_DECLARATIVE_PREFIX_RE.test(clean))
        return false;
    if (ZH_QUESTION_RE.test(body))
        return true;
    if (EN_QUESTION_RE.test(body))
        return true;
    return false;
}
function splitSentencesWithPunctuation(text) {
    return (text.match(/[^。！？!?\r\n]+[。！？!?]?/g) ?? [])
        .map(s => s.trim())
        .filter(Boolean);
}
const LLM_DISTILL_SYSTEM_PROMPT = `You are a concise long-term memory distiller for an AI coding agent.
Extract ONLY high-signal, reusable facts (hard rules, architectural decisions, bug root-cause pitfalls, persistent user preferences, or unfinished cross-session todos).
Place core user identity, preferred form of address, and critical dietary/safety constraints in tier "L0" with scope "global".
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
function formatCalendarDate(ts) {
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}
const ZH_REL_DATE_OFFSETS = [
    ['大后天', 3],
    ['后天', 2],
    ['明天', 1],
    ['明日', 1],
    ['今天', 0],
    ['今日', 0],
    ['昨天', -1],
    ['昨日', -1],
    ['前天', -2],
];
const EN_REL_DATE_OFFSETS = [
    ['tomorrow', 1],
    ['yesterday', -1],
    ['today', 0],
];
/**
 * AutoDream relative-date anchoring: idempotently annotate relative date expressions
 * ("明天" / "昨天" / "tomorrow" / "yesterday") with their absolute calendar date (YYYY-MM-DD)
 * so memories recalled days later never suffer temporal hallucinations.
 */
export function anchorRelativeDates(text, now = Date.now()) {
    if (!text || text.length < 2)
        return text;
    const DAY_MS = 86_400_000;
    // Preserve fenced code blocks untouched
    const segments = text.split(/(```[\s\S]*?```)/g);
    for (let idx = 0; idx < segments.length; idx += 1) {
        if (idx % 2 === 1)
            continue;
        let seg = segments[idx];
        for (const [word, offsetDays] of ZH_REL_DATE_OFFSETS) {
            if (!seg.includes(word))
                continue;
            const iso = formatCalendarDate(now + offsetDays * DAY_MS);
            // Skip if already followed by a parenthesized date like 明天（2026-12-30）
            const re = new RegExp(`${word}(?!\\s*[（(]\\s*20\\d{2}-\\d{2}-\\d{2})`, 'g');
            seg = seg.replace(re, `${word}（${iso}）`);
        }
        for (const [word, offsetDays] of EN_REL_DATE_OFFSETS) {
            const re = new RegExp(`\\b(${word})\\b(?!\\s*[（(]\\s*20\\d{2}-\\d{2}-\\d{2})`, 'gi');
            if (!re.test(seg))
                continue;
            re.lastIndex = 0;
            const iso = formatCalendarDate(now + offsetDays * DAY_MS);
            seg = seg.replace(re, `$1 (${iso})`);
        }
        segments[idx] = seg;
    }
    return segments.join('');
}
const PROSPECTIVE_ZH_RE = /(?:下次|下回|以后|回头|等下一次)(?:改|修改|碰|动|编辑|发布|发版|部署|打开|处理|遇到|聊到|用到)([^，,。！？!?\n]{2,24}?)(?:时|的时候|前|之前|的话)?[，,\s]*(?:记得|提醒我|别忘了|千万别忘|顺手|要)([^。！？!?\n]{4,90})/;
const PROSPECTIVE_EN_RE = /(?:next time|whenever)\s+(?:i|we)\s+(?:edit|touch|modify|deploy|publish|work on|open|change|update)\s+([^,.\n]{2,28}?)[,\s]+(?:remind me to|remember to|don't forget to)\s+([^.!?\n]{4,90})/i;
/**
 * Extract a condition-triggered prospective intention (PRO-MEMORY) from natural ZH/EN phrasing.
 * Example: "下次改 auth 模块时记得轮换密钥" -> { keywords: ["auth 模块", "auth"], actionText: "轮换密钥" }
 */
export function extractProspectiveTrigger(userText) {
    const clean = userText.trim();
    if (clean.length < 10 || isQuestionClause(clean))
        return null;
    const zhMatch = clean.match(PROSPECTIVE_ZH_RE);
    const enMatch = !zhMatch ? clean.match(PROSPECTIVE_EN_RE) : null;
    const rawCue = (zhMatch?.[1] ?? enMatch?.[1] ?? '').trim();
    const rawAction = (zhMatch?.[2] ?? enMatch?.[2] ?? '').trim();
    if (rawCue.length < 2 || rawAction.length < 4)
        return null;
    const cueCleaned = rawCue.replace(/^(?:这个|那个|一下|the\s+|my\s+)/i, '').trim();
    if (cueCleaned.length < 2)
        return null;
    const keywords = new Set([cueCleaned]);
    for (const part of cueCleaned.split(/[\s/\\,，、]+/)) {
        const p = part.trim();
        if (p.length >= 2)
            keywords.add(p);
    }
    const zhNoSuffix = cueCleaned.replace(/(?:模块|文件|目录|代码|功能|接口|脚本|项目)$/, '').trim();
    if (zhNoSuffix.length >= 2)
        keywords.add(zhNoSuffix);
    const titleRaw = zhMatch
        ? `下次涉及「${cueCleaned}」时：${rawAction}`
        : `Next time touching "${cueCleaned}": ${rawAction}`;
    const title = titleRaw.length <= 44 ? titleRaw : `${titleRaw.slice(0, 41)}…`;
    return {
        triggerKeywords: [...keywords].slice(0, 5),
        actionText: rawAction,
        title,
    };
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
const EXPLICIT_IMMEDIATE_SIGNAL_RE = /(?:请记住|帮我记住|记下来|记住|以后都|以后统一|永远|必须|严禁|禁止|千万不要|不要再|忘掉|别再提|remember|always\s+use|never\s+use|must\s+use|do\s+not\s+use|forget\s+about)/i;
const DEFERRED_IDLE_FLUSH_MS = 120_000;
const DEAD_END_SIGNAL_RE = /(?:走不通|行不通|此路不通|放弃这个方案|放弃了|改回|回滚|不采用|试过不行|dead\s+end|didn't\s+work|abandoned|revert(?:ed)?\s+back|rolled\s+back)/i;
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
    privacy;
    activeTasks = new Set();
    disposed = false;
    deferredTurns = new Map();
    constructor(config, store, llmAdapter, intelligence, privacy) {
        this.config = config;
        this.store = store;
        this.llmAdapter = llmAdapter;
        this.intelligence = intelligence;
        this.privacy = privacy;
    }
    get pendingCount() {
        return this.activeTasks.size;
    }
    markDisposed() {
        this.disposed = true;
        for (const entry of this.deferredTurns.values()) {
            if (entry.timer)
                clearTimeout(entry.timer);
        }
        this.deferredTurns.clear();
    }
    /** Flush buffered short-session turns for a single session. */
    async flushDeferredSession(sessionId) {
        const entry = this.deferredTurns.get(sessionId);
        if (!entry)
            return;
        if (entry.timer)
            clearTimeout(entry.timer);
        this.deferredTurns.delete(sessionId);
        if (this.store.isClosed)
            return;
        const merged = {
            ...entry.lastPayload,
            userText: entry.userText.join('\n'),
            assistantText: entry.assistantText.join('\n'),
            deferPersistence: false,
            forcePersistence: true,
            _mergedTurns: entry.count,
            _bufferedHighlights: entry.soulHighlights,
        };
        try {
            await this.distillTurn(merged);
            const soulId = this.store.getSession(sessionId)?.personaOverride ?? this.store.getActivePersona();
            const sp = this.store.getSoulProfile(soulId);
            if (sp.enabled && sp.pendingTurns >= 6) {
                this.store.crystallizeSoul(soulId);
            }
        }
        catch {
            // Never throw on idle/shutdown flush
        }
    }
    /** Flush all buffered short-session turns (called on drain / dispose). */
    async flushDeferredSessions() {
        if (this.deferredTurns.size === 0)
            return;
        const ids = [...this.deferredTurns.keys()];
        for (const id of ids) {
            await this.flushDeferredSession(id);
        }
    }
    /** Wait for all in-flight background distillation jobs to settle. */
    async drain() {
        await this.flushDeferredSessions();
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
        const extPayload = payload;
        let mergedTurns = extPayload._mergedTurns ?? 1;
        let bufferedHighlights = [...(extPayload._bufferedHighlights ?? [])];
        const buildHighlightContext = (u, a) => {
            const sig = detectSoulSignals(u);
            if (!sig.highlightSnippet)
                return null;
            const aFirst = a
                .split(/[。！？!?\r\n]/)
                .map(s => s.trim())
                .find(s => s.length >= 6);
            const ctx = aFirst ? `${sanitizeControlAndBidi(aFirst).slice(0, 48)} — ` : '';
            return `${ctx}${sanitizeControlAndBidi(sig.highlightSnippet)}`.slice(0, 140);
        };
        if (payload.deferPersistence && payload.sessionId && !payload.forcePersistence) {
            const sid = payload.sessionId;
            const hasImmediateSignal = this.extractCoreIdentityCandidates(userText).length > 0 ||
                Boolean(extractProspectiveTrigger(userText)) ||
                EXPLICIT_IMMEDIATE_SIGNAL_RE.test(userText) ||
                Boolean(extractForgetQuery(userText)) ||
                Boolean(payload.toolSteps?.some(s => s.isError));
            if (hasImmediateSignal) {
                const existing = this.deferredTurns.get(sid);
                if (existing) {
                    if (existing.timer)
                        clearTimeout(existing.timer);
                    this.deferredTurns.delete(sid);
                    mergedTurns = existing.count + 1;
                    bufferedHighlights = [...existing.soulHighlights];
                    payload = {
                        ...payload,
                        userText: [...existing.userText, userText].filter(Boolean).join('\n'),
                        assistantText: [...existing.assistantText, assistantText].filter(Boolean).join('\n'),
                    };
                }
            }
            else {
                const current = this.deferredTurns.get(sid) ?? {
                    count: 0,
                    userText: [],
                    assistantText: [],
                    soulHighlights: [],
                    lastPayload: payload,
                    timer: null,
                };
                current.count += 1;
                current.lastPayload = payload;
                if (userText)
                    current.userText.push(userText);
                if (assistantText)
                    current.assistantText.push(assistantText);
                const hl = buildHighlightContext(userText, assistantText);
                if (hl)
                    current.soulHighlights.push(hl);
                if (current.timer)
                    clearTimeout(current.timer);
                const compactSummary = buildLocalSessionSummary(userText, assistantText);
                if (compactSummary)
                    this.store.updateSessionSummary(sid, compactSummary, payload.workspaceId);
                if (current.count < 3) {
                    current.timer = setTimeout(() => {
                        void this.flushDeferredSession(sid);
                    }, DEFERRED_IDLE_FLUSH_MS);
                    current.timer.unref?.();
                    this.deferredTurns.set(sid, current);
                    return { skipped: true, reason: 'deferred-turn-aggregation', persisted: [] };
                }
                this.deferredTurns.delete(sid);
                mergedTurns = current.count;
                bufferedHighlights = [...current.soulHighlights];
                payload = {
                    ...payload,
                    userText: current.userText.join('\n'),
                    assistantText: current.assistantText.join('\n'),
                };
            }
        }
        // Record abandoned / ruled-out approaches for post-compaction Dead-Ends Working Frame
        if (payload.sessionId && DEAD_END_SIGNAL_RE.test(userText)) {
            const deadLine = splitSentencesWithPunctuation(userText).find(s => DEAD_END_SIGNAL_RE.test(s)) ?? userText;
            this.store.recordSessionDeadEnd(payload.sessionId, payload.workspaceId, deadLine);
        }
        // Always observe user style/habit feedback signals first (even on short complaints like "太长了，说重点")
        if (this.intelligence && userText.length >= 3) {
            this.intelligence.observeUserHabits(userText, payload.profile, payload.workspaceId);
        }
        // Check for explicit natural-language forget command BEFORE minTurnChars or saving
        const effectiveConfig = (payload.sessionId ? this.store.getSession(payload.sessionId)?.personaOverride : null) ??
            this.store.getActivePersona();
        if (userText.length >= 4) {
            const forgetTarget = extractForgetQuery(userText);
            if (forgetTarget) {
                const hits = await this.store.search({
                    query: forgetTarget,
                    workspaceId: payload.workspaceId,
                    profile: payload.profile,
                    personaId: effectiveConfig,
                    sessionId: payload.sessionId ?? null,
                    scope: 'all',
                    limit: 5,
                    recordHits: false,
                });
                const lowerTarget = forgetTarget.toLowerCase();
                const toTrash = hits
                    .filter(h => {
                    if (h.score >= 0.08)
                        return true;
                    const hay = `${h.record.title}\n${h.record.content}\n${h.record.tags.join(' ')}`.toLowerCase();
                    return hay.includes(lowerTarget);
                })
                    .slice(0, 3);
                const forgottenIds = [];
                for (const h of toTrash) {
                    if (this.store.trashMemory(h.record.id, `Natural forget: ${forgetTarget}`)) {
                        forgottenIds.push(h.record.id);
                    }
                }
                if (forgottenIds.length > 0) {
                    this.store.logActivity({
                        kind: 'trashed',
                        title: forgetTarget,
                        detailZh: `自然遗忘「${forgetTarget}」：已移入回收站 ${forgottenIds.length} 条`,
                        detailEn: `Forgot "${forgetTarget}": moved ${forgottenIds.length} item(s) to Trash`,
                    });
                }
                return { skipped: false, reason: 'natural-forget', persisted: [], forgottenIds };
            }
        }
        // Record concise 1-line session summary for cross-session continuity (zero LLM tokens)
        let currentSessionSummary = null;
        if (payload.sessionId && this.store.getReferenceChatHistory() && !TRIVIAL_UTTERANCE_RE.test(userText)) {
            const sessionSummary = buildLocalSessionSummary(userText, assistantText);
            if (sessionSummary) {
                currentSessionSummary = sessionSummary;
                this.store.updateSessionSummary(payload.sessionId, sessionSummary, payload.workspaceId);
            }
        }
        const persisted = [];
        // Check for failure -> recovery Pitfall Vaccine trajectory
        const reviewMode = this.store.getReviewBeforeSave();
        // Track Soul growth signals silently (does NOT bump mutationVersion until milestone crystallization)
        const soulConfigId = (payload.sessionId ? this.store.getSession(payload.sessionId)?.personaOverride : null) ??
            this.store.getActivePersona();
        const soulBefore = this.store.getSoulProfile(soulConfigId);
        if (soulBefore.enabled) {
            const soulSignals = detectSoulSignals(userText);
            this.store.recordSoulInteraction(soulConfigId, {
                turns: mergedTurns,
                positiveSignals: soulSignals.positivePraise || bufferedHighlights.length > 0 ? Math.max(1, bufferedHighlights.length) : 0,
                lateNight: soulSignals.lateNight,
                relaxed: soulSignals.relaxed,
                technical: soulSignals.technical,
                correction: soulSignals.correction,
                humorHit: soulSignals.humorHit,
                concisePraise: soulSignals.positivePraise && /简短|直给|精准|concise|spot on/i.test(userText),
            });
            const highlightText = bufferedHighlights[0] ?? buildHighlightContext(userText, assistantText);
            if (highlightText && !reviewMode) {
                try {
                    const highlightRes = await this.store.upsertMemory({
                        tier: 'L2',
                        category: 'experience',
                        scope: 'workspace',
                        workspaceId: payload.workspaceId,
                        projectKey: payload.projectKey ?? null,
                        profile: payload.profile,
                        personaId: soulConfigId,
                        title: soulSignals.humorHit ? '轻松接梗瞬间' : '默契高光瞬间',
                        content: highlightText,
                        summary: highlightText,
                        tags: ['soul-highlight'],
                        confidence: 0.85,
                        importance: 1.0,
                        sourceSessionId: payload.sessionId ?? null,
                        sourceKind: 'inferred',
                        confirmed: false,
                        lastValidatedAt: null,
                    });
                    persisted.push(highlightRes);
                }
                catch {
                    // ignore privacy rejection
                }
            }
        }
        if (this.intelligence) {
            const pitfall = await this.intelligence.extractPitfallVaccine(payload);
            if (pitfall && !this.disposed && !this.store.isClosed) {
                try {
                    const pitfallInput = {
                        tier: 'L2',
                        category: 'pitfall',
                        scope: 'workspace',
                        workspaceId: payload.workspaceId,
                        projectKey: payload.projectKey ?? null,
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
                    if (this.store.isTombstoned({
                        profile: payload.profile,
                        scope: 'workspace',
                        workspaceId: payload.workspaceId,
                        projectKey: payload.projectKey ?? null,
                        title: pitfallInput.title,
                        content: pitfallInput.content,
                    })) {
                        // Respect anti-relearning tombstone
                    }
                    else if (reviewMode) {
                        this.store.addPendingReview(pitfallInput);
                    }
                    else {
                        const pitfallRes = await this.store.upsertMemory(pitfallInput);
                        persisted.push(pitfallRes);
                        if (soulBefore.enabled) {
                            this.store.recordSoulInteraction(soulConfigId, { jointPitfallFixes: 1 });
                        }
                    }
                }
                catch {
                    // Ignore privacy rejection or shutdown
                }
            }
        }
        const maybeCrystallizeSoul = () => {
            if (!soulBefore.enabled || this.disposed || this.store.isClosed)
                return;
            const updatedSoul = this.store.getSoulProfile(soulConfigId);
            if (updatedSoul.pendingTurns >= 12) {
                this.store.crystallizeSoul(soulConfigId);
            }
        };
        const finalizeSessionSummary = async () => {
            if (!payload.sessionId || !this.store.getReferenceChatHistory() || this.disposed || this.store.isClosed) {
                return;
            }
            const factSummary = buildFactBasedSessionSummary(persisted.map(r => r.record), currentSessionSummary);
            if (factSummary && factSummary !== currentSessionSummary) {
                currentSessionSummary = factSummary;
                this.store.updateSessionSummary(payload.sessionId, factSummary, payload.workspaceId);
            }
            if ((payload.forcePersistence || mergedTurns >= 2) &&
                this.intelligence &&
                (mergedTurns >= 2 || userText.length >= 40 || persisted.length > 0)) {
                try {
                    const polished = await this.intelligence.polishSessionSummary({
                        userText,
                        assistantText,
                        factTitles: persisted
                            .filter(r => !r.record.tags.includes('soul-highlight'))
                            .map(r => r.record.title)
                            .slice(0, 4),
                        currentSummary: currentSessionSummary,
                        lang: this.store.getUiLanguage(),
                    });
                    if (polished && !this.disposed && !this.store.isClosed) {
                        this.store.updateSessionSummary(payload.sessionId, polished, payload.workspaceId);
                    }
                }
                catch {
                    // Silent fallback to local fact-based / cleaned summary
                }
            }
        };
        // Capture condition-triggered prospective reminders (PRO-MEMORY) immediately
        const prospective = extractProspectiveTrigger(userText);
        if (prospective && !this.disposed && !this.store.isClosed) {
            const anchoredAction = anchorRelativeDates(prospective.actionText);
            const prospInput = {
                tier: 'L2',
                category: 'todo',
                scope: 'workspace',
                workspaceId: payload.workspaceId,
                projectKey: payload.projectKey ?? null,
                profile: payload.profile,
                personaId: effectiveConfig,
                title: prospective.title,
                content: anchorRelativeDates(userText).slice(0, 300),
                summary: anchoredAction.length <= 120 ? anchoredAction : `${anchoredAction.slice(0, 117)}…`,
                tags: ['auto-distilled', 'prospective', ...prospective.triggerKeywords.slice(0, 3)],
                confidence: 0.9,
                importance: 1.25,
                sourceSessionId: payload.sessionId ?? null,
                sourceKind: 'user_confirmed',
                confirmed: true,
                lastValidatedAt: Date.now(),
                triggerCondition: {
                    keywords: [...prospective.triggerKeywords],
                    fired: false,
                },
            };
            try {
                if (reviewMode) {
                    this.store.addPendingReview(prospInput);
                }
                else {
                    const prospRes = await this.store.upsertMemory(prospInput);
                    persisted.push(prospRes);
                }
            }
            catch {
                // Ignore privacy/poisoning rejection
            }
        }
        const coreIdentityCandidates = this.extractCoreIdentityCandidates(userText);
        if (userText.length < this.config.minTurnChars &&
            assistantText.length < this.config.minTurnChars &&
            coreIdentityCandidates.length === 0) {
            maybeCrystallizeSoul();
            return { skipped: persisted.length === 0, reason: persisted.length === 0 ? 'below-min-length' : undefined, persisted };
        }
        if (TRIVIAL_UTTERANCE_RE.test(userText) && assistantText.length < 80) {
            maybeCrystallizeSoul();
            return { skipped: persisted.length === 0, reason: persisted.length === 0 ? 'trivial-utterance' : undefined, persisted };
        }
        const heuristicCandidates = this.extractHeuristicCandidates(userText);
        let candidates = [...coreIdentityCandidates];
        const seenKeys = new Set(coreIdentityCandidates.map(c => c.content.slice(0, 48).toLowerCase()));
        for (const hc of heuristicCandidates) {
            const k = hc.content.slice(0, 48).toLowerCase();
            if (!seenKeys.has(k)) {
                candidates.push(hc);
                seenKeys.add(k);
            }
        }
        const shouldUseSmartLlm = (this.store.getEngineMode() === 'smart' || this.config.useLlm) &&
            this.llmAdapter &&
            !signal?.aborted;
        if (shouldUseSmartLlm) {
            const llmCandidates = await this.extractLlmCandidates(payload, signal);
            if (llmCandidates.length > 0) {
                const merged = [...llmCandidates];
                for (const core of coreIdentityCandidates) {
                    const coreText = `${core.title}\n${core.content}`;
                    const alreadyCovered = llmCandidates.some(lc => computeDuplicateSimilarity(coreText, `${lc.title}\n${lc.content}`, null, null) >= 0.65);
                    if (!alreadyCovered) {
                        merged.unshift(core);
                    }
                }
                candidates = merged;
            }
        }
        if (candidates.length === 0) {
            await finalizeSessionSummary();
            maybeCrystallizeSoul();
            return { skipped: persisted.length === 0, reason: persisted.length === 0 ? 'no-high-signal-facts' : undefined, persisted };
        }
        const workspacePath = this.store
            .listWorkspaces()
            .find(w => w.workspaceId === payload.workspaceId)?.folderPath;
        const projectAgentsEntries = workspacePath ? readProjectAgentsEntries(workspacePath) : [];
        for (const cand of candidates) {
            if (cand.action === 'skip' || this.disposed || this.store.isClosed)
                continue;
            try {
                const targetScope = cand.scope;
                const targetWs = targetScope === 'workspace' ? payload.workspaceId : 'global';
                const targetPk = targetScope === 'workspace' && cand.category !== 'todo' ? (payload.projectKey ?? null) : null;
                if (this.store.isTombstoned({
                    profile: payload.profile,
                    scope: targetScope,
                    workspaceId: targetWs,
                    projectKey: targetPk,
                    title: cand.title,
                    content: cand.content,
                })) {
                    continue;
                }
                if (projectAgentsEntries.length > 0 &&
                    targetScope === 'workspace' &&
                    (cand.category === 'rule' || cand.category === 'decision')) {
                    const candText = `${cand.title} ${cand.content}`;
                    const coveredByDoc = projectAgentsEntries.some(docLine => computeDuplicateSimilarity(candText, docLine, null, null) >= 0.75);
                    if (coveredByDoc)
                        continue;
                }
                const anchoredTitle = anchorRelativeDates(cand.title);
                const anchoredContent = anchorRelativeDates(cand.content);
                const anchoredSummary = anchorRelativeDates(cand.summary);
                const ttlDays = cand.tier === 'L0' ? null : inferTtlDays(`${cand.title}\n${cand.content}`, cand.category);
                const candInput = {
                    tier: cand.tier,
                    category: cand.category,
                    scope: targetScope,
                    workspaceId: targetWs,
                    projectKey: targetPk,
                    profile: payload.profile,
                    personaId: effectiveConfig,
                    topicKey: cand.topicKey ?? null,
                    title: anchoredTitle,
                    content: anchoredContent,
                    summary: anchoredSummary,
                    tags: cand.tags,
                    confidence: cand.confidence,
                    ttlDays,
                    changeReason: cand.reason ?? 'Async turn distillation',
                    sourceSessionId: payload.sessionId ?? null,
                    sourceKind: 'inferred',
                    confirmed: false,
                    lastValidatedAt: null,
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
        await finalizeSessionSummary();
        maybeCrystallizeSoul();
        return { skipped: persisted.length === 0, persisted };
    }
    extractCoreIdentityCandidates(userText) {
        const clean = userText.trim();
        if (clean.length < 4)
            return [];
        const sentences = splitSentencesWithPunctuation(clean);
        for (const sentence of sentences) {
            if (isQuestionClause(sentence))
                continue;
            const match = sentence.match(CORE_IDENTITY_RE);
            if (!match)
                continue;
            const extracted = match[0].trim().replace(/[，。！？!?\s]+$/, '');
            if (extracted.length < 4 || isQuestionClause(extracted))
                continue;
            return [
                {
                    action: 'add',
                    tier: 'L0',
                    category: 'rule',
                    scope: 'global',
                    topicKey: null,
                    title: deriveTitle('rule', extracted),
                    content: extracted,
                    summary: extracted.length <= 120 ? extracted : `${extracted.slice(0, 117)}…`,
                    tags: ['auto-distilled', 'user-profile'],
                    confidence: 0.95,
                    reason: 'Core identity auto-pinned',
                },
            ];
        }
        return [];
    }
    extractHeuristicCandidates(userText) {
        const sentences = splitSentencesWithPunctuation(userText);
        const candidates = [];
        const seenSnippets = new Set();
        for (const sentence of sentences) {
            if (isQuestionClause(sentence))
                continue;
            for (const rule of HEURISTIC_RULES) {
                const match = sentence.match(rule.regex);
                if (!match)
                    continue;
                const rawExtracted = rule.useFullMatch ? match[0] : (match[1] ?? match[0]);
                const extracted = rawExtracted.trim().replace(/^[:：,，\s]+/, '').replace(/[。！!\s]+$/, '');
                const minChars = rule.minChars ?? 8;
                if (extracted.length < minChars || isQuestionClause(extracted))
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
            if (candidates.length >= 4)
                break;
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
            let safePrompt = prompt;
            if (this.privacy) {
                const san = this.privacy.sanitizeForEgress(prompt);
                if (this.privacy.getPolicy().mode === 'reject' && san.totalRedactions > 0) {
                    return [];
                }
                safePrompt = san.text;
            }
            const raw = this.intelligence
                ? await this.intelligence.invokeBoundedSmartJson(sysPrompt, safePrompt, Date.now(), 'distill')
                : await this.llmAdapter.completeJson(sysPrompt, safePrompt, signal, 200);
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