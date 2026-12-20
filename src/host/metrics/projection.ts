/**
 * The `selfIterateMetrics` projection unit: a pure, synchronous fold of the
 * committed session log into the per-session counts S1–S7 need.
 *
 * Contract (verified at `@deepseek-ai/dsh-session-projection` `ProjectionDefinition`
 * and `@deepseek-ai/dsh-session-stats/src/projection.ts:107-207`):
 *   - `apply(state, event)` is pure and synchronous;
 *   - an event the unit ignores returns the SAME state reference, so the
 *     registry's `Object.is` gate keeps the change feed quiet;
 *   - the state is plain JSON and `stateVersion` bumps when the fold changes.
 *
 * The unit reads the log; it never writes it (architecture §3.2).
 *
 * @module dsh-evolve/host/metrics/projection
 */

import { z } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type { SessionProjectionSummaryExcluded } from '@deepseek-ai/dsh-session-projection/types'
import type { SessionEvent, SessionHeader, SessionLogOffset } from '@deepseek-ai/dsh-session/types'
import { computeMetrics, computeSi, EMPTY_COUNTS } from './definitions.ts'
import type { Counts, MetricKey } from '../ledger/domain.ts'
import type { SiWeights } from '../config.ts'

/** The wire view clients read. */
export interface SelfIterateMetricsView {
  counts: Counts
  taskClass: string
  metrics: Record<MetricKey, number>
  si: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Per-session smartness counts; excluded from Session summaries. */
    selfIterateMetrics: SessionProjectionSummaryExcluded<SelfIterateMetricsView>
  }
}

/** Correction markers; a short user message carrying one counts as a correction. */
const CORRECTION_MARKERS = [
  '不对', '错了', '不是这样', '不要这样', '别这样', '停', '重新', '重来', '改成', '应该是', '其实你', '你搞错',
  'no,', 'no.', 'wrong', 'actually', 'instead', 'stop', 'retry', 'incorrect', "that's not", 'you missed',
]

/** Task-class rules, first match wins. */
const TASK_CLASS_RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ['code', /代码|实现|修复|bug|函数|组件|脚本|重构|单测|code|implement|fix|bug|function|component|script|refactor|test/i],
  ['docs', /文档|说明|readme|写一?篇|总结|docs?|documentation|readme|summar/i],
  ['research', /搜索|查一下|研究|资料|search|research|look up|find out/i],
  ['ops', /部署|服务器|命令|安装|deploy|server|command|install|config/i],
]

/** Default task class when no rule matches. */
export const DEFAULT_TASK_CLASS = 'general'

/** Fold state: the counts plus the in-flight boundaries they accrue from. */
export interface SelfIterateMetricsState extends Counts {
  /** Inferred task class of the session. */
  taskClass: string
  /** Whether a user message is waiting for its first turn to close. */
  awaitingFirstTurn: boolean
  /** Whether the open turn already produced a tool error. */
  turnHadToolError: boolean
  /** Seq of the last assistant message, for correction detection. */
  lastAssistantSeq: number | null
  /** Seen `tool::code` error keys and their counts, for S4. */
  errorSeen: Record<string, number>
  /** Open tool calls by callId, for pairing. */
  pendingCalls: Record<string, string>
}

const stateSchema = z.object({
  turns: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  firstPass: z.number().int().nonnegative(),
  toolCalls: z.number().int().nonnegative(),
  toolErrors: z.number().int().nonnegative(),
  recurringErrors: z.number().int().nonnegative(),
  corrections: z.number().int().nonnegative(),
  feedbackPos: z.number().int().nonnegative(),
  feedbackNeg: z.number().int().nonnegative(),
  tokens: z.number().nonnegative(),
  taskClass: z.string().min(1),
  awaitingFirstTurn: z.boolean(),
  turnHadToolError: z.boolean(),
  lastAssistantSeq: z.number().int().nonnegative().nullable(),
  errorSeen: z.record(z.string(), z.number().int().nonnegative()),
  pendingCalls: z.record(z.string(), z.string()),
})

const viewSchema = z.object({
  counts: z.object({
    turns: z.number().int().nonnegative(),
    completed: z.number().int().nonnegative(),
    firstPass: z.number().int().nonnegative(),
    toolCalls: z.number().int().nonnegative(),
    toolErrors: z.number().int().nonnegative(),
    recurringErrors: z.number().int().nonnegative(),
    corrections: z.number().int().nonnegative(),
    feedbackPos: z.number().int().nonnegative(),
    feedbackNeg: z.number().int().nonnegative(),
    tokens: z.number().nonnegative(),
  }),
  taskClass: z.string().min(1),
  metrics: z.record(z.string(), z.number()),
  si: z.number(),
})

/** Extract the plain text of a user message. */
function messageText(message: unknown): string {
  if (message === null || typeof message !== 'object') return ''
  const content = (message as { content?: unknown }).content
  if (!Array.isArray(content)) return ''
  return content
    .map(block => {
      if (block === null || typeof block !== 'object') return ''
      const typed = block as { type?: unknown; text?: unknown }
      return typed.type === 'text' && typeof typed.text === 'string' ? typed.text : ''
    })
    .join('\n')
}

/** Whether a user message reads as a correction of the previous answer. */
export function looksLikeCorrection(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length === 0 || trimmed.length > 400) return false
  const lower = trimmed.toLowerCase()
  return CORRECTION_MARKERS.some(marker => lower.includes(marker.toLowerCase()))
}

/** Infer the task class from the first user message. */
export function inferTaskClass(text: string): string {
  for (const [name, pattern] of TASK_CLASS_RULES) {
    if (pattern.test(text)) return name
  }
  return DEFAULT_TASK_CLASS
}

/** Provider-reported total tokens, guarded like the shipped folds guard usage. */
function usageTokens(usage: unknown): number {
  if (usage === null || typeof usage !== 'object') return 0
  const total = (usage as { totalTokens?: unknown }).totalTokens
  if (typeof total === 'number' && Number.isFinite(total) && total >= 0) return total
  const input = (usage as { inputTokens?: unknown }).inputTokens
  const output = (usage as { outputTokens?: unknown }).outputTokens
  const sum = (typeof input === 'number' ? input : 0) + (typeof output === 'number' ? output : 0)
  return Number.isFinite(sum) && sum > 0 ? sum : 0
}

/** The `selfIterateMetrics` unit. */
export const selfIterateMetricsProjection = {
  key: 'selfIterateMetrics',
  stateVersion: 1,
  stateSchema,
  init: (_header: SessionHeader, _inherited: SessionLogOffset): SelfIterateMetricsState => ({
    ...EMPTY_COUNTS,
    taskClass: DEFAULT_TASK_CLASS,
    awaitingFirstTurn: false,
    turnHadToolError: false,
    lastAssistantSeq: null,
    errorSeen: {},
    pendingCalls: {},
  }),
  apply: (state: SelfIterateMetricsState, event: SessionEvent): SelfIterateMetricsState => {
    switch (event.type) {
      case 'user/message': {
        const text = messageText(event.data)
        const firstUserMessage = state.turns === 0 && state.taskClass === DEFAULT_TASK_CLASS && state.lastAssistantSeq === null
        const corrected = state.lastAssistantSeq !== null && looksLikeCorrection(text)
        const taskClass = firstUserMessage ? inferTaskClass(text) : state.taskClass
        if (taskClass === state.taskClass && !corrected && state.awaitingFirstTurn) return state
        return {
          ...state,
          taskClass,
          awaitingFirstTurn: true,
          corrections: corrected ? state.corrections + 1 : state.corrections,
        }
      }
      case 'assistant/message': {
        const tokens = usageTokens(event.data.usage)
        if (tokens === 0 && state.lastAssistantSeq === event.seq) return state
        return { ...state, lastAssistantSeq: event.seq, tokens: state.tokens + tokens }
      }
      case 'tool/call':
        return { ...state, toolCalls: state.toolCalls + 1, pendingCalls: { ...state.pendingCalls, [event.data.callId]: event.data.name } }
      case 'tool/result': {
        const callId = event.data.message.source.callId
        const pending = Object.hasOwn(state.pendingCalls, callId) ? state.pendingCalls[callId] : undefined
        const pendingCalls = { ...state.pendingCalls }
        delete pendingCalls[callId]
        const isError = event.data.message.isError === true
        if (!isError) return pending === undefined ? state : { ...state, pendingCalls }
        const tool = event.data.error?.name ?? pending ?? 'unknown'
        const code = event.data.error?.code ?? 'unknown'
        const key = `${tool}::${code}`
        const seen = (Object.hasOwn(state.errorSeen, key) ? state.errorSeen[key] : 0) + 1
        return {
          ...state,
          toolErrors: state.toolErrors + 1,
          recurringErrors: seen >= 2 ? state.recurringErrors + 1 : state.recurringErrors,
          turnHadToolError: true,
          errorSeen: { ...state.errorSeen, [key]: seen },
          pendingCalls,
        }
      }
      case 'turn/end': {
        const completed = event.data.reason.kind === 'completed'
        const firstPass = state.awaitingFirstTurn && completed && !state.turnHadToolError
        return {
          ...state,
          turns: state.turns + 1,
          completed: completed ? state.completed + 1 : state.completed,
          firstPass: firstPass ? state.firstPass + 1 : state.firstPass,
          awaitingFirstTurn: false,
          turnHadToolError: false,
        }
      }
      case 'feedback/message-put': {
        const rating = (event.data as { item?: { rating?: unknown } }).item?.rating
        if (rating !== 'positive' && rating !== 'negative') return state
        return rating === 'positive'
          ? { ...state, feedbackPos: state.feedbackPos + 1 }
          : { ...state, feedbackNeg: state.feedbackNeg + 1 }
      }
      default:
        return state
    }
  },
  wire: {
    viewSchema,
    view: (state: SelfIterateMetricsState): SelfIterateMetricsView => {
      const counts: Counts = {
        turns: state.turns,
        completed: state.completed,
        firstPass: state.firstPass,
        toolCalls: state.toolCalls,
        toolErrors: state.toolErrors,
        recurringErrors: state.recurringErrors,
        corrections: state.corrections,
        feedbackPos: state.feedbackPos,
        feedbackNeg: state.feedbackNeg,
        tokens: state.tokens,
      }
      const metrics = computeMetrics(counts)
      const weights: SiWeights = { S1: 0.3, S2: 0.2, S3: 0.15, S4: 0.15, S5: 0.1, S6: 0.1, S7: 0.1 }
      return { counts, taskClass: state.taskClass, metrics, si: computeSi(metrics, weights) }
    },
    summary: false,
  },
} satisfies ProjectionDefinition<'selfIterateMetrics', SelfIterateMetricsState>
