/*
 * 反重力决策大脑 — 配置行运行时（零外部依赖，可被 node:test 直接导入验证）。
 */
import { probeAgyHealth } from './agy-runner.js'
import { createBrainHttpHandler, detectHostCompat } from './http-routes.js'
import {
  AGY_EFFORTS,
  CONFIG_ENTRY_ID,
  GITHUB_REPO,
  PACKAGE_NAME,
  ROUTE_PREFIX,
  RUNTIME_SERVICE,
  createWorkspaceLock,
  logWarn,
  safeEffect,
  safeGet,
} from './shared.js'
import { createStateStore } from './state-store.js'
import { createTraceHub } from './trace-hub.js'
import { applyUpdate, checkForUpdates, readCurrentVersion } from './updater.js'

export function readGlobal(cfg) {
  return {
    model: String(cfg?.model ?? '').trim(),
    effort: String(cfg?.effort ?? '').trim(),
    enabledByDefault: cfg?.enabledByDefault !== false,
    directPlan: cfg?.directPlan !== false,
    allowPlanDshWrite: cfg?.allowPlanDshWrite === true,
    allowBrainExecute: cfg?.allowBrainExecute !== false,
    requireReview: cfg?.requireReview !== false,
    maxReviewRounds: Math.max(1, Math.min(10, Number(cfg?.maxReviewRounds ?? 3) || 3)),
    proxy: String(cfg?.proxy ?? '').trim(),
    agyCommand: String(cfg?.agyCommand ?? '').trim(),
  }
}

export function mountConfigRuntime(ctx, config = {}) {
  const store = createStateStore()
  const traceHub = createTraceHub()
  const workspaceLock = createWorkspaceLock()
  const currentConfig = { ...readGlobal(config) }
  const activationListeners = new Set()
  const runtimeControls = {
    acceptGate: null,
    resetRounds: null,
    resetMemory: null,
  }
  const compatNotes = []
  let cachedHealth = {
    installed: false,
    binary: '',
    version: '',
    loggedIn: false,
    models: [],
    usage: [],
    error: '正在检测本机 agy 环境…',
    checkedAt: '',
  }
  let healthPromise = null
  let lastProbeMs = 0

  function syncFromLiveConfig() {
    const fresh = readGlobal(config)
    for (const key of Object.keys(fresh)) {
      if (config && Object.hasOwn(config, key)) currentConfig[key] = fresh[key]
    }
    return { ...currentConfig }
  }

  function resolveSessionEffective(sessionId) {
    const g = syncFromLiveConfig()
    const s = sessionId ? store.getSession(sessionId) : {}
    const active = typeof s.enabled === 'boolean' ? s.enabled : g.enabledByDefault
    const activeSource = typeof s.enabled === 'boolean' ? 'session' : 'default'
    const allowExecute = typeof s.allowExecute === 'boolean' ? s.allowExecute : g.allowBrainExecute
    return {
      active,
      activeSource,
      directPlan: typeof s.directPlan === 'boolean' ? s.directPlan : g.directPlan,
      allowPlanDshWrite: g.allowPlanDshWrite,
      allowExecute,
      allowExecuteSource: typeof s.allowExecute === 'boolean' ? 'session' : 'default',
      model: g.model,
      effort: g.effort,
      requireReview: g.requireReview,
      maxReviewRounds: g.maxReviewRounds,
      proxy: g.proxy,
      agyCommand: g.agyCommand,
      agyConversationId: s.agyConversationId || '',
      agyTurns: Number(s.agyTurns ?? 0) || 0,
    }
  }

  async function probeHealth(force = false) {
    if (!force && healthPromise) return healthPromise
    if (!force && cachedHealth.checkedAt && Date.now() - lastProbeMs < 30_000) return cachedHealth
    const g = syncFromLiveConfig()
    healthPromise = probeAgyHealth({ overrideCmd: g.agyCommand, proxyUrl: g.proxy })
      .then((res) => {
        cachedHealth = res
        lastProbeMs = Date.now()
        return res
      })
      .finally(() => {
        healthPromise = null
      })
    return healthPromise
  }

  function notifyActivation(sessionId) {
    for (const fn of [...activationListeners]) {
      try { fn(sessionId) } catch {}
    }
  }

  async function persistGlobalPatch(patch) {
    Object.assign(currentConfig, patch)
    if (config && typeof config === 'object') {
      try { Object.assign(config, patch) } catch {}
    }
    try {
      const settingsSvc = safeGet(ctx, 'settings')
      if (settingsSvc && typeof settingsSvc.update === 'function' && typeof settingsSvc.describe === 'function' && settingsSvc.writable === true) {
        const row = settingsSvc.describe().find(c => c?.ns === CONFIG_ENTRY_ID)
        if (row) {
          await settingsSvc.update(CONFIG_ENTRY_ID, patch, row.revision)
        }
      }
    } catch (err) {
      logWarn(ctx, '写入 DSH 全局配置时降级为当前运行态生效', err)
    }
    notifyActivation(undefined)
  }

  async function updateConfig(body = {}, sessionId = '') {
    const scope = body.scope === 'session' && sessionId ? 'session' : 'global'
    if (scope === 'session') {
      const patch = {}
      if (typeof body.active === 'boolean') patch.enabled = body.active
      if (typeof body.directPlan === 'boolean') patch.directPlan = body.directPlan
      if (typeof body.allowExecute === 'boolean') patch.allowExecute = body.allowExecute
      if (body.resetSessionOverrides === true) {
        patch.enabled = undefined
        patch.directPlan = undefined
        patch.allowExecute = undefined
      }
      store.patchSession(sessionId, patch)
      notifyActivation(sessionId)
      return
    }
    const patch = {}
    if (typeof body.model === 'string') patch.model = body.model.trim()
    if (typeof body.effort === 'string') {
      const e = body.effort.trim().toLowerCase()
      if (e === '' || AGY_EFFORTS.includes(e)) patch.effort = e
    }
    if (typeof body.enabledByDefault === 'boolean') patch.enabledByDefault = body.enabledByDefault
    if (typeof body.directPlan === 'boolean') patch.directPlan = body.directPlan
    if (typeof body.allowPlanDshWrite === 'boolean') patch.allowPlanDshWrite = body.allowPlanDshWrite
    if (typeof body.allowBrainExecute === 'boolean') patch.allowBrainExecute = body.allowBrainExecute
    if (typeof body.requireReview === 'boolean') patch.requireReview = body.requireReview
    if (body.maxReviewRounds !== undefined) {
      const n = Math.round(Number(body.maxReviewRounds))
      if (Number.isFinite(n) && n >= 1 && n <= 10) patch.maxReviewRounds = n
    }
    if (typeof body.proxy === 'string') patch.proxy = body.proxy.trim()
    if (typeof body.agyCommand === 'string') patch.agyCommand = body.agyCommand.trim()
    if (Object.keys(patch).length > 0) await persistGlobalPatch(patch)
    if (typeof patch.proxy === 'string' || typeof patch.agyCommand === 'string') {
      void probeHealth(true)
    }
  }

  async function performAction(action, sessionId) {
    if (action === 'abort') {
      const hit = traceHub.abortActive(sessionId)
      return { aborted: hit }
    }
    if (action === 'accept') {
      if (typeof runtimeControls.acceptGate === 'function') {
        return runtimeControls.acceptGate(sessionId)
      }
      const prev = store.getGate(sessionId) ?? { dirtyCwds: [], rounds: 0, findings: [] }
      store.setGate(sessionId, { ...prev, accepted: true, stalled: false, dirtyCwds: [], unresolved: [] })
      return { accepted: true }
    }
    if (action === 'reset-rounds') {
      if (typeof runtimeControls.resetRounds === 'function') {
        return runtimeControls.resetRounds(sessionId)
      }
      const prev = store.getGate(sessionId)
      if (prev) store.setGate(sessionId, { ...prev, rounds: 0, stalled: false })
      return { reset: true }
    }
    if (action === 'reset-memory') {
      store.clearSessionMemory(sessionId)
      if (typeof runtimeControls.resetMemory === 'function') runtimeControls.resetMemory(sessionId)
      return { reset: true }
    }
    throw new Error(`不支持的操作：${action}`)
  }

  async function doCheckUpdates() {
    const info = await checkForUpdates({ currentVersion: readCurrentVersion() })
    store.setUpdateCheck(info)
    return info
  }

  const sharedService = {
    store,
    traceHub,
    workspaceLock,
    getGlobalConfig: () => syncFromLiveConfig(),
    resolveSessionEffective,
    getHealth: () => cachedHealth,
    probeHealth,
    updateConfig,
    performAction,
    runtimeControls,
    addCompatNote: (note) => {
      if (note && !compatNotes.includes(note)) compatNotes.push(note)
    },
    onActivationChange(fn) {
      activationListeners.add(fn)
      return () => activationListeners.delete(fn)
    },
    notifyActivation,
  }

  if (typeof ctx.provide === 'function') {
    ctx.provide(RUNTIME_SERVICE, sharedService, true)
  }

  const bridge = {
    getStatus(sessionId) {
      const global = syncFromLiveConfig()
      const eff = resolveSessionEffective(sessionId)
      const gate = sessionId ? (store.getGate(sessionId) ?? null) : null
      const trace = traceHub.snapshot(sessionId)
      return {
        ok: true,
        packageName: PACKAGE_NAME,
        version: readCurrentVersion(),
        repo: GITHUB_REPO,
        routePrefix: ROUTE_PREFIX,
        global,
        session: {
          sessionId: sessionId || '',
          ...eff,
        },
        health: cachedHealth,
        gate,
        locks: workspaceLock.status(),
        trace,
        update: store.getUpdateCheck(),
        compat: {
          services: detectHostCompat(ctx),
          notes: compatNotes,
        },
      }
    },
    getSnapshot: (sessionId) => traceHub.snapshot(sessionId),
    subscribeTrace: (sessionId, fn) => traceHub.subscribe(sessionId, fn),
    updateConfig,
    probeHealth,
    performAction,
    checkUpdates: doCheckUpdates,
    applyUpdate: () => applyUpdate(),
  }

  const mountWebRoutes = (webCtx) => {
    const webServer = safeGet(webCtx, 'webServer')
    if (!webServer || typeof webServer.register !== 'function') return
    const { route } = createBrainHttpHandler({ ctx: webCtx, bridge })
    safeEffect(webCtx, () => webServer.register(route), 'HTTP/SSE 路由')
  }

  if (typeof ctx.inject === 'function') {
    safeEffect(ctx, () => {
      ctx.inject(['webServer'], mountWebRoutes)
      return () => {}
    }, '注入 webServer')
  } else {
    mountWebRoutes(ctx)
  }

  const startupTimer = setTimeout(() => { void probeHealth(false) }, 600)
  startupTimer.unref?.()
  safeEffect(ctx, () => () => {
    clearTimeout(startupTimer)
    store.flushNow()
  }, '清理定时器与状态落盘')

  return { sharedService, bridge }
}
