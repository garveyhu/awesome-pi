# awesome-pi

[English](README.md) | 简体中文

Links 的 Pi 扩展与 Package 单一仓库。设计沿用 awesome-skills 的核心思想：**真身集中、registry 单一事实源、运行目录全是生成物、sync + doctor 收口**。

## 为什么根目录分两类

```text
awesome-pi/
├── registry.yaml                 # 唯一手维护的模块清单
├── scripts/pictl.py              # stats / sync / doctor
├── extensions/                   # 本机直接加载的独立扩展
│   └── <分类>/<模块>/{index.ts,MODULE.md}
├── packages/                     # 可独立安装、发布的 Pi Package
│   └── <分类>/<包>/
│       ├── package.json          # 自己的 pi manifest
│       ├── MODULE.md             # 类似 SKILL.md 的模块能力/配置/使用说明
│       ├── README.md             # Package 市场与用户安装说明
│       ├── extensions/
│       ├── skills/
│       ├── prompts/
│       └── themes/
└── tests/
```

物理结构是 **类型 → 分类 → 模块**：

- **Extension**：本机直接加载的代码，可注册工具、命令、Provider、事件和 TUI；不要求能独立安装。
- **Package**：分发单元，内部可同时带 extension / skill / prompt / theme，必须有独立 `package.json.pi`。

Package 内部的 extension **绝不再挂进 standalone extensions**，否则 Pi 会加载两次并产生工具名冲突。

## 运行挂载

源码真身始终在本仓库。`pictl sync` 生成：

```text
~/.pi/agent/extensions/<name> → awesome-pi/extensions/<category>/<name>
~/.pi/agent/packages/<name>   → awesome-pi/packages/<category>/<name>
```

Extension 的软链位于 Pi 自动发现目录，立即可加载。Package 仅有软链还不够，`pictl` 会安全地把 `~/.pi/agent/packages/<name>` 加到 `~/.pi/agent/settings.json` 的 `packages` 数组。

`pictl` 只移除自己上次记录的 Package 路径，保留全部市场 npm/git Package、手工配置和未知字段；写入前备份并原子替换。

## Registry

每个模块一行：

```yaml
items:
  anti-provider: {kind: extension, category: providers, tier: core, path: extensions/providers/anti-provider, publish: true, entry: index.ts}
  image-gen: {kind: package, category: media/image, tier: core, path: packages/media/image/image-gen, publish: true, package_name: "@garveyhu/pi-image-gen"}
```

`tier`：

- `core` / `extra`：默认进入全局运行时；区别保留给统计和未来分档。
- `project`：预留项目级挂载，不进入全局。
- `parked`：只保留源码，不加载。

`sync.extensions` / `sync.packages` 支持：`true`（按 tier）/ `false`（不碰）/ `[白名单]`。

## 日常命令

```bash
python3 scripts/pictl.py           # 生态总览
python3 scripts/pictl.py sync      # 重建软链 + 安全更新 Package 设置
python3 scripts/pictl.py doctor    # 检查 registry、真身、MODULE、能力冲突、manifest、断链和 settings 漂移
python3 scripts/pictl.py bootstrap # 新机器：同步自写模块并安装缺失的精确版本社区 Package
python3 scripts/pictl.py new package media/image demo  # 生成模块骨架并打印 registry 行
python3 -m unittest discover -s tests -v
```

## 社区 Package 与整机复刻

`registry.yaml.community_packages` 记录本机使用的第三方 Package：npm 来源、精确版本、分类、用途和启用状态。第三方源码不复制进本仓库，避免冒充自有代码；新机器 clone 本仓后执行：

```bash
python3 scripts/pictl.py bootstrap
```

它会把社区 Package 的精确版本写入 Pi settings，保留未知设置和非受管包，并通过 `pi install` 补齐缺失或版本不符的包。当前环境登记 8 个社区包，包括 subagents、web-access、hypa、piolium、goal、image-paste 等。

## 发布策略

- **本机开发**：registry + 本地软链挂载。
- **单个 Package 给朋友**：从对应 workspace 发布 npm，朋友执行 `pi install npm:<package>`。这是首选。
- **Git 整仓安装**：Pi 把 Git 仓库根当成一个 Package，不能直接选择 monorepo 子目录。因此若未来需要整套安装，再单独给根 `package.json` 添加聚合 `pi` manifest；不要假设存在 `git:repo/subdir` 安装语法。

本机实际使用并计划发布的是同一份 `@garveyhu/pi-image-gen` Package。另有最小公开包 `@garveyhu/pi-codex-image-gen`，保持 `parked`，避免两者同时注册 `image_generate`。

## MODULE.md 约定

每个 Extension 和 Package 都必须带 `MODULE.md`，作用类似 Skill 的 `SKILL.md`：写清模块描述、提供的工具/命令/Provider、配置、使用方式、冲突与分发边界。它是维护者和其他 AI 理解模块的入口；Package 另外保留面向安装用户与市场页面的 `README.md`。模板见 `docs/MODULE.template.md`。

## 本机配置与公开源码一致

仓库代码就是本机软链运行的代码，不允许维护“本机版”和“发布版”两份实现。每个模块把本机差异放在自己的真身目录：

```text
<模块>/config.json          # 本机真实配置，gitignore
<模块>/config.example.json  # 可提交模板
```

共享凭据仍以 `~/.agents/resources.json` 为单一来源，模块 `config.json` 推荐只写 `resourceRef`（如 `llm.antigravity2api.local`），不复制密钥。也支持环境变量。这样本机软链运行与 npm tarball 使用完全相同的代码。

## 安全规则

- 不手改运行软链和 `pictl` 管理的 settings 条目。
- 不提交 token、cookie、OAuth、`resources.json`、反代私密配置。
- `publish:false` 模块由生成的 `.gitignore` 排除。
- Package 发布前执行 `npm pack --dry-run`，检查 tarball 不含凭据和绝对用户路径。
- 未经 Links 确认，不执行 git push 或 npm publish。
