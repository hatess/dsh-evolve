/**
 * The panel's shared primitives. Every section is built from these, so the
 * panel reads as one system: one card shape, one control height, one chip, one
 * empty state, one inline confirmation.
 *
 * The components are written with `h(...)` rather than JSX because the build
 * strips types only — it does not transform JSX.
 *
 * @module dsh-evolve/client/ui
 */

import { h } from './h.ts'
import type { ReactNode } from 'react'

/** A button variant. */
export type BtnVariant = 'ghost' | 'primary' | 'outline' | 'danger'

/** A presentation tone shared by chips, meters, and effects. */
export type UiTone = 'good' | 'warn' | 'bad' | 'idle' | 'info'

/** What a card renders. */
export interface CardProps {
  title: string
  count?: string
  hint?: string
  actions?: ReactNode
  children?: ReactNode
  key?: string
}

/** A titled section card: one per panel block. */
export function Card(props: CardProps) {
  const tail = props.hint === undefined && props.actions === undefined
    ? null
    : h('div', { key: 'tail', className: 'si-card-tail' }, [
      props.hint === undefined ? null : h('div', { key: 'hint', className: 'si-card-hint' }, props.hint),
      props.actions === undefined ? null : h('div', { key: 'actions', className: 'si-card-actions' }, props.actions),
    ])
  const head = props.count === undefined && tail === null
    ? null
    : h('div', { key: 'head', className: 'si-card-head' }, [
      h('h2', { key: 'title', className: 'si-card-title' }, props.title),
      props.count === undefined ? null : h('span', { key: 'count', className: 'si-card-count' }, props.count),
      tail,
    ])
  return h('section', { className: 'si-card' }, [head, h('div', { key: 'body', className: 'si-stack' }, props.children)])
}

/** What a button renders. */
export interface BtnProps {
  children: ReactNode
  onClick?: () => void
  variant?: BtnVariant
  small?: boolean
  disabled?: boolean
  busy?: boolean
  title?: string
  ariaExpanded?: boolean
  key?: string
}

/** The one button in the panel. */
export function Btn(props: BtnProps) {
  const classes = ['si-btn']
  if (props.variant === 'primary') classes.push('si-btn--primary')
  else if (props.variant === 'outline') classes.push('si-btn--outline')
  else if (props.variant === 'danger') classes.push('si-btn--danger')
  if (props.small) classes.push('si-btn--sm')
  return h('button', {
    key: props.key,
    type: 'button',
    className: classes.join(' '),
    onClick: props.disabled === true || props.busy === true ? undefined : props.onClick,
    disabled: props.disabled === true || props.busy === true,
    'aria-busy': props.busy === true ? 'true' : undefined,
    'aria-expanded': props.ariaExpanded === undefined ? undefined : props.ariaExpanded ? 'true' : 'false',
    title: props.title,
  }, props.children)
}

/** What a chip renders. */
export interface ChipProps {
  children: ReactNode
  tone?: UiTone
  title?: string
  key?: string
}

/** A compact status chip. */
export function Chip(props: ChipProps) {
  return h('span', {
    key: props.key,
    className: 'si-chip',
    'data-tone': props.tone ?? 'idle',
    title: props.title,
  }, props.children)
}

/** What a meter renders. */
export interface MeterProps {
  value: number
  tone?: UiTone
  label?: string
  key?: string
}

/** A four-pixel value meter; `value` is a ratio in `[0, 1]`. */
export function Meter(props: MeterProps) {
  const width = `${Math.round(Math.min(1, Math.max(0, props.value)) * 100)}%`
  return h('div', {
    key: props.key,
    className: 'si-meter',
    role: 'img',
    'aria-label': props.label,
    'aria-valuenow': Math.round(Math.min(1, Math.max(0, props.value)) * 100),
  }, h('div', { className: 'si-meter-fill', 'data-tone': props.tone ?? 'idle', style: { width } }))
}

/** What an empty state renders. */
export interface EmptyProps {
  title: string
  body?: string
  actions?: ReactNode
  key?: string
}

/** The guidance block every section shows instead of a blank area. */
export function Empty(props: EmptyProps) {
  return h('div', { key: props.key, className: 'si-empty' }, [
    h('div', { key: 'title', className: 'si-empty-title' }, props.title),
    props.body === undefined ? null : h('div', { key: 'body', className: 'si-empty-body' }, props.body),
    props.actions === undefined ? null : h('div', { key: 'actions', className: 'si-empty-actions' }, props.actions),
  ])
}

/** What the inline confirmation renders. */
export interface ConfirmProps {
  title: string
  body: string
  okLabel: string
  cancelLabel: string
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
  danger?: boolean
  key?: string
}

/** An inline confirmation: the consequence is stated before the action runs. */
export function Confirm(props: ConfirmProps) {
  return h('div', { key: props.key, className: 'si-confirm', role: 'group', 'aria-label': props.title }, [
    h('div', { key: 'text', className: 'si-confirm-text' }, [
      h('div', { key: 'title', className: 'si-confirm-title' }, props.title),
      h('div', { key: 'body', className: 'si-confirm-body' }, props.body),
    ]),
    h('div', { key: 'actions', className: 'si-confirm-actions' }, [
      h(Btn, {
        key: 'cancel',
        small: true,
        variant: 'outline',
        onClick: props.onCancel,
        disabled: props.busy,
      }, props.cancelLabel),
      h(Btn, {
        key: 'ok',
        small: true,
        variant: props.danger === true ? 'danger' : 'primary',
        onClick: props.onConfirm,
        busy: props.busy,
      }, props.okLabel),
    ]),
  ])
}

/** What a switch renders. */
export interface SwitchProps {
  checked: boolean
  label: string
  stateLabel: string
  onChange: (next: boolean) => void
  hint?: string
  disabled?: boolean
  key?: string
}

/** The enable switch: a labelled track, not a bare checkbox. */
export function Switch(props: SwitchProps) {
  return h('div', { key: props.key, className: 'si-switch' }, [
    h('button', {
      key: 'track',
      type: 'button',
      className: 'si-switch-track',
      'data-on': props.checked ? '' : undefined,
      role: 'switch',
      'aria-checked': props.checked ? 'true' : 'false',
      'aria-label': props.label,
      title: props.hint,
      disabled: props.disabled,
      onClick: () => props.onChange(!props.checked),
    }, h('span', { key: 'thumb', className: 'si-switch-thumb' })),
    h('span', { key: 'state', className: 'si-switch-state' }, props.stateLabel),
  ])
}

/** One segmented option. */
export interface SegmentedOption {
  value: string
  label: string
  title?: string
}

/** What a segmented control renders. */
export interface SegmentedProps {
  options: readonly SegmentedOption[]
  value: string
  onChange: (value: string) => void
  label: string
  key?: string
}

/** A segmented control: the mode picker and the scope picker. */
export function Segmented(props: SegmentedProps) {
  return h('div', { key: props.key, className: 'si-seg', role: 'group', 'aria-label': props.label }, props.options.map(option =>
    h('button', {
      key: option.value,
      type: 'button',
      className: 'si-seg-item',
      'aria-pressed': option.value === props.value ? 'true' : 'false',
      title: option.title,
      onClick: () => props.onChange(option.value),
    }, option.label)))
}

/** What a text field renders. */
export interface FieldProps {
  value: string
  placeholder: string
  onChange: (value: string) => void
  label: string
  grow?: boolean
  key?: string
}

/** The search field. */
export function Field(props: FieldProps) {
  return h('input', {
    key: props.key,
    type: 'search',
    className: props.grow === true ? 'si-input si-input--grow' : 'si-input',
    value: props.value,
    placeholder: props.placeholder,
    'aria-label': props.label,
    onChange: event => props.onChange((event.target as HTMLInputElement).value),
  })
}

/** One term/value pair of a detail grid. */
export interface KVProps {
  term: string
  value: ReactNode
  key?: string
}

/** A definition row inside a detail grid. */
export function KV(props: KVProps) {
  return h('div', { key: props.key, style: { display: 'contents' } }, [
    h('dt', { key: 'term' }, props.term),
    h('dd', { key: 'value' }, props.value),
  ])
}

/** A skeleton block, used while the first load is in flight. */
export function Skeleton(props: { className?: string; key?: string }) {
  return h('div', { key: props.key, className: props.className ?? 'si-skeleton si-skel-block' })
}
