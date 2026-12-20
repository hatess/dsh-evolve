# 发布指南

把 `dsh-evolve` 发布到 npm、开源到 GitHub、并投稿到 DSH 插件市场。
**这三步需要你自己的账号**，我无法代做；下面每条命令都可以直接复制，把尖括号里的占位符换成你的值。

发布前请先替换这些占位符：

| 占位符 | 换成 | 出现在哪里 |
|---|---|---|
| `AUTHOR_NAME` | 你的名字或组织名 | `LICENSE`、`package.json` 的 `author` |
| `OWNER` | 你的 GitHub 用户名 | `package.json` 的 `homepage` / `repository` / `bugs`、`market/.../OWNER__dsh-evolve.yml`、`README.md` 的徽章链接（如有） |
| `AUTHOR_EMAIL` | 你的邮箱（可选） | `package.json` 的 `author`，如果写成 `名字 <邮箱>` |

建议先全局搜一遍确认没有漏：

```bash
grep -rn "AUTHOR_NAME\|OWNER" --include="*.json" --include="*.md" --include="*.yml" --include="LICENSE" .
```

---

## 第 0 步：本地自查（先跑通再发布）

```bash
npm run build
npm run check:ui
npm test
npm pack --dry-run
```

`npm pack --dry-run` 应该列出 `lib/`、`cordis.patch.yml`、`locale/`、`docs/`、`icon.svg`、`LICENSE`、`README.md`。
如果少了，说明 `package.json` 的 `files` 没覆盖到。

---

## 第 1 步：发布到 npm

```bash
npm login
npm whoami
npm publish --access public
```

- `prepublishOnly` 会自动跑 `npm run build`，所以发布的 `lib/` 一定是新的。
- 包名是 `dsh-evolve`（不是 scope 包），`--access public` 可以省略，但加上更明确。
- 发完在 https://www.npmjs.com/package/dsh-evolve 确认版本号。

### 坑：刚发布的版本，pnpm 可能装不到

pnpm 会缓存 registry 的元数据。**新发布 24 小时内的版本，`pnpm add dsh-evolve` 可能解析不到**，报 `No matching version found`。

应对：

```bash
# 明确写版本号，绕过「取最新」的解析
pnpm add dsh-evolve@2.0.0

# 或者清掉 metadata 缓存再试
pnpm store prune
```

如果你是自己 profile 里测试，最稳的是继续用本地链接：

```bash
pnpm add link:D:/work/dsh-evolve-plugin
```

---

## 第 2 步：开源到 GitHub

先登录（这一步必须你来做）：

```bash
gh auth login
```

按提示选 GitHub.com → HTTPS → 浏览器或粘贴 token。

然后**一条命令建仓并推送**（在插件根目录执行）：

```bash
gh repo create <your-github-user>/dsh-evolve --public --source=. --remote=origin --push
```

这条命令会：建公开仓库 → 加 `origin` 远程 → 把当前分支推上去。

如果仓库已经建好了，只推送：

```bash
git remote add origin https://github.com/<your-github-user>/dsh-evolve.git
git branch -M main
git push -u origin main
```

### 加 `dsh-plugin` topic（市场 CI 会查）

```bash
gh repo edit <your-github-user>/dsh-evolve --add-topic dsh-plugin
```

或者在仓库页面的 **About → Topics** 里手动加 `dsh-plugin`。

### 等满 1 天

市场 CI 会检查仓库创建时间，**创建不满 1 天的仓库会被拒**。建完仓至少等 24 小时再投稿。

---

## 第 3 步：投稿到插件市场

市场列表来自社区精选仓库 `awesome-dsh-plugin/awesome-dsh-plugin`，投稿方式是**一个 PR 只加一个文件**。

本插件已经准备好了条目文件：

```
market/awesome-dsh-plugin/data/plugins/OWNER__dsh-evolve.yml
```

把 `OWNER` 改成你的 GitHub 用户名，然后：

```bash
# 1. fork 市场仓库
gh repo fork awesome-dsh-plugin/awesome-dsh-plugin --clone
cd awesome-dsh-plugin

# 2. 把你的条目文件放进 data/plugins/
cp /path/to/dsh-evolve-plugin/market/awesome-dsh-plugin/data/plugins/<your-github-user>__dsh-evolve.yml data/plugins/

# 3. 提交并推送
git add data/plugins/<your-github-user>__dsh-evolve.yml
git commit -m "Add dsh-evolve"
git push -u origin add-dsh-evolve

# 4. 开 PR
gh pr create --repo awesome-dsh-plugin/awesome-dsh-plugin \
  --title "Add dsh-evolve" \
  --body "Adds dsh-evolve: records how the agent performs, proposes concrete improvements to its prompt, tools, skills and memory, and measures whether each change actually helped."
```

**一个 PR 只加一个文件。** 不要顺手改别的条目。

### 本地跑一遍市场 CI 的校验

```bash
git clone https://github.com/awesome-dsh-plugin/awesome-dsh-plugin
cd awesome-dsh-plugin
npm ci
node scripts/generate-readme.mjs
```

`generate-readme.mjs` 跑的是和 CI 同一套条目校验（字段完整性、分类合法性、描述格式、仓库是否存在、topic、创建时间）。本地过了，CI 基本就过。

---

## 常见坑

### 1. pnpm 不装 24 小时内发布的新版本

见第 1 步。写明确版本号，或 `pnpm store prune`。

### 2. 带构建脚本的依赖会卡住整个 profile

pnpm 默认不执行依赖的安装脚本；如果某个依赖需要构建脚本，安装时可能长时间挂起，**整个 profile 都起不来**。

本插件只有 `zod` 一个运行时依赖，没有构建脚本，所以不会有这个问题。
如果你以后加了带 `postinstall` 的依赖：

- 优先换成纯 JS 的替代品；
- 或者在 profile 的 `package.json` 里用 `pnpm.onlyBuiltDependencies` 显式白名单，并确认它真的能跑完。

### 3. 描述夸大会被打回

市场会拿 `description` 和代码核对。**只写代码里真实存在的功能**。

本插件的描述是：

> Records how the agent performs, proposes concrete improvements to its prompt, tools, skills and memory, and measures whether each change actually helped before it becomes a habit.

每个分句都能在代码里找到对应实现（`metrics/`、`proposal/`、`apply/`、`outcomes/`）。不要加「最聪明」「零配置」「革命性」这类词。

### 4. YAML 描述里含 `: ` 必须加引号

YAML 里 `description.en: Records ...` 这种写法，如果值里出现冒号加空格（`: `），会被解析成嵌套映射而报错。

两种写法都安全：

```yaml
description:
  en: "Records how the agent performs: seven metrics."
  zh: "记录智能体的表现：七个指标。"
```

或者用块标量：

```yaml
description:
  en: >-
    Records how the agent performs, proposes concrete improvements, and
    measures whether each change actually helped.
```

本插件当前的描述里没有 `: `，所以不加引号也能过；但**你改描述时要注意这一点**。

### 5. 分类要贴合实际

可用分类：`agi ui usage theme model identity session memory tools wsl browser vision voice docs skill workflow git notify dev security remote market fun`。

本插件用 `memory`（核心是跨会话经验累积），备选 `usage`。不要选 `fun` 或 `theme`。

### 6. 图标必须是位图

市场的 `icon` 字段只收 GitHub 托管的 png / jpg / jpeg / webp，**SVG 不收**。
本插件仓库里的 `icon.svg` 是给 DSH 插件页用的，不是给市场用的。要填 `icon` 就另外导出一张 png 放到仓库里，用 raw URL。

---

## 发布后怎么确认

1. `npm view dsh-evolve version` 能看到新版本。
2. 新 profile 里 `pnpm add dsh-evolve@<版本>` 能装上。
3. **Plugins** 页面出现 `dsh-evolve` 行，标题/描述/图标正确。
4. 新会话左侧栏出现「进化」，点进去面板能加载。
5. 市场仓库的 PR 合并后，`awesome-dsh-plugin` 的 README 里出现本插件。
