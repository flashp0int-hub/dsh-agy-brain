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
