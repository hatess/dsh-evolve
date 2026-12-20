/**
 * The learning-loop status strip: the seven stages of the loop, in order, each
 * with the queue it feeds right now.
 *
 * Stage names are localized through `ctx.locale.bind` (`loop.stage.*`), so a
 * locale switch re-renders them without re-registering, and the queue a stage
 * reports is the Host's own count — this component never derives one.
 *
 * @module dsh-evolve/client/components/LoopStatus
 */

import { h } from '../h.ts'
import type { Translate } from '../locale.ts'
import { Chip, Empty } from '../ui.tsx'

/** The loop status payload. */
export interface LoopStatusView {
  pendingReview: number
  observing: number
  pendingDistillation: number
  journal: number
  mode: string
  budgetUsed: number
  budgetMax: number
  /** Minimum observations before a metric's direction is meaningful. */
  minSamples?: number
}

/** What the strip renders. */
export interface LoopStatusProps {
  status: LoopStatusView
  t: Translate
  emptyTitle?: string
  emptyBody?: string
}

/**
 * The seven stages of the learning loop, in order, each mapped to the queue
 * whose size shows its progress. The keys are locale keys, never literal text.
 */
const STAGES: ReadonlyArray<readonly [Key, keyof LoopStatusView]> = [
  ['loop.stage.signals', 'journal'],
  ['loop.stage.hypotheses', 'pendingReview'],
  ['loop.stage.design', 'pendingReview'],
  ['loop.stage.apply', 'journal'],
  ['loop.stage.measure', 'observing'],
  ['loop.stage.posterior', 'pendingDistillation'],
  ['loop.stage.adjust', 'pendingDistillation'],
]

/** The queues the strip summarises, in loop order. */
const QUEUES: ReadonlyArray<readonly [Key, keyof LoopStatusView, 'info' | 'warn' | 'good' | 'idle']> = [
  ['loop.pendingReview', 'pendingReview', 'warn'],
  ['loop.observing', 'observing', 'info'],
  ['loop.pendingDistillation', 'pendingDistillation', 'good'],
  ['loop.journal', 'journal', 'idle'],
]

/** The strip. */
export function LoopStatus(props: LoopStatusProps) {
  const t = props.t
  const status = props.status
  const idle = QUEUES.every(([, field]) => (status[field] ?? 0) <= 0)
  if (idle) {
    return h(Empty, {
      title: props.emptyTitle ?? t('loop.empty.title'),
      body: props.emptyBody ?? t('loop.empty.body'),
    })
  }

  return h('div', { className: 'si-stack' }, [
    h('div', { key: 'pipeline', className: 'si-loop', role: 'list', 'aria-label': t('loop.status') }, [
      ...STAGES.flatMap(([stageKey, queue], index) => {
        const value = status[queue] ?? 0
        const stage = h('div', {
          key: stageKey,
          className: 'si-stage',
          'data-active': value > 0 ? '' : undefined,
          role: 'listitem',
          title: t('loop.stage.index', { n: index + 1 }),
        }, [
          h('span', { key: 'index', className: 'si-stage-index' }, String(index + 1)),
          h('span', { key: 'name', className: 'si-stage-name' }, t(stageKey)),
          h('span', { key: 'count', className: 'si-stage-count' }, String(value)),
        ])
        if (index === STAGES.length - 1) return [stage]
        return [stage, h('span', { key: `link-${index}`, className: 'si-stage-link', 'aria-hidden': 'true' }, '→')]
      }),
    ]),
    h('div', { key: 'queues', className: 'si-queues' }, [
      h('span', { key: 'label', className: 'si-caption' }, t('loop.queue.label')),
      ...QUEUES.map(([labelKey, field, tone]) => h(Chip, { key: field, tone }, `${t(labelKey)} ${status[field] ?? 0}`)),
    ]),
  ])
}
