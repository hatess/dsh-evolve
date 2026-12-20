/**
 * The `self_iterate` storage domain: every record the learning loop owns.
 *
 * All writes go through `ctx.storageDomain.open(defineDomain(...))`; the plugin
 * never reads or rewrites the profile patch. Mechanism verified at
 * `@deepseek-ai/dsh-storage-domain/src/spec.ts:91-147` (`domainTable`,
 * `defineDomain`) and `:35-72` (`DomainSpec`).
 *
 * Naming note: `defineDomain` validates the domain and table names against
 * `UNIT_NAME_RE = /^[a-z][a-z0-9_]*$/` (`@deepseek-ai/dsh-storage/src/backend.ts:10`),
 * so the domain is `self_iterate` (underscore, not hyphen) and the project
 * context table is `project_context`.
 *
 * @module dsh-evolve/host/ledger/domain
 */

import { z } from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type { Mode, SiWeights } from '../config.ts'

/** The three learning layers. */
export const LAYERS = ['config', 'capability', 'memory'] as const
export type Layer = (typeof LAYERS)[number]

/** Every hypothesis / change type the loop can produce. */
export const HYPOTHESIS_KINDS = [
  'prompt-tweak',
  'tool-description',
  'preset-change',
  'config-change',
  'skill-distill',
  'fewshot-add',
  'tool-strategy',
  'failure-avoidance',
  'preference',
  'project-context',
  'experience',
] as const
export type HypothesisKind = (typeof HYPOTHESIS_KINDS)[number]

/** Every writable target type. */
export const TARGET_TYPES = [
  'prompt-section',
  'tool-description',
  'preset',
  'plugin-config',
  'settings',
  'skill',
  'fewshot',
  'tool-strategy',
  'pitfall',
  'preference',
  'project-context',
  'experience',
] as const
export type TargetType = (typeof TARGET_TYPES)[number]

/** Which layer a target type writes to. */
export const TARGET_LAYER: Record<TargetType, Layer> = {
  'prompt-section': 'config',
  'tool-description': 'config',
  'preset': 'config',
  'plugin-config': 'config',
  'settings': 'config',
  'skill': 'capability',
  'fewshot': 'capability',
  'tool-strategy': 'capability',
  'pitfall': 'capability',
  'preference': 'memory',
  'project-context': 'memory',
  'experience': 'memory',
}

/** Signal tiers: T1 explicit, T2 outcome, T3 proxy (ordering only). */
export const SIGNAL_TIERS = ['T1', 'T2', 'T3'] as const
export type SignalTier = (typeof SIGNAL_TIERS)[number]

/** Candidate lifecycle. */
export const CANDIDATE_STATUSES = [
  'observed',
  'proposed',
  'dry_ran',
  'awaiting_review',
  'applying',
  'applied',
  'failed',
  'rejected',
  'expired',
  'observing',
  'measured',
  'kept',
  'rolled_back',
] as const
export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number]

/** Outcome observation lifecycle. */
export const OUTCOME_STATUSES = ['registered', 'measuring', 'measured', 'expired', 'confounded'] as const
export type OutcomeStatus = (typeof OUTCOME_STATUSES)[number]

/** Verdict of one measured outcome. */
export const VERDICTS = ['improved', 'worsened', 'neutral'] as const
export type Verdict = (typeof VERDICTS)[number]

/** Trend of a posterior. */
export const TRENDS = ['rising', 'falling', 'flat'] as const
export type Trend = (typeof TRENDS)[number]

/** Who applied a journal entry. */
export const APPLIED_BYS = ['user', 'agent', 'auto'] as const
export type AppliedBy = (typeof APPLIED_BYS)[number]

/** Metric keys S1–S7. */
export const METRIC_KEYS = ['S1_TSR', 'S2_FPR', 'S3_TUQ', 'S4_ERR', 'S5_CD', 'S6_EFN', 'S7_CPO'] as const
export type MetricKey = (typeof METRIC_KEYS)[number]

const metricKeySchema = z.enum(METRIC_KEYS)
const layerSchema = z.enum(LAYERS)
const kindSchema = z.enum(HYPOTHESIS_KINDS)
const targetSchema = z.enum(TARGET_TYPES)

/** The per-metric counts a window folds from the log. */
export const countsSchema = z.object({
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
})
export type Counts = z.infer<typeof countsSchema>

/** A metric window: one comparable slice of one session. */
export const metricWindowSchema = z.object({
  sessionId: z.string().min(1),
  taskClass: z.string().min(1),
  startSeq: z.number().int().nonnegative(),
  endSeq: z.number().int().nonnegative(),
  counts: countsSchema,
  metrics: z.record(z.string(), z.number()),
  si: z.number(),
})
export type MetricWindowRecord = z.infer<typeof metricWindowSchema>

/** A signal collected from a window. */
export const signalSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  tier: z.enum(SIGNAL_TIERS),
  kind: kindSchema,
  layer: layerSchema,
  targetId: z.string().min(1),
  metric: metricKeySchema,
  direction: z.enum(['up', 'down']),
  severity: z.number().min(0),
  evidence: z.array(z.string()),
  windowStart: z.number().int().nonnegative(),
  windowEnd: z.number().int().nonnegative(),
  createdAt: z.number().int().nonnegative(),
})
export type SignalRecord = z.infer<typeof signalSchema>

/** A candidate change awaiting a decision. */
export const candidateSchema = z.object({
  id: z.string().min(1),
  hypothesisId: z.string().min(1),
  kind: kindSchema,
  layer: layerSchema,
  targetId: z.string().min(1),
  targetType: targetSchema,
  summary: z.string(),
  expected: z.object({ metric: metricKeySchema, direction: z.enum(['up', 'down']), minDeltaPct: z.number() }),
  falsifier: z.string(),
  evidence: z.array(z.string()),
  status: z.enum(CANDIDATE_STATUSES),
  changeId: z.string().optional(),
  dryRunOutput: z.string().optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
})
export type CandidateRecord = z.infer<typeof candidateSchema>

/** One write operation inside a change set. */
export const changeOpSchema = z.object({
  targetType: targetSchema,
  targetId: z.string().min(1),
  action: z.enum(['set', 'delete']),
  value: z.unknown().optional(),
})
export type ChangeOp = z.infer<typeof changeOpSchema>

/** A designed change set. */
export const changeSchema = z.object({
  id: z.string().min(1),
  hypothesisId: z.string().min(1),
  candidateId: z.string().optional(),
  layer: layerSchema,
  changeType: kindSchema,
  targetId: z.string().min(1),
  ops: z.array(changeOpSchema),
  changeSetHash: z.string().min(1),
  status: z.enum(['designed', 'awaiting_review', 'applied', 'failed', 'rolled_back']),
  createdAt: z.number().int().nonnegative(),
  appliedAt: z.number().int().nonnegative().optional(),
})
export type ChangeRecord = z.infer<typeof changeSchema>

/** One audited write. */
export const journalSchema = z.object({
  id: z.string().min(1),
  changeId: z.string().min(1),
  candidateId: z.string().optional(),
  targetType: targetSchema,
  targetId: z.string().min(1),
  op: changeOpSchema,
  // `z.unknown()` alone still requires the KEY to be present (Zod 4 reports
  // `expected nonoptional` for `{}`), and a first `set` on a target that never
  // had a value reads `undefined`, which JSON serialization drops. Both fields
  // are therefore optional so a stored record written before this fix loads.
  before: z.unknown().optional(),
  after: z.unknown().optional(),
  appliedAt: z.number().int().nonnegative(),
  appliedBy: z.enum(APPLIED_BYS),
  outcomeId: z.string().optional(),
  rolledBackAt: z.number().int().nonnegative().optional(),
  rollbackOf: z.string().optional(),
})
export type JournalEntry = z.infer<typeof journalSchema>

/** The result of measuring one outcome. */
export const outcomeResultSchema = z.object({
  metric: metricKeySchema,
  baseline: z.number(),
  treatment: z.number(),
  delta: z.number(),
  deltaPct: z.number(),
  significance: z.number(),
  n: z.number().int().nonnegative(),
  verdict: z.enum(VERDICTS),
})
export type OutcomeResult = z.infer<typeof outcomeResultSchema>

/** One registered outcome observation. */
export const outcomeSchema = z.object({
  id: z.string().min(1),
  changeId: z.string().min(1),
  hypothesisId: z.string().min(1),
  changeType: kindSchema,
  targetId: z.string().min(1),
  layer: layerSchema,
  taskClass: z.string().min(1),
  baselineWindow: z.object({
    startSeq: z.number().int().nonnegative(),
    endSeq: z.number().int().nonnegative(),
    metrics: z.record(z.string(), z.number()),
    si: z.number(),
  }),
  treatmentWindow: z.object({ startSeq: z.number().int().nonnegative(), endSeq: z.number().int().nonnegative() }).nullable(),
  status: z.enum(OUTCOME_STATUSES),
  confoundedBy: z.array(z.string()).optional(),
  result: outcomeResultSchema.optional(),
  /**
   * The metric and direction the hypothesis actually targeted. Optional so
   * records written before this field existed still load; they are marked
   * `expired` by the outcome repair instead of being measured on a guessed
   * metric.
   */
  expectedMetric: metricKeySchema.optional(),
  expectedDirection: z.enum(['up', 'down']).optional(),
  expectedMinDeltaPct: z.number().optional(),
  registeredAt: z.number().int().nonnegative(),
  measuredAt: z.number().int().nonnegative().optional(),
})
export type OutcomeRecord = z.infer<typeof outcomeSchema>

/** A Beta posterior over one (changeType × targetId). */
export const posteriorSchema = z.object({
  key: z.string().min(1),
  changeType: kindSchema,
  targetId: z.string().min(1),
  layer: layerSchema,
  alpha: z.number().positive(),
  beta: z.number().positive(),
  meanDeltaPct: z.number(),
  m2: z.number(),
  n: z.number().int().nonnegative(),
  mean: z.number().min(0).max(1),
  ci95: z.tuple([z.number(), z.number()]),
  trend: z.enum(TRENDS),
  autoEligible: z.boolean(),
  autoSince: z.number().int().nonnegative().optional(),
  demotedAt: z.number().int().nonnegative().optional(),
  demoteReason: z.string().optional(),
  lastObservedAt: z.number().int().nonnegative(),
  lastUpdatedAt: z.number().int().nonnegative(),
})
export type PosteriorRecord = z.infer<typeof posteriorSchema>

/** One experience-library entry. */
export const experienceSchema = z.object({
  id: z.string().min(1),
  layer: layerSchema,
  kind: kindSchema,
  scope: z.object({
    taskClass: z.string().optional(),
    projectRoot: z.string().optional(),
    sessionId: z.string().optional(),
  }),
  trigger: z.string(),
  content: z.string(),
  evidence: z.object({ outcomeIds: z.array(z.string()), sessionIds: z.array(z.string()) }),
  posteriorKey: z.string(),
  posteriorMean: z.number(),
  source: z.enum(['distilled', 'user', 'imported']),
  archived: z.boolean(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
})
export type ExperienceRecord = z.infer<typeof experienceSchema>

/** A few-shot example (capability layer). */
export const fewshotSchema = z.object({
  id: z.string().min(1),
  taskClass: z.string().min(1),
  trigger: z.string(),
  example: z.string(),
  posteriorKey: z.string(),
  enabled: z.boolean(),
})
export type FewshotRecord = z.infer<typeof fewshotSchema>

/** A tool-usage strategy (capability layer). */
export const strategySchema = z.object({
  id: z.string().min(1),
  taskClass: z.string().min(1),
  toolName: z.string().min(1),
  whenToUse: z.string(),
  whenNotToUse: z.string(),
  posteriorKey: z.string(),
  enabled: z.boolean(),
})
export type StrategyRecord = z.infer<typeof strategySchema>

/** A known failure pattern to avoid (capability layer). */
export const pitfallSchema = z.object({
  id: z.string().min(1),
  pattern: z.string().min(1),
  avoidance: z.string(),
  evidenceCount: z.number().int().nonnegative(),
  posteriorKey: z.string(),
  enabled: z.boolean(),
})
export type PitfallRecord = z.infer<typeof pitfallSchema>

/** A user preference (memory layer). */
export const preferenceSchema = z.object({
  id: z.string().min(1),
  scope: z.enum(['user', 'project', 'session']),
  key: z.string().min(1),
  value: z.string(),
  source: z.enum(['explicit', 'inferred']),
  confirmedBy: z.string().optional(),
  createdAt: z.number().int().nonnegative(),
})
export type PreferenceRecord = z.infer<typeof preferenceSchema>

/** Project context (memory layer). */
export const projectContextSchema = z.object({
  id: z.string().min(1),
  projectRoot: z.string().min(1),
  key: z.string().min(1),
  value: z.string(),
  source: z.enum(['explicit', 'inferred']),
  createdAt: z.number().int().nonnegative(),
})
export type ProjectContextRecord = z.infer<typeof projectContextSchema>

/** The policy singleton stored in the domain's global slot. */
export const policySchema = z.object({
  /**
   * Schema version of the stored policy. Absent on policies written before the
   * v2 repair (which renamed the `strategy` alias to `tool-strategy` and added
   * `skill`); the repair stamps it so a later user edit is never overwritten.
   */
  policyVersion: z.number().int().nonnegative().optional(),
  enabled: z.boolean(),
  mode: z.enum(['off', 'dry-run', 'confirm', 'auto']),
  siWeights: z.object({
    S1: z.number(),
    S2: z.number(),
    S3: z.number(),
    S4: z.number(),
    S5: z.number(),
    S6: z.number(),
    S7: z.number(),
  }),
  maxChangesPerWindow: z.number().int().nonnegative(),
  windowMs: z.number().int().nonnegative(),
  cooldownMs: z.number().int().nonnegative(),
  allowedTargets: z.array(z.string()),
  forbiddenTargets: z.array(z.string()),
  requireEvidence: z.boolean(),
  minSamples: z.number().int().nonnegative(),
  autoThreshold: z.number(),
  autoFloor: z.number(),
  capabilityMinSamples: z.number().int().nonnegative(),
  capabilityAutoThreshold: z.number(),
  memoryAutoAllowed: z.boolean(),
  explorationRate: z.number(),
  decayHalfLifeMs: z.number().int().nonnegative(),
  maxExperiences: z.number().int().nonnegative(),
  llmGeneratorEnabled: z.boolean(),
})
export type Policy = z.infer<typeof policySchema>

/** The current policy schema version; bump it when a repair must run again. */
export const POLICY_VERSION = 2

/** The target types a policy may allow. */
const VALID_TARGETS: ReadonlySet<string> = new Set<string>(TARGET_TYPES)

/** The pre-v2 alias that must be rewritten to its real target type. */
const TARGET_ALIASES: Readonly<Record<string, TargetType>> = { strategy: 'tool-strategy' }

/** What a policy repair changed. */
export interface PolicyRepair {
  /** Alias values rewritten to their real target type. */
  remapped: Array<[from: string, to: TargetType]>
  /** Values dropped because they are not a legal `TargetType`. */
  dropped: string[]
  /** Target types added because the policy predates them. */
  added: string[]
}

/**
 * Repair a stored policy: rewrite the pre-v2 `strategy` alias, add `skill`,
 * drop every value that is not a legal `TargetType`, de-duplicate, and stamp
 * {@link POLICY_VERSION}. Pure and synchronous, so `readPolicy()` can return
 * the repaired value immediately.
 * @param policy - the stored policy.
 * @param repair - when supplied, receives what changed.
 * @returns the repaired policy.
 */
export function sanitizePolicy(policy: Policy, repair?: PolicyRepair): Policy {
  const allowed: string[] = []
  for (const target of policy.allowedTargets) {
    const mapped = TARGET_ALIASES[target] ?? target
    if (mapped !== target) repair?.remapped.push([target, mapped])
    if (!VALID_TARGETS.has(mapped)) {
      repair?.dropped.push(target)
      continue
    }
    if (!allowed.includes(mapped)) allowed.push(mapped)
  }
  // `skill` is a legal capability-layer target; a policy written before it
  // existed simply never listed it.
  if (!allowed.includes('skill')) {
    allowed.push('skill')
    repair?.added.push('skill')
  }
  return { ...policy, allowedTargets: allowed, policyVersion: POLICY_VERSION }
}

/**
 * Whether a stored policy needs the repair.
 * @param policy - the stored policy.
 * @returns `true` when the version drifted or an illegal target is present.
 */
export function policyNeedsRepair(policy: Policy): boolean {
  if (policy.policyVersion !== POLICY_VERSION) return true
  return policy.allowedTargets.some(target => !VALID_TARGETS.has(target))
}

/** The domain declaration. */
export const SELF_ITERATE_DOMAIN = defineDomain({
  name: 'self_iterate',
  version: 2,
  // Derived, disposable data: a record that fails its schema (a schema drift
  // after an upgrade) is backed up and skipped instead of failing the whole
  // domain open, which would take the plugin — and its route — down.
  // `dsh-storage-domain` validates this field at `src/spec.ts:129-134` and the
  // JSON backend implements `backupRecord`, so the policy takes effect.
  invalidRecords: 'backup-and-skip',
  tables: {
    candidates: domainTable(candidateSchema),
    changes: domainTable(changeSchema),
    journal: domainTable(journalSchema),
    outcomes: domainTable(outcomeSchema),
    posteriors: domainTable(posteriorSchema),
    experiences: domainTable(experienceSchema),
    fewshots: domainTable(fewshotSchema),
    strategies: domainTable(strategySchema),
    pitfalls: domainTable(pitfallSchema),
    preferences: domainTable(preferenceSchema),
    project_context: domainTable(projectContextSchema),
    signals: domainTable(signalSchema),
  },
  global: {
    schema: policySchema,
    initial: {
      policyVersion: POLICY_VERSION,
      enabled: true,
      mode: 'confirm',
      siWeights: { S1: 0.3, S2: 0.2, S3: 0.15, S4: 0.15, S5: 0.1, S6: 0.1, S7: 0.1 },
      maxChangesPerWindow: 5,
      windowMs: 86_400_000,
      cooldownMs: 600_000,
      allowedTargets: ['prompt-section', 'tool-description', 'plugin-config', 'settings', 'fewshot', 'tool-strategy', 'skill', 'pitfall', 'preference', 'project-context', 'experience'],
      forbiddenTargets: ['preset-standard', 'preset-cordis', '@deepseek-ai/*'],
      requireEvidence: true,
      minSamples: 5,
      autoThreshold: 0.6,
      autoFloor: 0.5,
      capabilityMinSamples: 8,
      capabilityAutoThreshold: 0.65,
      memoryAutoAllowed: false,
      explorationRate: 0.15,
      decayHalfLifeMs: 2_592_000_000,
      maxExperiences: 500,
      llmGeneratorEnabled: false,
    } satisfies Policy,
  },
})

/** The opened domain handle type. */
export type SelfIterateDomain = Domain<typeof SELF_ITERATE_DOMAIN>

/** Policy → config projection used when the row config changes. */
export function policyFromConfig(config: {
  enabled: boolean
  mode: Mode
  siWeights: SiWeights
  maxChangesPerWindow: number
  windowMs: number
  cooldownMs: number
  allowedTargets: string[]
  forbiddenTargets: string[]
  minSamples: number
  autoThreshold: number
  autoFloor: number
  capabilityMinSamples: number
  capabilityAutoThreshold: number
  memoryAutoAllowed: boolean
  explorationRate: number
  decayHalfLifeMs: number
  maxExperiences: number
  llmGeneratorEnabled: boolean
}): Policy {
  return {
    policyVersion: POLICY_VERSION,
    enabled: config.enabled,
    mode: config.mode,
    siWeights: config.siWeights,
    maxChangesPerWindow: config.maxChangesPerWindow,
    windowMs: config.windowMs,
    cooldownMs: config.cooldownMs,
    allowedTargets: config.allowedTargets,
    forbiddenTargets: config.forbiddenTargets,
    requireEvidence: true,
    minSamples: config.minSamples,
    autoThreshold: config.autoThreshold,
    autoFloor: config.autoFloor,
    capabilityMinSamples: config.capabilityMinSamples,
    capabilityAutoThreshold: config.capabilityAutoThreshold,
    memoryAutoAllowed: config.memoryAutoAllowed,
    explorationRate: config.explorationRate,
    decayHalfLifeMs: config.decayHalfLifeMs,
    maxExperiences: config.maxExperiences,
    llmGeneratorEnabled: config.llmGeneratorEnabled,
  }
}
