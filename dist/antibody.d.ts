import type { PrivacyGuard } from './privacy.js';
import type { UiLanguage } from './types.js';
/**
 * Strip newlines, ASCII control characters, and Unicode Bidi directional overrides
 * so injected memories / reflex cues cannot forge multi-line prompts or spoof text.
 */
export declare function sanitizeControlAndBidi(text: string): string;
/**
 * Normalize an error output or stack trace into a stable frame signature:
 * strips ANSI escapes, ISO/Unix timestamps, durations, UUIDs, hex addresses,
 * PIDs, Windows/Unix temp prefixes, and `:line:col` numbers while preserving
 * error types, messages, and business paths/frames.
 */
export declare function normalizeErrorFrame(raw: string): string;
/**
 * Pure TypeScript 64-bit FNV-1a SimHash split into two 32-bit signed integers
 * for compact SQLite storage and instant SWAR Hamming distance comparison.
 */
export declare function computeErrorSimHash(raw: string): {
    hi: number;
    lo: number;
} | null;
/** Branchless 64-bit Hamming distance using 32-bit SWAR popcount. */
export declare function hammingDistance64(hiA: number, loA: number, hiB: number, loB: number): number;
export interface ExtractedToolContext {
    readonly commandHead?: string;
    readonly filePath?: string;
    readonly isTransientNetworkTool: boolean;
}
/**
 * Extract lightweight sanitized command head / target file path from tool arguments
 * so pitfall triggers carry concrete context without leaking secrets or noisy web timeouts.
 */
export declare function extractToolContext(toolName: string, args: unknown, privacy?: PrivacyGuard): ExtractedToolContext;
/**
 * Read-only, mtime-cached extraction of rule/bullet lines from workspace `AGENTS.md` / `CLAUDE.md`.
 * Never creates or modifies any file in the user's repository.
 */
export declare function readProjectAgentsEntries(workspacePath?: string | null): string[];
/**
 * Idempotently sync confirmed workspace rules & proven pitfalls into `<workspace>/AGENTS.md`
 * inside explicit marker comments, preserving 100% of manual content outside the block.
 */
export declare function syncProjectAgentsFile(workspacePath: string, bullets: readonly string[], lang: UiLanguage, privacy: PrivacyGuard): {
    filePath: string;
    writtenCount: number;
};
//# sourceMappingURL=antibody.d.ts.map