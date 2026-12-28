import type { PrivacyGuard } from './privacy.js';
import type { MemoryRecord, SoulBanterLevel, SoulProfile, SoulPushbackLevel, SoulRapportStage, SoulSeedType, SoulSignals, SoulTrait, TurnMood, UiLanguage } from './types.js';
export interface SoulSeedPreset {
    readonly id: SoulSeedType;
    readonly nameZh: string;
    readonly nameEn: string;
    readonly descZh: string;
    readonly descEn: string;
    readonly promptZh: string;
    readonly promptEn: string;
}
export declare const SOUL_SEEDS: readonly SoulSeedPreset[];
export declare const SOUL_SEED_MAP: Map<SoulSeedType, SoulSeedPreset>;
export declare function createEmptySoulSignals(): SoulSignals;
export declare function createDefaultSoulProfile(personaId: string, now?: number): SoulProfile;
/**
 * Compute relationship stage from interaction signals and selected growth mode.
 * `instant_close` always locks to `close` stage immediately.
 */
export declare function computeRapportStage(profile: Pick<SoulProfile, 'rapportMode' | 'interactionTurns' | 'positiveSignals' | 'jointPitfallFixes' | 'memoryHits'>): SoulRapportStage;
/** Zero-cost millisecond turn mood & urgency gate. */
export declare function detectTurnMood(query: string): TurnMood;
export interface DetectedSoulSignals {
    positivePraise: boolean;
    humorHit: boolean;
    correction: boolean;
    lateNight: boolean;
    relaxed: boolean;
    technical: boolean;
    highlightSnippet: string | null;
}
/** Detect lightweight emotional & interaction signals from a user message (0 LLM tokens). */
export declare function detectSoulSignals(userText: string, now?: number): DetectedSoulSignals;
/** Synthesize newly earned soul traits from accumulated signals without touching dismissed keys. */
export declare function synthesizeSoulTraits(profile: SoulProfile, memories: readonly MemoryRecord[], lang: UiLanguage, now?: number): {
    nextTraits: SoulTrait[];
    added: SoulTrait[];
};
/** Zero-token local synthesis of the 80-160 character "AI's Portrait of You". */
export declare function synthesizeUserPortrait(memories: readonly MemoryRecord[], lang: UiLanguage, privacy: PrivacyGuard): string;
/**
 * Render the static soul block appended to `renderPinnedSection`.
 * Strictly deterministic for a given crystallized SoulProfile state so the
 * prompt prefix stays byte-identical between routine turns.
 */
export declare function renderStaticSoulBlock(profile: SoulProfile, lang: UiLanguage, privacy: PrivacyGuard): string;
/**
 * Render a single-shot post-compaction persona re-anchor cue (ContextEcho anti-drift defense).
 * Consumed once right after compaction so long sessions do not drift back to generic assistant tone,
 * while leaving the pinned system prefix untouched for KV-Cache stability.
 */
export declare function renderCompactionSoulAnchor(profile: SoulProfile, lang: UiLanguage, privacy: PrivacyGuard): string;
export interface ParsedSoulCard {
    readonly customSeedText: string;
    readonly traits: readonly string[];
    readonly banterLevel?: SoulBanterLevel;
    readonly pushbackLevel?: SoulPushbackLevel;
}
/**
 * Safely parse an external community SOUL.md character card into bounded customSeedText (<=240 chars),
 * up to 4 habit traits, and optional banter/pushback level markers.
 * Strips fenced code blocks, HTML comments, Bidi controls, prompt-injection lines, and DLP secrets.
 */
export declare function parseSoulMarkdown(markdown: string, privacy: PrivacyGuard): ParsedSoulCard;
/**
 * Export a privacy-safe, shareable SOUL.md character card.
 * NEVER includes `userPortrait` or any personal/project memories, and runs full egress DLP redaction.
 */
export declare function formatSoulMarkdown(profile: SoulProfile, lang: UiLanguage, privacy: PrivacyGuard): string;
//# sourceMappingURL=soul.d.ts.map