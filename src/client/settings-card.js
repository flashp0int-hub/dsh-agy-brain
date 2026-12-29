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
