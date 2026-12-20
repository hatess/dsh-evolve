/**
 * Table CRUD, the audit journal, and the drift budget over the `self_iterate`
 * domain. Every write goes through the domain handle, so it is durable before
 * it resolves and emits `domain/changed` (`dsh-storage-domain/README.md:49-58`).
 *
 * @module dsh-evolve/host/ledger/store
 */

import { randomUUID } from 'node:crypto'
import { policyNeedsRepair, sanitizePolicy } from './domain.ts'
import type { PolicyRepair, SelfIterateDomain } from './domain.ts'
import type {
  CandidateRecord,
  ChangeRecord,
  ExperienceRecord,
  FewshotRecord,
  JournalEntry,
  OutcomeRecord,
  PitfallRecord,
  Policy,
  PosteriorRecord,
  PreferenceRecord,
  ProjectContextRecord,
  SignalRecord,
  StrategyRecord,
} from './domain.ts'

/** Prefix → id helper; ids are `prefix_<uuid>` so they sort and read well. */
export function nextId(prefix: string): string {
  return `${prefix}_${randomUUID()}`
}

/** Read every record of one table, newest first when the record carries `createdAt`. */
function all<T extends { createdAt?: number }>(table: { entries(): IterableIterator<[string, T]> }): T[] {
  const records = Array.from(table.entries(), entry => entry[1])
  return records.sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0))
}

/** The ledger facade over one opened domain. */
export interface Ledger {
  readonly domain: SelfIterateDomain
  listCandidates(): CandidateRecord[]
  getCandidate(id: string): CandidateRecord | undefined
  putCandidate(record: CandidateRecord): Promise<void>
  listChanges(): ChangeRecord[]
  getChange(id: string): ChangeRecord | undefined
  putChange(record: ChangeRecord): Promise<void>
  listJournal(): JournalEntry[]
  appendJournal(entry: JournalEntry): Promise<void>
  listOutcomes(): OutcomeRecord[]
  getOutcome(id: string): OutcomeRecord | undefined
  putOutcome(record: OutcomeRecord): Promise<void>
  listPosteriors(): PosteriorRecord[]
  getPosterior(key: string): PosteriorRecord | undefined
  putPosterior(record: PosteriorRecord): Promise<void>
  listExperiences(): ExperienceRecord[]
  getExperience(id: string): ExperienceRecord | undefined
  putExperience(record: ExperienceRecord): Promise<void>
  deleteExperience(id: string): Promise<boolean>
  listFewshots(): FewshotRecord[]
  putFewshot(record: FewshotRecord): Promise<void>
  deleteFewshot(id: string): Promise<boolean>
  listStrategies(): StrategyRecord[]
  putStrategy(record: StrategyRecord): Promise<void>
  deleteStrategy(id: string): Promise<boolean>
  listPitfalls(): PitfallRecord[]
  putPitfall(record: PitfallRecord): Promise<void>
  deletePitfall(id: string): Promise<boolean>
  listPreferences(): PreferenceRecord[]
  putPreference(record: PreferenceRecord): Promise<void>
  deletePreference(id: string): Promise<boolean>
  listProjectContext(): ProjectContextRecord[]
  putProjectContext(record: ProjectContextRecord): Promise<void>
  deleteProjectContext(id: string): Promise<boolean>
  listSignals(): SignalRecord[]
  putSignal(record: SignalRecord): Promise<void>
  readPolicy(): Policy
  writePolicy(policy: Policy): Promise<void>
  /**
   * Repair a stored policy written before the current {@link POLICY_VERSION}
   * and persist the result. Returns the repair report, or `undefined` when the
   * stored policy already conforms.
   */
  repairPolicy(): Promise<PolicyRepair | undefined>
  /** Whether another change may be applied inside the drift window. */
  budgetAvailable(now: number, windowMs: number, max: number): boolean
  /** Whether `targetId` is inside its cooldown. */
  cooldownActive(targetId: string, now: number, cooldownMs: number): boolean
  /** How many changes were applied inside the drift window. */
  appliedInWindow(now: number, windowMs: number): number
}

/**
 * Build the ledger facade.
 * @param domain - the opened `self_iterate` domain.
 * @returns the facade.
 */
export function createLedger(domain: SelfIterateDomain): Ledger {
  return {
    domain,
    listCandidates: () => all(domain.table('candidates')),
    getCandidate: id => domain.table('candidates').get(id),
    putCandidate: record => domain.table('candidates').put(record.id, record),
    listChanges: () => all(domain.table('changes')),
    getChange: id => domain.table('changes').get(id),
    putChange: record => domain.table('changes').put(record.id, record),
    listJournal: () => all(domain.table('journal')),
    appendJournal: entry => domain.table('journal').put(entry.id, entry),
    listOutcomes: () => all(domain.table('outcomes')),
    getOutcome: id => domain.table('outcomes').get(id),
    putOutcome: record => domain.table('outcomes').put(record.id, record),
    listPosteriors: () => all(domain.table('posteriors')),
    getPosterior: key => domain.table('posteriors').get(key),
    putPosterior: record => domain.table('posteriors').put(record.key, record),
    listExperiences: () => all(domain.table('experiences')),
    getExperience: id => domain.table('experiences').get(id),
    putExperience: record => domain.table('experiences').put(record.id, record),
    deleteExperience: id => domain.table('experiences').delete(id),
    listFewshots: () => all(domain.table('fewshots')),
    putFewshot: record => domain.table('fewshots').put(record.id, record),
    deleteFewshot: id => domain.table('fewshots').delete(id),
    listStrategies: () => all(domain.table('strategies')),
    putStrategy: record => domain.table('strategies').put(record.id, record),
    deleteStrategy: id => domain.table('strategies').delete(id),
    listPitfalls: () => all(domain.table('pitfalls')),
    putPitfall: record => domain.table('pitfalls').put(record.id, record),
    deletePitfall: id => domain.table('pitfalls').delete(id),
    listPreferences: () => all(domain.table('preferences')),
    putPreference: record => domain.table('preferences').put(record.id, record),
    deletePreference: id => domain.table('preferences').delete(id),
    listProjectContext: () => all(domain.table('project_context')),
    putProjectContext: record => domain.table('project_context').put(record.id, record),
    deleteProjectContext: id => domain.table('project_context').delete(id),
    listSignals: () => all(domain.table('signals')),
    putSignal: record => domain.table('signals').put(record.id, record),
    // `readPolicy` is synchronous (`domain.global.get()`), so it returns the
    // repaired value from memory immediately; `repairPolicy` persists it.
    readPolicy: () => sanitizePolicy(domain.global.get()),
    writePolicy: policy => domain.global.set(sanitizePolicy(policy)),
    async repairPolicy() {
      const stored = domain.global.get()
      if (!policyNeedsRepair(stored)) return undefined
      const repair: PolicyRepair = { remapped: [], dropped: [], added: [] }
      const repaired = sanitizePolicy(stored, repair)
      await domain.global.set(repaired)
      return repair
    },
    budgetAvailable(now, windowMs, max) {
      return appliedInWindow(domain, now, windowMs) < max
    },
    cooldownActive(targetId, now, cooldownMs) {
      const cutoff = now - cooldownMs
      for (const entry of domain.table('journal').entries()) {
        const value = entry[1]
        if (value.targetId === targetId && value.appliedAt > cutoff) return true
      }
      return false
    },
    appliedInWindow(now, windowMs) {
      return appliedInWindow(domain, now, windowMs)
    },
  }
}

function appliedInWindow(domain: SelfIterateDomain, now: number, windowMs: number): number {
  const cutoff = now - windowMs
  let count = 0
  for (const entry of domain.table('journal').entries()) {
    if (entry[1].appliedAt > cutoff) count += 1
  }
  return count
}
