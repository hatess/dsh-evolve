/**
 * The confidence matrix: one heat cell per `(change type × target)` posterior,
 * pivoted so a row is a target and a column is a change type — the shape the
 * architecture sketches in §3.6.2.
 *
 * The cell colour is a presentation bucket over the posterior mean, with the
 * two lower cut points taken from the policy's own `autoFloor` and
 * `autoThreshold`, so the heat and the auto gate agree. The ✓/✗ badge is the
 * Host's `autoEligible` verdict, never a local threshold.
 *
 * @module dsh-evolve/client/components/ConfidenceMatrix
 */

import { h } from '../h.ts'
import type { Key, Translate } from '../locale.ts'
import { enumLabel, fixed2, heatBucket } from '../format.ts'
import { Empty, KV } from '../ui.tsx'

/** One matrix row. */
export interface ConfidenceCell {
  key: string
  changeType: string
  targetId: string
  layer: string
  mean: number
  ci95: [number, number]
  n: number
  trend: string
  autoEligible: boolean
  state: string
}

/** What the matrix renders. */
export interface ConfidenceMatrixProps {
  cells: ConfidenceCell[]
  t: Translate
  /** The policy's CI floor for auto, when the Host sent it. */
  autoFloor?: number
  /** The policy's posterior-mean threshold for auto, when the Host sent it. */
  autoThreshold?: number
  selectedKey?: string
  onPick?: (cell: ConfidenceCell) => void
  emptyTitle?: string
  emptyBody?: string
}

/** A localised change-type label; an unknown kind falls back to its raw id. */
function kindLabel(t: Translate, changeType: string): string {
  return enumLabel(t, 'kind', changeType)
}

/** A localised layer label; an unknown layer falls back to its raw id. */
function layerLabel(t: Translate, layer: string): string {
  return enumLabel(t, 'layer', layer)
}

/** A localised auto-state label; an unknown state falls back to its raw id. */
function stateLabel(t: Translate, state: string): string {
  return enumLabel(t, 'confidence', state)
}

/** The matrix. */
export function ConfidenceMatrix(props: ConfidenceMatrixProps) {
  const t = props.t
  const cells = props.cells
  if (cells.length === 0) {
    return h(Empty, {
      title: props.emptyTitle ?? t('confidence.empty.title'),
      body: props.emptyBody ?? t('confidence.empty.body'),
    })
  }

  const targets: string[] = []
  const kinds: string[] = []
  const byKey = new Map<string, ConfidenceCell>()
  for (const cell of cells) {
    byKey.set(cell.key, cell)
    if (!targets.includes(cell.targetId)) targets.push(cell.targetId)
    if (!kinds.includes(cell.changeType)) kinds.push(cell.changeType)
  }
  // Rows and columns are ordered by evidence, so the interesting part of the
  // matrix is in the top-left corner rather than in insertion order.
  const rowScore = (target: string): number => Math.max(...cells.filter(cell => cell.targetId === target).map(cell => cell.mean))
  const kindScore = (kind: string): number => cells.filter(cell => cell.changeType === kind).length
  targets.sort((left, right) => rowScore(right) - rowScore(left) || left.localeCompare(right))
  kinds.sort((left, right) => kindScore(right) - kindScore(left) || left.localeCompare(right))

  const selected = props.selectedKey === undefined ? undefined : byKey.get(props.selectedKey)
  const floor = typeof props.autoFloor === 'number' ? props.autoFloor : 0.5
  const threshold = typeof props.autoThreshold === 'number' ? props.autoThreshold : 0.6

  return h('div', { className: 'si-stack' }, [
    h('div', { key: 'wrap', className: 'si-matrix-wrap' }, [
      h('table', { key: 'table', className: 'si-matrix', 'aria-label': t('confidence') }, [
        h('thead', { key: 'head' }, h('tr', { key: 'head-row' }, [
          h('th', { key: 'corner', className: 'si-matrix-rowhead', scope: 'col' }, t('confidence.rowhead')),
          ...kinds.map(kind => h('th', { key: kind, scope: 'col', title: kind }, kindLabel(t, kind))),
        ])),
        h('tbody', { key: 'body' }, targets.map(target => h('tr', { key: target }, [
          h('th', { key: 'rowhead', className: 'si-matrix-rowhead', scope: 'row', title: target }, target),
          ...kinds.map(kind => {
            const cell = cells.find(item => item.targetId === target && item.changeType === kind)
            if (cell === undefined) {
              return h('td', { key: kind }, h('div', {
                key: 'empty',
                className: 'si-cell',
                'data-empty': '',
                title: t('confidence.cell.empty'),
                'aria-label': `${target} · ${kindLabel(t, kind)} · ${t('confidence.cell.empty')}`,
              }, '·'))
            }
            const isSelected = props.selectedKey === cell.key
            const label = `${target} · ${kindLabel(t, kind)} · ${t('confidence.mean')} ${fixed2(cell.mean)} · ${t('confidence.n')} ${cell.n} · ${cell.autoEligible ? t('confidence.auto') : t('confidence.confirm')}`
            return h('td', { key: kind }, h('button', {
              key: 'cell',
              type: 'button',
              className: 'si-cell',
              'data-heat': heatBucket(cell.mean, floor, threshold),
              'data-selected': isSelected ? '' : undefined,
              'aria-label': label,
              'aria-pressed': isSelected ? 'true' : 'false',
              title: label,
              onClick: props.onPick === undefined ? undefined : () => props.onPick?.(cell),
            }, [
              h('span', { key: 'mean' }, fixed2(cell.mean)),
              h('span', {
                key: 'badge',
                className: 'si-cell-badge',
                'data-auto': cell.autoEligible ? '' : undefined,
                'data-noauto': cell.autoEligible ? undefined : '',
                'aria-hidden': 'true',
              }, cell.autoEligible ? '✓' : '✗'),
            ]))
          }),
        ]))),
      ]),
    ]),
    h('div', { key: 'legend', className: 'si-matrix-legend' }, [
      h('span', { key: 'scale' }, t('confidence.legend')),
      h('span', { key: 'auto' }, t('confidence.legend.auto')),
      h('span', { key: 'hint' }, t('confidence.detail.hint')),
    ]),
    selected === undefined ? null : h('dl', { key: 'detail', className: 'si-detail' }, [
      h('div', { key: 'head', style: { display: 'contents' } }, [
        h('dt', { key: 'term' }, t('confidence.detail.title')),
        h('dd', { key: 'value' }, `${kindLabel(t, selected.changeType)} · ${selected.targetId}`),
      ]),
      h(KV, { key: 'layer', term: t('confidence.colhead'), value: layerLabel(t, selected.layer) }),
      h(KV, { key: 'mean', term: t('confidence.mean'), value: fixed2(selected.mean) }),
      h(KV, {
        key: 'ci',
        term: t('confidence.ci'),
        value: `[${fixed2(selected.ci95?.[0])}, ${fixed2(selected.ci95?.[1])}]`,
      }),
      h(KV, { key: 'n', term: t('confidence.n'), value: String(Math.round(selected.n)) }),
      h(KV, { key: 'trend', term: t('confidence.trend'), value: t(`trend.${selected.trend}` as Key) }),
      h(KV, { key: 'state', term: t('confidence.state'), value: stateLabel(t, selected.state) }),
    ]),
  ])
}
