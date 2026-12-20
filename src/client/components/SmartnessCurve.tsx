/**
 * The smartness curve: one point per metric window, ordered by turn count, with
 * the first window drawn as the baseline.
 *
 * The chart answers one question — is the agent getting smarter — and then hands
 * the answer to the panel: clicking a point reports it, so the panel can show
 * what that window is made of.
 *
 * @module dsh-evolve/client/components/SmartnessCurve
 */

import { h } from '../h.ts'
import type { Translate } from '../locale.ts'
import { fixed2, percent, signedFixed } from '../format.ts'
import { Empty } from '../ui.tsx'

/** One curve point. */
export interface CurvePoint {
  sessionId: string
  taskClass: string
  si: number
  turns: number
}

/** What the curve renders. */
export interface SmartnessCurveProps {
  points: CurvePoint[]
  t: Translate
  onPick?: (point: CurvePoint, index: number) => void
  selectedIndex?: number
  emptyTitle?: string
  emptyBody?: string
}

/** The chart's user-space geometry. */
const WIDTH = 720
const HEIGHT = 208
const PAD = { left: 38, right: 16, top: 16, bottom: 30 }

/** The gridline levels, in SI units. */
const LEVELS = [0, 0.25, 0.5, 0.75, 1]

/** Map one point to chart coordinates; SI is already a ratio in `[0, 1]`. */
function project(index: number, total: number, si: number) {
  const span = WIDTH - PAD.left - PAD.right
  const x = total <= 1 ? PAD.left : PAD.left + (index / (total - 1)) * span
  const clamped = Math.min(1, Math.max(0, si))
  const y = PAD.top + (1 - clamped) * (HEIGHT - PAD.top - PAD.bottom)
  return { x, y }
}

/** The curve. */
export function SmartnessCurve(props: SmartnessCurveProps) {
  const points = props.points
  const t = props.t
  if (points.length === 0) {
    return h(Empty, {
      title: props.emptyTitle ?? t('hero.empty.title'),
      body: props.emptyBody ?? t('hero.empty.body'),
    })
  }

  const baseline = points[0]?.si ?? 0
  const baselineY = project(0, 1, baseline).y
  const line = points
    .map((point, index) => {
      const { x, y } = project(index, points.length, point.si)
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  const floor = HEIGHT - PAD.bottom
  const area = points.length > 1
    ? `${line} L${project(points.length - 1, points.length, 0).x.toFixed(1)},${floor} L${PAD.left},${floor} Z`
    : undefined
  const gradientId = 'si-curve-fill'

  return h('div', { className: 'si-curve' }, [
    h('svg', {
      key: 'chart',
      className: 'si-curve-svg',
      viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      role: 'group',
      'aria-label': t('si'),
    }, [
      h('defs', { key: 'defs' }, [
        h('linearGradient', { key: 'gradient', id: gradientId, x1: '0', y1: '0', x2: '0', y2: '1' }, [
          h('stop', { key: 'top', offset: '0%', stopColor: 'var(--dsw-alias-state-business-primary)', stopOpacity: 0.22 }),
          h('stop', { key: 'bottom', offset: '100%', stopColor: 'var(--dsw-alias-state-business-primary)', stopOpacity: 0 }),
        ]),
      ]),
      ...LEVELS.map(level => {
        const y = project(0, 1, level).y
        return h('line', {
          key: `grid-${level}`,
          x1: PAD.left,
          x2: WIDTH - PAD.right,
          y1: y,
          y2: y,
          stroke: 'var(--dsw-alias-border-l1)',
          strokeWidth: 1,
          strokeDasharray: level === 0 ? undefined : '2 4',
        })
      }),
      ...LEVELS.map(level => h('text', {
        key: `level-${level}`,
        x: PAD.left - 8,
        y: project(0, 1, level).y + 3,
        textAnchor: 'end',
        fill: 'var(--dsw-alias-label-caption)',
        fontSize: 9,
      }, fixed2(level))),
      h('line', {
        key: 'baseline',
        x1: PAD.left,
        x2: WIDTH - PAD.right,
        y1: baselineY,
        y2: baselineY,
        stroke: 'var(--dsw-alias-label-caption)',
        strokeWidth: 1,
        strokeDasharray: '5 4',
      }),
      h('text', {
        key: 'baseline-label',
        x: WIDTH - PAD.right,
        y: baselineY - 4,
        textAnchor: 'end',
        fill: 'var(--dsw-alias-label-caption)',
        fontSize: 9,
      }, t('curve.baseline')),
      area === undefined ? null : h('path', { key: 'area', d: area, fill: `url(#${gradientId})`, stroke: 'none' }),
      points.length > 1
        ? h('path', {
          key: 'line',
          d: line,
          fill: 'none',
          stroke: 'var(--dsw-alias-state-business-primary)',
          strokeWidth: 2,
          strokeLinejoin: 'round',
          strokeLinecap: 'round',
        })
        : null,
      ...points.map((point, index) => {
        const { x, y } = project(index, points.length, point.si)
        const selected = props.selectedIndex === index
        const label = `${t('curve.point', { i: index + 1 })} · ${point.taskClass} · SI ${fixed2(point.si)} · ${t('hero.turns', { n: point.turns })}`
        const activate = (): void => props.onPick?.(point, index)
        return h('g', {
          key: `point-${index}`,
          className: 'si-point',
          'data-selected': selected ? '' : undefined,
          tabindex: 0,
          role: 'button',
          'aria-label': label,
          'aria-pressed': selected ? 'true' : 'false',
          onClick: props.onPick === undefined ? undefined : activate,
          onKeyDown: event => {
            const key = (event as { key?: string }).key
            if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
              event.preventDefault()
              activate()
            }
          },
        }, [
          selected
            ? h('line', {
              key: 'guide',
              x1: x,
              x2: x,
              y1: PAD.top,
              y2: floor,
              stroke: 'var(--dsw-alias-border-l3)',
              strokeWidth: 1,
            })
            : null,
          h('circle', { key: 'hit', className: 'si-point-hit', cx: x, cy: y, r: 9, fill: 'transparent', stroke: 'transparent' }),
          h('circle', {
            key: 'dot',
            cx: x,
            cy: y,
            r: selected ? 5 : 3.5,
            fill: selected ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-state-business-primary)',
            stroke: 'var(--dsw-alias-bg-layer-1)',
            strokeWidth: 1.5,
          }),
          h('title', { key: 'tip' }, label),
        ])
      }),
      h('text', {
        key: 'axis-x',
        x: WIDTH - PAD.right,
        y: HEIGHT - 8,
        textAnchor: 'end',
        fill: 'var(--dsw-alias-label-caption)',
        fontSize: 9,
      }, t('curve.axis.turns')),
    ]),
    h('div', { key: 'legend', className: 'si-curve-legend' }, [
      h('span', { key: 'legend-text' }, t('curve.legend')),
      h('span', { key: 'legend-range' }, `SI ${percent(points[0]?.si)} → ${percent(points[points.length - 1]?.si)} (${signedFixed((points[points.length - 1]?.si ?? 0) - baseline)})`),
      h('span', { key: 'legend-pick' }, t('hero.pick.hint')),
    ]),
  ])
}
