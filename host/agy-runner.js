/*
 * 反重力决策大脑 — 官方 agy CLI 调用器与实时 stream-json 解析器。
 *
 * 合规铁律：
 * 1. 只启动本机原装、未改动的谷歌官方 agy 可执行文件；
 * 2. 绝不读取、提取、缓存或转发任何 OAuth 令牌 / 凭据文件；
 * 3. 启动前剥离 DSH 宿主模型 API Key，仅按需传递用户指定的代理地址；
 * 4. 只读调用通过官方 --settings 禁止写文件与执行命令工具，绝不越界。
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import {
  READ_ONLY_DENY_TOOLS,
  agyCandidatePaths,
  buildAgyEnv,
  diagnoseAgyError,
  parseAgyModels,
  parseAgyUsage,
  reconcileModelEffort,
} from './shared.js'

/** 解析 `agy` 可执行文件路径 */
export async function resolveAgyBinary(overrideCmd, proxyUrl = '') {
  const env = buildAgyEnv(process.env, proxyUrl)
  const candidates = agyCandidatePaths(overrideCmd)
  for (const bin of candidates) {
    if (bin.includes('/') || bin.includes('\\')) {
      if (existsSync(bin)) return bin
      continue
    }
    const ok = await probeQuick(bin, ['--version'], env, 6000)
    if (ok.ok) return bin
  }
  throw new Error('未找到谷歌官方 agy 命令行工具。请先按官方方式安装（macOS：`curl -fsSL https://antigravity.google/cli/install.sh | bash`），或在插件设置里填入完整路径。')
}

function probeQuick(bin, args, env, timeoutMs = 15_000) {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    const done = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    let child
    try {
      child = spawn(bin, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (err) {
      done({ ok: false, stdout: '', stderr: err?.message ?? String(err), exitCode: -1 })
      return
    }
    const timer = setTimeout(() => {
      try { child.kill('SIGTERM') } catch {}
      setTimeout(() => { try { child.kill('SIGKILL') } catch {} }, 1500).unref?.()
      done({ ok: false, stdout, stderr: stderr + '\n超时', exitCode: -1, timedOut: true })
    }, timeoutMs)
    timer.unref?.()
    child.stdout?.on('data', chunk => { stdout += chunk.toString('utf8') })
    child.stderr?.on('data', chunk => { stderr += chunk.toString('utf8') })
    child.on('error', err => done({ ok: false, stdout, stderr: err?.message ?? String(err), exitCode: -1 }))
    child.on('close', code => done({ ok: code === 0, stdout, stderr, exitCode: code ?? -1 }))
  })
}

/** 零额度自检：查询本机 agy 版本、可用模型列表与账号额度 */
export async function probeAgyHealth({ overrideCmd = '', proxyUrl = '' } = {}) {
  const env = buildAgyEnv(process.env, proxyUrl)
  let binary = ''
  try {
    binary = await resolveAgyBinary(overrideCmd, proxyUrl)
  } catch (err) {
    return {
      installed: false,
      binary: '',
      version: '',
      loggedIn: false,
      models: [],
      usage: [],
      error: err.message,
      checkedAt: new Date().toISOString(),
    }
  }
  const [verRes, modRes, useRes] = await Promise.all([
    probeQuick(binary, ['--version'], env, 8000),
    probeQuick(binary, ['models'], env, 20_000),
    probeQuick(binary, ['usage'], env, 15_000),
  ])
  const models = modRes.ok ? parseAgyModels(modRes.stdout) : []
  const usage = useRes.ok ? parseAgyUsage(useRes.stdout) : []
  const combinedErr = [modRes.stderr, useRes.stderr].filter(Boolean).join('\n').trim()
  const loggedIn = models.length > 0
  return {
    installed: true,
    binary,
    version: verRes.ok ? verRes.stdout.trim().split(/\r?\n/)[0] : '',
    loggedIn,
    models,
    usage,
    error: loggedIn ? '' : (combinedErr ? diagnoseAgyError(combinedErr).hint : '未获取到可用模型，请在终端运行 `agy login` 登录谷歌账号。'),
    checkedAt: new Date().toISOString(),
  }
}

/** 提取步骤中的思考正文（兼容官方当前与未来可能增加的字段名） */
function extractThinkingDelta(step) {
  for (const key of ['thinking_delta', 'thought_delta', 'reasoning_delta', 'thinking', 'thought', 'reasoning']) {
    if (typeof step[key] === 'string' && step[key].length > 0) return step[key]
  }
  return ''
}

/** 把 tool_info.parameters 压缩为易读单行摘要（避免把大段文件内容刷满面板） */
export function summarizeToolParams(params) {
  if (!params || typeof params !== 'object') return ''
  const parts = []
  for (const key of ['Path', 'path', 'file_path', 'CommandLine', 'command', 'Query', 'query', 'Pattern', 'SearchPath', 'Url', 'url', 'Description']) {
    if (params[key] !== undefined && params[key] !== null) {
      const val = String(params[key]).replace(/\s+/g, ' ').trim()
      parts.push(`${key}=${val.length > 100 ? val.slice(0, 100) + '…' : val}`)
    }
  }
  if (parts.length === 0) {
    try {
      const raw = JSON.stringify(params)
      return raw.length > 120 ? raw.slice(0, 120) + '…' : raw
    } catch {
      return ''
    }
  }
  return parts.join(' · ')
}

/**
 * 实时 NDJSON 解析器（单测可直接复用）。
 * 把 `agy --output-format stream-json` 的每个分片即时解析成语义事件。
 */
export function createStreamJsonParser(onEvent = () => {}) {
  let pending = ''
  let streamSeen = false
  let conversationId
  let result
  let outputBuffer = ''
  let thinkingBuffer = ''
  const errors = []
  let rawFallback = ''
  let lastUsage = { input_tokens: 0, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 0 }

  function handleObject(obj) {
    if (obj.event === 'init') {
      if (typeof obj.conversation_id === 'string' && obj.conversation_id.length > 0) {
        conversationId = obj.conversation_id
      }
      onEvent({
        kind: 'init',
        conversationId,
        model: obj.init?.model,
        cwd: obj.init?.cwd,
        toolsCount: Array.isArray(obj.init?.tools) ? obj.init.tools.length : undefined,
      })
      return
    }
    if (obj.event === 'step_update') {
      const step = obj.step_update
      if (!step || typeof step !== 'object') return
      if (!conversationId && typeof step.conversation_id === 'string' && step.conversation_id) {
        conversationId = step.conversation_id
      }
      if (step.usage && typeof step.usage === 'object') {
        lastUsage = { ...lastUsage, ...step.usage }
        onEvent({ kind: 'usage', usage: lastUsage, stepIndex: step.step_index })
      }
      const thought = extractThinkingDelta(step)
      if (thought) {
        thinkingBuffer += thought
        onEvent({ kind: 'thinking', text: thought, stepIndex: step.step_index, state: step.state })
      }
      if (step.step_type === 'tool' && step.tool_name) {
        const paramSummary = summarizeToolParams(step.tool_info?.parameters ?? step.parameters)
        onEvent({
          kind: 'tool',
          state: step.state,
          toolName: step.tool_name,
          summary: paramSummary,
          durationSeconds: step.duration_seconds,
          stepIndex: step.step_index,
        })
      }
      if (typeof step.text_delta === 'string' && step.text_delta.length > 0) {
        outputBuffer += step.text_delta
        onEvent({ kind: 'output', text: step.text_delta, stepIndex: step.step_index, state: step.state })
      }
      if (step.step_type === 'agent_response' && step.state === 'DONE') {
        onEvent({
          kind: 'step',
          stepType: step.step_type,
          state: step.state,
          durationSeconds: step.duration_seconds,
          usage: step.usage,
          stepIndex: step.step_index,
        })
      }
      return
    }
    if (obj.event === 'error') {
      const msg = typeof obj.message === 'string' ? obj.message : JSON.stringify(obj)
      errors.push(msg)
      onEvent({ kind: 'stderr', text: msg })
      return
    }
    if (obj.event === 'result') {
      const r = obj.result && typeof obj.result === 'object' ? obj.result : obj
      if (!conversationId && typeof (r.conversation_id ?? obj.conversation_id) === 'string') {
        conversationId = r.conversation_id ?? obj.conversation_id
      }
      if (r.usage && typeof r.usage === 'object') {
        lastUsage = { ...lastUsage, ...r.usage }
      }
      result = {
        status: String(r.status ?? '').toUpperCase() || 'UNKNOWN',
        response: typeof r.response === 'string' ? r.response : outputBuffer,
        structuredOutput: r.structured_output && typeof r.structured_output === 'object' ? r.structured_output : undefined,
        error: typeof r.error === 'string' ? r.error : undefined,
        durationSeconds: typeof r.duration_seconds === 'number' ? r.duration_seconds : undefined,
        numTurns: typeof r.num_turns === 'number' ? r.num_turns : undefined,
        usage: lastUsage,
        conversationId,
      }
      return
    }
  }

  function consumeLine(line) {
    if (!line) return
    let obj
    try {
      obj = JSON.parse(line)
    } catch {
      if (!streamSeen && rawFallback.length < 512 * 1024) rawFallback += line + '\n'
      return
    }
    if (obj && typeof obj === 'object' && typeof obj.event === 'string') {
      streamSeen = true
      handleObject(obj)
      return
    }
    // 兼容旧版 --output-format json 单行返回
    if (!streamSeen && obj && typeof obj === 'object' && (obj.response !== undefined || obj.status !== undefined)) {
      result = {
        status: String(obj.status ?? 'SUCCESS').toUpperCase(),
        response: typeof obj.response === 'string' ? obj.response : '',
        structuredOutput: obj.structured_output && typeof obj.structured_output === 'object' ? obj.structured_output : undefined,
        error: typeof obj.error === 'string' ? obj.error : undefined,
        durationSeconds: typeof obj.duration_seconds === 'number' ? obj.duration_seconds : undefined,
        usage: obj.usage ?? lastUsage,
        conversationId: obj.conversation_id,
      }
    }
  }

  return {
    push(chunk) {
      pending += String(chunk ?? '')
      let idx = pending.indexOf('\n')
      while (idx !== -1) {
        const line = pending.slice(0, idx).trim()
        pending = pending.slice(idx + 1)
        consumeLine(line)
        idx = pending.indexOf('\n')
      }
    },
    finish() {
      const tail = pending.trim()
      pending = ''
      if (tail) consumeLine(tail)
      if (!result) {
        return {
          status: errors.length > 0 ? 'ERROR' : (outputBuffer || rawFallback ? 'SUCCESS' : 'EMPTY'),
          response: outputBuffer || rawFallback.trim(),
          structuredOutput: undefined,
          error: errors.join('\n') || undefined,
          usage: lastUsage,
          conversationId,
          thinkingText: thinkingBuffer,
        }
      }
      return { ...result, thinkingText: thinkingBuffer }
    },
  }
}

/** 构造官方 agy CLI 参数 */
export function buildAgyArgs({
  prompt,
  model = '',
  effort = '',
  readOnly = true,
  conversationId = '',
  jsonSchema = null,
  timeoutMs = 300_000,
  addDirs = [],
  skipPermissions = false,
}) {
  const args = [
    '-p', String(prompt ?? ''),
    '--output-format', 'stream-json',
    '--disable-slash-commands',
  ]
  const resolved = reconcileModelEffort(model, effort)
  if (resolved.model) args.push('--model', resolved.model)
  if (resolved.effortFlag) args.push('--effort', resolved.effortFlag)
  if (conversationId) args.push('--conversation', conversationId)

  const settingsObj = { showThinking: true, verbosity: 'high' }
  if (readOnly) {
    settingsObj.artifactReviewPolicy = 'always-proceed'
    settingsObj.permissions = {
      deny: READ_ONLY_DENY_TOOLS.map(name => `${name}(*)`),
    }
  }
  args.push('--settings', JSON.stringify(settingsObj))

  if (jsonSchema) {
    args.push('--json-schema', typeof jsonSchema === 'string' ? jsonSchema : JSON.stringify(jsonSchema))
  }
  if (!readOnly && skipPermissions) {
    args.push('--dangerously-skip-permissions')
  }
  for (const dir of addDirs) {
    if (typeof dir === 'string' && dir.trim()) args.push('--add-dir', dir.trim())
  }
  const timeoutSec = Math.max(15, Math.ceil((timeoutMs || 300_000) / 1000))
  args.push('--print-timeout', `${timeoutSec}s`)
  return { args, model: resolved.model, effort: resolved.displayEffort }
}

/**
 * 运行一次官方 agy CLI 调用，实时回调思考/工具/输出流事件。
 */
export async function runAgyCall({
  overrideCmd = '',
  proxyUrl = '',
  cwd,
  prompt,
  model = '',
  effort = '',
  readOnly = true,
  conversationId = '',
  jsonSchema = null,
  timeoutMs = 300_000,
  addDirs = [],
  skipPermissions = false,
  signal,
  onEvent = () => {},
  onAbortRegister = () => {},
}) {
  const binary = await resolveAgyBinary(overrideCmd, proxyUrl)
  const env = buildAgyEnv(process.env, proxyUrl)
  const { args, model: usedModel, effort: usedEffort } = buildAgyArgs({
    prompt,
    model,
    effort,
    readOnly,
    conversationId,
    jsonSchema,
    timeoutMs,
    addDirs,
    skipPermissions,
  })

  return new Promise((resolve, reject) => {
    let child
    let stderr = ''
    let settled = false
    let aborted = false

    const parser = createStreamJsonParser(onEvent)

    const killChild = (reason) => {
      if (!child || settled) return
      aborted = reason === 'abort'
      try { child.kill('SIGTERM') } catch {}
      const killer = setTimeout(() => {
        try { child.kill('SIGKILL') } catch {}
      }, 2500)
      killer.unref?.()
    }

    onAbortRegister(() => killChild('abort'))

    if (signal?.aborted) {
      reject(Object.assign(new Error('本次调用已被中止。'), { kind: 'aborted' }))
      return
    }
    const onSignalAbort = () => killChild('abort')
    signal?.addEventListener?.('abort', onSignalAbort, { once: true })

    const watchdog = setTimeout(() => {
      onEvent({ kind: 'stderr', text: `运行超过 ${Math.round((timeoutMs + 30_000) / 1000)} 秒，已自动终止。` })
      killChild('timeout')
    }, timeoutMs + 30_000)
    watchdog.unref?.()

    try {
      child = spawn(binary, args, {
        cwd: cwd || process.cwd(),
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (err) {
      clearTimeout(watchdog)
      signal?.removeEventListener?.('abort', onSignalAbort)
      reject(new Error(diagnoseAgyError(err?.message).hint))
      return
    }

    child.stdout?.on('data', chunk => {
      parser.push(chunk.toString('utf8'))
    })
    child.stderr?.on('data', chunk => {
      const text = chunk.toString('utf8')
      stderr += text
      const trimmed = text.trim()
      if (trimmed) onEvent({ kind: 'stderr', text: trimmed })
    })

    const finalize = (exitCode, spawnErr) => {
      if (settled) return
      settled = true
      clearTimeout(watchdog)
      signal?.removeEventListener?.('abort', onSignalAbort)
      const parsed = parser.finish()
      if (aborted) {
        reject(Object.assign(new Error('本次调用已按您的要求中止。'), { kind: 'aborted', partial: parsed }))
        return
      }
      if (spawnErr) {
        const diag = diagnoseAgyError(spawnErr.message)
        reject(Object.assign(new Error(diag.hint), { kind: diag.kind }))
        return
      }
      if (parsed.status === 'ERROR' || (exitCode !== 0 && !parsed.response && !parsed.structuredOutput)) {
        const rawErr = parsed.error || stderr || `agy 异常退出（退出码 ${exitCode}）`
        const diag = diagnoseAgyError(rawErr)
        reject(Object.assign(new Error(diag.hint), { kind: diag.kind, rawError: rawErr }))
        return
      }
      if (parsed.status === 'EMPTY' && !parsed.response && !parsed.structuredOutput) {
        const diag = diagnoseAgyError(stderr || 'agy 未返回任何内容')
        reject(Object.assign(new Error(diag.hint), { kind: diag.kind }))
        return
      }
      resolve({
        ...parsed,
        model: usedModel || 'CLI默认',
        effort: usedEffort,
        stderr: stderr.trim(),
      })
    }

    child.on('error', err => finalize(-1, err))
    child.on('close', code => finalize(code ?? -1, null))
  })
}
