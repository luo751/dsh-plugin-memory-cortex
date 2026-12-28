/** Map a single CJK character to its tone-stripped Mandarin Pinyin syllable in O(log N) with O(1) cache. */
export declare function charToPinyinSyllable(ch: string): string;
/** Convert a continuous CJK run into an array of tone-stripped Mandarin Pinyin syllables. */
export declare function toPinyinSyllables(cjkRun: string): string[];
export interface PhoneticPhraseProfile {
    /** 2-syllable bigrams extracted from >=2-char content segments (never 1-syllable). */
    readonly bigrams: readonly string[];
    /** 3~4-syllable full phrases extracted from >=3-char content segments. */
    readonly phrases: readonly string[];
    /** Union of bigrams + phrases for quick inspection. */
    readonly all: readonly string[];
    /** Max content term length in characters (used to decide 2-char vs >=3-char evidence threshold). */
    readonly maxTermLen: number;
}
/**
 * Extract multi-syllable phonetic phrases from high-information CJK content terms.
 * Strictly excludes single-character syllables to prevent noisy false-positive homophone recall.
 */
export declare function extractPhoneticProfile(text: string): PhoneticPhraseProfile;
/** Extract multi-syllable phonetic phrases (2-syllable bigrams + 3~4-syllable chains) from CJK content terms. */
export declare function extractPhoneticPhrases(text: string): string[];
//# sourceMappingURL=phonetic.d.ts.map