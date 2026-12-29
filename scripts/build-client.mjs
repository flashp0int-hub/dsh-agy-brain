#!/usr/bin/env node
/*
 * 零依赖前端打包脚本：将 src/client/*.js 按拓扑顺序组装为单文件 client.js。
 * 生成的 client.js 会直接提交进仓库，用户在 DSH 安装/一键更新时完全无需编译环境。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'src', 'client')
const OUT = join(ROOT, 'client.js')
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

const MODULES = [
  'ui',
  'constants',
  'styles',
  'formatters',
  'api',
  'store',
  'live-panel',
  'live-banner',
  'tool-card',
  'settings-card',
  'quick-pill',
  'entry',
]

function stripModuleSyntax(source) {
  return source
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => {
      if (/^\s*import\b/.test(line) && /from\s+['"]\.\/[^'"]+['"]/.test(line)) return false
      if (/^\s*export\s*\{[^}]*\}\s*;?\s*$/.test(line)) return false
      return true
    })
    .map(line => line.replace(/^(\s*)export\s+((?:async\s+)?(?:function|const|let|var|class)\b)/, '$1$2'))
    .join('\n')
    .trim()
}

export function buildClientSource() {
  const parts = MODULES.map((name) => {
    const raw = readFileSync(join(SRC, `${name}.js`), 'utf8')
    return `    // --- ${name}.js ---\n${stripModuleSyntax(raw).split('\n').map(l => (l ? `    ${l}` : '')).join('\n')}`
  })
  return `/* eslint-disable */
// 自动生成文件（运行 node scripts/build-client.mjs 更新），请勿手改。
window.__ModuleLoader__.load({
  id: ${JSON.stringify(PKG.name)},
  factory: (require) => {
${parts.join('\n\n')}

    return clientModule
  },
})
`
}

const next = buildClientSource()
if (process.argv.includes('--check')) {
  const current = readFileSync(OUT, 'utf8')
  if (current !== next) {
    console.error('[build-client] client.js 与 src/client 不一致，请运行 npm run build:client')
    process.exit(1)
  }
  console.log('[build-client] client.js 校验通过')
} else {
  writeFileSync(OUT, next, 'utf8')
  console.log(`[build-client] 已生成 client.js（${Buffer.byteLength(next)} 字节）`)
}
