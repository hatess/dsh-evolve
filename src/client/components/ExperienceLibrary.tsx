/**
 * The experience library: browse, filter by layer, search, and forget the
 * entries the loop distilled from measured outcomes.
 *
 * Forgetting is destructive — the entry stops being injected into later
 * sessions — so it states its consequence inline before it runs, and the
 * confirmation lives in this component rather than in a global dialog.
 *
 * @module dsh-evolve/client/components/ExperienceLibrary
 */

import { h, React } from '../h.ts'
import type { Translate } from '../locale.ts'
import { count, enumLabel, fixed2, relativeTime } from '../format.ts'
import { Btn, Chip, Confirm, Empty, Field, Meter } from '../ui.tsx'

/** One experience entry as the route returns it. */
export interface ExperienceItem {
  id: string
  layer: 'config' | 'capability' | 'memory'
  kind: string
  trigger: string
  content: string
  posteriorMean: number
  archived: boolean
  source?: string
  evidence?: { outcomeIds?: string[]; sessionIds?: string[] }
  updatedAt?: number
}

/** What the library renders. */
export interface ExperienceLibraryProps {
  items: ExperienceItem[]
  query: string
  /** `all` or one of the three layers. */
  layer: string
  showArchived: boolean
  onQuery: (value: string) => void
  onLayer: (value: string) => void
  onToggleArchived: () => void
  onForget: (id: string) => void
  t: Translate
  /** How many entries are rendered before the list is truncated. */
  limit?: number
  emptyTitle?: string
  emptyBody?: string
  noMatchTitle?: string
  noMatchBody?: string
}

/** The layer filters, in the architecture's order. */
const LAYERS = ['config', 'capability', 'memory'] as const

/** A localised layer label; an unknown layer falls back to its raw id. */
function layerLabel(t: Translate, layer: string): string {
  return enumLabel(t, 'layer', layer)
}

/** A localised kind label; an unknown kind falls back to its raw id. */
function kindLabel(t: Translate, kind: string): string {
  return enumLabel(t, 'kind', kind)
}

/** A localised source label; an unknown source falls back to its raw id. */
function sourceLabel(t: Translate, source: string): string {
  return enumLabel(t, 'experience.source', source)
}

/** The library. */
export function ExperienceLibrary(props: ExperienceLibraryProps) {
  const t = props.t
  const [confirmId, setConfirmId] = React.useState<string | null>(null)
  const limit = typeof props.limit === 'number' && props.limit > 0 ? props.limit : 50
  const query = props.query.trim().toLowerCase()

  const visible = props.items.filter(item => props.showArchived || !item.archived)
  const filtered = visible.filter(item => {
    if (props.layer !== 'all' && item.layer !== props.layer) return false
    if (query.length === 0) return true
    const haystack = `${item.trigger} ${item.content} ${item.kind} ${item.layer} ${layerLabel(t, item.layer)} ${kindLabel(t, item.kind)}`.toLowerCase()
    return haystack.includes(query)
  })
  filtered.sort((left, right) => (right.posteriorMean ?? 0) - (left.posteriorMean ?? 0) || (right.updatedAt ?? 0) - (left.updatedAt ?? 0))
  const shown = filtered.slice(0, limit)
  const archivedCount = props.items.filter(item => item.archived).length
  const layerCount = (layer: string): number => visible.filter(item => item.layer === layer).length

  const tools = h('div', { key: 'tools', className: 'si-exp-tools' }, [
    h('div', { key: 'layers', className: 'si-seg', role: 'group', 'aria-label': t('experience.filter.label') }, [
      h('button', {
        key: 'all',
        type: 'button',
        className: 'si-seg-item',
        'aria-pressed': props.layer === 'all' ? 'true' : 'false',
        onClick: () => props.onLayer('all'),
      }, `${t('experience.all')} ${visible.length}`),
      ...LAYERS.map(layer => h('button', {
        key: layer,
        type: 'button',
        className: 'si-seg-item',
        'aria-pressed': props.layer === layer ? 'true' : 'false',
        onClick: () => props.onLayer(layer),
      }, `${layerLabel(t, layer)} ${layerCount(layer)}`)),
    ]),
    h(Field, {
      key: 'search',
      value: props.query,
      placeholder: t('experience.search'),
      label: t('experience.search'),
      onChange: props.onQuery,
      grow: true,
    }),
    archivedCount > 0
      ? h(Btn, {
        key: 'archived',
        small: true,
        variant: props.showArchived ? 'outline' : 'ghost',
        onClick: props.onToggleArchived,
      }, props.showArchived ? t('control.hideArchived') : t('control.showArchived', { n: count(archivedCount) }))
      : null,
  ])

  if (props.items.length === 0) {
    return h('div', { className: 'si-stack' }, [
      tools,
      h(Empty, {
        title: props.emptyTitle ?? t('experience.empty.title'),
        body: props.emptyBody ?? t('experience.empty.body'),
      }),
    ])
  }

  return h('div', { className: 'si-stack' }, [
    tools,
    filtered.length === 0
      ? h(Empty, {
        key: 'no-match',
        title: props.noMatchTitle ?? t('experience.noMatch.title'),
        body: props.noMatchBody ?? t('experience.noMatch.body'),
      })
      : null,
    h('div', { key: 'list', className: 'si-exp-list' }, shown.map(item => {
      const evidence = item.evidence?.outcomeIds?.length ?? 0
      const confirming = confirmId === item.id
      return h('div', { key: item.id, className: 'si-exp-row' }, [
        h('div', { key: 'badges', className: 'si-exp-badges' }, [
          h(Chip, { key: 'layer', tone: 'info' }, layerLabel(t, item.layer)),
          h(Chip, { key: 'kind' }, kindLabel(t, item.kind)),
          item.archived === true ? h(Chip, { key: 'archived', tone: 'idle' }, t('experience.archived')) : null,
        ]),
        h('div', { key: 'body', className: 'si-exp-body' }, [
          h('div', { key: 'trigger', className: 'si-exp-trigger' }, item.trigger),
          h('div', { key: 'content', className: 'si-exp-content' }, item.content),
          h('div', { key: 'foot', className: 'si-exp-foot' }, [
            h('span', { key: 'source' }, sourceLabel(t, item.source ?? 'distilled')),
            evidence > 0 ? h('span', { key: 'evidence' }, t('experience.evidence', { n: count(evidence) })) : null,
            item.updatedAt === undefined ? null : h('span', { key: 'age', title: String(item.updatedAt) }, relativeTime(t, item.updatedAt)),
          ].filter(child => child !== null)),
        ]),
        h('div', { key: 'side', className: 'si-exp-side' }, [
          h(Meter, {
            key: 'meter',
            value: item.posteriorMean,
            tone: (item.posteriorMean ?? 0) >= 0.6 ? 'good' : (item.posteriorMean ?? 0) >= 0.5 ? 'warn' : 'bad',
            label: t('experience.posterior', { v: fixed2(item.posteriorMean) }),
          }),
          h('span', { key: 'value', className: 'si-exp-foot' }, t('experience.posterior', { v: fixed2(item.posteriorMean) })),
          h(Btn, {
            key: 'forget',
            small: true,
            variant: 'ghost',
            onClick: () => setConfirmId(item.id),
          }, t('experience.forget')),
        ]),
      ])
    })),
    filtered.length > shown.length
      ? h('div', { key: 'truncated', className: 'si-caption' }, t('experience.truncated', { shown: shown.length, total: filtered.length }))
      : null,
    confirmId === null
      ? null
      : h(Confirm, {
        key: 'confirm',
        title: t('experience.forget.confirm.title'),
        body: t('experience.forget.confirm.body'),
        okLabel: t('experience.forget'),
        cancelLabel: t('control.cancel'),
        danger: true,
        onConfirm: () => {
          const id = confirmId
          setConfirmId(null)
          if (id !== null) props.onForget(id)
        },
        onCancel: () => setConfirmId(null),
      }),
  ])
}
