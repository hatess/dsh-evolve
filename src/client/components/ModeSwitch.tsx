/**
 * The mode switch and the drift budget readout.
 *
 * Two acts are deliberate here. Switching to `auto` states what auto will and
 * will not do before it happens, and the enable switch states that turning the
 * loop off stops collection and every write. Neither is a bare toggle.
 *
 * The gate still refuses any target whose posterior has not unlocked auto, so
 * the mode only decides who applies a change — never whether the gate passes.
 *
 * @module dsh-evolve/client/components/ModeSwitch
 */

import { h, React } from '../h.ts'
import type { Key, Translate } from '../locale.ts'
import { count, duration, percent } from '../format.ts'
import { Chip, Confirm, Meter, Segmented, Switch } from '../ui.tsx'
import type { UiTone } from '../ui.tsx'
import type { ReactNode } from 'react'

/** The selectable modes. */
export const MODES = ['off', 'dry-run', 'confirm', 'auto'] as const

/** What the switch renders. */
export interface ModeSwitchProps {
  enabled: boolean
  mode: string
  budgetUsed: number
  budgetMax: number
  cooldownMs?: number
  explorationRate?: number
  minSamples?: number
  autoFloor?: number
  autoThreshold?: number
  memoryAutoAllowed?: boolean
  busy?: boolean
  onToggleEnabled: (next: boolean) => void
  onMode: (mode: string) => void
  /** Extra controls appended to the same row (session picker, refresh). */
  extra?: ReactNode
  t: Translate
}

/** The budget meter's tone: calm until the window is nearly spent. */
function budgetTone(used: number, max: number): UiTone {
  if (max <= 0) return 'idle'
  const ratio = used / max
  if (ratio >= 1) return 'bad'
  if (ratio >= 0.6) return 'warn'
  return 'good'
}

/** The switch. */
export function ModeSwitch(props: ModeSwitchProps) {
  const t = props.t
  const [pendingAuto, setPendingAuto] = React.useState(false)
  const budgetRatio = props.budgetMax > 0 ? props.budgetUsed / props.budgetMax : 0
  const modeHint = t(`mode.hint.${props.mode}` as Key)

  return h('div', { className: 'si-stack' }, [
    h('div', { key: 'row', className: 'si-controls' }, [
      h('div', { key: 'enable', className: 'si-control-group' }, [
        h(Switch, {
          key: 'switch',
          checked: props.enabled,
          label: t('control.enable'),
          stateLabel: props.enabled ? t('control.enabled') : t('control.disabled'),
          hint: t('control.enable.hint'),
          disabled: props.busy,
          onChange: props.onToggleEnabled,
        }),
      ]),
      h('div', { key: 'mode', className: 'si-control-group' }, [
        h('span', { key: 'label', className: 'si-control-label' }, t('control.mode.label')),
        h(Segmented, {
          key: 'seg',
          label: t('control.mode.label'),
          value: props.mode,
          options: MODES.map(mode => ({ value: mode, label: t(`mode.${mode}` as Key), title: t(`mode.hint.${mode}` as Key) })),
          onChange: mode => {
            if (mode === 'auto' && props.mode !== 'auto') {
              setPendingAuto(true)
              return
            }
            setPendingAuto(false)
            props.onMode(mode)
          },
        }),
      ]),
      h('div', { key: 'budget', className: 'si-control-group', title: t('budget.hint') }, [
        h('span', { key: 'label', className: 'si-control-label' }, t('budget')),
        h('span', { key: 'value', className: 'si-chip si-num', 'data-tone': budgetTone(props.budgetUsed, props.budgetMax) }, t('budget.value', { used: count(props.budgetUsed), max: count(props.budgetMax) })),
        h(Meter, { key: 'meter', value: budgetRatio, tone: budgetTone(props.budgetUsed, props.budgetMax), label: t('budget.value', { used: count(props.budgetUsed), max: count(props.budgetMax) }) }),
      ]),
      typeof props.cooldownMs === 'number'
        ? h(Chip, { key: 'cooldown', tone: 'idle', title: t('policy.cooldown.hint') }, t('policy.cooldown', { d: duration(t, props.cooldownMs) }))
        : null,
      typeof props.explorationRate === 'number'
        ? h(Chip, { key: 'explore', tone: 'idle', title: t('policy.exploration.hint') }, t('policy.exploration', { p: percent(props.explorationRate) }))
        : null,
      typeof props.minSamples === 'number'
        ? h(Chip, { key: 'samples', tone: 'idle' }, t('policy.minSamples', { n: count(props.minSamples) }))
        : null,
      typeof props.autoThreshold === 'number'
        ? h(Chip, {
          key: 'auto',
          tone: 'idle',
          title: props.memoryAutoAllowed === false ? t('policy.memoryAuto') : undefined,
        }, t('policy.autoThreshold', { mean: props.autoThreshold.toFixed(2), floor: (props.autoFloor ?? 0.5).toFixed(2) }))
        : null,
      props.extra === undefined ? null : h('div', { key: 'extra', className: 'si-control-group' }, props.extra),
    ].filter(child => child !== null)),
    h('div', { key: 'hint', className: 'si-caption' }, modeHint),
    pendingAuto
      ? h(Confirm, {
        key: 'auto-confirm',
        title: t('control.auto.confirm.title'),
        body: t('control.auto.confirm.body'),
        okLabel: t('control.auto.confirm.ok'),
        cancelLabel: t('control.cancel'),
        onConfirm: () => {
          setPendingAuto(false)
          props.onMode('auto')
        },
        onCancel: () => setPendingAuto(false),
      })
      : null,
  ])
}
