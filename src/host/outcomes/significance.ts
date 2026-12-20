/**
 * Significance: a Beta-Binomial posterior over "did the change help", plus a
 * Welford running mean of the observed percentage delta (architecture §3.4.4).
 *
 * The Beta summary uses the normal approximation to the Beta distribution,
 * which is accurate for the sample sizes the loop works with and keeps the
 * computation dependency-free.
 *
 * @module dsh-evolve/host/outcomes/significance
 */

/** The summary of one Beta posterior. */
export interface BetaSummary {
  alpha: number
  beta: number
  mean: number
  variance: number
  ci95: [number, number]
}

/** Prior Beta parameters: one pseudo-success and one pseudo-failure. */
export const PRIOR_ALPHA = 1
export const PRIOR_BETA = 1

/** Clamp a number into `[0, 1]`. */
function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

/**
 * Summarise a Beta(α, β) posterior.
 * @param alpha - the success parameter, > 0.
 * @param beta - the failure parameter, > 0.
 * @returns the mean, variance, and 95% interval.
 */
export function betaSummary(alpha: number, beta: number): BetaSummary {
  const a = Math.max(Number.EPSILON, alpha)
  const b = Math.max(Number.EPSILON, beta)
  const total = a + b
  const mean = a / total
  const variance = (a * b) / (total * total * (total + 1))
  const spread = 1.959963984540054 * Math.sqrt(variance)
  return { alpha: a, beta: b, mean, variance, ci95: [clamp01(mean - spread), clamp01(mean + spread)] }
}

/**
 * Apply one binary observation to a Beta posterior.
 * @param alpha - the current success parameter.
 * @param beta - the current failure parameter.
 * @param improved - whether the observation was an improvement.
 * @returns the updated parameters.
 */
export function updateBeta(alpha: number, beta: number, improved: boolean): { alpha: number; beta: number } {
  return improved ? { alpha: alpha + 1, beta } : { alpha, beta: beta + 1 }
}

/** The running mean and M2 of a Welford accumulator. */
export interface WelfordState {
  mean: number
  m2: number
  n: number
}

/**
 * Fold one observation into a Welford accumulator.
 * @param state - the current accumulator.
 * @param value - the new observation.
 * @returns the updated accumulator.
 */
export function welfordUpdate(state: WelfordState, value: number): WelfordState {
  const n = state.n + 1
  const delta = value - state.mean
  const mean = state.mean + delta / n
  const m2 = state.m2 + delta * (value - mean)
  return { mean, m2, n }
}

/** The sample standard deviation of a Welford accumulator. */
export function welfordStdDev(state: WelfordState): number {
  return state.n < 2 ? 0 : Math.sqrt(state.m2 / (state.n - 1))
}

/**
 * The posterior probability that a change improved, given the observed delta.
 * A positive delta adds one success, a negative one adds one failure; a neutral
 * delta adds half of each, so a tie does not move the posterior.
 * @param alpha - the current success parameter.
 * @param beta - the current failure parameter.
 * @param delta - the observed delta.
 * @returns the updated parameters and the posterior mean.
 */
export function posteriorFromDelta(alpha: number, beta: number, delta: number): { alpha: number; beta: number; mean: number } {
  const next = delta > 0
    ? { alpha: alpha + 1, beta }
    : delta < 0
      ? { alpha, beta: beta + 1 }
      : { alpha: alpha + 0.5, beta: beta + 0.5 }
  return { ...next, mean: betaSummary(next.alpha, next.beta).mean }
}

/** The trend of a posterior given its previous mean. */
export function trendOf(previousMean: number, nextMean: number, epsilon = 0.01): 'rising' | 'falling' | 'flat' {
  if (nextMean - previousMean > epsilon) return 'rising'
  if (previousMean - nextMean > epsilon) return 'falling'
  return 'flat'
}
