# dsh-evolve

> Records how the agent performs, proposes concrete improvements to its prompt, tools, skills and memory, and measures whether each change actually helped before it becomes a habit.
>
> 记录智能体的表现，对它的提示词、工具、技能与记忆提出具体改进，并在改动变成习惯之前先度量它到底有没有用。

A plugin for [DeepSeek Harness](https://github.com/deepseek-ai/dsh) (DSH `^0.3.0-rc.3`).

---

# English

## The problem it solves

An agent's improvement usually happens in the human's head: you notice a mistake, rewrite a prompt, and hope the next session is better. Nothing records what was tried, nothing measures whether it helped, and nothing carries the lesson into the next session.

`dsh-evolve` moves that loop into the system. It folds the session log into seven metrics, turns the weak ones into testable hypotheses, applies the change you approve, measures the effect against a control window, and only then updates a confidence posterior. A change that keeps helping unlocks automatic application; a change that does not gets demoted and stops.

## How it makes the agent smarter

### The seven-stage learning loop

```
signal collection → hypothesis generation → change design → apply
        ↑                                                    │
        └──── policy adjustment ← confidence update ← outcome measurement
```

| Stage | What happens |
|---|---|
| Signal collection | T1 explicit feedback (likes/dislikes) is a first-class signal; T2 outcome signals (task success, tool quality, error recurrence, corrections, cost) drive hypotheses; T3 proxy signals only order the queue and never touch a posterior. |
| Hypothesis generation | Each signal becomes a hypothesis with an expected metric delta and a falsifier. |
| Change design | The hypothesis maps deterministically to one change set on one of the three layers. |
| Apply | The gate checks mode, drift budget, cooldown, allow/deny lists and evidence; the write is journalled; an outcome observation is registered. |
| Outcome measurement | The treatment window is compared with the baseline window on the same `taskClass`; the result is improved / worsened / neutral, or expired / confounded. |
| Confidence update | A Beta posterior per `(change type × target)` is updated; a Welford accumulator tracks the mean percentage delta; stale posteriors decay toward the prior. |
| Policy adjustment | Auto eligibility is recomputed; a measured regression can trigger an automatic rollback. |

### The three learning layers

| Layer | What it learns | Written to | Auto |
|---|---|---|---|
| Config | prompt sections, tool descriptions, plugin config, settings | prompt section rendered from the journal, `configEditor`, `settings` | yes, at `mean ≥ 0.6` and `n ≥ 5` |
| Capability | few-shot examples, tool strategies, failure avoidance, distilled skills | `fewshots`, `strategies`, `pitfalls`, skill entries | yes, at `mean ≥ 0.65` and `n ≥ 8` |
| Memory | user preferences, project context, cross-session experience | `preferences`, `project_context`, `experiences` | **never** by default |

### Confidence unlocks auto

Every `(change type × target)` has a Beta posterior. Auto-apply requires the policy mode to be `auto`, the posterior mean to clear the layer threshold, the sample count to clear the layer minimum, and the 95% interval's lower bound to clear `autoFloor`. A posterior that falls back demotes the target and stops automatic application.

### A cross-session experience library

A measured, improved outcome is distilled into one experience entry. Entries are ranked by posterior mean, scoped by task class and project root, and injected into later sessions through `agent.inject()` — which queues model-facing context for the next step without waking the driver. Only verified entries are injected; raw logs never are.

## Install

From the plugin market (once listed):

1. Open **Plugins → Discover**, find `dsh-evolve`, install it.
2. Or from a checkout: **Plugins → Add plugin** and pick the directory.

From npm:

```bash
dsh plugin add dsh-evolve
```

For local development, link the checkout into your profile:

```bash
# in your profile directory
pnpm add link:/path/to/dsh-evolve-plugin
```

Then enable the row in **Plugins** and open a new session.

## Quick start

1. Open a session and click the **Evolve** icon in the left sidebar (order 20).
2. The panel has seven blocks:
   - **Smartness index** — the SI curve, one point per metric window, ordered by turn count.
   - **Metrics** — S1–S7 cards. The arrow shows the good direction (`▲` good, `▼` bad, `—` not enough samples).
   - **Learning loop** — the seven stages with the size of the queue each one feeds.
   - **Candidates** — proposals awaiting a decision.
   - **Confidence** — one row per `(change type × target)`: posterior mean, 95% interval, sample count, auto state.
   - **Experience library** — searchable, three layers, per-entry forget.
   - **Change ledger** — every journal entry with its measured effect and a rollback button.
3. The header holds the mode switch, the scope selector (all sessions / one session), the session picker, and refresh.

### The three buttons

| Button | What it does |
|---|---|
| **Approve** | Runs the gate and applies the change. Writes a journal entry and registers an outcome observation. |
| **Dry run** | Shows the before/after diff without writing anything. |
| **Rollback** | Writes the journal entry's `before` value back and appends a compensating entry. |

### The four modes

| Mode | Behaviour |
|---|---|
| `off` | Nothing is proposed or applied. The panel stays readable. |
| `dry-run` | Candidates are designed and previewed, never applied. |
| `confirm` (default) | Every change waits for an explicit approve. |
| `auto` | A change applies itself only when its posterior already unlocks auto for its layer. |

### Budget and cooldown

- **Budget** — at most `maxChangesPerWindow` applications per `windowMs` (default 5 per 24 h). The check and the write run inside one process-local critical section, so concurrent requests cannot race past it.
- **Cooldown** — the same target cannot be applied again within `cooldownMs` (default 10 min).

## The six plain-language questions on a candidate card

The Host sends structured data; the card answers what a reader actually needs:

1. **What changes** — which layer, which target type, which id, and what it becomes.
2. **Why** — the evidence lines translated into sentences ("tool `web_search` failed with `ECONNRESET` 4 times").
3. **What is expected** — which metric, which direction, how much, and how much the evidence supports it.
4. **What would prove it wrong** — the falsifier in plain words, plus the Host's raw sentence.
5. **What happens on approve** — what it costs from the budget, and how to get out (rollback).
6. **Which way to lean** — approve, dry-run first, or reject, with the reason.

## Architecture

```
src/host/
  index.ts            apply(): open the domain, register the projection and the surfaces
  config.ts           schemastery Config + defaults + clamping
  runtime.ts          the shared runtime bundle (ctx, config, ledger, targets, projection)
  loop.ts             propose / approve / reject / dry-run / measure-now / runAuto
  ledger/
    domain.ts         defineDomain('self_iterate', 2): zod record schemas + policy
    store.ts          table CRUD, journal, budget, cooldown, policy repair
  metrics/
    definitions.ts    S1–S7, direction metadata, SI weights, sample counts
    projection.ts     the pure `selfIterateMetrics` fold over the session log
    aggregator.ts     window aggregation, taskClass grouping, SI curve
  signals/
    taxonomy.ts       signal and hypothesis vocabulary
    collector.ts      T1/T2/T3 rules
  proposal/
    changeset.ts      change set type, validation, stable hash
    designer.ts       hypothesis → change set (deterministic)
    diff.ts           human-readable before/after
    generator.ts      signals → hypotheses
  apply/
    applier.ts        gate → write → journal → outcome, under one mutex
    rollback.ts       write `before` back, append a compensating entry
    targets/          one adapter per writable target type
  outcomes/
    significance.ts   Beta summary, Welford accumulator
    measuring.ts      control window, comparability, verdict
    observer.ts       register and advance observations
  confidence/
    posteriors.ts     posterior update, decay, eligibility refresh
    gating.ts         effective mode, epsilon-greedy exploration, auto rollback
  memory/
    experiences.ts    create / search / archive / forget
    distiller.ts      measured outcome → experience entry
    injector.ts       agent.inject() of verified entries
  guard/
    policy.ts         mode, budget, cooldown, allow/deny, evidence, layer thresholds
    approval.ts       the confirmation action card
  surface/
    admission.ts      owner-only HTTP admission
    routes.ts         /dsh-evolve/api
    tools.ts          self_iterate_insights, self_iterate_propose (no apply tool)
    commands.ts       /iterate
    prompt.ts         capability section, memory context, skill provider
  insight/index.ts    the read model: curve, metrics, loop status, confidence matrix

src/client/
  index.ts            locale, sidebar entry, main panel, settings sections
  panel.tsx           the panel
  api.ts              the only Host channel: the owner-admitted HTTP route
  locale.ts           zh/en dictionaries
  candidate-copy.ts   the six plain-language answers
  format.ts, ui.tsx, styles.ts, h.ts
  components/         SmartnessCurve, MetricDashboard, LoopStatus, ConfidenceMatrix,
                      ExperienceLibrary, ChangeLedger, ModeSwitch, DiffView, CandidateCard
```

### Data flow

```
session events → selfIterateMetrics projection (pure fold)
              → aggregator windows (taskClass)
              → signals (T1 explicit / T2 outcome / T3 proxy, ordering only)
              → hypotheses (expected delta + falsifier)
              → change sets (one layer, deterministic)
              → gate (mode, budget, cooldown, allow/deny, evidence)
              → apply + journal + outcome registration
              → outcome measurement (±X%, significance, confounded, expired)
              → posterior update (Beta + Welford)
              → auto eligibility / demotion
              → distillation → experience library → agent.inject()
```

### State machines

- **Candidate** — `observed → proposed → dry_ran | awaiting_review → applying → applied | failed`, plus `rejected` / `expired` / `observing` / `measured` / `kept` / `rolled_back`.
- **Outcome** — `registered → measuring → measured`, or `expired` / `confounded`.
- **Confidence** — `prior → observing → eligible_auto → auto_active`, with `demoted` on the way back down.

### Storage schema

One domain, `self_iterate` version 2, opened through `ctx.storageDomain.open(defineDomain(...))`:

| Table | Holds |
|---|---|
| `candidates` | proposals awaiting a decision |
| `changes` | designed change sets |
| `journal` | every audited write, with `before` / `after` |
| `outcomes` | one observation per application |
| `posteriors` | the Beta posterior per `(change type × target)` |
| `experiences` | the cross-session experience library |
| `fewshots` | capability-layer examples |
| `strategies` | tool-usage strategies |
| `pitfalls` | known failure patterns |
| `preferences` | user preferences |
| `project_context` | project conventions |
| `signals` | collected signals |
| global | the policy singleton, with `policyVersion` |

## Configuration

Every field is optional; the defaults below apply when a field is absent.

| Field | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch. `false` keeps the panel readable and proposes nothing. |
| `mode` | `confirm` | `off` / `dry-run` / `confirm` / `auto`. |
| `siWeights` | `S1 .30, S2 .20, S3 .15, S4 .15, S5 .10, S6 .10, S7 .10` | SI weights. |
| `maxChangesPerWindow` | `5` | Drift budget. |
| `windowMs` | `86400000` | Budget window (24 h). |
| `cooldownMs` | `600000` | Per-target cooldown (10 min). |
| `minSamples` | `5` | Config-layer auto minimum. |
| `autoThreshold` | `0.6` | Config-layer posterior mean required. |
| `autoFloor` | `0.5` | Posterior CI lower bound required. |
| `capabilityMinSamples` | `8` | Capability-layer auto minimum. |
| `capabilityAutoThreshold` | `0.65` | Capability-layer posterior mean required. |
| `memoryAutoAllowed` | `false` | Whether the memory layer may ever auto-apply. |
| `explorationRate` | `0.15` | epsilon-greedy exploration share. |
| `decayHalfLifeMs` | `2592000000` | Posterior decay half-life (30 days). |
| `maxExperiences` | `500` | Experience-library cap. |
| `llmGeneratorEnabled` | `false` | Optional LLM hypothesis generator. |
| `allowedTargets` | the ten writable types | Target types auto-apply may touch. |
| `forbiddenTargets` | `preset-standard`, `preset-cordis`, `@deepseek-ai/*` | Never written, even under `auto`. |

## Commands

| Command | What it does |
|---|---|
| `/iterate` | Open the console (smartness summary). |
| `/iterate insights` | SI, queue sizes, and the top confidence rows. |
| `/iterate propose` | Collect signals and create candidates. |
| `/iterate rollback <journalId>` | Roll one journal entry back. |
| `/iterate forget <experienceId>` | Delete one experience entry. |

## Safety boundaries and governance invariants

1. **The model cannot apply.** There is no apply tool; `self_iterate_propose` only creates a candidate.
2. **Every write has a journal entry.** A write without one is a bug.
3. **Every application has an outcome.** An application without one is a bug.
4. **The memory layer never auto-applies** while `memoryAutoAllowed` is `false`.
5. **The budget cannot be overspent.** The gate and the write run inside one process-local critical section.
6. **Owner admission cannot be bypassed.** Every route request passes `ctx.connection.admit()` and requires `principal.kind === 'owner'`; an unavailable service fails closed with 503.
7. **T3 proxy signals never update a posterior.** They order the queue only.
8. **Only verified experiences are injected.** Raw logs never enter the model context.
9. **Forbidden targets are never written**, even under `auto`.

## Development

```bash
npm run build      # strip types and bundle src/host + src/client into lib/
npm run check:ui   # render the panel through the real registration path
npm test           # node --test "test/*.spec.ts"
```

`scripts/build.mjs` exists because Node refuses to strip types for files under `node_modules` ("Stripping types is currently unsupported for files under node_modules"), and DSH installs a bundle by linking the package into the profile's `node_modules`. The runtime artifacts `lib/index.js` and `lib/client.js` therefore have to be plain JavaScript. `lib/` is committed so a clone works without a build step; `npm run build` regenerates it from `src/`.

## Known limitations

- **Measurement needs samples.** Auto-apply unlocks at 5 observations for the config layer and 8 for the capability layer; below that the posterior stays at the prior.
- **Some Host-generated text is Chinese only.** The `summary` and `falsifier` sentences are composed by the Host in Chinese, so an English UI still shows those two fields in Chinese.
- **Comparability is per task class.** Outcomes are only compared within the same `taskClass`; a session that keeps switching task types converges slowly.
- **The panel is a global root surface.** It reads live sessions through the session store; a session that is not live has no window.
- **Internal identifiers keep the old name.** The storage domain is still `self_iterate` (renaming it would orphan the existing `self_iterate.json` data), and the model-facing tools are still `self_iterate_insights` / `self_iterate_propose`. These are internal identifiers, not the product name.

## License

MIT. See [LICENSE](LICENSE).

## Contributing

Issues and pull requests are welcome. Please run `npm run build && npm run check:ui && npm test` before opening a pull request, and keep the README's claims matched to the code.

---

# 中文

## 它解决什么问题

智能体的进步通常发生在人脑里：你发现一次错误，改一段提示词，然后希望下次更好。没有任何东西记录试过什么、没有任何东西度量它有没有用、也没有任何东西把经验带进下一次会话。

`dsh-evolve` 把这个回路搬进系统：把会话日志折叠成 7 个指标，把偏弱的指标变成可检验的假设，应用你采纳的改动，在对照窗口里度量效果，然后才更新置信度后验。持续有用的改动解锁自动应用；没用的改动被降级并停止自动。

## 它怎么让智能体越来越聪明

### 七阶段学习回路

```
信号采集 → 假设生成 → 改动设计 → 应用
   ↑                                  │
   └──── 策略调整 ← 置信度更新 ← 效果度量
```

| 阶段 | 做什么 |
|---|---|
| 信号采集 | T1 显式反馈（赞/踩）是一等信号；T2 结果信号（任务成功、工具质量、错误复发、用户纠正、成本）驱动假设；T3 代理信号只用于排序，绝不进入后验。 |
| 假设生成 | 每个信号变成一个带「预期指标变化」和「反例条件」的假设。 |
| 改动设计 | 假设确定性地映射到三层之一的变更集。 |
| 应用 | 闸门检查模式、漂移预算、冷却、黑白名单、证据；写入记入 journal；登记一条效果观测。 |
| 效果度量 | 处理窗口与基线窗口在同一 `taskClass` 上比较，得出改善 / 变差 / 中性，或过期 / 混淆。 |
| 置信度更新 | 每个 `(改动类型 × 目标)` 更新 Beta 后验；Welford 累加器跟踪平均百分比变化；过期后验向先验收缩。 |
| 策略调整 | 重算 auto 资格；度量到显著回退时可触发自动回滚。 |

### 三层学习

| 层 | 学什么 | 写到哪里 | auto |
|---|---|---|---|
| 配置层 | 提示词段、工具描述、插件配置、设置 | 由 journal 渲染的提示词段、`configEditor`、`settings` | 可以，`mean ≥ 0.6` 且 `n ≥ 5` |
| 能力层 | few-shot 范例、工具策略、失败规避、技能沉淀 | `fewshots`、`strategies`、`pitfalls`、技能条目 | 可以，`mean ≥ 0.65` 且 `n ≥ 8` |
| 记忆层 | 用户偏好、项目上下文、跨会话经验 | `preferences`、`project_context`、`experiences` | **默认永不** |

### 置信度解锁 auto

每个 `(改动类型 × 目标)` 有一个 Beta 后验。自动应用要求：策略模式为 `auto`、后验均值过该层门槛、样本数过该层最小值、95% 区间下界过 `autoFloor`。后验回落会降级该目标并停止自动应用。

### 跨会话经验库

一次度量到改善的结果蒸馏成一条经验。经验按后验均值排序，按任务类别与项目根作用域检索，经 `agent.inject()` 注入后续会话——它把模型可见上下文排到下一个 step，但**不唤醒** driver。只有经过验证的条目会被注入，原始日志绝不会。

## 安装

从插件市场（收录后）：

1. 打开 **Plugins → Discover**，找到 `dsh-evolve`，安装。
2. 或从检出目录：**Plugins → Add plugin**，选择该目录。

从 npm：

```bash
dsh plugin add dsh-evolve
```

本地开发时把检出目录链接进 profile：

```bash
# 在 profile 目录下
pnpm add link:/path/to/dsh-evolve-plugin
```

然后在 **Plugins** 里启用该行，并开一个新会话。

## 快速开始

1. 打开一个会话，点左侧栏的 **进化** 图标（order 20）。
2. 面板有七个区块：
   - **聪明度指数** — SI 曲线，每个指标窗口一个点，按轮次排序。
   - **指标** — S1–S7 卡片。箭头表示好的方向（`▲` 好、`▼` 差、`—` 样本不足）。
   - **学习回路** — 七个阶段，以及每个阶段喂给的队列大小。
   - **候选** — 等待决定的提议。
   - **置信度** — 每个 `(改动类型 × 目标)` 一行：后验均值、95% 区间、样本数、auto 状态。
   - **经验库** — 可搜索、三层、可逐条忘记。
   - **改动日志** — 每条 journal 及其度量效果与回滚按钮。
3. 顶部是模式切换、作用域选择（全部会话 / 单个会话）、会话选择器、刷新。

### 三个按钮

| 按钮 | 做什么 |
|---|---|
| **采纳** | 过闸门并应用改动。写一条 journal，登记一条效果观测。 |
| **试运行** | 显示改动前后 diff，不写任何东西。 |
| **回滚** | 把 journal 的 `before` 写回，并追加一条补偿记录。 |

### 四档模式

| 模式 | 行为 |
|---|---|
| `off` | 不提议、不应用。面板仍可读。 |
| `dry-run` | 设计并预览候选，绝不应用。 |
| `confirm`（默认） | 每次改动都等显式采纳。 |
| `auto` | 仅当某改动的后验已为该层解锁 auto 时才自动应用。 |

### 预算与冷却

- **预算** — 每个 `windowMs` 最多 `maxChangesPerWindow` 次应用（默认 24 小时 5 次）。检查与写入在同一个进程内临界区里，并发请求无法同时通过。
- **冷却** — 同一目标在 `cooldownMs` 内不能再次应用（默认 10 分钟）。

## 候选卡片上的六个大白话问题

Host 发来的是结构化数据；卡片回答读者真正需要的东西：

1. **要改什么** — 哪一层、哪种目标类型、哪个 id、改成什么。
2. **为什么** — 证据行翻译成人话（「工具 `web_search` 因 `ECONNRESET` 失败 4 次」）。
3. **预期** — 哪个指标、哪个方向、多少幅度，以及证据支持到什么程度。
4. **什么算没用** — 反例条件的大白话版本，外加 Host 的原始句子。
5. **采纳后发生什么** — 从预算里扣多少，以及怎么退出（回滚）。
6. **怎么选** — 采纳、先试运行、还是拒绝，以及理由。

## 架构

```
src/host/
  index.ts            apply()：打开 domain、注册投影与各个表面
  config.ts           schemastery Config + 默认值 + 夹取
  runtime.ts          共享运行时（ctx、config、ledger、targets、projection）
  loop.ts             提议 / 采纳 / 拒绝 / 试运行 / 立即度量 / 自动 pass
  ledger/
    domain.ts         defineDomain('self_iterate', 2)：zod 记录 schema + 策略
    store.ts          表 CRUD、journal、预算、冷却、策略修复
  metrics/
    definitions.ts    S1–S7、方向元数据、SI 权重、样本数
    projection.ts     对会话日志的纯折叠单元 selfIterateMetrics
    aggregator.ts     窗口聚合、taskClass 分组、SI 曲线
  signals/
    taxonomy.ts       信号与假设词汇
    collector.ts      T1/T2/T3 规则
  proposal/
    changeset.ts      变更集类型、校验、稳定哈希
    designer.ts       假设 → 变更集（确定性）
    diff.ts           人读的改动前后
    generator.ts      信号 → 假设
  apply/
    applier.ts        闸门 → 写入 → journal → 效果登记，同一把互斥锁
    rollback.ts       写回 before，追加补偿记录
    targets/          每个可写目标类型一个适配器
  outcomes/
    significance.ts   Beta 摘要、Welford 累加器
    measuring.ts      对照窗口、可比性、判定
    observer.ts       登记与推进观测
  confidence/
    posteriors.ts     后验更新、衰减、资格重算
    gating.ts         有效模式、epsilon-greedy 探索、自动回滚
  memory/
    experiences.ts    创建 / 检索 / 归档 / 忘记
    distiller.ts      度量结果 → 经验条目
    injector.ts       agent.inject() 注入已验证条目
  guard/
    policy.ts         模式、预算、冷却、黑白名单、证据、层门槛
    approval.ts       确认卡片
  surface/
    admission.ts      owner-only HTTP 校验
    routes.ts         /dsh-evolve/api
    tools.ts          self_iterate_insights、self_iterate_propose（没有 apply 工具）
    commands.ts       /iterate
    prompt.ts         能力层段、记忆上下文、技能提供器
  insight/index.ts    读模型：曲线、指标、回路状态、置信度矩阵

src/client/
  index.ts            本地化、侧栏入口、主面板、设置段
  panel.tsx           面板
  api.ts              唯一 Host 通道：owner 校验的 HTTP 路由
  locale.ts           中英词典
  candidate-copy.ts   六个大白话回答
  format.ts, ui.tsx, styles.ts, h.ts
  components/         SmartnessCurve、MetricDashboard、LoopStatus、ConfidenceMatrix、
                      ExperienceLibrary、ChangeLedger、ModeSwitch、DiffView、CandidateCard
```

### 数据流

```
会话事件 → selfIterateMetrics 投影（纯折叠）
        → aggregator 窗口（taskClass）
        → 信号（T1 显式 / T2 结果 / T3 代理，仅排序）
        → 假设（预期幅度 + 反例）
        → 变更集（单层、确定性）
        → 闸门（模式、预算、冷却、黑白名单、证据）
        → 应用 + journal + 效果登记
        → 效果度量（±X%、显著性、混淆、过期）
        → 后验更新（Beta + Welford）
        → auto 资格 / 降级
        → 蒸馏 → 经验库 → agent.inject()
```

### 状态机

- **候选** — `observed → proposed → dry_ran | awaiting_review → applying → applied | failed`，另有 `rejected` / `expired` / `observing` / `measured` / `kept` / `rolled_back`。
- **效果** — `registered → measuring → measured`，或 `expired` / `confounded`。
- **置信度** — `prior → observing → eligible_auto → auto_active`，回落时进入 `demoted`。

### 存储 schema

一个 domain，`self_iterate` 版本 2，通过 `ctx.storageDomain.open(defineDomain(...))` 打开：

| 表 | 存什么 |
|---|---|
| `candidates` | 等待决定的提议 |
| `changes` | 设计好的变更集 |
| `journal` | 每次被审计的写入，含 `before` / `after` |
| `outcomes` | 每次应用一条观测 |
| `posteriors` | 每个 `(改动类型 × 目标)` 的 Beta 后验 |
| `experiences` | 跨会话经验库 |
| `fewshots` | 能力层范例 |
| `strategies` | 工具使用策略 |
| `pitfalls` | 已知失败模式 |
| `preferences` | 用户偏好 |
| `project_context` | 项目约定 |
| `signals` | 采集到的信号 |
| global | 策略单例，含 `policyVersion` |

## 配置项

每个字段都可选；缺省时用下面的默认值。

| 字段 | 默认 | 含义 |
|---|---|---|
| `enabled` | `true` | 总开关。`false` 时面板仍可读，但不提议。 |
| `mode` | `confirm` | `off` / `dry-run` / `confirm` / `auto`。 |
| `siWeights` | `S1 .30, S2 .20, S3 .15, S4 .15, S5 .10, S6 .10, S7 .10` | SI 权重。 |
| `maxChangesPerWindow` | `5` | 漂移预算。 |
| `windowMs` | `86400000` | 预算窗口（24 小时）。 |
| `cooldownMs` | `600000` | 单目标冷却（10 分钟）。 |
| `minSamples` | `5` | 配置层 auto 最小样本。 |
| `autoThreshold` | `0.6` | 配置层后验均值门槛。 |
| `autoFloor` | `0.5` | 后验区间下界门槛。 |
| `capabilityMinSamples` | `8` | 能力层 auto 最小样本。 |
| `capabilityAutoThreshold` | `0.65` | 能力层后验均值门槛。 |
| `memoryAutoAllowed` | `false` | 记忆层是否允许 auto。 |
| `explorationRate` | `0.15` | epsilon-greedy 探索比例。 |
| `decayHalfLifeMs` | `2592000000` | 后验衰减半衰期（30 天）。 |
| `maxExperiences` | `500` | 经验库上限。 |
| `llmGeneratorEnabled` | `false` | 可选的 LLM 假设生成器。 |
| `allowedTargets` | 十个可写类型 | auto 允许触碰的目标类型。 |
| `forbiddenTargets` | `preset-standard`、`preset-cordis`、`@deepseek-ai/*` | 永不写入，`auto` 下也不写。 |

## 命令

| 命令 | 做什么 |
|---|---|
| `/iterate` | 打开控制台（聪明度摘要）。 |
| `/iterate insights` | SI、各队列大小、置信度前几行。 |
| `/iterate propose` | 采集信号并生成候选。 |
| `/iterate rollback <journalId>` | 回滚一条 journal。 |
| `/iterate forget <experienceId>` | 删除一条经验。 |

## 安全边界与治理不变量

1. **模型不能应用。** 没有 apply 工具；`self_iterate_propose` 只创建候选。
2. **每次写入都有 journal。** 没有 journal 的写入视为 bug。
3. **每次应用都有效果观测。** 没有观测的应用视为 bug。
4. **记忆层默认不 auto。** `memoryAutoAllowed` 为 `false` 时永远不自动。
5. **预算不可透支。** 闸门与写入在同一个进程内临界区里。
6. **owner 校验不可绕过。** 每个路由请求都过 `ctx.connection.admit()`，要求 `principal.kind === 'owner'`；服务不可用时以 503 失败关闭。
7. **T3 代理信号不进置信度。** 只用于排序。
8. **只注入已验证经验。** 原始日志绝不进入模型上下文。
9. **禁止目标永不被写入**，`auto` 下也不写。

## 开发与测试

```bash
npm run build      # 剥类型并把 src/host + src/client 打成 lib/
npm run check:ui   # 走真实注册路径渲染面板
npm test           # node --test "test/*.spec.ts"
```

`scripts/build.mjs` 必须存在，是因为 Node 明确不支持剥离 `node_modules` 下 `.ts` 的类型（`Stripping types is currently unsupported for files under node_modules`），而 DSH 安装 bundle 的方式是把包链接进 profile 的 `node_modules`。因此运行时产物 `lib/index.js` 与 `lib/client.js` 必须是纯 JavaScript。`lib/` 入库，是为了克隆后不构建也能用；`npm run build` 会从 `src/` 重新生成它。

## 已知限制

- **度量需要样本积累。** 配置层 5 次、能力层 8 次观测才解锁 auto；不到就停留在先验。
- **部分 Host 生成的文本只有中文。** `summary` 与 `falsifier` 句子由 Host 用中文生成，英文界面下这两个字段仍是中文。
- **可比性按 taskClass。** 效果只在同一 `taskClass` 内比较；任务类型一直变会拖慢收敛。
- **面板是全局根作用域。** 它通过 session store 读活跃会话；不活跃的会话没有窗口。
- **内部标识保留旧名。** 存储 domain 仍是 `self_iterate`（改名会孤立已有的 `self_iterate.json` 数据），模型工具仍是 `self_iterate_insights` / `self_iterate_propose`。这些是内部标识，不是产品名。

## License

MIT。见 [LICENSE](LICENSE)。

## 贡献

欢迎 issue 与 pull request。提 PR 前请跑 `npm run build && npm run check:ui && npm test`，并让 README 的说法与代码一致。
