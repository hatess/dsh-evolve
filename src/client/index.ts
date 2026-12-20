/**
 * Client entry: register the locale, the left-sidebar entry, the main panel,
 * the settings section, and the bundle's own config section.
 *
 * Slot facts verified through `cordis_inspect`:
 *   - `sidebar.panellist` — kind `list`, registration `id` (required), `order`, `label`
 *   - `main` — kind `keyed`, registration `key` (required); `conversation` is taken
 *   - `settings.section` — kind `list`
 *   - `plugins.bundle.config` — kind `keyed`, keyed by the bundle package name
 *
 * @module dsh-evolve/client
 */

import { NS, zh, en } from './locale.ts'
import type { Translate } from './locale.ts'
import { SelfIterateGlyph } from './sidebar-entry.tsx'
import { SelfIteratePanel } from './panel.tsx'
import { SelfIterateSettings } from './settings.tsx'

/** The bundle's package name, the key `plugins.bundle.config` addresses. */
export const PACKAGE_NAME = 'dsh-evolve'

/** Required Client services. */
export const inject = ['slots', 'locale']

/** Activate the Client half. */
export function apply(ctx: import('@deepseek-ai/cordis').Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'Evolve: dictionaries')
  const t = ctx.locale.bind(NS) as unknown as Translate

  ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: 'dsh-evolve',
    order: 20,
    locale: NS,
    label: () => t('nav.label'),
    inject: () => ({ t }),
  }, SelfIterateGlyph)), 'Evolve: sidebar entry')

  ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: 'dsh-evolve',
    locale: NS,
    inject: () => ({ t }),
  }, SelfIteratePanel)), 'Evolve: panel')

  ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'dsh-evolve',
    order: 60,
    locale: NS,
    label: () => t('settings.label'),
    inject: () => ({ t }),
  }, SelfIterateSettings)), 'Evolve: settings section')

  ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
    name: 'plugins.bundle.config',
    key: PACKAGE_NAME,
    locale: NS,
    inject: () => ({ t }),
  }, SelfIterateSettings)), 'Evolve: bundle config section')
}
