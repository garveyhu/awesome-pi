"""Work indicator and elapsed time at completion."""

from pathlib import Path


def build(packages: Path):
    rules = []
    rules += [
     # Keep the animated verb separate from tool descriptions, including during Bash.
     ('pi-claude-code-ui/extensions/spinner.ts',
      'const verb = resolveThemeColor(theme, verbColor, "accent");',
      'const verb = verbColor === "claude-orange" ? _DEFAULT_CLAUDE_ORANGE : resolveThemeColor(theme, verbColor, "accent");'),
     ('pi-claude-code-ui/extensions/spinner.ts',
      'const nextText = `${this.spinnerColorFn(frame)} ${message}`;',
      'const glyph = message.startsWith(CLAUDE_ORANGE) ? CLAUDE_ORANGE + frame + RESET : this.spinnerColorFn(frame);\n\tconst nextText = `${glyph} ${message}`;'),
     ('pi-claude-code-ui/extensions/spinner.ts',
      '''const running = [...runningTools.values()];
		const latest = running[running.length - 1];
		const verb = latest
			? `${describeToolActivity(latest.name, latest.args)}${running.length > 1 ? ` (+${running.length - 1} more)` : ""}`
			: currentVerb;''',
      'const verb = currentVerb; // The tool row already describes the command.'),
     ('pi-claude-code-ui/extensions/spinner.ts',
      'statusParts.push(formatDuration(elapsed));',
      'statusParts.unshift(formatDuration(elapsed));'),
     ('pi-claude-code-ui/extensions/spinner.ts',
      'statusParts.push(`↓ ${formatCount(tokenCount)} tokens`);',
      'statusParts.unshift(`↓ ${formatCount(tokenCount)} tokens`);'),
     # Capture completion metadata once. Redraws must not change the time or the
     # number of processes that were still running when the answer finished.
     ('pi-claude-code-ui/extensions/index.ts',
      'const workedDurationByMessage = new WeakMap<object, { duration: number; sessionTotal?: number; turns?: number }>();',
      '''type WorkedInfo = { duration: number; sessionTotal?: number; turns?: number; completion?: string };
const workedDurationByMessage = new WeakMap<object, WorkedInfo>();
function completionLabel(pi: ExtensionAPI, duration: number): string {
    const verbs = ["Crunched", "Crafted", "Baked", "Sautéed", "Cooked", "Brewed", "Simmered", "Worked"];
    const verb = verbs[Math.floor(Math.random()*verbs.length)];
    const time = new Date().toTimeString().slice(0,5);
    const agents = {count:0};
    pi.events.emit("terminal-ux:agent-count",agents);
    if (agents.count) return `✻ Waiting for ${agents.count} background agent${agents.count===1?"":"s"} to finish`;
    const stats = {count:0};
    pi.events.emit("terminal-ux:shell-count",stats);
    const tail = stats.count > 0 ? ` · ${stats.count} shell${stats.count===1 ? "" : "s"} still running` : "";
    return `✻ ${verb} for ${formatWorkedDuration(duration)} · done ${time}${tail}`;
}'''),
     ('pi-claude-code-ui/extensions/index.ts',
      'function workedMetadataForMessage(message: any): { duration: number; sessionTotal?: number; turns?: number } | undefined {',
      'function workedMetadataForMessage(message: any): WorkedInfo | undefined {'),
     ('pi-claude-code-ui/extensions/index.ts',
      'workedDurationByMessage.set(message, { duration: durationMs, sessionTotal: sessionTotalMs, turns });',
      'workedDurationByMessage.set(message, { duration: durationMs, sessionTotal: sessionTotalMs, turns, completion: completionLabel(pi,durationMs) });'),
     ('pi-claude-code-ui/extensions/index.ts',
      'new Text(workedDurationText(workedDuration, workedSessionTotal, workedTurns), 1, 0)',
      'new Text(workedMetadata?.completion ? WORKED_LINE_FG + workedMetadata.completion + RESET : workedDurationText(workedDuration, workedSessionTotal, workedTurns), 1, 0)'),
     ('pi-claude-code-ui/extensions/spinner.ts',
      'const message = `${STATUS_DIM}✻ Turn took ${formatDuration(elapsed)}${RESET}`;',
      'const message = `${CLAUDE_ORANGE}${currentVerb}…${RESET}${STATUS_DIM} (${formatDuration(elapsed)})${RESET}`;'),
    ]
    return rules
