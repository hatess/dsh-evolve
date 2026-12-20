/**
 * Memory injection: the top-k verified experiences of the relevant scope enter
 * the next model step through `agent.inject()`, which does NOT wake the driver
 * (verified at `dsh-agent/src/runtime-types.ts:271`; the `createUserMessage`
 * + `source` shape is the pattern used by `dsh-schedule/src/index.ts:769`).
 *
 * Only experience-library entries are injected — never raw session logs
 * (architecture §5.3 invariant 9).
 *
 * @module dsh-evolve/host/memory/injector
 */

import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Ledger } from '../ledger/store.ts'
import { renderExperience, searchExperiences } from './experiences.ts'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    /** Model-facing context injected by the Evolve memory layer. */
    'Evolve': { kind: 'Evolve' }
  }
}

/** What the injector needs to pick experiences for one agent. */
export interface InjectContext {
  taskClass?: string
  projectRoot?: string
  sessionId?: string
  /** How many entries to inject; defaults to 3. */
  limit?: number
}

/**
 * Inject the top-k experiences of one scope into one agent.
 * @param ledger - the ledger.
 * @param agent - the receiving agent.
 * @param context - the scope to match.
 * @returns the injected entries.
 */
export function injectExperiences(ledger: Ledger, agent: Agent, context: InjectContext): import('../ledger/domain.ts').ExperienceRecord[] {
  const hits = searchExperiences(ledger, {
    taskClass: context.taskClass,
    projectRoot: context.projectRoot,
    sessionId: context.sessionId,
    limit: context.limit ?? 3,
  })
  if (hits.length === 0) return []
  const text = hits.map(renderExperience).join('\n\n')
  // `inject` queues model-facing context for the next pre-step without waking
  // the driver; a running driver claims it at the nearest later step boundary.
  agent.inject(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'Evolve' } }))
  return hits
}
