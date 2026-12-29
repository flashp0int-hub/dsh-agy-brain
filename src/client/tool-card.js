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
