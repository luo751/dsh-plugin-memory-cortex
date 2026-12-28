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

import { extractToolContext } from './antibody.js'
import type { ToolStepRecord } from './types.js'

const MAX_SIDE_CHARS = 4000
const MAX_ROLLING_CHARS = 6000
const MAX_ROLLING_ENTRIES = 8
const COMPACTION_COOLDOWN_MS = 5000
const MAX_TOOL_SUMMARY_CHARS = 240

interface SessionLike {
  readonly id?: string
  readonly cwd?: string
  readonly header?: { readonly origin?: string; readonly cwd?: string }
}

interface TurnBuffer {
  users: string[]
  assistants: string[]
  rollingUsers: string[]
  rollingAssistants: string[]
  lastCompactionFlushAt: number
  pendingTools: Map<string, { name: string; contextHint?: string; isTransientNetworkTool: boolean }>
}

export interface CapturedTurn {
  readonly userText: string
  readonly assistantText: string
}

export interface TurnCaptureOptions {
  readonly onToolStep?: (step: ToolStepRecord, sessionCwd?: string) => void
  readonly onSessionActivity?: (info: {
    sessionId: string
    cwd?: string
    title?: string
    isExplicitTitle?: boolean
  }) => void
  readonly onCompaction?: (info: {
    sessionId: string
    cwd?: string
    userText: string
    assistantText: string
  }) => void
}

/** Flatten a DSH message `content` (string or content-block array) into plain text. */
export function contentToText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (block && typeof block === 'object') {
      const b = block as { type?: unknown; text?: unknown }
      if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text)
    }
  }
  return parts.join('\n')
}

function clip(text: string, max = MAX_SIDE_CHARS): string {
  return text.length > max ? text.slice(text.length - max) : text
}

function clipStart(text: string, max = MAX_TOOL_SUMMARY_CHARS): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

export class TurnCapture {
  private readonly buffers = new WeakMap<object, TurnBuffer>()
  private readonly onToolStep?: (step: ToolStepRecord, sessionCwd?: string) => void
  private readonly onSessionActivity?: TurnCaptureOptions['onSessionActivity']
  private readonly onCompaction?: TurnCaptureOptions['onCompaction']

  constructor(options?: TurnCaptureOptions) {
    this.onToolStep = options?.onToolStep
    this.onSessionActivity = options?.onSessionActivity
    this.onCompaction = options?.onCompaction
  }

  private bufferOf(session: object): TurnBuffer {
    let buf = this.buffers.get(session)
    if (!buf) {
      buf = {
        users: [],
        assistants: [],
        rollingUsers: [],
        rollingAssistants: [],
        lastCompactionFlushAt: 0,
        pendingTools: new Map(),
      }
      this.buffers.set(session, buf)
    }
    return buf
  }

  /** Feed one committed durable session event. Never throws. */
  onSessionEvent(session: unknown, event: unknown): void {
    try {
      if (!session || typeof session !== 'object' || !event || typeof event !== 'object') return
      const s = session as SessionLike
      if (s.header?.origin === 'subagent' || s.header?.origin === 'side') return
      const ev = event as { type?: string; data?: Record<string, unknown> }

      // Pre-Compaction Flush: rescue rolling turns & mark session compacted for dead-end continuity
      if (typeof ev.type === 'string' && ev.type.startsWith('compaction/')) {
        if (!this.onCompaction || !s.id) return
        const buf = this.bufferOf(session)
        const now = Date.now()
        if (buf.lastCompactionFlushAt > 0 && now - buf.lastCompactionFlushAt < COMPACTION_COOLDOWN_MS) return
        const userText = clip(buf.rollingUsers.join('\n'), MAX_ROLLING_CHARS)
        const assistantText = clip(buf.rollingAssistants.join('\n'), MAX_ROLLING_CHARS)
        buf.lastCompactionFlushAt = now
        buf.rollingUsers = []
        buf.rollingAssistants = []
        this.onCompaction({
          sessionId: s.id,
          cwd: s.cwd ?? s.header?.cwd,
          userText,
          assistantText,
        })
        return
      }

      const data = ev.data
      if (!data) return

      if (ev.type === 'session/title') {
        const title = typeof data.title === 'string' ? data.title.trim() : ''
        if (s.id && title && this.onSessionActivity) {
          this.onSessionActivity({
            sessionId: s.id,
            cwd: s.cwd ?? s.header?.cwd,
            title,
            isExplicitTitle: true,
          })
        }
        return
      }

      if (ev.type === 'user/message') {
        const source = data.source as { kind?: string } | undefined
        if (source?.kind !== 'user') return
        const text = contentToText(data.content).trim()
        if (text) {
          const buf = this.bufferOf(session)
          buf.users.push(text)
          buf.rollingUsers.push(text)
          if (buf.rollingUsers.length > MAX_ROLLING_ENTRIES) buf.rollingUsers.shift()
          if (s.id && this.onSessionActivity) {
            const firstLine = text.split(/[\r\n]/)[0]?.trim() ?? text
            const snippet = firstLine.length > 26 ? `${firstLine.slice(0, 24)}…` : firstLine
            this.onSessionActivity({
              sessionId: s.id,
              cwd: s.cwd ?? s.header?.cwd,
              title: snippet,
              isExplicitTitle: false,
            })
          }
        }
        return
      }

      if (ev.type === 'assistant/message') {
        if (data.interrupted === true) return
        const message = data.message as { content?: unknown } | undefined
        const text = contentToText(message?.content).trim()
        if (text) {
          const buf = this.bufferOf(session)
          buf.assistants.push(text)
          buf.rollingAssistants.push(text)
          if (buf.rollingAssistants.length > MAX_ROLLING_ENTRIES) buf.rollingAssistants.shift()
        }
        return
      }

      if (ev.type === 'tool/call') {
        const callId = typeof data.callId === 'string' ? data.callId : undefined
        const toolName = typeof data.name === 'string' ? data.name : undefined
        if (callId && toolName) {
          const ctxInfo = extractToolContext(toolName, data.args ?? data.arguments ?? data.input)
          const hintParts = [ctxInfo.commandHead, ctxInfo.filePath].filter(Boolean)
          this.bufferOf(session).pendingTools.set(callId, {
            name: toolName,
            contextHint: hintParts.length > 0 ? hintParts.join(' @ ') : undefined,
            isTransientNetworkTool: ctxInfo.isTransientNetworkTool,
          })
        }
        return
      }

      if (ev.type === 'tool/result' && this.onToolStep) {
        const callId = typeof data.callId === 'string' ? data.callId : undefined
        const buf = this.bufferOf(session)
        const pending = callId ? buf.pendingTools.get(callId) : undefined
        const toolName = pending?.name ?? (typeof data.name === 'string' ? data.name : 'tool')
        if (callId) buf.pendingTools.delete(callId)
        // Skip internal memory_* tool events and transient web/network search tools
        if (toolName.toLowerCase().startsWith('memory_')) return
        if (pending?.isTransientNetworkTool) return
        const message = data.message as { content?: unknown; isError?: unknown } | undefined
        const isError = Boolean(data.isError ?? message?.isError)
        const rawSummary = contentToText(data.content ?? message?.content)
        const prefixed = pending?.contextHint ? `[${pending.contextHint}] ${rawSummary}` : rawSummary
        const summary = clipStart(prefixed)
        this.onToolStep(
          {
            sessionId: s.id,
            toolName,
            isError,
            summary,
          },
          s.cwd ?? s.header?.cwd,
        )
      }
    } catch {
      // Capture must never disturb the host event loop.
    }
  }

  /** Take and clear everything captured for this session since the last flush. */
  flush(session: unknown): CapturedTurn | null {
    if (!session || typeof session !== 'object') return null
    const buf = this.buffers.get(session)
    if (!buf) return null
    const userText = clip(buf.users.join('\n'))
    const assistantText = clip(buf.assistants.join('\n'))
    buf.users = []
    buf.assistants = []
    if (!userText && !assistantText) return null
    return { userText, assistantText }
  }
}
