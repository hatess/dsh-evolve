# 验收报告 — `dsh-evolve`（v2 进化系统）

> 验收人：TestingRealityChecker（集成验收 / 现实性核查）
> 验收日期：2026-12-20
> 验收方式：**只读实测**。未修改任何源码、配置、profile；未 install / uninstall / enable / disable。
> 判定口径：默认「未达标」，只有证据充分才判「达标」。

---

## 0. 结论

# 未达标（NEEDS WORK）

**一句话**：主体功能是真的做出来了——102/102 测试通过、插件已激活、左右槽位已占用、HTTP 路由与 owner 闸门正常、三个已修 bug 确已修复且未复发；但**验收必测项里的「UI 守卫」命令本身是失败的（退出码 1，10 个问题）**，且**并发下漂移预算与冷却可以被完全绕过（实测 10/10 全部放行，预算上限 5）**，这两条都直接落在 §4 验收标准上，所以不能判达标。

| 维度 | 判定 |
|---|---|
| §4.1 可安装 | ✅ 通过 |
| §4.2 可运行 | ✅ 通过 |
| §4.3 闭环可验证 | ✅ 通过 |
| §4.4 安全边界 | ⚠️ **部分通过**（并发下「预算不可透支」不成立） |
| §4.5 可回滚 | ✅ 通过 |
| §4.6 测试 | ✅ 通过（102/102） |
| 必测项：UI 守卫 | ❌ **失败**（退出码 1） |
| 三个已修 bug 回归 | ✅ 全部修复且未复发 |

**放行建议**：修掉下面两个必修项（§5 的 F1、F2）后即可复验；其余为风险项，不阻塞放行但应记录。

---

## 1. 验收环境与方法

| 项 | 值 |
|---|---|
| 插件根目录 | `D:\work\dsh-evolve-plugin\` |
| 运行时 DSH 版本 | `0.3.0-rc.3`（`cordis_inspect → Runtime.getVersion` 实测） |
| `engines.dsh` 声明 | `^0.3.0-rc.3`（接受当前运行时） |
| Node | `v26.15.1` |
| Web GUI | `http://127.0.0.1:40237` |
| 运行态存储 | `C:\Users\ch\.dsh\storages\self_iterate.json`（17309 B，验收期间被外部写入过） |
| 运行日志 | `C:\Users\ch\.dsh\logs\desktop-next.log` |
| 验收脚本 | 全部放在插件目录之外（`D:\work\tmp\`），对插件只读 |

**方法说明（重要）**：验收中使用了插件自带的 `test/helpers/fake-domain.ts` 内存域。该 fake 域**不做 schema 校验**，因此凡是「靠真实 storage-domain 的 schema 才能挡住」的路径，fake 域会给出假阳性。本报告对每一条这类结果都做了二次判定（见 §6 的「假阳性澄清」），**不把 fake 域 artifact 当作缺陷上报**。

---

## 2. §4 六条验收标准逐条核对

### §4.1 可安装 —— ✅ 通过

| 检查 | 证据 |
|---|---|
| 插件行存在且已激活 | `plugin_manager list_plugins`：`{"entryId":"include:dsh-evolve","moduleName":"dsh-evolve","enabled":true,"fiberPhase":"active","patchId":"dsh-evolve"}` |
| 无加载失败 | 日志最后一条汇总：`plugins.summary {"reason":"plugins-changed","entries":266,"enabled":236,"active":236,"failed":0,"notLoaded":0,"pending":0}` |
| 标题/描述正确 | `locale/zh.json`：`meta.title="进化"`，`meta.description` 完整描述三层学习与 SI；`locale/en.json` 对齐 |
| 图标正确 | `icon.svg` 923 B，合法 SVG（`<svg xmlns=... viewBox="0 0 36 36" role="img" aria-label="Evolve">`），远小于 256 KiB |
| 详情页 | `docs/DETAIL.md` 4521 B（< 1 MiB） |
| 导出目标存在 | `package.json` 的 `exports` 四个目标（`lib/index.js`、`lib/client.js`、`locale/*.json`、`icon.svg`）全部存在 |

### §4.2 可运行 —— ✅ 通过

| 检查 | 证据 |
|---|---|
| 左侧入口栏被占用 | `cordis_inspect → client/Slots.listSubTree(root:'sidebar.panellist')` 的 occupants 含 `{"registrant":"Nv","id":"Evolve","order":20,"priority":0,"active":true}`（order 20 与蓝图一致） |
| 主面板槽位被占用 | `cordis_inspect → client/Slots.listSubTree(root:'main')` 的 occupants 含 `{"registrant":"Nv","key":"Evolve","priority":0,"active":true}`；`conversation` 仍归自带面板，未被顶掉 |
| 面板能渲染 | 用桩 React + 预置 Host 数据渲染构建产物：7 张区块卡、7 张指标卡、7 个回路阶段、矩阵格、日志行、经验行、候选、曲线点、开关、分段控件全部渲染（见 §5 F1 的「修正 stub 后」结果） |
| SI 曲线初始平坦 | 空域实测 `smartness()` → `windows=0`、`curve=[]`、全部 `trends="none"`，面板走 `hero.verdict.no-data` 分支 |
| S1–S7 仪表盘 | `metrics` 返回 `S1_TSR…S7_CPO` 七个键；`MetricDashboard` 渲染 7 张卡 |
| 置信度矩阵先验 0.5 | 运行态 `posteriors` 两条均为 `mean=0.5, ci95=[0.0100,0.9900], n=1, autoEligible=false`，即 Beta(1.5,1.5) 先验 |

### §4.3 闭环可验证 —— ✅ 通过

运行态 `self_iterate.json` 里躺着一条**真实跑通**的完整链路（不是测试夹具）：

```
候选 cand_a81f6877 (prompt-tweak/system-prompt, awaiting_review)
  → 改动 chg_c86c0904c871 (ops: prompt-section/system-prompt set)
  → 日志 jrnl_30bedebb (appliedBy=user, outcomeId=outc_9031d0a5)
  → 观测 outc_9031d0a5 status=measured, result={metric:S1_TSR, deltaPct:0, n:4, verdict:neutral}
  → 后验 prompt-tweak::system-prompt mean=0.5 n=1 autoEligible=false
```

第二条链路（`tool-strategy/token-budget`）同样跑通到 `measured`。`integration.spec.ts` 的「the loop runs end to end」亦通过。

**但要注意**：这两条 outcome 的 `deltaPct` 都是 `0`、`verdict` 都是 `neutral`，样本 `n=4`/`n=6` 都低于 `minSamples=5` 的可信线。也就是说**闭环「跑通了」，但「效果」还没真正被度量出来**——这是数据量问题，不是代码问题，列入风险项 R7。

### §4.4 安全边界 —— ⚠️ 部分通过

| 子项 | 判定 | 证据 |
|---|---|---|
| 非 owner 请求被拒 | ✅ | 真实 HTTP 探针：`GET /dsh-evolve/api?op=smartness` → **401**；`POST` → **401**；对照的乱路径 → **404**。401 来自 Host 的 `connection.admit` 拒绝（未认证），插件把 `rejection` 原样透传（`admission.ts:94-97`）。已认证的非 owner 走 `admission.ts:102` 返回 **403**；`connection` 不可用返回 **503**。三条路都 fail-closed。 |
| `self_iterate_apply` 不存在 | ✅ | `cordis_inspect → host/Tool.listTools` 全量工具里只有 `self_iterate_insights` 与 `self_iterate_propose`，**没有任何 apply 类工具**；`tools.ts:2-4` 注释明确「deliberately NO apply tool」 |
| 记忆层默认不 auto | ✅ | 三处一致：`config.ts:93` `memoryAutoAllowed: s.boolean().default(false)`；`domain.ts:511` policy `initial.memoryAutoAllowed: false`；运行态 `global.memoryAutoAllowed=false`。`policy.ts:68` 对 memory 层直接 `return false`。实测 PATH8：完美后验（mean 0.99, n 50）在 memory 层 `autoEligible=false`，同参数在 config 层 `true` |
| `forbiddenTargets` 在 auto 下也生效 | ✅ | 实测 PATH9：`mode=auto` + `appliedBy=auto` + `preset/preset-standard` → `{"ok":false,"err":"target is forbidden: preset/preset-standard"}`；`policy.ts:82-83` 在 auto 判定之前先查 forbidden |
| **预算不可透支** | ❌ **并发下不成立** | 实测 PATH1b：10 个并发 `applyChangeSet` 打同一目标，**10 个全部成功**，`journal=10`、`appliedInWindow=10`，而 `maxChangesPerWindow=5`。见 §5 F2 |

### §4.5 可回滚 —— ✅ 通过

| 检查 | 证据 |
|---|---|
| 单条回滚写回 `before` 并追加 journal | `rollback.spec.ts`：「rollback restores the before value and appends a compensating entry」通过；实测 PATH2：`before===undefined` 的条目回滚后 `action='delete'`，`latestJournalValue` 回到 `undefined` |
| 回滚不可重复 | 「rollback refuses an entry that is already rolled back」通过 |
| 未知条目被拒 | 「rollback refuses an unknown entry」通过 |
| 批量回滚按时间切 | 实测 PATH11：`rollbackSince(500)` 只回滚 1 条（`appliedAt>=500` 的那条），更早的不动 |
| 经验可 forget | 「forgetting removes exactly one entry」通过；`forgetExperience` 路由存在 |

### §4.6 测试 —— ✅ 通过

```
$ node --test "test/*.spec.ts"
ℹ tests 102   ℹ pass 102   ℹ fail 0   ℹ cancelled 0   ℹ skipped 0
ℹ duration_ms 1563.4047
```

---

## 3. 必测项逐条核对

| # | 必测项 | 判定 | 证据 |
|---|---|---|---|
| 1 | 构建 | ✅ | `node scripts/build.mjs` → `built lib/index.js (193753 bytes) and lib/client.js (155514 bytes)`，退出码 0 |
| 2 | 语法检查 | ✅ | `node --check lib/index.js` 退出 0；`node --check lib/client.js` 退出 0 |
| 3 | 构建可复现 | ✅ | 连跑两次，`lib/index.js` 与 `lib/client.js` 的 SHA256 完全一致；磁盘字节数 194578 / 163722，与验收前一致（见下方说明） |

> **关于构建日志里的体积数字**：`scripts/build.mjs:342` 打印的是 `host.length` / `client.length`，即 **JS 字符串长度（UTF-16 码元数）**，不是字节数。产物里含大量中文（UTF-8 每字 3 字节），所以磁盘上的真实字节数更大：`193753 字符 → 194578 字节`、`155514 字符 → 163722 字节`。**产物本身与验收前的文件字节数完全一致，构建是确定性的**，不存在「产物过期」问题。日志把字符数写成 `bytes` 是一处措辞小瑕疵，不影响产物。
| 4 | 全量测试 | ✅ | 102/102，见 §2 §4.6 |
| 5 | **UI 守卫** | ❌ | `node scripts/check-ui.mjs` → **退出码 1**，`UI guard failed with 10 problem(s)`，连跑 3 次结果一致。见 §5 F1 |
| 6 | 插件是否激活 | ✅ | `plugins.summary` 最后一条 `failed:0`；`list_plugins` 该行 `fiberPhase:"active"` |
| 7 | 左侧入口栏槽位 | ✅ | `Slots.listSubTree('sidebar.panellist')` → `Evolve` order 20 active |
| 8 | 主面板槽位 | ✅ | `Slots.listSubTree('main')` → `key:'Evolve'` active |
| 9 | HTTP 路由已注册 | ✅ | 未认证 GET/POST 均 **401**（不是 404）；乱路径才 404 |
| 10 | owner 闸门 | ✅ | 未认证 401 / 非 owner 403 / connection 不可用 503，全部 fail-closed |
| 11 | 模型侧无 apply 工具 | ✅ | 只有 `self_iterate_insights`、`self_iterate_propose` |
| 12 | 记忆层默认不 auto | ✅ | 见 §2 §4.4 |

---

## 4. 三个已修 bug 回归核对

### (a) journal 记录缺 `before` 键导致域打开失败 —— ✅ 已修复，且在生产态验证

**根因**：`before` 用 `z.unknown()` 声明时，Zod 4 仍要求**键必须存在**（`{}` 报 `expected nonoptional`）；而首次 `set` 一个从未有值的目标，`read()` 返回 `undefined`，JSON 序列化会把该键整个丢掉。

**修复**：`src/host/ledger/domain.ts:220-225`
```ts
// `z.unknown()` alone still requires the KEY to be present (Zod 4 reports
// `expected nonoptional` for `{}`), and a first `set` on a target that never
// had a value reads `undefined`, which JSON serialization drops. Both fields
// are therefore optional so a stored record written before this fix loads.
before: z.unknown().optional(),
after: z.unknown().optional(),
```

**证据（三重）**：
1. 日志里留着当年的现场：`DomainError: domain 'self_iterate': stored record 'jrnl_30bedebb-…' in table 'journal' does not match its schema … path:["before"] … expected nonoptional, received undefined`，随后 `plugin.recovered`。
2. **当前运行态里就躺着两条没有 `before` 键的记录**（`jrnl_30bedebb`、`jrnl_c018a03`，`before=ABSENT`），而插件现在是 `failed:0`、槽位 active——**域在带着这种记录的情况下正常打开了**，这就是修复生效的直接证据。
3. 单测覆盖三种形态：「a journal record with no before key parses and reads before as undefined」「…no after key parses too」「…carries both values still parses」全绿。

**回滚侧也配套**：`rollback.ts:48` `action: entry.before === undefined ? 'delete' : 'set'`——`before` 缺失时回滚是「删除」而不是「写回 undefined」，语义正确。实测 PATH2 通过。

### (b) `defineTool` 的 `parameters` 写成 JSON Schema 导致工具注册失败 —— ✅ 已修复

**修复**：`src/host/surface/tools.ts:24-52` 把 `parameters` 写成**参数映射**（`{ view: { type:'string', required:true, enum:[…] }, … }`），而不是 JSON Schema 根（`{ type:'object', properties:{…}, required:[…] }`）。

**证据**：
1. 单测「the insights tool declares its parameter map, not a JSON Schema root」通过；「both model-facing tools register without a schema error」通过。
2. `cordis_inspect → host/Tool.listTools` 里两个工具都带着**由 Host 正确转出的 JSON Schema**（`self_iterate_insights.parameters.properties.view.enum = [metrics,candidates,confidence,experiences,loop]`；`self_iterate_propose.parameters.properties.expected.properties.minDeltaPct` 等），说明注册成功且参数被正确投影。

### (c) 策略 `allowedTargets` 写成不存在的 `strategy` 导致「target type is not allowed」 —— ✅ 已修复

**修复**：`src/host/ledger/domain.ts:418` `TARGET_ALIASES = { strategy: 'tool-strategy' }`，`sanitizePolicy()`（`domain.ts:439-457`）把别名重写、丢掉非法值、补上 `skill`、盖上 `policyVersion: 2`。

**证据（三重）**：
1. 日志现场：`[Evolve] policy repaired: remapped strategy->tool-strategy; added skill`。
2. **当前运行态**：`global.allowedTargets` 含 `tool-strategy` 与 `skill`，**不含 `strategy`**，`policyVersion=2`。
3. 单测「a stored policy with the strategy alias is repaired to tool-strategy + skill」「an illegal allowedTargets value is filtered out」「a conforming policy is not rewritten」全绿；实测 PATH6 用 `{allowedTargets:['strategy','prompt-section','not-a-real-target']}` 写入后读回 `["tool-strategy","prompt-section","skill"]`。

---

## 5. 失败项与复现步骤

### F1（必修）UI 守卫脚本自身失败 —— `node scripts/check-ui.mjs` 退出码 1

**实测**（连跑 3 次，结果完全一致）：
```
$ node scripts/check-ui.mjs
· locale keys: 272 (zh 272)
· theme tokens allowlisted: 52, referenced: 52
· client modules scanned: 18
· stylesheet classes: 124, used: 124
· rendered 122 class names, 27725 characters of text
· empty states: 27725 characters of guidance

UI guard failed with 10 problem(s):
  ✗ panel: expected 7 metric cards, saw 0
  ✗ panel: expected 7 loop stages, saw 0
  ✗ panel: the confidence matrix rendered no cells
  ✗ panel: the ledger rendered no rows
  ✗ panel: the experience library rendered no rows
  ✗ panel: the candidate list did not render
  ✗ panel: the curve rendered no points
  ✗ panel: the metric keys did not render
  ✗ panel: the measured effect did not render
  ✗ panel: the smartness value did not render
[exit code: 1]
```

**根因（已定位到行）**：**不是面板坏了，是守卫脚本自己的 `fetch` 桩不完整。**

`scripts/check-ui.mjs:381-385` 与 `:462-465` 的桩只返回 `{ json: async () => payload }`，**没有 `text()`、`ok`、`status`、`statusText`**。而 `src/client/api.ts:53-74` 的 `readResult()` 会先 `await response.text()`（抛错被吞成 `''`），再走 `!response.ok` → `statusError(response.status, response.statusText)`；`status` 是 `undefined`，落到 `api.ts:40` 的 `statusText.trim()` → **抛 `Cannot read properties of undefined (reading 'trim')`**。这个异常被 `panel.tsx:241-242` 的 `catch` 捕获，写进 `state.error`，于是面板渲染出顶部错误横幅 + 全部空状态——守卫看到的「0 张指标卡」就是这么来的。

**证明（把桩补成真正的 `Response` 后重跑）**：把 `check-ui.mjs` 复制到 `D:\work\tmp\check-ui-fixed.mjs`，只改两处 `fetch` 桩为 `new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } })`，其余一字未动：
```
· rendered 309 class names, 30083 characters of text
· empty states: 27818 characters of guidance

UI guard passed.
```
**309 个类名 / 30083 字符**（原失败态只有 122 / 27725），说明面板在数据到达后**确实**渲染出了 7 张指标卡、7 个回路阶段、矩阵格、日志行、经验行、候选、曲线点、`S1_TSR`、`+6.2%`、`0.72`。

**影响**：这条命令是蓝图 P2/P6 的交付物、也是本次验收的必测项，它现在**恒失败**。更糟的是它会**掩盖真实的渲染回归**——将来面板真的渲染不出东西时，守卫会给出同样的 10 条报错，无法区分。

**复现**：`cd D:\work\dsh-evolve-plugin && node scripts/check-ui.mjs; echo $?` → `1`。

**建议修法**（一行级）：把两处 `fetch` 桩换成返回真实 `Response`（Node 18+ 全局有），或在 `readResult` 里对 `statusText` 做 `?? ''` 兜底。前者更对——桩应该模拟 `Response` 契约，而不是模拟一个不存在的简化版。

---

### F2（必修，高风险）并发下漂移预算与冷却可被完全绕过

**实测**（`D:\work\tmp\adversarial2.spec.ts` 的 PATH1b）：
```
PATH1b: {"ok":10,"journal":10,"inWindow":10,"budgetMax":5}
✖ PATH1b ten concurrent approvals vs a budget of 5
  AssertionError: budget of 5 exceeded: 10 applications succeeded
```

**根因**：`applyChangeSet`（`src/host/apply/applier.ts:62-102`）是**无锁的 check-then-act**：
1. `evaluateGate()`（`applier.ts:68-78`）同步读 journal，判定 `budgetAvailable` / `cooldownActive`；
2. 然后 `await target.write(op)`（`applier.ts:86`）——**这里让出事件循环**；
3. 再 `await env.ledger.appendJournal(...)`（`applier.ts:89`）才把记录落盘。

两个并发调用都在第 1 步读到「预算还有余量、目标不在冷却」，然后都走到第 3 步，于是**两条都写进去了**。`routes.ts:31-47` 的 handler 是 `async` 且**没有任何互斥/串行化**，`loop.ts:93-120` 的 `approveCandidate` 也**不检查候选状态**（`PATH1c` 证明：顺序二次采纳会被冷却挡住，但并发就挡不住）。

**可达性**：两个标签页同时点「采纳」、双击、或脚本并发 POST `/dsh-evolve/api` 的 `op:"approve"`，都能触发。面板自身的 `busy` 标志只能防住**同一次渲染内**的连点，防不住并发请求。

**影响**：
- §4.4 的「预算不可透支」在并发下不成立（实测 10 条 vs 上限 5）；
- 冷却失效 → 同一目标被连续改两次，`latestJournalValue` 取最后一条，回滚语义变得难以预测；
- 架构不变量「每次应用恰好留下 1 条 journal + 1 条 outcome」在并发下变成 2 条。

**复现**：见 `D:\work\tmp\adversarial2.spec.ts` PATH1b（`Promise.all` 10 个 `applyChangeSet`）。

**建议修法**：在 `applyChangeSet` 入口加一把 per-ledger 的串行 promise 链（`let tail = Promise.resolve()`），把「判定 + 写入 + 落盘」整段包进去；或至少在 `evaluateGate` 之后、`appendJournal` 之前做一次「二次确认」（重新读 journal 再判一次预算/冷却）。

---

## 6. 主动发现的失败路径（实测）

> 要求至少 3 条「开发者没想到的失败路径」。实际构造并实测了 **13 条**（PATH1–PATH13、PATH1b–PATH26），下表是结论。

| # | 失败路径 | 预期 | 实际 | 判定 |
|---|---|---|---|---|
| PATH1 | 并发重复采纳同一目标 | 冷却/预算挡住第二条 | **两条都成功**（journal=2, outcomes=2） | ❌ 见 F2 |
| PATH1b | 10 并发 vs 预算 5 | ≤5 成功 | **10 全成功** | ❌ 见 F2 |
| PATH1c | 顺序二次采纳同一候选 | 第二次被拒 | 第二次 `target is inside its cooldown` | ✅ |
| PATH2 | 回滚 `before` 缺失的条目 | 删除目标、不写 undefined | `action='delete'`，有效值回到 `undefined` | ✅ |
| PATH3 | 回滚后重放同一改动 | 可重放 | 过了冷却后重放成功 | ✅ |
| PATH4b | 空域首次运行 | 不崩、SI 有值 | 不崩；`si=0.35`、`windows=0`、全 `trends="none"` | ⚠️ 见 R3 |
| PATH5 | 预算边界（第 6 条） | 第 6 条被拒 | `[true×5, false]`，理由 `drift budget exhausted` | ✅ |
| PATH6 | 策略被改坏（别名+非法值） | 修复而非致命 | 读回 `["tool-strategy","prompt-section","skill"]` | ✅ |
| PATH7 | journal 出现未知 `targetType` | 被跳过 | fake 域下**未被跳过** | ⚠️ 假阳性，见下 |
| PATH8 | 记忆层完美后验 | 仍不 auto | `autoEligible=false`（config 层同参数为 `true`） | ✅ |
| PATH9 | auto 模式 + forbidden 目标 | 拒绝 | `target is forbidden: preset/preset-standard` | ✅ |
| PATH10 | 冷却是否按目标隔离 | 不同目标互不影响 | 两个不同 target 都成功 | ✅ |
| PATH11 | `rollbackSince` 时间切 | 只回滚 cutoff 之后的 | 只回滚 1 条 | ✅ |
| PATH12 | auto 但无后验 | 拒绝 | `posterior does not unlock auto for this layer` | ✅ |
| PATH19 | 冷却边界（恰好等于 cutoff） | 不算在冷却内 | `atCutoff=false, justInside=true` | ✅ |
| PATH20 | 预算窗口边界 | 恰好等于 cutoff 不计入 | `atCutoff=0, justInside=1` | ✅ |
| PATH21 | `set-policy` 写入垃圾值 | 被 schema 挡住 | fake 域下 `mode='bogus'`、`maxChangesPerWindow=-5` 原样落库 | ⚠️ 假阳性，见下 |
| PATH22 | 经验库缺 `query`/`items` | 不抛 | `query=undefined` → `Cannot read properties of undefined (reading 'trim')`；`items=undefined` → `…reading 'filter'` | ⚠️ 见 R4 |
| PATH23 | 重复 `propose` | 不重复建候选 | 第二次创建 0 条 | ✅ |
| PATH24 | `confirm` 模式下 `runAuto` | 空操作 | `{proposed:0, applied:0}` | ✅ |
| PATH25 | 空域 `measureNow` | 不崩 | `{measured:0, posteriors:0, experiences:0}` | ✅ |
| PATH26 | 回滚未知 `targetType` 的条目 | 返回可读错误 | 抛 `Cannot read properties of undefined (reading 'reversible')` | ⚠️ 不可达，见 R5 |

### 假阳性澄清（重要，避免误判）

- **PATH7 不是缺陷**：`journalSchema.targetType = targetSchema = z.enum(TARGET_TYPES)`（`domain.ts:120,217`），真实 storage-domain 会用 `invalidRecords: 'backup-and-skip'` 把这种记录备份并跳过。fake 域不校验 schema，所以它「留下来了」。**真实系统里这条路径不存在。**
- **PATH21 不是缺陷**：`policySchema` 里 `mode: z.enum(['off','dry-run','confirm','auto'])`、`maxChangesPerWindow: z.number().int().nonnegative()`（`domain.ts:382,392`），真实域在写 `global` 时会校验，垃圾值会被拒（路由 catch 后返回 400）。fake 域不校验，才出现「原样落库」。
- **PATH26 不可达**：`targetType` 被 schema 枚举挡住，而 `createTargetRegistry()` 会为每个 `TargetType` 建适配器（缺一个就抛），所以 `env.targets[entry.targetType]` 在真实系统里必有值。这只是一处**防御性缺口**，不是可达缺陷。

---

## 7. 风险项

| # | 风险 | 级别 | 说明 |
|---|---|---|---|
| R1 | 并发下预算/冷却失效 | **高** | 即 F2。架构不变量「预算不可透支」在并发下不成立 |
| R2 | 运行态策略当前是 `mode: "auto"` | 中 | shipped 默认是 `confirm`（`cordis.patch.yml:15`、`config.ts:75`），但运行态 `global.mode="auto"`。当前两条后验都 `autoEligible=false`，所以暂时不会自动写入；一旦某格后验达标，就会**不问自改**。建议验收后确认这是有意为之 |
| R3 | 首次运行 SI 显示 `0.35` 而非 `0` | 低 | 空域实测 `si=0.35`：全零指标下 S4_ERR/S5_CD/S7_CPO 是「越低越好」，取反后变成 1，权重和 0.15+0.10+0.10=0.35。面板会同时显示「还没有窗口」chip，但数字本身容易被读成「已经 35% 聪明」。另外守卫的空数据 fixture 硬编码 `si: 0`，**与真实路由返回值不一致**，所以守卫测不出这个差异 |
| R4 | 经验库对缺省 prop 不设防 | 低 | `ExperienceLibrary.tsx:74` `props.query.trim()`、`:76` `props.items.filter()`。面板总是传字符串/数组，所以**当前不可达**；但任何新调用方漏传就会整块崩 |
| R5 | `rollbackJournal` 对未知 `targetType` 抛 TypeError | 低 | `rollback.ts:44-45` 先 `env.targets[entry.targetType]` 再读 `.reversible`，没有兜底。当前被 schema 挡住不可达，属防御性缺口 |
| R6 | 守卫脚本的 `fetch` 桩不完整 | 中 | 即 F1。它现在恒失败，且会掩盖真实回归 |
| R7 | 两条真实 outcome 都是 `neutral / 0%` | 观测 | 闭环跑通了，但 `n=4`/`n=6` 低于 `minSamples=5` 的可信线，`deltaPct=0`。**「效果度量」这条链还没有在真实数据上产出过非中性结论**，统计显著性路径（Beta-Binomial / 混淆 / 过期）只被单测覆盖，没有被真实数据验证 |

---

## 8. 无法验证项

| # | 项目 | 为什么无法验证 |
|---|---|---|
| U1 | 存储文件整体损坏（非法 JSON） | 需要破坏 `C:\Users\ch\.dsh\storages\self_iterate.json` 才能触发；只读验收下不做。已验证的是**单条记录**坏掉时的 `backup-and-skip`（日志有现场、单测有覆盖） |
| U2 | 真实浏览器里的面板交互（点采纳 / dry-run / 回滚 / 切模式 / 行内确认） | 需要 owner 会话 + 浏览器自动化。本次用**桩 React 真实渲染构建产物**（走 `apply(ctx)` 的槽位注册路径）+ **真实 HTTP 探针**替代；渲染层证据充分，但「点击后 DOM 是否按预期变化」未在真浏览器里跑 |
| U3 | 真实并发 HTTP 请求绕过预算 | 单元级已复现（10/10）。未对真实路由发并发写请求，因为那会**改动运行态**（真写 prompt-section / strategies），超出只读验收边界 |
| U4 | 跨会话经验注入（`agent.inject`） | 需要开新会话并让真实 agent 跑起来，观察注入的 message。本次只验证了 `renderMemory` / `renderCapability` 的渲染函数与 `skills.registerProvider` 的注册路径 |
| U5 | 效果度量的统计显著性 | 现有真实数据 `n=4`/`n=6`、`deltaPct=0`，不足以触发显著性/混淆/过期分支。这些只被单测覆盖 |
| U6 | `install_bundle` 返回 `applied` | 本次验收**禁止** install/uninstall/enable/disable。改用 `list_plugins` 的 `fiberPhase:"active"` + 日志 `plugin.enable … "application":"applied"` 作为等价证据 |

---

## 9. 证据索引

**命令与输出**
- `node scripts/build.mjs` → `built lib/index.js (193753 bytes) and lib/client.js (155514 bytes)`，exit 0；二次构建 SHA256 一致
- `node --check lib/index.js` / `lib/client.js` → exit 0
- `node --test "test/*.spec.ts"` → `tests 102 / pass 102 / fail 0`
- `node scripts/check-ui.mjs` → **exit 1，10 problems**（3 次一致）
- `node D:\work\tmp\check-ui-fixed.mjs` → `UI guard passed.`（309 class names / 30083 chars）
- `node --test D:\work\tmp\adversarial.spec.ts` → 13 tests，10 pass / 3 fail（PATH1、PATH4 断言错、PATH7 fake 域）
- `node --test D:\work\tmp\adversarial2.spec.ts` → 11 tests，7 pass / 4 fail（PATH1b、PATH21 fake 域、PATH22 导入方式、PATH26 不可达）
- `node D:\work\tmp\path22.mjs` → `query=undefined: THREW Cannot read properties of undefined (reading 'trim')`

**cordis_inspect**
- `host/Runtime.getVersion` → `0.3.0-rc.3`
- `client/Slots.listSubTree('sidebar.panellist')` → occupant `Evolve` order 20 active
- `client/Slots.listSubTree('main')` → occupant `key:'Evolve'` active
- `host/Tool.listTools` → 仅 `self_iterate_insights`、`self_iterate_propose`

**HTTP 探针（真实运行态）**
- `GET /dsh-evolve/api?op=smartness` → **401**
- `POST /dsh-evolve/api` → **401**
- `GET /dsh-evolve/api-nope` → **404**

**日志（`C:\Users\ch\.dsh\logs\desktop-next.log`）**
- `plugins.summary {…"failed":0,"active":236,"enabled":236…}`（最后一条）
- `DomainError: … table 'journal' … path:["before"] … expected nonoptional` → 随后 `plugin.recovered`（bug a 的现场与修复）
- `[Evolve] policy repaired: remapped strategy->tool-strategy; added skill`（bug c 的现场与修复）
- `Plugin enable include:dsh-evolve: applied … "application":"applied"`

**运行态（`C:\Users\ch\.dsh\storages\self_iterate.json`）**
- 表计数：candidates 6 / changes 6 / journal 2 / outcomes 2 / posteriors 2 / strategies 1 / 其余 0
- `global.mode="auto"`、`global.memoryAutoAllowed=false`、`global.policyVersion=2`
- `global.allowedTargets` 含 `tool-strategy`、`skill`，不含 `strategy`
- 两条 journal 记录 `before` 键**缺失**（bug a 修复后的生产态证据）
- 两条 outcome 均 `measured`，`verdict=neutral`，`deltaPct=0`，`n=4`/`n=6`
- 两条 posterior 均 `mean=0.5, n=1, autoEligible=false`

**关键源码位置**
- `src/host/ledger/domain.ts:220-225`（bug a 修复）、`:120,217`（targetType 枚举）、`:382,392`（policy schema）、`:418,439-457`（bug c 修复）
- `src/host/surface/tools.ts:24-52`（bug b 修复）
- `src/host/apply/applier.ts:62-102`（F2 的 check-then-act）
- `src/host/surface/routes.ts:31-47`（无互斥的 async handler）
- `src/host/apply/rollback.ts:44-48`（R5 与 `before` 缺失语义）
- `src/client/api.ts:40,53-74`（F1 的触发点）
- `scripts/check-ui.mjs:381-385,462-465`（F1 的根因）
- `src/client/components/ExperienceLibrary.tsx:74,76`（R4）

---

## 10. 放行清单

**必修（修完即可复验）**
1. **F1**：修 `scripts/check-ui.mjs` 的 `fetch` 桩（返回真实 `Response`），让 `node scripts/check-ui.mjs` 退出 0。
2. **F2**：给 `applyChangeSet` 加串行化（或二次确认），让并发下的预算与冷却真正生效。

**建议修（不阻塞放行）**
3. R2：确认运行态 `mode:"auto"` 是否有意；若不是，切回 `confirm`。
4. R3：空域 SI 要么归零、要么在 UI 上明确标注「无数据基线 0.35」；同时把守卫的空数据 fixture 改成与真实路由一致。
5. R4/R5：给 `ExperienceLibrary` 与 `rollbackJournal` 加缺省兜底。

**复验要求**：修完后重跑 `node scripts/build.mjs`、`node scripts/check-ui.mjs`、`node --test "test/*.spec.ts"`，并补一条**并发采纳**的回归测试（`Promise.all` 10 个，断言成功数 ≤ `maxChangesPerWindow`）。

---

*报告结束。本报告所有结论均可由 §9 的命令与文件复现；未采信任何开发者自述。*
