/**
 * The cross-session experience library: create, search, archive, and forget.
 *
 * Ranking is by posterior mean, so a verified experience outranks a fresh one;
 * scope matches (task class, project root, session) break ties
 * (architecture §3.4.5, §2.1 R4).
 *
 * @module dsh-evolve/host/memory/experiences
 */

import type { ExperienceRecord, Layer, Policy } from '../ledger/domain.ts'
import type { Ledger } from '../ledger/store.ts'
import { nextId } from '../ledger/store.ts'

/** What a search may narrow on. */
export interface ExperienceQuery {
  taskClass?: string
  projectRoot?: string
  sessionId?: string
  layer?: Layer
  /** Maximum results; defaults to 5. */
  limit?: number
  /** Include archived entries; defaults to false. */
  includeArchived?: boolean
}

/** Create one experience entry. */
export function createExperience(input: {
  layer: Layer
  kind: ExperienceRecord['kind']
  scope?: ExperienceRecord['scope']
  trigger: string
  content: string
  evidence?: ExperienceRecord['evidence']
  posteriorKey: string
  posteriorMean: number
  source?: ExperienceRecord['source']
  now?: number
}): ExperienceRecord {
  const now = input.now ?? Date.now()
  return {
    id: nextId('expr'),
    layer: input.layer,
    kind: input.kind,
    scope: input.scope ?? {},
    trigger: input.trigger,
    content: input.content,
    evidence: input.evidence ?? { outcomeIds: [], sessionIds: [] },
    posteriorKey: input.posteriorKey,
    posteriorMean: input.posteriorMean,
    source: input.source ?? 'distilled',
    archived: false,
    createdAt: now,
    updatedAt: now,
  }
}

/** How well one entry matches the query scope. */
function scopeScore(entry: ExperienceRecord, query: ExperienceQuery): number {
  let score = 0
  if (query.taskClass !== undefined && entry.scope.taskClass === query.taskClass) score += 3
  if (query.projectRoot !== undefined && entry.scope.projectRoot === query.projectRoot) score += 2
  if (query.sessionId !== undefined && entry.scope.sessionId === query.sessionId) score += 1
  return score
}

/**
 * Search the experience library.
 * @param ledger - the ledger.
 * @param query - the scope and layer filters.
 * @returns the matching entries, best first.
 */
export function searchExperiences(ledger: Ledger, query: ExperienceQuery): ExperienceRecord[] {
  const limit = query.limit ?? 5
  return ledger.listExperiences()
    .filter(entry => query.includeArchived === true || !entry.archived)
    .filter(entry => query.layer === undefined || entry.layer === query.layer)
    .map(entry => ({ entry, score: scopeScore(entry, query) }))
    .sort((left, right) => right.entry.posteriorMean - left.entry.posteriorMean || right.score - left.score)
    .slice(0, limit)
    .map(item => item.entry)
}

/**
 * Archive entries whose posterior fell below the threshold, newest kept.
 * @param ledger - the ledger.
 * @param policy - the policy carrying `maxExperiences`.
 * @returns the number of archived entries.
 */
export async function archiveLowPosterior(ledger: Ledger, policy: Policy, threshold = 0.35): Promise<number> {
  let archived = 0
  const entries = ledger.listExperiences().filter(entry => !entry.archived)
  for (const entry of entries) {
    if (entry.posteriorMean >= threshold && entry.source !== 'user') continue
    if (entry.posteriorMean >= threshold) continue
    await ledger.putExperience({ ...entry, archived: true, updatedAt: Date.now() })
    archived += 1
  }
  // Enforce the cap: archive the lowest-posterior entries beyond `maxExperiences`.
  const live = ledger.listExperiences().filter(entry => !entry.archived)
  if (live.length > policy.maxExperiences) {
    const excess = live
      .sort((left, right) => left.posteriorMean - right.posteriorMean)
      .slice(0, live.length - policy.maxExperiences)
    for (const entry of excess) {
      await ledger.putExperience({ ...entry, archived: true, updatedAt: Date.now() })
      archived += 1
    }
  }
  return archived
}

/**
 * Forget one experience entry.
 * @param ledger - the ledger.
 * @param id - the entry id.
 * @returns whether an entry was removed.
 */
export function forgetExperience(ledger: Ledger, id: string): Promise<boolean> {
  return ledger.deleteExperience(id)
}

/** Render one entry as model-facing text. */
export function renderExperience(entry: ExperienceRecord): string {
  const scope = entry.scope.taskClass ?? entry.scope.projectRoot ?? 'general'
  return `[Evolve experience · ${entry.layer}/${scope}] ${entry.trigger}\n${entry.content}`
}
