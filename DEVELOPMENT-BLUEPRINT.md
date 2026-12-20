# 开发蓝图 — dsh-evolve（v2 学习系统）

> 依据：`ARCHITECTURE.md`（v2，权威设计）· `ARCHITECTURE.v1-suggestion-loop.md`（对照）
> 目标运行时：DSH `0.3.0-rc.3`（`cordis_inspect → Runtime.getVersion` 实测）
> 机制核对：`dsh-doc` 技能参考 + DSH 检出源码（只读）+ `cordis_inspect` 实测（Service / Event / Slots / Theme）

本文件是「先蓝图、后实现」的第一阶段产物：阶段 → 任务 → 依赖 → 验收标准。
实现阶段严格按此蓝图推进，不另起炉灶。

---

## 0. 机制核对结论（写代码前已逐条核实）

| 需求 | 机制 | 实测依据（DSH 0.3.0-rc.3） |
|---|---|---|
| 左侧入口栏 | `ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({name,id,order,label}, C))` | `Slots.listSubTree(root:'sidebar.panellist')`：kind=list，注册项 `id`(必填)/`order`/`label` |
| 主面板 | `ctx.slots.inject('main', () => ctx.slots.register({name:'main',key}, C))` | `Slots.listSubTree(root:'main')`：kind=keyed，`key` 必填；`conversation` 已占用 |
| 设置页 | `settings.section`（list）/ `plugins.bundle.config`（keyed，按包名） | `Slots.listSubTree(root:'main')` 子树 |
| 面板数据通道 | `ctx.webServer.register({kind:'exact',path,handler})` + `fetch(...,{credentials:'same-origin'})` | `Service webServer.register`；`dsh-purge-community/lib/index.js:1684` 同型 |
| owner 校验 | `ctx.connection.admit(request)` → `peer.principal.kind==='owner'` | `Service connection.admit`；`dsh-purge-community/lib/owner-admission.js:2-36` |
| 指标折叠 | `ctx.sessionProjections.register({key,stateVersion,stateSchema,init,apply,wire})` | `Service sessionProjections.register`；`dsh-session-stats/src/projection.ts:107-207` |
| 持久化 | `ctx.storageDomain.open(defineDomain({name,version,tables,global}))` | `Service storageDomain.open`；`dsh-storage-domain/src/spec.ts:91-147` |
| 显式反馈 | 会话事件 `feedback/message-put`（`rating/category/note`） | `dsh-message-feedback/src/message-feedback-projection.ts:76-84` |
| 任务成功 | `turn/end.reason.kind`（`completed\|aborted\|blocked\|error\|max-tokens\|interrupted\|forked`） | `sessionProjections` 引用类型 `TurnEndReasonMap` |
| 工具质量 | `tool/result.message.isError` + `tool/result.error.{name,code,reason}` | `SessionEventMap['tool/result']` |
| 确认卡片 | `ctx.actionCards.register({action,details,verbs,openPhases,act})` | `Service actionCards.register`；`dsh-action-cards/src/types.ts:74-114` |
| 斜杠命令 | `ctx.commands.register({name,description,input,handler})` | `Service commands.register`；`CommandDefinition` |
| 提示词段 | `ctx.systemPrompt.section({name,order,text})` / `.context({name,order,text})` | `Service systemPrompt.section/context`；`PromptSection`/`PromptContext` |
| 记忆注入 | `agent.inject(message: UserMessage)`（不唤醒 driver） | `dsh-agent/src/runtime-types.ts:271` |
| 技能 | `ctx.skills.registerProvider(...)` / `ctx.skills.register(...)` | `Service skills.registerProvider/register` |
| 预设 | `ctx.agentPresets.register(definition)` | `Service agentPresets.register` |
| 配置持久化 | `ctx.configEditor.edit(entry, change)` | `Service configEditor.edit`；`references/configuration.md` |
| 设置 | `ctx.settings.update(ns, patch, expectedRevision)` | `Service settings.update` |
| 模型工具 | `ctx.tools.register(defineTool({name,description,parameters,output,execute}))` | `Service tools.register`；`dsh-tools/src/schema.ts:559` |
| 主题 token | `--dsw-alias-*` | `Theme.listTokens`（14 个 token） |

**关键约束（实测）**：`sessionProjections` 的 `apply(state,event)` 必须**纯同步**且对不关心的事件**返回同一引用**；`storageDomain` 的 `defineDomain` 在模块加载期校验名字/版本/global 非 null；`agent.inject` 只注入经验库条目，绝不注入原始日志。

---

## 1. 阶段划分

```
P0 机制核对  →  P1 骨架与清单  →  P2 构建链  →  P3 宿主核心（域/指标/信号/提案）
   →  P4 应用与效果闭环（apply/outcomes/confidence/memory）
   →  P5 治理与表面（guard/surface）  →  P6 客户端  →  P7 测试与自测  →  P8 安装与验收
```

### P0 — 机制核对（已完成）
- **任务**：读 `ARCHITECTURE.md`；加载 `dsh-doc`；`cordis_inspect` 实测 Service/Event/Slots/Theme；读 DSH 检出源码（`dsh-session-stats`、`dsh-storage-domain`、`dsh-message-feedback`、`dsh-action-cards`、`dsh-agent`、`dsh-tool-schedule`、`dsh-client-ui-schedule`）。
- **依赖**：无。
- **验收**：§0 表格每一行都有 `cordis_inspect` 或源码 `文件:行号` 依据；`Runtime.getVersion === 0.3.0-rc.3`。

### P1 — 骨架与清单
- **任务**：`package.json`（`dsh.bundle.patch` + `dsh.client` + `exports` + `files` + `engines.dsh` + `dependencies.zod`）、`cordis.patch.yml`（insert 行 + config）、`icon.svg`（原创，≤256 KiB）、`locale/{zh,en}.json`（`meta.title/description/detail`）、`docs/DETAIL.md`（≤1 MiB）。
- **依赖**：P0。
- **验收**：`package.json` 可被 `JSON.parse`；`engines.dsh` 接受 `0.3.0-rc.3`；`exports` 的每个目标文件存在；`locale/*.json` 含 `meta.title/description/detail`；`icon.svg` 是合法 SVG 且 < 256 KiB。

### P2 — 构建链
- **任务**：`scripts/build.mjs` —— 用 `node:module.stripTypeScriptTypes` 逐文件剥离类型，再用**模块注册表打包器**把 `src/host/index.ts` 打成单文件 `lib/index.js`（裸导入提升到顶部 ESM import），把 `src/client/index.ts` 打成 `lib/client.js`（`window.__ModuleLoader__.load({id,factory(require){...}})`，裸导入变 `require(...)`）。
- **依赖**：P1。
- **验收**：`node scripts/build.mjs` 产出两个文件；`node --check` 通过；`lib/index.js` 的 `apply/Config/inject/name` 均可导入；打包器对「重复顶层绑定」报错。

> **为什么必须打包**：DSH 的 `install_bundle` 把插件链接进 profile 的 `node_modules`，而 Node 的类型剥离**明确不支持 `node_modules` 下的 `.ts`**（实测报错 `Stripping types is currently unsupported for files under node_modules`）。因此运行时产物 `lib/*.js` 必须是纯 JS。

### P3 — 宿主核心
- **任务**：
  - `ledger/domain.ts`：`defineDomain({name:'Evolve',version:2,tables:{candidates,changes,journal,outcomes,posteriors,experiences,fewshots,strategies,pitfalls,preferences,projectContext,signals},global:policy})`
  - `ledger/store.ts`：表 CRUD + journal 追加 + 预算消费
  - `metrics/definitions.ts`：S1–S7 + SI 权重 + `computeSi`
  - `metrics/projection.ts`：`selfIterateMetrics` 纯折叠单元
  - `metrics/aggregator.ts`：窗口聚合 + `taskClass` 分类
  - `signals/taxonomy.ts` / `signals/collector.ts`：T1/T2/T3 分层
  - `proposal/{changeset,designer,diff,generator}.ts`：假设 → 变更集
  - `config.ts`：schemastery `Config` + 默认值 + `resolveConfig`
- **依赖**：P2。
- **验收**：给定事件序列，`apply` 折叠出正确 counts；`computeSi` 加权正确；`changeSetHash` 稳定；非法 op 被拒。

### P4 — 应用与效果闭环
- **任务**：
  - `apply/targets/*.ts`（12 个 target 适配器：prompt/tool/preset/config/settings/skill/fewshot/strategy/pitfall/preference/projectContext/experience）
  - `apply/applier.ts`（执行 + journal + **outcome 登记**）、`apply/rollback.ts`
  - `outcomes/{significance,measuring,observer}.ts`（Beta-Binomial + 对照窗口 + 可比性 + 混淆/过期）
  - `confidence/{posteriors,gating}.ts`（后验更新 + auto 资格 + 衰减 + 降级）
  - `memory/{experiences,distiller,injector}.ts`（CRUD + 检索 + 蒸馏 + `agent.inject`）
- **依赖**：P3。
- **验收**：三层各 target 的 read/write/rollback 往返；`OutcomeObservation` 状态机 `registered→measuring→measured|expired|confounded`；后验升降与 auto 解锁/降级；经验蒸馏与检索排序。

### P5 — 治理与表面
- **任务**：`guard/{policy,approval}.ts`（模式/预算/黑白名单/冷却/层门槛/卡片确认）；`surface/{admission,routes,tools,commands,prompt}.ts`（owner 校验、HTTP 路由、只读/提议工具、`/iterate`、提示词段与记忆上下文）；`insight/index.ts`（SI 曲线/指标/回路状态）。
- **依赖**：P4。
- **验收**：非 owner 403；未知 op 400；owner 200；`self_iterate_apply` 工具**不存在**；记忆层默认拒 auto。

### P6 — 客户端
- **任务**：`src/client/{index,sidebar-entry,panel,api,locale}.ts(x)` + `components/{SmartnessCurve,MetricDashboard,LoopStatus,ConfidenceMatrix,ExperienceLibrary,ChangeLedger,ModeSwitch,DiffView}.tsx`。
- **依赖**：P5（路由契约）。
- **验收**：`sidebar.panellist` 出现 `Evolve`（order 20）；`main` 出现 `key:'Evolve'`；面板渲染 SI 曲线/指标/置信度/经验/日志；可见文本走 `ctx.locale.bind`；样式只用 `--dsw-alias-*`。

### P7 — 测试与自测
- **任务**：`test/*.spec.ts`（metrics/projection/signals/changeset/applier/rollback/outcomes/significance/posteriors/gating/memory/policy/routes/integration）。
- **依赖**：P3–P6。
- **验收**：`node --test test/*.spec.ts` 全绿；覆盖 §4.1 矩阵与 §4.2 边界用例。

### P8 — 安装与验收
- **任务**：`plugin_manager install_bundle`（绝对目录）→ 确认 Plugins 行 → 新会话验证侧栏/面板/路由 → 按 §4.3 人工验收步骤走查。
- **依赖**：P7。
- **验收**：`application: applied`；`cordis_inspect` 确认槽位占用；面板 HTTP 200（owner）。

---

## 2. 模块 → 文件映射（实现顺序）

| # | 文件 | 职责 | 依赖 |
|---|---|---|---|
| 1 | `src/host/config.ts` | `Config` schema + 默认值 | schemastery |
| 2 | `src/host/ledger/domain.ts` | domain 声明 + zod 记录 schema | zod, storage-domain |
| 3 | `src/host/ledger/store.ts` | 表 CRUD / journal / 预算 | domain |
| 4 | `src/host/metrics/definitions.ts` | S1–S7 / SI | — |
| 5 | `src/host/metrics/projection.ts` | 纯折叠单元 | zod |
| 6 | `src/host/metrics/aggregator.ts` | 窗口聚合 / taskClass | definitions |
| 7 | `src/host/signals/taxonomy.ts` | 信号/假设枚举 | zod |
| 8 | `src/host/signals/collector.ts` | T1/T2/T3 采集 | taxonomy, definitions |
| 9 | `src/host/proposal/changeset.ts` | ChangeSet 类型/校验/hash | zod |
| 10 | `src/host/proposal/designer.ts` | 假设 → ChangeSet | changeset, taxonomy |
| 11 | `src/host/proposal/diff.ts` | 人读 diff | — |
| 12 | `src/host/proposal/generator.ts` | 信号 → 假设 | taxonomy, definitions |
| 13 | `src/host/apply/targets/*.ts` | 三层写入适配 | 各自机制 |
| 14 | `src/host/apply/applier.ts` | 执行 + journal + outcome 登记 | store, guard, targets |
| 15 | `src/host/apply/rollback.ts` | 按 journal 写回 | store, targets |
| 16 | `src/host/outcomes/significance.ts` | Beta-Binomial + CI | — |
| 17 | `src/host/outcomes/measuring.ts` | 对照窗口 + 可比性 | significance, definitions |
| 18 | `src/host/outcomes/observer.ts` | 登记/推进观测窗口 | store, measuring |
| 19 | `src/host/confidence/posteriors.ts` | 后验更新 + 衰减 | store, significance |
| 20 | `src/host/confidence/gating.ts` | auto 解锁/降级 | posteriors, policy |
| 21 | `src/host/memory/experiences.ts` | 经验 CRUD + 检索 | store |
| 22 | `src/host/memory/distiller.ts` | outcome → 经验 | experiences |
| 23 | `src/host/memory/injector.ts` | `agent.inject` | experiences |
| 24 | `src/host/guard/policy.ts` | 模式/预算/黑白名单/冷却 | config |
| 25 | `src/host/guard/approval.ts` | action card 确认 | actionCards |
| 26 | `src/host/surface/admission.ts` | owner 校验 | connection |
| 27 | `src/host/surface/routes.ts` | HTTP 路由 | admission, store, insight |
| 28 | `src/host/surface/tools.ts` | 只读/提议工具 | tools |
| 29 | `src/host/surface/commands.ts` | `/iterate` | commands |
| 30 | `src/host/surface/prompt.ts` | 提示词段 + 记忆上下文 | systemPrompt |
| 31 | `src/host/insight/index.ts` | SI 曲线/指标/回路状态 | aggregator, store |
| 32 | `src/host/index.ts` | `apply(ctx, config)` 编排 | 全部 |

---

## 3. 数据流（实现必须遵守）

```
会话事件 → selfIterateMetrics 投影（纯折叠）
        → aggregator 窗口（taskClass）
        → signals 采集（T1 显式 / T2 结果 / T3 代理仅排序）
        → proposal 假设（含 expected + falsifier）
        → designer ChangeSet（三层之一）
        → guard 评估（模式/预算/黑白名单/冷却/层门槛）
        → applier 执行 + journal + outcome 登记
        → outcomes 对照窗口度量（±X% / 显著性 / 混淆 / 过期）
        → posteriors 后验更新（Beta + Welford）
        → gating auto 资格升降 / 回退
        → distiller 经验蒸馏 → injector agent.inject（后续会话）
```

**不变量**：信号/指标只读日志；候选/改动/日志/后验/经验只写自己的 domain；客户端只读 HTTP；模型只能触发不能应用；outcome 观测自动推进。

---

## 4. 验收标准（汇总）

1. **可安装**：`install_bundle` 返回 `applied`；Plugins 出现 `dsh-evolve` 行，标题/描述/图标正确。
2. **可运行**：新会话左侧栏出现 `Evolve`；点击进入面板；面板显示 SI 曲线（初始平坦）、S1–S7 仪表盘、置信度矩阵（先验 0.5）。
3. **闭环可验证**：制造失败 → 出现候选 → dry-run → 采纳 → 目标实际改变 → 继续会话 → 立即度量 → `outcomes` 出现 `result`（±X%）→ 置信度格子更新。
4. **安全边界**：非 owner 请求 403；`self_iterate_apply` 不存在；记忆层默认不 auto；`forbiddenTargets` 在 auto 下也生效；预算不可透支。
5. **可回滚**：单条回滚写回 `before` 并追加 journal；经验可 `forget`。
6. **测试**：`node --test test/*.spec.ts` 全绿。

---

## 5. 风险与缓解（沿用 ARCHITECTURE §2.1）

| 风险 | 缓解（实现落点） |
|---|---|
| 度量噪声 | Beta-Binomial + `minSamples` + 可比性过滤（`outcomes/*`） |
| 归因混淆 | `confoundedBy` 标记 → 弱证据或不更新（`outcomes/measuring.ts`） |
| Goodhart | T1 一等信号；T3 仅排序（`signals/collector.ts`） |
| 经验膨胀 | `maxExperiences` + 低后验归档（`memory/experiences.ts`） |
| 记忆污染 | 记忆层默认不 auto + 用户可删（`guard/policy.ts`） |
| 技能冲突 | 同名检查 → `<name>-auto-<n>`（`apply/targets/skill.ts`） |
| 注入污染 | 只注入经验库条目（`memory/injector.ts`） |
| 后验过时 | 半衰期衰减（`confidence/posteriors.ts`） |
| 探索不足 | `explorationRate`（`guard/policy.ts`） |
| 回滚级联 | 单条回滚 + SI 阈值二次确认（`apply/rollback.ts`） |
| 可比性失效 | 只比较同一 `taskClass`（`metrics/aggregator.ts`） |
| 观测窗口无数据 | `expired` / `no-data`（`outcomes/observer.ts`） |
