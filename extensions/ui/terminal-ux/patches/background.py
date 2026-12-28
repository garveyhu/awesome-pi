"""Task lifetime, completion notices, durations and shell details."""

from pathlib import Path


def build(packages: Path):
    rules = []
    rules += [
     # Hide completed background-process rows after five seconds, without deleting
     # their retained status/logs. Keep the UI timer alive until those rows expire.
     ('@99percentpeople/pi-background-tasks/index.ts',
      'function getVisibleTasks(): BgTask[] {\n  return Array.from(tasks.values());\n}',
      'function getVisibleTasks(): BgTask[] {\n  const now = Date.now();\n  return Array.from(tasks.values()).filter((task) => task.status === "running" || (task.endedAt !== null && now - task.endedAt < 5000));\n}'),
     ('@99percentpeople/pi-background-tasks/index.ts',
      'if (runningTasks.size > 0) startRefreshTimer();\n  else stopRefreshTimer();',
      'if (visible.length > 0) startRefreshTimer();\n  else stopRefreshTimer();'),
     # Durable TUI-only notices. The task's existing completion signal fires once,
     # including for PTY exits and jobs that nobody explicitly waits for.
     ('@99percentpeople/pi-background-tasks/index.ts',
      '  ensureTaskDir();\n\n  pi.events.on("bg:register",',
      r'''  ensureTaskDir();
  pi.registerEntryRenderer<Pick<BgTask,"name"|"exitCode"|"signal"|"status"> & {durationMs?:number}>("bg-command-exit", (entry, _, theme) => {
    const data = entry.data;
    if (!data || typeof data.name !== "string") return;
    const clean = (s: string) => s.replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
    const ok = data.status === "completed";
    const reason = data.exitCode != null ? `exit code ${Number(data.exitCode)}` : clean(String(data.signal || ""));
    const outcome = ok ? `completed (${reason})` :
      (data.status === "stopped" ? "stopped" : "failed") + (reason ? ` with ${reason}` : "");
    return new Text(" " + theme.fg(ok ? "success" : "error", "●") + " " +
      theme.fg("text", `Background command "${clean(data.name)}" ${outcome}`) +
      (typeof data.durationMs === "number" ? theme.fg("dim", ` · ${formatWidgetDuration(data.durationMs)}`) : ""), 0, 0);
  });

  pi.events.on("bg:register",'''),
     ('@99percentpeople/pi-background-tasks/index.ts',
      '      runningTasks.add(task);',
      '''      runningTasks.add(task);
      task.done.signal.addEventListener("abort", () => {
        if (uiCtx?.mode !== "tui" || tasks.get(task.id) !== task) return;
        const {name, status, exitCode, signal} = task;
        try { pi.appendEntry("bg-command-exit", {name, status, exitCode, signal, durationMs:(task.endedAt ?? Date.now())-task.startedAt}); }
        catch { /* A disposed UI must not interrupt process cleanup. */ }
      }, {once:true});'''),
     # The footer shows the number of live shells. Keep the full widget on Ctrl+O.
     ('@99percentpeople/pi-background-tasks/index.ts',
      'function updateWidget(): void {',
      '''let shellCount = 0;
function updateWidget(): void {
  if (uiCtx?.mode === "tui" && shellCount !== runningTasks.size) {
    shellCount = runningTasks.size;
    uiCtx.ui.setStatus("bg-shells", shellCount ? `${shellCount} shell${shellCount === 1 ? "" : "s"}` : undefined);
  }'''),
     ('@99percentpeople/pi-background-tasks/index.ts',
      'if (ctx?.hasUI && ctx !== uiCtx) ctx.ui.setWidget(WIDGET_KEY, undefined);',
      '''if (shellCount) uiCtx?.ui.setStatus("bg-shells", undefined);
    shellCount = 0;
    if (ctx?.hasUI && ctx !== uiCtx) ctx.ui.setWidget(WIDGET_KEY, undefined);'''),
     ('@99percentpeople/pi-background-tasks/index.ts',
      'render: (width: number) => renderWidgetLines(',
      'render: (width: number) => !uiCtx?.ui.getToolsExpanded() ? [] : renderWidgetLines('),
     ('@99percentpeople/pi-background-tasks/index.ts',
      'import { Text, truncateToWidth, type Component, type TUI }',
      'import { Text, truncateToWidth, matchesKey, wrapTextWithAnsi, type Component, type TUI }'),
    ]
    # Replace our own delimited block on subsequent updates, never stack listeners.
    bg = '@99percentpeople/pi-background-tasks/index.ts'
    # Upgrade notices already installed by the previous workspace patch.
    for i,(relative,before,after) in enumerate(rules):
        if relative==bg and '"bg-command-exit"' in after:
            text=(packages/bg).read_text()
            if after in text or '"bg-command-exit"' not in text: continue
            if 'registerEntryRenderer' in after:
                start_at=text.index('  ensureTaskDir();\n  pi.registerEntryRenderer<Pick<BgTask,')
                marker='  pi.events.on("bg:register",'
                before=text[start_at:text.index(marker,start_at)+len(marker)]
            elif 'task.done.signal.addEventListener' in after:
                start_at=text.index('      runningTasks.add(task);\n      task.done.signal.addEventListener')
                marker='      }, {once:true});'
                before=text[start_at:text.index(marker,start_at)+len(marker)]
            rules[i]=(relative,before,after)
    precise_duration = '''const safeMs = Math.max(0, Math.round(Number.isFinite(ms) ? ms : 0));
    if (safeMs < 1000) return `${safeMs}ms`;
    if (safeMs < 59950) return `${(Math.round(safeMs / 100) / 10).toFixed(1)}s`;
    const totalSeconds = Math.round(safeMs / 1000);'''
    rules += [
     ('pi-claude-code-ui/extensions/bash-command.ts',
      'const safeMs = Math.max(0, Number.isFinite(ms) ? ms : 0);\n\tif (safeMs < 1_000) return "<1s";\n\tconst totalSeconds = Math.floor(safeMs / 1_000);', precise_duration),
     (bg,'const totalSeconds = Math.floor(Math.max(0, ms) / 1000);',precise_duration),
     (bg,'if (minutes > 0) return `${minutes}m${String(seconds).padStart(2, "0")}s`;',
      'if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;'),
    ]
    start, end = '// workspace shell details begin', '// workspace shell details end'
    source = (packages / bg).read_text()
    anchor = '  pi.registerCommand("bg-attach", {'
    if start in source:
        anchor = source[source.index(start):source.index(end) + len(end)]
    block = Path(__file__).with_name('pi-shell-details.ts').read_text()
    rules.append((bg, anchor, start + '\n' + block + end + ('' if start in source else '\n' + anchor)))
    return rules
