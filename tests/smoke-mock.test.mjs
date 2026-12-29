import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { mountConfigRuntime as applyConfig } from '../host/config-runtime.js'
import { apply as applyRuntime } from '../host/index.js'
import { RUNTIME_SERVICE } from '../host/shared.js'

function createMockCtx() {
  const services = new Map()
  const hooks = new Map()
  const tools = new Map()
  const disposers = []

  const ctx = {
    logger: { warn: () => {}, info: () => {} },
    provide: (name, value) => services.set(name, value),
    get: (name) => services.get(name),
    effect: (fn) => {
      const d = fn()
      if (typeof d === 'function') disposers.push(d)
      return d
    },
    on: (event, fn) => {
      if (!hooks.has(event)) hooks.set(event, [])
      hooks.get(event).push(fn)
      return () => {
        const list = hooks.get(event) || []
        hooks.set(event, list.filter(x => x !== fn))
      }
    },
    inject: (names, cb) => {
      if (names.every(n => services.has(n))) cb(ctx)
    },
  }
  services.set('tools', {
    register: (def) => {
      tools.set(def.name, def)
      return () => tools.delete(def.name)
    },
  })
  return { ctx, services, hooks, tools, dispose: () => disposers.forEach(d => { try { d() } catch {} }) }
}

test('完整模拟联调：默认开启、工具执行、互斥防冲突、验收闸门与缺服务防崩', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ab-smoke-'))
  const prevHome = process.env.HOME
  process.env.HOME = tmp
  try {
    // 造一个假官方 agy 可执行脚本（零额度离线测完整链路）
    const fakeAgy = join(tmp, 'mock-agy')
    writeFileSync(fakeAgy, `#!${process.execPath}
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('1.6.5-mock'); process.exit(0); }
if (args[0] === 'models') { console.log('gemini-4-hydrogen-medium\\tGemini Hydrogen (Medium)'); process.exit(0); }
if (args[0] === 'usage') { console.log('Gemini Models\\tFive Hour Limit Remaining\\t99%'); process.exit(0); }
const pIdx = args.indexOf('-p');
const prompt = pIdx >= 0 ? args[pIdx + 1] : '';
const isReview = args.includes('--json-schema');
const isFail = prompt.includes('FORCE_FAIL');
console.log(JSON.stringify({ event: 'init', conversation_id: 'conv-mock-1', init: { model: 'mock', tools: ['view_file'] } }));
console.log(JSON.stringify({ event: 'step_update', step_update: { step_index: 1, state: 'ACTIVE', step_type: 'agent_response', thinking_delta: '正在评估方案' } }));
if (isReview) {
  const payload = isFail
    ? { verdict: 'fail', summary: '发现严重问题', findings: [{ severity: 'major', file: 'a.js', problem: '缺少边界检查' }] }
    : { verdict: 'pass', summary: '全部检查通过', findings: [] };
  console.log(JSON.stringify({ event: 'result', result: { conversation_id: 'conv-mock-1', status: 'SUCCESS', response: JSON.stringify(payload), structured_output: payload, duration_seconds: 0.3, usage: { input_tokens: 10, output_tokens: 10, thinking_tokens: 5, total_tokens: 20 } } }));
} else {
  const text = prompt.includes('临时亲自出手') ? '已修复目标文件' : '建议分两步实现并跑测试';
  console.log(JSON.stringify({ event: 'step_update', step_update: { step_index: 2, state: 'ACTIVE', step_type: 'agent_response', text_delta: text } }));
  console.log(JSON.stringify({ event: 'result', result: { conversation_id: 'conv-mock-1', status: 'SUCCESS', response: text, duration_seconds: 0.2, usage: { input_tokens: 10, output_tokens: 10, thinking_tokens: 8, total_tokens: 20 } } }));
}
`)
    chmodSync(fakeAgy, 0o755)

    // 刻意不提供 webServer / systemPrompt / sidebarRightTabs / sessions，验证防升级崩溃降级
    const mock = createMockCtx()
    const cfgMod = applyConfig(mock.ctx, {
      model: 'gemini-4-hydrogen-medium',
      enabledByDefault: true,
      allowBrainExecute: true,
      requireReview: true,
      maxReviewRounds: 2,
      agyCommand: fakeAgy,
    })
    applyRuntime(mock.ctx, { reuseConversations: true, printTimeoutMs: 30_000 })

    // 1. 确认 3 个工具都已注册
    assert.deepEqual([...mock.tools.keys()].sort(), ['agy_decide', 'agy_execute', 'agy_review'])

    const wsDir = join(tmp, 'ws')
    mkdirSync(wsDir, { recursive: true })
    writeFileSync(join(wsDir, 'a.js'), 'console.log(1)\n')

    const fakeAgent = {
      session: { id: 'sess-1', header: { id: 'sess-1', cwd: wsDir } },
      steered: [],
      steer(msg) { this.steered.push(msg) },
    }
    const execCtx = { agent: fakeAgent }

    // 2. agy_decide 正常返回方案与思考轨迹
    const decideOut = await mock.tools.get('agy_decide').execute({ prompt: '做个按钮', cwd: wsDir }, execCtx)
    assert.ok(decideOut.text.includes('建议分两步实现'))
    assert.equal(decideOut.trace.thinkingText, '正在评估方案')

    // 3. 模拟 DSH 改文件 -> 触发脏标记 -> agy_review fail -> turn-stopping 提醒
    const toolsExec = mock.hooks.get('tools/execute')[0]
    await toolsExec({ name: 'write_file', args: { path: join(wsDir, 'a.js') }, agent: fakeAgent }, async () => 'ok')

    const failReview = await mock.tools.get('agy_review').execute({ work: 'FORCE_FAIL', cwd: wsDir }, execCtx)
    assert.equal(failReview.verdict, 'fail')

    const stopHook = mock.hooks.get('agent/turn-stopping')[0]
    await stopHook({ agent: fakeAgent, turn: 1 })
    assert.equal(fakeAgent.steered.length, 1)
    assert.ok(fakeAgent.steered[0].content[0].text.includes('缺少边界检查'))

    // 4. 用户点「一键放行」后不再拦截
    await cfgMod.sharedService.performAction('accept', 'sess-1')
    await stopHook({ agent: fakeAgent, turn: 2 })
    assert.equal(fakeAgent.steered.length, 1)

    // 5. 关闭当前会话开关后拒绝调用
    await cfgMod.sharedService.updateConfig({ scope: 'session', active: false }, 'sess-1')
    await assert.rejects(() => mock.tools.get('agy_decide').execute({ prompt: 'test' }, execCtx), /已关闭/)

    // 6. 重新开启并禁止临时出手 -> agy_execute 被拒绝
    await cfgMod.sharedService.updateConfig({ scope: 'session', active: true, allowExecute: false }, 'sess-1')
    await assert.rejects(() => mock.tools.get('agy_execute').execute({ task: '改文件' }, execCtx), /已关闭「允许大脑临时出手」/)

    // 7. 恢复临时出手，验证工作区锁阻止同时写
    await cfgMod.sharedService.updateConfig({ scope: 'session', allowExecute: true }, 'sess-1')
    const agyHold = mock.services.get(RUNTIME_SERVICE).workspaceLock.acquire(wsDir, 'agy', '临时出手')
    await assert.rejects(
      () => toolsExec({ name: 'write_file', args: { path: join(wsDir, 'a.js') }, agent: fakeAgent }, async () => 'ok'),
      /防冲突保护/,
    )
    agyHold.release()

    // 8. 正常 pass 验收通过
    const passReview = await mock.tools.get('agy_review').execute({ work: '已修复', cwd: wsDir }, execCtx)
    assert.equal(passReview.verdict, 'pass')

    mock.dispose()
  } finally {
    process.env.HOME = prevHome
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('client.js 产物有效且包含正确的插件注册 ID', () => {
  const clientCode = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.ok(clientCode.includes('window.__ModuleLoader__.load'))
  assert.ok(clientCode.includes('id: "dsh-agy-brain"'))
  assert.ok(clientCode.includes('反重力决策大脑'))
  assert.ok(clientCode.includes('一键更新'))
})
