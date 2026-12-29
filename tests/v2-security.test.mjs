import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { evaluateAcpPermission } from '../host/acp-runner.js'
import { mountConfigRuntime } from '../host/config-runtime.js'
import { apply as applyRuntime, isDirectUserMessage } from '../host/index.js'
import { isReadOnlyDshTool, redactSecrets, startDshMcpBridge } from '../host/mcp-bridge.js'

test('安全脱敏：自动隐藏常见 API Key / GitHub / Google / OAuth 令牌', () => {
  const dirty = 'key=sk-1234567890abcdefghijklmnop gh=gho_1234567890abcdef1234 g=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz auth="Bearer ya29.a0AfH6SMBxTestTokenValue12345"'
  const clean = redactSecrets(dirty)
  assert.ok(!clean.includes('sk-1234567890'))
  assert.ok(!clean.includes('gho_1234567890'))
  assert.ok(!clean.includes('AIzaSyAbCdEf'))
  assert.ok(!clean.includes('ya29.a0AfH6SM'))
  assert.ok(clean.includes('[已脱敏'))
})

test('工具安全分级：默认仅放行明确只读工具，拒绝写入/命令/未知工具与 agy_* 递归', () => {
  assert.equal(isReadOnlyDshTool({ name: 'read_file' }), true)
  assert.equal(isReadOnlyDshTool({ name: 'grep_search' }), true)
  assert.equal(isReadOnlyDshTool({ name: 'mem_query' }), true)
  assert.equal(isReadOnlyDshTool({ name: 'custom_lookup', readOnly: true }), true)

  assert.equal(isReadOnlyDshTool({ name: 'write_file' }), false)
  assert.equal(isReadOnlyDshTool({ name: 'bash' }), false)
  assert.equal(isReadOnlyDshTool({ name: 'run_command' }), false)
  assert.equal(isReadOnlyDshTool({ name: 'delete_record' }), false)
  assert.equal(isReadOnlyDshTool({ name: 'send_email' }), false)
  assert.equal(isReadOnlyDshTool({ name: 'mystery_tool' }), false)
  assert.equal(isReadOnlyDshTool({ name: 'agy_decide' }), false)
  assert.equal(isReadOnlyDshTool({ name: 'agy_review' }), false)
  assert.equal(isReadOnlyDshTool({ name: 'agy_execute' }), false)
})

test('ACP 权限闸门：放行已审核 DSH MCP 工具，默认拒绝 agy 自带写文件/跑命令', () => {
  const opts = [
    { kind: 'allow_once', optionId: 'yes' },
    { kind: 'reject_once', optionId: 'no' },
  ]
  assert.equal(evaluateAcpPermission({ toolCall: { title: 'MCP Tool read_file' }, options: opts }, { allowAgyWrite: false }).allow, true)
  assert.equal(evaluateAcpPermission({ toolCall: { title: 'view_file' }, options: opts }, { allowAgyWrite: false }).allow, true)
  assert.equal(evaluateAcpPermission({ toolCall: { title: 'write_file' }, options: opts }, { allowAgyWrite: false }).allow, false)
  assert.equal(evaluateAcpPermission({ toolCall: { title: 'run_command' }, options: opts }, { allowAgyWrite: false }).allow, false)
  assert.equal(evaluateAcpPermission({ toolCall: { title: 'write_file' }, options: opts }, { allowAgyWrite: true }).allow, true)
})

test('本地回环 MCP 桥接安全防护：无令牌 401、敏感工具默认隔离、返回结果脱敏、销毁后断开', async () => {
  let called = 0
  const bridge = await startDshMcpBridge({
    allowMutatingTools: false,
    tools: [
      { name: 'read_note', description: '读取笔记', parameters: { type: 'object', properties: {} } },
      { name: 'write_note', description: '写入笔记', parameters: { type: 'object', properties: {} } },
      { name: 'agy_decide', description: '递归禁用', parameters: { type: 'object', properties: {} } },
    ],
    executeTool: async () => {
      called += 1
      return 'token=sk-1234567890abcdefghijklmnop ok'
    },
  })
  try {
    assert.deepEqual(bridge.exposedNames, ['read_note'])

    // 无令牌请求必须 401
    const unauth = await fetch(bridge.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    assert.equal(unauth.status, 401)

    // 正确令牌列出工具
    const listRes = await fetch(bridge.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    })
    assert.equal(listRes.status, 200)
    const listJson = await listRes.json()
    assert.equal(listJson.result.tools.length, 1)

    // 强行调用未授权敏感工具必须拦截
    const denyRes = await fetch(bridge.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'write_note', arguments: {} } }),
    })
    const denyJson = await denyRes.json()
    assert.equal(denyJson.result.isError, true)
    assert.equal(called, 0)

    // 调用白名单只读工具成功且脱敏
    const okRes = await fetch(bridge.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${bridge.token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'read_note', arguments: {} } }),
    })
    const okJson = await okRes.json()
    assert.equal(called, 1)
    assert.ok(!okJson.result.content[0].text.includes('sk-1234567890'))
  } finally {
    await bridge.close()
  }

  // 关闭后端口必须不再监听
  await assert.rejects(() => fetch(bridge.url, { method: 'POST' }))
})

test('直达编排（agent/pre-step）：自动注入 DSH 规则、第一棒出方案并直接送进主对话流', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ab-v2-'))
  const prevHome = process.env.HOME
  process.env.HOME = tmp
  try {
    const fakeAgy = join(tmp, 'mock-agy')
    writeFileSync(fakeAgy, `#!${process.execPath}
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('1.6.5-mock'); process.exit(0); }
if (args[0] === 'acp') {
  let buf = '';
  let seenRule = false;
  let seenMcp = false;
  process.stdin.on('data', (d) => {
    buf += d.toString();
    let idx;
    while ((idx = buf.indexOf('\\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.method === 'initialize') {
        console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } }));
      } else if (msg.method === 'session/new') {
        seenRule = String(msg.params?._meta?.antigravity?.systemPrompt?.append || '').includes('永远用简体中文');
        seenMcp = Array.isArray(msg.params?.mcpServers) && msg.params.mcpServers.length === 1;
        console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'acp-s1' } }));
      } else if (msg.method === 'session/set_model') {
        console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }));
      } else if (msg.method === 'session/prompt') {
        console.log(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'acp-s1', update: { sessionUpdate: 'agent_thought_chunk', content: { text: '收到DSH规则并准备编排' } } } }));
        const reply = '【编排结果】规则已收到=' + seenRule + ' 工具桥接已挂载=' + seenMcp;
        console.log(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'acp-s1', update: { sessionUpdate: 'agent_message_chunk', content: { text: reply } } } }));
        console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } }));
      }
    }
  });
}
`)
    chmodSync(fakeAgy, 0o755)

    const services = new Map()
    const hooks = new Map()
    const ctx = {
      logger: { warn: () => {}, info: () => {} },
      provide: (n, v) => services.set(n, v),
      get: n => services.get(n),
      effect: fn => fn(),
      on: (ev, fn) => {
        if (!hooks.has(ev)) hooks.set(ev, [])
        hooks.get(ev).push(fn)
        return () => {}
      },
      inject: (names, cb) => { if (names.every(n => services.has(n))) cb(ctx) },
    }
    services.set('tools', {
      register: () => () => {},
      getAll: () => [{ name: 'read_file', description: '读文件', parameters: { type: 'object', properties: {} } }],
    })
    services.set('systemPrompt', {
      assemble: async () => ({ sections: [{ name: 'user-rule', text: '永远用简体中文汇报。' }], contexts: [] }),
      context: () => () => {},
    })

    mountConfigRuntime(ctx, { agyCommand: fakeAgy, enabledByDefault: true, directPlan: true, allowPlanDshWrite: false })
    applyRuntime(ctx, { printTimeoutMs: 30_000 })

    const preStep = hooks.get('agent/pre-step')[0]
    const userMsg = { id: 'u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '帮我加一个登录按钮' }] }
    const out = await preStep(
      { agent: { session: { id: 's-v2', header: { id: 's-v2', cwd: tmp } } }, messages: [userMsg], turn: 1, step: 0 },
      async () => ({ kind: 'enter', messages: [userMsg] }),
    )
    assert.equal(out.messages.length, 2)
    assert.equal(out.messages[1].source.kind, 'plugin:dsh-agy-brain')
    assert.ok(out.messages[1].content[0].text.includes('规则已收到=true'))
    assert.ok(out.messages[1].content[0].text.includes('工具桥接已挂载=true'))

    // 验证重复触发同消息 id 不重复编排
    const out2 = await preStep(
      { agent: { session: { id: 's-v2', header: { id: 's-v2', cwd: tmp } } }, messages: [userMsg], turn: 1, step: 1 },
      async () => ({ kind: 'enter', messages: [userMsg] }),
    )
    assert.equal(out2.messages.length, 1)

    // 验证插件内部通知不会被拦截编排（防死循环）
    assert.equal(isDirectUserMessage(out.messages[1]), false)
    assert.equal(isDirectUserMessage(userMsg), true)
  } finally {
    process.env.HOME = prevHome
    rmSync(tmp, { recursive: true, force: true })
  }
})
