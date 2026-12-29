/*
 * 反重力决策大脑 — 官方 agy acp 协议调用器。
 *
 * 合规与安全设计：
 * 1. 调用本机原装未改动的官方 `agy acp`，走用户本机官方登录态，绝不触碰令牌；
 * 2. 通过官方 `_meta.antigravity.systemPrompt.append` 注入 DSH 完整指令约束（先脱敏）；
 * 3. 通过官方 `mcpServers` 临时挂载仅监听 127.0.0.1 的一次性安全 DSH 工具桥接器；
 * 4. 在 `session/request_permission` 中逐次严审工具权限：
 *    - 桥接的 DSH 工具（已通过白名单 + DSH 原生守卫）放行；
 *    - agy 自带的写文件/命令/删除/浏览器操作默认拒绝（除非显式开启临时出手）。
 */
import { spawn } from 'node:child_process'
import { resolveAgyBinary } from './agy-runner.js'
import { redactSecrets } from './mcp-bridge.js'
import { buildAgyEnv, diagnoseAgyError, reconcileModelEffort } from './shared.js'

const READONLY_AGY_TITLE_RE = /^(read|view|list|find|grep|search|glob|inspect|stat|MCP Tool )/i
const DANGEROUS_AGY_TITLE_RE = /(write|edit|replace|delete|remove|run_command|command|terminal|bash|shell|browser_click|browser_input|execute_browser|notebook_exec)/i

/** 决定一次 ACP 权限请求是否放行 */
export function evaluateAcpPermission(params, { allowAgyWrite = false, allowDshMcp = true } = {}) {
  const title = String(params?.toolCall?.title ?? '')
  const options = Array.isArray(params?.options) ? params.options : []
  const allowOpt = options.find(o => o.kind === 'allow_once') || options.find(o => /allow/i.test(String(o.kind ?? o.optionId ?? '')))
  const denyOpt = options.find(o => o.kind === 'reject_once') || options.find(o => /reject|deny/i.test(String(o.kind ?? o.optionId ?? '')))

  // 桥接出来的 DSH 工具已由 mcp-bridge.js 做过只读/敏感分级与 DSH 守卫
  const isDshMcp = /MCP Tool /i.test(title) && allowDshMcp
  if (isDshMcp) {
    return { allow: true, optionId: allowOpt?.optionId || 'allow_once', reason: 'DSH 安全桥接工具' }
  }
  if (allowAgyWrite) {
    return { allow: true, optionId: allowOpt?.optionId || 'allow_once', reason: '用户已授权大脑临时出手' }
  }
  if (!DANGEROUS_AGY_TITLE_RE.test(title) && READONLY_AGY_TITLE_RE.test(title)) {
    return { allow: true, optionId: allowOpt?.optionId || 'allow_once', reason: '只读查看' }
  }
  return { allow: false, optionId: denyOpt?.optionId || 'reject_once', reason: '规划阶段禁止 agy 直接改文件或跑命令' }
}

/**
 * 通过官方 `agy acp` 执行一轮带 DSH 指令约束与 DSH 工具调用的会话。
 */
export async function runAgyAcpCall({
  overrideCmd = '',
  proxyUrl = '',
  cwd,
  prompt,
  systemInstructions = '',
  model = '',
  effort = '',
  mcpServerConfig = null,
  allowAgyWrite = false,
  timeoutMs = 180_000,
  signal,
  onEvent = () => {},
  onAbortRegister = () => {},
}) {
  const binary = await resolveAgyBinary(overrideCmd, proxyUrl)
  const env = buildAgyEnv(process.env, proxyUrl)
  const resolvedModel = reconcileModelEffort(model, effort)

  return new Promise((resolve, reject) => {
    let child
    let buf = ''
    let stderr = ''
    let settled = false
    let aborted = false
    let nextId = 1
    let outputText = ''
    let thinkingText = ''
    let sessionId = ''
    let lastUsage = { input_tokens: 0, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 0 }
    const pending = new Map()
    const startedAt = Date.now()

    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener?.('abort', onAbort)
      for (const p of pending.values()) p.reject(new Error('ACP 连接已关闭'))
      pending.clear()
      if (child) {
        try { child.kill('SIGTERM') } catch {}
        setTimeout(() => { try { child.kill('SIGKILL') } catch {} }, 1500).unref?.()
      }
    }

    const fail = (err, kind) => {
      if (settled) return
      settled = true
      cleanup()
      const e = err instanceof Error ? err : new Error(String(err))
      if (kind) e.kind = kind
      reject(e)
    }

    const onAbort = () => {
      aborted = true
      fail(new Error('本次调用已按您的要求中止。'), 'aborted')
    }
    onAbortRegister(onAbort)
    if (signal?.aborted) return onAbort()
    signal?.addEventListener?.('abort', onAbort, { once: true })

    const timer = setTimeout(() => {
      fail(new Error('agy acp 等待超时，已自动安全终止。'), 'timeout')
    }, timeoutMs)
    timer.unref?.()

    try {
      child = spawn(binary, ['acp'], {
        cwd: cwd || process.cwd(),
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    } catch (err) {
      return fail(new Error(diagnoseAgyError(err?.message).hint), 'missing')
    }

    const rpc = (method, params) => {
      const id = nextId++
      return new Promise((res, rej) => {
        pending.set(id, { resolve: res, reject: rej })
        try {
          child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
        } catch (err) {
          pending.delete(id)
          rej(err)
        }
      })
    }

    child.stderr?.on('data', (chunk) => {
      const txt = chunk.toString('utf8')
      stderr += txt
      const trimmed = txt.trim()
      if (trimmed) onEvent({ kind: 'stderr', text: trimmed })
    })

    child.stdout?.on('data', (chunk) => {
      buf += chunk.toString('utf8')
      let idx
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim()
        buf = buf.slice(idx + 1)
        if (!line) continue
        let obj
        try { obj = JSON.parse(line) } catch { continue }

        if (obj.id !== undefined && pending.has(obj.id)) {
          const p = pending.get(obj.id)
          pending.delete(obj.id)
          if (obj.error) p.reject(new Error(obj.error.message || JSON.stringify(obj.error)))
          else p.resolve(obj.result)
          continue
        }

        if (obj.method === 'session/update') {
          const u = obj.params?.update
          const kind = u?.sessionUpdate
          if (kind === 'agent_thought_chunk') {
            const text = String(u.content?.text ?? '')
            if (text) {
              thinkingText += text
              onEvent({ kind: 'thinking', text })
            }
          } else if (kind === 'agent_message_chunk') {
            const text = String(u.content?.text ?? '')
            if (text) {
              outputText += text
              onEvent({ kind: 'output', text })
            }
          } else if (kind === 'tool_call' || kind === 'tool_call_update') {
            onEvent({
              kind: 'tool',
              state: u.status === 'completed' || u.status === 'failed' ? 'DONE' : 'ACTIVE',
              toolName: u.title || u.kind || 'tool',
              summary: u.status || '',
            })
          } else if (kind === 'usage_update' && u.usage) {
            lastUsage = { ...lastUsage, ...u.usage }
            onEvent({ kind: 'usage', usage: lastUsage })
          }
          continue
        }

        if (obj.method === 'session/request_permission') {
          const verdict = evaluateAcpPermission(obj.params, {
            allowAgyWrite,
            allowDshMcp: Boolean(mcpServerConfig),
          })
          onEvent({
            kind: 'tool',
            state: verdict.allow ? 'ACTIVE' : 'DONE',
            toolName: obj.params?.toolCall?.title || 'permission',
            summary: verdict.allow ? `已放行（${verdict.reason}）` : `已安全拦截（${verdict.reason}）`,
          })
          const response = verdict.allow
            ? { outcome: { outcome: 'selected', optionId: verdict.optionId } }
            : { outcome: { outcome: 'cancelled' } }
          try {
            child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: obj.id, result: response }) + '\n')
          } catch {}
        }
      }
    })

    child.on('error', (err) => fail(new Error(diagnoseAgyError(err?.message).hint), 'unknown'))
    child.on('close', (code) => {
      if (!settled && !aborted) {
        fail(new Error(diagnoseAgyError(stderr || `agy acp 意外退出（退出码 ${code}）`).hint), 'unknown')
      }
    })

    ;(async () => {
      await rpc('initialize', { protocolVersion: 1, clientCapabilities: {} })
      const safeRules = redactSecrets(systemInstructions).slice(0, 12_000)
      const sessParams = {
        cwd: cwd || process.cwd(),
        mcpServers: mcpServerConfig ? [mcpServerConfig] : [],
        ...(safeRules ? {
          _meta: { antigravity: { systemPrompt: { append: safeRules } } },
        } : {}),
      }
      const sess = await rpc('session/new', sessParams)
      sessionId = sess?.sessionId || ''
      onEvent({ kind: 'init', conversationId: sessionId, model: resolvedModel.model || 'CLI默认' })

      if (resolvedModel.model) {
        await rpc('session/set_model', { sessionId, modelId: resolvedModel.model }).catch(() => {})
      }

      const promptRes = await rpc('session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text: String(prompt ?? '') }],
      })

      const durationSeconds = (Date.now() - startedAt) / 1000
      if (promptRes?._meta?.usage) {
        lastUsage = { ...lastUsage, ...promptRes._meta.usage }
      }
      if (!settled) {
        settled = true
        cleanup()
        resolve({
          status: 'SUCCESS',
          response: outputText.trim(),
          thinkingText,
          conversationId: sessionId,
          model: resolvedModel.model || 'CLI默认',
          effort: resolvedModel.displayEffort,
          durationSeconds,
          usage: lastUsage,
          stderr: stderr.trim(),
          viaAcp: true,
        })
      }
    })().catch((err) => {
      const diag = diagnoseAgyError(err?.message || stderr)
      fail(new Error(diag.hint), diag.kind)
    })
  })
}
