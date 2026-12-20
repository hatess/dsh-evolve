/**
 * The plugin's settings surface. The row's `config` is edited in the plugin
 * row; this section explains what each knob decides and how the loop reads, so
 * the config form is not the only documentation of the system.
 *
 * @module dsh-evolve/client/settings
 */

import { h } from './h.ts'
import type { Translate } from './locale.ts'
import { STYLE_ID, STYLES } from './styles.ts'

/** What the settings surface receives. */
export interface SettingsProps {
  t: Translate
}

/** One explainer block. */
function Block(props: { title: string; body: string; key?: string }) {
  return h('div', { key: props.key, className: 'si-stack', style: { gap: 2 } }, [
    h('div', { key: 'title', className: 'si-exp-trigger' }, props.title),
    h('p', { key: 'body', className: 'si-exp-content', style: { margin: 0 } }, props.body),
  ])
}

/** The settings section body. */
export function SelfIterateSettings(props: SettingsProps) {
  const t = props.t
  return h('div', { className: 'si-scope' }, [
    h('style', { key: 'style', id: STYLE_ID }, STYLES),
    h('div', { key: 'body', className: 'si-stack', style: { padding: 12, gap: 12 } }, [
      h('div', { key: 'head', className: 'si-stack', style: { gap: 2 } }, [
        h('strong', { key: 'title', className: 'si-title' }, t('settings.label')),
        h('p', { key: 'hint', className: 'si-exp-content', style: { margin: 0 } }, t('settings.hint')),
      ]),
      h('div', { key: 'card', className: 'si-card', style: { padding: 12 } }, [
        h(Block, { key: 'knobs', title: t('settings.knobs.title'), body: t('settings.knobs.body') }),
        h('div', { key: 'divider', className: 'si-divider' }),
        h(Block, { key: 'layers', title: t('settings.layers.title'), body: t('settings.layers.body') }),
        h('div', { key: 'divider2', className: 'si-divider' }),
        h(Block, { key: 'loop', title: t('settings.loop.title'), body: t('settings.loop.body') }),
      ]),
    ]),
  ])
}
