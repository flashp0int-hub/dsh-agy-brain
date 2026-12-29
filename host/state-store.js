/*
 * 反重力决策大脑 — 原子化本地状态存储（~/.dsh/dsh-agy-brain/state.json）。
 * 绝不保存任何账号令牌、API Key 或敏感凭据；仅存会话开关、续接会话 ID 与验收闸门状态。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export function resolveStateFile() {
  return join(homedir(), '.dsh', 'dsh-agy-brain', 'state.json')
}

function emptyState() {
  return {
    version: 1,
    /** sessionId -> { enabled?: boolean, allowExecute?: boolean, model?: string, effort?: string, agyConversationId?: string, agyTurns?: number, updatedAt: number } */
    sessions: {},
    /** sessionId -> { dirtyCwds: string[], rounds: number, stalled: boolean, accepted: boolean, verdict?: string, summary?: string, findings: [], updatedAt: number } */
    gates: {},
    /** sessionId -> { cwd: string, baseHead: string } */
    bases: {},
    /** 缓存的检查更新结果 */
    updateCheck: null,
  }
}

export function createStateStore(options = {}) {
  const filePath = options.stateFile === null ? null : (options.stateFile || resolveStateFile())
  let data = emptyState()

  function loadFromDisk() {
    if (!filePath || !existsSync(filePath)) return
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
      if (parsed && typeof parsed === 'object') {
        data = {
          version: 1,
          sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
          gates: parsed.gates && typeof parsed.gates === 'object' ? parsed.gates : {},
          bases: parsed.bases && typeof parsed.bases === 'object' ? parsed.bases : {},
          updateCheck: parsed.updateCheck ?? null,
        }
      }
    } catch {
      // 文件损坏时保留空状态，下次写入自动自愈
      data = emptyState()
    }
  }

  let flushTimer = null
  function flushNow() {
    if (flushTimer) {
      clearTimeout(flushTimer)
      flushTimer = null
    }
    if (!filePath) return
    try {
      // 最多保留最近 120 个会话，避免状态文件无限膨胀
      for (const bucket of ['sessions', 'gates', 'bases']) {
        const entries = Object.entries(data[bucket] ?? {})
        if (entries.length > 120) {
          entries.sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0))
          data[bucket] = Object.fromEntries(entries.slice(0, 120))
        }
      }
      mkdirSync(dirname(filePath), { recursive: true })
      const tmp = `${filePath}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
      renameSync(tmp, filePath)
    } catch {}
  }

  function scheduleFlush() {
    if (!filePath || flushTimer) return
    flushTimer = setTimeout(flushNow, 120)
    if (typeof flushTimer.unref === 'function') flushTimer.unref()
  }

  loadFromDisk()

  return {
    snapshot: () => structuredClone(data),
    getSession: (id) => (id ? (data.sessions[id] ?? {}) : {}),
    patchSession(id, patch) {
      if (!id) return {}
      const prev = data.sessions[id] ?? {}
      const next = { ...prev, ...patch, updatedAt: Date.now() }
      for (const k of Object.keys(next)) {
        if (next[k] === undefined) delete next[k]
      }
      data.sessions[id] = next
      scheduleFlush()
      return next
    },
    clearSessionMemory(id) {
      if (!id) return
      const prev = data.sessions[id] ?? {}
      data.sessions[id] = { ...prev, agyConversationId: undefined, agyTurns: 0, updatedAt: Date.now() }
      delete data.sessions[id].agyConversationId
      scheduleFlush()
    },
    getGate: (id) => (id ? data.gates[id] : undefined),
    setGate(id, gate) {
      if (!id) return
      if (!gate) delete data.gates[id]
      else data.gates[id] = { ...gate, updatedAt: Date.now() }
      scheduleFlush()
    },
    getBase: (key) => (key ? data.bases[key] : undefined),
    setBase(key, value) {
      if (!key) return
      if (!value) delete data.bases[key]
      else data.bases[key] = { ...value, updatedAt: Date.now() }
      scheduleFlush()
    },
    getUpdateCheck: () => data.updateCheck,
    setUpdateCheck(info) {
      data.updateCheck = info
      scheduleFlush()
    },
    flushNow,
    dispose() {
      flushNow()
    },
  }
}
