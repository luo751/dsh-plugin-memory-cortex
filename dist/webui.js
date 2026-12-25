import { createServer } from 'node:http';
import { computeDuplicateSimilarity, computeEffectiveConfidence } from './metabolism.js';
import { PrivacyInterceptError } from './privacy.js';
import { estimateTokens } from './tokenizer.js';
import { renderWebUiHtml } from './webui-page.js';
const RULE_TEMPLATES = [
    {
        id: 'concise_direct',
        icon: '',
        group: 'permanent',
        titleZh: '回答简短直接',
        titleEn: 'Concise & direct answers',
        descZh: '先说结论，少说客套和铺垫',
        descEn: 'Lead with the main point and skip filler',
        contentZh: '回答尽量简短直接，先说结论，少说客套话。',
        contentEn: 'Keep answers concise and direct — lead with the main takeaway.',
    },
    {
        id: 'plan_before_edit',
        icon: '',
        group: 'permanent',
        titleZh: '修改前先说明方案',
        titleEn: 'Explain before editing',
        descZh: '改动重要文件前先说明原因和范围',
        descEn: 'Outline planned changes before modifying important files',
        contentZh: '修改重要文件前，先说明打算改哪里和为什么改，不要删掉无关内容。',
        contentEn: 'Before editing important files, briefly explain what will change and why.',
    },
    {
        id: 'plain_examples',
        icon: '',
        group: 'permanent',
        titleZh: '用通俗语言和例子',
        titleEn: 'Plain words & examples',
        descZh: '少堆术语，必要时给一个简短例子',
        descEn: 'Avoid unnecessary jargon and add a short example',
        contentZh: '解释问题时用通俗语言，少堆砌术语，必要时附一个简单例子。',
        contentEn: 'Explain clearly in plain language and include a short example when helpful.',
    },
    {
        id: 'verify_first',
        icon: '',
        group: 'permanent',
        titleZh: '先验证再下结论',
        titleEn: 'Verify before claiming done',
        descZh: '确认实际结果后再答复已完成',
        descEn: 'Check real output before reporting success',
        contentZh: '在答复“已完成”或“没问题”前，先验证实际结果，不要靠猜。',
        contentEn: 'Confirm the actual result before claiming a task is finished.',
    },
    {
        id: 'test_after_change',
        icon: '',
        group: 'permanent',
        titleZh: '改动后运行检查',
        titleEn: 'Check after changes',
        descZh: '修改代码或配置后执行对应验证',
        descEn: 'Run relevant checks right after edits',
        contentZh: '每次修改代码或配置后，运行相关的检查或验证，确保没有引入新问题。',
        contentEn: 'Run the relevant check after edits to make sure nothing broke.',
    },
    {
        id: 'keep_docs_sync',
        icon: '',
        group: 'permanent',
        titleZh: '同步更新说明文档',
        titleEn: 'Keep docs in sync',
        descZh: '用法变化时一并更新文档',
        descEn: 'Update usage notes when behavior changes',
        contentZh: '新增或调整功能用法后，顺手更新对应的说明文档。',
        contentEn: 'Update the matching guide whenever behavior changes.',
    },
];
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
    if (group === 'project' || group === 'pitfalls')
        return 'L1';
    return 'L2';
}
function formatDisplayFolderName(rawName, lang) {
    if (rawName.toLowerCase() === 'default-workspace') {
        return lang === 'en' ? 'Default Workspace' : '默认工作区';
    }
    return rawName;
}
function filterVisibleTags(tags) {
    return tags.filter(t => t && !t.startsWith('auto-') && !t.startsWith('tpl:') && t !== 'habit-observed');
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
            return 'Always-On';
        if (group === 'project')
            return 'Notes';
        if (group === 'pitfalls')
            return 'Pitfall';
        return 'Lesson';
    }
    if (group === 'permanent')
        return '必守规矩';
    if (group === 'project')
        return '备忘与待办';
    if (group === 'pitfalls')
        return '避坑记录';
    return '经验积累';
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
        return { kind: 'hot', label: lang === 'en' ? 'Frequent' : '常用' };
    }
    const eff = computeEffectiveConfidence(record, config.metabolism, now);
    if (record.hitCount >= 3 || (record.hitCount >= 1 && eff >= 0.82)) {
        return { kind: 'hot', label: lang === 'en' ? 'Frequent' : '常用' };
    }
    if (eff >= 0.42) {
        return { kind: 'normal', label: lang === 'en' ? 'Active' : '正常' };
    }
    return { kind: 'fading', label: lang === 'en' ? 'Fading' : '较少使用' };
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
        await new Promise((resolveStart, rejectStart) => {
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
            server.listen(requestedPort, host);
        });
        const addr = server.address();
        this.server = server;
        this.boundPort = addr.port;
        this.boundUrl = `http://${host}:${addr.port}`;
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
    toFriendlyCard(record, folderNames, personas, now, lang, relevanceScore, sessionTitles) {
        const group = recordToGroup(record);
        const vitality = formatVitality(record, this.config, now, lang);
        const isGlobal = record.scope === 'global';
        const sessionTitle = record.sourceSessionId ? (sessionTitles?.get(record.sourceSessionId) ?? null) : null;
        const folderLabel = record.sessionOnly
            ? lang === 'en'
                ? sessionTitle ? `Chat: ${sessionTitle}` : 'This chat'
                : sessionTitle ? `对话：${sessionTitle}` : '仅当前对话'
            : isGlobal
                ? lang === 'en'
                    ? 'Global'
                    : '全局通用'
                : folderNames.get(record.workspaceId) ?? (lang === 'en' ? 'Folder' : '当前文件夹');
        const persona = record.personaId !== 'all' ? personas.get(record.personaId) : undefined;
        const personaLabel = persona ? (lang === 'en' ? persona.nameEn : persona.nameZh) : null;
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
            scopeLabel: folderLabel,
            vitalityKind: vitality.kind,
            vitalityLabel: vitality.label,
            updateCount: Math.max(0, record.revision - 1),
            relevanceHigh: rel?.high ?? false,
            relevanceLabel: rel?.label ?? null,
            updatedAt: record.updatedAt,
        };
    }
    buildOverview(folderKey, lang, sessionId, onlyThisChat = false) {
        const isGlobalOnly = folderKey === 'global';
        const scopeArg = isGlobalOnly ? 'global' : 'all';
        const wsArg = isGlobalOnly ? undefined : folderKey;
        const effectiveSessionId = isGlobalOnly ? null : (sessionId ?? null);
        const filterThisChatOnly = Boolean(onlyThisChat && effectiveSessionId);
        const selectedSession = effectiveSessionId ? this.service.getSessionSettings(effectiveSessionId) : null;
        const activePersona = selectedSession?.personaOverride ?? this.service.getActivePersona();
        const sessions = isGlobalOnly ? [] : this.service.listSessions(wsArg);
        const masterEnabled = this.service.getMasterEnabled();
        // Single batched query partitioned in memory (includePaused: true so paused items stay visible in UI)
        const allActive = this.service.list({
            workspaceId: wsArg,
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
        const usedUnits = estimateTokens(pinnedText) + estimateTokens(workingText);
        const capUnits = Math.max(1, this.config.budgets.pinnedTokens + this.config.budgets.workingTokens);
        const percent = Math.min(100, Math.round((usedUnits / capUnits) * 100));
        let health;
        if (percent < 55) {
            health = {
                level: 'easy',
                label: lang === 'en' ? 'Light' : '轻',
                percent,
                description: lang === 'en' ? 'Current context size is light' : '当前常驻内容精简',
            };
        }
        else if (percent < 85) {
            health = {
                level: 'moderate',
                label: lang === 'en' ? 'Normal' : '适中',
                percent,
                description: lang === 'en' ? 'Current context size is balanced' : '当前常驻内容适中',
            };
        }
        else {
            health = {
                level: 'heavy',
                label: lang === 'en' ? 'High' : '偏高',
                percent,
                description: lang === 'en'
                    ? 'Context is getting full; consider tidying'
                    : '常驻内容较多，建议整理',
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
        const tagCounts = new Map();
        for (const r of [...permanent, ...project, ...experience, ...pitfalls]) {
            for (const tag of filterVisibleTags(r.tags)) {
                tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
            }
        }
        const topTags = [...tagCounts.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .slice(0, 12)
            .map(([tag, count]) => ({ tag, count }));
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
            selectedSession,
            personas,
            activePersona: this.service.getActivePersona(),
            engineMode: this.service.getEngineMode(),
            masterEnabled,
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
            pendingReviews,
            pendingHabits,
            pendingConflicts,
        };
    }
    async handleRequest(req, res, basePath = '') {
        const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
        const lang = this.resolveLang(parsedUrl.searchParams.get('lang'));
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
                sendJson(res, 200, { ...ov, availableModels: models });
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
                    sendJson(res, 404, { message: lang === 'en' ? 'Chat not found.' : '找不到这条对话记录。' });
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
            if (method === 'GET' && pathname === '/api/templates') {
                const allActive = this.service.list({ status: 'active', includePaused: true, scope: 'all', limit: 500 });
                const ruleCandidates = allActive.filter(r => r.tier === 'L0' || r.category === 'rule' || r.category === 'preference');
                const appliedTags = new Set();
                for (const rec of allActive) {
                    for (const tag of rec.tags) {
                        if (tag.startsWith('tpl:'))
                            appliedTags.add(tag.slice(4));
                    }
                }
                sendJson(res, 200, {
                    templates: RULE_TEMPLATES.map(tpl => {
                        const isApplied = appliedTags.has(tpl.id) ||
                            ruleCandidates.some(rec => computeDuplicateSimilarity(`${rec.title}\n${rec.content}`, `${tpl.titleZh}\n${tpl.contentZh}`, null, null) >= 0.75 ||
                                computeDuplicateSimilarity(`${rec.title}\n${rec.content}`, `${tpl.titleEn}\n${tpl.contentEn}`, null, null) >= 0.75);
                        return {
                            id: tpl.id,
                            icon: tpl.icon,
                            title: lang === 'en' ? tpl.titleEn : tpl.titleZh,
                            desc: lang === 'en' ? tpl.descEn : tpl.descZh,
                            content: lang === 'en' ? tpl.contentEn : tpl.contentZh,
                            applied: isApplied,
                        };
                    }),
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/templates/apply') {
                const body = await readJsonBody(req);
                const templateId = typeof body['templateId'] === 'string' ? body['templateId'].trim() : '';
                const tpl = RULE_TEMPLATES.find(t => t.id === templateId);
                if (!tpl) {
                    sendJson(res, 404, { message: lang === 'en' ? 'Template not found.' : '找不到这个模板。' });
                    return;
                }
                const tplTag = `tpl:${tpl.id}`;
                const allActive = this.service.list({ status: 'active', includePaused: true, scope: 'all', limit: 500 });
                const existing = allActive.find(r => r.tags.includes(tplTag) ||
                    ((r.tier === 'L0' || r.category === 'rule' || r.category === 'preference') &&
                        (computeDuplicateSimilarity(`${r.title}\n${r.content}`, `${tpl.titleZh}\n${tpl.contentZh}`, null, null) >= 0.75 ||
                            computeDuplicateSimilarity(`${r.title}\n${r.content}`, `${tpl.titleEn}\n${tpl.contentEn}`, null, null) >= 0.75)));
                if (existing) {
                    sendJson(res, 200, {
                        alreadyApplied: true,
                        message: lang === 'en' ? 'Already added.' : '已在列表中。',
                    });
                    return;
                }
                const created = await this.service.save({
                    title: lang === 'en' ? tpl.titleEn : tpl.titleZh,
                    content: lang === 'en' ? tpl.contentEn : tpl.contentZh,
                    tier: 'L0',
                    category: 'rule',
                    scope: 'global',
                    workspaceId: 'global',
                    personaId: 'all',
                    tags: [tplTag],
                    confidence: 1.0,
                    importance: 2.0,
                    changeReason: 'Added from rule template library',
                });
                const folderNames = this.getFolderNameMap(lang);
                const personas = this.getPersonaMap();
                sendJson(res, 201, {
                    alreadyApplied: false,
                    item: this.toFriendlyCard(created.record, folderNames, personas, Date.now(), lang),
                    message: lang === 'en' ? `Added: ${tpl.titleEn}` : `已添加：${tpl.titleZh}`,
                });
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
                            ? `Model set to: ${next.model}`
                            : `已切换整理模型：${next.model}`
                        : lang === 'en'
                            ? 'Set to follow active chat model.'
                            : '已设为跟随当前对话模型。',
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
                    sendJson(res, 400, { message: lang === 'en' ? 'Please enter a name for the mode.' : '请先给新情景起个名字哦。' });
                    return;
                }
                const icon = typeof body['icon'] === 'string' ? body['icon'].trim() : '✨';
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
                const selectedSession = sessionParam ? this.service.getSessionSettings(sessionParam) : null;
                const activePersona = selectedSession?.personaOverride ?? this.service.getActivePersona();
                const folderNames = this.getFolderNameMap(lang);
                const sessionTitles = this.getSessionTitleMap();
                const personas = this.getPersonaMap();
                const now = Date.now();
                if (q.length > 0) {
                    const hits = await this.service.search({
                        query: q,
                        workspaceId: isGlobalOnly ? 'global' : folderKey,
                        personaId: activePersona,
                        sessionId: isGlobalOnly ? null : sessionParam,
                        onlySessionMemories: !isGlobalOnly && onlyThisChat && Boolean(sessionParam),
                        scope: isGlobalOnly ? 'global' : 'all',
                        includePaused: true,
                        limit: 30,
                        recordHits: false,
                    });
                    sendJson(res, 200, {
                        items: hits.map(h => this.toFriendlyCard(h.record, folderNames, personas, now, lang, h.score, sessionTitles)),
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
                        limit: 100,
                    });
                }
                else if (group === 'pitfalls') {
                    records = this.service.list({
                        workspaceId: isGlobalOnly ? undefined : folderKey,
                        personaId: activePersona,
                        sessionId: isGlobalOnly ? null : sessionParam,
                        onlySessionMemories: !isGlobalOnly && onlyThisChat && Boolean(sessionParam),
                        category: 'pitfall',
                        status: 'active',
                        scope: isGlobalOnly ? 'global' : 'all',
                        includePaused: true,
                        limit: 100,
                    });
                }
                else {
                    records = this.service
                        .list({
                        workspaceId: isGlobalOnly ? undefined : folderKey,
                        personaId: activePersona,
                        sessionId: isGlobalOnly ? null : sessionParam,
                        onlySessionMemories: !isGlobalOnly && onlyThisChat && Boolean(sessionParam),
                        tier: groupToTier(group),
                        status: 'active',
                        scope: isGlobalOnly ? 'global' : 'all',
                        includePaused: true,
                        limit: 100,
                    })
                        .filter(r => r.category !== 'pitfall');
                }
                const tagFilter = (parsedUrl.searchParams.get('tag') ?? '').trim();
                const filteredRecords = tagFilter
                    ? records.filter(r => r.tags.some(t => t.toLowerCase() === tagFilter.toLowerCase()))
                    : records;
                sendJson(res, 200, {
                    items: filteredRecords.map(r => this.toFriendlyCard(r, folderNames, personas, now, lang, undefined, sessionTitles)),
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
                    ? `${personaObj.icon} ${lang === 'en' ? personaObj.nameEn : personaObj.nameZh}`
                    : activePersona;
                const folderLabel = isGlobalOnly
                    ? lang === 'en'
                        ? 'Global'
                        : '全局通用'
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
                        totalCount: 0,
                    });
                    return;
                }
                const pinned = this.service
                    .list({
                    workspaceId: isGlobalOnly ? undefined : folderKey,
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
                        personaId: activePersona,
                        sessionId: sessionParam,
                        tiers: ['L1', 'L2'],
                        scope: isGlobalOnly ? 'global' : 'all',
                        limit: 6,
                        recordHits: false,
                    });
                    recalled = hits.map(h => this.toFriendlyCard(h.record, folderNames, personas, now, lang, h.score, sessionTitles));
                }
                sendJson(res, 200, {
                    activePersonaLabel,
                    folderLabel,
                    memoryPaused: false,
                    pinnedItems: pinned.map(r => this.toFriendlyCard(r, folderNames, personas, now, lang, undefined, sessionTitles)),
                    workingItems: working.map(r => this.toFriendlyCard(r, folderNames, personas, now, lang, undefined, sessionTitles)),
                    recalledItems: recalled,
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
                const folderKey = this.resolveFolderKey(parsedUrl.searchParams.get('folder'));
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
                const json = this.service.exportJson(wsArg);
                res.writeHead(200, {
                    'Content-Type': 'application/json; charset=utf-8',
                    'Content-Disposition': 'attachment; filename="memory-cortex-backup.json"',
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
                        ? `✅ Restored ${result.imported} note(s)${result.skipped > 0 ? ` (${result.skipped} skipped)` : ''}!`
                        : `✅ 已成功导入 ${result.imported} 条记忆${result.skipped > 0 ? `（跳过 ${result.skipped} 条重复或无效项）` : ''}！`,
                });
                return;
            }
            if (method === 'POST' && pathname === '/api/memories') {
                const body = await readJsonBody(req);
                const content = typeof body['content'] === 'string' ? body['content'].trim() : '';
                if (!content) {
                    sendJson(res, 400, {
                        message: lang === 'en' ? 'Please write a short note before saving.' : '请先写一点具体内容再保存哦。',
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
                const personaId = typeof body['personaId'] === 'string' && body['personaId'].trim() ? body['personaId'].trim() : 'all';
                const category = isPitfall ? 'pitfall' : tier === 'L0' ? 'rule' : tier === 'L1' ? 'decision' : 'experience';
                const sessionIdBody = typeof body['sessionId'] === 'string' && body['sessionId'].trim() ? body['sessionId'].trim() : null;
                const sessionOnly = body['scope'] === 'chat' || (body['sessionOnly'] === true && Boolean(sessionIdBody));
                const tags = parseInputTags(body['tags']);
                const result = await this.service.save({
                    title,
                    content,
                    tier,
                    category,
                    scope: sessionOnly ? (folderKey === 'global' ? 'global' : 'workspace') : scopeChoice,
                    workspaceId: scopeChoice === 'global' ? 'global' : folderKey,
                    personaId,
                    pitfallTrigger: isPitfall ? pitfallTrigger : null,
                    pitfallFix: isPitfall ? pitfallFix : null,
                    tags,
                    sourceSessionId: sessionIdBody,
                    sessionOnly: sessionOnly && Boolean(sessionIdBody),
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
                    item: this.toFriendlyCard(result.record, folderNames, personas, Date.now(), lang),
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
                    message = parts.length > 0 ? `Tidy complete: ${parts.join(', ')}.` : 'Nothing to tidy.';
                }
                else {
                    const parts = [];
                    if (report.merged > 0)
                        parts.push(`合并 ${report.merged} 条重复`);
                    if (report.archived > 0)
                        parts.push(`归档 ${report.archived} 条过期`);
                    if (report.purged > 0)
                        parts.push(`清理 ${report.purged} 条回收站过期项`);
                    message = parts.length > 0 ? `整理完成：${parts.join('，')}。` : '当前没有需要整理的项。';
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
            const memMatch = pathname.match(/^\/api\/memories\/([^/]+)(?:\/(pin|pause|history|rollback|restore))?$/);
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
                        sendJson(res, 400, { message: lang === 'en' ? 'Content cannot be empty.' : '内容不能为空哦。' });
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
                        tags: body['tags'] !== undefined ? parseInputTags(body['tags']) : undefined,
                        workspaceId: newScope === 'global'
                            ? 'global'
                            : existing.workspaceId !== 'global'
                                ? existing.workspaceId
                                : folderKey,
                        reason: 'Edited via visual panel',
                    });
                    const redactionTotal = resUpdate.redactions.reduce((sum, f) => sum + f.count, 0);
                    const privacyNotice = redactionTotal > 0
                        ? lang === 'en'
                            ? `🛡️ Secret Shield masked ${redactionTotal} password/key(s) before saving!`
                            : `🛡️ 已自动帮你把修改内容里的 ${redactionTotal} 处密码或密钥打码后再保存！`
                        : null;
                    sendJson(res, 200, {
                        item: this.toFriendlyCard(resUpdate.record, folderNames, personas, Date.now(), lang),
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
                        item: this.toFriendlyCard(updated, folderNames, personas, Date.now(), lang),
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
                        item: this.toFriendlyCard(updated.record, folderNames, personas, Date.now(), lang),
                        message: becomingPermanent
                            ? lang === 'en'
                                ? 'Pinned to Always-On.'
                                : '已设为必守规矩。'
                            : lang === 'en'
                                ? 'Moved back to Notes.'
                                : '已移回备忘与待办。',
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
                        item: this.toFriendlyCard(restored, folderNames, personas, Date.now(), lang),
                        message: lang === 'en' ? '⏪ Restored the earlier version!' : '⏪ 已帮你恢复成以前那版记忆啦！',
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
                        item: this.toFriendlyCard(restored, folderNames, personas, Date.now(), lang),
                    });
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
                        ? `Privacy Redaction: detected a possible password or secret key${hintEn}. It was not saved. Remove the secret or turn off strict block to mask it automatically.`
                        : `隐私脱敏提醒：检测到疑似密码或密钥${hintZh}，已阻止写入。请移除敏感信息，或关闭“严格拦截”改为自动脱敏。`,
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