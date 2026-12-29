/*
 * 反重力决策大脑 v0.2.0 — 运行时入口（agy-brain-runtime）。
 *
 * 核心工作流：
 * 1. 用户发消息 → 第一棒直接拦截 `agent/pre-step` → 启动官方 `agy acp` 规划编排；
 * 2. 自动收集 DSH 系统指令约束（systemPrompt + DSH.md/AGENTS.md，脱敏后）注入 agy；
 * 3. 启动短生命周期、仅绑 127.0.0.1 + 一次性强随机密钥的本地 MCP 桥接器，让 agy 安全调用 DSH 工具
 *    （默认仅放行只读工具；敏感写入/命令类工具默认拦截，需用户显式开启）；
 * 4. 实时流式推送到主对话流实时条 + 右侧面板，并把编排方案直接插入主对话流交给 DSH 自选模型执行；
 * 5. 执行完由 agy 做只读验收把关；保留 agy_decide / agy_review / agy_execute 工具供深度协作与卡壳出手。
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { runAgyAcpCall } from './acp-runner.js'
import { runAgyCall } from './agy-runner.js'
import { redactSecrets, startDshMcpBridge } from './mcp-bridge.js'
import { REVIEW_JSON_SCHEMA, formatReviewReport, parseReviewOutput } from './review-schema.js'
import {
  BRAIN_TOOLS,
  FILE_MUTATING_TOOLS,
  MUTATING_TOOLS,
  RUNTIME_SERVICE,
  SHELL_TOOLS,
  canonicalPath,
  findRepoRootSync,
  logWarn,
  safeEffect,
  safeGet,
} from './shared.js'
import { collectWorkspaceChanges, getGitHead, workspaceFingerprint } from './workspace-git.js'

export const name = 'agy-brain-runtime'
export const inject = ['tools', RUNTIME_SERVICE]

function objectSchema(properties, required = []) {
  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  }
}

function textContent(str) {
  return [{ type: 'text', text: String(str ?? '') }]
}

/** 从工具或事件上下文安全解析 root 会话 ID */
function resolveRootId(ctx, agent) {
  if (!agent) return undefined
  const subagents = safeGet(ctx, 'subagents')
  if (subagents && typeof subagents.rootOf === 'function') {
    try {
      const root = subagents.rootOf(agent)
      const id = root?.session?.header?.id ?? root?.session?.id
      if (id) return id
    } catch {}
  }
  const sessions = safeGet(ctx, 'sessions')
  let header = agent.session?.header
  const seen = new Set()
  while (header?.parentSession && !seen.has(header.parentSession)) {
    seen.add(header.id)
    const parent = sessions?.get?.(header.parentSession)
    if (!parent) return header.parentSession
    header = parent.header
  }
  return header?.id ?? agent.session?.id
}

function resolveWorkspaceDir(args, agent) {
  const explicit = args?.cwd ?? args?.workdir
  if (typeof explicit === 'string' && explicit.trim().length > 0) return canonicalPath(explicit)
  const fromSession = agent?.session?.header?.cwd ?? agent?.session?.cwd ?? agent?.cwd
  if (typeof fromSession === 'string' && fromSession.trim().length > 0) return canonicalPath(fromSession)
  return canonicalPath(process.cwd())
}

/** 从消息对象提取纯文本 */
function extractMessageText(msg) {
  if (!msg) return ''
  if (typeof msg.content === 'string') return msg.content.trim()
  if (Array.isArray(msg.content)) {
    return msg.content
      .filter(b => b && b.type === 'text' && typeof b.text === 'string')
      .map(b => b.text)
      .join('\n')
      .trim()
  }
  return ''
}

/** 判断一条消息是否为用户刚发出的真实新要求（排除插件内部提醒与工具结果） */
export function isDirectUserMessage(msg) {
  if (!msg || msg.role !== 'user') return false
  const srcKind = String(msg.source?.kind ?? '')
  if (srcKind.startsWith('plugin:')) return false
  if (srcKind === 'system' || srcKind === 'runtime-context' || srcKind === 'tool') return false
  return extractMessageText(msg).length > 0
}

/** 收集 DSH 的真实指令约束（systemPrompt + DSH.md + AGENTS.md），先脱敏再注入给 agy */
export async function collectDshInstructions(ctx, agent, cwd, signal) {
  const chunks = []
  try {
    const sp = safeGet(ctx, 'systemPrompt')
    if (sp && typeof sp.assemble === 'function') {
      const assembled = await sp.assemble({
        session: agent?.session,
        scope: agent,
        signal,
      })
      for (const sec of Array.isArray(assembled?.sections) ? assembled.sections : []) {
        if (!sec || sec.name === 'agy-brain-guidance') continue
        const txt = String(sec.text ?? '').trim()
        if (txt) chunks.push(`[DSH规则:${sec.name || 'section'}]\n${txt.slice(0, 2200)}`)
      }
      for (const c of Array.isArray(assembled?.contexts) ? assembled.contexts : []) {
        if (!c || c.name === 'agy-brain-guidance') continue
        const txt = String(c.text ?? '').trim()
        if (txt) chunks.push(`[DSH上下文:${c.name || 'context'}]\n${txt.slice(0, 1500)}`)
      }
    }
  } catch {}

  const candidateFiles = [
    join(homedir(), '.dsh', 'DSH.md'),
    cwd ? join(cwd, 'DSH.md') : '',
    cwd ? join(cwd, 'AGENTS.md') : '',
  ].filter(Boolean)
  const seen = new Set()
  for (const file of candidateFiles) {
    if (seen.has(file) || !existsSync(file)) continue
    seen.add(file)
    try {
      const raw = readFileSync(file, 'utf8').trim()
      if (raw) chunks.push(`[规则文件:${file.split('/').pop()}]\n${raw.slice(0, 2400)}`)
    } catch {}
  }

  return redactSecrets(chunks.join('\n\n')).slice(0, 10_000)
}

function buildCompactTrace(traceHub, sessionId, callId, extra = {}) {
  const snap = traceHub.getCallSnapshot(sessionId, callId)
  return {
    callId,
    kind: snap?.kind ?? extra.kind ?? 'decide',
    model: snap?.model ?? extra.model ?? '',
    effort: snap?.effort ?? extra.effort ?? '',
    durationMs: snap?.durationMs ?? 0,
    usage: snap?.usage ?? {},
    thinkingText: (snap?.thinkingText ?? '').slice(-4000),
    tools: (snap?.events ?? [])
      .filter(e => e.kind === 'tool' && e.state === 'DONE')
      .slice(-24)
      .map(e => ({ name: e.toolName, summary: e.summary || '', durationSeconds: e.durationSeconds })),
    stderr: (snap?.stderrText ?? '').slice(-1500),
  }
}

export function buildGuidanceText(allowExecute, directPlan = true) {
  const lines = [
    '【反重力决策大脑已启用】本会话由本机官方谷歌 `agy` 负责规划编排与质量验收，你（用户自选的 DSH 执行模型）负责按方案落地执行。',
  ]
  if (directPlan) {
    lines.push('1. 当用户消息后面附带了「反重力大脑 · 规划编排方案」时，直接严格按该方案用你的工具逐项执行与验证，无需重复再调用 `agy_decide`（除非遇到方案未覆盖的新分支问题）。')
  } else {
    lines.push('1. 遇到实质任务先调用 `agy_decide` 请大脑出方案，再由你动手执行。')
  }
  lines.push('2. 执行修改并自测完成后，汇报前必须调用 `agy_review` 让大脑验收（附上真实测试/检查输出）。若有致命/严重问题，修复后复审。')
  if (allowExecute) {
    lines.push('3. 若你尝试后确实卡壳，或用户要求大脑亲自出手，可调用 `agy_execute` 委托大脑处理单个难点（自带防冲突锁）。')
  } else {
    lines.push('3. 「允许大脑临时出手」已关闭，所有修改与命令请由你亲自执行。')
  }
  return lines.join('\n')
}

export function apply(ctx, config = {}) {
  const state = safeGet(ctx, RUNTIME_SERVICE)
  if (!state) {
    logWarn(ctx, '未获取到共享状态服务 agyBrainState，运行时已跳过挂载')
    return
  }
  const { store, traceHub, workspaceLock, resolveSessionEffective, runtimeControls } = state
  const reuseConversations = config.reuseConversations !== false
  const maxConversationTurns = Math.max(2, Number(config.maxConversationTurns ?? 12) || 12)
  const printTimeoutMs = Math.max(30_000, Number(config.printTimeoutMs ?? 300_000) || 300_000)

  const dirEpochs = new Map()
  const nudgedTurns = new Map()
  const trackedAgents = new Map()
  const restrictions = new Map()
  const plannedTurnFingerprints = new Set()

  const epochKey = (rootId, dirKey) => `${rootId}::${dirKey}`
  const getEpoch = (rootId, dirKey) => dirEpochs.get(epochKey(rootId, dirKey)) ?? 0
  const bumpEpoch = (rootId, dirKey) => {
    const k = epochKey(rootId, dirKey)
    const next = (dirEpochs.get(k) ?? 0) + 1
    dirEpochs.set(k, next)
    return next
  }

  function getGate(rootId) {
    const saved = store.getGate(rootId)
    if (saved && typeof saved === 'object') {
      return {
        dirtyCwds: Array.isArray(saved.dirtyCwds) ? [...saved.dirtyCwds] : [],
        rounds: Number(saved.rounds ?? 0) || 0,
        stalled: saved.stalled === true,
        accepted: saved.accepted === true,
        stale: saved.stale === true,
        verdict: saved.verdict || '',
        summary: saved.summary || '',
        findings: Array.isArray(saved.findings) ? saved.findings : [],
        unresolved: Array.isArray(saved.unresolved) ? saved.unresolved : [],
      }
    }
    return {
      dirtyCwds: [], rounds: 0, stalled: false, accepted: false, stale: false,
      verdict: '', summary: '', findings: [], unresolved: [],
    }
  }

  function saveGate(rootId, gate) {
    store.setGate(rootId, gate)
  }

  function markDirty(rootId, dirKey) {
    if (!rootId || !dirKey) return
    bumpEpoch(rootId, dirKey)
    const gate = getGate(rootId)
    if (!gate.dirtyCwds.includes(dirKey)) gate.dirtyCwds.push(dirKey)
    if (gate.stalled) {
      gate.stalled = false
      gate.rounds = 0
    }
    gate.accepted = false
    gate.stale = false
    nudgedTurns.delete(rootId)
    saveGate(rootId, gate)
  }

  runtimeControls.acceptGate = (rootId) => {
    const gate = getGate(rootId)
    gate.dirtyCwds = []
    gate.unresolved = []
    gate.stalled = false
    gate.accepted = true
    gate.verdict = 'accepted'
    gate.summary = '您已人工一键放行本次任务。'
    nudgedTurns.delete(rootId)
    saveGate(rootId, gate)
    return { accepted: true }
  }
  runtimeControls.resetRounds = (rootId) => {
    const gate = getGate(rootId)
    gate.rounds = 0
    gate.stalled = false
    nudgedTurns.delete(rootId)
    saveGate(rootId, gate)
    return { reset: true }
  }
  runtimeControls.resetMemory = (rootId) => {
    store.clearSessionMemory(rootId)
    return { reset: true }
  }

  function syncAgentVisibility(agent) {
    if (!agent || typeof agent !== 'object') return
    const rootId = resolveRootId(ctx, agent)
    const active = rootId ? resolveSessionEffective(rootId).active : state.getGlobalConfig().enabledByDefault
    const existing = restrictions.get(agent)
    if (active) {
      if (existing) {
        restrictions.delete(agent)
        try { existing() } catch {}
      }
      return
    }
    if (existing) return
    try {
      const scopedTools = agent.ctx?.tools ?? safeGet(agent.ctx, 'tools')
      if (scopedTools && typeof scopedTools.restrict === 'function') {
        const dispose = scopedTools.restrict({ deny: [...BRAIN_TOOLS] })
        if (typeof dispose === 'function') restrictions.set(agent, dispose)
      }
    } catch {}
  }

  function assertActive(exec, { needExecute = false } = {}) {
    const rootId = resolveRootId(ctx, exec?.agent) || 'global'
    const eff = resolveSessionEffective(rootId)
    if (!eff.active) {
      throw new Error('当前会话已关闭反重力决策大脑。可在对话顶部点击胶囊或输入 `/brain` 重新开启。')
    }
    if (needExecute && !eff.allowExecute) {
      throw new Error('当前会话已关闭「允许大脑临时出手」。请由当前执行模型直接完成修改，或在右侧面板重新打开该开关。')
    }
    return { rootId, eff }
  }

  /** 安全桥接执行单个 DSH 工具（优先经过 DSH 原生 tools.execute 管线，保留全部权限约束） */
  async function executeBridgedDshTool(agent, name, args, def, signal) {
    const toolsSvc = safeGet(ctx, 'tools')
    if (toolsSvc && typeof toolsSvc.execute === 'function' && agent) {
      const callId = `agy-mcp-${randomUUID()}`
      const batch = await toolsSvc.execute({
        calls: [{ callId, name, arguments: args }],
        signal,
        agent,
      })
      const first = batch?.results?.[0] ?? batch?.[0]
      if (first?.isError) throw new Error(typeof first.error === 'string' ? first.error : JSON.stringify(first.result ?? first))
      return first?.result ?? first?.output ?? first ?? batch
    }
    if (typeof def?.execute === 'function') {
      return await def.execute(args, { agent, signal })
    }
    throw new Error(`工具 ${name} 暂不支持桥接调用`)
  }

  /** 核心调用：优先走官方 `agy acp`（注入 DSH 指令 + 安全本地 MCP 桥接 DSH 工具），失败自动安全降级 `stream-json` */
  async function invokeAgySmart({
    rootId, eff, agent, kind, prompt, cwd, readOnly, jsonSchema, signal, deferFinish = false,
  }) {
    const callId = traceHub.startCall(rootId, {
      kind,
      model: eff.model || 'CLI默认',
      effort: eff.effort,
      promptSummary: prompt.slice(0, 200),
    })
    const toolsSvc = safeGet(ctx, 'tools')
    let bridge = null
    const calledDshTools = []

    try {
      const useAcp = !jsonSchema && readOnly // 结构化验收用 stream-json --json-schema 最稳；规划/咨询走 ACP 注入指令与工具桥接
      if (useAcp) {
        const dshRules = await collectDshInstructions(ctx, agent, cwd, signal)
        let dshTools = []
        try {
          dshTools = typeof toolsSvc?.getAll === 'function' && agent ? toolsSvc.getAll(agent) : []
        } catch {}

        bridge = await startDshMcpBridge({
          tools: dshTools,
          allowMutatingTools: eff.allowPlanDshWrite === true,
          executeTool: (name, args, def) => executeBridgedDshTool(agent, name, args, def, signal),
          onToolCall: (evt) => {
            if (evt.phase === 'start') {
              calledDshTools.push(evt.name)
              traceHub.pushEvent(rootId, callId, {
                kind: 'tool',
                state: 'ACTIVE',
                toolName: `DSH:${evt.name}`,
                summary: evt.readOnly ? '只读查询' : '敏感工具（已授权）',
              })
            } else {
              traceHub.pushEvent(rootId, callId, {
                kind: 'tool',
                state: 'DONE',
                toolName: `DSH:${evt.name}`,
                summary: evt.ok ? '已返回结果' : `调用失败：${evt.preview}`,
              })
            }
          },
        })

        traceHub.pushEvent(rootId, callId, {
          kind: 'step',
          stepType: 'bridge',
          state: 'DONE',
          summary: `已加载 DSH 指令约束 · 开放 ${bridge.exposedCount} 个安全工具`,
        })

        try {
          const acpRes = await runAgyAcpCall({
            overrideCmd: eff.agyCommand,
            proxyUrl: eff.proxy,
            cwd,
            prompt,
            systemInstructions: [
              dshRules,
              '【协作安全规则】你是只读的“反重力决策大脑”，负责在第一棒完成规划编排。需要查信息时可调用挂载的 `dsh-tools` 安全工具；需要改文件、删文件、运行命令时，请编排进清晰步骤交由 DSH 执行模型完成。',
            ].filter(Boolean).join('\n\n'),
            model: eff.model,
            effort: eff.effort,
            mcpServerConfig: bridge.mcpServerConfig,
            allowAgyWrite: false,
            timeoutMs: printTimeoutMs,
            signal,
            onEvent: (evt) => traceHub.pushEvent(rootId, callId, evt),
            onAbortRegister: (fn) => traceHub.registerAbort(rootId, callId, fn),
          })
          const trace = buildCompactTrace(traceHub, rootId, callId, { model: acpRes.model, effort: acpRes.effort, kind })
          if (!deferFinish) {
            traceHub.finishCall(rootId, callId, {
              status: 'done',
              durationMs: Math.round(acpRes.durationSeconds * 1000),
              conversationId: acpRes.conversationId,
              usage: acpRes.usage,
              outputText: acpRes.response,
            })
          }
          return { res: acpRes, callId, trace, calledDshTools, viaAcp: true }
        } catch (acpErr) {
          if (acpErr?.kind === 'aborted') throw acpErr
          logWarn(ctx, '官方 agy acp 通道暂不可用，已自动安全降级为 stream-json 模式', acpErr)
          traceHub.pushEvent(rootId, callId, { kind: 'stderr', text: `ACP 通道降级：${acpErr.message}，改用官方 stream-json 模式继续。` })
        } finally {
          if (bridge) {
            await bridge.close()
            bridge = null
          }
        }
      }

      // 降级/验收/临时出手：使用官方 stream-json 模式
      const shouldResume = reuseConversations && eff.agyConversationId && eff.agyTurns < maxConversationTurns && !useAcp
      const res = await runAgyCall({
        overrideCmd: eff.agyCommand,
        proxyUrl: eff.proxy,
        cwd,
        prompt,
        model: eff.model,
        effort: eff.effort,
        readOnly,
        conversationId: shouldResume ? eff.agyConversationId : '',
        jsonSchema,
        timeoutMs: printTimeoutMs,
        skipPermissions: !readOnly,
        signal,
        onEvent: (evt) => traceHub.pushEvent(rootId, callId, evt),
        onAbortRegister: (fn) => traceHub.registerAbort(rootId, callId, fn),
      })
      if (res.conversationId && !useAcp) {
        store.patchSession(rootId, {
          agyConversationId: res.conversationId,
          agyTurns: shouldResume ? (eff.agyTurns + 1) : 1,
        })
      }
      const trace = buildCompactTrace(traceHub, rootId, callId, { model: res.model, effort: res.effort, kind })
      if (!deferFinish) {
        traceHub.finishCall(rootId, callId, {
          status: 'done',
          durationMs: res.durationSeconds ? Math.round(res.durationSeconds * 1000) : undefined,
          conversationId: res.conversationId,
          usage: res.usage,
          outputText: res.response,
        })
      }
      return { res, callId, trace, calledDshTools, viaAcp: false }
    } catch (err) {
      if (bridge) await bridge.close().catch(() => {})
      traceHub.finishCall(rootId, callId, {
        status: err?.kind === 'aborted' ? 'aborted' : 'error',
        errorHint: err?.message ?? String(err),
      })
      throw err
    }
  }

  // ===== 核心突破：发消息第一棒直达 agy 规划编排（直接呈现在主对话流中！） =====
  safeEffect(ctx, () => {
    if (typeof ctx.on !== 'function') return () => {}
    return ctx.on('agent/pre-step', async (payload, next) => {
      const base = await next()
      if (!base || base.kind === 'reject') return base
      const agent = payload?.agent
      if (!agent || agent.session?.header?.parentSession) return base
      const rootId = resolveRootId(ctx, agent)
      if (!rootId) return base
      const eff = resolveSessionEffective(rootId)
      if (!eff.active || !eff.directPlan) return base

      const userMsgs = (payload?.messages ?? []).filter(isDirectUserMessage)
      if (userMsgs.length === 0) return base

      // 防重复编排同一条用户消息
      const latestMsg = userMsgs[userMsgs.length - 1]
      const fp = `${rootId}:${latestMsg.id || `${payload.turn}:${payload.step}`}`
      if (plannedTurnFingerprints.has(fp)) return base
      plannedTurnFingerprints.add(fp)
      if (plannedTurnFingerprints.size > 200) {
        const first = plannedTurnFingerprints.values().next().value
        plannedTurnFingerprints.delete(first)
      }

      const userText = extractMessageText(latestMsg)
      const cwd = resolveWorkspaceDir({}, agent)
      const planPrompt = [
        '你是 DSH 会话的第一棒“反重力决策大脑”（规划编排者）。',
        '请遵循已注入的 DSH 指令约束；如需先了解文件或记忆，请优先使用挂载的只读 DSH 工具。不要修改任何文件。',
        '请先用 2-4 条列出简洁的【判断思路】，再输出清晰的【执行编排方案】（分步骤写明改什么、查什么、怎么验证），随后将直接交由 DSH 执行模型按此执行。',
        '如果是极简单的纯寒暄/一句话问答，直接简洁给出答案并注明“无需额外修改”。',
        '',
        `当前工作区：${cwd}`,
        '',
        '用户的原始要求：',
        userText,
      ].join('\n')

      try {
        const { res, calledDshTools, viaAcp } = await invokeAgySmart({
          rootId, eff, agent, kind: 'plan', prompt: planPrompt, cwd,
          readOnly: true, signal: payload?.signal,
        })
        const usedToolsNote = calledDshTools.length > 0
          ? ` · 已调用 DSH 工具：${[...new Set(calledDshTools)].join(', ')}`
          : ''
        const channelNote = viaAcp ? '官方 ACP 协议（已遵循 DSH 指令）' : '官方 stream-json（降级通道）'
        const planMessage = {
          id: randomUUID(),
          role: 'user',
          source: {
            kind: 'plugin:dsh-agy-brain',
            form: 'notice',
            summary: `反重力大脑已完成规划编排（${res.model || 'CLI默认'}${usedToolsNote}）`,
          },
          content: [{
            type: 'text',
            text: [
              `【反重力大脑 · 规划编排方案】`,
              `模型：${res.model || 'CLI默认'} · 通道：${channelNote}${usedToolsNote}`,
              '',
              res.response || '（大脑未返回正文方案，请按用户原要求直接谨慎处理）',
              '',
              '---',
              '以上方案已直接交给当前 DSH 选定的执行模型继续执行与验证；如需修改完成后请调用 `agy_review` 验收。',
            ].join('\n'),
          }],
        }
        return { ...base, messages: [...base.messages, planMessage] }
      } catch (err) {
        if (err?.kind === 'aborted') throw err
        // 安全兜底：规划失败绝不卡死对话，如实把原因呈现在主对话流中并放行
        const fallbackMsg = {
          id: randomUUID(),
          role: 'user',
          source: {
            kind: 'plugin:dsh-agy-brain',
            form: 'notice',
            summary: '反重力大脑本次未连接成功，已放行执行模型继续',
          },
          content: [{
            type: 'text',
            text: `【反重力大脑提醒】直达规划编排本次未能完成（${err?.message ?? '未知原因'}）。为不打断您的工作，已放行由当前 DSH 执行模型继续处理。`,
          }],
        }
        return { ...base, messages: [...base.messages, fallbackMsg] }
      }
    })
  }, '监听 agent/pre-step 直达规划编排')

  // 注册 3 个核心工具（供深度协作、验收与按需临时出手）
  const toolDefs = [
    {
      name: 'agy_decide',
      description: '向本机谷歌官方 agy 决策大脑发起补充规划或快速咨询（遵循 DSH 指令并可安全调用 DSH 只读工具）。大脑严格只读。',
      parameters: objectSchema({
        prompt: { type: 'string', description: '自包含的问题说明：目标、相关路径、约束与成功标准。' },
        mode: { type: 'string', enum: ['plan', 'ask'], description: 'plan（出方案）或 ask（快速咨询）。' },
        cwd: { type: 'string', description: '工作区目录，默认当前会话目录。' },
      }, ['prompt']),
      output: {
        schema: objectSchema({
          text: { type: 'string' },
          model: { type: 'string' },
          callId: { type: 'string' },
          trace: { type: 'object' },
        }, ['text']),
        render: (_args, value) => textContent(
          `${value.text}\n\n---\n模型：${value.model || 'CLI默认'} · 耗时 ${((value.trace?.durationMs ?? 0) / 1000).toFixed(1)}s`,
        ),
      },
      timeoutMs: printTimeoutMs + 60_000,
      async execute(args, exec) {
        const { rootId, eff } = assertActive(exec)
        const mode = args.mode === 'ask' ? 'ask' : 'plan'
        const cwd = resolveWorkspaceDir(args, exec?.agent)
        const framed = [
          mode === 'plan'
            ? '请先简要列出【判断思路】，再直接给出清晰可执行的中文方案（勿改文件）。'
            : '请先说明【判断依据】，再直接给出简洁准确的中文回答（勿改文件）。',
          '',
          `当前工作区：${cwd}`,
          '',
          args.prompt,
        ].join('\n')
        const { res, callId, trace } = await invokeAgySmart({
          rootId, eff, agent: exec?.agent, kind: mode === 'ask' ? 'ask' : 'decide',
          prompt: framed, cwd, readOnly: true, signal: exec?.signal,
        })
        return { text: res.response || '（agy 未输出正文）', model: res.model, callId, trace }
      },
    },
    {
      name: 'agy_review',
      description: '请反重力决策大脑对已完成改动做只读质量验收。自动采集真实 diff（或非 Git 快照），按 JSON Schema 返回 pass/fail 与分级问题清单。',
      parameters: objectSchema({
        work: { type: 'string', description: '改动说明（可选）。' },
        requirements: { type: 'string', description: '需求或验收标准（可选）。' },
        evidence: { type: 'string', description: '真实测试/检查输出。' },
        scope: { type: 'string', enum: ['diff', 'repo'], description: 'diff（默认）或 repo。' },
        cwd: { type: 'string', description: '工作区目录，默认当前会话目录。' },
        screenshots: { type: 'array', items: { type: 'string' }, description: '可选：渲染截图路径。' },
      }),
      output: {
        schema: objectSchema({
          verdict: { type: 'string' },
          summary: { type: 'string' },
          findings: { type: 'array' },
          text: { type: 'string' },
          callId: { type: 'string' },
          trace: { type: 'object' },
        }, ['verdict', 'text']),
        render: (_args, value) => textContent(value.text),
      },
      timeoutMs: printTimeoutMs + 60_000,
      async execute(args, exec) {
        const { rootId, eff } = assertActive(exec)
        const cwd = resolveWorkspaceDir(args, exec?.agent)
        const dirKey = workspaceLock.keyOf(cwd)
        const startEpoch = getEpoch(rootId, dirKey)
        const base = store.getBase(epochKey(rootId, dirKey))
        const scope = args.scope === 'repo' ? 'repo' : 'diff'

        const changes = scope === 'diff'
          ? await collectWorkspaceChanges(cwd, base?.baseHead)
          : { isGit: Boolean(findRepoRootSync(cwd)), root: cwd, empty: false, truncated: false, text: '（已切换 repo 模式，请只读查阅相关文件进行审校。）' }

        const gateBefore = getGate(rootId)
        const prevIssues = gateBefore.unresolved.length > 0
          ? '\n上一轮待修复问题：\n' + gateBefore.unresolved.map(f => `- [${f.severity}] ${f.problem}`).join('\n')
          : ''
        const shotNote = Array.isArray(args.screenshots) && args.screenshots.length > 0
          ? '\n需检查的截图文件：\n' + args.screenshots.map(p => `- ${p}`).join('\n')
          : ''

        const prompt = [
          '你是严格、客观的只读质量验收官（反重力决策大脑）。绝不要修改或创建任何文件，也不要向用户请求确认。',
          '严格按 JSON Schema 输出结果：blocker/major 存在时 verdict 必须为 fail；summary/problem/fix 用通俗简体中文。',
          '',
          `工作区：${cwd}`,
          args.work ? `改动说明：${args.work}` : '',
          args.requirements ? `验收标准：${args.requirements}` : '',
          args.evidence ? `验证证据：\n${args.evidence}` : '验证证据：（未提供）',
          prevIssues,
          shotNote,
          '',
          changes.text,
        ].filter(Boolean).join('\n')

        const { res, callId, trace } = await invokeAgySmart({
          rootId, eff, agent: exec?.agent, kind: 'review', prompt, cwd, readOnly: true,
          jsonSchema: REVIEW_JSON_SCHEMA, signal: exec?.signal, deferFinish: true,
        })
        let parsed
        try {
          parsed = parseReviewOutput(res.structuredOutput, res.response)
        } catch (parseErr) {
          traceHub.finishCall(rootId, callId, {
            status: 'error',
            durationMs: res.durationSeconds ? Math.round(res.durationSeconds * 1000) : undefined,
            conversationId: res.conversationId,
            usage: res.usage,
            errorHint: parseErr.message,
          })
          throw parseErr
        }

        const endEpoch = getEpoch(rootId, dirKey)
        const gate = getGate(rootId)
        let finalVerdict = parsed.verdict
        if (parsed.verdict === 'pass' && endEpoch !== startEpoch) {
          finalVerdict = 'stale'
          gate.stale = true
          gate.verdict = 'stale'
          gate.summary = '验收期间文件又发生变动，旧的通过结果已作废，请重新验收。'
          gate.unresolved = [{ severity: 'major', problem: gate.summary }]
        } else if (parsed.verdict === 'pass') {
          gate.dirtyCwds = gate.dirtyCwds.filter(k => k !== dirKey)
          gate.unresolved = []
          gate.findings = parsed.findings
          gate.rounds = 0
          gate.stalled = false
          gate.stale = false
          gate.accepted = false
          gate.verdict = 'pass'
          gate.summary = parsed.summary
          const newHead = await getGitHead(cwd)
          if (newHead !== null) store.setBase(epochKey(rootId, dirKey), { cwd: dirKey, baseHead: newHead })
        } else {
          gate.rounds += 1
          gate.findings = parsed.findings
          gate.unresolved = parsed.blocking
          gate.stale = false
          gate.accepted = false
          gate.verdict = 'fail'
          gate.summary = parsed.summary
          if (gate.rounds >= eff.maxReviewRounds) gate.stalled = true
        }
        saveGate(rootId, gate)
        traceHub.finishCall(rootId, callId, {
          status: 'done',
          durationMs: res.durationSeconds ? Math.round(res.durationSeconds * 1000) : undefined,
          conversationId: res.conversationId,
          usage: res.usage,
          outputText: res.response,
          verdict: finalVerdict,
          findingsCount: parsed.findings.length,
        })

        const reportText = formatReviewReport({ ...parsed, verdict: finalVerdict }, { round: gate.rounds || undefined })
        return { verdict: finalVerdict, summary: gate.summary, findings: parsed.findings, text: reportText, callId, trace }
      },
    },
    {
      name: 'agy_execute',
      description: '仅在当前会话开启「允许大脑临时出手」且执行模型卡壳时使用：委托本机官方 agy 直接修改文件或执行命令处理单一难点（自带防双写互斥锁）。',
      parameters: objectSchema({
        task: { type: 'string', description: '需要大脑直接动手完成的明确子任务。' },
        cwd: { type: 'string', description: '工作区目录，默认当前会话目录。' },
      }, ['task']),
      output: {
        schema: objectSchema({
          text: { type: 'string' },
          model: { type: 'string' },
          callId: { type: 'string' },
          trace: { type: 'object' },
        }, ['text']),
        render: (_args, value) => textContent(
          `【大脑临时出手完成】\n${value.text}\n\n（工作区已标记待验收，请核查结果后调用 agy_review 验收。）`,
        ),
      },
      timeoutMs: printTimeoutMs + 60_000,
      async execute(args, exec) {
        const { rootId, eff } = assertActive(exec, { needExecute: true })
        const cwd = resolveWorkspaceDir(args, exec?.agent)
        const lock = workspaceLock.acquire(cwd, 'agy', '大脑临时出手')
        if (!lock.ok) throw new Error(lock.message)
        try {
          const dirKey = workspaceLock.keyOf(cwd)
          if (!store.getBase(epochKey(rootId, dirKey))) {
            const head = await getGitHead(cwd)
            if (head !== null) store.setBase(epochKey(rootId, dirKey), { cwd: dirKey, baseHead: head })
          }
          const prompt = [
            '用户已授权你临时亲自出手完成下面这个子任务。改动保持最小清晰，完成后用简体中文汇报修改内容与验证结果。',
            '',
            `工作区：${cwd}`,
            '',
            args.task,
          ].join('\n')
          const { res, callId, trace } = await invokeAgySmart({
            rootId, eff, agent: exec?.agent, kind: 'execute', prompt, cwd, readOnly: false, signal: exec?.signal,
          })
          markDirty(rootId, dirKey)
          return { text: res.response || '（已完成执行）', model: res.model, callId, trace }
        } finally {
          lock.release()
        }
      },
    },
  ]

  const toolsSvc = safeGet(ctx, 'tools')
  for (const def of toolDefs) {
    safeEffect(ctx, () => toolsSvc.register(def), `注册工具 ${def.name}`)
  }

  // 动态指引
  const mountPrompt = (promptCtx) => {
    const systemPrompt = safeGet(promptCtx, 'systemPrompt')
    if (!systemPrompt || typeof systemPrompt.context !== 'function') return
    safeEffect(promptCtx, () => systemPrompt.context({
      name: 'agy-brain-guidance',
      order: 118,
      required: false,
      text: (assemblyContext) => {
        const agent = assemblyContext?.agent ?? assemblyContext
        const rootId = resolveRootId(ctx, agent) ?? assemblyContext?.session?.id ?? assemblyContext?.sessionId
        const eff = resolveSessionEffective(rootId)
        if (!eff.active) return ''
        return buildGuidanceText(eff.allowExecute, eff.directPlan)
      },
    }), '注入协作指引')
  }
  if (typeof ctx.inject === 'function') {
    safeEffect(ctx, () => { ctx.inject(['systemPrompt'], mountPrompt); return () => {} }, '注入 systemPrompt')
  } else {
    mountPrompt(ctx)
  }

  // 监听工具执行：防双写互斥锁 + 脏标记
  safeEffect(ctx, () => {
    if (typeof ctx.on !== 'function') return () => {}
    return ctx.on('tools/execute', async (execution, next) => {
      const agent = execution?.agent
      const rootId = resolveRootId(ctx, agent)
      if (!rootId || !resolveSessionEffective(rootId).active) return next()
      const toolName = String(execution?.name ?? '')
      if (BRAIN_TOOLS.includes(toolName) || !MUTATING_TOOLS.has(toolName)) return next()

      const args = execution.args ?? execution.arguments
      const cwd = resolveWorkspaceDir(args, agent)
      const dirKey = workspaceLock.keyOf(cwd)

      const lock = workspaceLock.acquire(cwd, 'dsh', toolName)
      if (!lock.ok) throw new Error(lock.message)

      let beforeFp = ''
      const isShell = SHELL_TOOLS.has(toolName)
      if (isShell) beforeFp = await workspaceFingerprint(cwd)
      if (!store.getBase(epochKey(rootId, dirKey))) {
        const head = await getGitHead(cwd)
        if (head !== null) store.setBase(epochKey(rootId, dirKey), { cwd: dirKey, baseHead: head })
      }
      try {
        const out = await next()
        if (FILE_MUTATING_TOOLS.has(toolName)) {
          markDirty(rootId, dirKey)
        } else if (isShell) {
          const afterFp = await workspaceFingerprint(cwd)
          if (afterFp !== beforeFp) markDirty(rootId, dirKey)
        }
        return out
      } finally {
        lock.release()
      }
    })
  }, '监听 tools/execute')

  // 收尾验收闸门
  safeEffect(ctx, () => {
    if (typeof ctx.on !== 'function') return () => {}
    return ctx.on('agent/turn-stopping', async ({ agent, turn }) => {
      if (!agent || (agent.session?.header?.parentSession && (agent.session?.header?.delegationDepth ?? 0) > 0)) return
      const rootId = resolveRootId(ctx, agent)
      if (!rootId) return
      const eff = resolveSessionEffective(rootId)
      if (!eff.active || !eff.requireReview) return
      const gate = getGate(rootId)
      if (gate.accepted || gate.stalled) return
      if (gate.dirtyCwds.length === 0 && gate.unresolved.length === 0) return
      if (nudgedTurns.get(rootId) === turn) return

      nudgedTurns.set(rootId, turn)
      let msg = ''
      if (gate.unresolved.length > 0) {
        const list = gate.unresolved.map(f => `[${f.severity}] ${f.problem}`).join('；')
        if (gate.rounds >= eff.maxReviewRounds) {
          gate.stalled = true
          saveGate(rootId, gate)
          msg = `反重力大脑已连续 ${gate.rounds} 轮未通过验收（${list}）。请停止自动重试，向用户说明分歧并等待裁定。`
        } else {
          msg = `反重力大脑验收未通过：${list}。请修复全部致命/严重问题后再次调用 \`agy_review\`；如需跳过请让用户点击「一键放行」。`
        }
      } else {
        msg = '工作区有新改动尚未经过反重力决策大脑验收。请现在调用 `agy_review`（附上真实测试输出）后再汇报完成。'
      }
      if (typeof agent.steer === 'function') {
        agent.steer({
          id: randomUUID(),
          role: 'user',
          source: { kind: 'plugin:dsh-agy-brain', form: 'notice', summary: '质量验收闸门提醒' },
          content: [{ type: 'text', text: msg }],
        })
      }
    })
  }, '监听 agent/turn-stopping')

  // 会话生命周期
  safeEffect(ctx, () => {
    const disposers = []
    if (typeof ctx.on === 'function') {
      disposers.push(ctx.on('agent/created', ({ agent }) => {
        trackedAgents.set(agent, resolveRootId(ctx, agent))
        syncAgentVisibility(agent)
      }))
      disposers.push(ctx.on('agent/disposed', ({ agent }) => {
        trackedAgents.delete(agent)
        const off = restrictions.get(agent)
        if (off) { restrictions.delete(agent); try { off() } catch {} }
      }))
    }
    const existing = safeGet(ctx, 'agents')?.list?.() ?? []
    for (const a of Array.isArray(existing) ? existing : []) {
      trackedAgents.set(a, resolveRootId(ctx, a))
      syncAgentVisibility(a)
    }
    const unsub = state.onActivationChange((targetRoot) => {
      for (const [agent, rid] of trackedAgents.entries()) {
        if (!targetRoot || rid === targetRoot) syncAgentVisibility(agent)
      }
    })
    return () => {
      try { unsub() } catch {}
      for (const d of disposers) { try { d?.() } catch {} }
      for (const off of restrictions.values()) { try { off?.() } catch {} }
      restrictions.clear()
      trackedAgents.clear()
    }
  }, '会话生命周期与工具可见性')
}
