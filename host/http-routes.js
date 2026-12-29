/*
 * 反重力决策大脑 — 带鉴权的 HTTP 与 SSE 实时流路由（/api/agy-brain/*）。
 *
 * 鉴权策略（对齐 DSH 0.4.0 契约）：
 * - 不声明 auth: 'anonymous'，继承宿主默认 auth: 'required'；
 * - 收到第 3 参 peer 时仅允许 owner 放行（拒绝 share-viewer 等非 owner 主体）；
 * - 仅在旧宿主未传入 peer 时退回本机回环地址兜底（fail-closed）。
 */
import { ROUTE_PREFIX, safeGet } from './shared.js'

const MAX_BODY_BYTES = 32 * 1024

export function isLoopback(addr) {
  const s = String(addr ?? '').trim()
  return s === '127.0.0.1' || s === '::1' || s === '::ffff:127.0.0.1'
}

export function isAuthorized(req, peer) {
  if (peer !== undefined && peer !== null) {
    return peer?.principal?.kind === 'owner'
  }
  const remote = req?.socket?.remoteAddress ?? req?.connection?.remoteAddress
  if (!isLoopback(remote)) return false
  const origin = req?.headers?.origin
  if (origin) {
    try {
      const host = new URL(origin).hostname
      if (host !== '127.0.0.1' && host !== 'localhost' && host !== '[::1]') return false
    } catch {
      return false
    }
  }
  return true
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(body)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new Error('请求 JSON 格式无效'))
      }
    })
    req.on('error', reject)
  })
}

export function createBrainHttpHandler({ ctx, bridge }) {
  const handler = async (req, res, peer) => {
    if (!isAuthorized(req, peer)) {
      sendJson(res, 403, { ok: false, error: 'forbidden', message: '仅限本机所有者操作。' })
      return
    }
    let url
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1')
    } catch {
      sendJson(res, 400, { ok: false, error: 'bad-url', message: '无效请求地址' })
      return
    }
    const sub = url.pathname.startsWith(ROUTE_PREFIX)
      ? url.pathname.slice(ROUTE_PREFIX.length)
      : url.pathname
    const action = sub.replace(/^\/+|\/+$/g, '')
    const sessionId = url.searchParams.get('sessionId') || ''

    try {
      // GET /stream — SSE 实时推送思考/工具/执行输出
      if (req.method === 'GET' && action === 'stream') {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-store',
          'connection': 'keep-alive',
          'x-accel-buffering': 'no',
          'x-content-type-options': 'nosniff',
        })
        const sendEvent = (eventName, payload) => {
          if (res.writableEnded || res.destroyed) return
          res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`)
        }
        sendEvent('snapshot', bridge.getSnapshot(sessionId))
        const off = bridge.subscribeTrace(sessionId, (payload) => sendEvent('trace', payload))
        const ping = setInterval(() => {
          if (res.writableEnded || res.destroyed) return
          res.write(': ping\n\n')
        }, 15_000)
        ping.unref?.()
        const cleanup = () => {
          clearInterval(ping)
          off()
        }
        req.on('close', cleanup)
        req.on('error', cleanup)
        return
      }

      // GET /status — 完整状态快照（面板 + 设置页 + 胶囊共用）
      if (req.method === 'GET' && (action === '' || action === 'status')) {
        sendJson(res, 200, bridge.getStatus(sessionId))
        return
      }

      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed', message: '不支持的请求方式' })
        return
      }

      const body = await readJsonBody(req)
      const targetSession = typeof body.sessionId === 'string' ? body.sessionId : sessionId

      if (action === 'config') {
        await bridge.updateConfig(body, targetSession)
        sendJson(res, 200, bridge.getStatus(targetSession))
        return
      }

      if (action === 'probe') {
        const health = await bridge.probeHealth(true)
        sendJson(res, 200, { ok: true, health, status: bridge.getStatus(targetSession) })
        return
      }

      if (action === 'action') {
        const result = await bridge.performAction(body.action, targetSession)
        sendJson(res, 200, { ok: true, result, status: bridge.getStatus(targetSession) })
        return
      }

      if (action === 'update-check') {
        const info = await bridge.checkUpdates()
        sendJson(res, 200, { ok: true, update: info, status: bridge.getStatus(targetSession) })
        return
      }

      if (action === 'update-apply') {
        const result = await bridge.applyUpdate()
        sendJson(res, 200, { ok: result.ok, result, status: bridge.getStatus(targetSession) })
        return
      }

      sendJson(res, 404, { ok: false, error: 'unknown-action', message: `未知接口：${action}` })
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: 'internal', message: err?.message ?? String(err) })
      } else {
        try { res.destroy() } catch {}
      }
    }
  }

  return { handler, route: { kind: 'prefix', path: ROUTE_PREFIX, handler } }
}

/** 从上下文安全读取 DSH 宿主版本 */
export function detectHostCompat(ctx) {
  return {
    webServer: Boolean(safeGet(ctx, 'webServer')),
    tools: Boolean(safeGet(ctx, 'tools')),
    sessions: Boolean(safeGet(ctx, 'sessions')),
    agents: Boolean(safeGet(ctx, 'agents')),
    subagents: Boolean(safeGet(ctx, 'subagents')),
    promptContext: Boolean(safeGet(ctx, 'systemPrompt') || safeGet(ctx, 'promptContext')),
    toolRestrict: typeof safeGet(ctx, 'tools')?.restrict === 'function',
  }
}
