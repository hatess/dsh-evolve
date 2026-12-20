# 进化面板 · UI 设计说明

> 对象：`src/client/**`（面板、设置段、侧栏图标）
> 依据：`ARCHITECTURE.md` §3.6（信息架构与「聪明度」可视化）、`DEVELOPMENT-BLUEPRINT.md` P6
> 约束：信息架构不丢；可见文本走 `ctx.locale.bind`；样式只用 DSH 主题 token；HTTP 路由契约、数据来源、owner 校验、交互语义不变。

---

## 1. 视觉层级

三层，从「一句话答案」到「可核对的细节」：

| 层 | 内容 | 视觉手段 |
|---|---|---|
| **L1 结论** | 聪明度指数 SI、相对首个窗口的增量、一句结论（在变聪明 / 基本持平 / 在退步 / 样本不足） | 24px/600 数字 + 语义色增量 + 状态 chip；卡片位于内容列首屏 |
| **L2 证据** | 曲线、S1–S7 卡片、七阶段回路、置信度矩阵 | 13px/500 卡片标题 + 12px 正文 + 4px 计量条 + 热力格 |
| **L3 操作与审计** | 候选、经验库、改动日志 | 行式列表 + 次级按钮 + 行内确认 |

控制条（启用开关 / 模式 / 预算 / 冷却 / 范围 / 会话 / 刷新）常驻顶部，滚动时吸附；≤720px 时取消吸附，避免占掉视口。

## 2. 布局栅格

```
.si-scroll (滚动容器, scrollbar-gutter: stable)
├─ .si-topbar            吸附控制条, 0.5px 下边框
│  └─ .si-topbar-inner   max-width: 1080px + 2 × clamp(16px, 3vw, 32px)
└─ .si-content           同宽内容列, gap 16px, 底部 40px
   ├─ .si-card  ×7        section 卡片
   └─ .si-toast           sticky bottom, aria-live
```

- 内容列宽 `min(1080px, 100% - 2 × clamp(16px, 3vw, 32px))`，与 DSH 自带页面（Plugins / Schedule）同一套 `clamp()` 内边距写法。
- 卡片内边距 14×16px，≤720px 降为 12px。
- 指标网格 `repeat(auto-fit, minmax(146px, 1fr))`，≤520px 降为 118px。
- 置信度矩阵是真表格，`min-width: 540px` + 横向滚动包裹；首列 `position: sticky`。
- 行式列表（经验 / 日志）用 `grid-template-columns: 1fr auto`，窄屏折叠为单列，元信息换行。

## 3. 色彩与间距体系

**颜色只用主题 token。** 全部取自两处已核实来源：

1. `cordis_inspect → Theme.listTokens`（client）公布的 14 个可覆盖 token：
   `bg-base`、`bg-layer-1`、`bg-layer-2`、`bg-overlay`、`border-l1`、`border-l2`、`brand-primary`、`label-primary`、`label-secondary`、`state-error-primary`、`state-idle-primary`、`state-success-primary`、`state-warn-primary`、`specific-sidebar-fill`。
2. DSH 自带主题表 `dsh-client-ui-theme/src/styles/design-platform.css`（已内联进其 client bundle）中的同族 token：
   `label-tertiary`、`label-caption`、`label-primary-foreground`、`label-shimmer`、`border-l3`、`border-l4`、`interactive-bg-hover`、`interactive-bg-active`、`button-primary-fill`、`button-primary-hover`、`bg-module-platform`、`bg-skeleton`、`bg-mask-2`、`switch-thumb`、`state-business-primary`、`state-warn-label`、`markdown-code-block`。
   字体/圆角/动效来自同目录 `base.css`（`--dsw-font-*`、`--dsw-radius-*`、`--ds-transition-*`、`--ds-ease-in-out`），焦点环来自 `focus.css`（`--dsw-focus-ring-width`、`--dsw-focus-ring-color`）。

**语义映射**（不新造颜色，只做 token → 语义的固定对应）：

| 语义 | token |
|---|---|
| 变好 / 已解锁 / 改善 | `state-success-primary` |
| 变差 / 危险 / 回滚 | `state-error-primary` |
| 注意 / 待审阅 / 冷却 / 样本不足 | `state-warn-primary`、`state-warn-label` |
| 信息 / 观测中 / 链接 / 焦点 | `state-business-primary` |
| 中性 / 已回滚 / 无数据 | `state-idle-primary`、`label-tertiary`、`label-caption` |
| 主操作按钮 | `button-primary-fill` / `button-primary-hover` + `label-primary-foreground` |
| 悬停 / 按下 | `interactive-bg-hover` / `interactive-bg-active` |

透明度色只用 `color-mix(in srgb, <token> N%, transparent)` 从 token 派生，且**先写一条实色回退**再写 `color-mix`，无 `color-mix` 的引擎退化为实色而不是透明。

**间距**：4px 基准（4/6/8/10/12/16/20/24/40）。**圆角**：`--dsw-radius-xs/sm/md/lg`。**字号**：`--dsw-font-xxxs-11 / xxs-12 / xs-13 / s-14 / m-18 / xl-24`（含 `-strong-` 字重变体），不写裸 `font-size`。**动效**：`--ds-transition-duration(-fast)` + `--ds-ease-in-out`，并在 `prefers-reduced-motion: reduce` 下全部关闭。

## 4. 状态设计

| 状态 | 表现 |
|---|---|
| **加载中** | 骨架块 + 骨架网格 + 两条骨架行（`bg-skeleton` + `label-shimmer` 扫光），不是空白 |
| **请求失败** | 顶部 `role="alert"` 横幅 + 「重试」按钮，错误原文附在后面 |
| **无数据** | 每个区块一条 `si-empty`：一句结论 + 一句「怎么让它出现」；候选与回路额外带 CTA |
| **样本不足** | 指标卡显示 `—` + `n/门槛` + 「低于样本门槛」chip；SI 结论降级为「样本不足」 |
| **危险操作** | 行内 `si-confirm`（`role="group"` + 标题 + 后果说明 + 确认/取消）：切 auto、回滚、忘记经验。不用 `window.confirm`，也不静默执行 |
| **进行中** | 按钮 `aria-busy` + 禁用 + 文案不变；同一次操作期间该行的其它按钮一并禁用 |
| **已完成** | 底部 sticky toast（`role="status"` + `aria-live="polite"`），2.6s 自动消失；失败时用 error 色 |
| **禁用** | `opacity: .45` + `cursor: not-allowed` + `title` 说明原因（如已回滚条目的回滚按钮） |

## 5. 组件级改动清单

| 文件 | 改动 |
|---|---|
| `styles.ts`（新） | 唯一样式表（`.si-root` / `.si-scope` 作用域）+ `THEME_TOKENS` 允许清单 |
| `ui.tsx`（新） | `Card` `Btn` `Chip` `Meter` `Empty` `Confirm` `Switch` `Segmented` `Field` `KV` `Skeleton` |
| `format.ts`（新） | 百分比/带符号增量/热度分桶/相对时间/时长/枚举标签；只负责呈现，不判断指标 |
| `locale.ts` | 272 个 key（zh/en 完全对齐）；新增 `kind.*`、`target.*`、`layer.*`、`verdict.*`、`outcome.*`、`trend.*`、`direction.*`、`candidate.status.*`、`time.*`、`duration.*`、`hero.*`、`control.*`、`policy.*`；`t` 支持 `{name}` 插值 |
| `panel.tsx` | 重写布局：吸附控制条 + 内容列；新增**范围**（全部会话 / 当前会话）与**会话选择**；新增 `policy` 读取（启用开关 / 冷却 / 探索率 / 门槛）；新增窗口**归因**面板；新增 `propose` 动作；骨架加载；行内确认；`aria-live` toast |
| `SmartnessCurve.tsx` | 面积填充 + 基线虚线 + 网格 + 可键盘操作的点（`role="button"`、`tabindex`、Enter/Space）+ 选中引导线 + 空状态 |
| `MetricDashboard.tsx` | 卡片化：S 编号 + 名称 + 值 + 趋势箭头（仍由 Host `trends` 决定）+ 计量条 + `样本/门槛` + 方向提示（读 Host `directions`）+ 空状态 |
| `LoopStatus.tsx` | 七阶段流水线（序号 + 本地化名 + 队列数 + 连接箭头）+ 队列 chip 行 + 空闲空状态；阶段名仍走 `loop.stage.*` |
| `ConfidenceMatrix.tsx` | 由平铺列表改为**真透视表**：行 = targetId、列 = changeType、格 = 后验均值热力 + ✓/✗；行/列按证据排序；点格展开观测详情（层/均值/95% 区间/n/趋势/自动状态） |
| `ExperienceLibrary.tsx` | 层筛选（带计数）+ 搜索 + 显示已归档 + 后验计量条 + 证据数 + 来源 + 相对时间 + 行内「忘记」确认 + 截断提示 |
| `ChangeLedger.tsx` | 状态字形 + 本地化 targetType + 效果 ±X% + 指标 + n + P(改善) + 应用者 + 相对时间；可展开 before/after 快照；行内回滚确认；截断提示 |
| `DiffView.tsx` | 支持「值对」与「Host 试运行文本」两种输入；增/删/上下文分行着色；行内渲染，不挂到 `document.body` |
| `ModeSwitch.tsx` | 启用开关 + 模式分段控件 + 预算 chip 与计量条 + 冷却/探索/样本/门槛 chip + 当前模式后果说明；切 `auto` 前弹行内确认 |
| `settings.tsx` | 复用同一套皮肤（`.si-scope`），说明三个旋钮组与三层、回路 |
| `sidebar-entry.tsx` | 未改图形（已是 token 着色），仅沿用 |
| `index.ts` | `t` 类型改为 `Translate`（支持插值） |

## 6. 验证

`node scripts/check-ui.mjs`（`npm run check:ui`）在构建之后跑五项检查：

1. 两份字典 key 集合完全一致，且 `src/client` 用到的每个字面 key 都存在；动态前缀（`kind.`、`layer.`、`metric.`…）至少拥有一个 key。
2. `src/client` 引用的每个 `--dsw-*` / `--dsh-*` token 都在 `THEME_TOKENS` 允许清单内（注释不计）。
3. `src/client` 没有任何字面颜色（hex、`rgb()`/`hsl()`、颜色位置上的命名色）。
4. 用桩 React + 预置 Host 数据**真实渲染构建产物**：走 `apply(ctx)` 的槽位注册路径拿到面板组件，断言 7 张区块卡、7 张指标卡、7 个回路阶段、矩阵格、日志行、经验行、候选、曲线点、开关、分段控件都已渲染，并检查关键文案与效果值。
5. 再用**空数据**渲染一遍，断言 ≥7 个空状态都给出了引导文案。

另加一条样式与组件的一致性检查：样式表里每条类名都有组件使用，组件用到的每条类名都有规则。
