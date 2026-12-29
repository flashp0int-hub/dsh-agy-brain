/*
 * 反重力决策大脑 — 运行时入口（agy-brain-runtime）。
 *
 * 职责：
 * 1. 注册 3 个精简工具：agy_decide（只读规划/咨询）、agy_review（只读验收闸门）、agy_execute（按需临时出手）；
 * 2. 未开启的会话自动隐藏工具、不注入提示词、不拦截收尾；
 * 3. 工作区互斥写锁：防止 DSH 执行模型与 agy_execute 同时修改同一目录互相覆盖；
 * 4. 实时流式推送思考/工具/输出到 traceHub，并在工具返回值中附带 trace 供主对话折叠留档。
 */
import { randomUUID } from 'node:crypto'
import { runAgyCall } from './agy-runner.js'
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

/** 从工具调用上下文安全解析 root 会话 ID */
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

export function buildGuidanceText(allowExecute) {
  const lines = [
    '【反重力决策大脑已启用】当前会话叠加了由本机官方谷歌 `agy` 驱动的决策大脑层，不改变你原本的角色和工具。',
    '分工原则：',
    '1. 遇到非闲聊的实质任务，先用 `agy_decide`（默认 `mode: "plan"`）把目标、相关路径、约束和验收标准简要交给大脑出方案；小问题可用 `mode: "ask"` 快速咨询。`agy_decide` 始终只读，不会修改文件。',
    '2. 你（当前用户自选的 DSH 执行模型）负责动手：编辑文件、运行命令、执行测试与验证。',
    '3. 修改完工作区并自测后，在汇报完成前必须调用 `agy_review` 让大脑验收（默认自动采集真实 diff，请务必把真实测试输出放进 `evidence`）。若存在致命/严重问题，请修复后复审；若连续失败达上限，向用户说明分歧并等待决策。',
  ]
  if (allowExecute) {
    lines.push('4. 临时出手权已开启：仅当你自己尝试后确实卡壳、或用户明确要求大脑亲自出手时，才可调用 `agy_execute` 把单一难点交给大脑直接处理；底层会自动加防冲突锁，完成后仍须汇报改动并接受 `agy_review` 验收。')
  } else {
    lines.push('4. 临时出手权已关闭：当前不允许调用 `agy_execute`，所有文件修改与命令执行必须由你完成。')
  }
  lines.push('注意：不要在开头打断用户去询问模型选择或开关配置，除非用户主动提起。')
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

  /** 每个会话当前目录的验收纪元，用于检测验收期间是否发生并发编辑 */
  const dirEpochs = new Map() // `${rootId}::${dirKey}` -> number
  const nudgedTurns = new Map() // rootId -> turn
  const trackedAgents = new Map() // agent -> rootId
  const restrictions = new Map() // agent -> dispose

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

  // 注册供右侧栏面板人工按钮调用的控制函数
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

  async function invokeAgyWithTrace({ rootId, eff, kind, prompt, cwd, readOnly, jsonSchema, signal, deferFinish = false }) {
    const shouldResume = reuseConversations && eff.agyConversationId && eff.agyTurns < maxConversationTurns
    const callId = traceHub.startCall(rootId, {
      kind,
      model: eff.model || 'CLI默认',
      effort: eff.effort,
      promptSummary: prompt.slice(0, 200),
    })
    try {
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
        signal,
        onEvent: (evt) => traceHub.pushEvent(rootId, callId, evt),
        onAbortRegister: (fn) => traceHub.registerAbort(rootId, callId, fn),
      })
      if (res.conversationId) {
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
      return { res, callId, trace }
    } catch (err) {
      const isAborted = err?.kind === 'aborted'
      traceHub.finishCall(rootId, callId, {
        status: isAborted ? 'aborted' : 'error',
        errorHint: err?.message ?? String(err),
      })
      throw err
    }
  }

  // 注册 3 个核心工具
  const toolDefs = [
    {
      name: 'agy_decide',
      description: '向本机谷歌官方 agy 决策大脑发起只读规划或快速咨询。mode="plan"（默认）产出可执行方案，mode="ask" 做轻量问答判断。大脑严格只读，绝不修改文件。',
      parameters: objectSchema({
        prompt: { type: 'string', description: '自包含的问题说明：目标、相关文件路径、约束条件与成功标准。' },
        mode: { type: 'string', enum: ['plan', 'ask'], description: 'plan（出方案，默认）或 ask（快速咨询）。' },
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
          `${value.text}\n\n---\n模型：${value.model || 'CLI默认'} · 耗时 ${((value.trace?.durationMs ?? 0) / 1000).toFixed(1)}s` +
          (value.trace?.usage?.thinking_tokens ? ` · 思考 ${value.trace.usage.thinking_tokens} tokens` : ''),
        ),
      },
      timeoutMs: printTimeoutMs + 60_000,
      async execute(args, exec) {
        const { rootId, eff } = assertActive(exec)
        const mode = args.mode === 'ask' ? 'ask' : 'plan'
        const cwd = resolveWorkspaceDir(args, exec?.agent)
        const framedPrompt = [
          mode === 'plan'
            ? '你是只读的“反重力决策大脑”。请不要创建任何计划文件（如 implementation_plan.md），不要修改文件，也不要向用户请求确认。请先用 2-4 条简要列出你的【判断思路】，再直接给出清晰、具体、可执行的中文实施方案与验收标准。'
            : '你是只读的“反重力决策大脑”。请不要创建或修改任何文件，不要请求确认。请先用 1-2 句说明【判断依据】，再直接给出简洁准确的中文回答。',
          '',
          `当前工作区：${cwd}`,
          '',
          args.prompt,
        ].join('\n')
        const { res, callId, trace } = await invokeAgyWithTrace({
          rootId, eff, kind: mode === 'ask' ? 'ask' : 'decide',
          prompt: framedPrompt, cwd, readOnly: true, signal: exec?.signal,
        })
        return { text: res.response || '（agy 未输出正文）', model: res.model, callId, trace }
      },
    },
    {
      name: 'agy_review',
      description: '请反重力决策大脑对已完成改动做只读质量验收。默认自动采集 Git 改动 diff（或非 Git 快照），返回结构化 pass/fail 结论及分级问题清单。有致命/严重问题会拦截收尾。',
      parameters: objectSchema({
        work: { type: 'string', description: '本次改动说明（可选）。' },
        requirements: { type: 'string', description: '需求或验收标准（可选）。' },
        evidence: { type: 'string', description: '实际运行过的测试/检查命令与真实结果输出。' },
        scope: { type: 'string', enum: ['diff', 'repo'], description: 'diff（默认，自动送入改动）或 repo（让大脑自行查阅更多文件）。' },
        cwd: { type: 'string', description: '工作区目录，默认当前会话目录。' },
        screenshots: { type: 'array', items: { type: 'string' }, description: '可选：渲染截图路径列表，供大脑审校视觉效果。' },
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
          : { isGit: Boolean(findRepoRootSync(cwd)), root: cwd, empty: false, truncated: false, text: '（已切换为 repo 模式，请按需只读查阅工作区文件进行审校。）' }

        const gateBefore = getGate(rootId)
        const prevIssues = gateBefore.unresolved.length > 0
          ? '\n上一轮待修复问题：\n' + gateBefore.unresolved.map(f => `- [${f.severity}] ${f.problem}`).join('\n')
          : ''
        const shotNote = Array.isArray(args.screenshots) && args.screenshots.length > 0
          ? '\n需一并检查的截图文件：\n' + args.screenshots.map(p => `- ${p}`).join('\n')
          : ''

        const prompt = [
          '你是严格、客观的只读质量验收官（反重力决策大脑）。绝不要修改或创建任何文件，也不要向用户请求确认。',
          '请严格依据以下真实改动与验证证据，按要求 JSON Schema 输出验收结果：',
          '- blocker/major 代表真正会导致错误、崩溃、安全隐患、违背需求的问题，存在任意一条 verdict 必须为 fail；',
          '- minor/nit 仅作轻微建议，不影响通过；',
          '- summary 与 problem/fix 请使用通俗清晰的简体中文。',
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

        const { res, callId, trace } = await invokeAgyWithTrace({
          rootId, eff, kind: 'review', prompt, cwd, readOnly: true,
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

        // 检查验收期间工作区是否又被修改（防并发过期 pass）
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
        return {
          verdict: finalVerdict,
          summary: gate.summary,
          findings: parsed.findings,
          text: reportText,
          callId,
          trace,
        }
      },
    },
    {
      name: 'agy_execute',
      description: '仅在当前会话已开启「允许大脑临时出手」且执行模型卡壳时使用：委托本机官方 agy 直接修改文件或执行命令处理单一难点。底层自带防双写互斥锁，完成后请核查改动并走 agy_review 验收。',
      parameters: objectSchema({
        task: { type: 'string', description: '需要大脑直接动手完成的明确子任务、目标路径与完成标准。' },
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
          const existingBase = store.getBase(epochKey(rootId, dirKey))
          if (!existingBase) {
            const head = await getGitHead(cwd)
            if (head !== null) store.setBase(epochKey(rootId, dirKey), { cwd: dirKey, baseHead: head })
          }
          const prompt = [
            '用户已授权你（反重力决策大脑）临时亲自出手完成下面这个子任务。',
            '要求：专注完成任务，改动尽量精简清晰；完成后用简体中文汇报改了哪些文件、跑了什么验证以及真实结果。',
            '',
            `工作区：${cwd}`,
            '',
            args.task,
          ].join('\n')
          const { res, callId, trace } = await invokeAgyWithTrace({
            rootId, eff, kind: 'execute', prompt, cwd, readOnly: false,
            skipPermissions: true, signal: exec?.signal,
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

  // 动态注入协作指引（支持不同版本 DSH，缺失时安全降级）
  const mountPrompt = (promptCtx) => {
    const systemPrompt = safeGet(promptCtx, 'systemPrompt')
    if (!systemPrompt || typeof systemPrompt.context !== 'function') {
      state.addCompatNote('当前 DSH 版本未提供 systemPrompt.context，已降级为仅靠工具说明引导。')
      return
    }
    safeEffect(promptCtx, () => systemPrompt.context({
      name: 'agy-brain-guidance',
      order: 118,
      required: false,
      text: (assemblyContext) => {
        const agent = assemblyContext?.agent ?? assemblyContext
        const rootId = resolveRootId(ctx, agent) ?? assemblyContext?.session?.id ?? assemblyContext?.sessionId
        const eff = resolveSessionEffective(rootId)
        if (!eff.active) return ''
        return buildGuidanceText(eff.allowExecute)
      },
    }), '注入协作指引')
  }
  if (typeof ctx.inject === 'function') {
    safeEffect(ctx, () => {
      ctx.inject(['systemPrompt'], mountPrompt)
      return () => {}
    }, '注入 systemPrompt')
  } else {
    mountPrompt(ctx)
  }

  // 监听工具执行：防双写互斥锁 + 变更脏标记
  safeEffect(ctx, () => {
    if (typeof ctx.on !== 'function') return () => {}
    return ctx.on('tools/execute', async (execution, next) => {
      const agent = execution?.agent
      const rootId = resolveRootId(ctx, agent)
      if (!rootId || !resolveSessionEffective(rootId).active) return next()
      const toolName = String(execution?.name ?? '')
      if (BRAIN_TOOLS.includes(toolName)) return next()
      const isMutating = MUTATING_TOOLS.has(toolName)
      if (!isMutating) return next()

      const args = execution.args ?? execution.arguments
      const cwd = resolveWorkspaceDir(args, agent)
      const dirKey = workspaceLock.keyOf(cwd)

      // 防止 DSH 执行模型与 agy_execute 同时改同一个目录
      const lock = workspaceLock.acquire(cwd, 'dsh', toolName)
      if (!lock.ok) throw new Error(lock.message)

      let beforeFp = ''
      const isShell = SHELL_TOOLS.has(toolName)
      if (isShell) {
        beforeFp = await workspaceFingerprint(cwd)
      }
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

  // 收尾质量闸门提醒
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
          msg = `反重力大脑已连续 ${gate.rounds} 轮未通过验收（${list}）。请停止自动重试循环，向用户清晰说明分歧与已做的修改，等待用户裁定。`
        } else {
          msg = `反重力大脑验收未通过：${list}。请修复全部致命/严重问题后再次调用 \`agy_review\`；如果认为建议有误，请向用户说明理由并由用户一键放行。`
        }
      } else {
        msg = '工作区在本次任务中有新改动，尚未经过反重力决策大脑验收。请现在调用 `agy_review`（并附上实际运行过的测试/检查输出）后再向用户汇报完成。'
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

  // 会话生命周期与工具按会话隐藏
  safeEffect(ctx, () => {
    const disposers = []
    if (typeof ctx.on === 'function') {
      disposers.push(ctx.on('agent/created', ({ agent }) => {
        const rootId = resolveRootId(ctx, agent)
        trackedAgents.set(agent, rootId)
        syncAgentVisibility(agent)
      }))
      disposers.push(ctx.on('agent/disposed', ({ agent }) => {
        trackedAgents.delete(agent)
        const off = restrictions.get(agent)
        if (off) {
          restrictions.delete(agent)
          try { off() } catch {}
        }
      }))
      disposers.push(ctx.on('agent/inbox/inserted', ({ agent, message }) => {
        if (!agent || message?.role !== 'user' || message?.source?.kind !== 'user') return
        const rootId = resolveRootId(ctx, agent)
        if (rootId) {
          // 用户发新消息时允许打断，不阻断交互
        }
      }))
    }
    const existingAgents = safeGet(ctx, 'agents')?.list?.() ?? []
    for (const a of Array.isArray(existingAgents) ? existingAgents : []) {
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
