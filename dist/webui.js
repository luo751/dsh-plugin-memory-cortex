import { createServer } from 'node:http';
import { cleanSessionSummaryText, isNoiseSessionSummary } from './distiller.js';
import { computeEffectiveConfidence } from './metabolism.js';
import { PrivacyInterceptError } from './privacy.js';
import { SOUL_SEEDS } from './soul.js';
import { estimateTokens } from './tokenizer.js';
import { renderWebUiHtml } from './webui-page.js';
function recordToGroup(record) {
    if (record.category === 'pitfall')
        return 'pitfalls';
    if (record.tier === 'L0')
        return 'permanent';
    if (record.tier === 'L1')
        return 'project';
    return 'experience';
}
function groupToTier(group) {
    if (group === 'permanent')
        return 'L0';
    if (group === 'project')
        return 'L1';
    return 'L2';
}
function splitMarkdownSections(text) {
    if (!text.trim())
        return [];
    const chunks = text.split(/\n(?=## )/);
    return chunks.map(chunk => {
        const nl = chunk.indexOf('\n');
        const heading = (nl >= 0 ? chunk.slice(0, nl) : chunk).trim();
        return { heading, body: chunk.trim() };
    });
}
function computeInjectionBreakdown(pinnedText, workingText, capTokens) {
    let soulText = '';
    let soulTokens = 0;
    let rulesTokens = 0;
    for (const sec of splitMarkdownSections(pinnedText)) {
        const tk = estimateTokens(sec.body);
        if (sec.heading.startsWith('## 相处风格与默契') ||
            sec.heading.startsWith('## 性格与相处默契') ||
            sec.heading.startsWith('## Voice & Rapport')) {
            soulText = sec.body;
            soulTokens += tk;
        }
        else {
            rulesTokens += tk;
        }
    }
    let workingNotesTokens = 0;
    let topicMapTokens = 0;
    let recentSessionsTokens = 0;
    let deadEndsTokens = 0;
    for (const sec of splitMarkdownSections(workingText)) {
        const tk = estimateTokens(sec.body);
        if (sec.heading.startsWith('## Recent Sessions')) {
            recentSessionsTokens += tk;
        }
        else if (sec.heading.startsWith('## Long-Term Memory Topic Map')) {
            topicMapTokens += tk;
        }
        else if (sec.heading.startsWith('## Dead-Ends') || sec.heading.startsWith('## 本会话已排除')) {
            deadEndsTokens += tk;
        }
        else {
            workingNotesTokens += tk;
        }
    }
    const usedTokens = estimateTokens(pinnedText) + estimateTokens(workingText);
    const safeCap = Math.max(1, capTokens);
    const percent = Math.min(100, Math.round((usedTokens / safeCap) * 100));
    return {
        usedTokens,
        capTokens: safeCap,
        percent,
        soulTokens,
        rulesTokens,
        workingNotesTokens,
        topicMapTokens,
        recentSessionsTokens,
        deadEndsTokens,
        soulText,
    };
}
function formatDisplayFolderName(rawName, lang) {
    if (rawName.toLowerCase() === 'default-workspace') {
        return lang === 'en' ? 'Default Workspace' : '默认工作区';
    }
    return rawName;
}
function filterVisibleTags(tags) {
    return tags.filter(t => t &&
        !t.startsWith('auto-') &&
        !t.startsWith('tpl:') &&
        t !== 'habit-observed' &&
        t !== 'pitfall-vaccine' &&
        t !== 'tool');
}
function parseInputTags(raw) {
    if (Array.isArray(raw)) {
        return [...new Set(raw.filter((t) => typeof t === 'string').map(t => t.trim()).filter(Boolean))].slice(0, 8);
    }
    if (typeof raw === 'string') {
        return [...new Set(raw.split(/[,，\s]+/).map(t => t.trim()).filter(Boolean))].slice(0, 8);
    }
    return [];
}
function groupLabel(group, lang) {
    if (lang === 'en') {
        if (group === 'permanent')
            return 'Always-On Rules';
        if (group === 'project')
            return 'Workspace Notes';
        if (group === 'pitfalls')
            return 'Pitfall Fixes';
        return 'Long-Term Memory';
    }
    if (group === 'permanent')
        return '常驻规则';
    if (group === 'project')
        return '工作区备忘';
    if (group === 'pitfalls')
        return '避坑经验';
    return '长期经验';
}
function humanizeMaskedText(text, lang) {
    const replacement = lang === 'en' ? '[Masked]' : '[已脱敏]';
    return text.replace(/\[REDACTED:[A-Z0-9_]+\]/g, replacement);
}
function deriveFriendlyTitle(title, content) {
    const cleanTitle = (title ?? '').trim();
    if (cleanTitle.length > 0)
        return cleanTitle;
    const firstLine = content
        .trim()
        .split(/[。！？!?\n;；]/)[0]
        ?.trim() ?? content.trim();
    return firstLine.length <= 28 ? firstLine : `${firstLine.slice(0, 26)}…`;
}
function formatVitality(record, config, now, lang) {
    if (record.tier === 'L0') {
        return { kind: 'hot', label: lang === 'en' ? 'Always-on' : '常驻' };
    }
    const eff = computeEffectiveConfidence(record, config.metabolism, now);
    if (record.hitCount >= 3) {
        return { kind: 'hot', label: lang === 'en' ? 'Frequent' : '高频' };
    }
    if (eff >= 0.42) {
        return { kind: 'normal', label: lang === 'en' ? 'Normal' : '正常' };
    }
    return { kind: 'fading', label: lang === 'en' ? 'Low use' : '低频' };
}
function formatRelevance(score, lang) {
    const high = score >= 0.14;
    if (lang === 'en') {
        return { high, label: high ? 'High match' : 'Related' };
    }
    return { high, label: high ? '高度相关' : '相关' };
}
async function readJsonBody(req) {
    const chunks = [];
    let totalBytes = 0;
    for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.byteLength;
        if (totalBytes > 512 * 1024) {
            throw new Error('Content is too large');
        }
        chunks.push(buf);
    }
    if (chunks.length === 0)
        return {};
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (!raw)
        return {};
    return JSON.parse(raw);
}
function sendJson(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
    });
    res.end(body);
}
/**
 * Local-only HTTP server providing the bilingual plain-language visual Memory Management Web UI.
 */
export class MemoryWebUiServer {
    service;
    config;
    server = null;
    sockets = new Set();
    boundUrl = null;
    boundPort = null;
    constructor(service, config) {
        this.service = service;
        this.config = config;
    }
    get url() {
        return this.boundUrl;
    }
    get port() {
        return this.boundPort;
    }
    async start() {
        if (this.server)
            return this.boundUrl;
        const host = this.config.webUi.host || '127.0.0.1';
        const normalizedHost = host.toLowerCase().trim();
        if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(normalizedHost)) {
            throw new Error('Standalone Web UI must bind to a loopback host for local-only access.');
        }
        const requestedPort = this.config.webUi.port;
        const server = createServer((req, res) => {
            void this.handleRequest(req, res);
        });
        server.on('connection', (socket) => {
            this.sockets.add(socket);
            socket.on('close', () => {
                this.sockets.delete(socket);
            });
        });
        const listenOn = (port) => new Promise((resolveStart, rejectStart) => {
            const onError = (err) => {
                server.removeListener('listening', onListening);
                rejectStart(err);
            };
            const onListening = () => {
                server.removeListener('error', onError);
                resolveStart();
            };
            server.once('error', onError);
            server.once('listening', onListening);
            server.listen(port, host);
        });
        let fellBackFromPort = null;
        try {
            await listenOn(requestedPort);
        }
        catch (err) {
            if (requestedPort > 0 && err?.code === 'EADDRINUSE') {
                fellBackFromPort = requestedPort;
                await listenOn(0);
            }
            else {
                throw err;
            }
        }
        const addr = server.address();
        this.server = server;
        this.boundPort = addr.port;
        this.boundUrl = `http://${host}:${addr.port}`;
        if (fellBackFromPort !== null) {
            console.warn(`[dsh-memory-cortex] Port ${fellBackFromPort} is in use; standalone Web UI started on ${this.boundUrl}`);
        }
        return this.boundUrl;
    }
    async stop() {
        const server = this.server;
        if (!server)
            return;
        this.server = null;
        this.boundUrl = null;
        this.boundPort = null;
        server.closeIdleConnections?.();
        server.closeAllConnections?.();
        for (const socket of this.sockets) {
            socket.destroy();
        }
        this.sockets.clear();
        await new Promise((resolveClose) => {
            server.close(() => resolveClose());
        });
    }
    resolveLang(param) {
        if (param === 'en' || param === 'zh')
            return param;
        return this.service.getUiLanguage();
    }
    resolveFolderKey(param) {
        if (param && param.trim().length > 0)
            return param.trim();
        const workspaces = this.service.listWorkspaces();
        if (workspaces.some(w => w.workspaceId === this.service.workspaceId)) {
            return this.service.workspaceId;
        }
        return workspaces[0]?.workspaceId ?? 'global';
    }
    getFolderNameMap(lang = 'zh') {
        const map = new Map();
        for (const w of this.service.listWorkspaces()) {
            map.set(w.workspaceId, formatDisplayFolderName(w.folderName, lang));
        }
        return map;
    }
    getPersonaMap() {
        const map = new Map();
        for (const p of this.service.listPersonas()) {
            map.set(p.id, p);
        }
        return map;
    }
    getSessionTitleMap() {
        const map = new Map();
        for (const s of this.service.listSessions()) {
            map.set(s.sessionId, s.title);
        }
        return map;
    }
    toFriendlyCard(record, folderNames, personas, now, lang, relevanceScore, sessionTitles, activePersona) {
        const group = recordToGroup(record);
        const vitality = formatVitality(record, this.config, now, lang);
        const isGlobal = record.scope === 'global';
        const sessionTitle = record.sourceSessionId ? (sessionTitles?.get(record.sourceSessionId) ?? null) : null;
        const folderLabel = record.sessionOnly
            ? lang === 'en'
                ? sessionTitle ? `Session: ${sessionTitle}` : 'This session'
                : sessionTitle ? `仅会话：${sessionTitle}` : '仅当前会话'
            : isGlobal
                ? lang === 'en'
                    ? 'All workspaces'
                    : '全部工作区'
                : folderNames.get(record.workspaceId) ?? (lang === 'en' ? 'Workspace' : '当前工作区');
        const currentPersona = activePersona ?? this.service.getActivePersona();
        let personaLabel = null;
        if (record.personaId === 'all') {
            personaLabel = lang === 'en' ? 'All configs' : '全部配置';
        }
        else if (record.personaId !== currentPersona) {
            const persona = personas.get(record.personaId);
            personaLabel = persona ? (lang === 'en' ? persona.nameEn : persona.nameZh) : null;
        }
        const rel = relevanceScore !== undefined ? formatRelevance(relevanceScore, lang) : null;
        return {
            id: record.id,
            group,
            groupLabel: groupLabel(group, lang),
            title: humanizeMaskedText(record.title, lang),
            content: humanizeMaskedText(record.content, lang),
            pitfallTrigger: record.pitfallTrigger ? humanizeMaskedText(record.pitfallTrigger, lang) : null,
            pitfallFix: record.pitfallFix ? humanizeMaskedText(record.pitfallFix, lang) : null,
            preventedCount: record.preventedCount,
            personaId: record.personaId,
            personaLabel,
            tags: filterVisibleTags(record.tags),
            isGlobal,
            sessionOnly: record.sessionOnly,
            paused: record.paused,
            sourceSessionId: record.sourceSessionId,
            sessionTitle,
            sourceKind: record.sourceKind,
            confirmed: record.confirmed,
            provenanceLabel: record.confirmed
                ? lang === 'en' ? 'Confirmed' : '已确认'
                : record.sourceKind === 'legacy'
                    ? lang === 'en' ? 'Legacy record' : '旧记录'
                    : lang === 'en' ? 'Unconfirmed' : '未确认',
            scopeLabel: folderLabel,
            vitalityKind: vitality.kind,
            vitalityLabel: vitality.label,
            expiresAt: record.expiresAt,
            expiryLabel: (() => {
                if (!record.expiresAt || record.expiresAt <= now)
                    return null;
                const remMs = record.expiresAt - now;
                if (remMs < 86_400_000)
                    return lang === 'en' ? 'Expires today' : '今天到期';
                const days = Math.ceil(remMs / 86_400_000);
                return lang === 'en' ? `Expires in ${days}d` : `剩余 ${days} 天`;
            })(),
            updateCount: Math.max(0, record.revision - 1),
            relevanceHigh: rel?.high ?? false,
            relevanceLabel: rel?.label ?? null,
            updatedAt: record.updatedAt,
        };
    }
    resolveFolderProjectKey(folderKey) {
        if (!folderKey || folderKey === 'global')
            return null;
        const ws = this.service.listWorkspaces().find(w => w.workspaceId === folderKey);
        return ws?.folderPath ? this.service.resolveProjectMemoryKey(ws.folderPath) : null;
    }
    buildOverview(folderKey, lang, sessionId, onlyThisChat = false) {
        const isGlobalOnly = folderKey === 'global';
        const scopeArg = isGlobalOnly ? 'global' : 'all';
        const wsArg = isGlobalOnly ? undefined : folderKey;
        const projectKey = isGlobalOnly ? null : this.resolveFolderProjectKey(folderKey);
        const effectiveSessionId = isGlobalOnly ? null : (sessionId ?? null);
        const filterThisChatOnly = Boolean(onlyThisChat && effectiveSessionId);
        const selectedSession = effectiveSessionId ? this.service.getSessionSettings(effectiveSessionId) : null;
        const activePersona = selectedSession?.personaOverride ?? this.service.getActivePersona();
        const sessions = isGlobalOnly
            ? []
            : this.service.listSessions(wsArg).map(s => ({
                sessionId: s.sessionId,
                title: s.title,
                memoryPaused: s.memoryPaused,
                personaOverride: s.personaOverride,
                lastSeenAt: s.lastSeenAt,
            }));
        const selectedSessionView = selectedSession
            ? {
                sessionId: selectedSession.sessionId,
                title: selectedSession.title,
                memoryPaused: selectedSession.memoryPaused,
                personaOverride: selectedSession.personaOverride,
                lastSeenAt: selectedSession.lastSeenAt,
            }
            : null;
        const masterEnabled = this.service.getMasterEnabled();
        // Single batched query partitioned in memory (includePaused: true so paused items stay visible in UI)
        const allActive = this.service.list({
            workspaceId: wsArg,
            projectKey,
            personaId: activePersona,
            sessionId: effectiveSessionId,
            onlySessionMemories: filterThisChatOnly,
            status: 'active',
            scope: scopeArg,
            includePaused: true,
            limit: 500,
        });
        const permanent = allActive.filter(r => r.category !== 'pitfall' && r.tier === 'L0');
        const project = allActive.filter(r => r.category !== 'pitfall' && r.tier === 'L1');
        const experience = allActive.filter(r => r.category !== 'pitfall' && r.tier === 'L2');
        const pitfalls = allActive.filter(r => r.category === 'pitfall');
        const pausedCount = allActive.filter(r => r.paused).length;
        const trash = this.service.list({
            workspaceId: wsArg,
            sessionId: effectiveSessionId,
            onlySessionMemories: filterThisChatOnly,
            status: 'trashed',
            scope: scopeArg,
            limit: 200,
        });
        const pinnedText = this.service.renderPinnedSection(wsArg, activePersona, effectiveSessionId ?? undefined);
        const workingText = this.service.renderWorkingContext(wsArg, activePersona, effectiveSessionId ?? undefined);
        const capUnits = Math.max(1, this.config.budgets.pinnedTokens + this.config.budgets.workingTokens);
        const breakdown = computeInjectionBreakdown(pinnedText, workingText, capUnits);
        const percent = breakdown.percent;
        let health;
        const breakdownSummary = {
            soulTokens: breakdown.soulTokens,
            rulesTokens: breakdown.rulesTokens,
            workingNotesTokens: breakdown.workingNotesTokens,
            topicMapTokens: breakdown.topicMapTokens,
            recentSessionsTokens: breakdown.recentSessionsTokens,
            deadEndsTokens: breakdown.deadEndsTokens,
        };
        if (percent < 55) {
            health = {
                level: 'easy',
                label: lang === 'en' ? 'Light' : '轻',
                percent,
                usedTokens: breakdown.usedTokens,
                capTokens: breakdown.capTokens,
                breakdown: breakdownSummary,
                description: lang === 'en' ? 'Current active context is light' : '当前常驻上下文精简',
            };
        }
        else if (percent < 85) {
            health = {
                level: 'moderate',
                label: lang === 'en' ? 'Normal' : '适中',
                percent,
                usedTokens: breakdown.usedTokens,
                capTokens: breakdown.capTokens,
                breakdown: breakdownSummary,
                description: lang === 'en' ? 'Current active context is balanced' : '当前常驻上下文适中',
            };
        }
        else {
            health = {
                level: 'heavy',
                label: lang === 'en' ? 'High' : '偏高',
                percent,
                usedTokens: breakdown.usedTokens,
                capTokens: breakdown.capTokens,
                breakdown: breakdownSummary,
                description: lang === 'en'
                    ? 'Active context is getting full; consider cleaning up'
                    : '常驻上下文较多，建议去重清理',
            };
        }
        const privacy = this.service.getPrivacyState();
        const workspaces = this.service.listWorkspaces();
        const folders = workspaces.map(w => ({ key: w.workspaceId, name: formatDisplayFolderName(w.folderName, lang) }));
        const personas = this.service.listPersonas();
        const pendingHabits = this.service.listPendingHabits();
        const rawConflicts = this.service.listPendingConflicts();
        const pendingConflicts = rawConflicts
            .map(c => {
            const left = this.service.getById(c.leftMemoryId);
            const right = this.service.getById(c.rightMemoryId);
            if (!left || !right)
                return null;
            return {
                id: c.id,
                topicZh: c.topicZh,
                topicEn: c.topicEn,
                reasonZh: c.reasonZh,
                reasonEn: c.reasonEn,
                left: {
                    id: left.id,
                    title: humanizeMaskedText(left.title, lang),
                    content: humanizeMaskedText(left.content, lang),
                },
                right: {
                    id: right.id,
                    title: humanizeMaskedText(right.title, lang),
                    content: humanizeMaskedText(right.content, lang),
                },
            };
        })
            .filter((x) => x !== null);
        const computeTopTags = (list) => {
            const counts = new Map();
            for (const r of list) {
                for (const tag of filterVisibleTags(r.tags)) {
                    counts.set(tag, (counts.get(tag) ?? 0) + 1);
                }
            }
            return [...counts.entries()]
                .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
                .slice(0, 12)
                .map(([tag, count]) => ({ tag, count }));
        };
        const topTags = computeTopTags([...permanent, ...project, ...experience, ...pitfalls]);
        const tagsByGroup = {
            permanent: computeTopTags(permanent),
            project: computeTopTags(project),
            experience: computeTopTags(experience),
            pitfalls: computeTopTags(pitfalls),
        };
        const pendingReviews = this.service.listPendingReviews().map(r => {
            const grp = r.category === 'pitfall' ? 'pitfalls' : r.tier === 'L0' ? 'permanent' : r.tier === 'L1' ? 'project' : 'experience';
            return {
                id: r.id,
                group: grp,
                groupLabel: groupLabel(grp, lang),
                title: humanizeMaskedText(r.title, lang),
                content: humanizeMaskedText(r.content, lang),
                pitfallTrigger: r.pitfallTrigger ? humanizeMaskedText(r.pitfallTrigger, lang) : null,
                pitfallFix: r.pitfallFix ? humanizeMaskedText(r.pitfallFix, lang) : null,
                tags: filterVisibleTags(r.tags),
                createdAt: r.createdAt,
            };
        });
        const usageFull = this.service.getLlmUsage(1);
        const lastModel = usageFull.byModel[0]?.model ?? null;
        return {
            currentFolderKey: isGlobalOnly ? 'global' : folderKey,
            folders,
            sessions,
            selectedSession: selectedSessionView,
            personas,
            activePersona: this.service.getActivePersona(),
            engineMode: this.service.getEngineMode(),
            masterEnabled,
            referenceChatHistory: this.service.getReferenceChatHistory(),
            showSoulTab: this.service.getShowSoulTab(),
            pausedCount,
            usage: {
                totalCalls: usageFull.totalCalls,
                totalTokens: usageFull.totalTokens,
                totalInputTokens: usageFull.totalInputTokens,
                totalOutputTokens: usageFull.totalOutputTokens,
                lastModel,
                selectedModel: usageFull.selectedModel,
                currentModel: usageFull.currentModel,
            },
            uiLanguage: this.service.getUiLanguage(),
            reviewBeforeSave: this.service.getReviewBeforeSave(),
            health,
            observability: this.service.getObservabilityMetrics?.() ?? null,
            counts: {
                permanent: permanent.length,
                project: project.length,
                experience: experience.length,
                pitfalls: pitfalls.length,
                trash: trash.length,
            },
            privacy: {
                enabled: privacy.enabled,
                strictBlock: privacy.mode === 'reject',
                totalRedactions: privacy.totalRedactions,
            },
            topTags,
            tagsByGroup,
            pendingReviews,
            pendingHabits,
            pendingConflicts,
        };
    }
    isLoopbackHost(hostname) {
        const clean = hostname.toLowerCase().trim();
        return clean === '127.0.0.1' || clean === 'localhost' || clean === '[::1]' || clean === '::1';
    }
    parseHostParts(hostHeader) {
        const trimmed = hostHeader.trim().toLowerCase();
        if (trimmed.startsWith('[')) {
            const end = trimmed.indexOf(']');
            if (end >= 0) {
                const hostname = trimmed.slice(0, end + 1);
                const port = trimmed[end + 1] === ':' ? trimmed.slice(end + 2) : '';
                return { hostname, port };
            }
        }
        const colonIdx = trimmed.lastIndexOf(':');
        if (colonIdx >= 0) {
            return { hostname: trimmed.slice(0, colonIdx), port: trimmed.slice(colonIdx + 1) };
        }
        return { hostname: trimmed, port: '' };
    }
    isSameOriginHost(urlHost, reqHost) {
        if (!reqHost)
            return true;
        const a = this.parseHostParts(urlHost);
        const b = this.parseHostParts(reqHost);
        if (a.hostname === b.hostname && a.port === b.port)
            return true;
        if (this.isLoopbackHost(a.hostname) && this.isLoopbackHost(b.hostname) && a.port === b.port) {
            return true;
        }
        return false;
    }
    /**
     * Protect local-only HTTP endpoints against DNS rebinding and cross-site CSRF writes.
     */
    validateRequestSecurity(req, res, lang) {
        const hostHeader = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
        if (this.server !== null && hostHeader) {
            const { hostname } = this.parseHostParts(hostHeader);
            if (!this.isLoopbackHost(hostname)) {
                sendJson(res, 403, {
                    message: lang === 'en' ? 'Access denied: non-local host.' : '已拒绝非本机来源的访问。',
                });
                return false;
            }
        }
        const method = (req.method ?? 'GET').toUpperCase();
        if (method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH') {
            const secFetchSite = typeof req.headers['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'].trim().toLowerCase() : '';
            if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
                sendJson(res, 403, {
                    message: lang === 'en' ? 'Cross-site request blocked.' : '已拦截跨站写入请求。',
                });
                return false;
            }
            const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
            if (originHeader) {
                if (originHeader.toLowerCase() === 'null') {
                    sendJson(res, 403, {
                        message: lang === 'en' ? 'Cross-site request blocked.' : '已拦截跨站写入请求。',
                    });
                    return false;
                }
                try {
                    const parsedOrigin = new URL(originHeader);
                    if (!this.isSameOriginHost(parsedOrigin.host, hostHeader || undefined)) {
                        sendJson(res, 403, {
                            message: lang === 'en' ? 'Cross-site request blocked.' : '已拦截跨站写入请求。',
                        });
                        return false;
                    }
                }
                catch {
                    sendJson(res, 403, {
                        message: lang === 'en' ? 'Invalid request origin.' : '请求来源无效，已拦截。',
                    });
                    return false;
                }
            }
            else if (!secFetchSite && typeof req.headers.referer === 'string' && req.headers.referer.trim()) {
                try {
                    const parsedRef = new URL(req.headers.referer.trim());
                    if (!this.isSameOriginHost(parsedRef.host, hostHeader || undefined)) {
                        sendJson(res, 403, {
                            message: lang === 'en' ? 'Cross-site request blocked.' : '已拦截跨站写入请求。',
                        });
                        return false;
                    }
                }
                catch {
                    sendJson(res, 403, {
                        message: lang === 'en' ? 'Invalid request referer.' : '请求来源无效，已拦截。',
                    });
                    return false;
                }
            }
            const contentType = typeof req.headers['content-type'] === 'string' ? req.headers['content-type'].trim().toLowerCase() : '';
            const requestedWith = typeof req.headers['x-requested-with'] === 'string' ? req.headers['x-requested-with'].trim().toLowerCase() : '';
            const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || Boolean(req.headers['transfer-encoding']);
            if (contentType && !contentType.startsWith('application/json')) {
                sendJson(res, 415, {
                    message: lang === 'en' ? 'Content-Type must be application/json.' : '请求格式必须为 JSON。',
                });
                return false;
            }
            if (method !== 'DELETE' && hasBody && !contentType.startsWith('application/json')) {
                sendJson(res, 415, {
                    message: lang === 'en' ? 'Content-Type must be application/json.' : '请求格式必须为 JSON。',
                });
                return false;
            }
            // Browser-initiated write requests without a JSON body must include the custom header
            if ((originHeader || secFetchSite) &&
                !contentType.startsWith('application/json') &&
                requestedWith !== 'dsh-memory-cortex') {
                sendJson(res, 415, {
                    message: lang === 'en' ? 'Missing required request header.' : '缺少必要的安全请求头。',
                });
                return false;
            }
        }
        return true;
    }
    async handleRequest(req, res, basePath = '') {
        const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
        const lang = this.resolveLang(parsedUrl.searchParams.get('lang'));
        if (!this.validateRequestSecurity(req, res, lang)) {
            return;
        }
        try {
            const method = req.method ?? 'GET';
            let pathname = parsedUrl.pathname;
            if (basePath && pathname.startsWith(basePath)) {
                pathname = pathname.slice(basePath.length) || '/';
            }
            if (!pathname.startsWith('/')) {
                pathname = '/' + pathname;
            }
            if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
                res.writeHead(200, {
                    'Content-Type': 'text/html; charset=utf-8',
                    'Cache-Control': 'no-store',
                });
                res.end(renderWebUiHtml(lang));
                return;
            }
            if (method === 'GET' && pathname === '/api/overview') {
                const [, models] = await Promise.all([
                    this.service.syncHostSessions(),
                    this.service.listAvailableModels(false),
                ]);
                const folderKey = this.resolveFolderKey(parsedUrl.searchParams.get('folder'));
                const sessionParam = (parsedUrl.searchParams.get('session') ?? '').trim() || null;
                const onlyThisChat = parsedUrl.searchParams.get('onlyThisChat') === '1';
                const ov = this.buildOverview(folderKey, lang, sessionParam, onlyThisChat);
                sendJson(res, 200, {
                    ...ov,
                    availableModels: models,
                    coexistingPlugins: this.service.getCoexistingPlugins?.() ?? [],
                });
                return;
            }
            const sessionMatch = pathname.match(/^\/api\/sessions\/([^/]+)$/);
            if (method === 'POST' && sessionMatch) {
                const targetSessionId = decodeURIComponent(sessionMatch[1]);
                const body = await readJsonBody(req);
                const updated = this.service.updateSessionSettings(targetSessionId, {
                    title: typeof body['title'] === 'string' ? body['title'] : undefined,
                    memoryPaused: typeof body['memoryPaused'] === 'boolean' ? body['memoryPaused'] : undefined,
                    personaOverride: body['personaOverride'] === null || body['personaOverride'] === '' || body['personaOverride'] === 'follow'
                        ? null
                        : typeof body['personaOverride'] === 'string'
                            ? body['personaOverride']
                            : undefined,
                });
                if (!updated) {
                    sendJson(res, 404, { message: lang === 'en' ? 'Session not found.' : '未找到该会话记录。' });
                    return;
                }
                sendJson(res, 200, { session: updated });
                return;
            }
            if (method === 'POST' && pathname === '/api/settings') {
                const body = await readJsonBody(req);
                if (body['uiLanguage'] === 'zh' || body['uiLanguage'] === 'en') {
                    this.service.setUiLanguage(body['uiLanguage']);
                }
                sendJson(res, 200, { uiLanguage: this.service.getUiLanguage() });
                return;
            }
            if (method === 'POST' && pathname === '/api/engine-mode') {
                const body = await readJsonBody(req);
                const mode = body['mode'] === 'smart' ? 'smart' : 'fast';
                this.service.setEngineMode(mode);
                sendJson(res, 200, { mode });
                return;
            }
            if (method === 'POST' && pathname === '/api/master-toggle') {
                const body = await readJsonBody(req);
                const enabled = this.service.setMasterEnabled(Boolean(body['enabled']));
                sendJson(res, 200, { masterEnabled: enabled });
                return;
            }
            if (method === 'POST' && pathname === '/api/workspaces/merge') {
                const body = await readJsonBody(req);
                const fromId = typeof body['fromWorkspaceId'] === 'string' ? body['fromWorkspaceId'].trim() : '';
                const toId = typeof body['toWorkspaceId'] === 'string' ? body['toWorkspaceId'].trim() : '';
                if (!fromId || !toId || fromId === 'global' || toId === 'global' || fromId === toId) {
                    sendJson(res, 400, {
                        message: lang === 'en' ? 'Please choose two different workspaces.' : '请选择两个不同的工作区。',
                    });
                    return;
                }
                const merged = this.service.mergeWorkspace(fromId, toId);
                sendJson(res, 200, {
                    ...merged,
                    message: lang === 'en'
                        ? `Merged ${merged.movedMemories} item(s) into the target workspace.`
                        : `已将 ${merged.movedMemories} 条记忆合并到目标工作区。`,
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/reference-history') {
                const body = await readJsonBody(req);
                const enabled = this.service.setReferenceChatHistory(Boolean(body['enabled']));
                sendJson(res, 200, { referenceChatHistory: enabled });
                return;
            }
            if (method === 'GET' && pathname === '/api/activity') {
                const items = this.service.listActivity(40).map(a => ({
                    id: a.id,
                    kind: a.kind,
                    title: humanizeMaskedText(a.title, lang),
                    detail: humanizeMaskedText(lang === 'en' ? a.detailEn : a.detailZh, lang),
                    createdAt: a.createdAt,
                }));
                sendJson(res, 200, { items });
                return;
            }
            if (method === 'GET' && pathname === '/api/memory-audit') {
                const requestedSource = parsedUrl.searchParams.get('source');
                const requestedConfirmed = parsedUrl.searchParams.get('confirmed');
                const items = this.service.listMemoryAudit({ limit: 100 }).filter(item => {
                    if (requestedSource && item.sourceKind !== requestedSource)
                        return false;
                    if (requestedConfirmed === '1' && !item.confirmed)
                        return false;
                    if (requestedConfirmed === '0' && item.confirmed)
                        return false;
                    return true;
                }).map(item => ({
                    ...item,
                    provenanceLabel: item.confirmed
                        ? lang === 'en' ? 'Confirmed' : '已确认'
                        : item.sourceKind === 'legacy'
                            ? lang === 'en' ? 'Legacy record' : '旧记录'
                            : lang === 'en' ? 'Unconfirmed' : '未确认',
                }));
                sendJson(res, 200, { items });
                return;
            }
            if (method === 'GET' && pathname === '/api/historical-references') {
                const refs = this.service.listHistoricalReferences({
                    workspaceId: this.resolveFolderKey(parsedUrl.searchParams.get('folder')),
                    excludeSessionId: parsedUrl.searchParams.get('session') ?? null,
                    limit: 10,
                    maxAgeDays: 14,
                });
                sendJson(res, 200, { items: refs });
                return;
            }
            if (method === 'POST' && pathname === '/api/historical-references/save') {
                const body = await readJsonBody(req);
                const sessionId = typeof body['sessionId'] === 'string' ? body['sessionId'].trim() : '';
                const workspaceId = typeof body['workspaceId'] === 'string' ? body['workspaceId'].trim() : '';
                const expectedSummary = typeof body['expectedSummary'] === 'string' ? body['expectedSummary'] : '';
                const memory = body['memory'] && typeof body['memory'] === 'object' ? body['memory'] : null;
                if (!sessionId || !workspaceId || !expectedSummary || !memory || typeof memory['title'] !== 'string' || typeof memory['content'] !== 'string') {
                    sendJson(res, 400, { message: lang === 'en' ? 'Invalid history reference.' : '历史引用参数无效。' });
                    return;
                }
                const saved = await this.service.saveFromHistoryReference({
                    sessionId,
                    workspaceId,
                    expectedSummary,
                    memory: {
                        title: memory['title'],
                        content: memory['content'],
                        summary: typeof memory['summary'] === 'string' ? memory['summary'] : undefined,
                        tier: memory['tier'] === 'L0' || memory['tier'] === 'L1' || memory['tier'] === 'L2' ? memory['tier'] : 'L2',
                        category: typeof memory['category'] === 'string' ? memory['category'] : 'experience',
                        scope: memory['scope'] === 'global' ? 'global' : 'workspace',
                        workspaceId,
                        tags: Array.isArray(memory['tags']) ? memory['tags'].filter((x) => typeof x === 'string') : [],
                    },
                });
                sendJson(res, 201, { id: saved.record.id, item: saved.record });
                return;
            }
            if (method === 'GET' && pathname === '/api/embedding') {
                const settings = this.service.getEmbeddingSettings();
                sendJson(res, 200, {
                    settings,
                    isLocalEndpoint: settings.isLocalEndpoint,
                    privacyMode: this.service.getPrivacyState().mode,
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/embedding') {
                const body = await readJsonBody(req);
                try {
                    const settings = this.service.updateEmbeddingSettings({
                        provider: body['provider'] === 'local-hash' || body['provider'] === 'openai-compatible'
                            ? body['provider']
                            : undefined,
                        preset: body['preset'] === 'local' ||
                            body['preset'] === 'ollama-bge-m3' ||
                            body['preset'] === 'ollama-nomic' ||
                            body['preset'] === 'openai-compatible'
                            ? body['preset']
                            : undefined,
                        endpoint: typeof body['endpoint'] === 'string' ? body['endpoint'] : undefined,
                        model: typeof body['model'] === 'string' ? body['model'] : undefined,
                        apiKeyEnv: typeof body['apiKeyEnv'] === 'string' ? body['apiKeyEnv'] : undefined,
                        dimensions: typeof body['dimensions'] === 'number' ? body['dimensions'] : undefined,
                    });
                    const reindex = body['reindex'] ? await this.service.reindexEmbeddings() : null;
                    sendJson(res, 200, {
                        settings,
                        isLocalEndpoint: settings.isLocalEndpoint,
                        privacyMode: this.service.getPrivacyState().mode,
                        reindex,
                    });
                }
                catch (err) {
                    sendJson(res, 400, { message: err instanceof Error ? err.message : String(err) });
                }
                return;
            }
            if (method === 'POST' && pathname === '/api/embedding/detect') {
                const body = await readJsonBody(req);
                const endpoint = typeof body['endpoint'] === 'string' ? body['endpoint'].trim() : '';
                const model = typeof body['model'] === 'string' ? body['model'].trim() : undefined;
                const apiKeyEnv = typeof body['apiKeyEnv'] === 'string' ? body['apiKeyEnv'].trim() : undefined;
                const result = await this.service.detectEmbeddingDimensions({ endpoint, model, apiKeyEnv });
                sendJson(res, 200, {
                    ok: result.ok,
                    dimensions: result.dimensions,
                    message: result.ok
                        ? lang === 'en'
                            ? `Detected vector size: ${result.dimensions}`
                            : `已检测到输出尺寸：${result.dimensions}`
                        : lang === 'en'
                            ? `Detection failed: ${result.error ?? 'unreachable'}`
                            : `检测失败：${result.error ?? '无法连接服务'}`,
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/embedding/reindex') {
                const report = await this.service.reindexEmbeddings();
                sendJson(res, 200, report);
                return;
            }
            if (method === 'GET' && pathname === '/api/snapshot') {
                const snapshot = this.service.getLastSnapshotInfo?.() ?? null;
                sendJson(res, 200, { snapshot });
                return;
            }
            if (method === 'POST' && pathname === '/api/snapshot/rollback') {
                if (!this.service.rollbackToLastSnapshot) {
                    sendJson(res, 400, { message: lang === 'en' ? 'Rollback unavailable' : '当前暂不支持快照回滚' });
                    return;
                }
                const result = await this.service.rollbackToLastSnapshot();
                if (!result.restored) {
                    sendJson(res, 404, {
                        message: lang === 'en' ? 'No safety snapshot found yet' : '暂无可还原的自动快照',
                    });
                    return;
                }
                sendJson(res, 200, {
                    ...result,
                    message: lang === 'en'
                        ? `Restored ${result.imported} memory item(s) from last safety snapshot`
                        : `已从上次自动快照还原 ${result.imported} 条记忆`,
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/export-agents') {
                const body = await readJsonBody(req);
                const folderKey = this.resolveFolderKey(typeof body['folder'] === 'string' ? body['folder'] : undefined);
                if (!folderKey || folderKey === 'global') {
                    sendJson(res, 400, {
                        message: lang === 'en'
                            ? 'Select a specific workspace first before syncing AGENTS.md.'
                            : '请先选择一个具体工作区，再同步到项目 AGENTS.md。',
                    });
                    return;
                }
                try {
                    const result = this.service.syncProjectAgentsMd(folderKey, lang);
                    sendJson(res, 200, {
                        ...result,
                        message: lang === 'en'
                            ? `Synced ${result.writtenCount} rule(s) to AGENTS.md.`
                            : `已同步 ${result.writtenCount} 条核心规则到项目 AGENTS.md。`,
                    });
                }
                catch (err) {
                    sendJson(res, 400, { message: err instanceof Error ? err.message : String(err) });
                }
                return;
            }
            if (method === 'POST' && pathname === '/api/settings/soul-tab') {
                const body = await readJsonBody(req);
                const enabled = Boolean(body['enabled']);
                const next = this.service.setShowSoulTab(enabled);
                sendJson(res, 200, { showSoulTab: next });
                return;
            }
            if (method === 'GET' && pathname === '/api/soul') {
                const personaId = (parsedUrl.searchParams.get('persona') ?? '').trim() || this.service.getActivePersona();
                const folderKey = this.resolveFolderKey(parsedUrl.searchParams.get('folder'));
                const isGlobalOnly = folderKey === 'global';
                const projectKey = isGlobalOnly ? null : this.resolveFolderProjectKey(folderKey);
                const profile = this.service.getSoulProfile(personaId);
                const highlights = this.service
                    .list({
                    workspaceId: isGlobalOnly ? undefined : folderKey,
                    projectKey,
                    personaId,
                    status: 'active',
                    scope: isGlobalOnly ? 'global' : 'all',
                    includePaused: true,
                    includeExpired: true,
                    limit: 60,
                })
                    .filter(r => r.tags.includes('soul-highlight') || (r.expiresAt != null && !r.followupDone))
                    .slice(0, 20)
                    .map(r => ({
                    id: r.id,
                    title: humanizeMaskedText(r.title, lang),
                    content: humanizeMaskedText(r.content, lang),
                    isHighlight: r.tags.includes('soul-highlight'),
                    expiresAt: r.expiresAt,
                    followupDone: Boolean(r.followupDone),
                    createdAt: r.createdAt,
                }));
                sendJson(res, 200, {
                    profile,
                    showSoulTab: this.service.getShowSoulTab(),
                    seeds: SOUL_SEEDS.map(s => ({
                        id: s.id,
                        nameZh: s.nameZh,
                        nameEn: s.nameEn,
                        descZh: s.descZh,
                        descEn: s.descEn,
                    })),
                    highlights,
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/soul') {
                const body = await readJsonBody(req);
                const personaId = typeof body['personaId'] === 'string' && body['personaId'].trim()
                    ? body['personaId'].trim()
                    : this.service.getActivePersona();
                const profile = this.service.updateSoulProfile(personaId, {
                    enabled: typeof body['enabled'] === 'boolean' ? body['enabled'] : undefined,
                    seedType: body['seedType'] === 'partner' ||
                        body['seedType'] === 'witty_friend' ||
                        body['seedType'] === 'gentle_confidant' ||
                        body['seedType'] === 'custom'
                        ? body['seedType']
                        : undefined,
                    customSeedText: typeof body['customSeedText'] === 'string' ? body['customSeedText'] : undefined,
                    rapportMode: body['rapportMode'] === 'natural' || body['rapportMode'] === 'instant_close'
                        ? body['rapportMode']
                        : undefined,
                    banterLevel: body['banterLevel'] === 'restrained' ||
                        body['banterLevel'] === 'natural' ||
                        body['banterLevel'] === 'lively'
                        ? body['banterLevel']
                        : undefined,
                    pushbackLevel: body['pushbackLevel'] === 'gentle' ||
                        body['pushbackLevel'] === 'candid' ||
                        body['pushbackLevel'] === 'sharp'
                        ? body['pushbackLevel']
                        : undefined,
                    userPortrait: typeof body['userPortrait'] === 'string' ? body['userPortrait'] : undefined,
                    portraitLocked: typeof body['portraitLocked'] === 'boolean' ? body['portraitLocked'] : undefined,
                });
                sendJson(res, 200, { profile });
                return;
            }
            if (method === 'POST' && pathname === '/api/soul/import-md') {
                const body = await readJsonBody(req);
                const personaId = typeof body['personaId'] === 'string' && body['personaId'].trim()
                    ? body['personaId'].trim()
                    : this.service.getActivePersona();
                const markdown = typeof body['markdown'] === 'string' ? body['markdown'] : '';
                if (!markdown.trim()) {
                    sendJson(res, 400, { error: 'markdown content is required' });
                    return;
                }
                const profile = this.service.importSoulMarkdown(personaId, markdown);
                sendJson(res, 200, { profile });
                return;
            }
            if (method === 'GET' && pathname === '/api/soul/export-md') {
                const personaId = (parsedUrl.searchParams.get('persona') ?? '').trim() || this.service.getActivePersona();
                const md = this.service.exportSoulMarkdown(personaId, lang);
                res.statusCode = 200;
                res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
                res.setHeader('Content-Disposition', 'attachment; filename="SOUL.md"');
                res.end(md);
                return;
            }
            if (method === 'POST' && pathname === '/api/soul/crystallize') {
                const body = await readJsonBody(req);
                const personaId = typeof body['personaId'] === 'string' && body['personaId'].trim()
                    ? body['personaId'].trim()
                    : this.service.getActivePersona();
                const result = this.service.crystallizeSoul(personaId, { force: true });
                sendJson(res, 200, result);
                return;
            }
            if (method === 'POST' && pathname === '/api/soul/portrait') {
                const body = await readJsonBody(req);
                const personaId = typeof body['personaId'] === 'string' && body['personaId'].trim()
                    ? body['personaId'].trim()
                    : this.service.getActivePersona();
                const profile = await this.service.regenerateSoulPortrait(personaId, {
                    useLlm: Boolean(body['useLlm']),
                });
                sendJson(res, 200, { profile });
                return;
            }
            if (method === 'POST' && pathname === '/api/soul/traits') {
                const body = await readJsonBody(req);
                const personaId = typeof body['personaId'] === 'string' && body['personaId'].trim()
                    ? body['personaId'].trim()
                    : this.service.getActivePersona();
                const text = typeof body['text'] === 'string' ? body['text'].trim() : '';
                if (!text) {
                    sendJson(res, 400, { message: lang === 'en' ? 'Trait text cannot be empty.' : '请先填写性格印记内容。' });
                    return;
                }
                const profile = this.service.addSoulTrait(personaId, text);
                sendJson(res, 201, { profile });
                return;
            }
            const soulTraitMatch = pathname.match(/^\/api\/soul\/traits\/([^/]+)$/);
            if (soulTraitMatch && method === 'DELETE') {
                const traitId = decodeURIComponent(soulTraitMatch[1]);
                const personaId = (parsedUrl.searchParams.get('persona') ?? '').trim() || this.service.getActivePersona();
                const profile = this.service.removeSoulTrait(personaId, traitId);
                sendJson(res, 200, { profile });
                return;
            }
            if (method === 'POST' && pathname === '/api/soul/highlights') {
                const body = await readJsonBody(req);
                const content = typeof body['content'] === 'string' ? body['content'].trim() : '';
                if (!content) {
                    sendJson(res, 400, { message: lang === 'en' ? 'Content cannot be empty.' : '请先填写内容。' });
                    return;
                }
                const personaId = typeof body['personaId'] === 'string' && body['personaId'].trim()
                    ? body['personaId'].trim()
                    : this.service.getActivePersona();
                const folderKey = this.resolveFolderKey(typeof body['folderKey'] === 'string' ? body['folderKey'] : undefined);
                const isGlobal = folderKey === 'global';
                const rawTtl = Number(body['ttlDays']);
                const ttlDays = Number.isFinite(rawTtl) && rawTtl > 0 ? Math.round(rawTtl) : null;
                const title = deriveFriendlyTitle(typeof body['title'] === 'string' ? body['title'] : undefined, content);
                const saved = await this.service.save({
                    tier: 'L2',
                    category: 'experience',
                    scope: isGlobal ? 'global' : 'workspace',
                    workspaceId: isGlobal ? 'global' : folderKey,
                    projectKey: isGlobal ? null : this.resolveFolderProjectKey(folderKey),
                    personaId,
                    title,
                    content,
                    tags: ['soul-highlight'],
                    ttlDays,
                    sourceKind: 'user_confirmed',
                    confirmed: true,
                });
                sendJson(res, 201, { id: saved.record.id, item: saved.record });
                return;
            }
            if (method === 'GET' && pathname === '/api/usage') {
                const [models, usage] = await Promise.all([
                    this.service.listAvailableModels(false),
                    Promise.resolve(this.service.getLlmUsage(40)),
                ]);
                sendJson(res, 200, { ...usage, availableModels: models });
                return;
            }
            if (method === 'GET' && pathname === '/api/models') {
                const force = parsedUrl.searchParams.get('refresh') === '1';
                const models = await this.service.listAvailableModels(force);
                const usage = this.service.getLlmUsage(1);
                sendJson(res, 200, {
                    models,
                    selectedModel: usage.selectedModel,
                    activeModel: usage.currentModel,
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/smart-model') {
                const body = await readJsonBody(req);
                const provider = typeof body['provider'] === 'string' ? body['provider'].trim() : '';
                const model = typeof body['model'] === 'string' ? body['model'].trim() : '';
                const next = provider && model ? this.service.setSmartModel({ provider, model }) : this.service.setSmartModel(null);
                sendJson(res, 200, {
                    selectedModel: next,
                    message: next
                        ? lang === 'en'
                            ? `Assistant model set to: ${next.model}`
                            : `已切换辅助模型：${next.model}`
                        : lang === 'en'
                            ? 'Set to follow active session model.'
                            : '已设为跟随当前会话模型。',
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/usage/reset') {
                this.service.resetLlmUsage();
                sendJson(res, 200, {
                    ok: true,
                    message: lang === 'en' ? 'Usage history cleared.' : '已清空用量记录。',
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/personas') {
                const body = await readJsonBody(req);
                const nameZh = typeof body['nameZh'] === 'string' ? body['nameZh'].trim() : '';
                if (!nameZh) {
                    sendJson(res, 400, { message: lang === 'en' ? 'Please enter a config name.' : '请先填写配置名称。' });
                    return;
                }
                const icon = typeof body['icon'] === 'string' ? body['icon'].trim() : '';
                const nameEn = typeof body['nameEn'] === 'string' && body['nameEn'].trim() ? body['nameEn'].trim() : nameZh;
                const persona = this.service.createPersona({ icon, nameZh, nameEn });
                if (body['activate'] === true) {
                    this.service.setActivePersona(persona.id);
                }
                sendJson(res, 201, { persona });
                return;
            }
            if (method === 'POST' && pathname === '/api/personas/active') {
                const body = await readJsonBody(req);
                const personaId = typeof body['personaId'] === 'string' ? body['personaId'].trim() : 'general';
                const persona = this.service.setActivePersona(personaId);
                sendJson(res, 200, { persona });
                return;
            }
            const personaDelMatch = pathname.match(/^\/api\/personas\/([^/]+)$/);
            if (method === 'DELETE' && personaDelMatch) {
                const id = decodeURIComponent(personaDelMatch[1]);
                const ok = this.service.deletePersona(id);
                if (!ok) {
                    sendJson(res, 400, {
                        message: lang === 'en' ? 'Default config cannot be deleted.' : '默认配置不可删除。',
                    });
                    return;
                }
                sendJson(res, 200, { ok: true, activePersona: this.service.getActivePersona() });
                return;
            }
            const habitMatch = pathname.match(/^\/api\/habits\/([^/]+)\/resolve$/);
            if (method === 'POST' && habitMatch) {
                const key = decodeURIComponent(habitMatch[1]);
                const body = await readJsonBody(req);
                const decision = body['decision'] === 'accept' ? 'accept' : 'dismiss';
                const result = await this.service.resolveHabitSuggestion(key, decision);
                sendJson(res, 200, result);
                return;
            }
            const conflictMatch = pathname.match(/^\/api\/conflicts\/([^/]+)\/resolve$/);
            if (method === 'POST' && conflictMatch) {
                const id = decodeURIComponent(conflictMatch[1]);
                const body = await readJsonBody(req);
                const decision = body['decision'] === 'keep_left' || body['decision'] === 'keep_right' ? body['decision'] : 'keep_both';
                const resolved = this.service.resolveRuleConflict(id, decision);
                if (!resolved) {
                    sendJson(res, 404, { message: lang === 'en' ? 'Clash record not found.' : '找不到这条冲突记录。' });
                    return;
                }
                sendJson(res, 200, { conflict: resolved });
                return;
            }
            if (method === 'GET' && pathname === '/api/memories') {
                const folderKey = this.resolveFolderKey(parsedUrl.searchParams.get('folder'));
                const group = parsedUrl.searchParams.get('group') ?? 'permanent';
                const q = (parsedUrl.searchParams.get('q') ?? '').trim();
                const sessionParam = (parsedUrl.searchParams.get('session') ?? '').trim() || null;
                const onlyThisChat = parsedUrl.searchParams.get('onlyThisChat') === '1';
                const isGlobalOnly = folderKey === 'global';
                const projectKey = isGlobalOnly ? null : this.resolveFolderProjectKey(folderKey);
                const selectedSession = sessionParam ? this.service.getSessionSettings(sessionParam) : null;
                const activePersona = selectedSession?.personaOverride ?? this.service.getActivePersona();
                const folderNames = this.getFolderNameMap(lang);
                const sessionTitles = this.getSessionTitleMap();
                const personas = this.getPersonaMap();
                const now = Date.now();
                const rawLimit = Number(parsedUrl.searchParams.get('limit'));
                const pageLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.floor(rawLimit)) : 50;
                const rawOffset = Number(parsedUrl.searchParams.get('offset'));
                const pageOffset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
                if (q.length > 0) {
                    const hits = await this.service.search({
                        query: q,
                        workspaceId: isGlobalOnly ? 'global' : folderKey,
                        projectKey,
                        personaId: activePersona,
                        sessionId: isGlobalOnly ? null : sessionParam,
                        onlySessionMemories: !isGlobalOnly && onlyThisChat && Boolean(sessionParam),
                        scope: isGlobalOnly ? 'global' : 'all',
                        includePaused: true,
                        limit: 30,
                        recordHits: false,
                    });
                    const mapped = hits.map(h => this.toFriendlyCard(h.record, folderNames, personas, now, lang, h.score, sessionTitles, activePersona));
                    sendJson(res, 200, {
                        items: mapped.slice(pageOffset, pageOffset + pageLimit),
                        total: mapped.length,
                        hasMore: pageOffset + pageLimit < mapped.length,
                    });
                    return;
                }
                let records;
                if (group === 'trash') {
                    records = this.service.list({
                        workspaceId: isGlobalOnly ? undefined : folderKey,
                        sessionId: isGlobalOnly ? null : sessionParam,
                        onlySessionMemories: !isGlobalOnly && onlyThisChat && Boolean(sessionParam),
                        status: 'trashed',
                        scope: isGlobalOnly ? 'global' : 'all',
                        limit: 500,
                    });
                }
                else if (group === 'pitfalls') {
                    records = this.service.list({
                        workspaceId: isGlobalOnly ? undefined : folderKey,
                        projectKey,
                        personaId: activePersona,
                        sessionId: isGlobalOnly ? null : sessionParam,
                        onlySessionMemories: !isGlobalOnly && onlyThisChat && Boolean(sessionParam),
                        category: 'pitfall',
                        status: 'active',
                        scope: isGlobalOnly ? 'global' : 'all',
                        includePaused: true,
                        limit: 500,
                    });
                }
                else {
                    records = this.service
                        .list({
                        workspaceId: isGlobalOnly ? undefined : folderKey,
                        projectKey,
                        personaId: activePersona,
                        sessionId: isGlobalOnly ? null : sessionParam,
                        onlySessionMemories: !isGlobalOnly && onlyThisChat && Boolean(sessionParam),
                        tier: groupToTier(group),
                        status: 'active',
                        scope: isGlobalOnly ? 'global' : 'all',
                        includePaused: true,
                        limit: 500,
                    })
                        .filter(r => r.category !== 'pitfall');
                }
                const tagFilter = (parsedUrl.searchParams.get('tag') ?? '').trim();
                const filteredRecords = tagFilter
                    ? records.filter(r => r.tags.some(t => t.toLowerCase() === tagFilter.toLowerCase()))
                    : records;
                const total = filteredRecords.length;
                const pageSlice = filteredRecords.slice(pageOffset, pageOffset + pageLimit);
                sendJson(res, 200, {
                    items: pageSlice.map(r => this.toFriendlyCard(r, folderNames, personas, now, lang, undefined, sessionTitles, activePersona)),
                    total,
                    hasMore: pageOffset + pageSlice.length < total,
                });
                return;
            }
            if (method === 'GET' && pathname === '/api/preview') {
                const folderKey = this.resolveFolderKey(parsedUrl.searchParams.get('folder'));
                const q = (parsedUrl.searchParams.get('q') ?? '').trim();
                const sessionParam = (parsedUrl.searchParams.get('session') ?? '').trim() || null;
                const isGlobalOnly = folderKey === 'global';
                const selectedSession = sessionParam ? this.service.getSessionSettings(sessionParam) : null;
                const memoryPaused = Boolean(selectedSession?.memoryPaused);
                const activePersona = selectedSession?.personaOverride ?? this.service.getActivePersona();
                const folderNames = this.getFolderNameMap(lang);
                const sessionTitles = this.getSessionTitleMap();
                const personas = this.getPersonaMap();
                const now = Date.now();
                const personaObj = personas.get(activePersona);
                const activePersonaLabel = personaObj
                    ? lang === 'en' ? personaObj.nameEn : personaObj.nameZh
                    : activePersona;
                const folderLabel = isGlobalOnly
                    ? lang === 'en'
                        ? 'All workspaces'
                        : '全部工作区'
                    : folderNames.get(folderKey) ?? folderKey;
                if (!this.service.getMasterEnabled()) {
                    sendJson(res, 200, {
                        activePersonaLabel,
                        folderLabel,
                        masterPaused: true,
                        memoryPaused: false,
                        pinnedItems: [],
                        workingItems: [],
                        recalledItems: [],
                        recentSessions: [],
                        totalCount: 0,
                    });
                    return;
                }
                if (memoryPaused) {
                    sendJson(res, 200, {
                        activePersonaLabel,
                        folderLabel,
                        masterPaused: false,
                        memoryPaused: true,
                        pinnedItems: [],
                        workingItems: [],
                        recalledItems: [],
                        recentSessions: [],
                        totalCount: 0,
                    });
                    return;
                }
                const projectKey = isGlobalOnly ? null : this.resolveFolderProjectKey(folderKey);
                const pinned = this.service
                    .list({
                    workspaceId: isGlobalOnly ? undefined : folderKey,
                    projectKey,
                    personaId: activePersona,
                    sessionId: sessionParam,
                    tier: 'L0',
                    status: 'active',
                    scope: isGlobalOnly ? 'global' : 'all',
                    limit: 50,
                })
                    .filter(r => r.category !== 'pitfall');
                const working = this.service
                    .list({
                    workspaceId: isGlobalOnly ? undefined : folderKey,
                    projectKey,
                    personaId: activePersona,
                    sessionId: sessionParam,
                    tier: 'L1',
                    status: 'active',
                    scope: isGlobalOnly ? 'global' : 'all',
                    limit: 50,
                })
                    .filter(r => r.category !== 'pitfall');
                let recalled = [];
                if (q.length > 0) {
                    const hits = await this.service.search({
                        query: q,
                        workspaceId: isGlobalOnly ? undefined : folderKey,
                        projectKey,
                        personaId: activePersona,
                        sessionId: sessionParam,
                        tiers: ['L1', 'L2'],
                        scope: isGlobalOnly ? 'global' : 'all',
                        limit: 6,
                        recordHits: false,
                    });
                    recalled = hits.map(h => {
                        const card = this.toFriendlyCard(h.record, folderNames, personas, now, lang, h.score, sessionTitles, activePersona);
                        let matchReason;
                        if (h.breakdown.phoneticFallback) {
                            matchReason = lang === 'en' ? 'Sound-alike match' : '同音匹配';
                        }
                        else if (h.breakdown.retrievalLayer === 'semantic_proposal') {
                            matchReason = lang === 'en' ? 'Semantic match' : '语义联想';
                        }
                        else {
                            matchReason = lang === 'en' ? 'Keyword match' : '关键词命中';
                        }
                        return { ...card, matchReason };
                    });
                    if (recalled.length === 0 && typeof this.service.recallFallbackForPreview === 'function') {
                        const fallbackItems = await this.service.recallFallbackForPreview({
                            query: q,
                            workspaceId: isGlobalOnly ? undefined : folderKey,
                            personaId: activePersona,
                            sessionId: sessionParam,
                            scope: isGlobalOnly ? 'global' : 'all',
                            limit: 6,
                        });
                        recalled = fallbackItems.map(r => ({
                            ...this.toFriendlyCard(r, folderNames, personas, now, lang, 0.15, sessionTitles, activePersona),
                            matchReason: lang === 'en' ? 'Broad intent match' : '意图匹配',
                        }));
                    }
                }
                const recentSessions = this.service.getReferenceChatHistory()
                    ? this.service
                        .listRecentSessionSummaries({
                        workspaceId: isGlobalOnly ? undefined : folderKey,
                        excludeSessionId: sessionParam,
                        limit: 5,
                        maxAgeDays: 14,
                        now,
                    })
                        .map(s => ({
                        session: s,
                        cleaned: cleanSessionSummaryText(s.summary ?? ''),
                    }))
                        .filter(item => !isNoiseSessionSummary(item.cleaned))
                        .map(({ session: s, cleaned }) => ({
                        sessionId: s.sessionId,
                        folderKey: s.workspaceId,
                        title: humanizeMaskedText(s.title, lang),
                        summary: humanizeMaskedText(cleaned, lang),
                        rawSummary: s.summary ?? '',
                        lastSeenAt: s.lastSeenAt,
                    }))
                    : [];
                const previewPinnedText = this.service.renderPinnedSection(isGlobalOnly ? this.service.workspaceId : folderKey, activePersona, sessionParam ?? undefined);
                const previewWorkingText = this.service.renderWorkingContext(isGlobalOnly ? this.service.workspaceId : folderKey, activePersona, sessionParam ?? undefined);
                const previewCap = Math.max(1, this.config.budgets.pinnedTokens + this.config.budgets.workingTokens);
                const previewBreakdown = computeInjectionBreakdown(previewPinnedText, previewWorkingText, previewCap);
                sendJson(res, 200, {
                    activePersonaLabel,
                    folderLabel,
                    memoryPaused: false,
                    pinnedItems: pinned.map(r => this.toFriendlyCard(r, folderNames, personas, now, lang, undefined, sessionTitles, activePersona)),
                    workingItems: working.map(r => this.toFriendlyCard(r, folderNames, personas, now, lang, undefined, sessionTitles, activePersona)),
                    recalledItems: recalled,
                    recentSessions,
                    soulBlock: humanizeMaskedText(previewBreakdown.soulText, lang),
                    injectionSummary: {
                        usedTokens: previewBreakdown.usedTokens,
                        capTokens: previewBreakdown.capTokens,
                        percent: previewBreakdown.percent,
                        soulTokens: previewBreakdown.soulTokens,
                        rulesTokens: previewBreakdown.rulesTokens,
                        workingNotesTokens: previewBreakdown.workingNotesTokens,
                        topicMapTokens: previewBreakdown.topicMapTokens,
                        recentSessionsTokens: previewBreakdown.recentSessionsTokens,
                        deadEndsTokens: previewBreakdown.deadEndsTokens,
                    },
                    rawInjectedText: humanizeMaskedText([previewPinnedText, previewWorkingText].filter(Boolean).join('\n\n'), lang),
                    totalCount: pinned.length + working.length + recalled.length,
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/review-setting') {
                const body = await readJsonBody(req);
                const enabled = this.service.setReviewBeforeSave(Boolean(body['enabled']));
                sendJson(res, 200, { reviewBeforeSave: enabled });
                return;
            }
            if (method === 'POST' && pathname === '/api/reviews/approve-all') {
                const result = await this.service.approveAllPendingReviews();
                sendJson(res, 200, {
                    approvedCount: result.approvedCount,
                    message: lang === 'en'
                        ? `Saved ${result.approvedCount} item(s).`
                        : `已保存 ${result.approvedCount} 条。`,
                });
                return;
            }
            const reviewMatch = pathname.match(/^\/api\/reviews\/([^/]+)\/resolve$/);
            if (method === 'POST' && reviewMatch) {
                const reviewId = decodeURIComponent(reviewMatch[1]);
                const body = await readJsonBody(req);
                const decision = body['decision'] === 'approve' ? 'approve' : 'reject';
                const resReview = await this.service.resolvePendingReview(reviewId, decision);
                sendJson(res, 200, {
                    approved: resReview.approved,
                    message: resReview.approved
                        ? lang === 'en'
                            ? 'Saved.'
                            : '已保存。'
                        : lang === 'en'
                            ? 'Skipped.'
                            : '已忽略。',
                });
                return;
            }
            if (method === 'GET' && pathname === '/api/export') {
                const format = parsedUrl.searchParams.get('format') === 'md' ? 'md' : 'json';
                const rawScope = (parsedUrl.searchParams.get('scope') ?? '').trim();
                const rawFolder = (parsedUrl.searchParams.get('folder') ?? '').trim();
                const folderKey = this.resolveFolderKey(rawFolder || undefined);
                const wsArg = folderKey === 'global' ? 'global' : folderKey;
                if (format === 'md') {
                    const md = this.service.exportMarkdown(wsArg, lang);
                    res.writeHead(200, {
                        'Content-Type': 'text/markdown; charset=utf-8',
                        'Content-Disposition': 'attachment; filename="ai-memory-notes.md"',
                        'Cache-Control': 'no-store',
                    });
                    res.end(md);
                    return;
                }
                const isFullExport = rawScope === 'all' || rawFolder === 'all' || (!rawFolder && rawScope !== 'current');
                const json = isFullExport
                    ? this.service.exportJson()
                    : this.service.exportJson(rawFolder === 'global' ? 'global' : wsArg);
                const filename = isFullExport
                    ? 'memory-cortex-full-backup.json'
                    : 'memory-cortex-workspace-backup.json';
                res.writeHead(200, {
                    'Content-Type': 'application/json; charset=utf-8',
                    'Content-Disposition': `attachment; filename="${filename}"`,
                    'Cache-Control': 'no-store',
                });
                res.end(json);
                return;
            }
            if (method === 'POST' && pathname === '/api/import') {
                const body = await readJsonBody(req);
                const jsonText = typeof body['jsonText'] === 'string' ? body['jsonText'] : '';
                if (!jsonText.trim()) {
                    sendJson(res, 400, {
                        message: lang === 'en' ? 'Backup file is empty.' : '备份文件是空的，请重新选择。',
                    });
                    return;
                }
                const result = await this.service.importJson(jsonText);
                sendJson(res, 200, {
                    imported: result.imported,
                    skipped: result.skipped,
                    message: lang === 'en'
                        ? `Imported ${result.imported} item(s)${result.skipped > 0 ? ` (${result.skipped} skipped)` : ''}.`
                        : `已导入 ${result.imported} 条记忆${result.skipped > 0 ? `（跳过 ${result.skipped} 条重复或无效项）` : ''}。`,
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/memories') {
                const body = await readJsonBody(req);
                const content = typeof body['content'] === 'string' ? body['content'].trim() : '';
                if (!content) {
                    sendJson(res, 400, {
                        message: lang === 'en' ? 'Content cannot be empty.' : '请先填写内容。',
                    });
                    return;
                }
                const group = typeof body['group'] === 'string' ? body['group'] : 'permanent';
                const isPitfall = group === 'pitfalls';
                const pitfallTrigger = typeof body['pitfallTrigger'] === 'string' ? body['pitfallTrigger'].trim() : null;
                const pitfallFix = typeof body['pitfallFix'] === 'string' ? body['pitfallFix'].trim() : null;
                const title = deriveFriendlyTitle(typeof body['title'] === 'string' ? body['title'] : undefined, pitfallTrigger || content);
                const tier = groupToTier(group);
                const folderKey = this.resolveFolderKey(typeof body['folderKey'] === 'string' ? body['folderKey'] : undefined);
                const scopeChoice = body['scope'] === 'global' || folderKey === 'global' ? 'global' : 'workspace';
                const personaId = typeof body['personaId'] === 'string' && body['personaId'].trim()
                    ? body['personaId'].trim()
                    : this.service.getActivePersona();
                const category = isPitfall ? 'pitfall' : tier === 'L0' ? 'rule' : tier === 'L1' ? 'decision' : 'experience';
                const sessionIdBody = typeof body['sessionId'] === 'string' && body['sessionId'].trim() ? body['sessionId'].trim() : null;
                const sessionOnly = body['scope'] === 'chat' || (body['sessionOnly'] === true && Boolean(sessionIdBody));
                const tags = parseInputTags(body['tags']);
                const rawTtl = Number(body['ttlDays']);
                const ttlDays = Number.isFinite(rawTtl) && rawTtl > 0 ? Math.round(rawTtl) : null;
                const result = await this.service.save({
                    title,
                    content,
                    tier,
                    category,
                    scope: sessionOnly ? (folderKey === 'global' ? 'global' : 'workspace') : scopeChoice,
                    workspaceId: scopeChoice === 'global' ? 'global' : folderKey,
                    projectKey: scopeChoice === 'workspace' && !sessionOnly
                        ? this.resolveFolderProjectKey(folderKey)
                        : null,
                    personaId,
                    pitfallTrigger: isPitfall ? pitfallTrigger : null,
                    pitfallFix: isPitfall ? pitfallFix : null,
                    tags,
                    sourceSessionId: sessionIdBody,
                    sessionOnly: sessionOnly && Boolean(sessionIdBody),
                    ttlDays: tier === 'L0' ? null : ttlDays,
                    confidence: tier === 'L0' ? 1.0 : 0.85,
                    importance: tier === 'L0' ? 2.0 : 1.0,
                });
                const redactionTotal = result.redactions.reduce((sum, f) => sum + f.count, 0);
                const privacyNotice = redactionTotal > 0
                    ? lang === 'en'
                        ? `Masked ${redactionTotal} secret(s) before saving.`
                        : `已将 ${redactionTotal} 处敏感信息脱敏后保存。`
                    : null;
                const folderNames = this.getFolderNameMap(lang);
                const personas = this.getPersonaMap();
                sendJson(res, 201, {
                    item: this.toFriendlyCard(result.record, folderNames, personas, Date.now(), lang, undefined, undefined, this.service.getActivePersona()),
                    privacyNotice,
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/tidy') {
                const body = await readJsonBody(req);
                const folderKey = this.resolveFolderKey(typeof body['folderKey'] === 'string' ? body['folderKey'] : undefined);
                const report = this.service.tidy(folderKey === 'global' ? undefined : folderKey);
                let message;
                if (lang === 'en') {
                    const parts = [];
                    if (report.merged > 0)
                        parts.push(`merged ${report.merged} duplicate(s)`);
                    if (report.archived > 0)
                        parts.push(`archived ${report.archived} stale item(s)`);
                    if (report.purged > 0)
                        parts.push(`purged ${report.purged} expired item(s)`);
                    message = parts.length > 0 ? `Cleanup complete: ${parts.join(', ')}.` : 'Nothing to clean up.';
                }
                else {
                    const parts = [];
                    if (report.merged > 0)
                        parts.push(`合并 ${report.merged} 条重复`);
                    if (report.archived > 0)
                        parts.push(`归档 ${report.archived} 条过期`);
                    if (report.purged > 0)
                        parts.push(`清理 ${report.purged} 条回收站过期项`);
                    message = parts.length > 0 ? `去重清理完成：${parts.join('，')}。` : '当前无需清理。';
                }
                sendJson(res, 200, { report, message });
                return;
            }
            if (method === 'POST' && pathname === '/api/privacy') {
                const body = await readJsonBody(req);
                const enabled = typeof body['enabled'] === 'boolean' ? body['enabled'] : undefined;
                const strictBlock = typeof body['strictBlock'] === 'boolean' ? body['strictBlock'] : undefined;
                const next = this.service.setPrivacyPolicy({
                    enabled,
                    mode: strictBlock === undefined ? undefined : strictBlock ? 'reject' : 'redact',
                });
                sendJson(res, 200, {
                    enabled: next.enabled,
                    strictBlock: next.mode === 'reject',
                    totalRedactions: next.totalRedactions,
                });
                return;
            }
            const memMatch = pathname.match(/^\/api\/memories\/([^/]+)(?:\/(pin|pause|history|rollback|restore|confirm))?$/);
            if (memMatch) {
                const id = decodeURIComponent(memMatch[1]);
                const action = memMatch[2];
                const folderNames = this.getFolderNameMap(lang);
                const personas = this.getPersonaMap();
                if (method === 'PUT' && !action) {
                    const body = await readJsonBody(req);
                    const existing = this.service.getById(id);
                    if (!existing) {
                        sendJson(res, 404, { message: lang === 'en' ? 'Memory not found.' : '找不到这条记忆，可能已经被删除了。' });
                        return;
                    }
                    const newContent = typeof body['content'] === 'string' ? body['content'].trim() : existing.content;
                    if (!newContent) {
                        sendJson(res, 400, { message: lang === 'en' ? 'Content cannot be empty.' : '内容不能为空。' });
                        return;
                    }
                    const newTitle = deriveFriendlyTitle(typeof body['title'] === 'string' ? body['title'] : existing.title, newContent);
                    const newTier = typeof body['group'] === 'string' ? groupToTier(body['group']) : existing.tier;
                    const folderKey = this.resolveFolderKey(typeof body['folderKey'] === 'string' ? body['folderKey'] : undefined);
                    const newScope = body['scope'] === 'global'
                        ? 'global'
                        : body['scope'] === 'folder' || body['scope'] === 'chat'
                            ? 'workspace'
                            : existing.scope;
                    const newPersonaId = typeof body['personaId'] === 'string' ? body['personaId'] : existing.personaId;
                    const sessionIdBody = typeof body['sessionId'] === 'string' && body['sessionId'].trim() ? body['sessionId'].trim() : null;
                    const newSessionOnly = body['scope'] === 'chat'
                        ? true
                        : body['scope'] === 'global' || body['scope'] === 'folder'
                            ? false
                            : existing.sessionOnly;
                    const hasTtlField = body['ttlDays'] !== undefined;
                    const rawTtl = hasTtlField ? Number(body['ttlDays']) : NaN;
                    const newExpiresAt = !hasTtlField
                        ? undefined
                        : newTier === 'L0' || !Number.isFinite(rawTtl) || rawTtl <= 0
                            ? null
                            : Date.now() + Math.round(rawTtl) * 86_400_000;
                    const resUpdate = await this.service.correct({
                        targetId: id,
                        newTitle,
                        newContent,
                        newTier,
                        newScope,
                        newPersonaId,
                        newSessionOnly,
                        newSourceSessionId: newSessionOnly ? (sessionIdBody ?? existing.sourceSessionId) : existing.sourceSessionId,
                        newPitfallTrigger: typeof body['pitfallTrigger'] === 'string' ? body['pitfallTrigger'] : undefined,
                        newPitfallFix: typeof body['pitfallFix'] === 'string' ? body['pitfallFix'] : undefined,
                        sourceKind: 'user_confirmed',
                        confirmed: true,
                        tags: body['tags'] !== undefined ? parseInputTags(body['tags']) : undefined,
                        newExpiresAt,
                        workspaceId: newScope === 'global'
                            ? 'global'
                            : folderKey !== 'global'
                                ? folderKey
                                : existing.workspaceId !== 'global'
                                    ? existing.workspaceId
                                    : this.service.workspaceId,
                        reason: 'Edited via visual panel',
                    });
                    const redactionTotal = resUpdate.redactions.reduce((sum, f) => sum + f.count, 0);
                    const privacyNotice = redactionTotal > 0
                        ? lang === 'en'
                            ? `Masked ${redactionTotal} secret(s) before saving.`
                            : `已将修改内容中的 ${redactionTotal} 处敏感信息脱敏后保存。`
                        : null;
                    sendJson(res, 200, {
                        item: this.toFriendlyCard(resUpdate.record, folderNames, personas, Date.now(), lang, undefined, undefined, this.service.getActivePersona()),
                        privacyNotice,
                    });
                    return;
                }
                if (method === 'POST' && action === 'pause') {
                    const body = await readJsonBody(req);
                    const paused = Boolean(body['paused']);
                    const updated = this.service.setMemoryPaused(id, paused);
                    if (!updated) {
                        sendJson(res, 404, { message: lang === 'en' ? 'Memory not found.' : '找不到这条记忆。' });
                        return;
                    }
                    sendJson(res, 200, {
                        item: this.toFriendlyCard(updated, folderNames, personas, Date.now(), lang, undefined, undefined, this.service.getActivePersona()),
                        message: paused
                            ? lang === 'en'
                                ? 'Paused.'
                                : '已暂停。'
                            : lang === 'en'
                                ? 'Resumed.'
                                : '已恢复。',
                    });
                    return;
                }
                if (method === 'POST' && action === 'pin') {
                    const existing = this.service.getById(id);
                    if (!existing) {
                        sendJson(res, 404, { message: lang === 'en' ? 'Memory not found.' : '未找到该条记录。' });
                        return;
                    }
                    const becomingPermanent = existing.tier !== 'L0';
                    const updated = await this.service.correct({
                        targetId: id,
                        newTitle: existing.title,
                        newContent: existing.content,
                        newTier: becomingPermanent ? 'L0' : 'L1',
                        reason: becomingPermanent ? 'Promoted to always-on rule' : 'Moved back to project notes',
                    });
                    sendJson(res, 200, {
                        item: this.toFriendlyCard(updated.record, folderNames, personas, Date.now(), lang, undefined, undefined, this.service.getActivePersona()),
                        message: becomingPermanent
                            ? lang === 'en'
                                ? 'Moved to Always-On Rules.'
                                : '已设为常驻规则。'
                            : lang === 'en'
                                ? 'Moved back to Workspace Notes.'
                                : '已移回工作区备忘。',
                    });
                    return;
                }
                if (method === 'GET' && action === 'history') {
                    const chain = this.service.getVersionChain(id);
                    if (chain.length === 0) {
                        sendJson(res, 404, { message: lang === 'en' ? 'No history found.' : '找不到这条记忆的历史记录。' });
                        return;
                    }
                    sendJson(res, 200, {
                        versions: chain.map((rec, idx) => ({
                            id: rec.id,
                            versionNumber: idx + 1,
                            title: humanizeMaskedText(rec.title, lang),
                            content: humanizeMaskedText(rec.content, lang),
                            isCurrent: rec.status === 'active',
                            updatedAt: rec.updatedAt,
                        })),
                    });
                    return;
                }
                if (method === 'POST' && action === 'rollback') {
                    const restored = this.service.rollback(id, 'Restored earlier version in UI');
                    if (!restored) {
                        sendJson(res, 404, { message: lang === 'en' ? 'Unable to restore earlier version.' : '这条记忆暂时无法恢复到旧版本。' });
                        return;
                    }
                    sendJson(res, 200, {
                        item: this.toFriendlyCard(restored, folderNames, personas, Date.now(), lang, undefined, undefined, this.service.getActivePersona()),
                        message: lang === 'en' ? 'Restored the selected version.' : '已恢复为所选版本。',
                    });
                    return;
                }
                if (method === 'DELETE' && !action) {
                    const permanent = parsedUrl.searchParams.get('permanent') === '1';
                    if (permanent) {
                        sendJson(res, 200, { removed: this.service.purgeTrash(id) });
                        return;
                    }
                    const ok = this.service.forget(id, 'Deleted in UI');
                    if (!ok) {
                        sendJson(res, 404, { message: lang === 'en' ? 'Memory not found.' : '找不到这条记忆或已经在回收站里了。' });
                        return;
                    }
                    sendJson(res, 200, { ok: true });
                    return;
                }
                if (method === 'POST' && action === 'restore') {
                    const restored = this.service.restore(id);
                    if (!restored) {
                        sendJson(res, 404, { message: lang === 'en' ? 'Memory not found in Trash.' : '回收站里找不到这条记忆。' });
                        return;
                    }
                    sendJson(res, 200, {
                        item: this.toFriendlyCard(restored, folderNames, personas, Date.now(), lang, undefined, undefined, this.service.getActivePersona()),
                    });
                    return;
                }
                if (method === 'POST' && action === 'confirm') {
                    const existing = this.service.getById(id);
                    if (!existing) {
                        sendJson(res, 404, { message: lang === 'en' ? 'Memory not found.' : '找不到这条记忆。' });
                        return;
                    }
                    const confirmed = await this.service.correct({
                        targetId: id, newTitle: existing.title, newContent: existing.content, newSummary: existing.summary,
                        newTier: existing.tier, newScope: existing.scope, newPersonaId: existing.personaId,
                        newSessionOnly: existing.sessionOnly, newSourceSessionId: existing.sourceSessionId,
                        newPitfallTrigger: existing.pitfallTrigger, newPitfallFix: existing.pitfallFix,
                        tags: [...existing.tags], reason: 'Confirmed from visual memory panel',
                        sourceKind: 'user_confirmed', confirmed: true,
                    });
                    sendJson(res, 200, { item: confirmed.record });
                    return;
                }
            }
            sendJson(res, 404, { message: lang === 'en' ? 'Page not found.' : '找不到你要访问的页面。' });
        }
        catch (err) {
            if (err instanceof PrivacyInterceptError) {
                const sample = err.findings[0]?.preview;
                const hintZh = sample ? `（例如 ${sample}）` : '';
                const hintEn = sample ? ` (e.g. ${sample})` : '';
                sendJson(res, 422, {
                    blockedByPrivacy: true,
                    message: lang === 'en'
                        ? `Privacy block: detected a possible password or secret key${hintEn}. It was not saved. Remove the secret or turn off blocking to mask it automatically.`
                        : `隐私保护拦截：检测到疑似密码或密钥${hintZh}，已阻止写入。请移除敏感信息，或关闭「检测到敏感信息时直接拦截」改为自动脱敏。`,
                });
                return;
            }
            sendJson(res, 500, {
                message: lang === 'en' ? 'Something went wrong — please refresh and try again.' : '刚才操作遇到了一点小问题，请刷新页面后再试一次。',
            });
        }
    }
}
//# sourceMappingURL=webui.js.map