/*
 * 反重力决策大脑 — 配置行入口（agy-brain-config）。
 * Schema 与运行时分离（config-runtime.js 零依赖，方便独立测试与验证）。
 */
import z from '@deepseek-ai/schemastery'
import { mountConfigRuntime } from './config-runtime.js'
import { AGY_EFFORTS, CONFIG_ENTRY_ID } from './shared.js'

export const name = CONFIG_ENTRY_ID
export const inject = []

export const Config = z.object({
  model: z.string()
    .default('')
    .volatile()
    .description('决策大脑使用的谷歌模型 ID（留空则使用本机 agy 默认模型，建议在插件面板下拉选择）。'),
  effort: z.union([z.const(''), ...AGY_EFFORTS.map(v => z.const(v))])
    .default('')
    .volatile()
    .description('思考深度（若模型 ID 已自带 -low/-medium/-high/-xhigh 后缀，会自动以模型 ID 为准）。'),
  enabledByDefault: z.boolean()
    .default(true)
    .volatile()
    .description('新建对话是否默认自动开启反重力决策大脑。'),
  directPlan: z.boolean()
    .default(true)
    .volatile()
    .description('发消息第一棒是否直接交给 agy 规划编排（遵循 DSH 指令、安全调用 DSH 只读工具），编排完再交由 DSH 所选模型执行。'),
  allowPlanDshWrite: z.boolean()
    .default(false)
    .volatile()
    .description('安全开关（默认关闭）：是否允许 agy 在规划阶段调用 DSH 的写入/命令类敏感工具。'),
  allowBrainExecute: z.boolean()
    .default(true)
    .volatile()
    .description('是否允许在执行模型卡壳时，临时请大脑（agy_execute）亲自修改文件或运行命令。'),
  requireReview: z.boolean()
    .default(true)
    .volatile()
    .description('改动工作区后是否要求通过大脑验收才能收尾（可随时一键放行）。'),
  maxReviewRounds: z.number()
    .default(3)
    .volatile()
    .description('连续验收不通过的最大自动复审轮次，达到后停止循环并交由您决策。'),
  proxy: z.string()
    .default('')
    .volatile()
    .description('可选：仅传给 agy 子进程的代理地址（如 http://127.0.0.1:7890），不影响系统代理。'),
  agyCommand: z.string()
    .default('')
    .volatile()
    .description('可选：自定义本机官方 agy 可执行文件完整路径；留空自动查找。'),
})

export function apply(ctx, config = {}) {
  return mountConfigRuntime(ctx, config)
}
