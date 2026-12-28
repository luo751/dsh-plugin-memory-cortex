import type { DshToolDefinition, MemoryCortexApi } from './types.js';
/** Estimate total schema token overhead ("tool tax") for a set of tool definitions. */
export declare function estimateToolDefinitionsTokens(tools: ReadonlyArray<Pick<DshToolDefinition<any, any>, 'name' | 'description' | 'parameters'>>): number;
/**
 * Create the 4 compact, high-cohesion model-callable memory tools (<550 schema tokens total).
 * Strictly conforms to DSH 0.4.0 JSON Schema subset (object-rooted parameters/output,
 * required arrays on parent object nodes only, no invalid numeric guidance orders, host: 'independent').
 */
export declare function createMemoryTools(api: MemoryCortexApi): DshToolDefinition<any, any>[];
//# sourceMappingURL=tools.d.ts.map