# Claude-style profile · 复刻、维护与回滚

The full profile is separate from `pictl`'s individual-module mode. Run `python3 scripts/profile.py install` from this checkout. A clean install needs npm registry access and may need Node build headers. `--offline` requires a populated npm cache and local Node headers. `--prefix PATH` selects a different, empty install directory; pass the same prefix to `doctor`. Do not point it at a normal Pi agent directory.

```text
~/.pi/awesome-pi/                      source, safe to git pull
  profiles/claude/                     lockfile, portable preferences, keys, theme, image adapter
  extensions/ui/terminal-ux/           UI and version-checked patches
  extensions/context/workspace-context/ optional context extension
  scripts/profile.py                   build / verify / activate
~/.pi/awesome-pi-local/                generated, never commit
  bin/pi                               dedicated launcher
  agent/                               private settings, login, sessions and user skills
  current -> releases/build-…           active version
  releases/build-…/runtime/            pinned npm install; only this copy is patched
```

The installer uses `npm ci --legacy-peer-deps --ignore-scripts`, then explicitly rebuilds `node-pty`. It starts the unbundled CLI so the patched TUI is actually used. No elevated permissions, shell aliases or external accounts are installed. Local commands, third-party tools and providers still have their own permissions and data policies. Review the lockfile and patches before installing.

## Dependency compatibility

The tested profile pairs Pi 1.12.0 with `@tintinweb/pi-subagents` 0.27.0 and `pi-claude-code-ui` 1.0.119. The [upstream prompt fix](https://github.com/tintinweb/pi-subagents/pull/502) removes duplicate model and skill sections. A separate patch passes the parent’s selected skills to the child loader instead of rediscovering defaults. Explicit lists preload only matching visible skills; isolated and skill-disabled children receive none. New persisted children use upstream's per-parent directory layout. Existing transcripts are not rewritten.

Keep the current background-task and web-access pins until their new packaged entry points, skills and storage behavior have been verified. Changes to these pins require a clean install and a test against the actual tool context, not just a command context.

## Updates

```bash
cd ~/.pi/awesome-pi
git pull --ff-only
python3 scripts/profile.py install
python3 scripts/profile.py doctor
```

Close the profile before upgrading. Installs use a new release directory; the `current` symlink switches after a smoke check. New installs seed settings and keyboard shortcuts. Upgrades preserve personal edits, so compare `profiles/claude/settings.json` and `keybindings.json` if you want new defaults. User settings and session data are not rolled back by switching code versions. To revert the runtime, close Pi, inspect `readlink ~/.pi/awesome-pi-local/current` and `ls -lt ~/.pi/awesome-pi-local/releases`, then point `current` at the previous build with `ln -sfn releases/build-OLD ~/.pi/awesome-pi-local/current` (replace `build-OLD`). Keep the old build until the new one is verified.

## 家用配置

`--workspace` 是可选项。例如先创建 `~/my-workspace/.agents/rules`，把自己的 Markdown 规约放进去，再运行 `python3 scripts/profile.py install --workspace "$HOME/my-workspace"`。打开该工作区并确认信任后，用 `/context`、`/memory 关键词` 和 `/checkpoint 说明`。不要指定整个家目录。换工作区建议使用新的 `--prefix`，避免混用历史记录。默认不导入其他设备的授权、笔记、私有 Skill、模型目录或 Windows 桥接。模型上限由你自己的 Provider 和配置决定。

`Ctrl+C` 有选区时静默复制；有队列时优先插话；无队列、尚未输出或调用工具时退回刚发送的输入。回退使用 Pi 会话树，不删除历史，也不能撤销已送达服务端的请求。已有可见输出或工具调用时只中断，不回滚磁盘改动。

## Maintainers

Change portable defaults in `profiles/claude`, not the generated profile. Update the pinned manifest and lock together. Test `install` against an empty prefix and an existing one before releasing. `doctor` checks the selected runtime, not unpublished source edits. Do not commit `agent/`, `node_modules`, `.env`, personal `registry.yaml`, model credentials or local machine configuration.
