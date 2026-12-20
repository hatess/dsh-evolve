# 🏛️ DSH 智能体自我迭代插件 — 架构蓝图与治理计划

> 目标运行时：DeepSeek Harness **0.3.0-rc.3**（`cordis_inspect` → `Runtime.getVersion` 实测）
> 依据：`dsh-doc` 技能参考文档 + DSH 检出源码/已装插件实测（`dsh-purge-community`、`dsh-creation-recommendations`、`dsh-message-feedback`、`dsh-session-projection`、`dsh-storage-domain`、`dsh-commands`、`dsh-action-cards`）
> 交付形态：**只出蓝图，不执行生产代码**（Zero Code Execution）

---

## 1. 🎓 概念大师课：哲学、第一性原理与版图

### 1.1 核心问题（The Core Problem）

用户与智能体长期协作时，存在一个结构性摩擦：

> **智能体的行为改进发生在「人脑」里，而不是「系统」里。**

用户发现「这个 agent 总在 X 上犯错」「这个工具描述看不懂」「这个预设缺了 Y 工具」，于是手动去改提示词、改预设、装技能——每次都是一次手工的、无记录的、不可回滚的配置手术。系统本身没有任何「从使用中长出来」的回路。

这个摩擦的本质是**缺少一个把「使用信号」折叠成「可审计改动」的投影层**。DSH 已经把地基打好了：

- **会话日志是唯一真相**（`dsh-doc/references/practices.md` 原则 1）——所有使用行为都已经以事件形式落盘；
- **投影注册表**（`ctx.sessionProjections`）——可以把日志折叠成任意派生状态，且 `apply` 必须纯同步、返回同一引用即零下游开销；
- **域存储**（`ctx.storageDomain`）——schema 校验、写前持久、`domain/changed` 有序事件；
- **动作卡**（`ctx.actionCards`）——模型在回答末尾给出 `action-card` 块，用户点击才执行，天然的人机确认闸门；
- **侧栏面板槽**（`sidebar.panellist` + `main`）——左侧入口栏的官方扩展点。

所以本插件要解决的不是「发明自我改进」，而是**把 DSH 已有的四类机制接成一条闭环，并给它装上治理闸门**。

### 1.2 理论基石

| 原理 | 在本设计中的落地 |
|---|---|
| **Event Sourcing** | 信号不从「插件内存」读，而从会话日志折叠；`selfIterateSignals` 是一个 `sessionProjections` 单元，`apply(state, event)` 纯同步。 |
| **CQRS（读写分离）** | 写路径 = 候选/日志/策略（domain 表）；读路径 = 客户端面板（HTTP 路由 + 投影快照）。两条路径不共享可变状态。 |
| **Human-in-the-loop 分级** | 四档模式 `off / dry-run / confirm / auto`，确认是默认，自动是显式升级且受漂移预算约束。 |
| **幂等与可重放** | 每个 `ChangeSet` 带 `changeSetHash`；应用前先算「当前值」，若已等于目标值则记为 `noop` 而非重复写入。 |
| **能力阶梯（最弱机制优先）** | 能只读就不写；能写插件自己的 domain 就不改 profile patch；能改自己的配置就不动别人的行。 |
| **爆炸半径最小化** | 所有写入都产生 `journal` 记录，含 `before`/`after` 全量快照，回滚是「写回 before」而不是「反向 diff」。 |

### 1.3 先例与工程尊严（Comparative Precedents）

DSH 生态里已有四个高度同构的先例，本设计直接复用它们的模式而不是另造一套：

1. **`@deepseek-ai/dsh-creation-recommendations`** —— 最接近的「自我演进」先例。它用 action card 让用户确认、用 subagent 后台生成插件、用 `plugin_manager.install_bundle` 安装、用 Session projection 保存回执、提供 Undo/Restore。**本设计复用它的「卡片确认 + 后台执行 + 回执投影 + 撤销」四件套。**
2. **`@deepseek-ai/dsh-message-feedback`** —— 把用户反馈（赞/踩/分类/备注）写成规范日志事件 `feedback/message-put`，并用一个 host-only 投影 `messageFeedback` 折叠当前状态。**本设计的信号采集直接读这个投影，不重复解析日志。**
3. **`@deepseek-ai/dsh-session-projection`** —— `wire.view` + `viewSchema` + `stateVersion` + `wire.summary:false` 的完整契约。**本设计的 `selfIterateSignals` 单元严格按此实现。**
4. **`@deepseek-ai/dsh-storage-domain`** —— `defineDomain({name, version, tables})` + `domainTable(zodSchema)` + 每域单写链 + `domain/changed`。**本设计的账本与策略全部落在这里，不碰 profile patch。**

另外，`dsh-purge-community`（已装社区插件）提供了**第三方插件如何把 Host 能力暴露给浏览器**的实测范式：`ctx.webServer.register({kind:'exact', path, handler})` + `ctx.connection.admit(request)` 的 owner 校验 + 客户端 `fetch(path, {credentials:'same-origin'})`。**这是本设计客户端↔宿主桥的唯一合法通道**（原因见 §2.1）。

### 1.4 谐调效率（Harmonic Efficiency）

- **零轮询**：面板数据来自投影快照 + HTTP 拉取，不订阅 `session/event` 自己重扫。
- **零重复真相**：信号是投影，候选/日志是 domain 表，二者都不进会话日志（除非需要模型可见）。
- **零全量重算**：投影 `apply` 对不关心的事件返回同一引用；`stateVersion` 让检查点失效可精确控制。
- **零隐式修改**：任何写入都先过 `policy.ts`，再进 `journal`，再执行。

---

## 2. 🔍 外科手术式批判与红队（What Could Break?）

### 2.1 脆弱假设（Fragile Assumptions）

| # | 假设 | 风险 | 缓解 |
|---|---|---|---|
| A1 | `ctx.remote.*` 命名空间可运行时扩展 | **错误假设**。`dsh-api-remotes` README 明确：*"Additional capabilities require an explicit `/remote` value import and mount in this assembly"*，命名空间在构建期固定。 | **不试图新增 `ctx.remote` 命名空间**。客户端↔宿主走 `ctx.webServer.register()` HTTP 路由（已验证范式）。 |
| A2 | `main` 槽位能拿到 Session 绑定 | **错误假设**。`main` 目录写明 *"The reserved `conversation` key hosts the Conversation; other keys receive no Session binding."* | 面板是**全局根作用域**组件，通过标准 props（`useSessions`、`useSessionStatus`）拿会话列表，再按 sessionId 向 Host 路由取数。 |
| A3 | 插件可以直接改写 profile 的 `cordis.patch.yml` | **禁止**。`configuration.md` 明确插件不得读写 profile patch。 | 持久化一律走 `ctx.storageDomain`（自己的域）或 `ctx.configEditor.edit(entry, ...)`（自己的行）。 |
| A4 | 自动应用不会造成漂移 | 高风险。LLM 归纳可能收敛到同一目标反复改写。 | 漂移预算（每窗口最大改动数）+ 禁止目标清单 + 同一 `targetId` 的冷却期 + 每次改动必须带 `evidence` 引用。 |
| A5 | 投影 `apply` 可以读外部状态 | 违反契约。`apply` 必须纯同步。 | 所有外部读取在 `detector`/`collector` 里做，投影只做纯折叠。 |
| A6 | 技能文件写入会被立即发现 | 依赖 `dsh-skill-filesystem` 的 `watch: true`（默认开）。 | 写入后主动调用 `ctx.skills.list()` 验证；若 provider 未挂载则降级为「仅提示用户手动放置」。 |
| A7 | 回滚总能成功 | 预设类改动可能被后续手动修改覆盖。 | 回滚前重算当前值；若与 `after` 不一致，返回 `drift-detected` 并要求用户确认强制回滚。 |

### 2.2 回归爆炸半径（Regression Blast Radius）

- **系统提示词**：`ctx.systemPrompt.section()` 的注册顺序会影响提示词拼接。→ 用显式 `order`，且只在 `enabled` 时注册。
- **工具注册表**：`ctx.tools.register()` 同名会冲突。→ 覆盖类改动用 `ctx.tools.restrict()` 或改描述，不重复注册同名工具。
- **Agent 预设**：覆盖 shipped 预设会**整体替换** `config`（`compositions.md` 明确）。→ 预设类改动只 `insert` 新预设行，不覆盖 `preset-standard` 等。
- **会话日志**：不得追加新 `type` 的事件（`practices.md` 原则 5）。→ 本插件**不写会话事件**；需要模型可见时用 `ctx.systemPrompt.section()` 或 `agent.inject()`。
- **客户端槽位**：`sidebar.panellist` 复用已占用 id 会**替换**该 occupant。→ 使用全新 id `self-iterate`。

### 2.3 反范围蔓延过滤（Anti-Scope Creep Filter）

**本迭代明确禁止：**

- ❌ 自动改代码仓库文件（那是编码任务，不是自我迭代）。
- ❌ 自动安装第三方 bundle（只允许改自己的配置/技能/提示词/预设声明）。
- ❌ 跨会话共享候选（候选按 sessionId 归属，不全局去重）。
- ❌ 模型自主决定「应用」——`auto` 模式下也必须过策略闸门。
- ❌ 自建 Web 服务端口（复用 `ctx.webServer`）。
- ❌ 自建数据库（复用 `ctx.storageDomain`）。
- ❌ 修改 `dsh-api-remotes` 或任何 shipped 包。

### 2.4 安全与运行边界

| 边界 | 机制 |
|---|---|
| **权限边界** | HTTP 路由全部过 `ctx.connection.admit(request)`，要求 `admission.peer.principal.kind === 'owner'`；非 owner 一律 403。 |
| **写入边界** | 沙箱只读会话拒绝一切写操作（复用 `actionCards` 的 `writes` 检查语义）。 |
| **确认闸门** | `confirm` 模式：候选必须由用户在面板或 action card 上点击「采纳」。 |
| **漂移预算** | `maxChangesPerWindow`（默认 5）+ `cooldownMs`（默认 10 分钟）+ `forbiddenTargets`（默认含 `preset-standard`、`preset-cordis`、`@deepseek-ai/*` 行）。 |
| **可审计** | 每次应用/回滚都写 `journal` 表，含操作者（`user` / `agent` / `auto`）、时间、`before`/`after`、`evidence`。 |
| **可回滚** | 一键回滚单条；一键回滚到某个时间点（按 `journal.appliedAt` 逆序）。 |

---

## 3. 🗺️ 实现计划蓝图（File Map & State Contracts）

### 3.1 模块划分

```
┌─────────────────────────── Host (Node) ───────────────────────────┐
│                                                                   │
│  ┌─────────────┐   ┌──────────────┐   ┌──────────────────────┐   │
│  │ signals/    │──▶│ insight/     │──▶│ proposal/            │   │
│  │ 投影折叠    │   │ 归纳检测     │   │ ChangeSet 生成/ diff │   │
│  └─────────────┘   └──────────────┘   └──────────┬───────────┘   │
│        ▲                                          │               │
│        │ session/event                            ▼               │
│  ┌─────────────┐                        ┌──────────────────┐     │
│  │ ctx.session │                        │ apply/           │     │
│  │ Projections │                        │ applier + rollback│    │
│  └─────────────┘                        └────────┬─────────┘     │
│                                                  │               │
│  ┌─────────────┐   ┌──────────────┐             ▼               │
│  │ guard/      │◀──│ ledger/      │   ┌──────────────────────┐   │
│  │ policy      │   │ domain 表    │◀──│ 写入机制适配层       │   │
│  └──────┬──────┘   └──────────────┘   │ prompt/skill/preset/ │   │
│         │                              │ tool/config          │   │
│         ▼                              └──────────────────────┘   │
│  ┌──────────────────────────────────────────────┐                 │
│  │ surface/  routes · tools · commands · prompt │                 │
│  └──────────────────────┬───────────────────────┘                 │
└─────────────────────────┼─────────────────────────────────────────┘
                          │ HTTP (owner-admitted)
┌─────────────────────────┼─────────────────────────────────────────┐
│  ┌──────────────────────▼───────────────────────┐                 │
│  │ Client (Browser)                             │                 │
│  │  sidebar-entry ──▶ panel ──▶ components      │                 │
│  │  (sidebar.panellist)  (main)   Diff/Ledger/  │                 │
│  │                                    Mode/Rollback│              │
│  └──────────────────────────────────────────────┘                 │
└───────────────────────────────────────────────────────────────────┘
```

**Host 模块职责（单一职责）**

| 模块 | 职责 | 依赖 |
|---|---|---|
| `signals/projection.ts` | 注册 `selfIterateSignals` 投影单元，纯折叠会话事件 | `ctx.sessionProjections` |
| `signals/collector.ts` | 把投影状态聚成时间窗口信号（失败率、重试率、反馈率、命令使用率） | 投影 handle |
| `insight/taxonomy.ts` | 候选种类与目标类型的枚举与 schema | zod |
| `insight/detector.ts` | 规则检测器：阈值触发 → `ImprovementCandidate` | collector |
| `insight/llm-detector.ts` | 可选 LLM 归纳器（受预算约束） | `ctx.llm`（可选） |
| `proposal/changeset.ts` | `ChangeSet` 类型、校验、`changeSetHash` | zod |
| `proposal/generator.ts` | 候选 → ChangeSet（确定性映射，不自由发挥） | taxonomy |
| `proposal/diff.ts` | 渲染人读 diff（before/after 文本） | — |
| `apply/applier.ts` | 执行 ChangeSet，写 journal，返回结果 | guard + targets |
| `apply/targets/prompt.ts` | 提示词段落覆盖 | `ctx.systemPrompt` |
| `apply/targets/skill.ts` | 技能文件写入 `<dshHome>/skills/` | fs + `ctx.skills` |
| `apply/targets/preset.ts` | 预设声明（bundle patch） | `ctx.agentPresets` + `plugin_manager` |
| `apply/targets/tool.ts` | 工具描述覆盖 | `ctx.tools` |
| `apply/targets/config.ts` | 插件配置写入 | `ctx.configEditor` |
| `apply/rollback.ts` | 按 journal 回滚 | domain |
| `guard/policy.ts` | 模式、预算、禁止目标、冷却 | domain global |
| `guard/approval.ts` | 确认请求（action card / 面板） | `ctx.actionCards` |
| `ledger/domain.ts` | `defineDomain('self-iterate', 1)` | `ctx.storageDomain` |
| `ledger/store.ts` | 表 CRUD + journal append | domain |
| `surface/routes.ts` | HTTP 路由（面板数据 + 操作） | `ctx.webServer` |
| `surface/admission.ts` | owner 校验 | `ctx.connection` |
| `surface/tools.ts` | 模型侧工具 | `ctx.tools` |
| `surface/commands.ts` | `/iterate` 斜杠命令 | `ctx.commands` |
| `surface/prompt.ts` | 可选提示词段（让模型知道有迭代能力） | `ctx.systemPrompt` |

**Client 模块职责**

| 模块 | 职责 |
|---|---|
| `sidebar-entry.tsx` | 注册 `sidebar.panellist` 图标（id `self-iterate`） |
| `panel.tsx` | 注册 `main` 面板（key `self-iterate`），组合各区块 |
| `components/ModeSwitch.tsx` | 四档模式切换 |
| `components/CandidateCard.tsx` | 候选卡片：摘要/证据/采纳/拒绝/dry-run |
| `components/DiffView.tsx` | before/after diff |
| `components/LedgerList.tsx` | 迭代记录时间线 |
| `components/RollbackButton.tsx` | 单条/批量回滚 |
| `components/SignalTimeline.tsx` | 信号窗口可视化 |
| `api.ts` | `fetch` 封装（`credentials:'same-origin'`） |
| `locale.ts` | `ctx.locale.bind(NS)` |

### 3.2 数据流

```
[会话日志事件]
  turn/end · tool/result · assistant/message · feedback/message-put
  command/run · command/done · agent/error · session/end
        │
        ▼  ctx.sessionProjections.register({ key:'selfIterateSignals', apply })
[投影状态]  { windows: { [sessionId]: { failures, retries, feedback, commands, ... } } }
        │
        ▼  collector.aggregate(window)
[信号窗口]  SignalWindow { sessionId, start, end, counts, derived }
        │
        ▼  detector.detect(window)          ← 规则阈值 / 可选 LLM
[改进候选]  ImprovementCandidate { id, sessionId, kind, targetType, targetId,
                                   summary, evidence[], confidence }
        │
        ▼  generator.toChangeSet(candidate)
[变更集]    ChangeSet { id, candidateId, ops: ChangeOp[], changeSetHash, dryRunResult }
        │
        ▼  guard.evaluate(changeSet, policy)
   ┌────────┴────────┐
   │ 拒绝 / 需确认    │ 通过
   ▼                 ▼
[rejected]     [awaiting_review] ──用户点击采纳──▶ [applying]
                                                    │
                                                    ▼
                                              applier.apply(ops)
                                                    │
                                          ┌─────────┴─────────┐
                                          ▼                   ▼
                                    [applied]            [failed]
                                          │
                                          ▼
                                    journal.append({before, after})
                                          │
                                          ▼
                                    [rolled_back]  ← rollback(journalId)
```

**关键数据流约束**

- 信号投影**只读日志**，不写日志。
- 候选/变更集/日志**只写自己的 domain**，不写会话日志。
- 客户端**只读 HTTP**，不直接触碰 Host 服务。
- 模型**只能通过工具/命令触发**，不能自己应用。

### 3.3 生命周期与状态机

#### 3.3.1 插件生命周期（Cordis）

```
apply(ctx, config)
  ├─ ctx.effect(() => storageDomain.open(SELF_ITERATE_DOMAIN), "ledger domain")
  ├─ ctx.effect(() => sessionProjections.register(SIGNAL_UNIT), "signal projection")
  ├─ ctx.effect(() => systemPrompt.section(PROMPT_SECTION), "prompt section")   [enabled]
  ├─ ctx.effect(() => tools.register(SELF_ITERATE_TOOL), "agent tool")          [enabled]
  ├─ ctx.effect(() => commands.register(ITERATE_COMMAND), "slash command")      [enabled]
  ├─ ctx.effect(() => webServer.register(ROUTE), "panel route")
  ├─ ctx.effect(() => actionCards.register(ITERATION_CARD_KIND), "card kind")   [enabled]
  └─ ctx.effect(() => skills.registerProvider(...), "skill provider")           [enabled]
```

每个注册都在 `ctx.effect` 内并返回 disposer；插件卸载时全部回收。

#### 3.3.2 候选状态机

```
                    ┌───────────┐
                    │  observed │  (信号超阈值)
                    └─────┬─────┘
                          │ detector
                          ▼
                    ┌───────────┐
                    │ proposed  │  (ChangeSet 已生成)
                    └─────┬─────┘
                          │
              ┌───────────┼───────────────┐
              │ mode=dry-run              │ mode=confirm
              ▼                           ▼
        ┌───────────┐             ┌─────────────────┐
        │ dry_ran   │             │ awaiting_review │
        └───────────┘             └────────┬────────┘
                                           │
                        ┌──────────────────┼──────────────────┐
                        │ 用户采纳          │ 用户拒绝          │ 超时
                        ▼                  ▼                  ▼
                  ┌──────────┐      ┌──────────┐       ┌─────────┐
                  │ applying │      │ rejected │       │ expired │
                  └────┬─────┘      └──────────┘       └─────────┘
                       │
              ┌────────┴────────┐
              │                 │
              ▼                 ▼
        ┌──────────┐     ┌──────────┐
        │ applied  │     │ failed   │
        └────┬─────┘     └──────────┘
             │
             ▼
      ┌─────────────┐
      │ rolled_back │  (用户回滚)
      └─────────────┘
```

**守卫条件（每次状态迁移都检查）**

- `proposed → awaiting_review`：`policy.mode !== 'off'` 且 `targetType ∈ policy.allowedTargets`。
- `awaiting_review → applying`：`policy.mode === 'auto'` 或用户显式采纳；且 `driftBudget.remaining > 0`；且 `targetId` 不在冷却期。
- `applying → applied`：所有 `ChangeOp` 成功；journal 写入成功。
- `applied → rolled_back`：`journal.before` 可写回；若当前值 ≠ `after`，需 `force: true`。

#### 3.3.3 插件模式状态机

```
off ──enable──▶ dry-run ──promote──▶ confirm ──promote──▶ auto
 ▲                  │                    │                  │
 └──────────────────┴────────────────────┴──────────────────┘
                         任意时刻可降级
```

降级立即生效；升级需要用户在面板显式确认（`auto` 还需二次确认）。

### 3.4 关键服务 API

#### 3.4.1 Host 内部服务（插件私有，非 Cordis Service）

```ts
// ledger/store.ts
interface SelfIterateStore {
  // 候选
  listCandidates(filter: { sessionId?: SessionId; status?: CandidateStatus }): CandidateRecord[]
  getCandidate(id: CandidateId): CandidateRecord | undefined
  putCandidate(record: CandidateRecord): Promise<void>
  updateCandidateStatus(id: CandidateId, status: CandidateStatus, patch?: Partial<CandidateRecord>): Promise<void>

  // 日志
  appendJournal(entry: JournalEntry): Promise<void>
  listJournal(filter: { sessionId?: SessionId; targetType?: TargetType; since?: number }): JournalEntry[]
  getJournal(id: JournalId): JournalEntry | undefined

  // 策略（global 槽）
  readPolicy(): PolicyRecord
  writePolicy(patch: Partial<PolicyRecord>): Promise<void>

  // 漂移预算
  consumeBudget(windowStart: number, count: number): boolean
  budgetRemaining(windowStart: number): number
}
```

#### 3.4.2 写入机制适配层（每个目标一个）

```ts
// apply/targets/*.ts 统一契约
interface ChangeTarget<T extends TargetType> {
  readonly type: T
  /** 读当前值（用于 before 快照与幂等判断） */
  read(op: ChangeOp<T>): Promise<unknown>
  /** 写目标值 */
  write(op: ChangeOp<T>): Promise<void>
  /** 是否支持回滚 */
  readonly reversible: boolean
}
```

| TargetType | 实现 | 写入机制 | 可回滚 |
|---|---|---|---|
| `prompt-section` | `PromptTarget` | `ctx.systemPrompt.section()`（进程内）+ domain `promptOverrides` 表持久 | ✅ 删表记录 |
| `skill` | `SkillTarget` | `<dshHome>/skills/<name>/SKILL.md` | ✅ 删目录/恢复备份 |
| `preset` | `PresetTarget` | bundle patch + `plugin_manager.install_bundle` | ✅ 覆盖回上一版 |
| `tool-description` | `ToolTarget` | `ctx.tools.register()` + domain `toolOverrides` 表 | ✅ 删表记录 |
| `plugin-config` | `ConfigTarget` | `ctx.configEditor.edit(entry, ...)` | ✅ 写回 before |
| `settings` | `SettingsTarget` | `ctx.settings.update(ns, patch, expectedRevision)` | ✅ 写回 before |

#### 3.4.3 HTTP 路由（客户端↔宿主唯一通道）

```ts
// surface/routes.ts
ctx.inject(['webServer'], host => host.effect(() =>
  host.webServer.register({
    kind: 'exact',
    path: '/dsh-self-iterate/api',
    handler: async (request, response) => {
      if (!allowOwnerRequest(ctx, request, response)) return   // owner 校验
      const url = new URL(request.url)
      const op = url.searchParams.get('op')
      switch (op) {
        case 'snapshot':   return sendJson(response, 200, await store.snapshot())
        case 'candidates': return sendJson(response, 200, store.listCandidates(parseFilter(url)))
        case 'journal':    return sendJson(response, 200, store.listJournal(parseFilter(url)))
        case 'policy':     return sendJson(response, 200, store.readPolicy())
        case 'set-mode':   return sendJson(response, 200, await setMode(await readJsonBody(request)))
        case 'approve':    return sendJson(response, 200, await approve(await readJsonBody(request)))
        case 'reject':     return sendJson(response, 200, await reject(await readJsonBody(request)))
        case 'dry-run':    return sendJson(response, 200, await dryRun(await readJsonBody(request)))
        case 'rollback':   return sendJson(response, 200, await rollback(await readJsonBody(request)))
        default:           return sendJson(response, 400, { ok: false, error: 'unknown op' })
      }
    }
  }, 'self-iterate panel route')
))
```

**owner 校验（实测范式，来自 `dsh-purge-community/lib/owner-admission.js`）**

```ts
function allowOwnerRequest(ctx, request, response) {
  const connection = pickConnection(ctx)          // ctx.inject(['connection','connection.authentication'])
  if (!connection?.admit) return reject(response, 503, 'owner auth unavailable')
  const admission = connection.admit(request)
  if (admission?.rejection) return reject(response, admission.rejection === 401 || admission.rejection === 403 ? admission.rejection : 503, 'owner auth required')
  if (admission?.peer?.principal?.kind !== 'owner') return reject(response, 403, 'owner access required')
  return true
}
```

#### 3.4.4 模型侧工具

```ts
// surface/tools.ts
ctx.tools.register({
  name: 'self_iterate_review',
  description: '列出当前会话待审阅的自我迭代候选，或预览某个候选的变更集。只读。',
  parameters: z.object({
    action: z.enum(['list', 'preview']),
    candidateId: z.string().optional(),
  }),
  execute: async ({ action, candidateId }, { agent }) => { /* ... */ },
})

ctx.tools.register({
  name: 'self_iterate_propose',
  description: '基于本会话已发生的信号，提出一个改进候选（不自动应用）。',
  parameters: z.object({
    kind: z.enum(['prompt', 'skill', 'tool-description', 'preset', 'config']),
    summary: z.string(),
    targetId: z.string(),
    desiredValue: z.string(),
    evidence: z.array(z.string()),
  }),
  execute: async (input, { agent }) => { /* ... */ },
})
```

> **注意**：`self_iterate_apply` **不存在**。应用权永不交给模型（`user-actions.md`：*"An action that grants or confirms authority ... stays user-only"*）。

#### 3.4.5 斜杠命令

```ts
// surface/commands.ts
ctx.commands.register({
  name: 'iterate',
  description: '打开自我迭代控制台 / 预览待审候选',
  input: { hint: '[list|preview <id>|rollback <id>]' },
  handler: ({ agent, rawInput }) => { /* ... */ },
})
```

#### 3.4.6 Action Card 种类

```ts
// surface/approval.ts
ctx.actionCards.register({
  kind: 'self_iterate_candidate',
  details: z.object({
    candidateId: z.string(),
    summary: z.string(),
    targetType: z.string(),
    targetId: z.string(),
    diff: z.string(),
  }),
  verbs: ['approve', 'reject', 'dry-run'],
  checks: { global: true, writes: true },   // 写操作在只读会话被拒
  phases: ['awaiting_review'],
  handler: async ({ agent, cardId, verb, payload }) => { /* ... */ },
})
```

模型在回答末尾给出：

````markdown
```action-card
{"action":"self_iterate_candidate","title":"改进工具描述","brief":"...","details":{"candidateId":"...","summary":"...","targetType":"tool-description","targetId":"web_search","diff":"..."}}
```
````

### 3.5 存储 Schema

**域声明**（`ledger/domain.ts`）

```ts
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'

export const SELF_ITERATE_DOMAIN = defineDomain({
  name: 'self-iterate',
  version: 1,
  tables: {
    candidates: domainTable(candidateRecordSchema),
    journal:    domainTable(journalEntrySchema),
    signals:    domainTable(signalWindowSchema),
  },
  global: policyRecordSchema,   // 单例：模式、预算、禁止目标
})
```

**`candidates` 表**

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string (PK) | `cand_<ulid>` |
| `sessionId` | string | 归属会话 |
| `kind` | enum | `prompt` \| `skill` \| `tool-description` \| `preset` \| `config` \| `settings` |
| `targetType` | enum | 同 kind 的写入目标 |
| `targetId` | string | 目标标识（如 `web_search`、`standard`、`self-iterate#dsh-self-iterate`） |
| `summary` | string | 人读摘要 |
| `evidence` | string[] | 证据引用（事件 seq / 反馈 id） |
| `confidence` | number | 0–1 |
| `changeSet` | object | `ChangeSet` 全量（含 `ops`、`changeSetHash`） |
| `status` | enum | 见 §3.3.2 |
| `createdAt` | number | epoch ms |
| `decidedAt` | number? | |
| `decidedBy` | enum? | `user` \| `agent` \| `auto` |
| `journalId` | string? | 应用后的日志 id |
| `dryRunResult` | object? | dry-run 输出 |

**`journal` 表（追加-only）**

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string (PK) | `jrnl_<ulid>` |
| `candidateId` | string? | 关联候选 |
| `targetType` | enum | |
| `targetId` | string | |
| `op` | object | 单个 `ChangeOp` |
| `before` | unknown | 全量快照 |
| `after` | unknown | 全量快照 |
| `appliedAt` | number | |
| `appliedBy` | enum | `user` \| `agent` \| `auto` |
| `rolledBackAt` | number? | |
| `rollbackOf` | string? | 若本条是回滚，指向被回滚的 journal id |

**`signals` 表（可选缓存）**

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string (PK) | `<sessionId>:<windowStart>` |
| `sessionId` | string | |
| `windowStart` | number | |
| `windowEnd` | number | |
| `counts` | object | `{ turns, toolCalls, failures, retries, feedbackPos, feedbackNeg, commands }` |
| `derived` | object | `{ failureRate, retryRate, negativeFeedbackRate, ... }` |
| `updatedAt` | number | |

**`global` 槽（策略单例）**

| 字段 | 默认 | 说明 |
|---|---|---|
| `mode` | `confirm` | `off` \| `dry-run` \| `confirm` \| `auto` |
| `enabled` | `true` | 总开关 |
| `maxChangesPerWindow` | `5` | 漂移预算 |
| `windowMs` | `86400000` | 预算窗口（24h） |
| `cooldownMs` | `600000` | 同一 targetId 冷却（10min） |
| `allowedTargets` | `['prompt-section','skill','tool-description','plugin-config']` | 白名单 |
| `forbiddenTargets` | `['preset-standard','preset-cordis','@deepseek-ai/*']` | 黑名单 |
| `requireEvidence` | `true` | 候选必须带证据 |
| `llmDetectorEnabled` | `false` | 是否启用 LLM 归纳（耗 token） |

### 3.6 侧栏 UI 结构

#### 3.6.1 入口注册（已验证槽位契约）

```ts
// client/index.ts
export function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'locale')

  // ① 左侧入口栏图标
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
    { name: 'sidebar.panellist', id: 'self-iterate', order: 20,
      label: () => t('nav.label'), inject: () => ({ t }) },
    SelfIterateGlyph
  ))

  // ② 中央面板
  ctx.slots.inject('main', () => ctx.slots.register(
    { name: 'main', key: 'self-iterate', inject: () => ({ t }) },
    SelfIteratePanel
  ))

  // ③ 设置页（可选）
  ctx.slots.inject('settings.section', () => ctx.slots.register(
    { name: 'settings.section', id: 'self-iterate', order: 60,
      label: () => t('settings.label'), inject: () => ({ t }) },
    SelfIterateSettings
  ))

  // ④ 插件详情页配置（可选）
  ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register(
    { name: 'plugins.bundle.config', key: '@local/dsh-self-iterate', inject: () => ({ t }) },
    SelfIterateSettings
  ))
}
```

> 槽位事实（`cordis_inspect` 实测）：
> - `sidebar.panellist`：`list`，root，*"Global panel icons. Each list id addresses the matching main panel; the sidebar owns the button and resolves its label from list metadata."*
> - `main`：`keyed`，root，*"Central panel selected by sidebar entry id. The reserved `conversation` key hosts the Conversation; other keys receive no Session binding."*
> - `settings.section`：`list`，root，*"One settings page per list entry, rendered through the `settings.section.view` Factory."*

#### 3.6.2 面板布局

```
┌─ Self-iterate ──────────────────────────────────────────────────┐
│  [● 已启用]  模式: [关闭 ▾]        预算: 3/5 次 · 冷却中: 1     │
├─────────────────────────────────────────────────────────────────┤
│  ▌待审阅候选 (2)                                                │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ 🔧 工具描述 · web_search                                  │  │
│  │ "补充 HTTPS 超时与重试语义"                               │  │
│  │ 证据: 3 次失败 · 2 次重试 · 1 次负反馈                    │  │
│  │ [查看 diff]  [dry-run]  [采纳]  [拒绝]                    │  │
│  └───────────────────────────────────────────────────────────┘  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ 📄 提示词段落 · self-iterate                              │  │
│  │ "在长任务中优先使用 todo_write"                           │  │
│  │ [查看 diff]  [dry-run]  [采纳]  [拒绝]                    │  │
│  └───────────────────────────────────────────────────────────┘  │
├─────────────────────────────────────────────────────────────────┤
│  ▌信号时间线（近 24h）                                          │
│  ▁▂▅▃▇▂▄▆▃▅▂  (失败/重试/反馈 堆叠)                             │
├─────────────────────────────────────────────────────────────────┤
│  ▌迭代记录                                                      │
│  ✓ 14:22  tool-description/web_search   已应用  [回滚]          │
│  ✓ 11:05  prompt-section/self-iterate   已应用  [回滚]          │
│  ↩ 09:40  skill/pdf-forms               已回滚  [重放]          │
│  ✗ 08:12  preset/standard               已拒绝                  │
└─────────────────────────────────────────────────────────────────┘
```

**交互约束**

- 所有可见文本走 `ctx.locale.bind(NS)`，不硬编码。
- 主题用 `--dsw-alias-*` token，不写死颜色。
- 长操作（dry-run / 回滚）显示进度条。
- 危险操作（`auto` 升级、强制回滚）二次确认。
- 面板是**全局根作用域**，通过 `useSessions()` 选会话，再按 sessionId 拉数据。

### 3.7 文件 / 目录规划

```
dsh-self-iterate-plugin/                  # bundle 根（工作区）
├── package.json                          # dsh.bundle.patch + dsh.client + exports + files + engines.dsh
├── cordis.patch.yml                      # insert 行（host / client / preset）
├── icon.svg                              # 原创图标（≤256 KiB）
├── locale/
│   ├── en.json                           # meta.title / meta.description / meta.detail
│   └── zh.json
├── docs/
│   └── DETAIL.md                         # 详情页（≤1 MiB）
├── src/
│   ├── host/
│   │   ├── index.ts                      # apply(ctx, config) — 宿主入口
│   │   ├── config.ts                     # Config schema（schemastery）
│   │   ├── ledger/
│   │   │   ├── domain.ts                 # defineDomain('self-iterate', 1)
│   │   │   └── store.ts                  # 表 CRUD + journal append
│   │   ├── signals/
│   │   │   ├── projection.ts             # sessionProjections 单元
│   │   │   └── collector.ts              # 窗口聚合
│   │   ├── insight/
│   │   │   ├── taxonomy.ts               # 枚举 + zod schema
│   │   │   ├── detector.ts               # 规则检测器
│   │   │   └── llm-detector.ts           # 可选 LLM 归纳
│   │   ├── proposal/
│   │   │   ├── changeset.ts              # ChangeSet 类型 + 校验 + hash
│   │   │   ├── generator.ts              # 候选 → ChangeSet
│   │   │   └── diff.ts                   # 人读 diff
│   │   ├── apply/
│   │   │   ├── applier.ts                # 执行 + journal
│   │   │   ├── rollback.ts               # 回滚
│   │   │   └── targets/
│   │   │       ├── prompt.ts
│   │   │       ├── skill.ts
│   │   │       ├── preset.ts
│   │   │       ├── tool.ts
│   │   │       └── config.ts
│   │   ├── guard/
│   │   │   ├── policy.ts                 # 模式/预算/黑白名单/冷却
│   │   │   └── approval.ts               # action card 确认
│   │   └── surface/
│   │       ├── routes.ts                 # webServer 路由
│   │       ├── admission.ts              # owner 校验
│   │       ├── tools.ts                  # 模型工具
│   │       ├── commands.ts               # /iterate
│   │       └── prompt.ts                 # 可选提示词段
│   └── client/
│       ├── index.ts                      # apply() — 客户端入口
│       ├── sidebar-entry.tsx
│       ├── panel.tsx
│       ├── api.ts                        # fetch 封装
│       ├── locale.ts
│       └── components/
│           ├── ModeSwitch.tsx
│           ├── CandidateCard.tsx
│           ├── DiffView.tsx
│           ├── LedgerList.tsx
│           ├── SignalTimeline.tsx
│           └── RollbackButton.tsx
├── lib/                                  # 构建产物（host + client）
│   ├── index.js
│   └── client.js
└── test/
    ├── projection.spec.ts
    ├── detector.spec.ts
    ├── applier.spec.ts
    ├── rollback.spec.ts
    ├── policy.spec.ts
    └── routes.spec.ts
```

**`package.json` 关键片段**

```json
{
  "name": "@local/dsh-self-iterate",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./lib/index.js",
    "./client": "./lib/client.js",
    "./locale/*.json": "./locale/*.json",
    "./icon": "./icon.svg"
  },
  "files": ["lib", "cordis.patch.yml", "locale/*.json", "docs", "icon.svg"],
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "inject": [
        "@deepseek-ai/dsh-client-connection",
        "@deepseek-ai/dsh-client-runtime",
        "@deepseek-ai/dsh-client-locale",
        "@deepseek-ai/dsh-client-ui-slots"
      ]
    }
  },
  "engines": { "dsh": ">=0.3.0-rc.3 <0.4.0-0" }
}
```

**`cordis.patch.yml` 关键片段**

```yaml
- insert:
    - id: dsh-self-iterate
      name: '@local/dsh-self-iterate'
      inject: [storageDomain, sessionProjections, systemPrompt, tools, commands, webServer, actionCards, skills, agentPresets, configEditor, settings]
      config:
        enabled: true
        mode: confirm
        maxChangesPerWindow: 5
        windowMs: 86400000
        cooldownMs: 600000
        llmDetectorEnabled: false
```

### 3.8 File Mutation Manifest

| 文件 | 类型 | 单一职责 |
|---|---|---|
| `package.json` | `[NEW]` | bundle 清单：patch、client、exports、files、engines |
| `cordis.patch.yml` | `[NEW]` | Loader 行插入（host + client + preset） |
| `icon.svg` | `[NEW]` | 插件图标 |
| `locale/en.json` | `[NEW]` | 英文标题/描述/详情路径 |
| `locale/zh.json` | `[NEW]` | 中文标题/描述/详情路径 |
| `docs/DETAIL.md` | `[NEW]` | 插件详情页 |
| `src/host/index.ts` | `[NEW]` | 宿主入口，组装所有 effect |
| `src/host/config.ts` | `[NEW]` | Config schema |
| `src/host/ledger/domain.ts` | `[NEW]` | 域声明 |
| `src/host/ledger/store.ts` | `[NEW]` | 表 CRUD + 日志 |
| `src/host/signals/projection.ts` | `[NEW]` | 信号投影单元 |
| `src/host/signals/collector.ts` | `[NEW]` | 窗口聚合 |
| `src/host/insight/taxonomy.ts` | `[NEW]` | 候选/目标枚举与 schema |
| `src/host/insight/detector.ts` | `[NEW]` | 规则检测器 |
| `src/host/insight/llm-detector.ts` | `[NEW]` | 可选 LLM 归纳 |
| `src/host/proposal/changeset.ts` | `[NEW]` | 变更集类型与校验 |
| `src/host/proposal/generator.ts` | `[NEW]` | 候选 → 变更集 |
| `src/host/proposal/diff.ts` | `[NEW]` | diff 渲染 |
| `src/host/apply/applier.ts` | `[NEW]` | 执行 + 日志 |
| `src/host/apply/rollback.ts` | `[NEW]` | 回滚 |
| `src/host/apply/targets/*.ts` | `[NEW]` | 五类写入适配 |
| `src/host/guard/policy.ts` | `[NEW]` | 策略与预算 |
| `src/host/guard/approval.ts` | `[NEW]` | action card 确认 |
| `src/host/surface/routes.ts` | `[NEW]` | HTTP 路由 |
| `src/host/surface/admission.ts` | `[NEW]` | owner 校验 |
| `src/host/surface/tools.ts` | `[NEW]` | 模型工具 |
| `src/host/surface/commands.ts` | `[NEW]` | 斜杠命令 |
| `src/host/surface/prompt.ts` | `[NEW]` | 可选提示词段 |
| `src/client/index.ts` | `[NEW]` | 客户端入口，槽位注册 |
| `src/client/sidebar-entry.tsx` | `[NEW]` | 左栏图标 |
| `src/client/panel.tsx` | `[NEW]` | 中央面板 |
| `src/client/api.ts` | `[NEW]` | HTTP 客户端 |
| `src/client/locale.ts` | `[NEW]` | 本地化绑定 |
| `src/client/components/*.tsx` | `[NEW]` | 面板子组件 |
| `test/*.spec.ts` | `[NEW]` | 单元/集成测试 |

**不修改任何 shipped 包、不修改 profile patch、不修改会话日志格式。**

---

## 4. 🧪 验证协议与真相核验

### 4.1 自动化测试矩阵

| 层 | 测试 | 断言 |
|---|---|---|
| 投影 | `projection.spec.ts` | 给定事件序列，`apply` 折叠出正确窗口；不关心的事件返回同一引用 |
| 检测 | `detector.spec.ts` | 阈值触发/不触发；证据非空 |
| 变更集 | `changeset.spec.ts` | 非法 op 被拒；`changeSetHash` 稳定 |
| 应用 | `applier.spec.ts` | 每个 target 的 read/write/rollback 往返；幂等（重复应用 = noop） |
| 回滚 | `rollback.spec.ts` | before 写回；drift 检测；force 回滚 |
| 策略 | `policy.spec.ts` | 预算耗尽拒绝；黑名单拒绝；冷却生效；`off` 全拒 |
| 路由 | `routes.spec.ts` | 非 owner 403；未知 op 400；owner 200 |
| 集成 | `integration.spec.ts` | 端到端：事件 → 候选 → 采纳 → 应用 → 回滚 |

### 4.2 边界用例

- 会话日志为空 / 超长（>10 万事件）。
- 同一 targetId 并发候选。
- 回滚时目标已被手动修改（drift）。
- 技能目录不存在 / 只读。
- `configEditor` 不可用（非 profile 启动）。
- `connection` 服务缺失（CLI 启动）。
- 投影 `apply` 抛错（单元停止，其他单元继续）。
- 预算窗口跨天。

### 4.3 人工验收步骤

1. 安装 bundle，确认 **Plugins** 出现 `@local/dsh-self-iterate` 行，图标/标题/描述正确。
2. 新会话，左侧栏出现 `self-iterate` 入口；点击进入面板。
3. 面板显示「待审阅候选」为空、模式为 `confirm`。
4. 在会话中制造失败（如调用不存在的工具），再发一条负反馈。
5. 面板出现候选；点 `dry-run` 看输出；点「采纳」。
6. 验证目标实际改变（如工具描述更新）。
7. 在「迭代记录」点「回滚」，验证恢复。
8. 切到 `off`，验证不再产生候选。
9. 切到 `auto`，验证二次确认与预算限制。
10. 用非 owner 身份（如远程 peer）请求路由，验证 403。

---

## 5. 🔄 回滚策略与故障遏制

### 5.1 即时回滚路径（<60 秒，无数据丢失）

1. **单条回滚**：面板「迭代记录」点「回滚」→ `rollback(journalId)` → 写回 `before` → 追加一条 `rollbackOf` 日志。
2. **时间点回滚**：按 `appliedAt` 逆序回滚到指定时间。
3. **插件级回滚**：`plugin_manager` `set_plugin` `enabled:false` → 所有 effect 回收，写入机制停止；已应用改动保留在 domain，可重新启用后回滚。
4. **域级回滚**：`storageDomain` 的 domain 文件可直接从备份恢复（`$DSH_HOME` 下）。
5. **预设级回滚**：重新安装上一版 bundle patch。

### 5.2 熔断器（Circuit Breakers）

| 故障 | 熔断行为 |
|---|---|
| `storageDomain` 不可用 | 插件降级为只读：面板显示「存储不可用」，不产生候选 |
| `sessionProjections` 不可用 | 信号采集停止，面板显示「信号不可用」 |
| `webServer` 不可用 | 面板不可用，但工具/命令仍工作 |
| `configEditor` 不可用 | `plugin-config` 目标被拒，其他目标继续 |
| `skills` provider 未挂载 | `skill` 目标降级为「提示用户手动放置」 |
| LLM 归纳器超时 | 回退到规则检测器 |
| 预算耗尽 | 拒绝新候选，面板显示「预算已耗尽」 |
| 连续失败 ≥3 次 | 自动降级到 `dry-run`，通知用户 |

### 5.3 治理不变量（Governance Invariants）

1. **模型不能应用**：`self_iterate_apply` 工具不存在；应用只能由用户点击或 `auto` 模式（仍需策略通过）。
2. **每次写入都有日志**：无 journal 的写入视为 bug。
3. **每次回滚都有日志**：回滚本身也追加 journal。
4. **禁止目标永不被自动写入**：`forbiddenTargets` 在 `auto` 下也生效。
5. **预算不可透支**：`consumeBudget` 返回 false 时一律拒绝。
6. **owner 校验不可绕过**：路由第一行就是 `allowOwnerRequest`。

---

## 附：与 DSH 既有机制的对应关系（速查）

| 需求 | DSH 机制 | 实测依据 |
|---|---|---|
| 左侧入口 | `sidebar.panellist` + `main` | `cordis_inspect` Slots 目录 |
| 面板数据 | `ctx.webServer.register()` HTTP | `dsh-purge-community/lib/index.js:1684` |
| owner 校验 | `ctx.connection.admit()` | `dsh-purge-community/lib/owner-admission.js` |
| 信号折叠 | `ctx.sessionProjections.register()` | `dsh-session-projection/README.md` |
| 持久化 | `ctx.storageDomain.open()` | `dsh-storage-domain/README.md` |
| 用户反馈 | `messageFeedback` 投影 | `dsh-message-feedback/README.md` |
| 确认卡片 | `ctx.actionCards.register()` | `dsh-action-cards/README.md` |
| 斜杠命令 | `ctx.commands.register()` | `dsh-commands/README.md` |
| 提示词段 | `ctx.systemPrompt.section()` | Host Service 目录 |
| 技能 | `ctx.skills.register()` + `<dshHome>/skills` | `dsh-skill-filesystem/README.md` |
| 预设 | `ctx.agentPresets.register()` + bundle patch | `dsh-agent-preset-registry/README.md` |
| 配置持久化 | `ctx.configEditor.edit()` | `dsh-doc/references/configuration.md` |
| 模型工具 | `ctx.tools.register()` | Host Service 目录 |
| 设置页 | `settings.section` 槽 | `cordis_inspect` Slots 目录 |
| 插件详情配置 | `plugins.bundle.config` 槽 | `cordis_inspect` Slots 目录 |
| 先例 | `dsh-creation-recommendations` | 其 README 的「卡片确认 + 后台执行 + 回执 + 撤销」 |
