/**
 * Executable instruction templates.
 *
 * A candidate whose `op.value` only restates the hypothesis ("adjust X to lower
 * Y") is not a change the agent can follow: it is a description of a change, not
 * the change. Every template below produces concrete behavioural rules — what to
 * do first, what to avoid, when to stop — and `isActionable` rejects anything
 * that reads like a restatement.
 *
 * These are GENERAL rules, not tailored to a specific conversation. When
 * `llmGeneratorEnabled` is on, the Host may prefer an LLM-written instruction
 * grounded in the actual dialogue; the template is the fallback.
 *
 * @module dsh-evolve/host/proposal/instructions
 */

import type { HypothesisKind, MetricKey } from '../ledger/domain.ts'

/** One generated instruction. */
export interface Instruction {
  /** The model-facing rule text. */
  text: string
  /** Whether the text carries an executable rule rather than a restatement. */
  actionable: boolean
}

/** Markers that make a sentence an instruction rather than a description. */
const ACTION_MARKERS = [
  '不要', '先', '再', '必须', '避免', '改成', '改用', '检查', '确认', '逐条',
  '一次', '只', '合并', '针对', '如果', '遇到', '除非', 'instead', 'before', 'after',
]

/**
 * Whether a text is an executable rule rather than a restatement.
 * @param text - the candidate instruction.
 * @returns `true` when it carries at least one imperative marker.
 */
export function isActionable(text: string): boolean {
  return ACTION_MARKERS.some(marker => text.includes(marker))
}

/** Split a `tool::code` target into its parts. */
function splitTarget(targetId: string): { tool: string; code: string } {
  const separator = targetId.indexOf('::')
  return separator < 0
    ? { tool: targetId, code: '同一个错误' }
    : { tool: targetId.slice(0, separator), code: targetId.slice(separator + 2) }
}

/** The template table, keyed by hypothesis kind and metric. */
const TEMPLATES: Partial<Record<HypothesisKind, Partial<Record<MetricKey, (targetId: string) => string>>>> = {
  'prompt-tweak': {
    S1_TSR: () => [
      '动手前先确认目标：要求不明确时先问一句再开始。',
      '完成后逐条对照要求检查，缺一项就补上再回复。',
      '不要在没有确认的情况下扩大改动范围。',
    ].join('\n'),
    S5_CD: () => [
      '先给结论，再展开细节；不要用整段复述用户的问题。',
      '一次只给一个建议或一个方案，不要并列一堆选项让用户挑。',
      '用户指出问题时，先说明哪一点错了，再给修正后的结果，不要重复原答案。',
    ].join('\n'),
    S2_FPR: () => [
      '第一次就按用户要求的形式和步骤做，不要先探索再回头改。',
      '动手前把「要交付什么」复述一遍确认，再开始。',
    ].join('\n'),
    S6_EFN: () => [
      '回答先用一句话给结论，再展开细节。',
      '不要用「好的」「当然」这类空开场。',
    ].join('\n'),
  },
  'tool-strategy': {
    S3_TUQ: targetId => [
      `调用 ${targetId} 前先检查参数是否完整、路径是否存在。`,
      '工具报错时先读错误信息，针对原因改参数再重试；不要原样重试同一个调用。',
      '同一工具连续失败两次就换方法，不要继续重试。',
    ].join('\n'),
    S7_CPO: () => [
      '先判断能不能直接回答；能直接回答就不要调用工具。',
      '需要调用时，一次调用尽量拿全信息，不要分多次小调用。',
      '要读多个文件时先列清单再批量读，不要一个一个读。',
    ].join('\n'),
  },
  'failure-avoidance': {
    S4_ERR: targetId => {
      const { tool, code } = splitTarget(targetId)
      return [
        `遇到 ${tool} 报 ${code} 时不要重试同一调用，改用别的工具或换参数。`,
        '重试前先改变参数或换一个工具，原样重试视为无效。',
        '同一错误出现两次就换策略，并把这个坑记下来。',
      ].join('\n')
    },
  },
  'preference': {
    S6_EFN: () => [
      '回答先用一句话给结论，再展开细节。',
      '不要用「好的」「当然」这类空开场。',
      '用户没问背景的不要先铺背景。',
    ].join('\n'),
  },
  'experience': {
    S6_EFN: () => [
      '把这次做对的做法记成一条可复用的规则，而不是一句总结。',
      '规则要写成「遇到什么情况就做什么」，不要写成形容词。',
    ].join('\n'),
  },
  'fewshot-add': {
    S2_FPR: () => [
      '第一次就按这个范例的格式和步骤做，不要先探索再回头改。',
      '照范例的结构输出，不要自由发挥。',
    ].join('\n'),
  },
  'tool-description': {
    S3_TUQ: targetId => [
      `在 ${targetId} 的描述里写清三件事：什么时候用、什么时候不要用、失败时先看哪个字段。`,
      '不要只写「用于处理相关任务」这类空话。',
    ].join('\n'),
  },
  'skill-distill': {
    S3_TUQ: () => [
      '把步骤写成可执行的顺序：先做什么、再做什么、怎么验证。',
      '每一步都要有可观察的完成条件，不要写「适当处理」。',
    ].join('\n'),
  },
  'project-context': {
    S6_EFN: () => [
      '把项目约定写成「做 X 之前必须先 Y」的形式。',
      '不要写无法验证的偏好描述。',
    ].join('\n'),
  },
}

/** The fallback per kind, used when the metric has no specific template. */
const FALLBACKS: Partial<Record<HypothesisKind, (targetId: string) => string>> = {
  'prompt-tweak': () => [
    '先确认目标再动手；要求不明确时先问一句。',
    '完成后逐条对照要求检查，不要遗漏。',
  ].join('\n'),
  'tool-strategy': targetId => [
    `调用 ${targetId} 前先检查参数；失败时读错误信息再重试，不要盲目重试。`,
    '一次调用尽量拿全信息，不要分多次小调用。',
  ].join('\n'),
  'failure-avoidance': targetId => {
    const { tool, code } = splitTarget(targetId)
    return `遇到 ${tool} 报 ${code} 时不要重试同一调用，改用别的工具或换参数。`
  },
  'preference': () => '回答先用一句话给结论，再展开细节；不要用空开场。',
  'experience': () => '把这次做对的做法记成一条可复用的规则：遇到什么情况就做什么，不要写成形容词。',
  'fewshot-add': () => '第一次就按范例的格式和步骤做，不要先探索再回头改。',
  'tool-description': targetId => `在 ${targetId} 的描述里写清什么时候用、什么时候不要用、失败时先看哪个字段。`,
  'skill-distill': () => '把步骤写成可执行的顺序：先做什么、再做什么、怎么验证。',
  'project-context': () => '把项目约定写成「做 X 之前必须先 Y」的形式。',
  'config-change': () => '先确认要改的配置项和影响范围，再改；改完验证一次。',
  'preset-change': () => '先确认预设的插件列表和影响范围，再插入；不要覆盖已有预设。',
}

/**
 * Build the instruction for one hypothesis.
 * @param kind - the hypothesis kind.
 * @param metric - the metric the hypothesis targets.
 * @param targetId - the concrete target.
 * @returns the instruction, or `undefined` when nothing actionable was produced.
 */
export function instructionFor(kind: HypothesisKind, metric: MetricKey, targetId: string): Instruction | undefined {
  const specific = TEMPLATES[kind]?.[metric]
  const text = specific !== undefined ? specific(targetId) : FALLBACKS[kind]?.(targetId)
  if (text === undefined || text.trim().length === 0) return undefined
  return { text, actionable: isActionable(text) }
}
