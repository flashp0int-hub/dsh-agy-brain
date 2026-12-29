import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { buildAgyArgs, createStreamJsonParser } from '../host/agy-runner.js'
import { isAuthorized, isLoopback } from '../host/http-routes.js'
import { formatReviewReport, parseReviewOutput } from '../host/review-schema.js'
import {
  buildAgyEnv,
  compareSemver,
  createWorkspaceLock,
  diagnoseAgyError,
  parseAgyModels,
  parseAgyUsage,
  reconcileModelEffort,
} from '../host/shared.js'
import { createStateStore } from '../host/state-store.js'
import { createTraceHub } from '../host/trace-hub.js'
import { applyUpdate, checkForUpdates, isAllowedDownloadUrl, validateTarListing } from '../host/updater.js'

test('buildAgyEnv 剥离宿主 API Key 并注入代理与 ~/.local/bin', () => {
  const env = buildAgyEnv({
    PATH: '/usr/bin:/bin',
    OPENAI_API_KEY: 'sk-secret',
    DEEPSEEK_API_KEY: 'ds-secret',
    GEMINI_API_KEY: 'gem-secret',
    CUSTOM_SAFE: 'ok',
  }, 'http://127.0.0.1:7890')
  assert.equal(env.OPENAI_API_KEY, undefined)
  assert.equal(env.DEEPSEEK_API_KEY, undefined)
  assert.equal(env.GEMINI_API_KEY, undefined)
  assert.equal(env.CUSTOM_SAFE, 'ok')
  assert.equal(env.HTTPS_PROXY, 'http://127.0.0.1:7890')
  assert.equal(env.HTTP_PROXY, 'http://127.0.0.1:7890')
  assert.ok(env.PATH.includes('.local/bin'))
})

test('reconcileModelEffort 避免模型自带后缀时重复下发 --effort', () => {
  assert.deepEqual(reconcileModelEffort('gemini-4-neon-xhigh', 'low'), {
    model: 'gemini-4-neon-xhigh',
    effortFlag: '',
    displayEffort: 'xhigh',
  })
  assert.deepEqual(reconcileModelEffort('gemini-4-hydrogen', 'high'), {
    model: 'gemini-4-hydrogen',
    effortFlag: 'high',
    displayEffort: 'high',
  })
})

test('parseAgyModels 与 parseAgyUsage 正确解析官方输出', () => {
  const models = parseAgyModels([
    'Fetching available models...',
    'gemini-4-neon-xhigh\tGemini Neon (XHigh)',
    'gemini-helium-high\tGemini Helium (High)',
    'gemini-4-neon-xhigh\tDuplicate',
  ].join('\n'))
  assert.equal(models.length, 2)
  assert.equal(models[0].id, 'gemini-4-neon-xhigh')
  assert.equal(models[0].label, 'Gemini Neon (XHigh)')

  const usage = parseAgyUsage('Gemini Models\tWeekly Limit Remaining\t98%\t2027-01-04T13:33:38Z\n')
  assert.equal(usage.length, 1)
  assert.equal(usage[0].remaining, '98%')
})

test('diagnoseAgyError 返回通俗中文错误分类', () => {
  assert.equal(diagnoseAgyError('authentication required').kind, 'auth')
  assert.equal(diagnoseAgyError('User location is not supported').kind, 'region')
  assert.equal(diagnoseAgyError('HTTP 429 rate limit').kind, 'quota')
  assert.equal(diagnoseAgyError('print_timeout exceeded').kind, 'timeout')
  assert.equal(diagnoseAgyError('spawn agy ENOENT').kind, 'missing')
})

test('compareSemver 遵循 SemVer 2.0 规则', () => {
  assert.equal(compareSemver('0.2.0', '0.1.9'), 1)
  assert.equal(compareSemver('v1.0.0', '1.0.0'), 0)
  assert.equal(compareSemver('0.1.0-alpha.1', '0.1.0'), -1)
  assert.equal(compareSemver('bad', '0.1.0'), null)
})

test('createWorkspaceLock 防双写互斥并支持同属主重入', () => {
  const lock = createWorkspaceLock()
  const a1 = lock.acquire('/tmp', 'agy', '临时出手')
  assert.equal(a1.ok, true)
  const a2 = lock.acquire('/tmp', 'agy', '重入')
  assert.equal(a2.ok, true)
  const dshBlocked = lock.acquire('/tmp', 'dsh', 'write_file')
  assert.equal(dshBlocked.ok, false)
  assert.ok(dshBlocked.message.includes('防冲突保护'))
  a1.release()
  assert.equal(lock.acquire('/tmp', 'dsh', 'write_file').ok, false)
  a2.release()
  const dshOk = lock.acquire('/tmp', 'dsh', 'write_file')
  assert.equal(dshOk.ok, true)
  dshOk.release()
})

test('buildAgyArgs 只读模式启用官方 permissions.deny 且禁用斜杠命令展开', () => {
  const built = buildAgyArgs({ prompt: 'hi', model: 'gemini-4-hydrogen-medium', readOnly: true, timeoutMs: 30_000 })
  assert.ok(built.args.includes('--disable-slash-commands'))
  assert.ok(!built.args.includes('--mode'))
  assert.ok(!built.args.includes('--dangerously-skip-permissions'))
  assert.ok(!built.args.includes('--effort'))
  const settingsIdx = built.args.indexOf('--settings')
  const settings = JSON.parse(built.args[settingsIdx + 1])
  assert.equal(settings.showThinking, true)
  assert.equal(settings.verbosity, 'high')
  assert.ok(settings.permissions.deny.includes('write_to_file(*)'))
  assert.ok(settings.permissions.deny.includes('run_command(*)'))
})

test('createStreamJsonParser 正确处理分片流、思考字段、工具与最终结果', () => {
  const seen = []
  const parser = createStreamJsonParser(ev => seen.push(ev))
  const lines = [
    JSON.stringify({ event: 'init', conversation_id: 'conv-1', init: { model: 'gemini-4-hydrogen-medium', tools: ['a', 'b'] } }),
    JSON.stringify({ event: 'step_update', step_update: { step_index: 1, state: 'ACTIVE', step_type: 'agent_response', thinking_delta: '先分析' } }),
    JSON.stringify({ event: 'step_update', step_update: { step_index: 2, state: 'DONE', step_type: 'tool', tool_name: 'view_file', tool_info: { parameters: { Path: '/a/b.js' } }, duration_seconds: 0.2 } }),
    JSON.stringify({ event: 'step_update', step_update: { step_index: 3, state: 'ACTIVE', step_type: 'agent_response', text_delta: '你好' } }),
    JSON.stringify({ event: 'step_update', step_update: { step_index: 3, state: 'DONE', step_type: 'agent_response', text_delta: '世界', usage: { input_tokens: 100, output_tokens: 20, thinking_tokens: 15, total_tokens: 120 } } }),
    JSON.stringify({ event: 'result', result: { conversation_id: 'conv-1', status: 'SUCCESS', response: '你好世界', duration_seconds: 1.5, usage: { input_tokens: 100, output_tokens: 20, thinking_tokens: 15, total_tokens: 120 } } }),
  ].join('\n') + '\n'

  // 故意按奇葩分片切开（跨行切分）
  parser.push(lines.slice(0, 35))
  parser.push(lines.slice(35, 190))
  parser.push(lines.slice(190))
  const out = parser.finish()
  assert.equal(out.status, 'SUCCESS')
  assert.equal(out.conversationId, 'conv-1')
  assert.equal(out.response, '你好世界')
  assert.equal(out.thinkingText, '先分析')
  assert.equal(out.usage.thinking_tokens, 15)
  assert.ok(seen.some(e => e.kind === 'thinking' && e.text === '先分析'))
  assert.ok(seen.some(e => e.kind === 'tool' && e.toolName === 'view_file'))
})

test('parseReviewOutput 客观复核严重度且解析失败绝不放行', () => {
  assert.throws(() => parseReviewOutput(null, '没有JSON的回答'), /拒绝自动放行/)
  const overridden = parseReviewOutput({
    verdict: 'pass',
    summary: '看似不错',
    findings: [{ severity: 'blocker', problem: '存在崩溃缺陷' }],
  })
  assert.equal(overridden.verdict, 'fail')
  assert.equal(overridden.blocking.length, 1)

  const emptyFail = parseReviewOutput({ verdict: 'fail', summary: '不行', findings: [] })
  assert.equal(emptyFail.verdict, 'fail')
  assert.equal(emptyFail.findings.length, 1)

  const passMinor = parseReviewOutput({
    verdict: 'pass',
    summary: '核心功能正确',
    findings: [{ severity: 'minor', problem: '注释可更清晰' }],
  })
  assert.equal(passMinor.verdict, 'pass')
  assert.ok(formatReviewReport(passMinor).includes('通过（含轻微建议）'))
})

test('isAuthorized 严格限制仅 owner 可访问，无 peer 时仅回环放行', () => {
  assert.equal(isAuthorized({}, { principal: { kind: 'owner' } }), true)
  assert.equal(isAuthorized({}, { principal: { kind: 'share-viewer' } }), false)
  assert.equal(isLoopback('127.0.0.1'), true)
  assert.equal(isLoopback('192.168.1.5'), false)
  assert.equal(isAuthorized({ socket: { remoteAddress: '127.0.0.1' }, headers: { origin: 'http://localhost:3000' } }, undefined), true)
  assert.equal(isAuthorized({ socket: { remoteAddress: '10.0.0.8' }, headers: {} }, undefined), false)
  assert.equal(isAuthorized({ socket: { remoteAddress: '127.0.0.1' }, headers: { origin: 'https://evil.example' } }, undefined), false)
})

test('traceHub 与 stateStore 支持实时事件订阅和状态持久化', () => {
  const events = []
  const hub = createTraceHub()
  const off = hub.subscribe('s1', e => events.push(e))
  const id = hub.startCall('s1', { kind: 'decide', model: 'gemini-4-neon-xhigh' })
  hub.pushEvent('s1', id, { kind: 'thinking', text: '正在构思' })
  hub.pushEvent('s1', id, { kind: 'output', text: '方案 A' })
  hub.finishCall('s1', id, { status: 'done' })
  off()
  assert.equal(events.length, 4)
  assert.equal(hub.snapshot('s1').calls[0].thinkingText, '正在构思')

  const tmp = mkdtempSync(join(tmpdir(), 'ab-store-'))
  try {
    const file = join(tmp, 'state.json')
    const store1 = createStateStore({ stateFile: file })
    store1.patchSession('s1', { enabled: false, agyConversationId: 'c1', agyTurns: 2 })
    store1.flushNow()
    const store2 = createStateStore({ stateFile: file })
    assert.equal(store2.getSession('s1').enabled, false)
    assert.equal(store2.getSession('s1').agyConversationId, 'c1')
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('updater 安全校验与本地 tarball 更新演练（不联网）', async () => {
  assert.equal(isAllowedDownloadUrl('https://api.github.com/repos/flashp0int-hub/dsh-agy-brain/tarball/v0.2.0'), true)
  assert.equal(isAllowedDownloadUrl('https://evil.example/flashp0int-hub/dsh-agy-brain.tar.gz'), false)
  assert.equal(isAllowedDownloadUrl('https://github.com/someone/else/archive/v1.tar.gz'), false)
  assert.equal(validateTarListing('dsh-agy-brain-0.2.0/package.json\n').ok, true)
  assert.equal(validateTarListing('../evil.sh\n').ok, false)
  assert.equal(validateTarListing('/etc/passwd\n').ok, false)

  const tmp = mkdtempSync(join(tmpdir(), 'ab-upd-'))
  try {
    const target = join(tmp, 'installed')
    const pkgSrc = join(tmp, 'dsh-agy-brain-0.2.0')
    mkdirSync(join(target, 'host'), { recursive: true })
    writeFileSync(join(target, 'package.json'), JSON.stringify({ name: 'dsh-agy-brain', version: '0.1.0' }))
    writeFileSync(join(target, 'host', 'config-row.js'), '// v0.1.0')
    writeFileSync(join(target, 'client.js'), '// v0.1.0')

    mkdirSync(join(pkgSrc, 'host'), { recursive: true })
    writeFileSync(join(pkgSrc, 'package.json'), JSON.stringify({ name: 'dsh-agy-brain', version: '0.2.0' }))
    writeFileSync(join(pkgSrc, 'host', 'config-row.js'), '// v0.2.0')
    writeFileSync(join(pkgSrc, 'client.js'), '// v0.2.0' + 'x'.repeat(2048))
    const tgz = join(tmp, 'release.tar.gz')
    execFileSync('tar', ['-czf', tgz, '-C', tmp, 'dsh-agy-brain-0.2.0'])
    const tgzBytes = readFileSync(tgz)

    const fakeFetch = async (url) => {
      if (url.includes('/releases/latest')) {
        return new Response(JSON.stringify({
          tag_name: 'v0.2.0',
          name: 'v0.2.0',
          body: '优化测试',
          tarball_url: 'https://api.github.com/repos/flashp0int-hub/dsh-agy-brain/tarball/v0.2.0',
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response(tgzBytes, { status: 200 })
    }

    const chk = await checkForUpdates({ currentVersion: '0.1.0', fetchImpl: fakeFetch })
    assert.equal(chk.hasUpdate, true)
    assert.equal(chk.latestVersion, '0.2.0')

    const upd = await applyUpdate({ targetDir: target, fetchImpl: fakeFetch })
    assert.equal(upd.ok, true)
    assert.equal(upd.updated, true)
    assert.equal(JSON.parse(readFileSync(join(target, 'package.json'), 'utf8')).version, '0.2.0')
    assert.ok(existsSync(upd.backupDir))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})
