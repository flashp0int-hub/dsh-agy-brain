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
