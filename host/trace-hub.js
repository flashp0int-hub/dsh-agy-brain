/*
 * 反重力决策大脑 — 实时思考/工具/输出追踪中心（Ring Buffer + SSE 广播）。
 * 右侧实时面板与主对话折叠卡片共用这一份实时事件源，做到双保险可观测。
 */
import { randomUUID } from 'node:crypto'

const MAX_SESSIONS = 48
const MAX_CALLS_PER_SESSION = 30
const MAX_EVENTS_PER_CALL = 260
const MAX_TEXT_CHARS = 120_000
const MAX_THINKING_CHARS = 80_000

function appendBounded(current, delta, limit) {
  const next = current + delta
  if (next.length <= limit) return next
  return '…（前文过长已省略）\n' + next.slice(next.length - limit + 24)
}

export function createTraceHub() {
  /** sessionId -> { calls: CallRecord[], activeCallId?: string, abortFns: Map<callId, fn>, updatedAt: number } */
  const sessions = new Map()
  /** sessionId -> Set<(payload) => void> */
  const listeners = new Map()
  const globalListeners = new Set()

  function ensureSession(sessionId) {
    const key = sessionId || 'global'
    let entry = sessions.get(key)
    if (!entry) {
      entry = { calls: [], activeCallId: undefined, abortFns: new Map(), updatedAt: Date.now() }
      sessions.set(key, entry)
      while (sessions.size > MAX_SESSIONS) {
        const oldest = sessions.keys().next().value
        if (oldest === undefined || oldest === key) break
        sessions.delete(oldest)
      }
    } else {
      // 刷新 LRU 顺序
      sessions.delete(key)
      sessions.set(key, entry)
    }
    return entry
  }

  function emit(sessionId, payload) {
    const key = sessionId || 'global'
    const subs = listeners.get(key)
    if (subs) {
      for (const fn of [...subs]) {
        try { fn(payload) } catch {}
      }
    }
    for (const fn of [...globalListeners]) {
      try { fn({ sessionId: key, ...payload }) } catch {}
    }
  }

  function startCall(sessionId, meta = {}) {
    const entry = ensureSession(sessionId)
    const call = {
      id: randomUUID(),
      sessionId: sessionId || 'global',
      kind: meta.kind || 'decide', // decide | ask | review | execute
      model: meta.model || '',
      effort: meta.effort || '',
      promptSummary: String(meta.promptSummary || '').slice(0, 240),
      status: 'running', // running | done | error | aborted
      startedAt: Date.now(),
      finishedAt: undefined,
      durationMs: 0,
      conversationId: undefined,
      thinkingText: '',
      outputText: '',
      stderrText: '',
      events: [],
      usage: { input_tokens: 0, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 0 },
      verdict: undefined,
      findingsCount: 0,
      errorHint: undefined,
    }
    entry.calls.push(call)
    while (entry.calls.length > MAX_CALLS_PER_SESSION) entry.calls.shift()
    entry.activeCallId = call.id
    entry.updatedAt = Date.now()
    emit(sessionId, { type: 'call-start', call: publicCall(call) })
    return call.id
  }

  function getCall(sessionId, callId) {
    const entry = sessions.get(sessionId || 'global')
    if (!entry) return undefined
    return entry.calls.find(c => c.id === callId)
  }

  function pushEvent(sessionId, callId, evt) {
    const call = getCall(sessionId, callId)
    if (!call) return
    const item = { at: Date.now(), ...evt }
    call.events.push(item)
    if (call.events.length > MAX_EVENTS_PER_CALL) call.events.shift()
    if (evt.kind === 'thinking' && evt.text) {
      call.thinkingText = appendBounded(call.thinkingText, evt.text, MAX_THINKING_CHARS)
    } else if (evt.kind === 'output' && evt.text) {
      call.outputText = appendBounded(call.outputText, evt.text, MAX_TEXT_CHARS)
    } else if (evt.kind === 'stderr' && evt.text) {
      call.stderrText = appendBounded(call.stderrText, evt.text + '\n', 16_000)
    } else if (evt.kind === 'usage' && evt.usage) {
      call.usage = { ...call.usage, ...evt.usage }
    } else if (evt.kind === 'init' && evt.conversationId) {
      call.conversationId = evt.conversationId
    }
    call.durationMs = Date.now() - call.startedAt
    const entry = sessions.get(sessionId || 'global')
    if (entry) entry.updatedAt = Date.now()
    emit(sessionId, { type: 'call-event', callId, event: item, durationMs: call.durationMs, usage: call.usage })
  }

  function finishCall(sessionId, callId, outcome = {}) {
    const call = getCall(sessionId, callId)
    if (!call) return
    call.status = outcome.status || 'done'
    call.finishedAt = Date.now()
    call.durationMs = outcome.durationMs ?? (call.finishedAt - call.startedAt)
    if (outcome.conversationId) call.conversationId = outcome.conversationId
    if (outcome.usage) call.usage = { ...call.usage, ...outcome.usage }
    if (typeof outcome.outputText === 'string' && outcome.outputText.length > 0 && call.outputText.length === 0) {
      call.outputText = outcome.outputText.slice(0, MAX_TEXT_CHARS)
    }
    if (outcome.verdict) call.verdict = outcome.verdict
    if (typeof outcome.findingsCount === 'number') call.findingsCount = outcome.findingsCount
    if (outcome.errorHint) call.errorHint = outcome.errorHint
    const entry = sessions.get(sessionId || 'global')
    if (entry) {
      entry.abortFns.delete(callId)
      if (entry.activeCallId === callId) entry.activeCallId = undefined
      entry.updatedAt = Date.now()
    }
    emit(sessionId, { type: 'call-end', call: publicCall(call) })
  }

  function registerAbort(sessionId, callId, fn) {
    const entry = ensureSession(sessionId)
    if (typeof fn === 'function') entry.abortFns.set(callId, fn)
  }

  function abortActive(sessionId) {
    const entry = sessions.get(sessionId || 'global')
    if (!entry) return false
    let hit = false
    for (const fn of [...entry.abortFns.values()]) {
      hit = true
      try { fn() } catch {}
    }
    return hit
  }

  function publicCall(call, includeFullText = true) {
    if (!call) return undefined
    return {
      id: call.id,
      sessionId: call.sessionId,
      kind: call.kind,
      model: call.model,
      effort: call.effort,
      promptSummary: call.promptSummary,
      status: call.status,
      startedAt: call.startedAt,
      finishedAt: call.finishedAt,
      durationMs: call.durationMs,
      conversationId: call.conversationId,
      usage: call.usage,
      verdict: call.verdict,
      findingsCount: call.findingsCount,
      errorHint: call.errorHint,
      thinkingText: includeFullText ? call.thinkingText : call.thinkingText.slice(-800),
      outputText: includeFullText ? call.outputText : call.outputText.slice(-800),
      stderrText: includeFullText ? call.stderrText : '',
      events: includeFullText ? call.events.slice(-120) : call.events.slice(-12),
    }
  }

  function snapshot(sessionId) {
    const entry = sessions.get(sessionId || 'global')
    if (!entry) return { sessionId: sessionId || 'global', activeCallId: null, calls: [] }
    const active = entry.activeCallId
    return {
      sessionId: sessionId || 'global',
      activeCallId: active ?? null,
      calls: entry.calls.slice().reverse().map((c, idx) => publicCall(c, idx < 3 || c.id === active)),
    }
  }

  function subscribe(sessionId, listener) {
    const key = sessionId || 'global'
    if (key === '*') {
      globalListeners.add(listener)
      return () => globalListeners.delete(listener)
    }
    let set = listeners.get(key)
    if (!set) {
      set = new Set()
      listeners.set(key, set)
    }
    set.add(listener)
    return () => {
      set.delete(listener)
      if (set.size === 0) listeners.delete(key)
    }
  }

  return {
    startCall,
    pushEvent,
    finishCall,
    registerAbort,
    abortActive,
    snapshot,
    getCallSnapshot: (sessionId, callId) => publicCall(getCall(sessionId, callId), true),
    subscribe,
  }
}
