import type { PrivacyGuard } from './privacy.js';
import type { MemoryRecord, SoulProfile, SoulRapportStage, SoulSeedType, SoulSignals, SoulTrait, TurnMood, UiLanguage } from './types.js';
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
//# sourceMappingURL=soul.d.ts.map