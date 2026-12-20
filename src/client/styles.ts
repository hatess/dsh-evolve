/**
 * The panel stylesheet and the theme tokens it is allowed to use.
 *
 * Colour rule: every colour in {@link STYLES} is a DSH theme token
 * (`--dsw-alias-*`), a tint derived from one through `color-mix()`, or a
 * non-colour token (`--dsw-radius-*`, `--ds-transition-*`, `--dsw-font-*`).
 * No literal colour appears anywhere, so the panel follows the active theme
 * and both palettes without a second stylesheet.
 *
 * Token provenance (verified, not invented):
 *   - `Theme.listTokens` (client inspect provider) publishes the 14 override
 *     tokens: bg-base, bg-layer-1, bg-layer-2, bg-overlay, border-l1, border-l2,
 *     brand-primary, label-primary, label-secondary, state-error-primary,
 *     state-idle-primary, state-success-primary, state-warn-primary,
 *     specific-sidebar-fill.
 *   - The shipped theme sheet (`dsh-client-ui-theme/src/styles/design-platform.css`,
 *     inlined into its client bundle) defines the rest of the alias family this
 *     panel uses: label-tertiary, label-caption, border-l3, border-l4,
 *     interactive-bg-hover, interactive-bg-active, button-primary-fill,
 *     button-primary-hover, bg-module-platform, bg-skeleton, label-shimmer,
 *     switch-thumb, state-business-primary, state-warn-label.
 *   - The type scale, radii and motion tokens come from the same sheet's
 *     `base.css` (`--dsw-font-*`, `--dsw-radius-*`, `--ds-transition-*`,
 *     `--ds-ease-in-out`); the focus ring geometry comes from `focus.css`
 *     (`--dsw-focus-ring-width`, `--dsw-focus-ring-color`).
 *
 * The stylesheet is rendered once by the panel as `<style id={STYLE_ID}>`, so
 * it is scoped to this plugin and never touches another surface.
 *
 * @module dsh-evolve/client/styles
 */

/** The `id` of the injected `<style>` element. */
export const STYLE_ID = 'dsh-evolve-styles'

/**
 * Every theme token this panel may reference. `scripts/check-ui.mjs` fails the
 * build-time guard when a `--dsw-*` name in the source is not listed here, so a
 * typo cannot silently resolve to nothing.
 */
export const THEME_TOKENS: readonly string[] = [
  // surfaces
  '--dsw-alias-bg-base',
  '--dsw-alias-bg-layer-1',
  '--dsw-alias-bg-layer-2',
  '--dsw-alias-bg-overlay',
  '--dsw-alias-bg-module-platform',
  '--dsw-alias-bg-skeleton',
  '--dsw-alias-bg-mask-2',
  '--dsw-alias-card-fill',
  // borders
  '--dsw-alias-border-l1',
  '--dsw-alias-border-l2',
  '--dsw-alias-border-l3',
  '--dsw-alias-border-l4',
  // text
  '--dsw-alias-label-primary',
  '--dsw-alias-label-secondary',
  '--dsw-alias-label-tertiary',
  '--dsw-alias-label-caption',
  '--dsw-alias-label-primary-foreground',
  '--dsw-alias-label-shimmer',
  // accent
  '--dsw-alias-brand-primary',
  '--dsw-alias-state-business-primary',
  '--dsw-alias-link',
  // states
  '--dsw-alias-state-success-primary',
  '--dsw-alias-state-warn-primary',
  '--dsw-alias-state-warn-label',
  '--dsw-alias-state-error-primary',
  '--dsw-alias-state-idle-primary',
  // interaction
  '--dsw-alias-interactive-bg-hover',
  '--dsw-alias-interactive-bg-active',
  '--dsw-alias-button-primary-fill',
  '--dsw-alias-button-primary-hover',
  '--dsw-alias-switch-thumb',
  // code surfaces
  '--dsw-alias-markdown-code-block',
  // radii
  '--dsw-radius-xs',
  '--dsw-radius-sm',
  '--dsw-radius-md',
  '--dsw-radius-lg',
  '--dsw-radius-xl',
  // type
  '--dsw-font-xxxs-11',
  '--dsw-font-xxxs-strong-11',
  '--dsw-font-xxs-12',
  '--dsw-font-xxs-strong-12',
  '--dsw-font-xs-13',
  '--dsw-font-xs-strong-13',
  '--dsw-font-s-14',
  '--dsw-font-s-strong-14',
  '--dsw-font-m-18',
  '--dsw-font-l-20',
  '--dsw-font-xl-24',
  '--ds-font-family-code',
  // motion
  '--ds-transition-duration-fast',
  '--ds-transition-duration',
  '--ds-ease-in-out',
  // focus and scrollbars
  '--dsw-focus-ring-width',
  '--dsw-focus-ring-color',
  '--dsh-scrollbar-width',
  '--dsh-scrollbar-thumb-border',
]

/** The panel stylesheet. Scoped to `.si-root`; no literal colour. */
export const STYLES: string = `
.si-root, .si-scope {
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-s-14);
}
/* .si-root is the panel frame; .si-scope is the same skin for the settings
   section, which must not claim the panel's height or scroll. */
.si-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  overflow: hidden;
  background: var(--dsw-alias-bg-base);
}
.si-root *, .si-root *::before, .si-root *::after,
.si-scope *, .si-scope *::before, .si-scope *::after { box-sizing: border-box; }

.si-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  scrollbar-gutter: stable;
  --dsh-scrollbar-width: 9px;
  --dsh-scrollbar-thumb-border: 2px;
}
.si-content {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  max-width: calc(1080px + 2 * clamp(16px, 3vw, 32px));
  margin: 0 auto;
  padding: 0 clamp(16px, 3vw, 32px) 40px;
}

/* ── top bar ─────────────────────────────────────────────────────────── */
.si-topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  background: var(--dsw-alias-bg-base);
  border-bottom: 0.5px solid var(--dsw-alias-border-l2);
}
.si-topbar-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 16px;
  width: 100%;
  max-width: calc(1080px + 2 * clamp(16px, 3vw, 32px));
  margin: 0 auto;
  padding: 12px clamp(16px, 3vw, 32px);
}
.si-identity { display: flex; align-items: center; gap: 10px; min-width: 0; }
.si-identity-text { min-width: 0; }
.si-title { font: var(--dsw-font-s-strong-14); }
.si-subtitle {
  font: var(--dsw-font-xxs-12);
  color: var(--dsw-alias-label-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.si-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  margin-left: auto;
  min-width: 0;
}
.si-control-group { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
.si-control-label { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-tertiary); white-space: nowrap; }

/* ── card ────────────────────────────────────────────────────────────── */
.si-card {
  min-width: 0;
  padding: 14px 16px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-1);
}
.si-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  margin-bottom: 12px;
}
.si-card-title { font: var(--dsw-font-xs-strong-13); }
.si-card-count { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-tertiary); }
/* The card's trailing group: the hint and the toolbar, pushed right together. */
.si-card-tail {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  margin-left: auto;
  min-width: 0;
}
.si-card-hint {
  font: var(--dsw-font-xxxs-11);
  color: var(--dsw-alias-label-caption);
  text-align: right;
}
.si-card-actions { display: inline-flex; align-items: center; gap: 6px; }

/* ── buttons ─────────────────────────────────────────────────────────── */
.si-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 0.5px solid transparent;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out);
}
.si-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.si-btn:active:not(:disabled) { background: var(--dsw-alias-interactive-bg-active); }
.si-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.si-btn:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}
.si-btn--primary {
  background: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-label-primary-foreground);
}
.si-btn--primary:hover:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover);
  color: var(--dsw-alias-label-primary-foreground);
}
.si-btn--outline { border-color: var(--dsw-alias-border-l3); }
.si-btn--danger { color: var(--dsw-alias-state-error-primary); }
.si-btn--danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
  color: var(--dsw-alias-state-error-primary);
}
.si-btn--sm { height: 24px; padding: 0 8px; font-size: 11px; }

/* ── switch ──────────────────────────────────────────────────────────── */
.si-switch { display: inline-flex; align-items: center; gap: 8px; }
.si-switch-track {
  position: relative;
  flex: none;
  width: 34px;
  height: 20px;
  padding: 0;
  border: 0.5px solid var(--dsw-alias-border-l4);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  cursor: pointer;
  transition: background-color var(--ds-transition-duration-fast) var(--ds-ease-in-out);
}
.si-switch-track[data-on] { background: var(--dsw-alias-brand-primary); }
.si-switch-track:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.si-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--dsw-alias-switch-thumb);
  transition: transform var(--ds-transition-duration-fast) var(--ds-ease-in-out);
}
.si-switch-track[data-on] .si-switch-thumb { transform: translateX(14px); }
.si-switch-state { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); min-width: 2.4em; }

/* ── segmented control ───────────────────────────────────────────────── */
.si-seg {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-module-platform);
}
.si-seg-item {
  height: 24px;
  padding: 0 9px;
  border: 0.5px solid transparent;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: inherit;
  font-size: 11px;
  line-height: 16px;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color var(--ds-transition-duration-fast) var(--ds-ease-in-out),
    color var(--ds-transition-duration-fast) var(--ds-ease-in-out);
}
.si-seg-item:hover { color: var(--dsw-alias-label-primary); }
.si-seg-item[aria-pressed='true'] {
  background: var(--dsw-alias-bg-layer-1);
  border-color: var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-primary);
}
.si-seg-item:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}

/* ── chips, badges, meters ───────────────────────────────────────────── */
.si-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 18px;
  padding: 0 6px;
  border-radius: var(--dsw-radius-xs);
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xxxs-strong-11);
  white-space: nowrap;
}
.si-chip[data-tone='good'] {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent);
  color: var(--dsw-alias-state-success-primary);
}
.si-chip[data-tone='warn'] {
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 18%, transparent);
  color: var(--dsw-alias-state-warn-label);
}
.si-chip[data-tone='bad'] {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 14%, transparent);
  color: var(--dsw-alias-state-error-primary);
}
.si-chip[data-tone='info'] {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 14%, transparent);
  color: var(--dsw-alias-state-business-primary);
}
.si-chip[data-tone='idle'] { color: var(--dsw-alias-label-tertiary); }
.si-meter {
  height: 4px;
  border-radius: 2px;
  background: var(--dsw-alias-bg-layer-2);
  overflow: hidden;
}
.si-meter-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--dsw-alias-state-idle-primary);
  transition: width var(--ds-transition-duration) var(--ds-ease-in-out);
}
.si-meter-fill[data-tone='good'] { background: var(--dsw-alias-state-success-primary); }
.si-meter-fill[data-tone='warn'] { background: var(--dsw-alias-state-warn-primary); }
.si-meter-fill[data-tone='bad'] { background: var(--dsw-alias-state-error-primary); }
.si-meter-fill[data-tone='info'] { background: var(--dsw-alias-state-business-primary); }

/* ── hero ────────────────────────────────────────────────────────────── */
.si-hero-top { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px 14px; }
.si-hero-value { font: var(--dsw-font-xl-24); font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
.si-hero-delta { font: var(--dsw-font-s-strong-14); font-variant-numeric: tabular-nums; padding-bottom: 2px; }
.si-hero-delta[data-tone='good'] { color: var(--dsw-alias-state-success-primary); }
.si-hero-delta[data-tone='bad'] { color: var(--dsw-alias-state-error-primary); }
.si-hero-delta[data-tone='idle'] { color: var(--dsw-alias-label-tertiary); }
.si-hero-note { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-tertiary); }

/* ── curve ───────────────────────────────────────────────────────────── */
.si-curve { width: 100%; min-width: 0; }
.si-curve-svg { display: block; width: 100%; overflow: visible; }
.si-curve-legend { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 6px; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); }
.si-point { cursor: pointer; }
.si-point:focus-visible { outline: none; }
.si-point:focus-visible .si-point-hit { stroke: var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); stroke-width: 2; }
.si-point[data-selected] .si-point-hit { stroke: var(--dsw-alias-label-primary); stroke-width: 1.5; }

/* ── attribution ─────────────────────────────────────────────────────── */
.si-attr {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
}
.si-attr-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; }
.si-attr-head > .si-btn { margin-left: auto; }
.si-attr-title { font: var(--dsw-font-xxs-strong-12); }
.si-attr-meta { font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-tertiary); }
.si-attr-body { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); }
.si-attr-list { display: flex; flex-direction: column; gap: 4px; }
.si-attr-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 8px;
  align-items: baseline;
  font: var(--dsw-font-xxs-12);
}
.si-attr-row > :first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ── metrics ─────────────────────────────────────────────────────────── */
.si-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(146px, 1fr));
  gap: 8px;
}
.si-metric {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 8px 10px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
}
.si-metric-head { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.si-metric-key {
  font: var(--dsw-font-xxxs-strong-11);
  color: var(--dsw-alias-label-caption);
  font-variant-numeric: tabular-nums;
  flex: none;
}
.si-metric-label { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.si-metric-value { display: flex; align-items: baseline; gap: 6px; font: var(--dsw-font-m-18); font-variant-numeric: tabular-nums; }
.si-metric-trend { font-size: 12px; line-height: 16px; }
.si-metric-trend[data-trend='up'] { color: var(--dsw-alias-state-success-primary); }
.si-metric-trend[data-trend='down'] { color: var(--dsw-alias-state-error-primary); }
.si-metric-trend[data-trend='none'] { color: var(--dsw-alias-label-tertiary); }
.si-metric-foot { display: flex; align-items: baseline; gap: 6px; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); }
.si-metric-foot[data-insufficient] { color: var(--dsw-alias-state-warn-label); }

/* ── learning loop ───────────────────────────────────────────────────── */
.si-loop { display: flex; flex-wrap: wrap; align-items: stretch; gap: 6px; }
.si-stage {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 5px 9px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-2);
}
.si-stage[data-active] { border-color: var(--dsw-alias-border-l3); background: var(--dsw-alias-interactive-bg-hover); }
.si-stage-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-tertiary);
  font: var(--dsw-font-xxxs-strong-11);
  font-variant-numeric: tabular-nums;
  flex: none;
}
.si-stage[data-active] .si-stage-index { background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary-foreground); }
.si-stage-name { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.si-stage[data-active] .si-stage-name { color: var(--dsw-alias-label-primary); }
.si-stage-count { font: var(--dsw-font-xxs-strong-12); font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-tertiary); }
.si-stage[data-active] .si-stage-count { color: var(--dsw-alias-state-business-primary); }
.si-stage-link { align-self: center; color: var(--dsw-alias-label-caption); font: var(--dsw-font-xxs-12); }
.si-queues { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }

/* ── candidates ──────────────────────────────────────────────────────── */
.si-cands { display: flex; flex-direction: column; gap: 8px; }
.si-cand {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
}
.si-cand-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; }
.si-cand-summary { font: var(--dsw-font-xs-13); min-width: 0; }
.si-cand-meta { display: flex; flex-wrap: wrap; gap: 4px 10px; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-tertiary); }
.si-cand-line { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); }
.si-cand-line > b { font-weight: 500; color: var(--dsw-alias-label-tertiary); }
.si-cand-strong { color: var(--dsw-alias-label-primary); }
/* The six plain answers: a question column and an answer column. */
.si-cand-qa { display: flex; flex-direction: column; gap: 6px; margin: 0; }
.si-cand-q {
  display: grid;
  grid-template-columns: 104px minmax(0, 1fr);
  gap: 2px 12px;
  align-items: start;
}
.si-cand-q-label {
  font: var(--dsw-font-xxxs-strong-11);
  color: var(--dsw-alias-label-tertiary);
  padding-top: 1px;
}
.si-cand-q-body { margin: 0; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.si-cand-note { font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); }
.si-cand-note[data-tone='good'] { color: var(--dsw-alias-state-success-primary); }
.si-cand-note[data-tone='warn'] { color: var(--dsw-alias-state-warn-label); }
.si-cand-raw {
  font: 11px/16px var(--ds-font-family-code);
  color: var(--dsw-alias-label-caption);
  overflow-wrap: anywhere;
}
.si-cand-evidence {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 1px;
  font: var(--dsw-font-xxs-12);
  color: var(--dsw-alias-label-secondary);
}
/* The lean: a tinted block whose border and tint follow the recommendation. */
.si-cand-verdict {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  padding: 8px 10px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1);
}
.si-cand-verdict[data-tone='good'] {
  border-color: var(--dsw-alias-state-success-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent);
}
.si-cand-verdict[data-tone='warn'] {
  border-color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent);
}
.si-cand-verdict[data-tone='bad'] {
  border-color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
}
.si-cand-verdict-label { font: var(--dsw-font-xxs-strong-12); }
.si-cand-verdict-reason { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); }
.si-cand-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }

/* ── confidence matrix ───────────────────────────────────────────────── */
.si-matrix-wrap { overflow-x: auto; padding-bottom: 2px; }
.si-matrix { border-collapse: separate; border-spacing: 3px; width: 100%; min-width: 540px; }
.si-matrix th {
  padding: 0 2px 4px;
  font: var(--dsw-font-xxxs-11);
  font-weight: 500;
  color: var(--dsw-alias-label-caption);
  text-align: center;
  white-space: nowrap;
}
.si-matrix th.si-matrix-rowhead {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--dsw-alias-bg-layer-1);
  text-align: left;
  max-width: 190px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.si-cell {
  width: 62px;
  height: 32px;
  padding: 0 4px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xxs-strong-12);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out);
}
.si-cell:hover { border-color: var(--dsw-alias-border-l4); }
.si-cell:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}
.si-cell[data-selected] { border-color: var(--dsw-alias-label-primary); }
.si-cell[data-heat='0'] { background: var(--dsw-alias-bg-layer-2); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 16%, transparent); }
.si-cell[data-heat='1'] { background: var(--dsw-alias-bg-layer-2); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 20%, transparent); }
.si-cell[data-heat='2'] { background: var(--dsw-alias-bg-layer-2); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 16%, transparent); }
.si-cell[data-heat='3'] { background: var(--dsw-alias-bg-layer-2); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 30%, transparent); }
.si-cell[data-empty] { color: var(--dsw-alias-label-caption); cursor: default; background: transparent; }
.si-cell-badge { font-size: 10px; line-height: 12px; margin-left: 2px; }
.si-cell-badge[data-auto] { color: var(--dsw-alias-state-success-primary); }
.si-cell-badge[data-noauto] { color: var(--dsw-alias-label-caption); }
.si-matrix-legend { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 8px; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); }
.si-detail {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 6px 16px;
  margin-top: 10px;
  padding: 10px 12px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
}
.si-detail dt { font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); }
.si-detail dd { margin: 0; font: var(--dsw-font-xxs-12); font-variant-numeric: tabular-nums; }

/* ── experience library ──────────────────────────────────────────────── */
.si-exp-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 10px; }
.si-exp-list { display: flex; flex-direction: column; gap: 6px; }
.si-exp-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 10px;
  align-items: start;
  padding: 8px 10px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
}
.si-exp-badges { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
.si-exp-body { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.si-exp-trigger { font: var(--dsw-font-xs-13); }
.si-exp-content { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.si-exp-side { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
.si-exp-foot { font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); font-variant-numeric: tabular-nums; }

/* ── change ledger ───────────────────────────────────────────────────── */
.si-ledger { display: flex; flex-direction: column; gap: 6px; }
.si-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 4px 12px;
  align-items: start;
  padding: 8px 10px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
}
.si-row[data-rolled] { opacity: 0.62; }
.si-row-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.si-row-target { font: var(--dsw-font-xs-13); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.si-row-meta { display: flex; flex-wrap: wrap; gap: 4px 10px; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-tertiary); }
.si-row-effect { font: var(--dsw-font-s-strong-14); font-variant-numeric: tabular-nums; text-align: right; }
.si-row-effect[data-tone='good'] { color: var(--dsw-alias-state-success-primary); }
.si-row-effect[data-tone='bad'] { color: var(--dsw-alias-state-error-primary); }
.si-row-effect[data-tone='idle'] { color: var(--dsw-alias-label-tertiary); }
.si-row-actions { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; grid-column: 1 / -1; }

/* ── diff ────────────────────────────────────────────────────────────── */
.si-diff {
  display: flex;
  flex-direction: column;
  gap: 6px;
  grid-column: 1 / -1;
  padding: 10px 12px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-overlay);
}
.si-diff-head { display: flex; align-items: center; gap: 8px; }
.si-diff-title { font: var(--dsw-font-xxs-strong-12); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.si-diff-body {
  margin: 0;
  max-height: 260px;
  overflow: auto;
  padding: 8px 10px;
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-markdown-code-block);
  font: 11px/16px var(--ds-font-family-code);
  --dsh-scrollbar-width: 9px;
  --dsh-scrollbar-thumb-border: 2px;
}
.si-diff-line { white-space: pre; color: var(--dsw-alias-label-tertiary); }
.si-diff-line[data-sign='add'] {
  color: var(--dsw-alias-state-success-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent);
}
.si-diff-line[data-sign='del'] {
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
}
.si-diff-line[data-sign='head'] { color: var(--dsw-alias-label-secondary); }

/* ── confirm, empty, skeleton, toast ─────────────────────────────────── */
.si-confirm {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  grid-column: 1 / -1;
  padding: 8px 10px;
  border: 0.5px solid var(--dsw-alias-state-warn-primary);
  border-radius: var(--dsw-radius-md);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent);
}
.si-confirm-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 220px; }
.si-confirm-title { font: var(--dsw-font-xxs-strong-12); }
.si-confirm-body { font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-secondary); }
.si-confirm-actions { display: flex; gap: 6px; margin-left: auto; }
.si-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 16px 14px;
  border: 0.5px dashed var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
}
.si-empty-title { font: var(--dsw-font-xs-13); }
.si-empty-body { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); max-width: 68ch; }
.si-empty-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
.si-skeleton { border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-skeleton); position: relative; overflow: hidden; }
.si-skeleton::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, var(--dsw-alias-label-shimmer), transparent);
  animation: si-shimmer 1.4s var(--ds-ease-in-out) infinite;
}
@keyframes si-shimmer {
  from { transform: translateX(-100%); }
  to { transform: translateX(100%); }
}
.si-skel-line { height: 12px; }
.si-skel-block { height: 56px; border-radius: var(--dsw-radius-md); }
.si-skel-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(146px, 1fr)); gap: 8px; }
.si-toast {
  position: sticky;
  bottom: 12px;
  z-index: 40;
  align-self: center;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  padding: 6px 12px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-overlay);
  border: 0.5px solid var(--dsw-alias-border-l3);
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xxs-12);
  box-shadow: 0 4px 16px var(--dsw-alias-bg-mask-2);
}
.si-toast[data-tone='bad'] { color: var(--dsw-alias-state-error-primary); }

/* ── fields ──────────────────────────────────────────────────────────── */
.si-input, .si-select {
  height: 28px;
  padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  min-width: 0;
}
.si-input::placeholder { color: var(--dsw-alias-label-caption); }
.si-input:focus-visible, .si-select:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}
.si-input--grow { flex: 1 1 200px; }

/* ── misc ────────────────────────────────────────────────────────────── */
.si-caption { font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); }
.si-num { font-variant-numeric: tabular-nums; }
.si-mono { font: 11px/16px var(--ds-font-family-code); }
.si-divider { height: 0.5px; background: var(--dsw-alias-border-l2); margin: 10px 0; }
.si-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 0.5px solid var(--dsw-alias-state-error-primary);
  border-radius: var(--dsw-radius-md);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent);
  color: var(--dsw-alias-state-error-primary);
  font: var(--dsw-font-xxs-12);
}
.si-banner-actions { margin-left: auto; display: flex; gap: 6px; }
.si-stack { display: flex; flex-direction: column; gap: 10px; min-width: 0; }

/* ── narrow screens ──────────────────────────────────────────────────── */
@media (width <= 720px) {
  /* A wrapped control bar would eat the viewport, so it stops sticking. */
  .si-topbar { position: static; }
  .si-card { padding: 12px; }
  .si-card-tail { margin-left: 0; width: 100%; }
  .si-card-hint { text-align: left; }
  .si-controls { margin-left: 0; width: 100%; }
  .si-exp-row { grid-template-columns: minmax(0, 1fr) auto; }
  .si-exp-badges { flex-direction: row; grid-column: 1 / -1; }
  .si-stage-link { display: none; }
}
@media (width <= 520px) {
  .si-metrics { grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); }
  .si-row { grid-template-columns: minmax(0, 1fr); }
  .si-row-effect { text-align: left; }
  .si-row-actions { justify-content: flex-start; }
  .si-attr-row { grid-template-columns: minmax(0, 1fr) auto; }
  .si-attr-row > :last-child { grid-column: 1 / -1; }
  .si-cand-q { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .si-root *, .si-root *::before, .si-root *::after,
  .si-scope *, .si-scope *::before, .si-scope *::after {
    animation: none !important;
    transition: none !important;
  }
}
`
