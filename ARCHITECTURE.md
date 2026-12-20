# 🏛️ DSH 智能体自我学习系统 — 架构蓝图与治理计划（v2）

> **版本**：v2（取代 v1「带治理闸门的建议系统」；v1 保留于 `ARCHITECTURE.v1-suggestion-loop.md`）
> **目标运行时**：DeepSeek Harness **0.3.0-rc.3**（`cordis_inspect` → `Runtime.getVersion` 实测）
> **依据**：`dsh-doc` 技能参考 + DSH 检出源码/已装插件实测（`dsh-session`、`dsh-session-projection`、`dsh-storage-domain`、`dsh-message-feedback`、`dsh-goal`、`dsh-action-cards`、`dsh-commands`、`dsh-skill`、`dsh-skill-filesystem`、`dsh-agent-preset-registry`、`dsh-agent`、`dsh-purge-community`）
> **交付形态**：只出蓝图，不执行生产代码（Zero Code Execution）

---

## 0. v1 → v2：结构性升级对照

v1 被判定为「带治理闸门的建议系统」，因为它缺了**度量闭环**：journal 只记 before/after 的**值**，不记 before/after 的**效果**。v2 正面补上这一环。

| 维度 | v1（建议系统） | v2（学习系统） |
|---|---|---|
| **闭环** | 信号 → 候选 → 应用 → 记录**值** | 信号 → 假设 → 改动 → 应用 → **度量效果** → 更新置信度 → 调整策略 |
| **信号** | 失败率/重试率/负反馈率（全是代理指标） | **T1 显式反馈为一等信号**；T2 结果信号；T3 代理信号**仅用于排序** |
| **改动面** | 仅配置层 | **配置层 + 能力层 + 记忆层** 三层 |
| **自动化** | 默认 confirm，auto 靠人工升级 | **auto 由实测效果建立的置信度解锁**，置信度可升降、可回退 |
| **累积** | 无跨会话累积 | **三层经验库**，跨会话检索注入 |
| **可验证** | 「是否应用了改动」 | **「改动之后有没有变好」**，每个 SI 变化可追溯到 outcome |
| **聪明度** | 不可见 | **侧栏「聪明度曲线」**，可点开归因 |

**一句话**：v1 让 agent「建议怎么改」，v2 让 agent「改完知道自己有没有变好，并据此决定下次怎么改」。

---

## 1. 🎓 概念大师课

### 1.1 核心命题：什么叫「越来越聪明」

「越来越聪明」不是一句口号，它必须满足三个可检验条件：

1. **可度量**：存在一组从会话日志纯折叠出来的指标，其加权和（聪明度指数 SI）单调上升。
2. **可累积**：一次会话学到的东西，在后续会话仍然生效（跨会话持久）。
3. **可归因**：SI 的每一次变化都能追溯到某个 `(改动类型 × 目标)` 的效果观测。

**反命题（什么不算聪明）**：
- ❌ 只是「用户更少手动改配置」——那是方便，不是聪明。
- ❌ 只是「agent 更话多/更热情」——那是风格，不是能力。
- ❌ 只是「指标数字变好看」——那是 Goodhart，不是智能。

### 1.2 聪明的可操作定义（7 个指标 + 聪明度指数）

全部指标从**会话日志**纯折叠（`ctx.sessionProjections`），零额外采集。

| # | 指标 | 定义 | 日志来源（实测事件类型） |
|---|---|---|---|
| **S1** | 任务成功率 TSR | `turn/end.reason.kind === 'completed'` 的轮次 / 总轮次 | `turn/end`（`TurnEndReasonMap`：`completed` \| `aborted` \| `blocked` \| `error` \| `max-tokens` \| `interrupted` \| `forked`） |
| **S2** | 一次通过率 FPR | 用户消息后**第一轮**即 `completed` 且无 `tool/result.isError` 的比例 | `user/message` + `turn/end` + `tool/result` |
| **S3** | 工具使用质量 TUQ | `tool/result.message.isError === false` 的工具调用 / 总调用 | `tool/call` + `tool/result`（`error?: {name, code, reason?}`） |
| **S4** | 错误复发率 ERR | 同一 `(工具 × error.code)` 在窗口内重复出现的比例 | `tool/result.error` |
| **S5** | 用户纠正密度 CD | `assistant/message` 后紧跟的、被判定为纠正的 `user/message` 占比 | `assistant/message` + `user/message` |
| **S6** | 显式反馈净正率 EFN | `feedback/message-put` 中 `rating === 'positive'` / 总反馈 | `feedback/message-put`（`rating`, `category`, `note`） |
| **S7** | 单位成果成本 CPO | 每个成功轮次消耗的 token 数（越低越好） | `assistant/message.usage`（`TokenUsage`） |

**聪明度指数（Smartness Index, SI）**

```
SI = w1·S1 + w2·S2 + w3·S3 + w4·(1−S4) + w5·(1−S5) + w6·S6 + w7·(1−S7_norm)
```

默认权重（用户可在面板调整，存 `policy.siWeights`）：

| 指标 | 默认权重 | 理由 |
|---|---|---|
| S1 TSR | 0.30 | 最核心：任务成了没有 |
| S2 FPR | 0.20 | 一次做对，少返工 |
| S3 TUQ | 0.15 | 工具是 agent 的手 |
| S4 ERR | 0.15 | 不重复踩同一个坑 |
| S5 CD | 0.10 | 用户少纠正 |
| S6 EFN | 0.10 | 用户显式认可 |
| S7 CPO | 0.10 | 效率 |

**SI 的三个性质**：
- **可累积**：SI 按时间窗计算，窗口序列构成曲线。
- **可比较**：同一 `taskClass`（任务类别）的 SI 才有可比性（见 §3.5 可比性）。
- **可归因**：每个 SI 变化点链接到产生它的 `outcome` 记录。

### 1.3 学习回路（七阶段闭环）

```
 ┌──────────────────────────────────────────────────────────────────┐
 │                                                                  │
 ▼                                                                  │
[1] 信号采集  →  [2] 假设生成  →  [3] 改动设计  →  [4] 应用          │
     │                                                    │         │
     │                                                    ▼         │
     │                                          [5] 效果度量         │
     │                                                    │         │
     │                                                    ▼         │
     │                                          [6] 后验更新         │
     │                                                    │         │
     └──────────────  [7] 策略调整  ◀─────────────────────┘         │
                                                                    │
                              （回到 [1]，形成闭环）─────────────────┘
```

| 阶段 | 输入 | 输出 | 关键约束 |
|---|---|---|---|
| **[1] 信号采集** | 会话日志事件 | 三层信号（T1/T2/T3） | T1 是一等信号；T3 仅排序 |
| **[2] 假设生成** | 信号 + 经验库 | `Hypothesis`（可检验） | 必须有预期效果 + 反例条件 |
| **[3] 改动设计** | 假设 | `ChangeSet`（三层之一） | 确定性映射，不自由发挥 |
| **[4] 应用** | ChangeSet + 策略 | 写入 + journal + **outcome 登记** | owner-only；模型不可应用 |
| **[5] 效果度量** | outcome 观测窗口 | `OutcomeResult`（±X%） | 对照窗口 + 可比性 + 归因隔离 |
| **[6] 后验更新** | OutcomeResult | `ConfidencePosterior` 更新 | 贝叶斯；混淆观测不更新 |
| **[7] 策略调整** | 后验 | policy 更新（auto 资格/探索率） | 置信度可升降可回退 |

**闭环的判定标准**：一个改动从「应用」到「后验更新」的路径必须**自动完成**，不需要人工介入。人工只介入「是否应用」（confirm 模式）和「是否保留」（回滚）。

### 1.4 三层学习

| 层 | 学什么 | 学习信号 | 写入机制 | 注入/生效机制 | 可回滚性 | auto 门槛 |
|---|---|---|---|---|---|---|
| **① 配置层** | agent **怎么被配置** | T1 + T2 | `systemPrompt.section()` / `tools.register()` / `configEditor` / `settings` / `agentPresets` | 下一次请求 / 新会话 | **高**（值覆盖，全量快照） | **低**（`mean ≥ 0.6`） |
| **② 能力层** | agent **会什么** | T2 + T1（尤其 `category`） | `<dshHome>/skills/` 文件 + domain 表 | 下一次 catalog / 下一次请求 | **中**（技能需备份） | **中**（`n ≥ 8`, `mean ≥ 0.65`） |
| **③ 记忆层** | agent **记得什么** | T1（尤其 `note` 文本）+ 用户纠正 | domain 表 | `agent.inject()` / `systemPrompt.context()` | **高**（表记录） | **高**（默认**不允许 auto**） |

**三层的能力清单**

**① 配置层**
- 提示词段落（`systemPrompt.section()`）
- 工具描述（`tools.register()` 覆盖）
- Agent 预设（bundle patch）
- 插件配置（`configEditor.edit()`）
- 设置（`settings.update()`）

**② 能力层**
- **技能沉淀**：从成功/失败模式蒸馏出 `<dshHome>/skills/<name>/SKILL.md`
- **few-shot 范例库**：domain `fewshots` 表 + `systemPrompt.section()` 渲染
- **工具使用策略**：domain `strategies` 表 —— 「什么任务用什么工具」
- **失败规避模式**：domain `pitfalls` 表 —— 「已知陷阱清单」

**③ 记忆层**
- **用户偏好**：domain `preferences` 表 —— 语气、格式、默认约定
- **项目上下文**：domain `projectContext` 表 —— 技术栈、约定、禁忌
- **历史经验**：domain `experiences` 表 —— 按相关性检索注入

### 1.5 先例与工程尊严

| 先例 | 复用其什么 |
|---|---|
| `dsh-session-projection` | `wire.view` + `viewSchema` + `stateVersion` + `wire.summary:false` 完整契约；`apply` 纯同步、同引用零开销 |
| `dsh-storage-domain` | `defineDomain({name,version,tables,global})` + `domainTable(zod)` + 单写链 + `domain/changed` |
| `dsh-message-feedback` | 显式反馈作为规范日志事件 `feedback/message-put` + host-only 投影 |
| `dsh-goal` | 目标生命周期 `GoalPhase: active\|paused\|blocked\|complete` 作为任务成功的一等信号 |
| `dsh-action-cards` | `action-card` 块 + 用户点击才执行的人机确认闸门 |
| `dsh-creation-recommendations` | 「卡片确认 + 后台执行 + 回执投影 + 撤销」四件套 |
| `dsh-skill-filesystem` | `<dshHome>/skills`（rank 400）+ `watch:true` 的文件技能提供器 |
| `dsh-agent` | `agent.inject(message: UserMessage)` —— *"Queue model-facing context for the next pre-step without waking the driver."* |
| `dsh-purge-community` | 第三方插件的 HTTP 路由 + owner 校验范式 |

### 1.6 为什么这样设计就能让智能体越来越聪明（论证链）

```
(1) 聪明可度量
    SI = 7 个可从日志纯折叠的指标 → 存在客观的「变好」定义
        │
        ▼
(2) 学习闭环闭合
    每个改动登记 outcome 观测 → 对照窗口度量 → 写回 ±X% → 更新后验
    → 改动不再是「一次性动作」，而是「可检验假设」
        │
        ▼
(3) 置信度累积
    每个 (changeType × target) 的后验随观测累积
    → auto 资格由实测效果决定，不是人工拍脑袋
    → 解决了 v1「默认 confirm 不是真自动」
        │
        ▼
(4) 经验跨会话累积
    三层经验库 + agent.inject() 注入
    → 一次会话学到的东西在后续会话生效
    → 解决了「每次会话从零开始」
        │
        ▼
(5) 能力层可成长
    技能沉淀 + few-shot + 工具策略 + 失败规避
    → agent「会什么」在累积，不只是「配置是什么」
        │
        ▼
(6) 记忆层可个性化
    用户偏好 + 项目上下文 + 历史经验
    → agent 越来越贴合用户习惯
        │
        ▼
(7) 安全边界保留
    owner-only 应用 + 审计 + 回滚 + 预算 + 模型不可应用
    → 学习不会失控
        │
        ▼
(8) 反脆弱
    负收益 → 后验下降 → auto 撤销 → 该类改动停止自动
    SI 显著下降 → 自动回滚 + 惩罚后验
    样本不足 → 保持先验 → 不解锁 auto
        │
        ▼
    ★ 结论：agent 的表现（S1–S7）随使用单调改善，
      且改善可度量、可累积、可归因、可回滚。
```

**关键洞察**：v1 的改动是「开环」的——应用了就完了，不知道有没有用。v2 的改动是「闭环」的——应用后必然被度量，度量结果必然更新置信度，置信度必然影响下一次决策。**这个闭环就是「越来越聪明」的机制本身。**

---

## 2. 🔍 外科手术式批判与红队

### 2.1 新设计的失败向量

| # | 失败向量 | 风险 | 缓解 |
|---|---|---|---|
| **R1** | **度量噪声** | 样本量小，SI 波动大，误判 | 贝叶斯后验（Beta-Binomial）+ 最小样本门槛 `minSamples` + 可比性过滤 |
| **R2** | **归因混淆** | 窗口内多个改动同时生效，无法归因 | `confounded: true` 标记 → 降级为弱证据（`alpha += 0.25, beta += 0.25`）或不更新 |
| **R3** | **Goodhart 定律** | agent 学会「让指标好看」而非「真正变好」 | T1 显式反馈是一等信号；T3 代理信号**只用于排序**；定期用 T1 校准 T2 |
| **R4** | **经验库膨胀** | 经验条目无限增长，检索变慢 | 低后验条目自动归档；检索按后验排序；`maxExperiences` 上限 |
| **R5** | **记忆污染** | 错误偏好被固化 | 记忆层默认**不允许 auto**；用户可查看所有条目并删除；每条记忆带来源 |
| **R6** | **技能文件冲突** | 同名技能覆盖用户手写技能 | 写入前检查同名；冲突则生成 `<name>-auto-<n>` 或提示用户 |
| **R7** | **注入污染** | 原始日志被直接注入 | `agent.inject()` 只注入经验库中**经过验证**的条目，绝不注入原始日志 |
| **R8** | **后验过时** | 旧置信度误导新决策 | 衰减机制：长时间无观测 → 后验向先验收缩 |
| **R9** | **探索不足** | 只利用高置信度改动，错过更好的 | `epsilon-greedy` / Thompson sampling 保证探索比例 |
| **R10** | **回滚级联** | 自动回滚引发连锁反应 | 回滚只影响单条；自动回滚需二次确认（SI 下降超阈值除外） |
| **R11** | **可比性失效** | 拿不同任务的 SI 比较 | 只比较同一 `taskClass` 的轮次 |
| **R12** | **观测窗口无数据** | 改动后用户不用了 | `expired` 状态；不更新后验；标记 `no-data` |

### 2.2 回归爆炸半径

- **系统提示词**：`systemPrompt.section()` 注册顺序影响拼接 → 显式 `order`，仅 `enabled` 时注册。
- **工具注册表**：同名冲突 → 覆盖类用 `tools.restrict()` 或改描述，不重复注册。
- **Agent 预设**：覆盖 shipped 预设会**整体替换** `config` → 只 `insert` 新预设行。
- **会话日志**：不得追加新 `type` 事件 → 本插件**不写会话事件**；需要模型可见时用 `systemPrompt.section()` 或 `agent.inject()`。
- **客户端槽位**：复用已占用 id 会替换 occupant → 用全新 id `self-iterate`。
- **技能目录**：写入 `<dshHome>/skills/` 会影响**所有会话** → 必须可回滚 + 同名检查。

### 2.3 反范围蔓延过滤

❌ 自动改代码仓库 · ❌ 自动装第三方 bundle · ❌ 跨会话共享候选 · ❌ 模型自主应用 · ❌ 自建端口 · ❌ 自建数据库 · ❌ 修改 shipped 包 · ❌ 把原始日志注入模型

### 2.4 安全与运行边界

| 边界 | 机制 |
|---|---|
| **权限** | HTTP 路由全部过 `ctx.connection.admit()`，要求 `principal.kind === 'owner'`，否则 403 |
| **写入** | 只读会话拒绝一切写（复用 `actionCards` 的 `writes` 检查语义） |
| **确认** | `confirm` 模式必须用户点击「采纳」 |
| **auto 解锁** | 由置信度后验决定，不由人工拍脑袋 |
| **漂移** | `maxChangesPerWindow` + `cooldownMs` + `forbiddenTargets` |
| **审计** | 每次应用/回滚/后验更新都写 journal |
| **回滚** | 单条回滚；按 `appliedAt` 逆序回滚到时间点 |
| **记忆** | 记忆层默认不允许 auto；用户可查看全部条目并删除 |

---

## 3. 🗺️ 实现计划蓝图

### 3.1 模块划分

```
┌─────────────────────────── Host (Node) ───────────────────────────┐
│                                                                   │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────────────┐     │
│  │ signals/    │─▶│ hypotheses/ │─▶│ changes/             │     │
│  │ T1/T2/T3    │  │ 假设生成     │  │ ChangeSet 三层设计   │     │
│  └─────────────┘  └──────────────┘  └──────────┬───────────┘     │
│        ▲                                        │                 │
│        │ session/event                          ▼                 │
│  ┌─────────────┐                      ┌──────────────────┐       │
│  │ ctx.session │                      │ apply/           │       │
│  │ Projections │                      │ applier + rollback│      │
│  └─────────────┘                      └────────┬─────────┘       │
│        ▲                                        │                 │
│        │                              ┌─────────▼──────────┐     │
│  ┌─────────────┐                      │ outcomes/          │     │
│  │ metrics/    │◀─────────────────────│ 对照窗口 + 显著性   │     │
│  │ SI 折叠     │                      └─────────┬──────────┘     │
│  └──────┬──────┘                                │                 │
│         │                                       ▼                 │
│  ┌──────────────┐                    ┌──────────────────────┐     │
│  │ confidence/  │◀───────────────────│ posteriors 更新      │     │
│  │ 贝叶斯后验   │                    └──────────────────────┘     │
│  └──────┬───────┘                                                 │
│         │                                                         │
│         ▼                                                         │
│  ┌──────────────────────────────────────────────────────────┐     │
│  │ memory/  experiences · fewshots · strategies · pitfalls  │     │
│  │        preferences · projectContext                      │     │
│  └──────────────────────┬───────────────────────────────────┘     │
│                         ▼                                         │
│  ┌──────────────────────────────────────────────────────────┐     │
│  │ surface/  routes · tools · commands · prompt · inject    │     │
│  └──────────────────────────────────────────────────────────┘     │
└─────────────────────────┬─────────────────────────────────────────┘
                          │ HTTP (owner-admitted)
┌─────────────────────────┼─────────────────────────────────────────┐
│  ┌──────────────────────▼───────────────────────┐                 │
│  │ Client (Browser)                             │                 │
│  │  sidebar-entry ──▶ panel ──▶ components      │                 │
│  │  (sidebar.panellist)  (main)   SI 曲线/指标/  │                 │
│  │                            置信度/经验/日志   │                 │
│  └──────────────────────────────────────────────┘                 │
└───────────────────────────────────────────────────────────────────┘
```

**Host 模块职责**

| 模块 | 职责 | 依赖 |
|---|---|---|
| `metrics/definitions.ts` | S1–S7 指标定义 + SI 权重 | — |
| `metrics/projection.ts` | `selfIterateMetrics` 投影单元（纯折叠） | `ctx.sessionProjections` |
| `metrics/aggregator.ts` | 窗口聚合 + `taskClass` 分类 | 投影 handle |
| `signals/collector.ts` | T1/T2/T3 三层信号采集 | 投影 handle |
| `signals/taxonomy.ts` | 信号与假设枚举 + zod | zod |
| `hypotheses/generator.ts` | 信号 → `Hypothesis`（含预期效果 + 反例） | signals |
| `hypotheses/llm-generator.ts` | 可选 LLM 归纳（受预算约束） | `ctx.llm`（可选） |
| `changes/changeset.ts` | `ChangeSet` 类型/校验/`changeSetHash` | zod |
| `changes/designer.ts` | 假设 → 三层 ChangeSet | taxonomy |
| `changes/diff.ts` | 人读 diff | — |
| `apply/applier.ts` | 执行 + journal + **outcome 登记** | guard + targets |
| `apply/rollback.ts` | 按 journal 写回 before；drift 检测 | domain |
| `apply/targets/{prompt,tool,preset,config,settings,skill,fewshot,strategy,pitfall,preference,projectContext,experience}.ts` | 三层写入适配 | 各自机制 |
| `outcomes/observer.ts` | 登记/推进 outcome 观测窗口 | domain |
| `outcomes/measuring.ts` | 对照窗口 + 可比性 + 显著性 | metrics |
| `outcomes/significance.ts` | Beta-Binomial 后验 + CI | — |
| `confidence/posteriors.ts` | 后验更新 + auto 资格 + 衰减 | domain |
| `confidence/gating.ts` | auto 解锁/降级/回退规则 | posteriors |
| `memory/experiences.ts` | 三层经验库 CRUD + 检索 | domain |
| `memory/distiller.ts` | 从 outcome 蒸馏经验条目 | outcomes |
| `memory/injector.ts` | 按相关性注入 `agent.inject()` | `ctx.agents` |
| `guard/policy.ts` | 模式/预算/黑白名单/冷却/SI 权重 | domain global |
| `guard/approval.ts` | action card 确认 | `ctx.actionCards` |
| `ledger/domain.ts` | `defineDomain('self-iterate', 2)` | `ctx.storageDomain` |
| `ledger/store.ts` | 表 CRUD + journal + 预算 | domain |
| `surface/routes.ts` | HTTP 路由 | `ctx.webServer` |
| `surface/admission.ts` | owner 校验 | `ctx.connection` |
| `surface/tools.ts` | 模型工具（只读/提议） | `ctx.tools` |
| `surface/commands.ts` | `/iterate` | `ctx.commands` |
| `surface/prompt.ts` | 提示词段 + 记忆注入 | `ctx.systemPrompt` |

**Client 模块职责**

| 模块 | 职责 |
|---|---|
| `sidebar-entry.tsx` | 注册 `sidebar.panellist` 图标（id `self-iterate`） |
| `panel.tsx` | 注册 `main` 面板（key `self-iterate`） |
| `components/SmartnessCurve.tsx` | **聪明度曲线**（SI 随时间 + 改动标注 + 归因链接） |
| `components/MetricDashboard.tsx` | S1–S7 指标仪表盘 |
| `components/LoopStatus.tsx` | 学习回路状态（阶段/待观测/待审阅） |
| `components/ConfidenceMatrix.tsx` | 置信度矩阵（热力图 + auto 资格） |
| `components/ExperienceLibrary.tsx` | 三层经验库浏览/搜索/删除 |
| `components/ChangeLedger.tsx` | 改动日志（含效果 ±X% + 回滚） |
| `components/ModeSwitch.tsx` | 模式切换 + 预算 |
| `components/DiffView.tsx` | before/after diff |
| `api.ts` / `locale.ts` | HTTP 封装 / 本地化 |

### 3.2 数据流

```
[会话日志事件]
  turn/start · turn/end(reason) · step/start|end · user/message · assistant/message(usage)
  tool/call · tool/result(isError, error) · feedback/message-put(rating,category,note)
  command/run|done · goal/change · llm/retry · agent-preset/selected · plan/mode
        │
        ▼  ctx.sessionProjections.register({ key:'selfIterateMetrics', apply })
[指标投影]  { windows: { [sessionId]: { turns, completed, firstPass, toolCalls, toolErrors,
                                        corrections, feedbackPos, feedbackNeg, tokens } } }
        │
        ▼  aggregator.window(taskClass)
[指标窗口]  MetricWindow { sessionId, taskClass, startSeq, endSeq, S1..S7, SI }
        │
        ├────────────────────────────────────────────────┐
        ▼                                                ▼
[信号采集] T1 显式 / T2 结果 / T3 代理          [SI 曲线] 时间序列
        │                                                │
        ▼                                                │
Hypothesis { id, kind, target, expectedDelta, evidence[], falsifier }
        │                                                │
        ▼  designer.toChangeSet(hypothesis, layer)       │
ChangeSet { id, hypothesisId, layer, ops[], changeSetHash, dryRunResult }
        │                                                │
        ▼  guard.evaluate(changeSet, policy, posterior)  │
   ┌────┴─────┐                                          │
   ▼          ▼ 通过                                     │
rejected   awaiting_review ──用户采纳 / auto 解锁──▶ applying
                                                     │
                                                     ▼
                                              applier.apply(ops)
                                                     │
                                       ┌─────────────────┴─────────────────┐
                                       ▼                                   ▼
                                 [applied]                            [failed]
                                       │
                                       ▼
                        outcomes.register(changeId, baselineWindow, treatmentWindow)
                                       │
                                       ▼  （后续窗口填满）
                        outcomes.measure() → OutcomeResult { delta, deltaPct, significance }
                                       │
                                       ▼
                        posteriors.update(changeType, targetId, result)
                                       │
                                       ▼
                        confidence.gating() → autoEligible 升降 / 回退
                                       │
                                       ▼
                        memory.distiller() → Experience 条目（若值得沉淀）
                                       │
                                       ▼
                        memory.injector() → agent.inject() 注入后续会话
                                       │
                                       └──────────────────────────────────▶ [SI 曲线]
```

**关键数据流约束**

- 信号/指标**只读日志**，不写日志。
- 候选/改动/日志/后验/经验**只写自己的 domain**，不写会话日志。
- 客户端**只读 HTTP**，不直接触碰 Host 服务。
- 模型**只能通过工具/命令触发**，不能自己应用。
- **outcome 观测必须自动推进**，不依赖人工。

### 3.3 生命周期与状态机

#### 3.3.1 插件生命周期

```
apply(ctx, config)
  ├─ ctx.effect(() => storageDomain.open(SELF_ITERATE_DOMAIN), "ledger domain")
  ├─ ctx.effect(() => sessionProjections.register(METRICS_UNIT), "metrics projection")
  ├─ ctx.effect(() => systemPrompt.section(PROMPT_SECTION), "prompt section")     [enabled]
  ├─ ctx.effect(() => systemPrompt.context(MEMORY_CONTEXT), "memory context")     [enabled]
  ├─ ctx.effect(() => tools.register(SELF_ITERATE_TOOL), "agent tool")            [enabled]
  ├─ ctx.effect(() => commands.register(ITERATE_COMMAND), "slash command")        [enabled]
  ├─ ctx.effect(() => webServer.register(ROUTE), "panel route")
  ├─ ctx.effect(() => actionCards.register(ITERATION_CARD_KIND), "card kind")     [enabled]
  ├─ ctx.effect(() => agents.on('agent/created', ...), "per-agent injector")      [enabled]
  └─ ctx.effect(() => skills.registerProvider(...), "skill provider")             [enabled]
```

#### 3.3.2 学习回路状态机

```
IDLE
 │  信号超阈值 / 用户触发
 ▼
COLLECTING ── 无新信号 ──▶ IDLE
 │
 ▼  生成假设
HYPOTHESIZING ── 无可检验假设 ──▶ IDLE
 │
 ▼  设计改动
DESIGNING ── 设计失败 ──▶ IDLE
 │
 ▼
AWAITING_DECISION
 │
 ├─ mode=off ──────────────▶ IDLE
 ├─ mode=dry-run ──────────▶ DRY_RAN ──▶ IDLE
 ├─ mode=confirm ──────────▶ 用户采纳 ──▶ APPLYING
 │                        └─ 用户拒绝 ──▶ REJECTED ──▶ IDLE
 └─ mode=auto + 置信度达标 ─▶ APPLYING
 │
 ▼
APPLYING ── 失败 ──▶ FAILED ──▶ IDLE
 │
 ▼  成功
OBSERVING ── 窗口未满 ──▶ OBSERVING
 │
 ▼  窗口满
MEASURING ── 数据不足 ──▶ EXPIRED ──▶ IDLE
 │                        └─ 混淆 ──▶ CONFOUNDED ──▶ IDLE
 ▼
UPDATING ── 后验更新 + 经验蒸馏 + 策略调整
 │
 ▼
IDLE
```

#### 3.3.3 Outcome 状态机

```
registered ──▶ measuring ──▶ measured ──▶ applied_to_posterior
                   │
                   ├─ 窗口内无可比轮次 ──▶ expired
                   └─ 窗口内有其他改动 ──▶ confounded
```

#### 3.3.4 置信度状态机

```
prior ──▶ observing ──▶ eligible_auto ──▶ auto_active
  │           │              │                │
  └───────────┴──────────────┴────────────────┘
                    降级
                     │
                     ▼
              demoted（冷却期）
                     │
                     ▼
              重新观测 ──▶ observing
```

#### 3.3.5 候选状态机（沿用 v1，增加效果字段）

```
observed → proposed → { dry_ran | awaiting_review } → applying → { applied | failed }
   └── rejected / expired                    │
                                             ▼
                              observing → measured → { kept | rolled_back }
```

### 3.4 关键服务 API

#### 3.4.1 指标定义

```ts
// metrics/definitions.ts
type MetricKey = 'S1_TSR' | 'S2_FPR' | 'S3_TUQ' | 'S4_ERR' | 'S5_CD' | 'S6_EFN' | 'S7_CPO'

interface MetricWindow {
  sessionId: SessionId
  taskClass: string          // 任务类别（由首条 user/message + 工具集推断）
  startSeq: SessionSeq
  endSeq: SessionSeq
  counts: {
    turns: number; completed: number; firstPass: number
    toolCalls: number; toolErrors: number; recurringErrors: number
    corrections: number; feedbackPos: number; feedbackNeg: number; tokens: number
  }
  metrics: Record<MetricKey, number>
  si: number
}
```

#### 3.4.2 假设

```ts
// hypotheses/taxonomy.ts
type HypothesisKind =
  | 'prompt-tweak' | 'tool-description' | 'preset-change' | 'config-change'
  | 'skill-distill' | 'fewshot-add' | 'tool-strategy' | 'failure-avoidance'
  | 'preference' | 'project-context' | 'experience'

interface Hypothesis {
  id: string
  kind: HypothesisKind
  layer: 'config' | 'capability' | 'memory'
  targetId: string
  summary: string
  /** 可检验的预期效果：哪个指标、预期方向、预期幅度 */
  expected: { metric: MetricKey; direction: 'up' | 'down'; minDeltaPct: number }
  /** 反例条件：什么情况下这个假设是错的 */
  falsifier: string
  evidence: { eventSeq: SessionSeq; note: string }[]
  confidence: number
}
```

#### 3.4.3 效果观测

```ts
// outcomes/observer.ts
interface OutcomeObservation {
  id: string
  changeId: string
  hypothesisId: string
  changeType: HypothesisKind
  targetId: string
  layer: 'config' | 'capability' | 'memory'
  taskClass: string
  baselineWindow: { startSeq: SessionSeq; endSeq: SessionSeq; metrics: Record<MetricKey, number>; si: number }
  treatmentWindow: { startSeq: SessionSeq; endSeq: SessionSeq } | null
  status: 'registered' | 'measuring' | 'measured' | 'expired' | 'confounded'
  confoundedBy?: string[]        // 窗口内其他 changeId
  result?: {
    metric: MetricKey
    baseline: number
    treatment: number
    delta: number
    deltaPct: number
    significance: number          // 后验 P(改善)
    n: number                     // 可比轮次数
    verdict: 'improved' | 'worsened' | 'neutral'
  }
  registeredAt: number
  measuredAt?: number
}
```

#### 3.4.4 置信度后验

```ts
// confidence/posteriors.ts
interface ConfidencePosterior {
  key: string                    // `${changeType}::${targetId}`
  changeType: HypothesisKind
  targetId: string
  layer: 'config' | 'capability' | 'memory'
  // Beta 分布（二值结果：改善/未改善）
  alpha: number                  // 改善次数 + 先验 2
  beta: number                   // 未改善次数 + 先验 2
  // 连续指标在线统计（Welford）
  meanDeltaPct: number
  m2: number
  n: number
  // 派生
  mean: number                   // alpha / (alpha + beta)
  ci95: [number, number]
  trend: 'rising' | 'falling' | 'flat'
  // 治理
  autoEligible: boolean
  autoSince?: number
  demotedAt?: number
  demoteReason?: string
  lastObservedAt: number
  lastUpdatedAt: number
}
```

#### 3.4.5 经验条目

```ts
// memory/experiences.ts
interface Experience {
  id: string
  layer: 'config' | 'capability' | 'memory'
  kind: HypothesisKind
  scope: {
    taskClass?: string
    projectRoot?: string
    sessionId?: SessionId
  }
  trigger: string                // 什么情况下用
  content: string                // 经验内容（技能正文 / few-shot / 策略 / 陷阱 / 偏好）
  evidence: { outcomeIds: string[]; sessionIds: SessionId[] }
  posteriorKey: string           // 关联的置信度 key
  posteriorMean: number
  source: 'distilled' | 'user' | 'imported'
  archived: boolean
  createdAt: number
  updatedAt: number
}
```

#### 3.4.6 写入机制适配层

```ts
interface ChangeTarget<T extends TargetType> {
  readonly type: T
  readonly layer: 'config' | 'capability' | 'memory'
  read(op: ChangeOp<T>): Promise<unknown>
  write(op: ChangeOp<T>): Promise<void>
  readonly reversible: boolean
}
```

| TargetType | 层 | 写入机制 | 注入/生效 | 可回滚 |
|---|---|---|---|---|
| `prompt-section` | 配置 | `ctx.systemPrompt.section()` + domain `promptOverrides` | 下一次请求 | ✅ |
| `tool-description` | 配置 | `ctx.tools.register()` + domain `toolOverrides` | 下一次请求 | ✅ |
| `preset` | 配置 | bundle patch + `plugin_manager.install_bundle` | 新会话 | ✅ |
| `plugin-config` | 配置 | `ctx.configEditor.edit(entry, ...)` | 插件重启 | ✅ |
| `settings` | 配置 | `ctx.settings.update(ns, patch, expectedRevision)` | 即时 | ✅ |
| `skill` | 能力 | `<dshHome>/skills/<name>/SKILL.md`（filesystem provider rank 400，`watch:true`） | 下一次 catalog | ✅ 删目录 |
| `fewshot` | 能力 | domain `fewshots` 表 + `systemPrompt.section()` 渲染 | 下一次请求 | ✅ 删记录 |
| `tool-strategy` | 能力 | domain `strategies` 表 + `systemPrompt.section()` | 下一次请求 | ✅ |
| `pitfall` | 能力 | domain `pitfalls` 表 + `systemPrompt.section()` | 下一次请求 | ✅ |
| `preference` | 记忆 | domain `preferences` 表 + `systemPrompt.context()` | 下一次请求 | ✅ |
| `project-context` | 记忆 | domain `projectContext` 表 + `systemPrompt.context()` | 下一次请求 | ✅ |
| `experience` | 记忆 | domain `experiences` 表 + `agent.inject()` | 下一个 pre-step | ✅ |

**记忆注入（实测机制）**

```ts
// memory/injector.ts
ctx.on('agent/created', ({ agent }) => {
  return ctx.effect(() => {
    // 按 taskClass + projectRoot 检索 top-k 经验
    const hits = memory.search({ sessionId: agent.session.id, taskClass, limit: 5 })
    for (const hit of hits) {
      // agent.inject 不唤醒 driver，进入下一个 admitted step
      // 日志记为 agent/inbox/spliced
      agent.inject({
        source: 'plugin',
        content: [{ type: 'text', text: renderExperience(hit) }],
      })
    }
  }, 'memory injector')
})
```

> **实测依据**：`dsh-agent/src/runtime-types.ts:271` — `inject(message: UserMessage): void`，文档：*"Queue model-facing context for the next pre-step without waking the driver. A running driver claims it at the nearest later step boundary; idle drivers leave it pending until follow-up or steering wakes them."*

#### 3.4.7 HTTP 路由

```ts
ctx.inject(['webServer'], host => host.effect(() =>
  host.webServer.register({
    kind: 'exact', path: '/dsh-self-iterate/api',
    handler: async (request, response) => {
      if (!allowOwnerRequest(ctx, request, response)) return
      const op = new URL(request.url).searchParams.get('op')
      switch (op) {
        case 'smartness':   return sendJson(response, 200, await metrics.curve(parseRange(url)))
        case 'metrics':     return sendJson(response, 200, await metrics.current(parseFilter(url)))
        case 'loop':        return sendJson(response, 200, await loop.status())
        case 'candidates':  return sendJson(response, 200, store.listCandidates(parseFilter(url)))
        case 'outcomes':    return sendJson(response, 200, store.listOutcomes(parseFilter(url)))
        case 'confidence':  return sendJson(response, 200, store.listPosteriors())
        case 'experiences': return sendJson(response, 200, memory.list(parseFilter(url)))
        case 'journal':     return sendJson(response, 200, store.listJournal(parseFilter(url)))
        case 'policy':      return sendJson(response, 200, store.readPolicy())
        case 'set-mode':    return sendJson(response, 200, await setMode(await readJsonBody(request)))
        case 'approve':     return sendJson(response, 200, await approve(await readJsonBody(request)))
        case 'reject':      return sendJson(response, 200, await reject(await readJsonBody(request)))
        case 'dry-run':     return sendJson(response, 200, await dryRun(await readJsonBody(request)))
        case 'rollback':    return sendJson(response, 200, await rollback(await readJsonBody(request)))
        case 'measure-now': return sendJson(response, 200, await outcomes.measureNow(await readJsonBody(request)))
        case 'forget':      return sendJson(response, 200, await memory.forget(await readJsonBody(request)))
        default:            return sendJson(response, 400, { ok: false, error: 'unknown op' })
      }
    }
  }, 'self-iterate panel route')
))
```

**owner 校验（实测范式）**

```ts
function allowOwnerRequest(ctx, request, response) {
  const connection = pickConnection(ctx)   // ctx.inject(['connection','connection.authentication'])
  if (!connection?.admit) return reject(response, 503, 'owner auth unavailable')
  const admission = connection.admit(request)
  if (admission?.rejection) return reject(response, admission.rejection === 401 || admission.rejection === 403 ? admission.rejection : 503, 'owner auth required')
  if (admission?.peer?.principal?.kind !== 'owner') return reject(response, 403, 'owner access required')
  return true
}
```

#### 3.4.8 模型侧工具（只读/提议，**无 apply**）

```ts
ctx.tools.register({ name: 'self_iterate_insights',
  description: '查看本会话的聪明度指标、待审改动、置信度与经验库。只读。',
  parameters: z.object({ view: z.enum(['metrics','candidates','confidence','experiences']) }) })

ctx.tools.register({ name: 'self_iterate_propose',
  description: '基于本会话已发生的信号，提出一个可检验的改进假设（不自动应用）。',
  parameters: z.object({
    kind: z.enum([...HypothesisKind]),
    targetId: z.string(),
    summary: z.string(),
    expected: z.object({ metric: z.string(), direction: z.enum(['up','down']), minDeltaPct: z.number() }),
    falsifier: z.string(),
    evidence: z.array(z.string()),
  }) })
```

> **实测依据**：`dsh-doc/references/user-actions.md` — *"An action that grants or confirms authority ... stays user-only."*

#### 3.4.9 斜杠命令

```ts
ctx.commands.register({ name: 'iterate',
  description: '打开自我学习控制台 / 查看聪明度 / 回滚改动',
  input: { hint: '[smartness|insights|rollback <id>|forget <id>]' },
  handler: ({ agent, rawInput }) => { /* ... */ } })
```

#### 3.4.10 Action Card 种类

```ts
ctx.actionCards.register({
  kind: 'self_iterate_candidate',
  details: z.object({ candidateId: z.string(), summary: z.string(),
                      layer: z.string(), targetId: z.string(),
                      expected: z.string(), diff: z.string() }),
  verbs: ['approve', 'reject', 'dry-run'],
  checks: { global: true, writes: true },
  phases: ['awaiting_review'],
  handler: async ({ agent, cardId, verb, payload }) => { /* ... */ },
})
```

### 3.5 存储 Schema（domain `self-iterate` v2）

```ts
export const SELF_ITERATE_DOMAIN = defineDomain({
  name: 'self-iterate', version: 2,
  tables: {
    candidates:       domainTable(candidateRecordSchema),
    changes:          domainTable(changeRecordSchema),
    journal:          domainTable(journalEntrySchema),
    outcomes:         domainTable(outcomeObservationSchema),
    posteriors:       domainTable(confidencePosteriorSchema),
    experiences:      domainTable(experienceSchema),
    fewshots:         domainTable(fewshotSchema),
    strategies:       domainTable(strategySchema),
    pitfalls:         domainTable(pitfallSchema),
    preferences:      domainTable(preferenceSchema),
    projectContext:   domainTable(projectContextSchema),
    signals:          domainTable(signalWindowSchema),
  },
  global: policyRecordSchema,
})
```

**`outcomes` 表（v2 新增，核心）**

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string (PK) | `outc_<ulid>` |
| `changeId` | string | 关联改动 |
| `hypothesisId` | string | 关联假设 |
| `changeType` | enum | `HypothesisKind` |
| `targetId` | string | 目标标识 |
| `layer` | enum | `config` \| `capability` \| `memory` |
| `taskClass` | string | 任务类别（可比性键） |
| `baselineWindow` | object | `{ startSeq, endSeq, metrics, si }` |
| `treatmentWindow` | object? | `{ startSeq, endSeq }` |
| `status` | enum | `registered` \| `measuring` \| `measured` \| `expired` \| `confounded` |
| `confoundedBy` | string[]? | 窗口内其他 changeId |
| `result` | object? | `{ metric, baseline, treatment, delta, deltaPct, significance, n, verdict }` |
| `registeredAt` | number | |
| `measuredAt` | number? | |

**`posteriors` 表（v2 新增，核心）**

| 字段 | 类型 | 说明 |
|---|---|---|
| `key` | string (PK) | `${changeType}::${targetId}` |
| `changeType` | enum | |
| `targetId` | string | |
| `layer` | enum | |
| `alpha` | number | Beta 成功参数（先验 2） |
| `beta` | number | Beta 失败参数（先验 2） |
| `meanDeltaPct` | number | Welford 在线均值 |
| `m2` | number | Welford 中间量 |
| `n` | number | 观测数 |
| `mean` | number | `alpha/(alpha+beta)` |
| `ci95` | [number, number] | 95% 置信区间 |
| `trend` | enum | `rising` \| `falling` \| `flat` |
| `autoEligible` | boolean | auto 资格 |
| `autoSince` | number? | |
| `demotedAt` | number? | |
| `demoteReason` | string? | |
| `lastObservedAt` | number | |
| `lastUpdatedAt` | number | |

**`experiences` 表（v2 新增，核心）**

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string (PK) | `expr_<ulid>` |
| `layer` | enum | `config` \| `capability` \| `memory` |
| `kind` | enum | `HypothesisKind` |
| `scope` | object | `{ taskClass?, projectRoot?, sessionId? }` |
| `trigger` | string | 什么情况下用 |
| `content` | string | 经验内容 |
| `evidence` | object | `{ outcomeIds[], sessionIds[] }` |
| `posteriorKey` | string | 关联置信度 key |
| `posteriorMean` | number | 冗余副本，用于检索排序 |
| `source` | enum | `distilled` \| `user` \| `imported` |
| `archived` | boolean | 低后验自动归档 |
| `createdAt` | number | |
| `updatedAt` | number | |

**`fewshots` / `strategies` / `pitfalls` / `preferences` / `projectContext` 表（v2 新增）**

| 表 | 关键字段 |
|---|---|
| `fewshots` | `id` `taskClass` `trigger` `example`（输入/输出对） `posteriorKey` `enabled` |
| `strategies` | `id` `taskClass` `toolName` `whenToUse` `whenNotToUse` `posteriorKey` `enabled` |
| `pitfalls` | `id` `pattern`（工具×错误码） `avoidance` `evidenceCount` `posteriorKey` `enabled` |
| `preferences` | `id` `scope`（user/project/session） `key` `value` `source`（explicit/inferred） `confirmedBy` `createdAt` |
| `projectContext` | `id` `projectRoot` `key` `value` `source` `createdAt` |

**`journal` 表（沿用 v1，增加效果字段）**

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string (PK) | `jrnl_<ulid>` |
| `changeId` | string | 关联改动 |
| `candidateId` | string? | |
| `targetType` | enum | |
| `targetId` | string | |
| `op` | object | 单个 `ChangeOp` |
| `before` | unknown | 全量快照 |
| `after` | unknown | 全量快照 |
| `appliedAt` | number | |
| `appliedBy` | enum | `user` \| `agent` \| `auto` |
| `outcomeId` | string? | **v2 新增：关联效果观测** |
| `rolledBackAt` | number? | |
| `rollbackOf` | string? | |

**`global` 槽（策略单例）**

| 字段 | 默认 | 说明 |
|---|---|---|
| `mode` | `confirm` | `off` \| `dry-run` \| `confirm` \| `auto` |
| `enabled` | `true` | 总开关 |
| `siWeights` | `{S1:.30,S2:.20,S3:.15,S4:.15,S5:.10,S6:.10,S7:.10}` | SI 权重 |
| `maxChangesPerWindow` | `5` | 漂移预算 |
| `windowMs` | `86400000` | 预算窗口（24h） |
| `cooldownMs` | `600000` | 同一 targetId 冷却 |
| `allowedTargets` | `['prompt-section','tool-description','plugin-config','fewshot','strategy','pitfall']` | 白名单 |
| `forbiddenTargets` | `['preset-standard','preset-cordis','@deepseek-ai/*']` | 黑名单 |
| `requireEvidence` | `true` | 假设必须带证据 |
| `minSamples` | `5` | auto 解锁最小观测数 |
| `autoThreshold` | `0.6` | auto 解锁后验均值门槛 |
| `autoFloor` | `0.5` | auto 解锁 CI 下界门槛 |
| `capabilityMinSamples` | `8` | 能力层 auto 门槛 |
| `capabilityAutoThreshold` | `0.65` | 能力层 auto 门槛 |
| `memoryAutoAllowed` | `false` | 记忆层是否允许 auto（默认否） |
| `explorationRate` | `0.15` | 探索比例（epsilon-greedy） |
| `decayHalfLifeMs` | `2592000000` | 后验衰减半衰期（30 天） |
| `maxExperiences` | `500` | 经验库上限 |
| `llmGeneratorEnabled` | `false` | 是否启用 LLM 归纳 |

### 3.6 侧栏 UI 与「聪明度」可视化

#### 3.6.1 入口注册（实测槽位契约）

```ts
export function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'locale')
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
    { name: 'sidebar.panellist', id: 'self-iterate', order: 20,
      label: () => t('nav.label'), inject: () => ({ t }) }, SelfIterateGlyph))
  ctx.slots.inject('main', () => ctx.slots.register(
    { name: 'main', key: 'self-iterate', inject: () => ({ t }) }, SelfIteratePanel))
  ctx.slots.inject('settings.section', () => ctx.slots.register(
    { name: 'settings.section', id: 'self-iterate', order: 60,
      label: () => t('settings.label'), inject: () => ({ t }) }, SelfIterateSettings))
  ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register(
    { name: 'plugins.bundle.config', key: '@local/dsh-self-iterate', inject: () => ({ t }) }, SelfIterateSettings))
}
```

> 槽位事实（`cordis_inspect` 实测）：`sidebar.panellist`（list, root，*"Global panel icons. Each list id addresses the matching main panel"*）；`main`（keyed, root，*"Central panel selected by sidebar entry id. The reserved `conversation` key hosts the Conversation; other keys receive no Session binding."*）；`settings.section`（list, root）。

#### 3.6.2 面板布局

```
┌─ Self-iterate · 自我学习 ────────────────────────────────────────────┐
│  模式: [确认 ▾]   预算: 3/5   探索率: 15%   回路: 观测中 (2)         │
├──────────────────────────────────────────────────────────────────────┤
│  ▌聪明度指数 SI = 0.72  ▲ +0.06 (近 7 天)                            │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ 0.80 ┤                                          ╭─╮            │  │
│  │ 0.75 ┤                          ╭─╮          ╭──╯  ╰─╮         │  │
│  │ 0.70 ┤            ╭─╮        ╭──╯  ╰────────╯        ╰──      │  │
│  │ 0.65 ┤      ╭────╯  ╰──╮    ╭╯                                │  │
│  │ 0.60 ┤──────╯          ╰────╯                                 │  │
│  │      └─┬────┬────┬────┬────┬────┬────┬────┬────┬────▶ 时间    │  │
│  │        ▲    ▲         ▲    ▲    ▲         ▲    ▲              │  │
│  │      改动1 改动2     改动3 改动4 改动5     改动6 改动7         │  │
│  └────────────────────────────────────────────────────────────────┘  │
│  （点击任一处改动标注 → 展开该改动的 diff + 效果 ±X% + 归因）        │
├──────────────────────────────────────────────────────────────────────┤
│  ▌指标仪表盘                                                         │
│  S1 任务成功率  78%  ▲    S2 一次通过率  64%  ▲    S3 工具质量  91%  ▲│
│  S4 错误复发率  12%  ▼    S5 纠正密度     8%  ▼    S6 反馈净正  83%  ▲│
│  S7 单位成本    1.2k ▼                                               │
├──────────────────────────────────────────────────────────────────────┤
│  ▌学习回路                                                           │
│  信号采集 ✓ → 假设生成 ✓ → 改动设计 ✓ → 应用 ✓ → 效果度量 ⟳ → 后验 ⏳ │
│  待观测 outcome: 2    待审阅候选: 1    待蒸馏经验: 3                 │
├──────────────────────────────────────────────────────────────────────┤
│  ▌置信度矩阵（后验均值 / auto 资格）                                 │
│               prompt   tool-desc  skill   fewshot  strategy  pref    │
│  web_search     0.81✓   0.74✓     —       0.62✓    0.70✓     —      │
│  fs-read        0.55✗   0.48✗     —       —        0.58✗     —      │
│  bash           0.79✓   0.69✓     0.72✓   —        0.75✓     —      │
│  （✓ = auto 已解锁；✗ = 需确认；点击格子看观测历史）                 │
├──────────────────────────────────────────────────────────────────────┤
│  ▌经验库 (128)  [全部 ▾] [搜索…]                                     │
│  🧠 记忆 · 用户偏好：回答先用一句话结论，再展开细节（后验 0.88）     │
│  🛠 能力 · 工具策略：大文件先用 grep 定位再 read（后验 0.79）        │
│  ⚠️ 能力 · 失败规避：fs edit 前先 read（后验 0.83，证据 12 次）      │
│  📄 配置 · 提示词：长任务优先 todo_write（后验 0.71）                │
├──────────────────────────────────────────────────────────────────────┤
│  ▌改动日志                                                           │
│  ✓ 14:22 tool-desc/web_search   +6.2% 显著   [查看] [回滚]           │
│  ✓ 11:05 prompt/self-iterate    +2.1% 弱     [查看] [回滚]           │
│  ↩ 09:40 skill/pdf-forms        −4.8% 显著   [已自动回滚] [重放]     │
│  ✗ 08:12 preset/standard        已拒绝                               │
│  ⟳ 07:30 fewshot/code-review    观测中 (3/8)                         │
└──────────────────────────────────────────────────────────────────────┘
```

**「聪明度曲线」的可验证性**

- 曲线上的每个点 = 一个 `MetricWindow` 的 SI。
- 每个改动标注 = 一个 `OutcomeObservation`；点击展开 `baseline` vs `treatment` 的指标对比。
- 归因链：`SI 变化点 → OutcomeObservation → ChangeSet → Hypothesis → 信号证据`。
- 用户可以点开任意点，看到「这个提升是哪次改动带来的，证据是哪些事件」。

**交互约束**

- 可见文本走 `ctx.locale.bind(NS)`；主题用 `--dsw-alias-*` token。
- 长操作（dry-run / 回滚 / 重新度量）显示进度条。
- 危险操作（`auto` 升级、强制回滚、删除记忆）二次确认。
- 面板是**全局根作用域**，用 `useSessions()` 选会话，再按 sessionId 拉数据。

### 3.7 文件 / 目录规划

```
dsh-self-iterate-plugin/
├── package.json                          # dsh.bundle.patch + dsh.client + exports + files + engines.dsh
├── cordis.patch.yml                      # insert 行（host / client / preset）
├── icon.svg                              # 原创图标（≤256 KiB）
├── locale/{en,zh}.json                   # meta.title / meta.description / meta.detail
├── docs/DETAIL.md                        # 详情页（≤1 MiB）
├── src/
│   ├── host/
│   │   ├── index.ts                      # apply(ctx, config)
│   │   ├── config.ts                     # Config schema（schemastery）
│   │   ├── ledger/{domain,store}.ts
│   │   ├── metrics/{definitions,projection,aggregator}.ts
│   │   ├── signals/{collector,taxonomy}.ts
│   │   ├── hypotheses/{generator,llm-generator}.ts
│   │   ├── changes/{changeset,designer,diff}.ts
│   │   ├── apply/{applier,rollback}.ts
│   │   ├── apply/targets/{prompt,tool,preset,config,settings,skill,
│   │   │              fewshot,strategy,pitfall,preference,projectContext,experience}.ts
│   │   ├── outcomes/{observer,measuring,significance}.ts
│   │   ├── confidence/{posteriors,gating}.ts
│   │   ├── memory/{experiences,distiller,injector}.ts
│   │   ├── guard/{policy,approval}.ts
│   │   └── surface/{routes,admission,tools,commands,prompt}.ts
│   └── client/
│       ├── index.ts                      # apply() — 槽位注册
│       ├── sidebar-entry.tsx / panel.tsx / api.ts / locale.ts
│       └── components/{SmartnessCurve,MetricDashboard,LoopStatus,ConfidenceMatrix,
│                       ExperienceLibrary,ChangeLedger,ModeSwitch,DiffView}.tsx
├── lib/{index.js,client.js}              # 构建产物
└── test/{metrics,projection,hypotheses,changeset,applier,rollback,
          outcomes,significance,posteriors,gating,memory,policy,routes,integration}.spec.ts
```

`package.json` 关键片段：

```json
{
  "name": "@local/dsh-self-iterate", "version": "2.0.0", "private": true, "type": "module",
  "exports": { ".": "./lib/index.js", "./client": "./lib/client.js",
               "./locale/*.json": "./locale/*.json", "./icon": "./icon.svg" },
  "files": ["lib", "cordis.patch.yml", "locale/*.json", "docs", "icon.svg"],
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" },
           "client": { "platform": "web",
             "inject": ["@deepseek-ai/dsh-client-connection", "@deepseek-ai/dsh-client-runtime",
                        "@deepseek-ai/dsh-client-locale", "@deepseek-ai/dsh-client-ui-slots"] } },
  "engines": { "dsh": ">=0.3.0-rc.3 <0.4.0-0" }
}
```

`cordis.patch.yml` 关键片段：

```yaml
- insert:
    - id: dsh-self-iterate
      name: '@local/dsh-self-iterate'
      inject: [storageDomain, sessionProjections, systemPrompt, tools, commands,
               webServer, actionCards, skills, agents, agentPresets,
               configEditor, settings, sessionQuery, tokenMeter]
      config:
        enabled: true
        mode: confirm
        siWeights: { S1: 0.30, S2: 0.20, S3: 0.15, S4: 0.15, S5: 0.10, S6: 0.10, S7: 0.10 }
        maxChangesPerWindow: 5
        windowMs: 86400000
        cooldownMs: 600000
        minSamples: 5
        autoThreshold: 0.6
        autoFloor: 0.5
        memoryAutoAllowed: false
        explorationRate: 0.15
        llmGeneratorEnabled: false
```

### 3.8 File Mutation Manifest

全部 `[NEW]`：`package.json`、`cordis.patch.yml`、`icon.svg`、`locale/{en,zh}.json`、`docs/DETAIL.md`、`src/host/**`（30 个模块）、`src/client/**`（12 个模块）、`test/*.spec.ts`（14 组）。
**不修改任何 shipped 包、不修改 profile patch、不修改会话日志格式。**

---

## 4. 🧪 验证协议

### 4.1 自动化测试矩阵

| 层 | 测试 | 断言 |
|---|---|---|
| 指标 | `metrics.spec.ts` | S1–S7 从给定事件序列折叠正确；SI 加权正确 |
| 投影 | `projection.spec.ts` | `apply` 纯同步；不关心的事件返回同一引用 |
| 信号 | `signals.spec.ts` | T1/T2/T3 分层正确；T3 不进入后验更新 |
| 假设 | `hypotheses.spec.ts` | 假设含预期效果 + 反例；证据非空 |
| 变更集 | `changeset.spec.ts` | 非法 op 被拒；`changeSetHash` 稳定 |
| 应用 | `applier.spec.ts` | 三层各 target 的 read/write/rollback 往返；幂等 |
| 效果 | `outcomes.spec.ts` | 对照窗口正确；可比性过滤；混淆标记；`expired` |
| 显著性 | `significance.spec.ts` | Beta-Binomial 后验 + CI 计算正确 |
| 置信度 | `posteriors.spec.ts` | 升降规则；auto 解锁/降级；衰减 |
| 门控 | `gating.spec.ts` | 预算/黑名单/冷却/层门槛；记忆层默认拒 auto |
| 经验 | `memory.spec.ts` | 蒸馏/检索/归档/删除；注入不唤醒 driver |
| 路由 | `routes.spec.ts` | 非 owner 403；未知 op 400；owner 200 |
| 集成 | `integration.spec.ts` | 端到端：事件 → 指标 → 假设 → 应用 → 度量 → 后验 → 经验 → 注入 |

### 4.2 边界用例

- 会话日志为空 / 超长（>10 万事件）。
- 改动后用户不再使用（`expired`）。
- 窗口内多个改动（`confounded`）。
- 同一 `taskClass` 样本不足（`minSamples` 未达）。
- 回滚时目标已被手动修改（drift）。
- 技能目录只读 / 同名冲突。
- `configEditor` 不可用（非 profile 启动）。
- `connection` 服务缺失（CLI 启动）。
- 投影 `apply` 抛错（单元停止，其他单元继续）。
- 记忆库满（`maxExperiences`）。
- 后验衰减到先验。

### 4.3 人工验收步骤

1. 安装 bundle，确认 **Plugins** 出现 `@local/dsh-self-iterate` 行，图标/标题/描述正确。
2. 新会话，左侧栏出现 `self-iterate` 入口；点击进入面板。
3. 面板显示 SI 曲线（初始平坦）、指标仪表盘、置信度矩阵（全为先验 0.5）。
4. 在会话中制造失败（如调用不存在的工具），再发一条负反馈。
5. 面板出现候选；点 `dry-run` 看输出；点「采纳」。
6. 验证目标实际改变（如工具描述更新）。
7. **继续使用该会话**，让 outcome 窗口填满；点「立即度量」。
8. 验证 `outcomes` 出现 `result`（±X%），置信度矩阵对应格子更新。
9. 重复 5–8 直到某格子 `autoEligible` 变 ✓；切到 `auto`，验证自动应用。
10. 验证经验库出现蒸馏条目；新会话中验证 `agent.inject()` 注入了相关经验。
11. 点「回滚」验证恢复；点「忘记」验证记忆删除。
12. 用非 owner 身份请求路由，验证 403。

---

## 5. 🔄 回滚策略与故障遏制

### 5.1 即时回滚路径（<60 秒，无数据丢失）

1. **单条回滚**：面板「改动日志」点「回滚」→ `rollback(journalId)` → 写回 `before` → 追加 `rollbackOf` 日志 → 关联 outcome 标记 `rolled_back`。
2. **时间点回滚**：按 `appliedAt` 逆序回滚到指定时间。
3. **插件级回滚**：`plugin_manager` `set_plugin` `enabled:false` → 所有 effect 回收；已应用改动保留在 domain，可重新启用后回滚。
4. **域级回滚**：`storageDomain` 的 domain 文件可直接从备份恢复。
5. **预设级回滚**：重新安装上一版 bundle patch。
6. **经验级回滚**：删除单条经验（`forget`），不影响其他。

### 5.2 熔断器

| 故障 | 熔断行为 |
|---|---|
| `storageDomain` 不可用 | 插件降级为只读：面板显示「存储不可用」，不产生候选 |
| `sessionProjections` 不可用 | 指标/信号采集停止，面板显示「指标不可用」 |
| `webServer` 不可用 | 面板不可用，但工具/命令仍工作 |
| `configEditor` 不可用 | `plugin-config` 目标被拒，其他目标继续 |
| `skills` provider 未挂载 | `skill` 目标降级为「提示用户手动放置」 |
| `agents` 不可用 | 记忆注入停止，其他继续 |
| LLM 归纳器超时 | 回退到规则检测器 |
| 预算耗尽 | 拒绝新候选，面板显示「预算已耗尽」 |
| 连续失败 ≥3 次 | 自动降级到 `dry-run`，通知用户 |
| SI 显著下降（超阈值） | 自动回滚最近一次改动 + 惩罚后验 |

### 5.3 治理不变量

1. **模型不能应用**：`self_iterate_apply` 工具不存在；应用只能由用户点击或 `auto` 模式（仍需置信度达标）。
2. **每次写入都有日志**：无 journal 的写入视为 bug。
3. **每次应用都有 outcome**：无 outcome 观测的应用视为 bug。
4. **每次回滚都有日志**：回滚本身也追加 journal。
5. **禁止目标永不被自动写入**：`forbiddenTargets` 在 `auto` 下也生效。
6. **预算不可透支**：`consumeBudget` 返回 false 时一律拒绝。
7. **owner 校验不可绕过**：路由第一行就是 `allowOwnerRequest`。
8. **记忆层默认不 auto**：`memoryAutoAllowed: false` 时，记忆层改动必须用户确认。
9. **注入只注入经验**：`agent.inject()` 只注入经验库条目，绝不注入原始日志。
10. **T3 不更新后验**：代理信号只用于排序，不进入置信度。

---

## 附：DSH 机制实测对照表

| 需求 | DSH 机制 | 实测依据 |
|---|---|---|
| 左侧入口 | `sidebar.panellist` + `main` | `cordis_inspect` Slots 目录 |
| 面板数据 | `ctx.webServer.register()` HTTP | `dsh-purge-community/lib/index.js:1684` |
| owner 校验 | `ctx.connection.admit()` | `dsh-purge-community/lib/owner-admission.js` |
| 指标折叠 | `ctx.sessionProjections.register()` | `dsh-session-projection/README.md` |
| 持久化 | `ctx.storageDomain.open()` | `dsh-storage-domain/README.md` |
| 显式反馈 | `feedback/message-put` + `messageFeedback` 投影 | `dsh-message-feedback/README.md` |
| 任务成功 | `turn/end.reason.kind`（`TurnEndReasonMap`） | `dsh-session/src/types.ts:201-233` |
| 工具质量 | `tool/result.message.isError` + `error.code` | `dsh-session/src/types.ts:375-385` |
| 目标信号 | `goal/change` + `GoalPhase` | `dsh-goal/src/types.ts:44-69` |
| 确认卡片 | `ctx.actionCards.register()` | `dsh-action-cards/README.md` |
| 斜杠命令 | `ctx.commands.register()` | `dsh-commands/README.md` |
| 提示词段 | `ctx.systemPrompt.section()` / `.context()` / `.variable()` | Host Service 目录 |
| 记忆注入 | `agent.inject(message: UserMessage)` | `dsh-agent/src/runtime-types.ts:271` |
| 技能 | `ctx.skills.register()` + `<dshHome>/skills` | `dsh-skill-filesystem/README.md` |
| 预设 | `ctx.agentPresets.register()` + bundle patch | `dsh-agent-preset-registry/README.md` |
| 配置持久化 | `ctx.configEditor.edit()` | `dsh-doc/references/configuration.md` |
| 设置 | `ctx.settings.update(ns, patch, expectedRevision)` | Host Service 目录 |
| 模型工具 | `ctx.tools.register()` | Host Service 目录 |
| 设置页 | `settings.section` 槽 | `cordis_inspect` Slots 目录 |
| 插件详情配置 | `plugins.bundle.config` 槽 | `cordis_inspect` Slots 目录 |
| 先例 | `dsh-creation-recommendations` | 其 README 的「卡片确认 + 后台执行 + 回执 + 撤销」 |
| 会话事件词汇 | `KNOWN_SESSION_EVENT_TYPES` | `dsh-session/src/known-event-types.ts` |
| Cordis 事件词汇 | `Event.listEvents` | `cordis_inspect` Event 目录 |
