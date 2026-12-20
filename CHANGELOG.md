# Changelog

This project uses [Semantic Versioning](https://semver.org/). The format is inspired by [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [2.0.0] — 2026-12-20

The first public release. A learning loop over the session log: seven metrics, a
testable hypothesis per weak signal, a gated change on one of three layers, an
outcome measurement against a control window, a Beta posterior per
`(change type × target)`, and a cross-session experience library injected through
`agent.inject()`.

### Added

- The seven-stage loop: signal collection, hypothesis generation, change design,
  apply, outcome measurement, confidence update, policy adjustment.
- Seven metrics (S1 task success, S2 first-pass, S3 tool quality, S4 error
  recurrence, S5 correction density, S6 feedback net positive, S7 cost per
  outcome) folded from the session log by the `selfIterateMetrics` projection.
- Three learning layers: config (prompt sections, tool descriptions, plugin
  config, settings), capability (few-shot, tool strategies, failure avoidance,
  distilled skills), memory (preferences, project context, experience).
- Confidence-gated auto-apply with per-layer thresholds, posterior decay, and
  demotion.
- The `self_iterate` storage domain (version 2) with twelve tables and a policy
  singleton.
- The hatess-admitted HTTP route `/dsh-evolve/api`, the left-sidebar entry,
  the main panel, the settings sections, and the `/iterate` command.
- Two model-facing tools: `self_iterate_insights` (read-only) and
  `self_iterate_propose` (propose-only). There is deliberately no apply tool.
- 105 tests across 16 spec files, and `scripts/check-ui.mjs`, which renders the
  panel through the real registration path.

### Fixed

- **A stored journal record without a `before` key failed the whole domain
  open.** `z.unknown()` still requires the key to be present, and a first `set`
  on a target that never had a value reads `undefined`, which JSON serialization
  drops. `before` and `after` are now optional, and the domain declares
  `invalidRecords: 'backup-and-skip'` so a future schema drift backs up and skips
  one record instead of taking the plugin — and its route — down.
- **`defineTool` rejected the tool parameter specs.**
  `JsonSchemaError: parameters.type must be a value schema object`. The
  parameters are a flat property map (`ParameterSchemaSpec`), not a raw JSON
  Schema root; the output and nested object schemas also need an explicit
  `additionalProperties`.
- **`allowedTargets` contained a target type that does not exist.** The policy
  listed `strategy` instead of `tool-strategy` and omitted `skill`, so approving
  a tool-strategy candidate failed with `target type is not allowed`. The
  defaults, the patch, and the stored policy are repaired; the repair maps the
  alias, adds `skill`, drops illegal values, and stamps `policyVersion`, and
  `readPolicy()` filters any value that is not a legal `TargetType`.
- **The drift budget and the per-target cooldown could be raced past.** The gate
  ran before the write and the journal append, so ten concurrent applications of
  one target all succeeded against a budget of five. The gate, the writes, and
  the journal append now run inside one process-local critical section, and
  `approveCandidate` refuses a candidate that is already `applying`, `applied`,
  or `observing`.
- **The panel threw `Unexpected end of JSON input` when the route answered with a
  non-2xx or empty body.** `src/client/api.ts` now returns `{ ok: false, error }`
  for a non-2xx status, an empty body, a non-JSON body, or a network failure, and
  the panel surfaces that reason in its error banner.
- **The UI guard always failed.** Its fetch stubs only provided `{ json() }`,
  while the client now reads `text()`, `ok`, `status`, and `statusText`. The
  stubs return real `Response` objects.

[2.0.0]: https://github.com/hatess/dsh-evolve/releases/tag/v2.0.0
