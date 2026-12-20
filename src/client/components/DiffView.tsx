/**
 * The before/after diff of one change, rendered inline inside the panel — never
 * as a second React root on `document.body`.
 *
 * It renders either a pair of values (the journal entry's `before`/`after`
 * snapshots) or the Host's own dry-run text, so the panel never re-implements
 * the Host's diff and never shows a preview the Host did not produce.
 *
 * @module dsh-evolve/client/components/DiffView
 */

import { h } from '../h.ts'
import type { Translate } from '../locale.ts'
import { Btn } from '../ui.tsx'

/** What the diff renders. */
export interface DiffViewProps {
  title: string
  before?: unknown
  after?: unknown
  /** The Host's rendered dry-run output, when the diff is a preview. */
  text?: string
  onClose?: () => void
  t: Translate
}

/** One rendered diff line. */
interface DiffLine {
  sign: 'add' | 'del' | 'ctx' | 'head'
  text: string
}

/** Render one value as text lines. */
function lines(value: unknown, absent: string): string[] {
  if (value === undefined) return [absent]
  if (typeof value === 'string') return value.split('\n')
  try {
    return JSON.stringify(value, null, 2).split('\n')
  } catch {
    return [String(value)]
  }
}

/** A line diff of two values, matching the Host's `renderDiff` shape. */
function diffLines(before: unknown, after: unknown, absent: string): DiffLine[] {
  const left = lines(before, absent)
  const right = lines(after, absent)
  const rows: DiffLine[] = []
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const a = left[index]
    const b = right[index]
    if (a === b) {
      rows.push({ sign: 'ctx', text: a ?? '' })
      continue
    }
    if (a !== undefined) rows.push({ sign: 'del', text: a })
    if (b !== undefined) rows.push({ sign: 'add', text: b })
  }
  return rows
}

/** Classify one line of the Host's dry-run text. */
function classify(line: string): DiffLine {
  if (line.startsWith('+ ')) return { sign: 'add', text: line }
  if (line.startsWith('- ')) return { sign: 'del', text: line }
  if (line.startsWith('  ')) return { sign: 'ctx', text: line }
  if (line.trim() === '') return { sign: 'ctx', text: line }
  return { sign: 'head', text: line }
}

/** The diff. */
export function DiffView(props: DiffViewProps) {
  const t = props.t
  const rows = props.text !== undefined
    ? props.text.split('\n').map(classify)
    : diffLines(props.before, props.after, t('diff.absent'))
  return h('div', { className: 'si-diff' }, [
    h('div', { key: 'head', className: 'si-diff-head' }, [
      h('span', { key: 'title', className: 'si-diff-title' }, `${t('diff.title')} · ${props.title}`),
      props.onClose === undefined
        ? null
        : h(Btn, { key: 'close', small: true, variant: 'ghost', onClick: props.onClose }, t('diff.close')),
    ]),
    rows.length === 0
      ? h('div', { key: 'empty', className: 'si-caption' }, t('diff.empty'))
      : h('pre', { key: 'body', className: 'si-diff-body' }, rows.map((row, index) =>
        h('div', { key: index, className: 'si-diff-line', 'data-sign': row.sign }, row.text))),
  ])
}
