import { randomUUID } from 'node:crypto';
import { extractToolContext, sanitizeControlAndBidi, syncProjectAgentsFile, } from './antibody.js';
import { Config, computeProjectMemoryKey, computeWorkspaceId, resolveConfig } from './config.js';
import { AsyncDistiller } from './distiller.js';
import { createEmbeddingProvider, OpenAICompatibleEmbedder } from './embedding.js';
import { collectBroadIntentMemories, detectBroadIntent, PromptInjector } from './injector.js';
import { IntelligenceEngine } from './intelligence.js';
import { PrivacyGuard } from './privacy.js';
import { synthesizeUserPortrait } from './soul.js';
import { MemoryStore } from './store.js';
import { estimateTokens, truncateToTokenBudget } from './tokenizer.js';
import { contentToText, TurnCapture } from './turn-capture.js';
import { createMemoryTools } from './tools.js';
import { MemoryWebUiServer } from './webui.js';
export const name = 'memory-cortex';
export { Config } from './config.js';
export { computeProjectMemoryKey, computeWorkspaceId, resolveConfig, resolveDefaultDbPath } from './config.js';
export { PrivacyGuard, PrivacyInterceptError, detectMemoryPoisoning, shannonEntropy, stripInvisibleChars, } from './privacy.js';
export { buildCjkGramFtsQuery, buildCjkGrams, buildTrigramFtsQuery, buildUnicodeFtsQuery, computeFingerprint, computeJaccardSimilarity, estimateTokens, extractCjkContentTerms, packWithinBudget, truncateToTokenBudget, } from './tokenizer.js';
export { LocalFeatureEmbedder, OpenAICompatibleEmbedder, cosineSimilarity, createEmbeddingProvider, } from './embedding.js';
export { PROVENANCE_CONFIDENCE_CAP, applyProvenanceConfidenceCap, computeDuplicateSimilarity, computeEffectiveConfidence, } from './metabolism.js';
export { MemoryStore } from './store.js';
export { AsyncDistiller, anchorRelativeDates, buildFactBasedSessionSummary, buildLocalSessionSummary, cleanSessionSummaryText, extractForgetQuery, extractProspectiveTrigger, isNoiseSessionSummary, isQuestionClause, } from './distiller.js';
export { extractPhoneticPhrases, toPinyinSyllables } from './phonetic.js';
export { PromptInjector, detectTemporalHistoryIntent } from './injector.js';
export { IntelligenceEngine } from './intelligence.js';
export { createMemoryTools, estimateToolDefinitionsTokens } from './tools.js';
export { MemoryWebUiServer } from './webui.js';
export { TurnCapture, contentToText } from './turn-capture.js';
function extractMessageText(message) {
    if (typeof message.content === 'string')
        return message.content;
    return message.content
        .filter(block => block.type === 'text')
        .map(block => block.text)
        .join('\n');
}
function readDefaultModelRoute(ctx) {
    try {
        const dm = ctx.get?.('agentDefaultModel');
        const cur = typeof dm?.currentSelection === 'function'
            ? dm.currentSelection()
            : typeof dm?.current === 'function'
                ? dm.current()
                : dm;
        if (cur?.provider && cur?.model) {
            return { provider: String(cur.provider).trim(), model: String(cur.model).trim() };
        }
    }
    catch {
        // Ignore incompatible host service shapes
    }
    return null;
}
async function discoverHostModels(ctx, observedRoutes, selectedModel, usedModels) {
    const map = new Map();
    const add = (provider, model, label) => {
        const p = typeof provider === 'string' ? provider.trim() : '';
        const m = typeof model === 'string' ? model.trim() : '';
        if (!p || !m)
            return;
        const key = `${p}::${m}`;
        if (!map.has(key)) {
            const lbl = typeof label === 'string' && label.trim() ? label.trim() : undefined;
            map.set(key, { provider: p, model: m, ...(lbl ? { label: lbl } : {}) });
        }
    };
    if (selectedModel)
        add(selectedModel.provider, selectedModel.model);
    const dm = readDefaultModelRoute(ctx);
    if (dm)
        add(dm.provider, dm.model);
    for (const r of observedRoutes.values())
        add(r.provider, r.model);
    for (const u of usedModels)
        add(u.provider, u.model);
    const llm = ctx.get('llm');
    if (llm) {
        const providerIds = new Set();
        const collectProviders = async (fn) => {
            if (typeof fn !== 'function')
                return;
            try {
                const res = await Promise.resolve(fn.call(llm));
                if (!Array.isArray(res))
                    return;
                for (const item of res) {
                    if (typeof item === 'string' && item.trim()) {
                        providerIds.add(item.trim());
                    }
                    else if (item && typeof item === 'object') {
                        const obj = item;
                        const pid = typeof obj.id === 'string'
                            ? obj.id.trim()
                            : typeof obj.provider === 'string'
                                ? obj.provider.trim()
                                : typeof obj.name === 'string'
                                    ? obj.name.trim()
                                    : '';
                        if (pid) {
                            providerIds.add(pid);
                            if (Array.isArray(obj.models)) {
                                for (const mod of obj.models) {
                                    if (typeof mod === 'string')
                                        add(pid, mod);
                                    else if (mod && typeof mod === 'object') {
                                        const mo = mod;
                                        add(pid, mo.id ?? mo.model, mo.label ?? mo.name);
                                    }
                                }
                            }
                        }
                    }
                }
            }
            catch {
                // Provider enumeration failure must never break UI
            }
        };
        await collectProviders(llm.listProviders);
        await collectProviders(llm.listConfigurableProviders);
        if (typeof llm.listModels === 'function') {
            const targets = providerIds.size > 0 ? [...providerIds].slice(0, 12) : [undefined];
            await Promise.all(targets.map(async (pid) => {
                try {
                    const res = await Promise.resolve(llm.listModels(pid));
                    if (!Array.isArray(res))
                        return;
                    for (const item of res) {
                        if (typeof item === 'string') {
                            if (pid)
                                add(pid, item);
                        }
                        else if (item && typeof item === 'object') {
                            const mo = item;
                            add(mo.provider ?? pid ?? 'host', mo.id ?? mo.model, mo.label ?? mo.name);
                        }
                    }
                }
                catch {
                    // Isolate individual provider listModels failures
                }
            }));
        }
    }
    return [...map.values()].slice(0, 80);
}
function createLlmDistillAdapter(ctx, getRoute, getSelectedModel) {
    let lastUsage = null;
    const resolveRoute = () => {
        const selected = getSelectedModel();
        if (selected)
            return selected;
        const observed = getRoute();
        if (observed)
            return observed;
        return readDefaultModelRoute(ctx);
    };
    return {
        getActiveRoute() {
            return resolveRoute();
        },
        getLastCallUsage() {
            return lastUsage;
        },
        async completeJson(systemPrompt, userPrompt, signal, maxTokens) {
            lastUsage = null;
            const llm = ctx.get('llm');
            if (!llm)
                return '';
            // Legacy / custom test adapter path (`llm.complete`)
            if (typeof llm.complete === 'function') {
                const res = await llm.complete({
                    system: systemPrompt,
                    prompt: userPrompt,
                    maxTokens: maxTokens ?? 200,
                    signal,
                });
                let text = '[]';
                let exactIn;
                let exactOut;
                let modelName = resolveRoute()?.model ?? 'default';
                if (typeof res === 'string') {
                    text = res;
                }
                else if (res && typeof res === 'object') {
                    const obj = res;
                    if (typeof obj.text === 'string')
                        text = obj.text;
                    else if (typeof obj.content === 'string')
                        text = obj.content;
                    if (typeof obj.model === 'string' && obj.model.trim())
                        modelName = obj.model.trim();
                    if (obj.usage) {
                        exactIn = obj.usage.inputTokens ?? obj.usage.promptTokens ?? obj.usage.prompt_tokens;
                        exactOut = obj.usage.outputTokens ?? obj.usage.completionTokens ?? obj.usage.completion_tokens;
                    }
                }
                const hasExact = typeof exactIn === 'number' && typeof exactOut === 'number';
                lastUsage = {
                    provider: resolveRoute()?.provider ?? 'host',
                    model: modelName,
                    inputTokens: hasExact ? exactIn : estimateTokens(systemPrompt) + estimateTokens(userPrompt),
                    outputTokens: hasExact ? exactOut : estimateTokens(text),
                    estimated: !hasExact,
                };
                return text;
            }
            // Real DSH 0.2.x / 0.3.x / 0.4.0+ streaming runtime path (`llm.stream`)
            if (typeof llm.stream === 'function') {
                const route = resolveRoute();
                if (!route)
                    return '';
                let text = '';
                let exactIn;
                let exactOut;
                for await (const chunk of llm.stream({
                    provider: route.provider,
                    model: route.model,
                    system: systemPrompt,
                    messages: [{ role: 'user', content: [{ type: 'text', text: userPrompt }] }],
                    maxTokens: maxTokens ?? 200,
                    signal,
                })) {
                    if (signal?.aborted)
                        break;
                    if (!chunk)
                        continue;
                    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
                        text += chunk.text;
                    }
                    const u = chunk.usage ?? chunk;
                    const cIn = u.inputTokens ?? u.promptTokens ?? u.prompt_tokens;
                    const cOut = u.outputTokens ?? u.completionTokens ?? u.completion_tokens;
                    if (typeof cIn === 'number' && cIn >= 0)
                        exactIn = cIn;
                    if (typeof cOut === 'number' && cOut >= 0)
                        exactOut = cOut;
                }
                const hasExact = typeof exactIn === 'number' && typeof exactOut === 'number';
                lastUsage = {
                    provider: route.provider,
                    model: route.model,
                    inputTokens: hasExact ? exactIn : estimateTokens(systemPrompt) + estimateTokens(userPrompt),
                    outputTokens: hasExact ? exactOut : estimateTokens(text),
                    estimated: !hasExact,
                };
                return text || '[]';
            }
            return '';
        },
    };
}
/**
 * Concrete Cordis-managed long-term memory service exposed on `ctx.memoryCortex`.
 */
export class MemoryCortexService {
    config;
    privacy;
    store;
    injector;
    intelligence;
    distiller;
    workspaceId;
    projectMemoryKey;
    profile;
    llmAdapter;
    _disposed = false;
    _webUiUrl = null;
    hostSessionSyncer = null;
    lastSessionSyncAt = 0;
    sessionSyncInFlight = null;
    hostModelDiscoverer = null;
    cachedModels = [];
    lastModelSyncAt = 0;
    modelSyncInFlight = null;
    seenWorkspaces = new Map();
    seenProjectKeys = new Map();
    lastRecalledBySession = new Map();
    reflexSentBySession = new Map();
    coexistingPlugins = [];
    constructor(config, llmAdapter) {
        this.config = config;
        this.profile = config.profile;
        this.llmAdapter = llmAdapter;
        const initialDir = config.workspaceRoot ?? process.cwd();
        this.projectMemoryKey = computeProjectMemoryKey(initialDir);
        const isInternal = initialDir.replace(/\\/g, '/').toLowerCase().includes('/.dsh/profiles/') ||
            (Boolean(process.env['DSH_HOME']?.trim()) &&
                initialDir
                    .replace(/\\/g, '/')
                    .toLowerCase()
                    .startsWith(`${process.env['DSH_HOME'].trim().replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '')}/profiles/`));
        this.privacy = new PrivacyGuard(config.privacy);
        const safeLlmAdapter = llmAdapter
            ? {
                getActiveRoute: llmAdapter.getActiveRoute ? () => llmAdapter.getActiveRoute() : undefined,
                getLastCallUsage: llmAdapter.getLastCallUsage ? () => llmAdapter.getLastCallUsage() : undefined,
                completeJson: async (systemPrompt, userPrompt, signal, maxTokens) => {
                    const sysSan = this.privacy.sanitizeForEgress(systemPrompt);
                    const userSan = this.privacy.sanitizeForEgress(userPrompt);
                    if (this.privacy.getPolicy().mode === 'reject' &&
                        (sysSan.totalRedactions > 0 || userSan.totalRedactions > 0)) {
                        return '';
                    }
                    return llmAdapter.completeJson(sysSan.text, userSan.text, signal, maxTokens);
                },
            }
            : undefined;
        const embedder = createEmbeddingProvider(config.embedding, this.privacy);
        this.store = new MemoryStore(config, this.privacy, embedder);
        if (config.workspaceRoot || !isInternal) {
            this.workspaceId = computeWorkspaceId(initialDir);
            this.store.upsertWorkspace(this.workspaceId, initialDir);
        }
        else {
            const existing = this.store.listWorkspaces();
            this.workspaceId = existing[0]?.workspaceId ?? computeWorkspaceId(initialDir);
        }
        this.intelligence = new IntelligenceEngine(config.smart, this.store, safeLlmAdapter, this.privacy);
        this.injector = new PromptInjector(config, this.store, this.privacy, this.intelligence);
        this.distiller = new AsyncDistiller(config.distill, this.store, safeLlmAdapter, this.intelligence, this.privacy);
    }
    get disposed() {
        return this._disposed;
    }
    get webUiUrl() {
        return this._webUiUrl;
    }
    setWebUiUrl(url) {
        this._webUiUrl = url;
    }
    registerWorkspace(cwd) {
        const key = cwd.replace(/\\/g, '/').toLowerCase();
        const now = Date.now();
        const cached = this.seenWorkspaces.get(key);
        if (cached && now - cached.touchedAt < 300_000) {
            return cached.id;
        }
        const id = computeWorkspaceId(cwd);
        if (!this.store.isClosed) {
            this.store.upsertWorkspace(id, cwd);
        }
        if (!this.seenWorkspaces.has(key) && this.seenWorkspaces.size >= 100) {
            const oldest = this.seenWorkspaces.keys().next().value;
            if (oldest !== undefined)
                this.seenWorkspaces.delete(oldest);
        }
        this.seenWorkspaces.set(key, { id, touchedAt: now });
        return id;
    }
    resolveWorkspaceId(cwd) {
        if (!cwd || cwd.trim().length === 0)
            return this.workspaceId;
        return this.registerWorkspace(cwd);
    }
    resolveProjectMemoryKey(cwd) {
        if (!cwd || cwd.trim().length === 0)
            return this.projectMemoryKey;
        const cacheKey = cwd.trim().replace(/\\/g, '/').toLowerCase();
        const now = Date.now();
        const cached = this.seenProjectKeys.get(cacheKey);
        if (cached && now - cached.touchedAt < 300_000) {
            return cached.key;
        }
        const key = computeProjectMemoryKey(cwd);
        if (!this.seenProjectKeys.has(cacheKey) && this.seenProjectKeys.size >= 100) {
            const oldest = this.seenProjectKeys.keys().next().value;
            if (oldest !== undefined)
                this.seenProjectKeys.delete(oldest);
        }
        this.seenProjectKeys.set(cacheKey, { key, touchedAt: now });
        return key;
    }
    listWorkspaces() {
        return this.store.listWorkspaces();
    }
    mergeWorkspace(fromWorkspaceId, toWorkspaceId) {
        return this.store.mergeWorkspace(fromWorkspaceId, toWorkspaceId);
    }
    getEmbeddingSettings() {
        return this.store.getEmbeddingSettings();
    }
    updateEmbeddingSettings(next) {
        return this.store.setEmbeddingSettings(next);
    }
    async detectEmbeddingDimensions(probe) {
        const endpoint = typeof probe.endpoint === 'string' ? probe.endpoint.trim() : '';
        if (!/^https?:\/\//i.test(endpoint)) {
            return { ok: false, error: 'Endpoint must start with http:// or https://' };
        }
        const model = probe.model?.trim() || 'bge-m3';
        const apiKeyEnv = probe.apiKeyEnv?.trim() || undefined;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        timer.unref?.();
        try {
            const temp = new OpenAICompatibleEmbedder({
                provider: 'openai-compatible',
                endpoint,
                model,
                apiKeyEnv,
                dimensions: 256,
            }, this.privacy);
            const vec = await temp.embedStrict('dimension probe', controller.signal);
            return { ok: true, dimensions: vec.length };
        }
        catch (err) {
            return { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
        finally {
            clearTimeout(timer);
        }
    }
    async reindexEmbeddings() {
        return this.store.reindexEmbeddingsIfNeeded();
    }
    trackBackgroundTask(task) {
        const wrapped = task.then(() => undefined).catch(() => undefined);
        this.backgroundTasks.add(wrapped);
        void wrapped.finally(() => this.backgroundTasks.delete(wrapped));
    }
    registerSession(input) {
        return this.store.upsertSession({
            sessionId: input.sessionId,
            workspaceId: input.workspaceId ?? this.workspaceId,
            title: input.title,
            isExplicitTitle: input.isExplicitTitle,
            now: input.lastSeenAt,
            sortOrder: input.sortOrder,
            archived: input.archived,
        });
    }
    markMissingSessionsArchived(activeIds) {
        this.store.markMissingSessionsArchived(activeIds);
    }
    setHostSessionSyncer(syncer) {
        this.hostSessionSyncer = syncer;
    }
    async syncHostSessions(force = false) {
        if (this._disposed || !this.hostSessionSyncer)
            return 0;
        if (this.sessionSyncInFlight)
            return this.sessionSyncInFlight;
        const now = Date.now();
        if (!force && now - this.lastSessionSyncAt < 8000)
            return 0;
        this.lastSessionSyncAt = now;
        const run = (async () => {
            try {
                const timeoutPromise = new Promise(resolve => setTimeout(() => resolve(0), 800));
                return await Promise.race([this.hostSessionSyncer(), timeoutPromise]);
            }
            catch {
                return 0;
            }
            finally {
                this.sessionSyncInFlight = null;
            }
        })();
        this.sessionSyncInFlight = run;
        return run;
    }
    listSessions(workspaceId) {
        return this.store.listSessions(workspaceId);
    }
    getSessionSettings(sessionId) {
        return this.store.getSession(sessionId);
    }
    updateSessionSettings(sessionId, patch) {
        return this.store.updateSession(sessionId, patch);
    }
    getEngineMode() {
        return this.store.getEngineMode();
    }
    setEngineMode(mode) {
        return this.store.setEngineMode(mode);
    }
    getMasterEnabled() {
        return this.store.getMasterEnabled();
    }
    setMasterEnabled(enabled) {
        return this.store.setMasterEnabled(enabled);
    }
    getReferenceChatHistory() {
        return this.store.getReferenceChatHistory();
    }
    setReferenceChatHistory(enabled) {
        return this.store.setReferenceChatHistory(enabled);
    }
    updateSessionSummary(sessionId, summary, workspaceId) {
        return this.store.updateSessionSummary(sessionId, summary, workspaceId);
    }
    listRecentSessionSummaries(options) {
        return this.store.listRecentSessionSummaries(options);
    }
    listHistoricalReferences(options) {
        return this.store.listHistoricalReferences(options);
    }
    listMemoryAudit(options) {
        return this.store.listMemoryAudit(options);
    }
    setMemoryPaused(id, paused) {
        return this.store.setMemoryPaused(id, paused);
    }
    listActivity(limit) {
        return this.store.listActivity(limit);
    }
    logActivity(entry) {
        this.store.logActivity(entry);
    }
    getLlmUsage(limit) {
        const activeRoute = this.llmAdapter?.getActiveRoute?.() ?? null;
        return this.store.getLlmUsage(limit, activeRoute);
    }
    resetLlmUsage() {
        this.store.resetLlmUsage();
    }
    getSmartModel() {
        return this.store.getSmartModel();
    }
    setSmartModel(model) {
        this.lastModelSyncAt = 0;
        return this.store.setSmartModel(model);
    }
    setHostModelDiscoverer(discoverer) {
        this.hostModelDiscoverer = discoverer;
    }
    async listAvailableModels(force = false) {
        const now = Date.now();
        if (!force && this.cachedModels.length > 0 && now - this.lastModelSyncAt < 15000) {
            return this.cachedModels;
        }
        if (!this.hostModelDiscoverer) {
            const selected = this.getSmartModel();
            const active = this.llmAdapter?.getActiveRoute?.() ?? null;
            const fallback = [];
            if (selected)
                fallback.push(selected);
            if (active && (!selected || selected.provider !== active.provider || selected.model !== active.model)) {
                fallback.push(active);
            }
            return fallback;
        }
        if (this.modelSyncInFlight)
            return this.modelSyncInFlight;
        const run = (async () => {
            try {
                const timeoutPromise = new Promise(resolve => setTimeout(() => resolve(this.cachedModels), 800));
                const found = await Promise.race([this.hostModelDiscoverer(), timeoutPromise]);
                this.cachedModels = found;
                this.lastModelSyncAt = Date.now();
                return found;
            }
            catch {
                return this.cachedModels;
            }
            finally {
                this.modelSyncInFlight = null;
            }
        })();
        this.modelSyncInFlight = run;
        return run;
    }
    getUiLanguage() {
        return this.store.getUiLanguage();
    }
    setUiLanguage(lang) {
        return this.store.setUiLanguage(lang);
    }
    getShowSoulTab() {
        return this.store.getShowSoulTab();
    }
    setShowSoulTab(enabled) {
        return this.store.setShowSoulTab(enabled);
    }
    getSoulProfile(personaId) {
        return this.store.getSoulProfile(personaId);
    }
    updateSoulProfile(personaId, patch) {
        return this.store.updateSoulProfile(personaId, patch);
    }
    importSoulMarkdown(personaId, markdown) {
        return this.store.importSoulMarkdown(personaId, markdown);
    }
    exportSoulMarkdown(personaId, lang) {
        return this.store.exportSoulMarkdown(personaId, lang);
    }
    addSoulTrait(personaId, text) {
        return this.store.addSoulTrait(personaId, text);
    }
    removeSoulTrait(personaId, traitId) {
        return this.store.removeSoulTrait(personaId, traitId);
    }
    crystallizeSoul(personaId, options) {
        return this.store.crystallizeSoul(personaId, options);
    }
    async regenerateSoulPortrait(personaId, options) {
        const targetId = personaId?.trim() || this.getActivePersona();
        const current = this.store.getSoulProfile(targetId);
        const memories = this.store.list({
            profile: this.profile,
            personaId: targetId,
            status: 'active',
            includePaused: false,
            limit: 120,
        });
        const lang = this.store.getUiLanguage();
        let portrait = synthesizeUserPortrait(memories, lang, this.privacy);
        if (options?.useLlm && this.store.getEngineMode() === 'smart' && this.llmAdapter) {
            const snippet = memories
                .slice(0, 20)
                .map(m => `- ${m.title}: ${m.summary}`)
                .join('\n');
            const safeSnippet = this.privacy.sanitizeForEgress(snippet);
            if (!(this.privacy.getPolicy().mode === 'reject' && safeSnippet.totalRedactions > 0) && safeSnippet.text) {
                const sysPrompt = lang === 'en'
                    ? 'Write a warm, grounded 2-3 sentence portrait of how the user likes to work and communicate, in plain English. Return JSON: {"portrait":"..."}.'
                    : '用自然、克制、有质感的大白话写一段 80~140 字的相处侧写（涵盖技术熟悉领域、偏好的方案风格与相处习惯），不要用客服腔和专业术语。仅返回 JSON：{"portrait":"..."}。';
                const raw = await this.intelligence.invokeBoundedSmartJson(sysPrompt, safeSnippet.text, Date.now(), 'distill');
                if (raw) {
                    try {
                        const parsed = JSON.parse(raw);
                        if (typeof parsed.portrait === 'string' && parsed.portrait.trim().length >= 16) {
                            portrait = this.privacy.sanitize(parsed.portrait.trim(), 'redact').text.slice(0, 260);
                        }
                    }
                    catch {
                        // Fall back silently to local portrait
                    }
                }
            }
        }
        return this.store.updateSoulProfile(targetId, {
            ...current,
            userPortrait: portrait,
            portraitLocked: false,
        });
    }
    getActivePersona() {
        return this.store.getActivePersona();
    }
    setActivePersona(personaId) {
        return this.store.setActivePersona(personaId);
    }
    listPersonas() {
        return this.store.listPersonas();
    }
    createPersona(input) {
        return this.store.createPersona(input);
    }
    deletePersona(personaId) {
        return this.store.deletePersona(personaId);
    }
    recordToolStep(step) {
        this.intelligence.recordToolStep(step);
    }
    listPendingHabits() {
        return this.store.listPendingHabits(this.profile);
    }
    async resolveHabitSuggestion(habitKey, decision) {
        const habit = this.store.getHabitByKey(habitKey, this.profile);
        if (!habit)
            return { accepted: false };
        if (decision === 'dismiss') {
            this.store.updateHabitStatus(habitKey, 'dismissed', this.profile);
            return { accepted: false };
        }
        const useEn = this.store.getUiLanguage() === 'en';
        const res = await this.save({
            tier: 'L0',
            category: 'rule',
            scope: 'global',
            personaId: this.getActivePersona(),
            title: useEn ? habit.titleEn : habit.titleZh,
            content: useEn ? habit.ruleEn : habit.ruleZh,
            tags: ['habit-observed', habit.habitKey],
            confidence: 1.0,
            importance: 2.0,
            changeReason: 'Accepted from style/habit observer',
        });
        this.store.updateHabitStatus(habitKey, 'accepted', this.profile);
        return { accepted: true, record: res.record };
    }
    listPendingConflicts() {
        return this.store.listPendingConflicts(this.profile);
    }
    resolveRuleConflict(conflictId, decision) {
        return this.store.resolveRuleConflict(conflictId, decision);
    }
    getReviewBeforeSave() {
        return this.store.getReviewBeforeSave();
    }
    setReviewBeforeSave(enabled) {
        return this.store.setReviewBeforeSave(enabled);
    }
    listPendingReviews() {
        return this.store.listPendingReviews(this.profile);
    }
    async resolvePendingReview(id, decision) {
        const item = this.store.getPendingReviewById(id);
        if (!item)
            return { approved: false };
        if (decision === 'reject') {
            this.store.deletePendingReview(id);
            return { approved: false };
        }
        if (item.targetRevision !== null) {
            const target = item.supersedesId ? this.store.getById(item.supersedesId) : null;
            if (target && (target.status !== 'active' || target.revision !== item.targetRevision)) {
                this.store.deletePendingReview(id);
                return { approved: false };
            }
        }
        const res = await this.save({
            tier: item.tier,
            category: item.category,
            scope: item.scope,
            workspaceId: item.scope === 'global' ? 'global' : item.workspaceId,
            profile: item.profile,
            personaId: item.personaId,
            title: item.title,
            content: item.content,
            pitfallTrigger: item.pitfallTrigger,
            pitfallFix: item.pitfallFix,
            tags: [...item.tags],
            confidence: item.confidence,
            changeReason: 'Approved from pending review queue',
            sourceSessionId: item.sourceSessionId,
            sourceKind: 'user_confirmed',
            confirmed: true,
            lastValidatedAt: Date.now(),
            topicKey: item.topicKey,
            supersedesId: item.supersedesId,
            sessionOnly: item.sessionOnly,
        });
        this.store.deletePendingReview(id);
        return { approved: true, record: res.record };
    }
    async approveAllPendingReviews() {
        const items = this.listPendingReviews();
        let approvedCount = 0;
        for (const item of items) {
            const res = await this.resolvePendingReview(item.id, 'approve');
            if (res.approved)
                approvedCount += 1;
        }
        return { approvedCount };
    }
    async save(input) {
        const resolvedProjectKey = input.scope === 'global' || input.sessionOnly || input.category === 'todo'
            ? null
            : input.projectKey !== undefined
                ? input.projectKey
                : !input.workspaceId || input.workspaceId === this.workspaceId
                    ? this.projectMemoryKey
                    : null;
        const res = await this.store.upsertMemory({
            ...input,
            workspaceId: input.scope === 'global' ? 'global' : (input.workspaceId ?? this.workspaceId),
            projectKey: resolvedProjectKey,
            profile: input.profile ?? this.profile,
        });
        if (!input.skipConflictCheck && !input.supersedesId && res.outcome === 'created') {
            await this.intelligence.detectRuleClashes(res.record);
        }
        if (!this._disposed &&
            !input.supersedesId &&
            res.outcome === 'created' &&
            res.record.tier !== 'L0' &&
            this.store.getEngineMode() === 'smart') {
            const visibleTagCount = res.record.tags.filter(t => t &&
                !t.startsWith('auto-') &&
                !t.startsWith('tpl:') &&
                t !== 'habit-observed' &&
                t !== 'pitfall-vaccine' &&
                t !== 'tool').length;
            if (visibleTagCount < 3) {
                const task = this.intelligence
                    .enrichMemoryTags(res.record)
                    .then(() => undefined)
                    .catch(() => undefined);
                this.backgroundTasks.add(task);
                void task.finally(() => this.backgroundTasks.delete(task));
            }
        }
        return res;
    }
    async saveFromHistoryReference(input) {
        const session = this.store.getSession(input.sessionId);
        if (!session ||
            session.memoryPaused ||
            session.workspaceId !== input.workspaceId ||
            !session.summary ||
            session.summary !== input.expectedSummary) {
            throw new Error('History reference is stale, paused, or outside the requested workspace');
        }
        return this.save({
            ...input.memory,
            workspaceId: input.workspaceId,
            sourceSessionId: input.sessionId,
            sourceKind: 'session_summary',
            confirmed: true,
            lastValidatedAt: Date.now(),
        });
    }
    backgroundTasks = new Set();
    /** Preview helper matching real recall behavior (local hybrid -> broad intent -> Smart fallback). */
    async recallFallbackForPreview(params) {
        const intent = detectBroadIntent(params.query);
        if (intent) {
            const items = collectBroadIntentMemories(this.store, this.profile, {
                intent,
                workspaceId: params.workspaceId,
                personaId: params.personaId,
                sessionId: params.sessionId,
                scope: params.scope,
                limit: params.limit ?? 6,
            });
            if (items.length > 0)
                return items;
        }
        if (this.store.getEngineMode() === 'smart') {
            const pool = this.store
                .list({
                workspaceId: params.workspaceId,
                profile: this.profile,
                personaId: params.personaId,
                sessionId: params.sessionId,
                scope: params.scope,
                status: 'active',
                limit: 25,
            })
                .filter(r => r.tier !== 'L0');
            return this.intelligence.selectRelevantByLlm(params.query, pool);
        }
        return [];
    }
    async search(options) {
        const resolvedProjectKey = options.projectKey !== undefined
            ? options.projectKey
            : options.workspaceId && options.workspaceId !== this.workspaceId
                ? null
                : this.projectMemoryKey;
        return this.store.search({
            ...options,
            workspaceId: options.workspaceId ?? this.workspaceId,
            projectKey: resolvedProjectKey,
            profile: options.profile ?? this.profile,
        });
    }
    async correct(params) {
        const resolvedSourceKind = params.sourceKind ?? 'user_confirmed';
        const resolvedConfirmed = params.confirmed ?? true;
        const existing = this.store.resolveActiveReplacement(params.targetId) ?? this.store.getById(params.targetId);
        if (!existing) {
            throw new Error(`Cannot correct memory "${params.targetId}": record not found`);
        }
        const nextScope = params.newScope ?? existing.scope;
        const nextTier = params.newTier ?? existing.tier;
        const nextWorkspaceId = nextScope === 'global'
            ? 'global'
            : (params.workspaceId ?? (existing.workspaceId !== 'global' ? existing.workspaceId : this.workspaceId));
        return this.store.upsertMemory({
            tier: nextTier,
            category: nextTier === 'L0' ? 'rule' : existing.category,
            scope: nextScope,
            workspaceId: nextWorkspaceId,
            profile: existing.profile,
            personaId: params.newPersonaId ?? existing.personaId,
            topicKey: existing.topicKey,
            title: params.newTitle ?? existing.title,
            content: params.newContent,
            summary: params.newSummary,
            pitfallTrigger: params.newPitfallTrigger !== undefined ? params.newPitfallTrigger : existing.pitfallTrigger,
            pitfallFix: params.newPitfallFix !== undefined ? params.newPitfallFix : existing.pitfallFix,
            tags: params.tags ?? [...existing.tags],
            confidence: Math.max(0.85, existing.confidence),
            importance: nextTier === 'L0' ? Math.max(2.0, existing.importance) : existing.importance,
            supersedesId: existing.id,
            changeReason: params.reason,
            sourceSessionId: params.newSourceSessionId !== undefined ? params.newSourceSessionId : existing.sourceSessionId,
            projectKey: existing.projectKey,
            sourceKind: resolvedSourceKind,
            confirmed: resolvedConfirmed,
            lastValidatedAt: resolvedConfirmed ? Date.now() : null,
            allowScopeMigration: resolvedSourceKind === 'user_confirmed',
            allowUnconfirmedSupersede: resolvedSourceKind === 'tool_result',
            sessionOnly: params.newSessionOnly !== undefined ? params.newSessionOnly : existing.sessionOnly,
            paused: existing.paused,
            expiresAt: nextTier === 'L0' ? null : (params.newExpiresAt !== undefined ? params.newExpiresAt : existing.expiresAt),
        });
    }
    forget(id, reason) {
        return this.store.trashMemory(id, reason);
    }
    restore(id) {
        return this.store.restoreMemory(id);
    }
    purgeTrash(id) {
        return this.store.purgeTrashed(id);
    }
    rollback(id, reason) {
        return this.store.rollbackMemory(id, reason);
    }
    getById(id) {
        return this.store.getById(id);
    }
    getByIds(ids) {
        return this.store.getByIds(ids);
    }
    getRelatedMemories(memoryId, options) {
        return this.store.getRelatedMemories(memoryId, options);
    }
    getVersionChain(id) {
        return this.store.getVersionChain(id);
    }
    list(filter) {
        return this.store.list({
            ...filter,
            workspaceId: filter?.workspaceId ?? this.workspaceId,
            profile: filter?.profile ?? this.profile,
        });
    }
    getRevisions(memoryId) {
        return this.store.getRevisions(memoryId);
    }
    runMaintenance(now) {
        return this.store.runMaintenance(now);
    }
    tidy(workspaceId, now) {
        return this.store.tidy(workspaceId, now);
    }
    getPrivacyState() {
        const policy = this.privacy.getPolicy();
        return {
            enabled: policy.enabled,
            mode: policy.mode,
            totalRedactions: this.store.getTotalRedactions(),
        };
    }
    setPrivacyPolicy(policy) {
        this.privacy.setPolicy(policy);
        return this.getPrivacyState();
    }
    async distillTurn(payload) {
        return this.distiller.distillTurn(payload);
    }
    enqueueDistill(payload) {
        this.distiller.enqueue(payload);
    }
    async drainBackgroundTasks() {
        await this.distiller.drain();
        if (this.backgroundTasks.size > 0) {
            await Promise.allSettled([...this.backgroundTasks]);
        }
    }
    stats() {
        return this.store.stats();
    }
    exportJson(workspaceId) {
        return this.store.exportJson(workspaceId);
    }
    exportMarkdown(workspaceId, lang = 'zh') {
        const isEn = lang === 'en';
        const mask = (t) => t.replace(/\[REDACTED:[A-Z0-9_]+\]/g, isEn ? '[Masked]' : '[已脱敏]');
        const scope = workspaceId === 'global' ? 'global' : 'all';
        const wsArg = workspaceId === 'global' ? undefined : (workspaceId ?? this.workspaceId);
        const records = this.store.list({ workspaceId: wsArg, scope, status: 'active', limit: 500 });
        const permanent = records.filter(r => r.category !== 'pitfall' && r.tier === 'L0');
        const project = records.filter(r => r.category !== 'pitfall' && r.tier === 'L1');
        const experience = records.filter(r => r.category !== 'pitfall' && r.tier === 'L2');
        const pitfalls = records.filter(r => r.category === 'pitfall');
        const lines = [
            isEn ? '# Memory Export' : '# 记忆导出',
            '',
            isEn ? `Exported: ${new Date().toISOString()}` : `导出时间：${new Date().toLocaleString('zh-CN')}`,
            '',
        ];
        const writeSection = (heading, items, isPitfall = false) => {
            lines.push(`## ${heading} (${items.length})`, '');
            if (items.length === 0) {
                lines.push(isEn ? '_None._' : '_暂无。_', '');
                return;
            }
            for (const r of items) {
                lines.push(`### ${mask(r.title)}`);
                if (isPitfall && r.pitfallTrigger && r.pitfallFix) {
                    lines.push(`- ${isEn ? 'Issue' : '问题'}: ${mask(r.pitfallTrigger)}`);
                    lines.push(`- ${isEn ? 'Fix' : '做法'}: ${mask(r.pitfallFix)}`);
                }
                else {
                    lines.push('', mask(r.content));
                }
                const visibleTags = r.tags.filter(t => !t.startsWith('auto-') && !t.startsWith('tpl:') && t !== 'habit-observed' && t !== 'pitfall-vaccine' && t !== 'tool');
                if (visibleTags.length > 0) {
                    lines.push('', `${isEn ? 'Tags' : '标签'}: ${visibleTags.map(t => `\`${t}\``).join(' ')}`);
                }
                lines.push('');
            }
        };
        writeSection(isEn ? 'Always-On Rules' : '常驻规则', permanent);
        writeSection(isEn ? 'Workspace Notes' : '工作区备忘', project);
        writeSection(isEn ? 'Long-Term Memory' : '长期经验', experience);
        writeSection(isEn ? 'Pitfall Fixes' : '避坑经验', pitfalls, true);
        return lines.join('\n');
    }
    syncProjectAgentsMd(workspaceId, lang = 'zh') {
        const targetWs = workspaceId && workspaceId !== 'global' ? workspaceId : this.workspaceId;
        const ws = this.store.listWorkspaces().find(w => w.workspaceId === targetWs);
        if (!ws?.folderPath) {
            throw new Error('No local workspace folder path available to sync AGENTS.md');
        }
        const projectKey = this.resolveProjectMemoryKey(ws.folderPath);
        const active = this.store.list({
            workspaceId: targetWs,
            projectKey,
            profile: this.profile,
            status: 'active',
            scope: 'workspace',
            limit: 120,
        });
        const bullets = [];
        for (const r of active) {
            if (r.category === 'pitfall' && (r.confirmed || r.preventedCount > 0 || (r.helpfulCount ?? 0) > 0)) {
                const line = r.pitfallTrigger && r.pitfallFix
                    ? `${r.title}: ${r.pitfallTrigger} -> ${r.pitfallFix}`
                    : `${r.title}: ${r.summary}`;
                bullets.push(line);
            }
            else if (r.confirmed && (r.tier === 'L0' || r.category === 'rule' || r.category === 'decision')) {
                bullets.push(`${r.title}: ${r.summary}`);
            }
        }
        return syncProjectAgentsFile(ws.folderPath, bullets, lang, this.privacy);
    }
    setCoexistingPlugins(names) {
        this.coexistingPlugins = [...new Set(names.filter(Boolean))];
    }
    getCoexistingPlugins() {
        return this.coexistingPlugins;
    }
    enqueueHotPathStats(params) {
        this.store.enqueueHotPathStats(params);
    }
    flushPendingStats() {
        this.store.flushPendingStats();
    }
    recordRecallOutcome(memoryIds, outcome) {
        return this.store.recordRecallOutcome(memoryIds, outcome);
    }
    recordSessionDeadEnd(sessionId, workspaceId, summary) {
        this.store.recordSessionDeadEnd(sessionId, workspaceId, summary);
    }
    markSessionCompacted(sessionId) {
        this.store.markSessionCompacted(sessionId);
    }
    findMatchingPitfallReflex(errorText, options) {
        return this.store.findMatchingPitfallReflex(errorText, options);
    }
    hasReflexSent(sessionId, memoryId) {
        return this.reflexSentBySession.get(sessionId)?.has(memoryId) ?? false;
    }
    markReflexSent(sessionId, memoryId) {
        let set = this.reflexSentBySession.get(sessionId);
        if (!set) {
            if (this.reflexSentBySession.size >= 200) {
                const oldest = this.reflexSentBySession.keys().next().value;
                if (oldest !== undefined)
                    this.reflexSentBySession.delete(oldest);
            }
            set = new Set();
            this.reflexSentBySession.set(sessionId, set);
        }
        set.add(memoryId);
    }
    consumeLastRecalled(sessionId) {
        const ids = this.lastRecalledBySession.get(sessionId) ?? [];
        this.lastRecalledBySession.delete(sessionId);
        return ids;
    }
    async importJson(jsonText) {
        return this.store.importJson(jsonText);
    }
    getLastSnapshotInfo() {
        return this.store.getLastSnapshotInfo();
    }
    async rollbackToLastSnapshot() {
        return this.store.rollbackToLastSnapshot();
    }
    vacuumBackupTo(destPath) {
        this.store.vacuumBackupTo(destPath);
    }
    getObservabilityMetrics(now) {
        return this.store.getObservabilityMetrics(now);
    }
    renderPinnedSection(workspaceId, personaId, sessionId, projectKey, isSubagent = false) {
        const targetWs = workspaceId ?? this.workspaceId;
        const resolvedProjectKey = projectKey !== undefined ? projectKey : targetWs === this.workspaceId ? this.projectMemoryKey : null;
        return this.injector.renderPinnedSection(targetWs, personaId, sessionId, resolvedProjectKey, isSubagent);
    }
    renderWorkingContext(workspaceId, personaId, sessionId, projectKey, isSubagent = false) {
        const targetWs = workspaceId ?? this.workspaceId;
        const resolvedProjectKey = projectKey !== undefined ? projectKey : targetWs === this.workspaceId ? this.projectMemoryKey : null;
        return this.injector.renderWorkingContext(targetWs, undefined, personaId, sessionId, resolvedProjectKey, isSubagent);
    }
    async buildRecallReminder(params) {
        const resolvedProjectKey = params.projectKey !== undefined
            ? params.projectKey
            : params.workspaceId === this.workspaceId
                ? this.projectMemoryKey
                : null;
        const res = await this.injector.buildRecallReminder({
            ...params,
            projectKey: resolvedProjectKey,
            now: params.now,
        });
        if (res.injectedIds.length > 0 && params.sessionId && !params.isSubagent) {
            if (this.lastRecalledBySession.size >= 200) {
                const oldest = this.lastRecalledBySession.keys().next().value;
                if (oldest !== undefined)
                    this.lastRecalledBySession.delete(oldest);
            }
            this.lastRecalledBySession.set(params.sessionId, [...res.injectedIds]);
        }
        return res;
    }
    async dispose() {
        if (this._disposed)
            return;
        this._disposed = true;
        this._webUiUrl = null;
        await this.distiller.flushDeferredSessions();
        this.distiller.markDisposed();
        await this.drainBackgroundTasks();
        this.intelligence.clearTrajectories();
        this.injector.clearSessionCache();
        this.lastRecalledBySession.clear();
        this.reflexSentBySession.clear();
        this.store.close();
    }
}
/**
 * Cordis plugin entry point for DeepSeek Harness (DSH).
 * All registrations (service, local Web UI server, systemPrompt sections/contexts,
 * 4 model-callable memory_* tools, event listeners, and maintenance timer)
 * are 100% reversible on unload / HMR reload.
 */
export async function apply(ctx, rawConfig) {
    const config = resolveConfig(rawConfig);
    let lastModelRoute = null;
    const observedRoutes = new Map();
    const captureModelRoute = (agent) => {
        try {
            if (!agent || typeof agent !== 'object')
                return;
            const a = agent;
            const sel = typeof a.model?.currentSelection === 'function'
                ? a.model.currentSelection()
                : typeof a.model?.current === 'function'
                    ? a.model.current()
                    : a.options;
            if (sel?.provider && sel?.model) {
                const route = { provider: String(sel.provider).trim(), model: String(sel.model).trim() };
                lastModelRoute = route;
                observedRoutes.set(`${route.provider}::${route.model}`, route);
                if (observedRoutes.size > 30) {
                    const oldest = observedRoutes.keys().next().value;
                    if (oldest)
                        observedRoutes.delete(oldest);
                }
            }
        }
        catch {
            // ignore
        }
    };
    const service = new MemoryCortexService(config, createLlmDistillAdapter(ctx, () => lastModelRoute, () => service.getSmartModel()));
    service.setHostModelDiscoverer(() => discoverHostModels(ctx, observedRoutes, service.getSmartModel(), service.getLlmUsage(1).byModel.map(m => ({ provider: m.provider, model: m.model }))));
    // 1. Provide `ctx.memoryCortex` service (Cordis reverses on dispose)
    ctx.provide('memoryCortex', service);
    // 1b. Non-blocking background embedding reindex when provider/model/dimensions change
    service.trackBackgroundTask(service.reindexEmbeddings());
    // 2. Register reversible service lifecycle cleanup (LIFO teardown: stop timer -> drain async tasks -> close SQLite)
    let maintenanceTimer = null;
    if (config.metabolism.maintenanceIntervalMs > 0) {
        maintenanceTimer = setInterval(() => {
            if (!service.disposed) {
                try {
                    service.runMaintenance();
                }
                catch {
                    // Periodic background GC failures never crash host runtime
                }
            }
        }, config.metabolism.maintenanceIntervalMs);
        maintenanceTimer.unref?.();
    }
    ctx.effect(() => async () => {
        if (maintenanceTimer !== null) {
            clearInterval(maintenanceTimer);
            maintenanceTimer = null;
        }
        await service.dispose();
    });
    // 3. Visual Memory Management UI:
    //    - Inside DSH: mount directly onto `ctx.webServer` at `/dsh-memory-cortex` (no separate port needed!)
    //    - Standalone: only start a local TCP server when `config.webUi.standalone === true`
    const webUi = new MemoryWebUiServer(service, config);
    if (config.webUi.enabled) {
        try {
            ctx.inject(['webServer'], (subCtx) => {
                try {
                    const checkRejected = (req, res) => {
                        try {
                            const conn = typeof subCtx.get === 'function' ? subCtx.get('connection') : undefined;
                            if (!conn || typeof conn.requestRejection !== 'function')
                                return false;
                            const code = conn.requestRejection(req);
                            if (!code)
                                return false;
                            res.statusCode = code;
                            res.end();
                            return true;
                        }
                        catch {
                            return false;
                        }
                    };
                    const routeHandler = (req, res) => {
                        if (checkRejected(req, res))
                            return;
                        void webUi.handleRequest(req, res, '/dsh-memory-cortex').catch(() => {
                            if (!res.headersSent) {
                                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                            }
                            res.end(JSON.stringify({ error: 'internal', message: '操作暂时没成功，请稍后再试' }));
                        });
                    };
                    const conn = typeof subCtx.get === 'function' ? subCtx.get('connection') : undefined;
                    const platformAuth = Boolean(conn && typeof conn.requestRejection !== 'function' && typeof conn.admit === 'function');
                    const offPrefix = subCtx.webServer.register({
                        kind: 'prefix',
                        path: '/dsh-memory-cortex',
                        ...(platformAuth ? { auth: 'required' } : {}),
                        handler: routeHandler,
                    });
                    service.setWebUiUrl('/dsh-memory-cortex/');
                    subCtx.effect(() => () => {
                        service.setWebUiUrl(null);
                        try {
                            offPrefix();
                        }
                        catch { /* ignore */ }
                    });
                }
                catch {
                    // webServer mount failure must never crash host startup
                }
            });
        }
        catch {
            // ignore if host does not support webServer injection
        }
        if (config.webUi.standalone) {
            const url = await webUi.start();
            service.setWebUiUrl(url);
            ctx.effect(() => async () => {
                service.setWebUiUrl(null);
                await webUi.stop();
            });
        }
    }
    // 3b. Read-only, zero-intrusion detection of coexisting soul/memory plugins
    try {
        const detected = [];
        const probeKeys = [
            ['soul', 'dsh-soul'],
            ['dshSoul', 'dsh-soul'],
            ['soulMd', 'dsh-soul-md'],
            ['dshSoulMd', 'dsh-soul-md'],
        ];
        for (const [key, label] of probeKeys) {
            try {
                if (ctx.get?.(key)) {
                    if (!detected.includes(label))
                        detected.push(label);
                }
            }
            catch {
                // ignore read-only probe error
            }
        }
        service.setCoexistingPlugins(detected);
    }
    catch {
        // ignore
    }
    // 4. Inject into DSH `systemPrompt` service when mounted (L0 KV-Cache stable section + L1 working context)
    try {
        ctx.inject(['systemPrompt'], (subCtx) => {
            try {
                const disposePinned = subCtx.systemPrompt.section({
                    name: 'memory-cortex:pinned',
                    order: 550,
                    interpolate: false,
                    text: (asmCtx) => {
                        try {
                            const cwd = asmCtx.session?.cwd ?? asmCtx.session?.header?.cwd ?? asmCtx.agent?.session?.cwd;
                            const sessionId = asmCtx.session?.id ?? asmCtx.agent?.session?.id;
                            const isSubagent = asmCtx.session?.header?.origin === 'subagent';
                            return service.renderPinnedSection(service.resolveWorkspaceId(cwd), undefined, sessionId, service.resolveProjectMemoryKey(cwd), isSubagent);
                        }
                        catch {
                            return '';
                        }
                    },
                    retirement: 'Persistent memory rules section retired.',
                });
                const disposeWorking = subCtx.systemPrompt.context({
                    name: 'memory-cortex:working',
                    order: 150,
                    interpolate: false,
                    text: (asmCtx) => {
                        try {
                            const cwd = asmCtx.session?.cwd ?? asmCtx.session?.header?.cwd ?? asmCtx.agent?.session?.cwd;
                            const sessionId = asmCtx.session?.id ?? asmCtx.agent?.session?.id;
                            const isSubagent = asmCtx.session?.header?.origin === 'subagent';
                            return service.renderWorkingContext(service.resolveWorkspaceId(cwd), undefined, sessionId, service.resolveProjectMemoryKey(cwd), isSubagent);
                        }
                        catch {
                            return '';
                        }
                    },
                });
                subCtx.effect(() => () => {
                    try {
                        disposeWorking();
                    }
                    catch { /* ignore */ }
                    try {
                        disposePinned();
                    }
                    catch { /* ignore */ }
                });
            }
            catch {
                // systemPrompt registration failure must never crash host
            }
        });
    }
    catch {
        // ignore
    }
    // 5. Register 4 compact model-callable tools into `ctx.tools` when mounted
    try {
        ctx.inject(['tools'], (subCtx) => {
            const disposers = [];
            for (const tool of createMemoryTools(service)) {
                try {
                    disposers.push(subCtx.tools.register(tool));
                }
                catch {
                    // Isolate individual tool registration failures
                }
            }
            subCtx.effect(() => () => {
                for (const dispose of disposers.reverse()) {
                    try {
                        dispose();
                    }
                    catch { /* ignore */ }
                }
            });
        });
    }
    catch {
        // ignore
    }
    // 5b. Sync existing DSH sessions (with real titles) from `ctx.sessionQuery` when mounted
    try {
        ctx.inject(['sessionQuery'], (subCtx) => {
            const syncer = async () => {
                if (service.disposed)
                    return 0;
                const query = subCtx.sessionQuery;
                if (!query || typeof query.listSessions !== 'function')
                    return 0;
                const records = await query.listSessions();
                const archivedIds = new Set();
                const pinnedIds = new Set();
                try {
                    const wsReg = ctx.get('workspaceRegistry');
                    if (wsReg && typeof wsReg === 'object') {
                        if (Array.isArray(wsReg.archivedSessionIds)) {
                            for (const id of wsReg.archivedSessionIds) {
                                if (typeof id === 'string' && id)
                                    archivedIds.add(id);
                            }
                        }
                        if (Array.isArray(wsReg.pinnedSessionIds)) {
                            for (const id of wsReg.pinnedSessionIds) {
                                if (typeof id === 'string' && id)
                                    pinnedIds.add(id);
                            }
                        }
                        const wsList = typeof wsReg.listWorkspaces === 'function'
                            ? wsReg.listWorkspaces()
                            : Array.isArray(wsReg.workspaces)
                                ? wsReg.workspaces
                                : [];
                        if (Array.isArray(wsList)) {
                            for (const w of wsList) {
                                if (!w || typeof w !== 'object')
                                    continue;
                                const obj = w;
                                if (Array.isArray(obj.archivedSessionIds)) {
                                    for (const id of obj.archivedSessionIds) {
                                        if (typeof id === 'string' && id)
                                            archivedIds.add(id);
                                    }
                                }
                                if (Array.isArray(obj.pinnedSessionIds)) {
                                    for (const id of obj.pinnedSessionIds) {
                                        if (typeof id === 'string' && id)
                                            pinnedIds.add(id);
                                    }
                                }
                            }
                        }
                    }
                }
                catch {
                    // workspaceRegistry is optional on older DSH hosts
                }
                const isExplicitlyBlankRecord = (r) => r.blank === true ||
                    r.isEmpty === true ||
                    r.empty === true ||
                    r.sessionListMetadata?.blank === true ||
                    (typeof r.turnCount === 'number' && r.turnCount <= 0 && !r.live) ||
                    (typeof r.messageCount === 'number' && r.messageCount <= 0 && !r.live);
                const visible = records
                    .filter(r => r &&
                    r.header &&
                    r.header.id &&
                    r.header.origin !== 'subagent' &&
                    r.header.origin !== 'side' &&
                    r.archived !== true &&
                    !isExplicitlyBlankRecord(r) &&
                    !archivedIds.has(r.header.id))
                    .slice(0, 200);
                const pinnedRows = visible.filter(r => r.pinned === true || pinnedIds.has(r.header.id));
                const normalRows = visible.filter(r => !(r.pinned === true || pinnedIds.has(r.header.id)));
                const ordered = [...pinnedRows, ...normalRows];
                if (ordered.length === 0) {
                    if (records.length > 0 || archivedIds.size > 0) {
                        service.markMissingSessionsArchived(new Set());
                    }
                    return 0;
                }
                const titleMap = new Map();
                const blankTitleIds = new Set();
                if (typeof query.readTitleSnapshots === 'function') {
                    try {
                        const snaps = await query.readTitleSnapshots(ordered.map(r => r.header.id));
                        for (const snap of snaps) {
                            if (snap.status !== 'fulfilled')
                                continue;
                            if (snap.value?.blank === true) {
                                blankTitleIds.add(snap.sessionId);
                                continue;
                            }
                            const raw = snap.value?.title;
                            let text = '';
                            if (typeof raw === 'string')
                                text = raw.trim();
                            else if (raw && typeof raw === 'object') {
                                text = String(raw.title ?? raw.text ?? raw.value ?? '').trim();
                            }
                            if (text) {
                                titleMap.set(snap.sessionId, text);
                            }
                            else {
                                // DSH keeps `titleSnapshot: null` on blank unstarted sessions (0 user prompts),
                                // whereas every started chat gets at least a fallback title snapshot.
                                blankTitleIds.add(snap.sessionId);
                            }
                        }
                    }
                    catch {
                        // Title fetch failure falls back gracefully to timestamp labels
                    }
                }
                const isGenericFallbackTitle = (title) => !title || ((title.startsWith('会话 ') || title.startsWith('对话 ')) && title.length <= 16);
                const nonBlankOrdered = ordered.filter(rec => {
                    const id = rec.header.id;
                    if (!blankTitleIds.has(id))
                        return true;
                    if (rec.pinned === true || pinnedIds.has(id))
                        return true;
                    const existing = service.getSessionSettings(id);
                    if (existing && (!isGenericFallbackTitle(existing.title) || Boolean(existing.summary?.trim()))) {
                        return true;
                    }
                    return false;
                });
                const activeIdSet = new Set(nonBlankOrdered.map(r => r.header.id));
                if (nonBlankOrdered.length === 0) {
                    if (records.length > 0 || archivedIds.size > 0) {
                        service.markMissingSessionsArchived(activeIdSet);
                    }
                    return 0;
                }
                let synced = 0;
                for (let i = 0; i < nonBlankOrdered.length; i += 1) {
                    const rec = nonBlankOrdered[i];
                    const id = rec.header.id;
                    const wsId = rec.header.cwd ? service.resolveWorkspaceId(rec.header.cwd) : service.workspaceId;
                    const realTitle = titleMap.get(id);
                    const ts = typeof rec.updatedAt === 'number'
                        ? rec.updatedAt
                        : typeof rec.lastActivityAt === 'number'
                            ? rec.lastActivityAt
                            : typeof rec.lastEventAt === 'number'
                                ? rec.lastEventAt
                                : typeof rec.header.createdAt === 'number'
                                    ? rec.header.createdAt
                                    : Date.now();
                    const d = new Date(ts);
                    const pad = (n) => String(n).padStart(2, '0');
                    const fallbackTitle = `会话 ${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
                    service.registerSession({
                        sessionId: id,
                        workspaceId: wsId,
                        title: realTitle ?? fallbackTitle,
                        isExplicitTitle: Boolean(realTitle),
                        lastSeenAt: ts,
                        sortOrder: i + 1,
                        archived: false,
                    });
                    synced += 1;
                }
                service.markMissingSessionsArchived(activeIdSet);
                return synced;
            };
            service.setHostSessionSyncer(syncer);
            void service.syncHostSessions(true);
            subCtx.effect(() => () => {
                service.setHostSessionSyncer(null);
            });
        });
    }
    catch {
        // Host may not expose sessionQuery — live event capture still works
    }
    // 5c. Legacy DSH fallback: sync live sessions from `ctx.sessions` when `sessionQuery` is unavailable
    try {
        const syncFromLiveRegistry = async () => {
            if (service.disposed)
                return 0;
            const reg = ctx.get('sessions');
            if (!reg)
                return 0;
            let iterable = null;
            if (typeof reg.list === 'function') {
                const res = reg.list();
                if (Array.isArray(res))
                    iterable = res;
            }
            else if (typeof reg.values === 'function') {
                iterable = reg.values();
            }
            else if (typeof reg[Symbol.iterator] === 'function') {
                iterable = reg;
            }
            if (!iterable)
                return 0;
            let count = 0;
            for (const raw of iterable) {
                if (!raw || typeof raw !== 'object')
                    continue;
                const s = raw;
                if (s.header?.origin === 'subagent')
                    continue;
                const id = s.id ?? s.header?.id;
                if (!id || typeof id !== 'string')
                    continue;
                const cwd = s.cwd ?? s.header?.cwd;
                const wsId = cwd ? service.resolveWorkspaceId(cwd) : service.workspaceId;
                const title = typeof s.title === 'string' && s.title.trim() ? s.title.trim() : undefined;
                service.registerSession({
                    sessionId: id,
                    workspaceId: wsId,
                    title,
                    isExplicitTitle: Boolean(title),
                    lastSeenAt: typeof s.header?.createdAt === 'number' ? s.header.createdAt : Date.now(),
                });
                count += 1;
            }
            return count;
        };
        if (!ctx.get('sessionQuery') && ctx.get('sessions')) {
            service.setHostSessionSyncer(syncFromLiveRegistry);
            void service.syncHostSessions(true);
        }
    }
    catch {
        // ignore on hosts without legacy sessions registry
    }
    // 6. Hook `agent/pre-step` for on-demand L2 dynamic recall (human user steps ONLY, skips tool/result loops)
    const ALL_MEMORY_TOOLS = new Set(['memory_save', 'memory_search', 'memory_correct', 'memory_forget']);
    const WRITE_MEMORY_TOOLS = new Set(['memory_save', 'memory_correct', 'memory_forget']);
    const pruneDecisionTools = (decision, isSubagent, memoryDisabled) => {
        if (Object.isFrozen(decision))
            return decision;
        const rawTools = decision.tools;
        if (!Array.isArray(rawTools))
            return decision;
        const blocked = memoryDisabled ? ALL_MEMORY_TOOLS : isSubagent ? WRITE_MEMORY_TOOLS : null;
        if (!blocked)
            return decision;
        const filtered = rawTools.filter(item => {
            const toolName = typeof item === 'string'
                ? item
                : item && typeof item === 'object' && typeof item.name === 'string'
                    ? item.name
                    : null;
            return !toolName || !blocked.has(toolName);
        });
        return { ...decision, tools: filtered };
    };
    ctx.on('agent/pre-step', async (payload, next) => {
        captureModelRoute(payload.agent);
        const rawDecision = await next();
        try {
            if (service.disposed || rawDecision.kind === 'reject' || payload.signal?.aborted) {
                return rawDecision;
            }
            const sessionId = payload.agent?.session?.id ?? payload.agent?.id ?? 'default-session';
            const isSubagent = payload.agent?.session?.header?.origin === 'subagent';
            const sessionPaused = Boolean(sessionId && sessionId !== 'default-session' && service.getSessionSettings(sessionId)?.memoryPaused);
            const memoryDisabled = !service.getMasterEnabled() || sessionPaused;
            const decision = pruneDecisionTools(rawDecision, isSubagent, memoryDisabled);
            const userMsg = [...decision.messages].reverse().find(m => m.source?.kind === 'user');
            if (!userMsg)
                return decision;
            const queryText = extractMessageText(userMsg).trim();
            if (queryText.length < 2)
                return decision;
            const workspaceId = service.resolveWorkspaceId(payload.agent?.session?.cwd);
            if (!isSubagent && sessionId && sessionId !== 'default-session') {
                const snippet = queryText.split(/[\r\n]/)[0]?.trim() ?? queryText;
                service.registerSession({
                    sessionId,
                    workspaceId,
                    title: snippet.length > 26 ? `${snippet.slice(0, 24)}…` : snippet,
                    isExplicitTitle: false,
                });
                if (!memoryDisabled) {
                    const prevRecalledIds = service.consumeLastRecalled(sessionId);
                    if (prevRecalledIds.length > 0) {
                        const isUserCorrection = /(?:不对|不是这个意思|别这么改|改错了|不要这样|帮倒忙|说错了|记错了|wrong|not what i meant|don't do that|that's incorrect)/i.test(queryText);
                        service.enqueueHotPathStats({
                            outcome: {
                                ids: prevRecalledIds,
                                kind: isUserCorrection ? 'harmful' : 'helpful',
                            },
                        });
                    }
                }
            }
            const recall = await service.buildRecallReminder({
                sessionId,
                workspaceId,
                projectKey: service.resolveProjectMemoryKey(payload.agent?.session?.cwd),
                query: queryText,
                turn: payload.turn,
                isSubagent,
            });
            if (!recall.text)
                return decision;
            const reminderMessage = {
                id: randomUUID(),
                role: 'user',
                content: [{ type: 'text', text: recall.text }],
                source: {
                    kind: 'memory-cortex-recall',
                    form: 'snapshot',
                    sections: [{ name: 'memory-cortex-recall', text: recall.text }],
                },
            };
            return {
                ...decision,
                messages: [...decision.messages, reminderMessage],
            };
        }
        catch {
            return rawDecision;
        }
    });
    // 7. Hook turn completion events for non-blocking asynchronous distillation & pitfall tracking
    // Real DSH `agent/turn-stopping` carries no text, so collect it from `session/event`.
    const capture = new TurnCapture({
        onSessionActivity: (info) => {
            if (service.disposed)
                return;
            try {
                service.registerSession({
                    sessionId: info.sessionId,
                    workspaceId: service.resolveWorkspaceId(info.cwd),
                    title: info.title,
                    isExplicitTitle: info.isExplicitTitle,
                });
            }
            catch {
                // Never disturb host event loop
            }
        },
        onToolStep: (step, sessionCwd) => {
            if (service.disposed)
                return;
            try {
                service.recordToolStep({
                    ...step,
                    workspaceId: service.resolveWorkspaceId(sessionCwd),
                });
            }
            catch {
                // Never disturb host event loop
            }
        },
        onCompaction: (info) => {
            if (service.disposed)
                return;
            try {
                service.markSessionCompacted(info.sessionId);
                if (!config.distill.enabled || !service.getMasterEnabled())
                    return;
                if (service.getSessionSettings(info.sessionId)?.memoryPaused)
                    return;
                if (!info.userText && !info.assistantText)
                    return;
                const workspaceId = service.resolveWorkspaceId(info.cwd);
                const projectKey = service.resolveProjectMemoryKey(info.cwd);
                service.enqueueDistill({
                    sessionId: info.sessionId,
                    workspaceId,
                    projectKey,
                    profile: service.profile,
                    userText: info.userText,
                    assistantText: info.assistantText,
                    forcePersistence: true,
                });
                service.logActivity({
                    kind: 'saved',
                    title: '压缩前自动保存',
                    detailZh: '长会话压缩前已自动提取关键记忆',
                    detailEn: 'Auto-saved key memories before compaction',
                });
            }
            catch {
                // Never disturb host compaction lifecycle
            }
        },
    });
    // 6b. Instant Pitfall Reflex on `tools/post-execute` (appends cure to tool error tail; zero prefix mutation)
    ctx.on('tools/post-execute', async (exec, result, next) => {
        const decision = await next();
        try {
            if (service.disposed ||
                !service.getMasterEnabled() ||
                !exec ||
                typeof exec.name !== 'string' ||
                exec.name.toLowerCase().startsWith('memory_') ||
                !decision ||
                decision.kind !== 'accept' ||
                'value' in decision) {
                return decision;
            }
            const sessionId = exec.sessionId ?? exec.agent?.session?.id ?? exec.agent?.id ?? 'default-session';
            const isSubagent = exec.agent?.session?.header?.origin === 'subagent';
            if (sessionId && service.getSessionSettings(sessionId)?.memoryPaused) {
                return decision;
            }
            const cwd = exec.cwd ?? exec.agent?.session?.cwd ?? exec.agent?.session?.header?.cwd;
            const workspaceId = service.resolveWorkspaceId(cwd);
            const projectKey = service.resolveProjectMemoryKey(cwd);
            const ctxInfo = extractToolContext(exec.name, exec.args, service.privacy);
            const personaId = (sessionId ? service.getSessionSettings(sessionId)?.personaOverride : null) ??
                service.getActivePersona();
            if (!result?.isError) {
                // Prospective trigger on tool execution path/command (e.g. touching auth/ or running npm publish)
                if (!isSubagent && (ctxInfo.filePath || ctxInfo.commandHead)) {
                    const prosp = service.store.findMatchingProspectiveTrigger({
                        pathHint: [ctxInfo.filePath, ctxInfo.commandHead].filter(Boolean).join(' '),
                        workspaceId,
                        projectKey,
                        personaId,
                        sessionId,
                    });
                    if (prosp) {
                        const existingContent = Array.isArray(decision.content) ? decision.content : [];
                        const existingText = contentToText(existingContent);
                        if (!existingText.includes('[前瞻提醒]')) {
                            service.store.markProspectiveTriggerFired(prosp.id);
                            const safeProsp = truncateToTokenBudget(sanitizeControlAndBidi(service.privacy.sanitize(`${prosp.title} — ${prosp.summary}`, 'redact').text), 90);
                            if (safeProsp) {
                                return {
                                    ...decision,
                                    content: [...existingContent, { type: 'text', text: `\n[前瞻提醒] ${safeProsp}` }],
                                };
                            }
                        }
                    }
                }
                return decision;
            }
            const rawErrText = contentToText(result.content).trim();
            if (rawErrText.length < 6)
                return decision;
            if (!isSubagent && !ctxInfo.isTransientNetworkTool) {
                const prefix = ctxInfo.commandHead ? `${ctxInfo.commandHead}: ` : `${exec.name}: `;
                service.recordSessionDeadEnd(sessionId, workspaceId, `${prefix}${rawErrText.slice(0, 110)}`);
            }
            const matched = service.findMatchingPitfallReflex(rawErrText, {
                workspaceId,
                projectKey,
                personaId,
            });
            if (!matched || service.hasReflexSent(sessionId, matched.id)) {
                return decision;
            }
            const existingContent = Array.isArray(decision.content) ? decision.content : [];
            const existingDecisionText = contentToText(existingContent);
            if (/\[(?:避坑提醒|Antibody|Pitfall)\]/i.test(existingDecisionText)) {
                return decision;
            }
            service.markReflexSent(sessionId, matched.id);
            service.store.incrementPreventedCount([matched.id]);
            const cureBody = matched.pitfallFix
                ? `${matched.title} -> ${matched.pitfallFix}`
                : `${matched.title}: ${matched.summary}`;
            const safeCue = truncateToTokenBudget(sanitizeControlAndBidi(service.privacy.sanitize(cureBody, 'redact').text), 110);
            if (!safeCue)
                return decision;
            return {
                ...decision,
                content: [
                    ...existingContent,
                    { type: 'text', text: `\n[避坑提醒] ${safeCue}` },
                ],
            };
        }
        catch {
            return decision;
        }
    });
    ctx.on('session/event', (session, event) => {
        if (service.disposed)
            return;
        capture.onSessionEvent(session, event);
    });
    ctx.on('agent/turn-stopping', (payload) => {
        captureModelRoute(payload.agent);
        try {
            const captured = capture.flush(payload.agent?.session);
            if (service.disposed || !config.distill.enabled || !service.getMasterEnabled())
                return;
            const sessionId = payload.agent?.session?.id ?? payload.agent?.id;
            if (sessionId && service.getSessionSettings(sessionId)?.memoryPaused)
                return;
            const userText = payload.userText ?? captured?.userText ?? '';
            const assistantText = payload.assistantText ?? captured?.assistantText ?? '';
            if (!userText && !assistantText)
                return;
            const cwd = payload.agent?.session?.cwd;
            service.enqueueDistill({
                sessionId,
                workspaceId: service.resolveWorkspaceId(cwd),
                projectKey: service.resolveProjectMemoryKey(cwd),
                profile: service.profile,
                userText,
                assistantText,
                deferPersistence: true,
            });
            queueMicrotask(() => {
                try {
                    if (!service.disposed)
                        service.flushPendingStats();
                }
                catch {
                    // Never disturb host turn shutdown
                }
            });
        }
        catch {
            // Never disturb host turn shutdown
        }
    });
    ctx.on('memory-cortex/turn-complete', (payload) => {
        try {
            if (service.disposed || !config.distill.enabled || !service.getMasterEnabled())
                return;
            service.enqueueDistill({ ...payload, deferPersistence: true });
        }
        catch {
            // Never throw
        }
    });
}
export default { name, Config, apply };
//# sourceMappingURL=index.js.map