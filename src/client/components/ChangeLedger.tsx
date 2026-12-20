/**
 * The change ledger: every journal entry with its measured effect, its
 * before/after snapshot, and its rollback control.
 *
 * The effect is the Host's measured `deltaPct` on the outcome's metric; when no
 * outcome has produced a result yet the cell shows a dash rather than a guess.
 * Rolling back is destructive — the value captured before the change is written
 * back and the rollback is itself journaled — so it states that inline first.
 *
 * @module dsh-evolve/client/components/ChangeLedger
 */

import { h, React } from '../h.ts'
import type { Key, Translate } from '../locale.ts'
import { count, deltaTone, enumLabel, fixed2, relativeTime, shortId, signedPercent } from '../format.ts'
import { Btn, Chip, Confirm, Empty } from '../ui.tsx'
import type { UiTone } from '../ui.tsx'
import { DiffView } from './DiffView.tsx'

/** One journal entry as the route returns it. */
export interface JournalItem {
  id: string
  changeId: string
  targetType: string
  targetId: string
  appliedAt: number
  appliedBy: 'user' | 'agent' | 'auto'
  outcomeId?: string
  rolledBackAt?: number
  rollbackOf?: string
  before?: unknown
  after?: unknown
}

/** One outcome as the route returns it. */
export interface OutcomeItem {
  id: string
  status: string
  result?: { metric: string; deltaPct: number; verdict: string; n: number; significance?: number }
}

/** What the ledger renders. */
export interface ChangeLedgerProps {
  entries: JournalItem[]
  outcomes: OutcomeItem[]
  onRollback: (journalId: string) => void
  t: Translate
  /** How many entries are rendered before the list is truncated. */
  limit?: number
  expandedId?: string | null
  onToggle?: (id: string) => void
  emptyTitle?: string
  emptyBody?: string
}

/** A localised target-type label; an unknown type falls back to its raw id. */
function targetLabel(t: Translate, targetType: string): string {
  return enumLabel(t, 'target', targetType)
}

/** A localised metric label; an unknown metric falls back to its raw id. */
function metricLabel(t: Translate, metric: string): string {
  return enumLabel(t, 'metric', metric)
}

/** The presentation status of one entry, derived from its own fields. */
function statusOf(entry: JournalItem, outcome: OutcomeItem | undefined): string {
  if (entry.rolledBackAt !== undefined || entry.rollbackOf !== undefined) return 'rolled_back'
  return outcome?.status ?? 'applied'
}

/** The glyph and tone of one status. */
function statusStyle(status: string): { glyph: string; tone: UiTone } {
  switch (status) {
    case 'applied':
    case 'measured':
      return { glyph: '✓', tone: 'good' }
    case 'observing':
    case 'registered':
    case 'measuring':
      return { glyph: '⟳', tone: 'info' }
    case 'rolled_back':
      return { glyph: '↩', tone: 'idle' }
    case 'failed':
    case 'expired':
    case 'confounded':
      return { glyph: '✗', tone: 'bad' }
    default:
      return { glyph: '·', tone: 'idle' }
  }
}

/** The ledger. */
export function ChangeLedger(props: ChangeLedgerProps) {
  const t = props.t
  const [confirmId, setConfirmId] = React.useState<string | null>(null)
  const limit = typeof props.limit === 'number' && props.limit > 0 ? props.limit : 40
  if (props.entries.length === 0) {
    return h(Empty, {
      title: props.emptyTitle ?? t('ledger.empty.title'),
      body: props.emptyBody ?? t('ledger.empty.body'),
    })
  }

  const entries = props.entries.slice(0, limit)
  const outcomeOf = (entry: JournalItem): OutcomeItem | undefined =>
    entry.outcomeId === undefined ? undefined : props.outcomes.find(item => item.id === entry.outcomeId)

  return h('div', { className: 'si-stack' }, [
    h('div', { key: 'list', className: 'si-ledger' }, entries.map(entry => {
      const outcome = outcomeOf(entry)
      const result = outcome?.result
      const status = statusOf(entry, outcome)
      const style = statusStyle(status)
      const rolledBack = status === 'rolled_back'
      const expanded = props.expandedId === entry.id
      const confirming = confirmId === entry.id
      const effectTone = result === undefined ? 'idle' : deltaTone(result.deltaPct)
      const appliedLabel = t(`ledger.appliedBy.${entry.appliedBy}` as Key)
      const meta: Array<{ key: string; text: string; tone?: UiTone }> = [
        { key: 'status', text: `${style.glyph} ${t(`ledger.status.${status}` as Key)}`, tone: style.tone },
        { key: 'by', text: appliedLabel },
        {
          key: 'time',
          text: rolledBack && entry.rolledBackAt !== undefined
            ? t('ledger.rolledBack.at', { t: relativeTime(t, entry.rolledBackAt) })
            : t('ledger.applied.at', { t: relativeTime(t, entry.appliedAt) }),
        },
      ]
      if (entry.rollbackOf !== undefined) {
        meta.push({ key: 'of', text: t('ledger.rollbackOf', { id: shortId(entry.rollbackOf) }) })
      }
      if (result !== undefined) {
        meta.push({ key: 'metric', text: t('ledger.metric', { m: metricLabel(t, result.metric) }) })
        meta.push({ key: 'n', text: t('ledger.n', { n: count(result.n) }) })
        if (typeof result.significance === 'number') {
          meta.push({ key: 'sig', text: t('ledger.significance', { p: fixed2(result.significance) }) })
        }
      } else {
        meta.push({ key: 'outcome', text: t('ledger.noOutcome') })
      }
      return h('div', {
        key: entry.id,
        className: 'si-row',
        'data-rolled': rolledBack ? '' : undefined,
      }, [
        h('div', { key: 'main', className: 'si-row-main' }, [
          h('div', { key: 'target', className: 'si-row-target', title: `${entry.targetType}/${entry.targetId}` }, `${targetLabel(t, entry.targetType)}/${entry.targetId}`),
          h('div', { key: 'meta', className: 'si-row-meta' }, meta.map(item =>
            h(Chip, { key: item.key, tone: item.tone }, item.text))),
        ]),
        h('div', {
          key: 'effect',
          className: 'si-row-effect',
          'data-tone': effectTone,
          title: result === undefined ? t('ledger.hint') : t('ledger.effect', { v: signedPercent(result.deltaPct) }),
        }, result === undefined ? '—' : signedPercent(result.deltaPct)),
        h('div', { key: 'actions', className: 'si-row-actions' }, [
          props.onToggle === undefined
            ? null
            : h(Btn, {
              key: 'view',
              small: true,
              variant: expanded ? 'outline' : 'ghost',
              onClick: () => props.onToggle?.(entry.id),
              'aria-expanded': expanded ? 'true' : 'false',
            }, t('ledger.view')),
          h(Btn, {
            key: 'rollback',
            small: true,
            variant: 'ghost',
            disabled: rolledBack,
            title: rolledBack ? t('ledger.rolledBack') : undefined,
            onClick: () => setConfirmId(entry.id),
          }, t('ledger.rollback')),
        ].filter(child => child !== null)),
        expanded
          ? h(DiffView, {
            key: 'diff',
            title: `${targetLabel(t, entry.targetType)}/${entry.targetId}`,
            before: entry.before,
            after: entry.after,
            onClose: props.onToggle === undefined ? undefined : () => props.onToggle?.(entry.id),
            t,
          })
          : null,
        confirming
          ? h(Confirm, {
            key: 'confirm',
            title: t('ledger.confirm.title'),
            body: t('ledger.confirm.body'),
            okLabel: t('ledger.confirm.ok'),
            cancelLabel: t('control.cancel'),
            danger: true,
            onConfirm: () => {
              const id = confirmId
              setConfirmId(null)
              if (id !== null) props.onRollback(id)
            },
            onCancel: () => setConfirmId(null),
          })
          : null,
      ])
    })),
    props.entries.length > entries.length
      ? h('div', { key: 'truncated', className: 'si-caption' }, t('ledger.truncated', { shown: entries.length, total: props.entries.length }))
      : null,
  ])
}
