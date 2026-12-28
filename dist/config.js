import Schema from '@deepseek-ai/schemastery';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
export const Config = Schema.object({
    dbPath: Schema.string().description('SQLite database path or :memory:'),
    profile: Schema.string().default('default').description('Memory profile isolation namespace'),
    workspaceRoot: Schema.string().description('Optional explicit workspace root path'),
    budgets: Schema.object({
        pinnedTokens: Schema.number().min(32).default(400),
        workingTokens: Schema.number().min(32).default(600),
        recallTokens: Schema.number().min(32).default(500),
        maxRecallItems: Schema.number().min(1).max(32).default(6),
    }).default({
        pinnedTokens: 400,
        workingTokens: 600,
        recallTokens: 500,
        maxRecallItems: 6,
    }),
    retrieval: Schema.object({
        rrfK: Schema.number().min(1).default(60),
        lexicalWeight: Schema.number().min(0).default(1.0),
        trigramWeight: Schema.number().min(0).default(1.1),
        cjkGramWeight: Schema.number().min(0).default(1.05),
        semanticWeight: Schema.number().min(0).default(0.45),
        workspaceBoost: Schema.number().min(1).default(1.25),
        minRecallConfidence: Schema.number().min(0).max(1).default(0.25),
        dedupCooldownTurns: Schema.number().min(0).default(4),
    }).default({
        rrfK: 60,
        lexicalWeight: 1.0,
        trigramWeight: 1.1,
        cjkGramWeight: 1.05,
        semanticWeight: 0.45,
        workspaceBoost: 1.25,
        minRecallConfidence: 0.25,
        dedupCooldownTurns: 4,
    }),
    metabolism: Schema.object({
        workingHalfLifeDays: Schema.number().min(1).default(45),
        episodicHalfLifeDays: Schema.number().min(1).default(90),
        minConfidence: Schema.number().min(0.01).max(1).default(0.1),
        autoArchiveThreshold: Schema.number().min(0).max(1).default(0.15),
        nearDuplicateThreshold: Schema.number().min(0.5).max(1).default(0.78),
        recycleBinRetentionDays: Schema.number().min(1).default(30),
        maintenanceIntervalMs: Schema.number().min(0).default(3600000),
    }).default({
        workingHalfLifeDays: 45,
        episodicHalfLifeDays: 90,
        minConfidence: 0.1,
        autoArchiveThreshold: 0.15,
        nearDuplicateThreshold: 0.78,
        recycleBinRetentionDays: 30,
        maintenanceIntervalMs: 3600000,
    }),
    distill: Schema.object({
        enabled: Schema.boolean().default(true),
        useLlm: Schema.boolean().default(false),
        minTurnChars: Schema.number().min(1).default(24),
        maxPendingTasks: Schema.number().min(1).max(64).default(8),
    }).default({
        enabled: true,
        useLlm: false,
        minTurnChars: 24,
        maxPendingTasks: 8,
    }),
    privacy: Schema.object({
        mode: Schema.union(['redact', 'reject']).default('redact'),
        entropyThreshold: Schema.number().min(1).max(8).default(3.6),
        customPatterns: Schema.array(Schema.string()).default([]),
    }).default({
        mode: 'redact',
        entropyThreshold: 3.6,
        customPatterns: [],
    }),
    embedding: Schema.object({
        provider: Schema.union(['local-hash', 'openai-compatible']).default('local-hash'),
        dimensions: Schema.number().min(32).max(2048).default(256),
        endpoint: Schema.string(),
        apiKeyEnv: Schema.string(),
        model: Schema.string(),
    }).default({
        provider: 'local-hash',
        dimensions: 256,
    }),
    smart: Schema.object({
        defaultMode: Schema.union(['fast', 'smart']).default('fast'),
        maxCallTokens: Schema.number().min(200).max(1200).default(800),
        cooldownMs: Schema.number().min(0).default(15000),
        timeoutMs: Schema.number().min(200).max(30000).default(4500),
    }).default({
        defaultMode: 'fast',
        maxCallTokens: 800,
        cooldownMs: 15000,
        timeoutMs: 4500,
    }),
    webUi: Schema.object({
        enabled: Schema.boolean().default(true),
        standalone: Schema.boolean().default(false),
        host: Schema.string().default('127.0.0.1'),
        port: Schema.number().min(0).max(65535).default(7999),
    }).default({
        enabled: true,
        standalone: false,
        host: '127.0.0.1',
        port: 7999,
    }),
});
/** Resolve default SQLite path following DSH XDG category layout ($DSH_HOME/data/memory-cortex). */
export function resolveDefaultDbPath(configured) {
    if (configured && configured.trim().length > 0) {
        const trimmed = configured.trim();
        if (trimmed === ':memory:')
            return ':memory:';
        if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
            return resolve(homedir(), trimmed.slice(2));
        }
        return resolve(trimmed);
    }
    const dshHomeEnv = process.env['DSH_HOME']?.trim();
    const dshHome = dshHomeEnv && dshHomeEnv.length > 0 ? resolve(dshHomeEnv) : join(homedir(), '.dsh');
    return join(dshHome, 'data', 'memory-cortex', 'memories.sqlite');
}
/** Deterministically derive a canonical workspace ID from a directory path. */
export function computeWorkspaceId(cwd) {
    const target = cwd && cwd.trim().length > 0 ? cwd.trim() : process.cwd();
    const normalized = resolve(target).replace(/\\/g, '/').toLowerCase();
    const digest = createHash('sha256').update(normalized).digest('hex').slice(0, 12);
    return `ws_${digest}`;
}
function parseOriginUrlFromGitConfig(configPath) {
    try {
        if (!existsSync(configPath))
            return '';
        const raw = readFileSync(configPath, 'utf8');
        let inOrigin = false;
        for (const rawLine of raw.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line || line.startsWith('#') || line.startsWith(';'))
                continue;
            if (line.startsWith('[')) {
                inOrigin = /^\[\s*remote\s+"origin"\s*\]$/i.test(line);
                continue;
            }
            if (inOrigin) {
                const match = line.match(/^url\s*=\s*(.+)$/i);
                if (match && match[1]) {
                    return match[1].trim().replace(/^["']|["']$/g, '');
                }
            }
        }
    }
    catch {
        // ignore unreadable git config
    }
    return '';
}
function locateSharedGitDir(startDir) {
    let cursor = resolve(startDir);
    for (let depth = 0; depth < 32; depth += 1) {
        const dotGit = join(cursor, '.git');
        try {
            if (existsSync(dotGit)) {
                const st = statSync(dotGit);
                if (st.isDirectory()) {
                    return dotGit;
                }
                if (st.isFile()) {
                    const text = readFileSync(dotGit, 'utf8');
                    const m = text.match(/^\s*gitdir:\s*(.+)$/im);
                    if (m && m[1]) {
                        const worktreeGitDir = resolve(cursor, m[1].trim());
                        const commonDirFile = join(worktreeGitDir, 'commondir');
                        if (existsSync(commonDirFile)) {
                            const relCommon = readFileSync(commonDirFile, 'utf8').trim();
                            if (relCommon)
                                return resolve(worktreeGitDir, relCommon);
                        }
                        return worktreeGitDir;
                    }
                }
            }
        }
        catch {
            // ignore permission/stat errors and continue upward
        }
        const parent = dirname(cursor);
        if (parent === cursor)
            break;
        cursor = parent;
    }
    return null;
}
/** Stable repository key shared by linked Git worktrees; pure node:fs with zero subprocesses. */
export function computeProjectMemoryKey(cwd) {
    const target = cwd && cwd.trim() ? resolve(cwd.trim()) : process.cwd();
    const canonicalize = (p) => {
        const abs = resolve(p);
        try {
            if (existsSync(abs)) {
                return (typeof realpathSync.native === 'function' ? realpathSync.native(abs) : realpathSync(abs))
                    .replace(/\\/g, '/')
                    .toLowerCase();
            }
        }
        catch {
            // fall through
        }
        return abs.replace(/\\/g, '/').toLowerCase();
    };
    const commonGitDir = locateSharedGitDir(target);
    const remote = commonGitDir ? parseOriginUrlFromGitConfig(join(commonGitDir, 'config')) : '';
    const normalizedRemote = remote
        .replace(/^git@([^:]+):/, 'https://$1/')
        .replace(/^ssh:\/\//, 'https://')
        .replace(/\.git$/i, '')
        .replace(/\/+$/, '')
        .toLowerCase();
    const identity = normalizedRemote || (commonGitDir ? canonicalize(commonGitDir) : canonicalize(target));
    return `project_${createHash('sha256').update(identity).digest('hex').slice(0, 16)}`;
}
/** Validate and resolve partial user config into a complete Config object using Schemastery. */
export function resolveConfig(raw) {
    return Config((raw ?? {}));
}
//# sourceMappingURL=config.js.map