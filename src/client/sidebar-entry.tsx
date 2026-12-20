/**
 * The left-sidebar entry: one glyph in `sidebar.panellist`, id `Evolve`,
 * order 20. The owner supplies `size` and `active`; the plugin supplies `t`.
 *
 * @module dsh-evolve/client/sidebar-entry
 */

import { h } from './h.ts'
import type { Key } from './locale.ts'

/** What the sidebar row passes in. */
export interface SidebarEntryProps {
  size: number
  active: boolean
  t: (key: Key) => string
}

/** The Evolve glyph: a learning loop around three rising bars. */
export function SelfIterateGlyph(props: SidebarEntryProps) {
  const color = props.active ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-label-secondary)'
  const size = props.size || 20
  return h('svg', {
    viewBox: '0 0 36 36',
    width: size,
    height: size,
    'aria-hidden': true,
    role: 'img',
    'aria-label': props.t('nav.label'),
    style: { display: 'block', pointerEvents: 'none' },
  }, [
    h('circle', { key: 'ring', cx: 18, cy: 18, r: 15, fill: 'none', stroke: color, 'stroke-width': 2.2, opacity: 0.35 }),
    h('path', { key: 'arc', d: 'M18 5.5a12.5 12.5 0 0 1 8.84 21.34', fill: 'none', stroke: color, 'stroke-width': 2.4, 'stroke-linecap': 'round' }),
    h('path', { key: 'head', d: 'M25.1 23.4l2.4 3.6 3.6-2.4', fill: 'none', stroke: color, 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
    h('rect', { key: 'b1', x: 9.5, y: 21, width: 3, height: 6, rx: 1, fill: color }),
    h('rect', { key: 'b2', x: 15, y: 17, width: 3, height: 10, rx: 1, fill: color }),
    h('rect', { key: 'b3', x: 20.5, y: 12.5, width: 3, height: 14.5, rx: 1, fill: color }),
  ])
}
