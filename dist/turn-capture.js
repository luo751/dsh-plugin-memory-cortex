/**
 * Collects the human prompts and the assistant answers of one DSH turn from the
 * authoritative `session/event` stream.
 *
 * Real DSH `agent/turn-stopping` only carries `{ agent, turn, signal }` — it has no
 * conversation text — so the text has to be captured from `user/message` and
 * `assistant/message` session events and flushed when the turn is about to close.
 */
const MAX_SIDE_CHARS = 4000;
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
function clip(text) {
    return text.length > MAX_SIDE_CHARS ? text.slice(text.length - MAX_SIDE_CHARS) : text;
}
export class TurnCapture {
    buffers = new WeakMap();
    bufferOf(session) {
        let buf = this.buffers.get(session);
        if (!buf) {
            buf = { users: [], assistants: [] };
            this.buffers.set(session, buf);
        }
        return buf;
    }
    /** Feed one committed durable session event. Never throws. */
    onSessionEvent(session, event) {
        try {
            if (!session || typeof session !== 'object' || !event || typeof event !== 'object')
                return;
            if (session.header?.origin === 'subagent')
                return;
            const ev = event;
            const data = ev.data;
            if (!data)
                return;
            if (ev.type === 'user/message') {
                const source = data.source;
                if (source?.kind !== 'user')
                    return;
                const text = contentToText(data.content).trim();
                if (text)
                    this.bufferOf(session).users.push(text);
                return;
            }
            if (ev.type === 'assistant/message') {
                if (data.interrupted === true)
                    return;
                const message = data.message;
                const text = contentToText(message?.content).trim();
                if (text)
                    this.bufferOf(session).assistants.push(text);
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