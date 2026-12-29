/* eslint-disable */
// 自动生成文件（运行 node scripts/build-client.mjs 更新），请勿手改。
window.__ModuleLoader__.load({
  id: "dsh-agy-brain",
  factory: (require) => {
    // --- ui.js ---
    const React = require('react')
    const h = React.createElement

    /** 简易 SVG 图标（不依赖系统字体） */
    const ICONS = {
      spark: ['M8 1.6l1.9 4.5 4.5 1.9-4.5 1.9L8 14.4l-1.9-4.5L1.6 8l4.5-1.9z'],
      shield: ['M8 1.6l5 1.9v4c0 3.1-2.1 5.2-5 6.5-2.9-1.3-5-3.4-5-6.5V3.5z'],
      bolt: ['M9 1.5L3 9h4.5L6.5 14.5 13 7H8.5L9 1.5z'],
      refresh: ['M13.5 8a5.5 5.5 0 1 1-1.6-3.9', 'M13.5 2.5v3h-3'],
      check: ['M3 8.2l3.1 3.1L13 4.5'],
      stop: ['M4.5 4.5h7v7h-7z'],
      close: ['M4 4l8 8', 'M12 4l-8 8'],
      download: ['M8 2.5v7.5', 'M5 7l3 3 3-3', 'M3 12.8h10'],
    }

    function Icon(props) {
      const paths = ICONS[props.name] || ICONS.spark
      const size = props.size || 14
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.55,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        className: props.className || '',
        'aria-hidden': true,
        style: props.style,
      }, ...paths.map((d, i) => h('path', { key: i, d })))
    }

    /** 故障隔离边界：任一界面块异常只显示降级提示，绝不拖垮 DSH 宿主 */
    class SafeBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { hasError: false, message: '' }
      }
      static getDerivedStateFromError(error) {
        return { hasError: true, message: String(error?.message || error || '渲染异常') }
      }
      componentDidCatch() {}
      render() {
        if (this.state.hasError) {
          return h('div', { className: 'ab-fallback' },
            `反重力大脑界面块已安全降级（${this.props.label || '组件'}）：${this.state.message}`,
          )
        }
        return this.props.children
      }
    }

    function wrapSafe(label, element) {
      return h(SafeBoundary, { label }, element)
    }

    // --- constants.js ---
    const PKG_ID = 'dsh-agy-brain'
    const CONFIG_ID = 'agy-brain-config'
    const ROUTE_BASE = '/api/agy-brain'
    const TAB_ID = 'dsh-agy-brain/live'
    const TAB_KIND = 'dsh-agy-brain/live'
    const TAB_RETRY_MS = 300
    const TAB_MAX_RETRIES = 100
    const EFFORT_OPTIONS = [
      { value: '', label: '跟随模型默认' },
      { value: 'low', label: '轻快（Low）' },
      { value: 'medium', label: '均衡（Medium）' },
      { value: 'high', label: '深度（High）' },
      { value: 'xhigh', label: '超深（XHigh）' },
      { value: 'max', label: '极致（Max）' },
    ]

    // --- styles.js ---
    const BRAIN_CSS = `
    .ab-root {
      --ab-accent: #2563eb;
      --ab-accent-soft: rgba(37, 99, 235, 0.12);
      --ab-ok: #059669;
      --ab-ok-soft: rgba(5, 150, 105, 0.12);
      --ab-warn: #d97706;
      --ab-warn-soft: rgba(217, 119, 6, 0.14);
      --ab-err: #dc2626;
      --ab-err-soft: rgba(220, 38, 38, 0.12);
      --ab-think: #7c3aed;
      --ab-think-soft: rgba(124, 58, 237, 0.10);
      --ab-border: rgba(128, 128, 128, 0.24);
      --ab-surface: rgba(128, 128, 128, 0.06);
      --ab-surface-2: rgba(128, 128, 128, 0.11);
      --ab-muted: rgba(128, 128, 128, 0.85);
      color: inherit;
      font-size: 13px;
      line-height: 1.5;
    }
    .ab-fallback {
      padding: 6px 10px;
      font-size: 12px;
      border: 1px dashed rgba(217, 119, 6, 0.5);
      border-radius: 8px;
      opacity: 0.88;
    }
    .ab-pill-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .ab-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 26px;
      padding: 0 9px;
      border-radius: 999px;
      border: 1px solid rgba(128, 128, 128, 0.28);
      background: rgba(128, 128, 128, 0.08);
      color: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.15s, border-color 0.15s;
    }
    .ab-pill:hover { background: rgba(128, 128, 128, 0.16); }
    .ab-pill-on {
      border-color: rgba(37, 99, 235, 0.45);
      background: rgba(37, 99, 235, 0.14);
      color: #3b82f6;
    }
    .ab-pill-live {
      border-color: rgba(16, 185, 129, 0.55);
      background: rgba(16, 185, 129, 0.14);
      color: #10b981;
    }
    .ab-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
      flex-shrink: 0;
    }
    .ab-dot-pulse {
      animation: ab-pulse 1.1s ease-in-out infinite;
    }
    @keyframes ab-pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.45; transform: scale(0.82); }
    }
    .ab-popover {
      position: fixed;
      z-index: 9999;
      width: 290px;
      padding: 12px;
      border-radius: 12px;
      border: 1px solid rgba(128, 128, 128, 0.3);
      background: var(--bg-elevated, #1e2430);
      color: var(--fg-primary, #f1f5f9);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
      font-size: 12.5px;
    }
    @media (prefers-color-scheme: light) {
      .ab-popover {
        background: var(--bg-elevated, #ffffff);
        color: var(--fg-primary, #0f172a);
      }
    }
    .ab-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .ab-col {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ab-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 5px 10px;
      border-radius: 7px;
      border: 1px solid var(--ab-border, rgba(128, 128, 128, 0.28));
      background: rgba(128, 128, 128, 0.08);
      color: inherit;
      font-size: 12px;
      cursor: pointer;
      transition: background 0.15s;
    }
    .ab-btn:hover:not(:disabled) { background: rgba(128, 128, 128, 0.18); }
    .ab-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .ab-btn-primary {
      background: #2563eb;
      border-color: #2563eb;
      color: #ffffff;
    }
    .ab-btn-primary:hover:not(:disabled) { background: #1d4ed8; }
    .ab-btn-danger {
      border-color: rgba(220, 38, 38, 0.45);
      color: #ef4444;
      background: rgba(220, 38, 38, 0.08);
    }
    .ab-btn-ok {
      border-color: rgba(5, 150, 105, 0.45);
      color: #10b981;
      background: rgba(5, 150, 105, 0.10);
    }
    .ab-card {
      padding: 12px;
      border-radius: 10px;
      border: 1px solid var(--ab-border, rgba(128, 128, 128, 0.24));
      background: var(--ab-surface, rgba(128, 128, 128, 0.05));
    }
    .ab-panel {
      height: 100%;
      overflow-y: auto;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      box-sizing: border-box;
    }
    .ab-title {
      font-weight: 600;
      font-size: 13.5px;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .ab-sub {
      font-size: 11.5px;
      opacity: 0.72;
    }
    .ab-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
    }
    .ab-badge-ok { background: rgba(5, 150, 105, 0.14); color: #10b981; }
    .ab-badge-err { background: rgba(220, 38, 38, 0.14); color: #ef4444; }
    .ab-badge-warn { background: rgba(217, 119, 6, 0.16); color: #f59e0b; }
    .ab-badge-blue { background: rgba(37, 99, 235, 0.14); color: #3b82f6; }
    .ab-badge-think { background: rgba(124, 58, 237, 0.14); color: #a78bfa; }
    .ab-select, .ab-input {
      width: 100%;
      box-sizing: border-box;
      padding: 6px 8px;
      border-radius: 7px;
      border: 1px solid rgba(128, 128, 128, 0.3);
      background: rgba(128, 128, 128, 0.08);
      color: inherit;
      font-size: 12.5px;
      outline: none;
    }
    .ab-select:focus, .ab-input:focus { border-color: #2563eb; }
    .ab-label {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
      font-weight: 500;
    }
    .ab-stream-box {
      max-height: 360px;
      overflow-y: auto;
      padding: 10px;
      border-radius: 8px;
      border: 1px solid rgba(128, 128, 128, 0.22);
      background: rgba(0, 0, 0, 0.16);
      font-size: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ab-pre {
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11.5px;
      line-height: 1.5;
    }
    .ab-think-block {
      padding: 7px 9px;
      border-left: 3px solid #7c3aed;
      background: rgba(124, 58, 237, 0.09);
      border-radius: 0 6px 6px 0;
    }
    .ab-step-item {
      display: flex;
      align-items: baseline;
      gap: 6px;
      padding: 3px 6px;
      border-radius: 5px;
      background: rgba(128, 128, 128, 0.09);
      font-size: 11.5px;
    }
    .ab-tool-card {
      border: 1px solid rgba(37, 99, 235, 0.28);
      border-radius: 10px;
      padding: 9px 11px;
      margin: 4px 0;
      background: rgba(37, 99, 235, 0.05);
    }
    .ab-tool-card-ok { border-color: rgba(5, 150, 105, 0.34); background: rgba(5, 150, 105, 0.05); }
    .ab-tool-card-err { border-color: rgba(220, 38, 38, 0.38); background: rgba(220, 38, 38, 0.06); }
    .ab-tool-card-exec { border-color: rgba(217, 119, 6, 0.42); background: rgba(217, 119, 6, 0.06); }
    .ab-divider {
      height: 1px;
      background: rgba(128, 128, 128, 0.2);
      margin: 2px 0;
    }
    .ab-switch {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      user-select: none;
    }
    `

    // --- formatters.js ---
    function kindLabel(kind) {
      if (kind === 'plan') return '直达规划编排'
      if (kind === 'ask') return '快速咨询'
      if (kind === 'review') return '验收把关'
      if (kind === 'execute') return '临时出手'
      return '出方案'
    }

    function toolDisplayLabel(toolName) {
      if (toolName === 'agy_review') return '大脑验收把关'
      if (toolName === 'agy_execute') return '大脑临时出手'
      return '大脑规划 / 判断'
    }

    function formatMs(ms) {
      const n = Number(ms || 0)
      if (!n || n < 0) return '0.0s'
      if (n < 60_000) return `${(n / 1000).toFixed(1)}s`
      const min = Math.floor(n / 60_000)
      const sec = Math.round((n % 60_000) / 1000)
      return `${min}分${sec}秒`
    }

    function formatUsageText(usage) {
      if (!usage || typeof usage !== 'object') return ''
      const bits = []
      if (usage.thinking_tokens > 0) bits.push(`思考 ${usage.thinking_tokens} tokens`)
      if (usage.output_tokens > 0) bits.push(`输出 ${usage.output_tokens} tokens`)
      if (usage.input_tokens > 0) bits.push(`输入 ${usage.input_tokens} tokens`)
      return bits.join(' · ')
    }

    function severityText(sev) {
      if (sev === 'blocker') return '致命'
      if (sev === 'major') return '严重'
      if (sev === 'minor') return '轻微'
      if (sev === 'nit') return '建议'
      return sev || '提示'
    }

    function buildFixPrompt(findings) {
      const list = Array.isArray(findings) ? findings : []
      if (list.length === 0) return ''
      return ['请按以下验收问题逐项修复，并重新验证后提交复审：', ...list.map((f, i) => {
        const loc = f.file ? `（${f.file}${f.line ? `:${f.line}` : ''}）` : ''
        const fix = f.fix ? ` 建议：${f.fix}` : ''
        return `${i + 1}. [${severityText(f.severity)}]${loc} ${f.problem}${fix}`
      })].join('\n')
    }

    // --- api.js ---
    async function brainRequest(path, options = {}) {
      const init = {
        method: options.method || 'GET',
        credentials: 'same-origin',
        headers: {
          accept: 'application/json',
          ...(options.body ? { 'content-type': 'application/json' } : {}),
        },
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      }
      const res = await fetch(`${ROUTE_BASE}${path}`, init)
      let json = null
      try { json = await res.json() } catch {}
      if (!res.ok) {
        throw new Error(json?.message || json?.error || `请求失败（HTTP ${res.status}）`)
      }
      return json
    }

    function fetchStatus(sessionId) {
      const qs = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''
      return brainRequest(`/status${qs}`)
    }

    function postConfig(payload) {
      return brainRequest('/config', { method: 'POST', body: payload })
    }

    function postProbe(sessionId) {
      return brainRequest('/probe', { method: 'POST', body: { sessionId: sessionId || '' } })
    }

    function postAction(action, sessionId) {
      return brainRequest('/action', { method: 'POST', body: { action, sessionId: sessionId || '' } })
    }

    function postUpdateCheck() {
      return brainRequest('/update-check', { method: 'POST', body: {} })
    }

    function postUpdateApply() {
      return brainRequest('/update-apply', { method: 'POST', body: {} })
    }

    // --- store.js ---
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

    // --- live-panel.js ---
    function LiveStreamBlock(props) {
      const call = props.call
      const boxRef = React.useRef(null)
      const [follow, setFollow] = React.useState(true)
      React.useEffect(() => {
        if (follow && boxRef.current) {
          boxRef.current.scrollTop = boxRef.current.scrollHeight
        }
      }, [follow, call?.outputText, call?.thinkingText, call?.events?.length])

      if (!call) {
        return h('div', { className: 'ab-card ab-sub', style: { textAlign: 'center', padding: '24px 12px' } },
          '暂时还没有调用记录。在当前对话下达任务后，这里会实时显示反重力大脑的思考状态、查阅步骤与执行输出。',
        )
      }

      const tools = (call.events || []).filter(e => e.kind === 'tool')
      const usageText = formatUsageText(call.usage)
      const statusBadge = call.status === 'running'
        ? h('span', { className: 'ab-badge ab-badge-blue' }, h('span', { className: 'ab-dot ab-dot-pulse' }), '思考/执行中')
        : (call.status === 'error'
          ? h('span', { className: 'ab-badge ab-badge-err' }, '出错')
          : (call.status === 'aborted'
            ? h('span', { className: 'ab-badge ab-badge-warn' }, '已中止')
            : h('span', { className: 'ab-badge ab-badge-ok' }, '已完成')))

      return h('div', { className: 'ab-card ab-col' },
        h('div', { className: 'ab-row' },
          h('div', { className: 'ab-title', style: { fontSize: '12.5px' } },
            h(Icon, { name: call.kind === 'review' ? 'shield' : (call.kind === 'execute' ? 'bolt' : 'spark'), size: 13 }),
            kindLabel(call.kind),
            statusBadge,
          ),
          h('span', { className: 'ab-sub' }, `${formatMs(call.durationMs)} · ${call.model || 'CLI默认'}`),
        ),
        usageText ? h('div', { className: 'ab-sub' }, usageText) : null,
        h('div', { className: 'ab-row' },
          h('span', { className: 'ab-sub' }, call.promptSummary ? `任务：${call.promptSummary}` : ''),
          h('label', { className: 'ab-switch ab-sub', style: { flexShrink: 0 } },
            h('input', { type: 'checkbox', checked: follow, onChange: e => setFollow(e.target.checked) }),
            '自动滚动',
          ),
        ),
        h('div', { className: 'ab-stream-box', ref: boxRef },
          call.thinkingText
            ? h('div', { className: 'ab-think-block' },
                h('div', { className: 'ab-badge ab-badge-think', style: { marginBottom: '4px' } }, '思考过程'),
                h('pre', { className: 'ab-pre' }, call.thinkingText),
              )
            : (call.usage?.thinking_tokens > 0
                ? h('div', { className: 'ab-think-block ab-sub' },
                    `已深度思考 ${call.usage.thinking_tokens} tokens（当前谷歌官方 agy 命令行暂未明文导出内部思维链原文，下方保留了判断摘要与每一步真实操作；未来官方导出后会自动展开）。`,
                  )
                : null),
          tools.length > 0
            ? h('div', { className: 'ab-col', style: { gap: '4px' } },
                h('div', { className: 'ab-sub', style: { fontWeight: 600 } }, `实时操作步骤（${tools.length}）`),
                ...tools.slice(-30).map((ev, i) => h('div', { key: i, className: 'ab-step-item' },
                  h('span', { style: { fontWeight: 600, opacity: 0.9 } }, ev.toolName || 'tool'),
                  h('span', { className: 'ab-sub', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                    ev.summary || (ev.state === 'DONE' ? '完成' : '执行中…'),
                  ),
                )),
              )
            : null,
          call.outputText
            ? h('div', { className: 'ab-col', style: { gap: '4px' } },
                h('div', { className: 'ab-sub', style: { fontWeight: 600 } }, '输出内容'),
                h('pre', { className: 'ab-pre' }, call.outputText),
              )
            : (call.status === 'running' ? h('div', { className: 'ab-sub' }, '正在等待大脑流式输出…') : null),
          call.errorHint
            ? h('div', { className: 'ab-step-item', style: { borderLeft: '3px solid #dc2626', color: '#f87171' } }, call.errorHint)
            : null,
          call.stderrText
            ? h('details', null,
                h('summary', { className: 'ab-sub', style: { cursor: 'pointer' } }, '查看诊断日志（stderr）'),
                h('pre', { className: 'ab-pre ab-sub', style: { marginTop: '4px' } }, call.stderrText),
              )
            : null,
        ),
      )
    }

    function LivePanel(props) {
      const storeState = useBrainStore(props.sessionId)
      const snap = storeState.status
      const sid = props.sessionId || ''
      const [selectedCallId, setSelectedCallId] = React.useState('')
      const [copied, setCopied] = React.useState(false)

      const calls = snap?.trace?.calls || []
      const activeId = snap?.trace?.activeCallId
      const curCall = (selectedCallId && calls.find(c => c.id === selectedCallId))
        || (activeId && calls.find(c => c.id === activeId))
        || calls[0]

      const isActive = snap?.session?.active !== false
      const allowExec = snap?.session?.allowExecute !== false
      const gate = snap?.gate
      const upd = snap?.update
      const isRunning = Boolean(activeId)

      const copyIssues = () => {
        const txt = buildFixPrompt(gate?.findings || gate?.unresolved || [])
        if (!txt) return
        navigator.clipboard?.writeText?.(txt).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }).catch(() => {})
      }

      return h('div', { className: 'ab-root ab-panel' },
        // 顶部状态 + 一键开关 + 一键更新
        h('div', { className: 'ab-card ab-col' },
          h('div', { className: 'ab-row' },
            h('div', { className: 'ab-title' },
              h(Icon, { name: 'spark', size: 15, style: { color: isActive ? '#3b82f6' : undefined } }),
              '反重力决策大脑',
              storeState.sseConnected
                ? h('span', { className: 'ab-badge ab-badge-ok' }, '实时')
                : h('span', { className: 'ab-badge ab-badge-warn' }, '轮询'),
            ),
            h('button', {
              className: `ab-btn ${isActive ? 'ab-btn-primary' : ''}`,
              onClick: () => sharedBrainStore?.saveConfig({ scope: 'session', sessionId: sid, active: !isActive }),
            }, isActive ? '本对话：已开启' : '本对话：已关闭'),
          ),
          h('div', { className: 'ab-row ab-sub' },
            h('span', null, `决策模型：${snap?.global?.model || 'CLI默认'} · v${snap?.version || '0.1.0'}`),
            h('div', { style: { display: 'flex', gap: '4px' } },
              h('button', {
                className: 'ab-btn',
                style: { padding: '2px 7px', fontSize: '11px' },
                disabled: storeState.updating,
                onClick: () => sharedBrainStore?.checkUpdates(),
              }, h(Icon, { name: 'refresh', size: 11 }), '检查更新'),
              upd?.hasUpdate
                ? h('button', {
                    className: 'ab-btn ab-btn-primary',
                    style: { padding: '2px 7px', fontSize: '11px' },
                    disabled: storeState.updating,
                    onClick: () => sharedBrainStore?.doApplyUpdate(),
                  }, h(Icon, { name: 'download', size: 11 }), `更新到 v${upd.latestVersion}`)
                : null,
            ),
          ),
          storeState.updateMsg ? h('div', { className: 'ab-sub', style: { color: '#3b82f6' } }, storeState.updateMsg) : null,
          storeState.error ? h('div', { className: 'ab-sub', style: { color: '#ef4444' } }, storeState.error) : null,
          snap?.health && !snap.health.loggedIn
            ? h('div', { className: 'ab-step-item', style: { borderLeft: '3px solid #d97706' } },
                snap.health.error || '本机 agy 尚未就绪，请在终端运行 agy login。',
              )
            : null,
        ),

        // 实时思考与执行直播区
        h(LiveStreamBlock, { call: curCall }),

        // 验收闸门状态
        gate
          ? h('div', { className: 'ab-card ab-col' },
              h('div', { className: 'ab-row' },
                h('div', { className: 'ab-title', style: { fontSize: '12.5px' } },
                  h(Icon, { name: 'shield', size: 13 }),
                  '质量验收闸门',
                  gate.accepted
                    ? h('span', { className: 'ab-badge ab-badge-ok' }, '已人工放行')
                    : (gate.verdict === 'pass'
                      ? h('span', { className: 'ab-badge ab-badge-ok' }, '通过')
                      : (gate.verdict === 'fail'
                        ? h('span', { className: 'ab-badge ab-badge-err' }, `未通过（第 ${gate.rounds} 轮）`)
                        : (gate.dirtyCwds?.length > 0
                          ? h('span', { className: 'ab-badge ab-badge-warn' }, '有新改动待验收')
                          : h('span', { className: 'ab-badge ab-badge-blue' }, '待命')))),
                ),
                h('div', { style: { display: 'flex', gap: '4px' } },
                  (gate.findings?.length > 0)
                    ? h('button', { className: 'ab-btn', style: { fontSize: '11px', padding: '2px 7px' }, onClick: copyIssues },
                        copied ? '已复制' : '复制清单',
                      )
                    : null,
                  (gate.dirtyCwds?.length > 0 || gate.unresolved?.length > 0 || gate.stalled)
                    ? h('button', {
                        className: 'ab-btn ab-btn-ok',
                        style: { fontSize: '11px', padding: '2px 7px' },
                        onClick: () => sharedBrainStore?.runAction('accept', sid),
                      }, '一键放行')
                    : null,
                ),
              ),
              gate.summary ? h('div', { className: 'ab-sub' }, gate.summary) : null,
              ...(Array.isArray(gate.findings) ? gate.findings.slice(0, 8) : []).map((f, i) =>
                h('div', { key: i, className: 'ab-step-item' },
                  h('span', {
                    className: `ab-badge ${(f.severity === 'blocker' || f.severity === 'major') ? 'ab-badge-err' : 'ab-badge-warn'}`,
                  }, severityText(f.severity)),
                  h('span', null, `${f.file ? `[${f.file}] ` : ''}${f.problem}`),
                ),
              ),
            )
          : null,

        // 底部人工控制按钮
        h('div', { className: 'ab-card ab-col' },
          h('div', { className: 'ab-row', style: { flexWrap: 'wrap', gap: '6px' } },
            h('button', {
              className: 'ab-btn ab-btn-danger',
              disabled: !isRunning,
              onClick: () => sharedBrainStore?.runAction('abort', sid),
            }, h(Icon, { name: 'stop', size: 12 }), '紧急中止'),
            h('button', {
              className: `ab-btn ${allowExec ? 'ab-btn-ok' : ''}`,
              onClick: () => sharedBrainStore?.saveConfig({ scope: 'session', sessionId: sid, allowExecute: !allowExec }),
            }, h(Icon, { name: 'bolt', size: 12 }), allowExec ? '临时出手：允许' : '临时出手：禁止'),
            h('button', {
              className: 'ab-btn',
              onClick: () => sharedBrainStore?.runAction('reset-memory', sid),
            }, '重置记忆'),
            h('button', {
              className: 'ab-btn',
              onClick: () => sharedBrainStore?.load(sid),
            }, h(Icon, { name: 'refresh', size: 12 }), '刷新'),
          ),
        ),

        // 最近调用历史
        calls.length > 1
          ? h('div', { className: 'ab-card ab-col' },
              h('div', { className: 'ab-sub', style: { fontWeight: 600 } }, `最近记录（${calls.length}）`),
              ...calls.slice(0, 8).map(c => h('button', {
                key: c.id,
                className: 'ab-btn',
                style: {
                  justifyContent: 'space-between',
                  width: '100%',
                  borderColor: curCall?.id === c.id ? '#2563eb' : undefined,
                },
                onClick: () => setSelectedCallId(c.id),
              },
                h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                  `${kindLabel(c.kind)} · ${c.promptSummary?.slice(0, 22) || '调用'}`,
                ),
                h('span', { className: 'ab-sub' }, formatMs(c.durationMs)),
              )),
            )
          : null,
      )
    }

    // --- live-banner.js ---
    /**
     * 主对话流内嵌实时条（挂载于 conversation.input.dock）：
     * 不用点开右侧栏，也能直接在对话流里看到 agy 的规划编排进度、调用过的 DSH 工具和实时输出。
     */
    function LiveDockBanner(props) {
      const sid = props.sessionId || ''
      const storeState = useBrainStore(sid)
      const snap = storeState.status
      const [expanded, setExpanded] = React.useState(false)

      if (!snap || snap.session?.active === false) return null
      const activeId = snap.trace?.activeCallId
      const calls = snap.trace?.calls || []
      const activeCall = activeId ? calls.find(c => c.id === activeId) : null
      const gate = snap.gate
      const hasGatePending = Boolean(gate && !gate.accepted && (gate.dirtyCwds?.length > 0 || gate.unresolved?.length > 0))

      // 平时空闲且无待验收改动时不占空间，保持对话流清爽
      if (!activeCall && !hasGatePending) return null

      if (activeCall) {
        const recentTools = (activeCall.events || []).filter(e => e.kind === 'tool').slice(-3)
        const preview = (activeCall.outputText || activeCall.thinkingText || '').replace(/\s+/g, ' ').trim().slice(-140)
        return h('div', {
          className: 'ab-root ab-card',
          style: {
            margin: '0 0 6px 0',
            padding: '8px 10px',
            borderColor: 'rgba(37, 99, 235, 0.45)',
            background: 'rgba(37, 99, 235, 0.08)',
          },
        },
          h('div', { className: 'ab-row' },
            h('div', { className: 'ab-title', style: { fontSize: '12px' } },
              h('span', { className: 'ab-dot ab-dot-pulse', style: { color: '#3b82f6' } }),
              `反重力大脑正在${kindLabel(activeCall.kind)}`,
              h('span', { className: 'ab-sub' }, `${formatMs(activeCall.durationMs)} · ${activeCall.model || 'CLI默认'}`),
            ),
            h('div', { style: { display: 'flex', gap: '5px' } },
              h('button', {
                className: 'ab-btn',
                style: { padding: '2px 7px', fontSize: '11px' },
                onClick: () => setExpanded(v => !v),
              }, expanded ? '收起' : '看详情'),
              h('button', {
                className: 'ab-btn',
                style: { padding: '2px 7px', fontSize: '11px' },
                onClick: () => sharedBrainStore?.openRightSidebar(),
              }, '右侧大屏'),
              h('button', {
                className: 'ab-btn ab-btn-danger',
                style: { padding: '2px 7px', fontSize: '11px' },
                onClick: () => sharedBrainStore?.runAction('abort', sid),
              }, '中止'),
            ),
          ),
          recentTools.length > 0
            ? h('div', { className: 'ab-sub', style: { marginTop: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                `步骤：${recentTools.map(t => `${t.toolName}${t.summary ? `(${t.summary})` : ''}`).join(' → ')}`,
              )
            : null,
          preview && !expanded
            ? h('div', { className: 'ab-sub', style: { marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, preview)
            : null,
          expanded
            ? h('pre', {
                className: 'ab-pre',
                style: { marginTop: '6px', maxHeight: '180px', overflowY: 'auto' },
              }, [activeCall.thinkingText ? `【思考】\n${activeCall.thinkingText}` : '', activeCall.outputText].filter(Boolean).join('\n\n') || '等待输出…')
            : null,
        )
      }

      return h('div', {
        className: 'ab-root ab-card',
        style: {
          margin: '0 0 6px 0',
          padding: '6px 10px',
          borderColor: gate?.verdict === 'fail' ? 'rgba(220, 38, 38, 0.4)' : 'rgba(217, 119, 6, 0.4)',
          background: gate?.verdict === 'fail' ? 'rgba(220, 38, 38, 0.06)' : 'rgba(217, 119, 6, 0.06)',
        },
      },
        h('div', { className: 'ab-row' },
          h('div', { className: 'ab-sub', style: { display: 'flex', alignItems: 'center', gap: '6px' } },
            h(Icon, { name: 'shield', size: 12 }),
            gate?.verdict === 'fail'
              ? `验收未通过（第 ${gate.rounds} 轮）：${gate.summary || '存在待修复问题'}`
              : '工作区有新改动，待反重力大脑验收',
          ),
          h('div', { style: { display: 'flex', gap: '5px' } },
            h('button', {
              className: 'ab-btn',
              style: { padding: '2px 7px', fontSize: '11px' },
              onClick: () => sharedBrainStore?.openRightSidebar(),
            }, '查看详情'),
            h('button', {
              className: 'ab-btn ab-btn-ok',
              style: { padding: '2px 7px', fontSize: '11px' },
              onClick: () => sharedBrainStore?.runAction('accept', sid),
            }, '一键放行'),
          ),
        ),
      )
    }

    // --- tool-card.js ---
    /**
     * 主对话折叠留档卡片（双保险）：
     * 即使未来 DSH 升级变动了右侧栏布局，主对话里的每次调用依然可展开查看思考/工具/输出/耗时。
     */
    function BrainToolCard(props) {
      const { toolName, block, sessionId } = props
      const [open, setOpen] = React.useState(false)
      const storeState = useBrainStore(sessionId)

      const output = block?.result ?? block?.output ?? {}
      const trace = output?.trace ?? null
      const callId = output?.callId || trace?.callId || ''
      const liveCall = (storeState.status?.trace?.calls || []).find(c => c.id === callId)
        || (block?.state === 'running' ? (storeState.status?.trace?.calls || []).find(c => c.status === 'running') : null)

      const isRunning = block?.state === 'running' || block?.status === 'running' || liveCall?.status === 'running'
      const isError = block?.isError === true || block?.state === 'error' || output?.verdict === 'fail'
      const isPass = output?.verdict === 'pass'
      const isExec = toolName === 'agy_execute'

      const cardClass = [
        'ab-root ab-tool-card',
        isError ? 'ab-tool-card-err' : (isPass ? 'ab-tool-card-ok' : (isExec ? 'ab-tool-card-exec' : '')),
      ].filter(Boolean).join(' ')

      const thinking = liveCall?.thinkingText || trace?.thinkingText || ''
      const usage = liveCall?.usage || trace?.usage || {}
      const tools = trace?.tools || (liveCall?.events || []).filter(e => e.kind === 'tool' && e.state === 'DONE').map(e => ({ name: e.toolName, summary: e.summary }))
      const durationMs = liveCall?.durationMs || trace?.durationMs || 0
      const bodyText = output?.text || liveCall?.outputText || ''

      return h('div', { className: cardClass },
        h('div', {
          className: 'ab-row',
          style: { cursor: 'pointer' },
          onClick: () => setOpen(v => !v),
        },
          h('div', { className: 'ab-title', style: { fontSize: '12.5px' } },
            h(Icon, { name: toolName === 'agy_review' ? 'shield' : (isExec ? 'bolt' : 'spark'), size: 13 }),
            toolDisplayLabel(toolName),
            isRunning
              ? h('span', { className: 'ab-badge ab-badge-blue' }, h('span', { className: 'ab-dot ab-dot-pulse' }), '进行中')
              : (output?.verdict === 'pass'
                ? h('span', { className: 'ab-badge ab-badge-ok' }, '通过')
                : (output?.verdict === 'fail'
                  ? h('span', { className: 'ab-badge ab-badge-err' }, '未通过')
                  : (output?.verdict === 'stale'
                    ? h('span', { className: 'ab-badge ab-badge-warn' }, '已过期')
                    : null))),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
            h('span', { className: 'ab-sub' },
              `${formatMs(durationMs)}${usage?.thinking_tokens ? ` · 思考 ${usage.thinking_tokens}t` : ''}`,
            ),
            h('button', {
              className: 'ab-btn',
              style: { padding: '2px 7px', fontSize: '11px' },
              onClick: (e) => { e.stopPropagation(); sharedBrainStore?.openRightSidebar() },
            }, '右侧看直播'),
            h('span', { className: 'ab-sub' }, open ? '收起 ▲' : '展开 ▼'),
          ),
        ),
        open
          ? h('div', { className: 'ab-col', style: { marginTop: '8px' } },
              thinking
                ? h('div', { className: 'ab-think-block' },
                    h('div', { className: 'ab-badge ab-badge-think', style: { marginBottom: '3px' } }, '思考过程'),
                    h('pre', { className: 'ab-pre' }, thinking),
                  )
                : (usage?.thinking_tokens > 0
                    ? h('div', { className: 'ab-sub' }, `深度思考：${usage.thinking_tokens} tokens`)
                    : null),
              tools.length > 0
                ? h('div', { className: 'ab-col', style: { gap: '3px' } },
                    h('div', { className: 'ab-sub', style: { fontWeight: 600 } }, `操作轨迹（${tools.length}）`),
                    ...tools.slice(0, 20).map((t, i) => h('div', { key: i, className: 'ab-step-item' },
                      h('span', { style: { fontWeight: 600 } }, t.name),
                      h('span', { className: 'ab-sub' }, t.summary || ''),
                    )),
                  )
                : null,
              bodyText
                ? h('pre', { className: 'ab-pre', style: { maxHeight: '300px', overflowY: 'auto' } }, bodyText)
                : null,
              trace?.stderr
                ? h('pre', { className: 'ab-pre ab-sub' }, trace.stderr)
                : null,
            )
          : null,
      )
    }

    // --- settings-card.js ---
    /**
     * 插件设置页（极简单一决策模型 + 合规与健康度 + GitHub 一键更新）。
     */
    function SettingsCard() {
      const storeState = useBrainStore('')
      const snap = storeState.status
      const g = snap?.global || {}
      const health = snap?.health || {}
      const models = Array.isArray(health.models) ? health.models : []
      const usage = Array.isArray(health.usage) ? health.usage : []
      const upd = snap?.update

      const [proxyDraft, setProxyDraft] = React.useState('')
      const [cmdDraft, setCmdDraft] = React.useState('')
      const [roundsDraft, setRoundsDraft] = React.useState('3')
      const [savedTip, setSavedTip] = React.useState('')
      const [probing, setProbing] = React.useState(false)

      React.useEffect(() => {
        if (snap?.global) {
          setProxyDraft(snap.global.proxy || '')
          setCmdDraft(snap.global.agyCommand || '')
          setRoundsDraft(String(snap.global.maxReviewRounds || 3))
        }
      }, [snap?.global?.proxy, snap?.global?.agyCommand, snap?.global?.maxReviewRounds])

      const flashSaved = (msg = '已保存') => {
        setSavedTip(msg)
        setTimeout(() => setSavedTip(''), 1800)
      }

      const doSave = async (patch) => {
        await sharedBrainStore?.saveConfig({ scope: 'global', ...patch })
        flashSaved()
      }

      const doProbe = async () => {
        setProbing(true)
        try { await sharedBrainStore?.probe('') } finally { setProbing(false) }
      }

      return h('div', { className: 'ab-root ab-col', style: { gap: '12px', padding: '4px 0' } },
        // 合规说明
        h('div', { className: 'ab-card ab-col', style: { borderColor: 'rgba(5, 150, 105, 0.35)', background: 'rgba(5, 150, 105, 0.06)' } },
          h('div', { className: 'ab-title' },
            h(Icon, { name: 'shield', size: 15, style: { color: '#10b981' } }),
            '谷歌官方合规模式',
            h('span', { className: 'ab-badge ab-badge-ok' }, '不触碰账号令牌'),
          ),
          h('div', { className: 'ab-sub' },
            '本插件只调用您电脑上谷歌官方原装的 agy 命令行工具，不提取、不转发任何账号凭据，也不做第三方中转。执行模型直接沿用 DSH 对话框里的模型选择。',
          ),
        ),

        // 极简核心配置（单一决策模型）
        h('div', { className: 'ab-card ab-col', style: { gap: '10px' } },
          h('div', { className: 'ab-row' },
            h('div', { className: 'ab-title' }, h(Icon, { name: 'spark', size: 14 }), '决策大脑设置（极简单模型）'),
            savedTip ? h('span', { className: 'ab-badge ab-badge-ok' }, savedTip) : null,
          ),
          h('div', { className: 'ab-row', style: { gap: '10px', flexWrap: 'wrap' } },
            h('label', { className: 'ab-label', style: { flex: '2 1 220px' } },
              '决策模型（从本机 agy 实时获取）',
              h('select', {
                className: 'ab-select',
                value: g.model || '',
                onChange: e => doSave({ model: e.target.value }),
              },
                h('option', { value: '' }, '跟随 agy 默认模型'),
                ...models.map(m => h('option', { key: m.id, value: m.id }, `${m.label} (${m.id})`)),
                (g.model && !models.some(m => m.id === g.model))
                  ? h('option', { value: g.model }, `${g.model}（当前配置）`)
                  : null,
              ),
            ),
            h('label', { className: 'ab-label', style: { flex: '1 1 140px' } },
              '思考深度',
              h('select', {
                className: 'ab-select',
                value: g.effort || '',
                onChange: e => doSave({ effort: e.target.value }),
              }, ...EFFORT_OPTIONS.map(o => h('option', { key: o.value, value: o.value }, o.label))),
            ),
          ),
          h('div', { className: 'ab-divider' }),
          h('label', { className: 'ab-switch' },
            h('input', {
              type: 'checkbox',
              checked: g.enabledByDefault !== false,
              onChange: e => doSave({ enabledByDefault: e.target.checked }),
            }),
            h('span', null, '新建对话默认自动开启反重力决策大脑（平时可在对话顶部随时关闭）'),
          ),
          h('label', { className: 'ab-switch' },
            h('input', {
              type: 'checkbox',
              checked: g.directPlan !== false,
              onChange: e => doSave({ directPlan: e.target.checked }),
            }),
            h('span', null, '发消息直达 agy 规划编排（自动遵守 DSH 指令、安全调用 DSH 只读工具，编排完交由 DSH 所选模型执行）'),
          ),
          h('label', { className: 'ab-switch' },
            h('input', {
              type: 'checkbox',
              checked: g.allowPlanDshWrite === true,
              onChange: e => doSave({ allowPlanDshWrite: e.target.checked }),
            }),
            h('span', null, '【安全开关·默认关】允许 agy 在规划阶段调用 DSH 的写入 / 命令类敏感工具'),
          ),
          h('label', { className: 'ab-switch' },
            h('input', {
              type: 'checkbox',
              checked: g.allowBrainExecute !== false,
              onChange: e => doSave({ allowBrainExecute: e.target.checked }),
            }),
            h('span', null, '允许「临时请大脑出手」直接改文件 / 跑命令（自带防冲突锁，防止两个模型互相覆盖）'),
          ),
          h('label', { className: 'ab-switch' },
            h('input', {
              type: 'checkbox',
              checked: g.requireReview !== false,
              onChange: e => doSave({ requireReview: e.target.checked }),
            }),
            h('span', null, '改动文件后要求通过大脑验收才能收尾（随时可点「一键放行」）'),
          ),
          h('details', null,
            h('summary', { className: 'ab-sub', style: { cursor: 'pointer', fontWeight: 500 } }, '高级选项（代理地址 / 自定义路径 / 复审上限）'),
            h('div', { className: 'ab-col', style: { marginTop: '8px', gap: '8px' } },
              h('label', { className: 'ab-label' },
                '可选：仅传给 agy 的代理地址（留空则走系统环境）',
                h('input', {
                  className: 'ab-input',
                  placeholder: '例如 http://127.0.0.1:7890',
                  value: proxyDraft,
                  onChange: e => setProxyDraft(e.target.value),
                }),
              ),
              h('label', { className: 'ab-label' },
                '可选：本机官方 agy 可执行文件路径（留空自动查找）',
                h('input', {
                  className: 'ab-input',
                  placeholder: '默认 ~/.local/bin/agy',
                  value: cmdDraft,
                  onChange: e => setCmdDraft(e.target.value),
                }),
              ),
              h('label', { className: 'ab-label', style: { maxWidth: '180px' } },
                '最大自动复审轮次（1-10）',
                h('input', {
                  className: 'ab-input',
                  type: 'number',
                  min: 1,
                  max: 10,
                  value: roundsDraft,
                  onChange: e => setRoundsDraft(e.target.value),
                }),
              ),
              h('button', {
                className: 'ab-btn ab-btn-primary',
                style: { alignSelf: 'flex-start' },
                onClick: () => doSave({ proxy: proxyDraft, agyCommand: cmdDraft, maxReviewRounds: Number(roundsDraft) || 3 }),
              }, '保存高级选项'),
            ),
          ),
        ),

        // 本机 agy 状态与剩余额度
        h('div', { className: 'ab-card ab-col' },
          h('div', { className: 'ab-row' },
            h('div', { className: 'ab-title' }, '本机 agy 环境与剩余额度'),
            h('div', { style: { display: 'flex', gap: '6px' } },
              h('button', { className: 'ab-btn', onClick: () => sharedBrainStore?.openRightSidebar() }, '打开右侧实时面板'),
              h('button', { className: 'ab-btn', disabled: probing, onClick: doProbe },
                h(Icon, { name: 'refresh', size: 12 }), probing ? '检测中…' : '重新检测（零额度）',
              ),
            ),
          ),
          h('div', { className: 'ab-sub' },
            health.installed
              ? `已安装 agy ${health.version || ''}（${health.binary || ''}） · ${health.loggedIn ? `已登录（${models.length} 个模型可用）` : '未检测到登录态'}`
              : (health.error || '正在检测…'),
          ),
          usage.length > 0
            ? h('div', { className: 'ab-col', style: { gap: '4px' } },
                ...usage.map((u, i) => h('div', { key: i, className: 'ab-row ab-step-item' },
                  h('span', null, `${u.group} · ${u.metric}`),
                  h('span', { className: 'ab-badge ab-badge-ok' }, `剩余 ${u.remaining}`),
                )),
              )
            : null,
        ),

        // GitHub 一键更新卡片
        h('div', { className: 'ab-card ab-col' },
          h('div', { className: 'ab-row' },
            h('div', { className: 'ab-title' },
              h(Icon, { name: 'download', size: 14 }),
              '版本与 GitHub 一键更新',
              h('span', { className: 'ab-badge ab-badge-blue' }, `v${snap?.version || '0.1.0'}`),
            ),
            h('div', { style: { display: 'flex', gap: '6px' } },
              h('button', {
                className: 'ab-btn',
                disabled: storeState.updating,
                onClick: () => sharedBrainStore?.checkUpdates(),
              }, h(Icon, { name: 'refresh', size: 12 }), '检查更新'),
              upd?.hasUpdate
                ? h('button', {
                    className: 'ab-btn ab-btn-primary',
                    disabled: storeState.updating,
                    onClick: () => sharedBrainStore?.doApplyUpdate(),
                  }, h(Icon, { name: 'download', size: 12 }), `一键更新到 v${upd.latestVersion}`)
                : null,
            ),
          ),
          h('div', { className: 'ab-sub' }, `更新源：https://github.com/${snap?.repo || 'flashp0int-hub/dsh-agy-brain'}（公开仓库，免配令牌，自动备份可回滚）`),
          storeState.updateMsg ? h('div', { className: 'ab-sub', style: { color: '#3b82f6' } }, storeState.updateMsg) : null,
          upd?.notes ? h('div', { className: 'ab-step-item ab-sub' }, upd.notes) : null,
        ),
      )
    }

    // --- quick-pill.js ---
    /**
     * 对话顶部 / 首页轻量胶囊开关与快捷弹窗。
     */
    function QuickPill(props) {
      const sid = props.sessionId || ''
      const storeState = useBrainStore(sid)
      const snap = storeState.status
      const [open, setOpen] = React.useState(false)
      const [pos, setPos] = React.useState({ top: 48, left: 200 })
      const btnRef = React.useRef(null)

      const isActive = snap ? (snap.session?.active !== false) : true
      const allowExec = snap ? (snap.session?.allowExecute !== false) : true
      const isRunning = Boolean(snap?.trace?.activeCallId)

      const togglePopover = () => {
        if (!open && btnRef.current) {
          const r = btnRef.current.getBoundingClientRect()
          const left = Math.max(12, Math.min(window.innerWidth - 306, r.left))
          const top = Math.min(window.innerHeight - 240, r.bottom + 6)
          setPos({ top, left })
        }
        setOpen(v => !v)
      }

      return h('span', { className: 'ab-root ab-pill-wrap' },
        h('button', {
          ref: btnRef,
          type: 'button',
          className: `ab-pill ${isRunning ? 'ab-pill-live' : (isActive ? 'ab-pill-on' : '')}`,
          onClick: togglePopover,
          title: '反重力决策大脑快捷控制',
        },
          isRunning
            ? h('span', { className: 'ab-dot ab-dot-pulse' })
            : h(Icon, { name: 'spark', size: 12 }),
          isRunning ? '大脑思考中' : (isActive ? '大脑: 开' : '大脑: 关'),
        ),
        open
          ? h('div', {
              className: 'ab-popover ab-col',
              style: { top: `${pos.top}px`, left: `${pos.left}px` },
            },
              h('div', { className: 'ab-row' },
                h('div', { className: 'ab-title', style: { fontSize: '12.5px' } }, '反重力决策大脑'),
                h('button', {
                  className: 'ab-btn',
                  style: { padding: '2px 5px' },
                  onClick: () => setOpen(false),
                }, h(Icon, { name: 'close', size: 12 })),
              ),
              h('div', { className: 'ab-sub' }, `当前决策模型：${snap?.global?.model || '跟随 agy 默认'}`),
              h('div', { className: 'ab-row' },
                h('span', null, '本对话启用决策大脑'),
                h('button', {
                  className: `ab-btn ${isActive ? 'ab-btn-primary' : ''}`,
                  onClick: () => sharedBrainStore?.saveConfig({ scope: 'session', sessionId: sid, active: !isActive }),
                }, isActive ? '已开启（点此关闭）' : '已关闭（点此开启）'),
              ),
              h('div', { className: 'ab-row' },
                h('span', null, '发消息直达 agy 编排'),
                h('button', {
                  className: `ab-btn ${(snap?.session?.directPlan !== false) ? 'ab-btn-primary' : ''}`,
                  onClick: () => sharedBrainStore?.saveConfig({ scope: 'session', sessionId: sid, directPlan: !(snap?.session?.directPlan !== false) }),
                }, (snap?.session?.directPlan !== false) ? '直达开启' : '按需调用'),
              ),
              h('div', { className: 'ab-row' },
                h('span', null, '允许大脑临时出手'),
                h('button', {
                  className: `ab-btn ${allowExec ? 'ab-btn-ok' : ''}`,
                  onClick: () => sharedBrainStore?.saveConfig({ scope: 'session', sessionId: sid, allowExecute: !allowExec }),
                }, allowExec ? '允许' : '禁止'),
              ),
              h('div', { className: 'ab-divider' }),
              h('div', { className: 'ab-row', style: { gap: '6px' } },
                h('button', {
                  className: 'ab-btn',
                  style: { flex: 1 },
                  onClick: () => { setOpen(false); sharedBrainStore?.openRightSidebar() },
                }, '打开实时面板'),
                isRunning
                  ? h('button', {
                      className: 'ab-btn ab-btn-danger',
                      onClick: () => sharedBrainStore?.runAction('abort', sid),
                    }, '中止')
                  : h('button', {
                      className: 'ab-btn',
                      onClick: () => sharedBrainStore?.checkUpdates(),
                    }, '检查更新'),
              ),
              storeState.updateMsg ? h('div', { className: 'ab-sub', style: { color: '#3b82f6' } }, storeState.updateMsg) : null,
            )
          : null,
      )
    }

    // --- entry.js ---
    /**
     * 客户端总入口：所有槽位注册均包裹容错隔离，避免未来 DSH 升级变动导致宿主崩溃。
     */
    const clientModule = {
      name: PKG_ID,
      inject: ['slots'],

      apply(ctx) {
        sharedBrainStore = createBrainStore(ctx)
        sharedBrainStore.startPolling()
        void sharedBrainStore.load('')
        ctx.effect(() => () => sharedBrainStore?.dispose(), 'dsh-agy-brain:store')

        // 注入样式
        try {
          ctx.effect(() => {
            const style = document.createElement('style')
            style.setAttribute('data-dsh-agy-brain', '')
            style.textContent = BRAIN_CSS
            document.head.appendChild(style)
            return () => style.remove()
          }, 'dsh-agy-brain:style')
        } catch {}

        const trySlot = (slotName, fn) => {
          try {
            if (ctx.slots && typeof ctx.slots.inject === 'function') {
              ctx.slots.inject(slotName, fn)
            }
          } catch {}
        }

        // 1. 插件设置页卡片（极简单一模型 + 本机 agy 状态 + 一键更新）
        trySlot('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: PKG_ID,
        }, () => wrapSafe('设置页', h(SettingsCard))))

        // 2. 首页与对话标题栏快捷开关胶囊
        trySlot('conversation.hero.options', () => ctx.slots.register({
          name: 'conversation.hero.options',
          id: 'agy-brain-hero-pill',
          order: 12,
          inject: sessionId => ({ sessionId }),
        }, props => wrapSafe('首页开关', h(QuickPill, { sessionId: props?.sessionId }))))

        trySlot('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'agy-brain-header-pill',
          order: -12,
          inject: sessionId => ({ sessionId }),
        }, props => wrapSafe('标题栏开关', h(QuickPill, { sessionId: props?.sessionId }))))

        // 2.5 主对话流内嵌实时编排进度条（无需打开右侧栏也能在对话流看到直达编排状态）
        trySlot('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'agy-brain-live-dock',
          order: 5,
          inject: sessionId => ({ sessionId }),
        }, props => wrapSafe('主对话实时进度条', h(LiveDockBanner, { sessionId: props?.sessionId }))))

        // 3. 主对话折叠留档卡片（双保险：即使未来右侧栏改版，主对话仍可查看完整思考与输出）
        for (const toolName of ['agy_decide', 'agy_review', 'agy_execute']) {
          trySlot('tool.call.toolview', () => ctx.slots.register({
            name: 'tool.call.toolview',
            key: toolName,
            inject: sessionId => ({ sessionId }),
          }, props => wrapSafe('对话留档卡片', h(BrainToolCard, {
            toolName,
            block: props?.block,
            sessionId: props?.sessionId,
          }))))
        }

        // 4. 右侧栏实时直播面板（软依赖 + 重试，缺失自动降级）
        ctx.effect(() => {
          let disposed = false
          let timer = null
          let retries = 0
          const disposers = []

          const installTab = () => {
            if (disposed) return
            let tabs
            try { tabs = ctx.get?.('sidebarRightTabs') } catch {}
            if (!tabs || typeof tabs.register !== 'function') {
              if (retries >= TAB_MAX_RETRIES) return
              retries += 1
              timer = setTimeout(installTab, TAB_RETRY_MS)
              return
            }
            try {
              const dTab = tabs.register({
                id: TAB_ID,
                kind: TAB_KIND,
                title: () => '反重力大脑',
              })
              if (typeof dTab === 'function') disposers.push(dTab)
              trySlot('sidebar.right.pane.tab', () => {
                const dBody = ctx.slots.register({
                  name: 'sidebar.right.pane.tab',
                  key: TAB_ID,
                  inject: sessionId => ({ sessionId }),
                }, props => wrapSafe('实时面板', h(LivePanel, { sessionId: props?.sessionId })))
                if (typeof dBody === 'function') disposers.push(dBody)
                return dBody
              })
              trySlot('sidebar.right.pane.tab.title', () => {
                const dTitle = ctx.slots.register({
                  name: 'sidebar.right.pane.tab.title',
                  key: TAB_ID,
                }, () => h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
                  h(Icon, { name: 'spark', size: 12 }),
                  '反重力大脑',
                ))
                if (typeof dTitle === 'function') disposers.push(dTitle)
                return dTitle
              })
            } catch {}
          }
          installTab()
          return () => {
            disposed = true
            if (timer) clearTimeout(timer)
            for (const d of disposers) { try { d() } catch {} }
          }
        }, 'dsh-agy-brain:sidebar-tab')

        // 5. `/brain` 斜杠命令（软依赖，缺失自动降级）
        try {
          if (typeof ctx.inject === 'function') {
            ctx.inject(['commandUi'], (scope) => {
              const commandUi = scope.get?.('commandUi')
              if (!commandUi || typeof commandUi.register !== 'function') return
              try {
                scope.effect(() => commandUi.register({
                  name: 'brain',
                  label: () => '反重力大脑',
                  description: () => '开关本对话决策大脑、打开实时思考面板、允许临时出手或检查更新',
                  available: () => true,
                  ui: {
                    kind: 'popupSelect',
                    options: async (session) => {
                      const sid = session?.sessionId || ''
                      const snap = await fetchStatus(sid).catch(() => null)
                      const active = snap?.session?.active !== false
                      const allowExec = snap?.session?.allowExecute !== false
                      return [
                        { id: 'toggle', label: active ? '关闭本对话决策大脑' : '开启本对话决策大脑' },
                        { id: 'panel', label: '打开右侧实时思考面板' },
                        { id: 'exec', label: allowExec ? '禁止大脑临时出手' : '允许大脑临时出手' },
                        { id: 'accept', label: '一键放行当前验收' },
                        { id: 'abort', label: '紧急中止当前运行' },
                        { id: 'reset', label: '重置本对话大脑记忆' },
                        { id: 'update', label: '检查 GitHub 新版本' },
                      ]
                    },
                    onSelect: async (opt, session) => {
                      const sid = session?.sessionId || ''
                      if (opt.id === 'toggle') {
                        const snap = await fetchStatus(sid).catch(() => null)
                        await sharedBrainStore?.saveConfig({ scope: 'session', sessionId: sid, active: !(snap?.session?.active !== false) })
                      } else if (opt.id === 'panel') {
                        sharedBrainStore?.openRightSidebar()
                      } else if (opt.id === 'exec') {
                        const snap = await fetchStatus(sid).catch(() => null)
                        await sharedBrainStore?.saveConfig({ scope: 'session', sessionId: sid, allowExecute: !(snap?.session?.allowExecute !== false) })
                      } else if (opt.id === 'accept') {
                        await sharedBrainStore?.runAction('accept', sid)
                      } else if (opt.id === 'abort') {
                        await sharedBrainStore?.runAction('abort', sid)
                      } else if (opt.id === 'reset') {
                        await sharedBrainStore?.runAction('reset-memory', sid)
                      } else if (opt.id === 'update') {
                        await sharedBrainStore?.checkUpdates()
                        sharedBrainStore?.openRightSidebar()
                      }
                    },
                  },
                }), 'dsh-agy-brain:slash-command')
              } catch {}
            })
          }
        } catch {}
      },
    }

    return clientModule
  },
})
