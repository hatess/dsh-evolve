/**
 * The governance gate: mode, drift budget, cooldown, allow/deny lists, evidence
 * and the per-layer auto thresholds. Every application passes through here
 * before the applier runs (architecture §2.4, §5.3).
 *
 * @module dsh-evolve/host/guard/policy
 */

import type { Mode, Policy, PosteriorRecord } from '../ledger/domain.ts'
import type { Ledger } from '../ledger/store.ts'
import type { ChangeSet } from '../proposal/changeset.ts'

/** What the gate needs to decide. */
export interface GateInput {
  policy: Policy
  changeSet: ChangeSet
  posterior: PosteriorRecord | undefined
  /** The hypothesis evidence, for `requireEvidence`. */
  evidence: readonly string[]
  now: number
  ledger: Ledger
  /** The effective mode after the confidence check. */
  mode: Mode
  /** Who is applying: a user click or the auto path. */
  appliedBy: 'user' | 'auto'
}

/** The gate's verdict. */
export interface GateResult {
  ok: boolean
  reason: string
  auto: boolean
}

/** Whether a value matches a pattern with an optional trailing `*`. */
export function matchesPattern(value: string, pattern: string): boolean {
  if (pattern.endsWith('*')) return value.startsWith(pattern.slice(0, -1))
  return value === pattern
}

/** Whether any op touches a forbidden target. */
export function forbiddenHit(policy: Policy, changeSet: ChangeSet): string | undefined {
  for (const op of changeSet.ops) {
    for (const pattern of policy.forbiddenTargets) {
      if (matchesPattern(op.targetType, pattern) || matchesPattern(op.targetId, pattern)) return `${op.targetType}/${op.targetId}`
    }
  }
  return undefined
}

/** Whether every op target is inside the allow list. */
export function allowedHit(policy: Policy, changeSet: ChangeSet): string | undefined {
  for (const op of changeSet.ops) {
    if (!policy.allowedTargets.includes(op.targetType)) return op.targetType
  }
  return undefined
}

/** The auto thresholds of one layer. */
export function layerThresholds(policy: Policy, layer: PosteriorRecord['layer']): { minSamples: number; mean: number } {
  if (layer === 'capability') return { minSamples: policy.capabilityMinSamples, mean: policy.capabilityAutoThreshold }
  return { minSamples: policy.minSamples, mean: policy.autoThreshold }
}

/** Whether a posterior may drive auto-apply for its layer. */
export function autoEligible(policy: Policy, posterior: PosteriorRecord | undefined): boolean {
  if (posterior === undefined) return false
  if (posterior.layer === 'memory' && !policy.memoryAutoAllowed) return false
  const thresholds = layerThresholds(policy, posterior.layer)
  return posterior.n >= thresholds.minSamples && posterior.mean >= thresholds.mean && posterior.ci95[0] >= policy.autoFloor
}

/**
 * Evaluate one application against the policy.
 * @param input - the gate input.
 * @returns the verdict and its reason.
 */
export function evaluateGate(input: GateInput): GateResult {
  const { policy, changeSet, posterior, evidence, now, ledger, mode, appliedBy } = input
  if (!policy.enabled) return { ok: false, reason: 'Evolve is disabled', auto: false }
  if (mode === 'off') return { ok: false, reason: 'mode is off', auto: false }
  // `dry-run` designs and previews but never writes. The check belongs here, in
  // the gate, so no caller can bypass it by forgetting to check the mode.
  if (mode === 'dry-run') return { ok: false, reason: 'mode is dry-run', auto: false }
  const forbidden = forbiddenHit(policy, changeSet)
  if (forbidden !== undefined) return { ok: false, reason: `target is forbidden: ${forbidden}`, auto: false }
  const notAllowed = allowedHit(policy, changeSet)
  if (notAllowed !== undefined) return { ok: false, reason: `target type is not allowed: ${notAllowed}`, auto: false }
  if (policy.requireEvidence && evidence.length === 0) return { ok: false, reason: 'hypothesis has no evidence', auto: false }
  if (appliedBy === 'auto' && mode !== 'auto') return { ok: false, reason: 'auto application requires mode=auto', auto: false }
  if (appliedBy === 'auto' && !autoEligible(policy, posterior)) {
    return { ok: false, reason: 'posterior does not unlock auto for this layer', auto: false }
  }
  if (!ledger.budgetAvailable(now, policy.windowMs, policy.maxChangesPerWindow)) {
    return { ok: false, reason: 'drift budget exhausted for this window', auto: false }
  }
  if (ledger.cooldownActive(changeSet.targetId, now, policy.cooldownMs)) {
    return { ok: false, reason: 'target is inside its cooldown', auto: false }
  }
  return { ok: true, reason: appliedBy === 'auto' ? 'auto applied' : 'approved', auto: appliedBy === 'auto' }
}

/**
 * Resolve the effective mode for one change: `auto` only when the policy mode
 * is `auto` AND the posterior unlocks it; otherwise the policy mode.
 * @param policy - the policy.
 * @param posterior - the target's posterior.
 * @returns the effective mode.
 */
export function effectiveMode(policy: Policy, posterior: PosteriorRecord | undefined): Mode {
  if (policy.mode !== 'auto') return policy.mode
  return autoEligible(policy, posterior) ? 'auto' : 'confirm'
}
