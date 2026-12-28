import type { PrivacyConfig } from './config.js';
import type { RedactionFinding } from './types.js';
/** Thrown when PrivacyGuard runs in 'reject' mode and detects sensitive credentials or poisoning payloads. */
export declare class PrivacyInterceptError extends Error {
    readonly code = "MEMORY_PRIVACY_INTERCEPTED";
    readonly findings: readonly RedactionFinding[];
    constructor(findings: readonly RedactionFinding[], customMessage?: string);
}
/** Strip zero-width, soft-hyphen, and Unicode Bidi override obfuscation characters. */
export declare function stripInvisibleChars(text: string): string;
export interface MemoryPoisoningResult {
    readonly safe: boolean;
    readonly category?: 'instruction_override' | 'fake_delimiter' | 'credential_exfil' | 'stealth_backdoor';
    readonly reason?: string;
}
/**
 * Deterministic OWASP ASI06 memory poisoning detector (<0.1ms hot-path safe, zero dependencies).
 * Normalizes invisible Unicode obfuscation and inspects short explicitly-marked Base64 payloads.
 */
export declare function detectMemoryPoisoning(raw: string): MemoryPoisoningResult;
/** Compute Shannon entropy in bits per character. */
export declare function shannonEntropy(input: string): number;
export interface SanitizeResult {
    readonly text: string;
    readonly findings: readonly RedactionFinding[];
    readonly totalRedactions: number;
}
/**
 * Local-first DLP privacy guard protecting both storage writes and prompt injections.
 */
export declare class PrivacyGuard {
    private readonly config;
    private readonly customRules;
    private enabled;
    private mode;
    constructor(config: PrivacyConfig);
    getPolicy(): {
        enabled: boolean;
        mode: 'redact' | 'reject';
    };
    setPolicy(update: {
        enabled?: boolean;
        mode?: 'redact' | 'reject';
    }): {
        enabled: boolean;
        mode: 'redact' | 'reject';
    };
    /** Inspect text without mutating it. */
    inspect(text: string): readonly RedactionFinding[];
    /** Sanitize text according to configured policy ('redact' or 'reject'). */
    sanitize(text: string, modeOverride?: 'redact' | 'reject'): SanitizeResult;
    /** Sanitize data leaving the process, even when local persistence protection is disabled. */
    sanitizeForEgress(text: string): SanitizeResult;
    private runScan;
}
//# sourceMappingURL=privacy.d.ts.map