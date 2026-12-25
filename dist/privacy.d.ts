import type { PrivacyConfig } from './config.js';
import type { RedactionFinding } from './types.js';
/** Thrown when PrivacyGuard runs in 'reject' mode and detects sensitive credentials. */
export declare class PrivacyInterceptError extends Error {
    readonly code = "MEMORY_PRIVACY_INTERCEPTED";
    readonly findings: readonly RedactionFinding[];
    constructor(findings: readonly RedactionFinding[]);
}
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