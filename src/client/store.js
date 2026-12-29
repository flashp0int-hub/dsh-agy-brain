/**
 * 前端状态仓：统一管理配置快照 + 实时 SSE 流订阅（SSE 不可用时自动退回轮询）。
 */
function createBrainStore(ctx) {
  let state = {
    status: null,
    loading: false,
    error: '',
    updating: false,
    updateMsg: '',
    sseConnected: false,
    activeSessionId: '',
  }
  const bySession = new Map() // sessionId -> status snapshot
  const listeners = new Set()
  let streamSource = null
  let streamSession = null
  let pollTimer = null

  function emit() {
    for (const fn of [...listeners]) {
      try { fn() } catch {}
    }
  }

  function applyCallEventToSnap(snap, payload) {
    if (!snap) return snap
    const trace = snap.trace ? { ...snap.trace, calls: [...(snap.trace.calls || [])] } : { activeCallId: null, calls: [] }
    if (payload.type === 'call-start' && payload.call) {
      trace.activeCallId = payload.call.id
      const idx = trace.calls.findIndex(c => c.id === payload.call.id)
      if (idx === -1) trace.calls.unshift(payload.call)
      else trace.calls[idx] = payload.call
      return { ...snap, trace }
    }
    if (payload.type === 'call-end' && payload.call) {
      if (trace.activeCallId === payload.call.id) trace.activeCallId = null
      const idx = trace.calls.findIndex(c => c.id === payload.call.id)
      if (idx === -1) trace.calls.unshift(payload.call)
      else trace.calls[idx] = payload.call
      return { ...snap, trace }
    }
    if (payload.type === 'call-event' && payload.callId && payload.event) {
      const idx = trace.calls.findIndex(c => c.id === payload.callId)
      if (idx === -1) return snap
      const cur = { ...trace.calls[idx] }
      const ev = payload.event
      cur.events = [...(cur.events || []), ev].slice(-120)
      if (ev.kind === 'thinking' && ev.text) cur.thinkingText = `${cur.thinkingText || ''}${ev.text}`.slice(-24000)
      if (ev.kind === 'output' && ev.text) cur.outputText = `${cur.outputText || ''}${ev.text}`.slice(-40000)
      if (ev.kind === 'stderr' && ev.text) cur.stderrText = `${cur.stderrText || ''}${ev.text}\n`.slice(-8000)
      if (payload.usage) cur.usage = payload.usage
      if (typeof payload.durationMs === 'number') cur.durationMs = payload.durationMs
      trace.calls[idx] = cur
      return { ...snap, trace }
    }
    return snap
  }

  function closeStream() {
    if (streamSource) {
      try { streamSource.close() } catch {}
      streamSource = null
      streamSession = null
    }
    state.sseConnected = false
  }

  function connectStream(sessionId) {
    const sid = sessionId || ''
    if (streamSource && streamSession === sid) return
    closeStream()
    if (typeof EventSource !== 'function') return
    try {
      const url = `${ROUTE_BASE}/stream${sid ? `?sessionId=${encodeURIComponent(sid)}` : ''}`
      const es = new EventSource(url, { withCredentials: true })
      streamSource = es
      streamSession = sid
      es.addEventListener('open', () => {
        state.sseConnected = true
        emit()
      })
      es.addEventListener('snapshot', (e) => {
        try {
          const trace = JSON.parse(e.data)
          const prev = bySession.get(sid) || state.status
          if (prev) {
            const next = { ...prev, trace }
            bySession.set(sid, next)
            if (state.activeSessionId === sid) state.status = next
            emit()
          }
        } catch {}
      })
      es.addEventListener('trace', (e) => {
        try {
          const payload = JSON.parse(e.data)
          const prev = bySession.get(sid) || state.status
          const next = applyCallEventToSnap(prev, payload)
          if (next) {
            bySession.set(sid, next)
            if (state.activeSessionId === sid) state.status = next
            emit()
          }
          if (payload.type === 'call-end') void load(sid)
        } catch {}
      })
      es.addEventListener('error', () => {
        state.sseConnected = false
        emit()
      })
    } catch {}
  }

  async function load(sessionId) {
    const sid = sessionId || ''
    state.activeSessionId = sid
    state.loading = true
    try {
      const snap = await fetchStatus(sid)
      bySession.set(sid, snap)
      if (state.activeSessionId === sid) {
        state.status = snap
        state.error = ''
      }
      connectStream(sid)
    } catch (err) {
      state.error = err?.message || '连接插件后台失败'
    } finally {
      state.loading = false
      emit()
    }
  }

  async function saveConfig(payload) {
    const sid = payload.sessionId ?? state.activeSessionId
    try {
      const snap = await postConfig({ ...payload, sessionId: sid })
      bySession.set(sid || '', snap)
      state.status = snap
      state.error = ''
      emit()
      return snap
    } catch (err) {
      state.error = err?.message || '保存配置失败'
      emit()
      throw err
    }
  }

  async function probe(sessionId) {
    const sid = sessionId ?? state.activeSessionId
    const res = await postProbe(sid)
    if (res?.status) {
      bySession.set(sid || '', res.status)
      state.status = res.status
      emit()
    }
    return res
  }

  async function runAction(action, sessionId) {
    const sid = sessionId ?? state.activeSessionId
    const res = await postAction(action, sid)
    if (res?.status) {
      bySession.set(sid || '', res.status)
      state.status = res.status
      emit()
    }
    return res
  }

  async function checkUpdates() {
    state.updating = true
    state.updateMsg = '正在检查 GitHub 最新版本…'
    emit()
    try {
      const res = await postUpdateCheck()
      if (res?.status) state.status = res.status
      const info = res?.update
      state.updateMsg = info?.ok
        ? (info.hasUpdate ? `发现新版本 v${info.latestVersion}！` : `已是最新版本 v${info.currentVersion}`)
        : (info?.error || '检查更新失败')
      return info
    } catch (err) {
      state.updateMsg = err?.message || '检查更新失败'
      return null
    } finally {
      state.updating = false
      emit()
    }
  }

  async function doApplyUpdate() {
    state.updating = true
    state.updateMsg = '正在从 GitHub 下载并安全更新…'
    emit()
    try {
      const res = await postUpdateApply()
      if (res?.status) state.status = res.status
      const r = res?.result
      state.updateMsg = r?.ok
        ? (r.updated ? (r.note || '更新完成，请重启 DSH 生效！') : (r.message || '已是最新版'))
        : (r?.error || '更新失败')
      return r
    } catch (err) {
      state.updateMsg = err?.message || '更新失败'
      return null
    } finally {
      state.updating = false
      emit()
    }
  }

  function startPolling() {
    if (pollTimer) return
    pollTimer = setInterval(() => {
      if (state.activeSessionId !== undefined && !state.sseConnected) {
        void load(state.activeSessionId)
      }
    }, 5000)
  }

  function openRightSidebar() {
    try {
      const tabs = ctx.get?.('sidebarRightTabs')
      const sidebar = ctx.get?.('sidebarRight')
      if (typeof tabs?.open === 'function') tabs.open(TAB_ID)
      else if (typeof sidebar?.openTab === 'function') sidebar.openTab(TAB_ID)
    } catch {}
  }

  function dispose() {
    closeStream()
    if (pollTimer) {
      clearInterval(pollTimer)
      pollTimer = null
    }
    listeners.clear()
  }

  return {
    getState: () => state,
    getSnapshot: (sid) => bySession.get(sid || '') || state.status,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    load,
    saveConfig,
    probe,
    runAction,
    checkUpdates,
    doApplyUpdate,
    startPolling,
    openRightSidebar,
    dispose,
  }
}

let sharedBrainStore = null
function useBrainStore(sessionId) {
  const [, bump] = React.useState(0)
  React.useEffect(() => {
    if (!sharedBrainStore) return
    const off = sharedBrainStore.subscribe(() => bump(n => n + 1))
    void sharedBrainStore.load(sessionId || '')
    return off
  }, [sessionId])
  return sharedBrainStore ? sharedBrainStore.getState() : { status: null }
}
