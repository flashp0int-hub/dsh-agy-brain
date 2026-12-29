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
