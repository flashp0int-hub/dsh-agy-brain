/*
 * 反重力决策大脑 — 共享常量、安全探测、错误分类、SemVer 与防双写互斥锁。
 * 零外部依赖，可直接被 Node 运行时与单测导入。
 */
import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

export const PACKAGE_NAME = 'dsh-agy-brain'
export const CONFIG_ENTRY_ID = 'agy-brain-config'
export const RUNTIME_SERVICE = 'agyBrainState'
export const ROUTE_PREFIX = '/api/agy-brain'
export const GITHUB_REPO = 'flashp0int-hub/dsh-agy-brain'
export const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`
export const GITHUB_RAW_PKG = `https://raw.githubusercontent.com/${GITHUB_REPO}/main/package.json`

export const AGY_EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh', 'max']
export const BRAIN_TOOLS = ['agy_decide', 'agy_review', 'agy_execute']

/** DSH 常见改文件工具名，用于脏标记与防双写互斥锁 */
export const FILE_MUTATING_TOOLS = new Set([
  'write', 'edit', 'apply_patch', 'patch', 'replace',
  'write_file', 'edit_file', 'create_file', 'delete_file',
  'multi_replace_file_content', 'replace_file_content', 'sed_file', 'str_replace',
])
export const SHELL_TOOLS = new Set(['bash', 'shell', 'exec', 'terminal', 'run_command', 'execute'])
export const MUTATING_TOOLS = new Set([...FILE_MUTATING_TOOLS, ...SHELL_TOOLS])

/** 只读模式下通过官方 --settings 禁止 agy 写入与执行命令（避免误改文件或卡在计划确认） */
export const READ_ONLY_DENY_TOOLS = [
  'write_to_file',
  'write_file',
  'replace_file_content',
  'multi_replace_file_content',
  'sed_file',
  'notebook_edit',
  'notebook_execution',
  'run_command',
  'send_command_input',
  'delete_knowledge',
  'generate_image',
  'browser_click_element',
  'browser_input',
  'browser_drag_pixel_to_pixel',
  'execute_browser_javascript',
  'click_browser_pixel',
]

export const MAX_TRACKED_ROOTS = 64

/** 安全读取 Cordis 服务；服务不存在或未来版本改动时绝不抛错 */
export function safeGet(ctx, name) {
  if (!ctx || typeof ctx !== 'object') return undefined
  try {
    if (typeof ctx.get === 'function') return ctx.get(name)
    return ctx[name]
  } catch {
    return undefined
  }
}

/** 安全注册副作用；失败仅记日志不拖垮宿主 */
export function safeEffect(ctx, fn, label) {
  try {
    if (typeof ctx?.effect === 'function') {
      return ctx.effect(fn, label)
    }
    const dispose = fn()
    return typeof dispose === 'function' ? dispose : () => {}
  } catch (err) {
    logWarn(ctx, `隔离保护：${label} 挂载失败，已安全降级`, err)
    return () => {}
  }
}

/** 安全写告警日志 */
export function logWarn(ctx, msg, err) {
  try {
    const logger = safeGet(ctx, 'logger')
    const detail = err ? ` (${err?.message ?? String(err)})` : ''
    if (typeof logger?.warn === 'function') logger.warn(`[dsh-agy-brain] ${msg}${detail}`)
  } catch {}
}

/** 有界 Map 写入，防止长驻内存膨胀 */
export function boundedSet(map, key, value, limit = MAX_TRACKED_ROOTS) {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  while (map.size > limit) {
    const first = map.keys().next().value
    if (first === undefined) break
    map.delete(first)
  }
}

/** 规范化路径（容忍尚不存在的目录） */
export function canonicalPath(raw) {
  if (typeof raw !== 'string' || raw.trim().length === 0) return process.cwd()
  const abs = resolve(raw.trim())
  try {
    return realpathSync(abs)
  } catch {
    return abs
  }
}

/** 向上寻找最近的 Git 根目录 */
export function findRepoRootSync(startDir) {
  let current = canonicalPath(startDir)
  for (let i = 0; i < 40; i += 1) {
    if (existsSync(join(current, '.git'))) return current
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return null
}

/** 常见本机官方 agy 安装位置（不改任何系统文件） */
export function agyCandidatePaths(overrideCmd) {
  const candidates = []
  const custom = typeof overrideCmd === 'string' ? overrideCmd.trim() : ''
  if (custom.length > 0) candidates.push(custom)
  if (process.env.AGY_BIN) candidates.push(process.env.AGY_BIN)
  candidates.push('agy')
  const home = homedir()
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local')
    candidates.push(join(localApp, 'agy', 'bin', 'agy.exe'))
  } else {
    candidates.push(join(home, '.local', 'bin', 'agy'))
    candidates.push('/opt/homebrew/bin/agy')
    candidates.push('/usr/local/bin/agy')
  }
  return [...new Set(candidates)]
}

/** 构造传给官方 agy 子进程的干净环境：剥离宿主模型密钥，按需附加代理 */
export function buildAgyEnv(baseEnv = process.env, proxyUrl = '') {
  const env = {}
  const STRIP_RE = /^(OPENAI|ANTHROPIC|DEEPSEEK|AZURE_OPENAI|GEMINI|GOOGLE_API|GOOGLE_GENAI|DASHSCOPE|MOONSHOT|ZHIPU|MINIMAX|QIANFAN|VOLC|DSH_API|DSH_TOKEN)_/i
  const STRIP_EXACT = new Set([
    'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'DEEPSEEK_API_KEY',
    'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'API_KEY', 'AUTH_TOKEN',
  ])
  for (const [k, v] of Object.entries(baseEnv ?? {})) {
    if (typeof v !== 'string') continue
    if (STRIP_EXACT.has(k) || STRIP_RE.test(k)) continue
    env[k] = v
  }
  // 确保 ~/.local/bin 在 PATH 中
  const localBin = join(homedir(), '.local', 'bin')
  if (process.platform !== 'win32' && !String(env.PATH ?? '').split(':').includes(localBin)) {
    env.PATH = `${localBin}:${env.PATH ?? '/usr/local/bin:/usr/bin:/bin'}`
  }
  const proxy = typeof proxyUrl === 'string' ? proxyUrl.trim() : ''
  if (proxy.length > 0) {
    env.HTTP_PROXY = proxy
    env.HTTPS_PROXY = proxy
    env.ALL_PROXY = proxy
    env.http_proxy = proxy
    env.https_proxy = proxy
    env.all_proxy = proxy
    env.NO_PROXY = env.NO_PROXY || 'localhost,127.0.0.1,::1'
    env.no_proxy = env.no_proxy || 'localhost,127.0.0.1,::1'
  }
  return env
}

/** 把模型 ID 与思考强度协调好：如果模型名本身已带强度后缀（如 -high/-xhigh），不再重复传 --effort */
export function reconcileModelEffort(modelId, effort) {
  const m = typeof modelId === 'string' ? modelId.trim() : ''
  const e = typeof effort === 'string' ? effort.trim().toLowerCase() : ''
  const suffixMatch = /-(none|low|medium|high|xhigh|max)$/i.exec(m)
  const effectiveEffort = suffixMatch
    ? suffixMatch[1].toLowerCase()
    : (AGY_EFFORTS.includes(e) ? e : '')
  return {
    model: m,
    /** 仅当模型 ID 未自带后缀时才下发 --effort，避免 CLI 参数冲突 */
    effortFlag: suffixMatch ? '' : effectiveEffort,
    displayEffort: effectiveEffort,
  }
}

/** 解析 `agy models` 的制表符/空白分隔输出 */
export function parseAgyModels(stdout) {
  const list = []
  const seen = new Set()
  for (const rawLine of String(stdout ?? '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || /^fetching\b/i.test(line) || /^error\b/i.test(line)) continue
    const parts = line.split(/\t+/)
    let id = ''
    let label = ''
    if (parts.length >= 2) {
      id = parts[0].trim()
      label = parts.slice(1).join(' ').trim()
    } else {
      const m = /^([A-Za-z0-9][A-Za-z0-9._:/-]+)(?:\s+(.+))?$/.exec(line)
      if (!m) continue
      id = m[1]
      label = (m[2] ?? '').trim()
    }
    if (!id || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{1,80}$/.test(id)) continue
    if (seen.has(id)) continue
    seen.add(id)
    list.push({ id, label: label || id })
  }
  return list
}

/** 解析 `agy usage` 输出 */
export function parseAgyUsage(stdout) {
  const rows = []
  for (const rawLine of String(stdout ?? '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const parts = line.split(/\t+/).map(s => s.trim())
    if (parts.length >= 3) {
      rows.push({
        group: parts[0],
        metric: parts[1],
        remaining: parts[2],
        resetAt: parts[3] ?? '',
      })
    }
  }
  return rows
}

/** 通俗中文错误诊断（帮用户快速分辨登录、地区、限流、未安装等情况） */
export function diagnoseAgyError(text) {
  const msg = String(text ?? '')
  if (/ENOENT|not found|cannot resolve/i.test(msg)) {
    return { kind: 'missing', hint: '未找到谷歌官方 agy 命令行工具。请确认已安装到 ~/.local/bin/agy，或在设置中填写完整路径。' }
  }
  if (/authentication required|not logged in|please sign in|unauthenticated|login required/i.test(msg)) {
    return { kind: 'auth', hint: 'agy 尚未登录谷歌账号。请在系统终端运行一次 `agy login` 完成浏览器授权后重试。' }
  }
  if (/user location is not supported|region|country/i.test(msg)) {
    return { kind: 'region', hint: '当前网络出口地区暂不支持访问谷歌模型。请在插件设置里填入可用代理地址，或检查您的网络节点。' }
  }
  if (/429|rate.?limit|quota|exhausted|too many requests/i.test(msg)) {
    return { kind: 'quota', hint: '触发了谷歌官方频率或额度限制。可稍等片刻再试，或在面板中查看剩余额度。' }
  }
  if (/print_timeout|deadline_exceeded|timed?\s*out/i.test(msg)) {
    return { kind: 'timeout', hint: 'agy 等待超时，已自动安全终止。可拆小任务、降低思考深度或重试。' }
  }
  if (/aborted|cancelled|canceled|sigterm|sigkill/i.test(msg)) {
    return { kind: 'aborted', hint: '本次调用已按您的要求中止。' }
  }
  return { kind: 'unknown', hint: msg.slice(0, 300) || '未知错误，请展开日志查看详情。' }
}

/** 纯 JS SemVer 2.0 解析与比较（免外部依赖） */
export function parseSemver(input) {
  const cleaned = String(input ?? '').trim().replace(/^v/i, '')
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(cleaned)
  if (!m) return null
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split('.') : [],
  }
}

export function compareSemver(a, b) {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) return null
  for (const k of ['major', 'minor', 'patch']) {
    if (pa[k] !== pb[k]) return pa[k] - pb[k]
  }
  if (pa.pre.length === 0 && pb.pre.length === 0) return 0
  if (pa.pre.length === 0) return 1
  if (pb.pre.length === 0) return -1
  for (let i = 0; i < Math.max(pa.pre.length, pb.pre.length); i += 1) {
    const x = pa.pre[i]
    const y = pb.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const xn = /^\d+$/.test(x)
    const yn = /^\d+$/.test(y)
    if (xn && yn) {
      if (Number(x) !== Number(y)) return Number(x) - Number(y)
    } else if (xn !== yn) {
      return xn ? -1 : 1
    } else if (x !== y) {
      return x < y ? -1 : 1
    }
  }
  return 0
}

/**
 * 工作区写互斥锁：防止 DSH 执行模型与 agy_execute「临时出手」同时改写同一目录互相覆盖。
 */
export function createWorkspaceLock() {
  /** key -> { owner: 'dsh'|'agy', count: number, since: number, label: string } */
  const locks = new Map()

  function keyOf(dir) {
    const repo = findRepoRootSync(dir)
    return canonicalPath(repo || dir)
  }

  function acquire(dir, owner, label = '') {
    const key = keyOf(dir)
    const cur = locks.get(key)
    if (cur && cur.owner !== owner) {
      const who = cur.owner === 'agy' ? '反重力大脑（临时出手）' : 'DSH 执行模型'
      return { ok: false, key, holder: cur, message: `防冲突保护：${who} 正在修改当前工作区（${cur.label || '文件操作'}），请等待其完成后再继续，避免两边互相覆盖。` }
    }
    if (cur) {
      cur.count += 1
      cur.label = label || cur.label
      return { ok: true, key, release: () => release(key, owner) }
    }
    locks.set(key, { owner, count: 1, since: Date.now(), label })
    return { ok: true, key, release: () => release(key, owner) }
  }

  function release(key, owner) {
    const cur = locks.get(key)
    if (!cur || cur.owner !== owner) return
    cur.count -= 1
    if (cur.count <= 0) locks.delete(key)
  }

  function status(dir) {
    if (dir) return locks.get(keyOf(dir)) ?? null
    return Object.fromEntries([...locks.entries()])
  }

  return { acquire, status, keyOf }
}
