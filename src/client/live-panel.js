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
