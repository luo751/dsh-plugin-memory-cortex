import { createHash } from 'node:crypto';
/** High-frequency Chinese functional stopwords excluded from single-char query expansion. */
const CJK_STOP_CHARS = new Set([
    '的', '了', '在', '是', '我', '有', '和', '就', '不', '人', '都', '一', '个', '上', '也', '很',
    '到', '说', '要', '去', '你', '会', '着', '没', '看', '好', '自', '这', '那', '中', '为', '与',
    '及', '对', '把', '被', '让', '给', '从', '向', '用', '而', '或', '并', '且', '但', '如', '若',
    '么', '吗', '呢', '吧', '啊', '呀', '哦', '嗯', '请', '帮', '把', '将', '之',
]);
const ASCII_STOP_WORDS = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'been',
    'have', 'has', 'had', 'not', 'but', 'can', 'will', 'all', 'any', 'our', 'you', 'your',
]);
const CJK_RUN_RE = /[\u3400-\u9FFF\uF900-\uFAFF]+/g;
const ASCII_TOKEN_RE = /[A-Za-z0-9_@./-]{2,}/g;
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
        const chars = Array.from(run);
        if (chars.length >= 3 && chars.length <= 8) {
            add(run);
        }
        else if (chars.length > 8) {
            // Sliding 4-char windows for long continuous Chinese clauses
            for (let i = 0; i <= chars.length - 4; i += 2) {
                add(chars.slice(i, i + 4).join(''));
            }
        }
    }
    for (const token of extractAsciiTokens(query)) {
        if (token.length >= 3)
            add(token);
    }
    if (phrases.length === 0)
        return null;
    return phrases.slice(0, 12).join(' OR ');
}
/**
 * Build safe FTS5 MATCH expression for the CJK unigram+bigram arm.
 * Handles 1-2 char Chinese terms (e.g. "锁", "死锁", "缓存") via inverted BM25 index.
 */
export function buildCjkGramFtsQuery(query) {
    const bigrams = [];
    const unigrams = [];
    const seen = new Set();
    for (const match of query.matchAll(CJK_RUN_RE)) {
        const chars = Array.from(match[0]);
        if (chars.length === 1) {
            const ch = chars[0];
            if (!seen.has(ch)) {
                seen.add(ch);
                unigrams.push(quoteFtsToken(ch));
            }
            continue;
        }
        for (let i = 0; i < chars.length; i += 1) {
            const ch = chars[i];
            if (i + 1 < chars.length) {
                const bg = ch + chars[i + 1];
                if (!seen.has(bg)) {
                    seen.add(bg);
                    bigrams.push(quoteFtsToken(bg));
                }
            }
            if (!CJK_STOP_CHARS.has(ch) && !seen.has(ch)) {
                seen.add(ch);
                unigrams.push(quoteFtsToken(ch));
            }
        }
    }
    const combined = [...bigrams, ...unigrams].slice(0, 18);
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
        const chars = Array.from(match[0]);
        if (chars.length <= 2) {
            add(match[0]);
        }
    }
    const trimmed = query.trim();
    if (terms.length === 0 && trimmed.length >= 1 && trimmed.length <= 16) {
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