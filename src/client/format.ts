/**
 * Presentation-only formatters. Nothing here decides a metric, a threshold, or
 * a verdict: the Host owns those. These helpers only turn a number, a
 * timestamp, or a duration into localized text, and map a Host-supplied
 * verdict onto a presentation tone.
 *
 * @module dsh-evolve/client/format
 */

import type { Key, Translate } from './locale.ts'

/**
 * A localized enum label: `enumLabel(t, 'kind', 'skill-distill')` reads
 * `kind.skill-distill`. An id with no dictionary entry falls back to itself, so
 * a kind the Host adds later still renders instead of showing a raw key.
 */
export function enumLabel(t: Translate, prefix: string, value: string): string {
  if (value === undefined || value === null || value === '') return '—'
  const key = `${prefix}.${value}`
  const label = t(key as Key)
  return label === key ? value : label
}

/** A presentation tone, never a semantic judgement. */
export type Tone = 'good' | 'warn' | 'bad' | 'idle' | 'info'

/** Clamp into `[0, 1]`, treating non-finite input as 0. */
export function clamp01(value: unknown): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : 0
  return Math.min(1, Math.max(0, numeric))
}

/** A ratio as a whole percentage: `0.784` → `78%`. */
export function percent(value: unknown): string {
  return `${Math.round(clamp01(value) * 100)}%`
}

/** A signed percentage with one decimal: `6.24` → `+6.2%`. */
export function signedPercent(value: unknown, digits = 1): string {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : 0
  return `${numeric >= 0 ? '+' : ''}${numeric.toFixed(digits)}%`
}

/** A fixed-point number with a leading sign: `0.061` → `+0.061`. */
export function signedFixed(value: unknown, digits = 3): string {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : 0
  return `${numeric >= 0 ? '+' : ''}${numeric.toFixed(digits)}`
}

/** A two-decimal number: `0.7843` → `0.78`. */
export function fixed2(value: unknown): string {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : 0
  return numeric.toFixed(2)
}

/** A whole number with a thousands separator. */
export function count(value: unknown): string {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : 0
  return String(Math.round(numeric))
}

/** The tone a Host trend verdict renders as. */
export function trendTone(trend: string | undefined): Tone {
  if (trend === 'up') return 'good'
  if (trend === 'down') return 'bad'
  return 'idle'
}

/** The trend glyph the Host verdict renders as: `up` → `▲`, `down` → `▼`, else `—`. */
export function trendGlyph(trend: string | undefined): string {
  if (trend === 'up') return '▲'
  if (trend === 'down') return '▼'
  return '—'
}

/** The tone a measured verdict renders as. */
export function verdictTone(verdict: string | undefined): Tone {
  if (verdict === 'improved') return 'good'
  if (verdict === 'worsened') return 'bad'
  return 'idle'
}

/** The tone an effect percentage renders as. */
export function deltaTone(deltaPct: unknown): Tone {
  const numeric = typeof deltaPct === 'number' && Number.isFinite(deltaPct) ? deltaPct : 0
  if (numeric > 0) return 'good'
  if (numeric < 0) return 'bad'
  return 'idle'
}

/**
 * The heat bucket of a posterior mean, `0` (low) to `3` (high).
 *
 * The two lower cut points are the policy's own auto thresholds: a cell below
 * `autoFloor` is the error tint, below `autoThreshold` the warning tint. The
 * upper cut points only spread the good half of the scale.
 */
export function heatBucket(mean: unknown, autoFloor = 0.5, autoThreshold = 0.6): 0 | 1 | 2 | 3 {
  const numeric = typeof mean === 'number' && Number.isFinite(mean) ? mean : 0
  if (numeric < autoFloor) return 0
  if (numeric < autoThreshold) return 1
  if (numeric < 0.75) return 2
  return 3
}

/** A short, stable label for an opaque id (`cand_01H…` → `01H…`). */
export function shortId(id: string | undefined): string {
  if (id === undefined || id === '') return '—'
  const separator = id.lastIndexOf('_')
  const tail = separator >= 0 ? id.slice(separator + 1) : id
  return tail.length > 10 ? tail.slice(0, 10) : tail
}

/** A duration in the coarsest unit that still reads precisely. */
export function duration(t: Translate, ms: unknown): string {
  const value = typeof ms === 'number' && Number.isFinite(ms) ? Math.max(0, ms) : 0
  const minutes = Math.round(value / 60_000)
  if (minutes < 60) return t('duration.minutes', { n: count(minutes) })
  const hours = Math.round(minutes / 60)
  if (hours < 48) return t('duration.hours', { n: count(hours) })
  return t('duration.days', { n: count(Math.round(hours / 24)) })
}

/** A timestamp as a relative age, falling back to a locale date past a week. */
export function relativeTime(t: Translate, ms: unknown, now: number = Date.now()): string {
  const value = typeof ms === 'number' && Number.isFinite(ms) ? ms : 0
  if (value <= 0) return '—'
  const elapsed = Math.max(0, now - value)
  const minutes = Math.floor(elapsed / 60_000)
  if (minutes < 1) return t('time.justNow')
  if (minutes < 60) return t('time.minutesAgo', { n: count(minutes) })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('time.hoursAgo', { n: count(hours) })
  const days = Math.floor(hours / 24)
  if (days < 7) return t('time.daysAgo', { n: count(days) })
  return formatDate(value)
}

/** An absolute date in the document's language. */
export function formatDate(ms: number): string {
  const date = new Date(ms)
  const language = typeof document === 'undefined' ? undefined : document.documentElement.lang || undefined
  try {
    return date.toLocaleDateString(language, { month: 'short', day: 'numeric' })
  } catch {
    return date.toISOString().slice(0, 10)
  }
}

/** The same instant with the time of day, for a `title` tooltip. */
export function formatDateTime(ms: number): string {
  const date = new Date(ms)
  const language = typeof document === 'undefined' ? undefined : document.documentElement.lang || undefined
  try {
    return date.toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })
  } catch {
    return date.toISOString().replace('T', ' ').slice(0, 16)
  }
}
