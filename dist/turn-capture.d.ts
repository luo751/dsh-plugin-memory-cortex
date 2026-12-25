/**
 * Collects the human prompts, assistant answers, and tool call/result trajectory
 * of one DSH turn from the authoritative `session/event` stream.
 *
 * Real DSH `agent/turn-stopping` only carries `{ agent, turn, signal }` — it has no
 * conversation text — so the text has to be captured from `user/message` and
 * `assistant/message` session events and flushed when the turn is about to close.
 * `tool/call` and `tool/result` events are forwarded so the Pitfall Shield can
 * automatically detect failure -> recovery loops.
 */
import type { ToolStepRecord } from './types.js';
export interface CapturedTurn {
    readonly userText: string;
    readonly assistantText: string;
}
export interface TurnCaptureOptions {
    readonly onToolStep?: (step: ToolStepRecord, sessionCwd?: string) => void;
    readonly onSessionActivity?: (info: {
        sessionId: string;
        cwd?: string;
        title?: string;
        isExplicitTitle?: boolean;
    }) => void;
    readonly onCompaction?: (info: {
        sessionId: string;
        cwd?: string;
        userText: string;
        assistantText: string;
    }) => void;
}
/** Flatten a DSH message `content` (string or content-block array) into plain text. */
export declare function contentToText(content: unknown): string;
export declare class TurnCapture {
    private readonly buffers;
    private readonly onToolStep?;
    private readonly onSessionActivity?;
    private readonly onCompaction?;
    constructor(options?: TurnCaptureOptions);
    private bufferOf;
    /** Feed one committed durable session event. Never throws. */
    onSessionEvent(session: unknown, event: unknown): void;
    /** Take and clear everything captured for this session since the last flush. */
    flush(session: unknown): CapturedTurn | null;
}
//# sourceMappingURL=turn-capture.d.ts.map