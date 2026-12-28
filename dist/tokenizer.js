import { createHash } from 'node:crypto';
/** High-frequency Chinese functional stopwords excluded from single-char query expansion. */
const CJK_STOP_CHARS = new Set([
    '的', '了', '在', '是', '我', '有', '和', '就', '不', '人', '都', '一', '个', '上', '也', '很',
    '到', '说', '要', '去', '你', '会', '着', '没', '看', '好', '自', '这', '那', '中', '为', '与',
    '及', '对', '把', '被', '让', '给', '从', '向', '用', '而', '或', '并', '且', '但', '如', '若',
    '么', '吗', '呢', '吧', '啊', '呀', '哦', '嗯', '请', '帮', '将', '之', '哪', '啥', '谁', '嘛',
    '啦', '呗', '哈', '里', '儿',
]);
/**
 * Colloquial Chinese question shells and high-frequency functional phrases
 * stripped when isolating high-information content terms.
 * Ordered longest-first for greedy matching.
 */
const CJK_COLLOQUIAL_STOP_PHRASES = [
    // 4-char shells
    '帮我看看', '帮我查查', '帮我找找', '帮我看下', '帮我查下', '请问一下', '问你一下',
    '知不知道', '记不记得', '怎么回事', '什么意思', '什么地方', '什么时候', '为什么会',
    '到底怎么', '最后怎么', '后来怎么', '改到哪里', '改到哪儿', '放到哪里', '放到哪儿',
    // 3-char shells
    '请问下', '问一下', '看一下', '查一下', '找一下', '是什么', '是多少', '在哪里', '在哪儿',
    '去哪里', '去哪儿', '到哪里', '到哪儿', '为什么', '怎么样', '有没有', '是不是', '能不能',
    '要不要', '还记得', '记得吗', '知道吗', '哪去了', '改成了', '变成了', '换成了', '移到了',
    // 2-char functional & colloquial phrases
    '请问', '帮我', '看看', '看下', '查查', '查下', '找找', '问下', '之前', '以前', '先前',
    '刚才', '刚刚', '上次', '上回', '那个', '这个', '哪个', '哪些', '这些', '那些', '什么',
    '哪里', '哪儿', '哪边', '怎么', '如何', '为何', '后来', '然后', '到底', '究竟', '曾经',
    '已经', '本来', '原本', '原来', '改到', '改成', '改为', '变成', '变为', '换成', '移到',
    '去了', '来了', '多少', '几个', '一下', '关于', '以及', '还有', '或者', '还是', '但是',
    '不过',
];
const CJK_COLLOQUIAL_STOP_RE = new RegExp(CJK_COLLOQUIAL_STOP_PHRASES.join('|'), 'g');
/** Pure modal / structural particles safely trimmed from content segment boundaries. */
const CJK_EDGE_PARTICLE_START_RE = /^[的了呢吗吧啊呀哦嗯啦嘛呗]+/;
const CJK_EDGE_PARTICLE_END_RE = /[的了呢吗吧啊呀哦嗯啦嘛呗]+$/;
/** High-frequency functional bigrams that must never carry lexical recall on their own. */
const CJK_STOP_BIGRAMS = new Set([
    ...CJK_COLLOQUIAL_STOP_PHRASES.filter(p => Array.from(p).length === 2),
    '是的', '的是', '了吗', '了呢', '的吗', '的呢', '我在', '你在', '他在', '我们', '你们', '他们',
    '咱们', '可以', '不能', '没有', '不是', '就是', '还是', '或者', '但是', '不过', '所以', '因为',
    '如果', '要是', '正在', '一直', '总是', '好像', '大概', '可能', '应该', '非常', '特别', '比较',
    '有点', '一点', '一些', '这里', '那里', '这儿', '那儿', '这边', '那边', '这么', '那么', '这样',
    '那样', '需要', '必须', '一般', '多久', '几天', '一次', '最近', '最高', '最低', '最好', '最大',
    '最小', '推荐', '一部', '全程', '方法', '技巧', '问题', '事情', '东西', '玩意', '进行', '使用',
    '采用', '通过', '提供', '包含', '所有', '全部', '每年', '每天', '每次', '时候', '多长',
]);
export function isCjkStopChar(ch) {
    return CJK_STOP_CHARS.has(ch);
}
export function isCjkStopBigram(bg) {
    if (CJK_STOP_BIGRAMS.has(bg))
        return true;
    const chars = Array.from(bg);
    return chars.length === 2 && CJK_STOP_CHARS.has(chars[0]) && CJK_STOP_CHARS.has(chars[1]);
}
const ASCII_STOP_WORDS = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'been',
    'have', 'has', 'had', 'not', 'but', 'can', 'will', 'all', 'any', 'our', 'you', 'your',
]);
const CJK_RUN_RE = /[\u3400-\u9FFF\uF900-\uFAFF]+/g;
const ASCII_TOKEN_RE = /[A-Za-z0-9_@./-]{2,}/g;
function isPureStopCjkSegment(segment) {
    const chars = Array.from(segment);
    if (chars.length === 0)
        return true;
    if (chars.length === 2 && CJK_STOP_BIGRAMS.has(segment))
        return true;
    return chars.every(ch => CJK_STOP_CHARS.has(ch));
}
/**
 * Strip Chinese colloquial question shells and functional glue phrases to extract
 * high-information CJK content segments (e.g. "请问之前那个放映会后来改到哪里去了？" -> ["放映会"]).
 */
export function extractCjkContentTerms(text) {
    if (!text)
        return [];
    const terms = [];
    const seen = new Set();
    for (const match of text.matchAll(CJK_RUN_RE)) {
        const stripped = match[0].replace(CJK_COLLOQUIAL_STOP_RE, ' ');
        for (const rawPart of stripped.split(' ')) {
            const cleaned = rawPart
                .replace(CJK_EDGE_PARTICLE_START_RE, '')
                .replace(CJK_EDGE_PARTICLE_END_RE, '');
            if (!cleaned || isPureStopCjkSegment(cleaned))
                continue;
            if (!seen.has(cleaned)) {
                seen.add(cleaned);
                terms.push(cleaned);
            }
        }
    }
    return terms;
}
/** Extract CJK character unigrams and overlapping bigrams for O(log N) FTS5 indexing. */
export function buildCjkGrams(text) {
    if (!text)
        return '';
    const grams = [];
    const seen = new Set();
    const push = (token) => {
        if (!seen.has(token)) {
            seen.add(token);
            grams.push(token);
        }
    };
    for (const match of text.matchAll(CJK_RUN_RE)) {
        const run = match[0];
        const chars = Array.from(run);
        for (let i = 0; i < chars.length; i += 1) {
            const ch = chars[i];
            push(ch);
            if (i + 1 < chars.length) {
                push(ch + chars[i + 1]);
            }
        }
    }
    return grams.join(' ');
}
/** Escape a literal token for safe use inside an FTS5 double-quoted phrase. */
function quoteFtsToken(token) {
    return `"${token.replace(/"/g, '""')}"`;
}
/** Extract clean alphanumeric/identifier tokens for FTS5 unicode61 query. */
export function extractAsciiTokens(text) {
    const tokens = [];
    const seen = new Set();
    for (const match of text.matchAll(ASCII_TOKEN_RE)) {
        const raw = match[0].toLowerCase().replace(/^[._/-]+|[._/-]+$/g, '');
        if (raw.length < 2 || ASCII_STOP_WORDS.has(raw))
            continue;
        if (!seen.has(raw)) {
            seen.add(raw);
            tokens.push(raw);
        }
        // Also split camelCase / snake_case / scoped package parts
        const parts = match[0]
            .replace(/([a-z])([A-Z])/g, '$1 $2')
            .split(/[^A-Za-z0-9]+/)
            .map(s => s.toLowerCase())
            .filter(s => s.length >= 2 && !ASCII_STOP_WORDS.has(s));
        for (const part of parts) {
            if (!seen.has(part)) {
                seen.add(part);
                tokens.push(part);
            }
        }
    }
    return tokens;
}
/** Build safe FTS5 MATCH expression for the unicode61 lexical arm. */
export function buildUnicodeFtsQuery(query) {
    const tokens = extractAsciiTokens(query);
    if (tokens.length === 0)
        return null;
    return tokens
        .slice(0, 12)
        .map(t => (/^[a-z0-9_]+$/.test(t) ? `${quoteFtsToken(t)}*` : quoteFtsToken(t)))
        .join(' OR ');
}
/**
 * Build safe FTS5 MATCH expression for the trigram arm.
 * Strictly includes only segments with length >= 3 characters so FTS5 trigram never receives short terms.
 * Extracts stripped high-information Chinese content substrings alongside 4-8 char colloquial runs
 * so queries like "放映会改到哪里了" also match "放映会".
 */
export function buildTrigramFtsQuery(query) {
    const phrases = [];
    const seen = new Set();
    const add = (p) => {
        const clean = p.trim();
        if (Array.from(clean).length >= 3 && !seen.has(clean)) {
            seen.add(clean);
            phrases.push(quoteFtsToken(clean));
        }
    };
    for (const match of query.matchAll(CJK_RUN_RE)) {
        const run = match[0];
        const contentTerms = extractCjkContentTerms(run);
        // Skip pure colloquial/stopword runs (no real content terms)
        if (contentTerms.length === 0)
            continue;
        for (const term of contentTerms) {
            const termChars = Array.from(term);
            if (termChars.length >= 3 && termChars.length <= 8) {
                add(term);
            }
            else if (termChars.length > 8) {
                for (let i = 0; i <= termChars.length - 4; i += 2) {
                    add(termChars.slice(i, i + 4).join(''));
                }
                add(termChars.slice(termChars.length - 4).join(''));
            }
        }
        const runChars = Array.from(run);
        if (runChars.length >= 3 && runChars.length <= 8) {
            add(run);
        }
    }
    for (const token of extractAsciiTokens(query)) {
        if (token.length >= 3)
            add(token);
    }
    if (phrases.length === 0)
        return null;
    return phrases.slice(0, 16).join(' OR ');
}
/**
 * Build safe FTS5 MATCH expression for the CJK unigram+bigram arm.
 * Prioritizes content-term bigrams and non-stop unigrams after stripping colloquial shells,
 * preventing pure functional stopword bigrams (e.g. "之前", "那个", "哪里") from driving recall alone.
 */
export function buildCjkGramFtsQuery(query) {
    const bigrams = [];
    const unigrams = [];
    const seen = new Set();
    const contentTerms = extractCjkContentTerms(query);
    for (const term of contentTerms) {
        const chars = Array.from(term);
        if (chars.length === 1) {
            const ch = chars[0];
            if (!CJK_STOP_CHARS.has(ch) && !seen.has(ch)) {
                seen.add(ch);
                unigrams.push(quoteFtsToken(ch));
            }
            continue;
        }
        for (let i = 0; i < chars.length - 1; i += 1) {
            const ch = chars[i];
            const nextCh = chars[i + 1];
            const bg = ch + nextCh;
            const bothStop = CJK_STOP_CHARS.has(ch) && CJK_STOP_CHARS.has(nextCh);
            if (!CJK_STOP_BIGRAMS.has(bg) && !bothStop && !seen.has(bg)) {
                seen.add(bg);
                bigrams.push(quoteFtsToken(bg));
            }
        }
    }
    const combined = (bigrams.length > 0 ? bigrams : unigrams).slice(0, 24);
    if (combined.length === 0)
        return null;
    return combined.join(' OR ');
}
/** Extract short terms (1-2 chars or symbol-heavy tokens) for parameterized LIKE fallback. */
export function extractLikeFallbackTerms(query) {
    const terms = [];
    const seen = new Set();
    const add = (t) => {
        const clean = t.trim();
        if (clean.length > 0 && !seen.has(clean)) {
            seen.add(clean);
            terms.push(clean);
        }
    };
    for (const match of query.matchAll(CJK_RUN_RE)) {
        const run = match[0];
        const chars = Array.from(run);
        if (chars.length <= 2 && !isPureStopCjkSegment(run)) {
            add(run);
        }
    }
    const trimmed = query.trim();
    if (terms.length === 0 &&
        trimmed.length >= 1 &&
        trimmed.length <= 16 &&
        (extractAsciiTokens(trimmed).length > 0 || extractCjkContentTerms(trimmed).length > 0)) {
        add(trimmed);
    }
    return terms.slice(0, 4);
}
/** Normalize text and compute SHA-256 fingerprint for exact deduplication. */
export function computeFingerprint(title, content) {
    const normalized = `${title}\n${content}`
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
    return createHash('sha256').update(normalized).digest('hex');
}
/** Extract feature set (CJK bigrams + ASCII tokens) for Jaccard near-duplicate scoring. */
export function extractSimilarityShingles(text) {
    const set = new Set();
    for (const token of extractAsciiTokens(text)) {
        set.add(token);
    }
    for (const match of text.matchAll(CJK_RUN_RE)) {
        const chars = Array.from(match[0]);
        if (chars.length === 1) {
            set.add(chars[0]);
        }
        else {
            for (let i = 0; i < chars.length - 1; i += 1) {
                set.add(chars[i] + chars[i + 1]);
            }
        }
    }
    return set;
}
/** Jaccard similarity between two texts in [0, 1]. */
export function computeJaccardSimilarity(a, b) {
    const sa = extractSimilarityShingles(a);
    const sb = extractSimilarityShingles(b);
    if (sa.size === 0 && sb.size === 0)
        return 1;
    if (sa.size === 0 || sb.size === 0)
        return 0;
    let intersection = 0;
    for (const item of sa) {
        if (sb.has(item))
            intersection += 1;
    }
    const union = sa.size + sb.size - intersection;
    return union === 0 ? 0 : intersection / union;
}
/**
 * Calibrated CJK-aware token estimator for DeepSeek V3/R1 tokenizers.
 * CJK chars ~0.68 tokens/char; ASCII/Latin ~0.28 tokens/char; minimum 1 token for non-empty text.
 */
export function estimateTokens(text) {
    if (!text)
        return 0;
    let cjkCount = 0;
    let otherCount = 0;
    for (const ch of text) {
        const code = ch.codePointAt(0) ?? 0;
        if ((code >= 0x3400 && code <= 0x9fff) ||
            (code >= 0xf900 && code <= 0xfaff) ||
            (code >= 0x3000 && code <= 0x303f) ||
            (code >= 0xff00 && code <= 0xffef)) {
            cjkCount += 1;
        }
        else {
            otherCount += 1;
        }
    }
    return Math.max(1, Math.ceil(cjkCount * 0.68 + otherCount * 0.28));
}
/** Deterministically truncate text so its estimated tokens never exceed maxTokens. */
export function truncateToTokenBudget(text, maxTokens) {
    if (maxTokens <= 0)
        return '';
    if (estimateTokens(text) <= maxTokens)
        return text;
    const chars = Array.from(text);
    let low = 0;
    let high = chars.length;
    while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        const candidate = `${chars.slice(0, mid).join('')}…`;
        if (estimateTokens(candidate) <= maxTokens) {
            low = mid;
        }
        else {
            high = mid - 1;
        }
    }
    return low > 0 ? `${chars.slice(0, low).join('')}…` : '';
}
/**
 * Pack formatted memory lines within a strict total token ceiling (header + lines + footer).
 * Preserves high-score items first and gracefully truncates if a single top item overflows.
 */
export function packWithinBudget(candidates, maxTokens, header = '', footer = '') {
    if (candidates.length === 0 || maxTokens <= 0) {
        return { selected: [], text: '', estimatedTokens: 0, truncated: false };
    }
    const envelopeTokens = estimateTokens(header) + estimateTokens(footer) + (header ? 2 : 0) + (footer ? 2 : 0);
    let remaining = maxTokens - envelopeTokens;
    if (remaining <= 4) {
        return { selected: [], text: '', estimatedTokens: 0, truncated: candidates.length > 0 };
    }
    const selected = [];
    let truncated = false;
    for (const cand of candidates) {
        const lineTokens = estimateTokens(cand.line) + 1;
        if (lineTokens <= remaining) {
            selected.push(cand);
            remaining -= lineTokens;
        }
        else if (selected.length === 0 && remaining >= 12) {
            const clipped = truncateToTokenBudget(cand.line, remaining - 1);
            if (clipped.length > 0) {
                selected.push({ ...cand, line: clipped });
                remaining -= estimateTokens(clipped) + 1;
            }
            truncated = true;
            break;
        }
        else {
            truncated = true;
        }
    }
    if (selected.length === 0) {
        return { selected: [], text: '', estimatedTokens: 0, truncated: true };
    }
    const body = selected.map(s => s.line).join('\n');
    const parts = [header, body, footer].filter(p => p.length > 0);
    const text = parts.join('\n');
    return {
        selected,
        text,
        estimatedTokens: estimateTokens(text),
        truncated,
    };
}
//# sourceMappingURL=tokenizer.js.map