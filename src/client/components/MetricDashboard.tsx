/**
 * The S1–S7 dashboard: one card per metric with its value, its meter, and the
 * direction verdict the Host computed.
 *
 * The arrow semantics live on the Host (`SmartnessView.trends`, derived from
 * `METRIC_DIRECTION` in `metrics/definitions.ts`): `up` means the value is in
 * the metric's good direction, `down` means it is not, and `none` means the
 * sample count is below the policy's `minSamples` — a dash, not a trend. This
 * component only renders that verdict, so no metric name or threshold is
 * hard-coded here. The same is true of the direction hint: it reads
 * `SmartnessView.directions`, never a metric name.
 *
 * @module dsh-evolve/client/components/MetricDashboard
 */

import { h } from '../h.ts'
import type { Key, Translate } from '../locale.ts'
import { clamp01, percent, trendGlyph, trendTone } from '../format.ts'
import { Chip, Empty, Meter } from '../ui.tsx'

/** The metric keys, in SI order. */
export const METRIC_KEYS = ['S1_TSR', 'S2_FPR', 'S3_TUQ', 'S4_ERR', 'S5_CD', 'S6_EFN', 'S7_CPO'] as const

/** The arrow a metric card shows. */
export type MetricTrend = 'up' | 'down' | 'none'

/** What the dashboard renders. */
export interface MetricDashboardProps {
  metrics: Record<string, number>
  trends: Record<string, MetricTrend>
  /** The sample count behind each metric, when the Host sent it. */
  samples?: Record<string, number>
  /** Whether a higher or a lower value is good, when the Host sent it. */
  directions?: Record<string, string>
  /** The policy's sample floor, when the Host sent it. */
  minSamples?: number
  t: Translate
  emptyTitle?: string
  emptyBody?: string
}

/** The dashboard. */
export function MetricDashboard(props: MetricDashboardProps) {
  const t = props.t
  const samples = props.samples ?? {}
  const directions = props.directions ?? {}
  const floor = typeof props.minSamples === 'number' && props.minSamples > 0 ? props.minSamples : 1
  const anySample = METRIC_KEYS.some(key => (samples[key] ?? 0) > 0)
  if (!anySample) {
    return h(Empty, {
      title: props.emptyTitle ?? t('metric.empty.title'),
      body: props.emptyBody ?? t('metric.empty.body'),
    })
  }

  return h('div', { className: 'si-metrics' }, METRIC_KEYS.map(key => {
    const raw = props.metrics[key]
    const value = typeof raw === 'number' && Number.isFinite(raw) ? clamp01(raw) : 0
    const trend = props.trends[key] ?? 'none'
    const tone = trendTone(trend)
    const sample = samples[key] ?? 0
    const insufficient = sample < floor
    const direction = directions[key]
    const directionLabel = direction === 'higher'
      ? t('metric.direction.higher')
      : direction === 'lower'
        ? t('metric.direction.lower')
        : undefined
    return h('div', {
      key,
      className: 'si-metric',
      'data-trend': trend,
    }, [
      h('div', { key: 'head', className: 'si-metric-head' }, [
        h('span', { key: 'key', className: 'si-metric-key' }, key.slice(0, 2)),
        h('span', { key: 'label', className: 'si-metric-label', title: directionLabel }, t(`metric.${key}` as Key)),
      ]),
      h('div', { key: 'value', className: 'si-metric-value' }, [
        h('span', { key: 'number' }, percent(value)),
        h('span', {
          key: 'trend',
          className: 'si-metric-trend',
          'data-trend': trend,
          'aria-label': trend === 'none' ? t('metric.insufficient') : trend === 'up' ? t('hero.verdict.improving') : t('hero.verdict.declining'),
          title: trend === 'none' ? t('metric.insufficient') : undefined,
        }, trendGlyph(trend)),
      ]),
      h(Meter, { key: 'meter', value, tone, label: t(`metric.${key}` as Key) }),
      h('div', {
        key: 'foot',
        className: 'si-metric-foot',
        'data-insufficient': insufficient ? '' : undefined,
        title: t('metrics.samples.hint'),
      }, [
        h('span', { key: 'samples' }, t('metric.samples', { n: sample, min: floor })),
        insufficient ? h(Chip, { key: 'insufficient', tone: 'warn' }, t('metric.insufficient')) : null,
      ]),
    ])
  }))
}
