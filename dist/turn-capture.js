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
const MAX_SIDE_CHARS = 4000;
const MAX_TOOL_SUMMARY_CHARS = 240;
/** Flatten a DSH message `content` (string or content-block array) into plain text. */
export function contentToText(content) {
    if (typeof content === 'string')
        return content;
    if (!Array.isArray(content))
        return '';
    const parts = [];
    for (const block of content) {
        if (block && typeof block === 'object') {
            const b = block;
            if (b.type === 'text' && typeof b.text === 'string')
                parts.push(b.text);
        }
    }
    return parts.join('\n');
}
function clip(text, max = MAX_SIDE_CHARS) {
    return text.length > max ? text.slice(text.length - max) : text;
}
function clipStart(text, max = MAX_TOOL_SUMMARY_CHARS) {
    const flat = text.replace(/\s+/g, ' ').trim();
    return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
export class TurnCapture {
    buffers = new WeakMap();
    onToolStep;
    onSessionActivity;
    constructor(options) {
        this.onToolStep = options?.onToolStep;
        this.onSessionActivity = options?.onSessionActivity;
    }
    bufferOf(session) {
        let buf = this.buffers.get(session);
        if (!buf) {
            buf = { users: [], assistants: [], pendingTools: new Map() };
            this.buffers.set(session, buf);
        }
        return buf;
    }
    /** Feed one committed durable session event. Never throws. */
    onSessionEvent(session, event) {
        try {
            if (!session || typeof session !== 'object' || !event || typeof event !== 'object')
                return;
            const s = session;
            if (s.header?.origin === 'subagent' || s.header?.origin === 'side')
                return;
            const ev = event;
            const data = ev.data;
            if (!data)
                return;
            if (ev.type === 'session/title') {
                const title = typeof data.title === 'string' ? data.title.trim() : '';
                if (s.id && title && this.onSessionActivity) {
                    this.onSessionActivity({
                        sessionId: s.id,
                        cwd: s.cwd ?? s.header?.cwd,
                        title,
                        isExplicitTitle: true,
                    });
                }
                return;
            }
            if (ev.type === 'user/message') {
                const source = data.source;
                if (source?.kind !== 'user')
                    return;
                const text = contentToText(data.content).trim();
                if (text) {
                    this.bufferOf(session).users.push(text);
                    if (s.id && this.onSessionActivity) {
                        const firstLine = text.split(/[\r\n]/)[0]?.trim() ?? text;
                        const snippet = firstLine.length > 26 ? `${firstLine.slice(0, 24)}…` : firstLine;
                        this.onSessionActivity({
                            sessionId: s.id,
                            cwd: s.cwd ?? s.header?.cwd,
                            title: snippet,
                            isExplicitTitle: false,
                        });
                    }
                }
                return;
            }
            if (ev.type === 'assistant/message') {
                if (data.interrupted === true)
                    return;
                const message = data.message;
                const text = contentToText(message?.content).trim();
                if (text)
                    this.bufferOf(session).assistants.push(text);
                return;
            }
            if (ev.type === 'tool/call') {
                const callId = typeof data.callId === 'string' ? data.callId : undefined;
                const toolName = typeof data.name === 'string' ? data.name : undefined;
                if (callId && toolName) {
                    this.bufferOf(session).pendingTools.set(callId, toolName);
                }
                return;
            }
            if (ev.type === 'tool/result' && this.onToolStep) {
                const callId = typeof data.callId === 'string' ? data.callId : undefined;
                const buf = this.bufferOf(session);
                const toolName = (callId ? buf.pendingTools.get(callId) : undefined) ??
                    (typeof data.name === 'string' ? data.name : 'tool');
                if (callId)
                    buf.pendingTools.delete(callId);
                // Skip internal memory_* tool events so the Pitfall Shield never records its own errors
                if (toolName.toLowerCase().startsWith('memory_'))
                    return;
                const message = data.message;
                const isError = Boolean(data.isError ?? message?.isError);
                const rawSummary = contentToText(data.content ?? message?.content);
                const summary = clipStart(rawSummary);
                this.onToolStep({
                    sessionId: s.id,
                    toolName,
                    isError,
                    summary,
                }, s.cwd ?? s.header?.cwd);
            }
        }
        catch {
            // Capture must never disturb the host event loop.
        }
    }
    /** Take and clear everything captured for this session since the last flush. */
    flush(session) {
        if (!session || typeof session !== 'object')
            return null;
        const buf = this.buffers.get(session);
        if (!buf)
            return null;
        this.buffers.delete(session);
        const userText = clip(buf.users.join('\n'));
        const assistantText = clip(buf.assistants.join('\n'));
        if (!userText && !assistantText)
            return null;
        return { userText, assistantText };
    }
}
//# sourceMappingURL=turn-capture.js.map