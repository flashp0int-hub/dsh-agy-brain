/*
 * 反重力决策大脑 — 安全本地回环 MCP 工具桥接器。
 *
 * 安全铁律（严守「一定要注意安全」）：
 * 1. 仅监听 127.0.0.1 随机高端口（绝不对局域网/公网开放）；
 * 2. 每次规划调用现生成 256-bit 一次性随机 Bearer 令牌，恒定时间比对；
 * 3. 校验 Host 头仅限回环地址（防 DNS 重绑定攻击）；
 * 4. 自动排除 agy_* 工具防无限递归；
 * 5. 默认仅放行只读工具给规划阶段，写入/命令/外发类敏感工具默认拦截（需用户显式打开开关）；
 * 6. 工具返回结果自动脱敏明显密钥特征，且本次调用结束立刻关闭销毁端口。
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import { BRAIN_TOOLS } from './shared.js'

const MAX_BODY_BYTES = 128 * 1024
const TOOL_CALL_TIMEOUT_MS = 30_000
const MAX_OUTPUT_CHARS = 24_000

const DANGEROUS_NAME_RE = /(write|edit|delete|remove|unlink|rmdir|rm_|create|patch|replace|sed|bash|shell|exec|terminal|command|run_|kill|send|post|put|publish|upload|push|install|uninstall|update|clear|reset|modify|move|rename|mkdir|chmod|chown|commit|merge|deploy|approve|pay|transfer|buy)/i
const READONLY_HINT_RE = /^(read|view|list|ls|find|grep|search|glob|stat|cat|head|tail|info|status|get_|fetch_|query|mem|memory|check|diff|log|history|outline|symbol|inspect|describe|count|show|browse|lookup|resolve)/i

/** 对明显密钥/令牌做安全脱敏，避免意外回传给模型 */
export function redactSecrets(text) {
  return String(text ?? '')
    .replace(/\b(sk-[A-Za-z0-9_-]{16,})\b/g, '[已脱敏密钥]')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{16,})\b/g, '[已脱敏GitHub令牌]')
    .replace(/\b(AIza[A-Za-z0-9_-]{20,})\b/g, '[已脱敏Google密钥]')
    .replace(/\b(ya29\.[A-Za-z0-9._-]{20,})\b/g, '[已脱敏OAuth令牌]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{20,}/gi, '$1[已脱敏令牌]')
}

/** 严格判断一个 DSH 工具是否属于只读安全工具 */
export function isReadOnlyDshTool(toolDef) {
  const name = String(toolDef?.name ?? '').trim()
  if (!name) return false
  if (BRAIN_TOOLS.includes(name)) return false
  // 命中危险关键词一律判定为非只读
  if (DANGEROUS_NAME_RE.test(name)) return false
  // 明确声明只读语义的优先放行
  if (toolDef?.readOnly === true || toolDef?.annotations?.readOnlyHint === true) return true
  if (READONLY_HINT_RE.test(name)) return true
  // 未能明确证明只读的，按 fail-closed 原则视为需授权工具
  return false
}

/** 把 DSH 工具执行结果压平为 MCP text 内容数组并脱敏 */
function formatToolResult(raw) {
  let text = ''
  if (typeof raw === 'string') {
    text = raw
  } else if (Array.isArray(raw?.content)) {
    text = raw.content
      .map(c => (c?.type === 'text' ? String(c.text ?? '') : JSON.stringify(c)))
      .join('\n')
  } else if (typeof raw?.text === 'string') {
    text = raw.text
  } else {
    try { text = JSON.stringify(raw, null, 2) } catch { text = String(raw ?? '') }
  }
  const redacted = redactSecrets(text)
  return redacted.length > MAX_OUTPUT_CHARS
    ? redacted.slice(0, MAX_OUTPUT_CHARS) + '\n…（结果过长已截断）'
    : redacted
}

function constantTimeEquals(a, b) {
  const ba = Buffer.from(String(a ?? ''), 'utf8')
  const bb = Buffer.from(String(b ?? ''), 'utf8')
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

/** 安全提取 JSON Schema */
function normalizeInputSchema(toolDef) {
  const schema = toolDef?.parameters ?? toolDef?.inputSchema
  if (schema && typeof schema === 'object' && schema.type === 'object') {
    return schema
  }
  return { type: 'object', properties: {} }
}

/**
 * 启动一枚短生命周期的本地回环 MCP 桥接服务器。
 * 调用方必须在 finally 里调用 close() 立即销毁端口。
 */
export async function startDshMcpBridge({
  tools = [],
  executeTool,
  allowMutatingTools = false,
  onToolCall = () => {},
}) {
  const token = randomBytes(32).toString('hex')
  const allowedTools = new Map()
  for (const def of Array.isArray(tools) ? tools : []) {
    const name = String(def?.name ?? '').trim()
    if (!name || BRAIN_TOOLS.includes(name)) continue
    const readOnly = isReadOnlyDshTool(def)
    if (!readOnly && !allowMutatingTools) continue
    allowedTools.set(name, { def, readOnly })
  }

  let serverPort = 0

  const server = http.createServer((req, res) => {
    const sendJson = (status, obj) => {
      if (res.writableEnded) return
      const payload = JSON.stringify(obj)
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      })
      res.end(payload)
    }

    // 1. 仅允许回环 Host 头（防 DNS 重绑定）
    const host = String(req.headers.host ?? '')
    if (host !== `127.0.0.1:${serverPort}` && host !== `localhost:${serverPort}`) {
      sendJson(403, { error: 'forbidden-host' })
      return
    }
    // 2. 一次性强随机 Bearer 令牌恒定时间校验
    if (!constantTimeEquals(req.headers.authorization, `Bearer ${token}`)) {
      sendJson(401, { error: 'unauthorized' })
      return
    }
    if (req.method !== 'POST') {
      sendJson(405, { error: 'method-not-allowed' })
      return
    }

    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        sendJson(413, { error: 'payload-too-large' })
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', async () => {
      let msg
      try {
        msg = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
      } catch {
        sendJson(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON' } })
        return
      }
      const reply = (result) => sendJson(200, { jsonrpc: '2.0', id: msg.id, result })
      const replyErr = (code, message) => sendJson(200, { jsonrpc: '2.0', id: msg.id, error: { code, message } })

      if (msg.method === 'initialize') {
        return reply({
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'dsh-agy-brain-bridge', version: '0.2.0' },
        })
      }
      if (msg.method === 'notifications/initialized' || msg.method === 'notifications/roots/list_changed') {
        res.writeHead(202)
        res.end()
        return
      }
      if (msg.method === 'tools/list') {
        const list = [...allowedTools.values()].map(({ def, readOnly }) => ({
          name: def.name,
          description: `${readOnly ? '[DSH只读工具] ' : '[DSH敏感工具] '}${String(def.description ?? '').slice(0, 600)}`,
          inputSchema: normalizeInputSchema(def),
        }))
        return reply({ tools: list })
      }
      if (msg.method === 'tools/call') {
        const name = String(msg.params?.name ?? '')
        const args = msg.params?.arguments ?? {}
        const entry = allowedTools.get(name)
        if (!entry) {
          return reply({
            isError: true,
            content: [{ type: 'text', text: `安全拦截：工具「${name}」未获准在当前阶段调用。如需改文件或运行命令，请把它编排进执行计划交由 DSH 执行模型处理。` }],
          })
        }
        onToolCall({ phase: 'start', name, args, readOnly: entry.readOnly })
        try {
          const out = await Promise.race([
            executeTool(name, args, entry.def),
            new Promise((_, reject) => setTimeout(() => reject(new Error('工具调用超时（30s）')), TOOL_CALL_TIMEOUT_MS).unref?.()),
          ])
          const text = formatToolResult(out)
          onToolCall({ phase: 'done', name, args, readOnly: entry.readOnly, ok: true, preview: text.slice(0, 160) })
          return reply({ content: [{ type: 'text', text }] })
        } catch (err) {
          const message = redactSecrets(err?.message ?? String(err))
          onToolCall({ phase: 'done', name, args, readOnly: entry.readOnly, ok: false, preview: message.slice(0, 160) })
          return reply({ isError: true, content: [{ type: 'text', text: `DSH 工具执行失败：${message}` }] })
        }
      }
      if (msg.id !== undefined) return reply({})
      res.writeHead(202)
      res.end()
    })
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      serverPort = server.address().port
      resolve()
    })
  })

  return {
    url: `http://127.0.0.1:${serverPort}/mcp`,
    port: serverPort,
    token,
    exposedCount: allowedTools.size,
    exposedNames: [...allowedTools.keys()],
    mcpServerConfig: {
      type: 'http',
      name: 'dsh-tools',
      url: `http://127.0.0.1:${serverPort}/mcp`,
      headers: [{ name: 'Authorization', value: `Bearer ${token}` }],
    },
    close: () => new Promise((resolve) => {
      try {
        server.closeAllConnections?.()
        server.close(() => resolve())
      } catch {
        resolve()
      }
    }),
  }
}
