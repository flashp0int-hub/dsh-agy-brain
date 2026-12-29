/*
 * 反重力决策大脑 — 结构化验收规则与判定器。
 * 强制采用 JSON Schema，由插件本地代码复核严重度；解析失败绝不猜测放行。
 */

export const SEVERITIES = ['blocker', 'major', 'minor', 'nit']
export const BLOCKING_SEVERITIES = new Set(['blocker', 'major'])

export const REVIEW_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fail'] },
    summary: { type: 'string', description: '用通俗简体中文一句话总结本次验收结论' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          severity: { type: 'string', enum: SEVERITIES },
          file: { type: 'string' },
          line: { type: 'integer' },
          problem: { type: 'string' },
          fix: { type: 'string' },
        },
        required: ['severity', 'problem'],
      },
    },
  },
  required: ['verdict', 'summary', 'findings'],
}

/** 从结果或文本中严格提取结构化验收对象；无法验证则抛错（绝不假装通过） */
export function parseReviewOutput(structured, rawText) {
  let obj = structured
  if (!obj || typeof obj !== 'object') {
    const text = String(rawText ?? '').trim()
    const candidate = extractJsonObject(text)
    if (!candidate) {
      throw new Error('agy 未返回有效的结构化验收结果，为保障质量已拒绝自动放行，请重试或人工查看输出。')
    }
    try {
      obj = JSON.parse(candidate)
    } catch {
      throw new Error('agy 返回的验收 JSON 格式无法解析，已拒绝自动放行，请重试。')
    }
  }
  const rawVerdict = String(obj.verdict ?? '').toLowerCase()
  if (rawVerdict !== 'pass' && rawVerdict !== 'fail') {
    throw new Error(`agy 验收结论字段无效（${obj.verdict}），已拒绝自动放行。`)
  }
  const findings = Array.isArray(obj.findings)
    ? obj.findings
      .filter(f => f && typeof f === 'object' && typeof f.problem === 'string' && f.problem.trim().length > 0)
      .map(f => ({
        severity: SEVERITIES.includes(String(f.severity ?? '').toLowerCase())
          ? String(f.severity).toLowerCase()
          : 'minor',
        file: typeof f.file === 'string' ? f.file : undefined,
        line: Number.isInteger(f.line) && f.line > 0 ? f.line : undefined,
        problem: f.problem.trim(),
        fix: typeof f.fix === 'string' && f.fix.trim().length > 0 ? f.fix.trim() : undefined,
      }))
    : []

  const blocking = findings.filter(f => BLOCKING_SEVERITIES.has(f.severity))
  // 插件客观复核：只要存在 blocker 或 major，即便模型误写 pass，仍判定 fail！
  let finalVerdict = (rawVerdict === 'fail' || blocking.length > 0) ? 'fail' : 'pass'
  if (finalVerdict === 'fail' && blocking.length === 0) {
    findings.unshift({
      severity: 'major',
      problem: 'agy 判定验收未通过，但未指明具体阻塞项，请根据摘要核查后复审。',
    })
  }
  const summary = typeof obj.summary === 'string' && obj.summary.trim().length > 0
    ? obj.summary.trim()
    : (finalVerdict === 'pass' ? '验收通过。' : '验收未通过，请修复阻塞问题后复审。')
  return {
    verdict: finalVerdict,
    summary,
    findings,
    blocking: findings.filter(f => BLOCKING_SEVERITIES.has(f.severity)),
  }
}

function extractJsonObject(text) {
  if (!text) return null
  if (text.startsWith('{') && text.endsWith('}')) return text
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  if (fence && fence[1].trim().startsWith('{')) return fence[1].trim()
  const first = text.indexOf('{')
  const last = text.lastIndexOf('}')
  if (first !== -1 && last > first) return text.slice(first, last + 1)
  return null
}

/** 格式化验收结果为易读的简体中文说明 */
export function formatReviewReport(review, meta = {}) {
  const badge = review.verdict === 'pass'
    ? (review.findings.length > 0 ? '通过（含轻微建议）' : '验收通过')
    : (review.verdict === 'stale' ? '结果已过期（验收期间文件又发生变动）' : '验收未通过（已拦截收尾）')
  const lines = [
    `【反重力大脑验收】${badge}${meta.round ? ` · 第 ${meta.round} 轮` : ''}`,
    `摘要：${review.summary}`,
  ]
  if (review.findings.length > 0) {
    lines.push('', '发现的问题：')
    const labels = { blocker: '致命', major: '严重', minor: '轻微', nit: '建议' }
    for (const f of review.findings) {
      const loc = f.file ? `（${f.file}${f.line ? `:${f.line}` : ''}）` : ''
      const fix = f.fix ? `\n  修改建议：${f.fix}` : ''
      lines.push(`- [${labels[f.severity] ?? f.severity}]${loc} ${f.problem}${fix}`)
    }
  }
  return lines.join('\n')
}
