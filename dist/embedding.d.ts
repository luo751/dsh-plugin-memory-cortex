import type { EmbeddingConfig } from './config.js';
import type { PrivacyGuard } from './privacy.js';
/** Pluggable semantic embedding interface. */
export interface EmbeddingProvider {
    readonly dimensions: number;
    embed(text: string, signal?: AbortSignal): Promise<Float32Array>;
    embedStrict?(text: string, signal?: AbortSignal): Promise<Float32Array>;
    embedSync?(text: string): Float32Array;
}
/**
 * Zero-dependency bilingual feature-hashing embedder.
 * Combines ASCII tokens, CJK bigrams, and bilingual engineering concept clusters
 * into an L2-normalized Float32Array in <0.3ms.
 */
export declare class LocalFeatureEmbedder implements EmbeddingProvider {
    readonly dimensions: number;
    constructor(dimensions?: number);
    embedSync(text: string): Float32Array;
    embed(text: string): Promise<Float32Array>;
}
/**
 * Optional OpenAI-compatible HTTP Embedding provider (supports DeepSeek, OpenAI,
 * SiliconFlow bge-m3, local Ollama /v1/embeddings) with automatic local fallback on failure.
 */
export declare class OpenAICompatibleEmbedder implements EmbeddingProvider {
    readonly dimensions: number;
    private readonly endpoint;
    private readonly apiKeyEnv?;
    private readonly model;
    private readonly fallback;
    private readonly privacy?;
    constructor(config: EmbeddingConfig, privacy?: PrivacyGuard);
    embedStrict(text: string, signal?: AbortSignal): Promise<Float32Array>;
    embed(text: string, signal?: AbortSignal): Promise<Float32Array>;
}
export declare function createEmbeddingProvider(config: EmbeddingConfig, privacy?: PrivacyGuard): EmbeddingProvider;
export declare function serializeEmbedding(vec: Float32Array): Uint8Array;
export declare function deserializeEmbedding(blob: Uint8Array | null | undefined): Float32Array | null;
export declare function cosineSimilarity(a: Float32Array | null, b: Float32Array | null): number;
//# sourceMappingURL=embedding.d.ts.map