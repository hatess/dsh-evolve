/**
 * The runtime bundle every surface module shares: the host context, the
 * resolved config, the ledger, the target registry, and the metrics projection
 * handle. Keeping it in one place avoids import cycles between `index.ts` and
 * the surface modules.
 *
 * @module dsh-evolve/host/runtime
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { Session } from '@deepseek-ai/dsh-session/types'
import type { Config } from './config.ts'
import type { Counts } from './ledger/domain.ts'
import type { Ledger } from './ledger/store.ts'
import type { MetricWindow } from './metrics/aggregator.ts'
import { computeMetrics, computeSi } from './metrics/definitions.ts'
import type { SelfIterateMetricsState } from './metrics/projection.ts'
import type { TargetRegistry } from './apply/targets/index.ts'

/** Everything the loop and its surfaces read. */
export interface Runtime {
  readonly ctx: Context
  readonly config: Config
  readonly ledger: Ledger
  readonly targets: TargetRegistry
  readonly projection: ProjectionHandle<SelfIterateMetricsState> | undefined
  readonly now: () => number
  /** The live session of one id, when the store still holds it. */
  sessionOf(sessionId: string): Session | undefined
  /** The projection state of one session. */
  stateOf(sessionId: string): SelfIterateMetricsState | undefined
  /** The aggregated window of one session. */
  windowOf(sessionId: string): MetricWindow | undefined
  /** Every live session's window. */
  windows(): MetricWindow[]
  /** The task class of one session, defaulting to `general`. */
  taskClassOf(sessionId: string): string
  /**
   * The real tool names, when the tool registry is reachable. `undefined` when
   * it is not, in which case only the known-virtual targets are mapped.
   */
  knownTools(): ReadonlySet<string> | undefined
}

/** The counts block of one projection state. */
export function countsOf(state: SelfIterateMetricsState): Counts {
  return {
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
}

/** Build the runtime. */
export function createRuntime(input: {
  ctx: Context
  config: Config
  ledger: Ledger
  targets: TargetRegistry
  projection: ProjectionHandle<SelfIterateMetricsState> | undefined
  now?: () => number
}): Runtime {
  const now = input.now ?? Date.now
  // `sessions` and `tools` are read through `ctx.get(...)`, which Cordis only
  // resolves for a name in the fiber's inject list (`locate()` in
  // `cordis/lib/index.js`). `index.ts` therefore declares both in `inject`;
  // the `undefined` guards below stay as a fallback for a profile that lacks
  // the service.
  const sessionOf = (sessionId: string): Session | undefined => {
    const sessions = input.ctx.get('sessions')
    return sessions?.get(sessionId as never)
  }
  const stateOf = (sessionId: string): SelfIterateMetricsState | undefined => {
    const session = sessionOf(sessionId)
    if (session === undefined || input.projection === undefined) return undefined
    return input.projection.stateOf(session)
  }
  const windowOf = (sessionId: string): MetricWindow | undefined => {
    const state = stateOf(sessionId)
    if (state === undefined) return undefined
    const counts = countsOf(state)
    const metrics = computeMetrics(counts)
    return { sessionId, taskClass: state.taskClass, counts, metrics, si: computeSi(metrics, input.config.siWeights) }
  }
  return {
    ...input,
    now,
    sessionOf,
    stateOf,
    windowOf,
    windows() {
      const sessions = input.ctx.get('sessions')
      if (sessions === undefined) return []
      return sessions.list().map(session => windowOf(session.id)).filter((window): window is MetricWindow => window !== undefined)
    },
    taskClassOf: sessionId => stateOf(sessionId)?.taskClass ?? 'general',
    knownTools() {
      try {
        const tools = input.ctx.get('tools')
        if (tools === undefined) return undefined
        return new Set(tools.getAll().map(tool => tool.name))
      } catch {
        // The tool registry is optional; an unreachable one means "unknown",
        // not "no tools".
        return undefined
      }
    },
  }
}
