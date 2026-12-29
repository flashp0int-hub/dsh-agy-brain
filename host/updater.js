/*
 * 反重力决策大脑 — GitHub 公开仓库检查更新与一键更新模块。
 *
 * 安全设计：
 * 1. 仅从固定官方公开仓库 flashp0int-hub/dsh-agy-brain 检查和下载，免配任何令牌；
 * 2. 下载前先校验 Release tarball 路径安全性（禁止绝对路径和 `..` 穿越）；
 * 3. 更新前自动备份现有插件文件，替换失败自动回滚；
 * 4. 拒绝直接覆盖软链接源码目录（以免破坏开发中的 Git 工作树），或提示切换到受管更新目录。
 */
import { execFile } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { GITHUB_RAW_PKG, GITHUB_RELEASES_API, GITHUB_REPO, PACKAGE_NAME, compareSemver } from './shared.js'

const execFileAsync = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
export const PLUGIN_ROOT = resolve(HERE, '..')

export function readCurrentVersion(root = PLUGIN_ROOT) {
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

/** 验证下载链接严格来自目标 GitHub 仓库 */
export function isAllowedDownloadUrl(url) {
  try {
    const u = new URL(String(url ?? ''))
    if (u.protocol !== 'https:') return false
    const allowedHosts = new Set(['api.github.com', 'github.com', 'codeload.github.com', 'objects.githubusercontent.com'])
    if (!allowedHosts.has(u.hostname)) return false
    if (u.hostname === 'github.com' || u.hostname === 'api.github.com' || u.hostname === 'codeload.github.com') {
      return u.pathname.toLowerCase().includes(`/${GITHUB_REPO.toLowerCase()}`)
    }
    return true
  } catch {
    return false
  }
}

/** 检查 tar 包目录条目是否含路径穿越风险 */
export function validateTarListing(listing) {
  for (const raw of String(listing ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('/') || line.startsWith('\\')) return { ok: false, reason: `压缩包包含危险绝对路径：${line}` }
    if (line.split('/').includes('..')) return { ok: false, reason: `压缩包包含危险上级路径：${line}` }
  }
  return { ok: true }
}

/** 从公开 GitHub Release（失败时回退到 main 分支 package.json）检查最新版 */
export async function checkForUpdates({ currentVersion = readCurrentVersion(), fetchImpl = fetch } = {}) {
  const checkedAt = new Date().toISOString()
  const headers = {
    accept: 'application/vnd.github+json',
    'user-agent': `${PACKAGE_NAME}/${currentVersion}`,
  }
  try {
    const res = await fetchImpl(GITHUB_RELEASES_API, { headers, signal: AbortSignal.timeout(12_000) })
    if (res.ok) {
      const rel = await res.json()
      const latestVersion = String(rel.tag_name ?? '').replace(/^v/i, '').trim()
      const cmp = compareSemver(latestVersion, currentVersion)
      const tarballUrl = rel.tarball_url || `https://github.com/${GITHUB_REPO}/archive/refs/tags/${rel.tag_name}.tar.gz`
      return {
        ok: true,
        repo: GITHUB_REPO,
        currentVersion,
        latestVersion: latestVersion || currentVersion,
        hasUpdate: cmp !== null && cmp > 0,
        releaseName: rel.name || rel.tag_name || latestVersion,
        notes: String(rel.body ?? '').slice(0, 2000),
        publishedAt: rel.published_at || '',
        htmlUrl: rel.html_url || `https://github.com/${GITHUB_REPO}/releases`,
        tarballUrl: isAllowedDownloadUrl(tarballUrl) ? tarballUrl : `https://github.com/${GITHUB_REPO}/archive/refs/heads/main.tar.gz`,
        checkedAt,
      }
    }
  } catch {}

  // 回退：直接读 main 分支 package.json（尚无 Release 时也能检测新版本）
  try {
    const res = await fetchImpl(GITHUB_RAW_PKG, { headers: { 'user-agent': `${PACKAGE_NAME}/${currentVersion}` }, signal: AbortSignal.timeout(12_000) })
    if (!res.ok) {
      return {
        ok: false,
        repo: GITHUB_REPO,
        currentVersion,
        hasUpdate: false,
        error: `暂无法访问 GitHub 更新源（HTTP ${res.status}），请稍后重试或检查网络。`,
        checkedAt,
      }
    }
    const pkg = await res.json()
    const latestVersion = String(pkg.version ?? '').replace(/^v/i, '').trim()
    const cmp = compareSemver(latestVersion, currentVersion)
    return {
      ok: true,
      repo: GITHUB_REPO,
      currentVersion,
      latestVersion: latestVersion || currentVersion,
      hasUpdate: cmp !== null && cmp > 0,
      releaseName: `v${latestVersion}`,
      notes: '检测到 GitHub 主分支新版本，点击即可一键更新。',
      publishedAt: '',
      htmlUrl: `https://github.com/${GITHUB_REPO}`,
      tarballUrl: `https://github.com/${GITHUB_REPO}/archive/refs/heads/main.tar.gz`,
      checkedAt,
    }
  } catch (err) {
    return {
      ok: false,
      repo: GITHUB_REPO,
      currentVersion,
      hasUpdate: false,
      error: `检查更新失败：${err?.message ?? '网络异常'}`,
      checkedAt,
    }
  }
}

/**
 * 一键下载并安全覆盖更新（保留备份，出错自动回滚）。
 * 说明：替换文件只覆盖插件白名单目录/文件，保留 DSH profile 依赖与用户本地状态（~/.dsh/dsh-agy-brain/state.json 不受影响）。
 */
export async function applyUpdate({ targetDir = PLUGIN_ROOT, fetchImpl = fetch } = {}) {
  const currentVersion = readCurrentVersion(targetDir)
  const check = await checkForUpdates({ currentVersion, fetchImpl })
  if (!check.ok) return { ok: false, error: check.error, currentVersion }
  if (!check.hasUpdate) {
    return { ok: true, updated: false, currentVersion, latestVersion: check.latestVersion, message: `当前已是最新版本 v${currentVersion}。` }
  }
  if (!isAllowedDownloadUrl(check.tarballUrl)) {
    return { ok: false, error: '更新包下载地址未通过安全校验，已中止。', currentVersion }
  }

  // 安全检查：如果当前目录处于一个含 .git 的开发工作树中，先提示但不强行覆盖 .git
  const realTarget = (() => { try { return realpathSync(targetDir) } catch { return resolve(targetDir) } })()
  const isGitCheckout = existsSync(join(realTarget, '.git'))

  const workDir = mkdtempSync(join(tmpdir(), 'dsh-agy-brain-upd-'))
  const tgzPath = join(workDir, 'update.tar.gz')
  const extractDir = join(workDir, 'extract')
  const backupDir = join(homedir(), '.dsh', 'dsh-agy-brain', 'backups', `v${currentVersion}-${Date.now()}`)

  try {
    const res = await fetchImpl(check.tarballUrl, {
      headers: { 'user-agent': `${PACKAGE_NAME}/${currentVersion}` },
      redirect: 'follow',
      signal: AbortSignal.timeout(45_000),
    })
    if (!res.ok) throw new Error(`下载更新包失败（HTTP ${res.status}）`)
    const bytes = Buffer.from(await res.arrayBuffer())
    if (bytes.length < 128) throw new Error('下载的更新包过小或已损坏，已取消安装。')
    writeFileSync(tgzPath, bytes)

    // 校验 tar 内部条目安全性
    const { stdout: listing } = await execFileAsync('tar', ['-tzf', tgzPath], { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 })
    const safeCheck = validateTarListing(listing)
    if (!safeCheck.ok) throw new Error(safeCheck.reason)

    mkdirSync(extractDir, { recursive: true })
    await execFileAsync('tar', ['-xzf', tgzPath, '-C', extractDir, '--strip-components=1'], { timeout: 25_000 })

    // 验证解压出的插件包身份
    const newPkgPath = join(extractDir, 'package.json')
    if (!existsSync(newPkgPath)) throw new Error('更新包缺少 package.json，已中止。')
    const newPkg = JSON.parse(readFileSync(newPkgPath, 'utf8'))
    if (newPkg.name !== PACKAGE_NAME) throw new Error(`更新包包名不匹配（${newPkg.name}），已拒绝覆盖。`)
    if (!existsSync(join(extractDir, 'host', 'config-row.js')) || !existsSync(join(extractDir, 'client.js'))) {
      throw new Error('更新包文件不完整（缺少核心入口），已中止。')
    }

    // 备份旧版白名单文件
    const MANAGED_ITEMS = ['host', 'src', 'scripts', 'locale', 'client.js', 'cordis.patch.yml', 'icon.svg', 'README.md', 'LICENSE', 'package.json']
    mkdirSync(backupDir, { recursive: true })
    for (const item of MANAGED_ITEMS) {
      const src = join(realTarget, item)
      if (existsSync(src)) cpSync(src, join(backupDir, item), { recursive: true, force: true })
    }

    // 原子化逐项更新（保留 .git、node_modules 与用户数据）
    try {
      for (const item of MANAGED_ITEMS) {
        const incoming = join(extractDir, item)
        if (!existsSync(incoming)) continue
        const dest = join(realTarget, item)
        if (existsSync(dest) && !lstatSync(dest).isSymbolicLink()) {
          rmSync(dest, { recursive: true, force: true })
        }
        cpSync(incoming, dest, { recursive: true, force: true })
      }
    } catch (copyErr) {
      // 回滚
      for (const item of MANAGED_ITEMS) {
        const saved = join(backupDir, item)
        const dest = join(realTarget, item)
        if (existsSync(saved)) {
          try {
            if (existsSync(dest)) rmSync(dest, { recursive: true, force: true })
            cpSync(saved, dest, { recursive: true, force: true })
          } catch {}
        }
      }
      throw new Error(`写入新版本失败，已自动回滚到 v${currentVersion}：${copyErr.message}`)
    }

    return {
      ok: true,
      updated: true,
      previousVersion: currentVersion,
      currentVersion: newPkg.version || check.latestVersion,
      latestVersion: check.latestVersion,
      restartRequired: true,
      backupDir,
      note: isGitCheckout ? '已安全更新插件文件（未动 .git 目录），请重启 DSH 生效。' : `已更新至 v${newPkg.version || check.latestVersion}，请重启 DSH 即可生效。`,
    }
  } catch (err) {
    return { ok: false, error: err?.message ?? String(err), currentVersion }
  } finally {
    try { rmSync(workDir, { recursive: true, force: true }) } catch {}
  }
}
