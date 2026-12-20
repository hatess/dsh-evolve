/**
 * The confirmation card: a candidate is applied only when the user clicks a
 * verb, or when the auto path has already passed the gate. The card kind is
 * registered through `ctx.actionCards.register` (verified at
 * `Service actionCards.register`; `ActionCardKind` at
 * `dsh-action-cards/src/types.ts:74-114`).
 *
 * @module dsh-evolve/host/guard/approval
 */

import { z } from 'zod'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ActionCardFields, ActionCardProposalOf, ActionCardResult } from '@deepseek-ai/dsh-action-cards'

/** The card's `action` field. */
export const CANDIDATE_CARD_ACTION = 'self_iterate_candidate'

/** The card's details schema. */
export const candidateDetails = z.object({
  candidateId: z.string().min(1),
  summary: z.string(),
  layer: z.string(),
  targetId: z.string(),
  expected: z.string(),
  diff: z.string(),
})

/** What the card's verbs do. */
export interface CandidateCardHandlers {
  /** Apply the candidate. */
  approve(candidateId: string, agent: Agent): Promise<ActionCardResult>
  /** Reject the candidate. */
  reject(candidateId: string, agent: Agent): Promise<ActionCardResult>
  /** Preview the candidate without applying it. */
  dryRun(candidateId: string, agent: Agent): Promise<ActionCardResult>
}

/** The card kind definition. */
export function candidateCardKind(handlers: CandidateCardHandlers) {
  return {
    action: CANDIDATE_CARD_ACTION,
    details: candidateDetails,
    verbs: {
      approve: { global: true, writes: true },
      'dry-run': { global: true },
    },
    openPhases: ['awaiting_review'],
    statusGuidance: 'A Evolve candidate was approved, rejected, or previewed. Report the recorded status; do not re-apply it.',
    async act(agent: Agent, proposal: ActionCardProposalOf<z.infer<typeof candidateDetails>>, verb: string, _payload: ActionCardFields | undefined): Promise<ActionCardResult> {
      const candidateId = proposal.details.candidateId
      if (verb === 'approve') return handlers.approve(candidateId, agent)
      if (verb === 'dry-run') return handlers.dryRun(candidateId, agent)
      return { status: 'refused', reason: `unknown verb: ${verb}` }
    },
  }
}

/**
 * Register the candidate card kind.
 * @param host - the host context carrying `actionCards`.
 * @param handlers - the verb handlers.
 * @returns the disposer, or `undefined` when `actionCards` is unavailable.
 */
export function registerCandidateCards(host: Context, handlers: CandidateCardHandlers): (() => void) | undefined {
  const actionCards = host.get('actionCards')
  if (actionCards === undefined) return undefined
  return actionCards.register(candidateCardKind(handlers))
}
