# awesome-pi

[English](README.md) | 简体中文

一个面向所有 Pi 用户的扩展与 Package 仓库，同时也是可复用的 Pi 环境管理方案。设计沿用 awesome-skills 的核心思想：**公共目录与个人清单分离、源码真身集中、运行目录全是生成物、sync + doctor 收口**。

## 从零复刻整套终端体验

完整预设使用 Pi 1.12.0，子 Agent 复用父会话已选择的技能，不重复扫描默认目录。[插件兼容说明](docs/profile.md#dependency-compatibility)

需要 Node.js 22.19+（建议 Node 22）、npm、Python 3.10+、Git 和本机 C/C++ 编译工具。已在 Linux 验证；Windows 请使用 WSL2。无需预装全局 Pi，不需要维护者的任何其他仓库。

```bash
git clone https://github.com/garveyhu/awesome-pi.git ~/.pi/awesome-pi
cd ~/.pi/awesome-pi
python3 scripts/profile.py install
python3 scripts/profile.py doctor
~/.pi/awesome-pi-local/bin/pi
```

首次运行用 `/login` 登录你自己的服务。原有 `pi` 不变；这个独立入口使用自己的配置和会话。若要启用 Context Engine，可在安装命令后加 `--workspace "$HOME/my-workspace"`，替换成**已存在、可信且允许发给模型**的工作目录。以后从该目录启动。不会复制任何人的记忆、账号、模型权限或私有工具。

- [终端预设](extensions/ui/terminal-ux/MODULE.md)：灰色主题、输入建议、双行底栏、命令折叠、彩色 Diff、悬浮复制、Ctrl+C 撤回、后台任务与多 Agent、本机窗口通信。`/rename 新标题` 等同 `/name`，`/status` 打开 `/usage` 用量菜单，`/clear` 等同 `/new`，不删除历史。
- [上下文引擎](extensions/context/workspace-context/MODULE.md)：规则引用、条件匹配、按标题与正文检索记忆、分支检查点、长日志精简与关键词找回。默认不读取工作区笔记。
- [安装细节与升级](docs/profile.md)：`git pull --ff-only` 后重跑安装器，验证通过才切换。退出后重新启动，不要只用 `/reload`。

下面的 `pictl.py` 适用于选择单个插件或管理原有 Pi，**不是完整复刻的必经步骤**。

## 把仓库地址交给 AI 就够了

如果你是第一次使用，不需要理解本仓库的目录和脚本。把仓库地址交给你的 Pi、Codex、Claude 或其他代码 Agent，让它先阅读本 README，再根据你本机已有的账号和能力选择安装：

```text
https://github.com/garveyhu/awesome-pi
```

本项目的固定本地位置是：

```text
~/.pi/awesome-pi
```

AI 必须把仓库 clone 到这个目录，不要放进 `~/Coding`、`~/Projects`、临时目录或其他位置。如果该目录已经存在，先检查它是否为本仓库及是否有未提交修改，再决定更新，不得直接覆盖。

### 给正在执行安装的 AI

你面对的用户通常不是仓库维护者。请先阅读 `catalog.yaml`、`registry.example.yaml` 和目标模块文档，再按用户实际环境安装：

1. 确保仓库位于固定路径 `~/.pi/awesome-pi`；不存在就 clone 到这里，已存在则安全更新，不得另选目录。
2. 询问或检查用户拥有的 Provider、订阅和 CLI，例如 Codex、Gemini 或 Anti；不得假设用户拥有维护者的私有反代和凭据。
3. 只要单个能力时，直接安装对应 Package。
4. 需要管理多个模块时，先执行 `python3 scripts/pictl.py init`，再替用户编辑其本机 `registry.yaml` 的 `enabled` 清单，最后执行 `bootstrap`。
5. `registry.yaml` 是用户私有文件，已被 gitignore；绝不修改 `registry.example.yaml` 来保存个人选择。
6. 不要同时启用声明相同能力的 Package。凭据只能来自用户自己的登录、环境变量或本机资源文件。
7. 安装后运行 doctor，并让用户在 Pi 中执行 `/reload`。

例如，用户只有 Codex 订阅、没有反代时，选择 `codex-image-gen`，不要安装 `anti-provider` 或完整的 `image-gen`：

```bash
git clone https://github.com/garveyhu/awesome-pi.git ~/.pi/awesome-pi
pi install ~/.pi/awesome-pi/packages/media/image/codex-image-gen
codex login                       # 已登录则跳过
```

然后在 Pi 中执行：

```text
/reload
/codex-image-gen doctor
```

如果用户需要的不止一个 Package，AI 应初始化并维护该用户自己的清单：

```bash
cd ~/.pi/awesome-pi
python3 scripts/pictl.py init
# 根据 catalog.yaml 和用户实际环境编辑本机 registry.yaml
python3 scripts/pictl.py bootstrap
```

仓库更新只会改变公共 `catalog.yaml` 和示例，不会碰用户的 `registry.yaml`，因此 `git pull` 不会与个人清单冲突。

## 为什么根目录分两类

```text
awesome-pi/
├── catalog.yaml                  # 公共模块与社区 Package 目录，提交
├── registry.example.yaml         # 个人清单模板，提交
├── registry.yaml                 # 当前用户真实清单，gitignore
├── scripts/pictl.py              # init / stats / sync / doctor / bootstrap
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

## Catalog 与个人 Registry

`catalog.yaml` 是公共事实源，描述仓库提供哪些模块、路径、类型、能力和可选社区 Package。用户不应为了启用模块而修改它。

`registry.yaml` 是每个人自己的实际清单，只记录运行路径和启用项：

```yaml
enabled:
  extensions: []
  packages: [codex-image-gen]
  community_packages: [web-access, subagents]
```

首次运行：

```bash
python3 scripts/pictl.py init
```

该命令从 `registry.example.yaml` 创建 `registry.yaml`；如果真实清单已存在则绝不覆盖。`pictl` 每次把 `catalog.yaml + registry.yaml` 合并后执行同步与检查。

## 日常命令

```bash
python3 scripts/pictl.py init      # 首次创建个人 registry.yaml；已存在绝不覆盖
python3 scripts/pictl.py           # 生态总览
python3 scripts/pictl.py sync      # 按个人清单重建软链 + 安全更新 Package 设置
python3 scripts/pictl.py doctor    # 检查 catalog、个人清单、MODULE、冲突、断链和 settings 漂移
python3 scripts/pictl.py bootstrap # sync + 安装个人清单选择的精确版本社区 Package
python3 scripts/pictl.py new package media/image demo  # 生成模块骨架并打印 catalog 行
python3 -m unittest discover -s tests -v
```

## 社区 Package 与环境复刻

`catalog.yaml.community_packages` 记录可选第三方 Package 的 npm 精确版本、分类和用途；个人 `registry.yaml` 决定实际安装哪些。第三方源码不复制进本仓库，避免冒充自有代码。编辑个人清单后执行：

```bash
python3 scripts/pictl.py bootstrap
```

它只会把该用户选择的社区 Package 精确版本写入 Pi settings，保留未知设置和非受管包，并通过 `pi install` 补齐缺失或版本不符的包。公共目录目前提供 subagents、web-access、hypa、piolium、goal、image-paste 等选项。

## 发布策略

- **普通用户 / AI 安装**：clone 仓库后，用 `pi install <本地 Package 子目录>` 只安装需要的模块。
- **npm 分发**：Package 发布后，执行 `pi install npm:<package>`；这是长期首选。
- **多模块环境管理与复刻**：公共 catalog + 个人 registry + `pictl` 软链挂载。
- **Git 整仓安装**：Pi 把 Git 仓库根当成一个 Package，不能直接选择 monorepo 子目录；不要假设存在 `git:repo/subdir` 安装语法。

完整的 `@garveyhu/pi-image-gen` 与最小的 `@garveyhu/pi-codex-image-gen` 都在公共目录中。它们都会注册 `image_generate`，每个用户只能在自己的 `registry.yaml` 中选择其中一个。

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
- 未经仓库维护者明确确认，不执行 git push 或 npm publish。
