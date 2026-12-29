function kindLabel(kind) {
  if (kind === 'plan') return '直达规划编排'
  if (kind === 'ask') return '快速咨询'
  if (kind === 'review') return '验收把关'
  if (kind === 'execute') return '临时出手'
  return '出方案'
}

function toolDisplayLabel(toolName) {
  if (toolName === 'agy_review') return '大脑验收把关'
  if (toolName === 'agy_execute') return '大脑临时出手'
  return '大脑规划 / 判断'
}

function formatMs(ms) {
  const n = Number(ms || 0)
  if (!n || n < 0) return '0.0s'
  if (n < 60_000) return `${(n / 1000).toFixed(1)}s`
  const min = Math.floor(n / 60_000)
  const sec = Math.round((n % 60_000) / 1000)
  return `${min}分${sec}秒`
}

function formatUsageText(usage) {
  if (!usage || typeof usage !== 'object') return ''
  const bits = []
  if (usage.thinking_tokens > 0) bits.push(`思考 ${usage.thinking_tokens} tokens`)
  if (usage.output_tokens > 0) bits.push(`输出 ${usage.output_tokens} tokens`)
  if (usage.input_tokens > 0) bits.push(`输入 ${usage.input_tokens} tokens`)
  return bits.join(' · ')
}

function severityText(sev) {
  if (sev === 'blocker') return '致命'
  if (sev === 'major') return '严重'
  if (sev === 'minor') return '轻微'
  if (sev === 'nit') return '建议'
  return sev || '提示'
}

function buildFixPrompt(findings) {
  const list = Array.isArray(findings) ? findings : []
  if (list.length === 0) return ''
  return ['请按以下验收问题逐项修复，并重新验证后提交复审：', ...list.map((f, i) => {
    const loc = f.file ? `（${f.file}${f.line ? `:${f.line}` : ''}）` : ''
    const fix = f.fix ? ` 建议：${f.fix}` : ''
    return `${i + 1}. [${severityText(f.severity)}]${loc} ${f.problem}${fix}`
  })].join('\n')
}
