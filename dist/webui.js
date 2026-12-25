import { createServer } from 'node:http';
import { computeEffectiveConfidence } from './metabolism.js';
import { PrivacyInterceptError } from './privacy.js';
import { estimateTokens } from './tokenizer.js';
import { renderWebUiHtml } from './webui-page.js';
const RULE_TEMPLATES = [
    {
        id: 'concise_direct',
        icon: '⚡',
        group: 'permanent',
        titleZh: '回答简短直接',
        titleEn: 'Concise & Direct Answers',
        descZh: '先给重点结论，少说客套和铺垫',
        descEn: 'Lead with the main takeaway and skip fluff',
        contentZh: '回答请尽量简短直接，少说客套话，先把最重要的结论放在第一行。',
        contentEn: 'Keep answers brief and direct — skip filler and put the key takeaway on the first line.',
    },
    {
        id: 'plan_before_edit',
        icon: '🗺️',
        group: 'permanent',
        titleZh: '改动前先说清楚方案',
        titleEn: 'Explain Plan Before Editing',
        descZh: '改重要文件前先用大白话打个招呼',
        descEn: 'Briefly share what will change before touching important files',
        contentZh: '修改重要文件前，先用通俗的话告诉我准备改哪里、为什么改，不要擅自删掉旧内容。',
        contentEn: 'Before editing important files, briefly explain what you plan to change and why without removing unrelated parts.',
    },
    {
        id: 'plain_examples',
        icon: '💬',
        group: 'permanent',
        titleZh: '多用大白话和例子',
        titleEn: 'Plain Words & Examples',
        descZh: '少说难懂的术语，最好举个小例子',
        descEn: 'Explain clearly using everyday words and a short example',
        contentZh: '解释概念或问题时请尽量说人话、少堆砌生僻术语，尽量附带一个简单好懂的小例子。',
        contentEn: 'Explain concepts in plain, everyday language with a short, easy-to-follow example whenever helpful.',
    },
    {
        id: 'verify_first',
        icon: '✅',
        group: 'permanent',
        titleZh: '先验证再下结论',
        titleEn: 'Verify Before Claiming Done',
        descZh: '确认真的跑通后再说已完成',
        descEn: 'Double-check actual results before saying a task is finished',
        contentZh: '在告诉我“已经好了”或“没问题”之前，先亲自检查或验证一下实际结果，不要靠猜。',
        contentEn: 'Check and confirm the real result before saying something is finished or working — never guess.',
    },
    {
        id: 'test_after_change',
        icon: '🧪',
        group: 'permanent',
        titleZh: '改完代码顺手测一下',
        titleEn: 'Check After Code Changes',
        descZh: '每次修改后运行对应检查，及时修报错',
        descEn: 'Run quick checks after edits and fix any issues right away',
        contentZh: '每次修改完代码或配置后，顺手运行一次相关的检查或验证，确保没有引入新问题。',
        contentEn: 'After editing files, run the relevant check right away to make sure nothing broke.',
    },
    {
        id: 'keep_docs_sync',
        icon: '📝',
        group: 'permanent',
        titleZh: '改完功能顺手更新说明',
        titleEn: 'Keep Guides Up to Date',
        descZh: '用法变化时同步改一下说明文字',
        descEn: 'Update usage notes whenever a feature changes',
        contentZh: '每次新增或调整功能用法后，记得顺手把对应的说明文档也更新一致，方便以后查看。',
        contentEn: 'Whenever you add or change how something works, update the matching guide so it stays accurate.',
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
            return '📌 Always-On Rule';
        if (group === 'project')
            return '📁 Project Note';
        if (group === 'pitfalls')
            return '🛡️ Pitfall Shield';
        return '💡 Helpful Memory';
    }
    if (group === 'permanent')
        return '📌 永久规矩';
    if (group === 'project')
        return '📁 当前项目备忘';
    if (group === 'pitfalls')
        return '🛡️ AI 避坑本';
    return '💡 平时攒的经验';
}
function humanizeMaskedText(text, lang) {
    const replacement = lang === 'en' ? '[Secret Masked Safely]' : '【已自动打码的密码/密钥】';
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
        return { kind: 'hot', label: lang === 'en' ? '🔥 Used Often' : '🔥 经常用到' };
    }
    const eff = computeEffectiveConfidence(record, config.metabolism, now);
    if (record.hitCount >= 3 || (record.hitCount >= 1 && eff >= 0.82)) {
        return { kind: 'hot', label: lang === 'en' ? '🔥 Used Often' : '🔥 经常用到' };
    }
    if (eff >= 0.42) {
        return { kind: 'normal', label: lang === 'en' ? '🌿 Active' : '🌿 正常记忆' };
    }
    return { kind: 'fading', label: lang === 'en' ? '🌙 Fading Away' : '🌙 很久没用，快淡忘了' };
}
function formatRelevance(score, lang) {
    const high = score >= 0.14;
    if (lang === 'en') {
        return { high, label: high ? '🎯 Best Match' : '✨ Related' };
    }
    return { high, label: high ? '🎯 非常相关' : '✨ 可能相关' };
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
                ? `💬 ${sessionTitle ? sessionTitle : 'This Chat Only'}`
                : `💬 ${sessionTitle ? `仅对话：${sessionTitle}` : '仅本对话生效'}`
            : isGlobal
                ? lang === 'en'
                    ? '🌍 All Chats'
                    : '🌍 所有对话通用'
                : `📂 ${folderNames.get(record.workspaceId) ?? (lang === 'en' ? 'Current Folder' : '当前项目文件夹')}`;
        const persona = record.personaId !== 'all' ? personas.get(record.personaId) : undefined;
        const personaLabel = persona
            ? `${persona.icon} ${lang === 'en' ? persona.nameEn : persona.nameZh}`
            : null;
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
    buildOverview(folderKey, lang, sessionId) {
        const isGlobalOnly = folderKey === 'global';
        const scopeArg = isGlobalOnly ? 'global' : 'all';
        const wsArg = isGlobalOnly ? undefined : folderKey;
        const effectiveSessionId = isGlobalOnly ? null : (sessionId ?? null);
        const selectedSession = effectiveSessionId ? this.service.getSessionSettings(effectiveSessionId) : null;
        const activePersona = selectedSession?.personaOverride ?? this.service.getActivePersona();
        const sessions = isGlobalOnly ? [] : this.service.listSessions(wsArg);
        const masterEnabled = this.service.getMasterEnabled();
        // Single batched query partitioned in memory (includePaused: true so paused items stay visible in UI)
        const allActive = this.service.list({
            workspaceId: wsArg,
            personaId: activePersona,
            sessionId: effectiveSessionId,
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
        const trash = this.service.list({ workspaceId: wsArg, status: 'trashed', scope: scopeArg, limit: 200 });
        const pinnedText = this.service.renderPinnedSection(wsArg, activePersona, effectiveSessionId ?? undefined);
        const workingText = this.service.renderWorkingContext(wsArg, activePersona, effectiveSessionId ?? undefined);
        const usedUnits = estimateTokens(pinnedText) + estimateTokens(workingText);
        const capUnits = Math.max(1, this.config.budgets.pinnedTokens + this.config.budgets.workingTokens);
        const percent = Math.min(100, Math.round((usedUnits / capUnits) * 100));
        let health;
        if (percent < 55) {
            health = {
                level: 'easy',
                label: lang === 'en' ? 'Light & Fast' : '很轻松',
                percent,
                description: lang === 'en'
                    ? 'Your memory list is super lean — AI replies stay snappy.'
                    : '目前记忆很精简，不会拖慢 AI 回答速度，对话反应飞快。',
            };
        }
        else if (percent < 85) {
            health = {
                level: 'moderate',
                label: lang === 'en' ? 'Balanced' : '适中',
                percent,
                description: lang === 'en'
                    ? 'Healthy amount of memories — AI remembers your style while staying quick.'
                    : '记忆量处于舒适区间，AI 能记住你的常用习惯，同时保持流畅回答。',
            };
        }
        else {
            health = {
                level: 'heavy',
                label: lang === 'en' ? 'Getting Full' : '偏多',
                percent,
                description: lang === 'en'
                    ? 'Always-on rules and notes are getting full. Try Tidy Up to keep AI sharp.'
                    : '常驻规矩和项目备忘快装满啦，建议点「🧹 一键整理」帮 AI 瘦身。',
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
                await this.service.syncHostSessions();
                const folderKey = this.resolveFolderKey(parsedUrl.searchParams.get('folder'));
                const sessionParam = (parsedUrl.searchParams.get('session') ?? '').trim() || null;
                sendJson(res, 200, this.buildOverview(folderKey, lang, sessionParam));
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
                const appliedTags = new Set();
                for (const rec of allActive) {
                    for (const tag of rec.tags) {
                        if (tag.startsWith('tpl:'))
                            appliedTags.add(tag.slice(4));
                    }
                }
                sendJson(res, 200, {
                    templates: RULE_TEMPLATES.map(tpl => ({
                        id: tpl.id,
                        icon: tpl.icon,
                        title: lang === 'en' ? tpl.titleEn : tpl.titleZh,
                        desc: lang === 'en' ? tpl.descEn : tpl.descZh,
                        content: lang === 'en' ? tpl.contentEn : tpl.contentZh,
                        applied: appliedTags.has(tpl.id),
                    })),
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
                const existing = this.service
                    .list({ status: 'active', includePaused: true, scope: 'all', limit: 500 })
                    .find(r => r.tags.includes(tplTag));
                if (existing) {
                    sendJson(res, 200, {
                        alreadyApplied: true,
                        message: lang === 'en' ? '✅ This rule is already added.' : '✅ 这条规矩已经在列表里啦。',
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
                    message: lang === 'en' ? `✅ Added "${tpl.titleEn}"!` : `✅ 已添加「${tpl.titleZh}」！`,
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
                        ? '🌍 Global Only'
                        : '🌍 仅看全局通用'
                    : `📂 ${folderNames.get(folderKey) ?? folderKey}`;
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
                        ? `✅ Saved all ${result.approvedCount} note(s)!`
                        : `✅ 已全部记住 ${result.approvedCount} 条新内容！`,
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
                            ? '✅ Saved to your memories!'
                            : '✅ 已同意并记住这条内容！'
                        : lang === 'en'
                            ? '🙈 Skipped this note.'
                            : '🙈 已忽略这条建议。',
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
                        ? `🛡️ Secret Shield masked ${redactionTotal} password/key(s) automatically before saving!`
                        : `🛡️ 防泄密保护已生效：已自动帮你给内容里的 ${redactionTotal} 处密码或密钥打码隐藏，再安全保存下来啦！`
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
                        parts.push(`archived ${report.archived} faded note(s)`);
                    if (report.purged > 0)
                        parts.push(`cleared ${report.purged} expired Trash item(s)`);
                    message = parts.length > 0 ? `🧹 All tidy! We ${parts.join(', ')}.` : '✨ Everything looks clean and tidy already!';
                }
                else {
                    const parts = [];
                    if (report.merged > 0)
                        parts.push(`合并了 ${report.merged} 条重复内容`);
                    if (report.archived > 0)
                        parts.push(`收起了 ${report.archived} 条过时记忆`);
                    if (report.purged > 0)
                        parts.push(`清理了 ${report.purged} 条超过 30 天的回收站记录`);
                    message = parts.length > 0 ? `🧹 整理完成！帮你${parts.join('，')}。` : '✨ 检查完毕！目前所有记忆都很清爽，没有重复或过时的内容。';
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
                                ? '⏸️ Paused — AI will skip this until you resume it.'
                                : '⏸️ 已暂停，AI 暂时不会带入这条内容。'
                            : lang === 'en'
                                ? '▶️ Resumed — AI will use this again!'
                                : '▶️ 已恢复生效！',
                    });
                    return;
                }
                if (method === 'POST' && action === 'pin') {
                    const existing = this.service.getById(id);
                    if (!existing) {
                        sendJson(res, 404, { message: lang === 'en' ? 'Memory not found.' : '找不到这条记忆。' });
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
                                ? '📌 Promoted to Always-On Rules!'
                                : '📌 已设为「永久规矩」，以后每次聊天 AI 都会牢记！'
                            : lang === 'en'
                                ? '📁 Moved back to Project Notes.'
                                : '📁 已移回「当前项目备忘」。',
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
                        ? `🛡️ Secret Shield Reminder: It looks like your note includes a password or secret key${hintEn}. To keep your account safe, it was not saved — remove the secret or turn off strict blocking to mask it automatically.`
                        : `🛡️ 防泄密保护提醒：检测到你输入的内容里好像包含密码或密钥${hintZh}。为了保护你的账号安全，这条内容没有保存，请删掉密码后再试，或取消勾选「发现密码直接拦截提醒」让系统自动打码。`,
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