/*
 * 反重力决策大脑 — 工作区变更采集器（支持 Git 仓库 diff 与非 Git 目录指纹/快照）。
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { promisify } from 'node:util'
import { canonicalPath, findRepoRootSync } from './shared.js'

const execFileAsync = promisify(execFile)
const MAX_DIFF_BYTES = 160 * 1024
const MAX_SNAPSHOT_FILES = 60
const IGNORE_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.cache', '__pycache__', '.DS_Store'])

async function git(cwd, args, timeout = 12_000) {
  try {
    const { stdout } = await execFileAsync('git', ['-c', 'core.quotepath=false', ...args], {
      cwd,
      timeout,
      maxBuffer: 4 * 1024 * 1024,
    })
    return { ok: true, stdout }
  } catch (err) {
    return { ok: false, stdout: String(err?.stdout ?? ''), stderr: String(err?.stderr ?? err?.message ?? '') }
  }
}

function clipBytes(text, limit = MAX_DIFF_BYTES) {
  const buf = Buffer.from(String(text ?? ''), 'utf8')
  if (buf.length <= limit) return { text: String(text ?? ''), truncated: false }
  return {
    text: buf.subarray(0, limit).toString('utf8') + '\n\n...（改动内容过长，已截断尾部，可指定 scope: "repo" 让大脑按需查阅文件）',
    truncated: true,
  }
}

/** 获取当前 Git HEAD（非 Git 返回 null） */
export async function getGitHead(cwd) {
  const root = findRepoRootSync(cwd)
  if (!root) return null
  const r = await git(root, ['rev-parse', 'HEAD'])
  return r.ok ? r.stdout.trim() : ''
}

/** 计算轻量工作区指纹（只读命令运行前后比对，避免把只读 shell 误判成改动文件） */
export async function workspaceFingerprint(cwd) {
  const root = findRepoRootSync(cwd)
  if (root) {
    const head = await git(root, ['rev-parse', 'HEAD'])
    const status = await git(root, ['status', '--porcelain', '-uall'])
    const diff = await git(root, ['diff', '--stat'])
    const raw = `${head.stdout}\n---\n${status.stdout}\n---\n${diff.stdout}`
    return createHash('sha1').update(raw).digest('hex')
  }
  const dir = canonicalPath(cwd)
  const items = []
  walkFiles(dir, dir, items, 80)
  items.sort((a, b) => a.rel.localeCompare(b.rel))
  const raw = items.map(i => `${i.rel}:${i.size}:${Math.floor(i.mtime)}`).join('\n')
  return createHash('sha1').update(raw).digest('hex')
}

function walkFiles(base, current, out, maxFiles) {
  if (out.length >= maxFiles) return
  let entries
  try {
    entries = readdirSync(current, { withFileTypes: true })
  } catch {
    return
  }
  for (const ent of entries) {
    if (out.length >= maxFiles) return
    if (IGNORE_DIRS.has(ent.name)) continue
    const full = join(current, ent.name)
    if (ent.isDirectory()) {
      walkFiles(base, full, out, maxFiles)
    } else if (ent.isFile()) {
      try {
        const st = statSync(full)
        out.push({ rel: relative(base, full), full, size: st.size, mtime: st.mtimeMs })
      } catch {}
    }
  }
}

/** 采集真实改动内容供 agy_review 审校 */
export async function collectWorkspaceChanges(cwd, baseHead) {
  const root = findRepoRootSync(cwd)
  if (root) {
    const parts = []
    const status = await git(root, ['status', '--porcelain', '-uall'])
    if (status.stdout.trim()) {
      parts.push('### 文件状态（git status）\n' + status.stdout.trim())
    }
    const diffTarget = baseHead && /^[0-9a-f]{7,40}$/i.test(baseHead) ? [baseHead] : ['HEAD']
    let diff = await git(root, ['diff', ...diffTarget])
    if (!diff.ok) diff = await git(root, ['diff'])
    if (diff.stdout.trim()) {
      parts.push('### 已跟踪文件改动（git diff）\n```diff\n' + diff.stdout.trim() + '\n```')
    }
    const untracked = status.stdout.split(/\r?\n/)
      .filter(l => l.startsWith('?? '))
      .map(l => l.slice(3).trim())
      .filter(Boolean)
      .slice(0, 12)
    if (untracked.length > 0) {
      parts.push('### 新增未跟踪文件（节选）')
      for (const rel of untracked) {
        try {
          const full = join(root, rel)
          const st = statSync(full)
          if (st.isFile() && st.size <= 32 * 1024) {
            const content = readFileSync(full, 'utf8')
            if (!content.includes('\u0000')) {
              parts.push(`#### ${rel}\n\`\`\`\n${content.slice(0, 6000)}\n\`\`\``)
            }
          }
        } catch {}
      }
    }
    const combined = parts.join('\n\n')
    const clipped = clipBytes(combined)
    return {
      isGit: true,
      root,
      empty: combined.trim().length === 0,
      truncated: clipped.truncated,
      text: clipped.text || '（工作区当前无未提交改动）',
    }
  }

  // 非 Git 目录：生成有界文件快照（跳过二进制与大文件）
  const dir = canonicalPath(cwd)
  const files = []
  walkFiles(dir, dir, files, MAX_SNAPSHOT_FILES)
  files.sort((a, b) => b.mtime - a.mtime)
  const parts = [`### 非 Git 目录文件快照（共 ${files.length} 个文件，按最近修改排序）`]
  for (const f of files.slice(0, 15)) {
    let preview = `（大小 ${f.size} 字节）`
    if (f.size <= 24 * 1024) {
      try {
        const text = readFileSync(f.full, 'utf8')
        if (!text.includes('\u0000')) preview = '```\n' + text.slice(0, 4000) + '\n```'
      } catch {}
    }
    parts.push(`#### ${f.rel}\n${preview}`)
  }
  const clipped = clipBytes(parts.join('\n\n'))
  return {
    isGit: false,
    root: dir,
    empty: files.length === 0,
    truncated: clipped.truncated,
    text: clipped.text,
  }
}
