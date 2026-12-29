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
    ui = 'pi-claude-code-ui/extensions/index.ts'
    installed = (packages / ui).read_text()
    # Upgrade both the pristine package and existing installations. A child
    # session can clear the shared live spinner clock while the parent runs.
    for i, (path, before, after) in enumerate(rules):
        if 'function completionLabel(' not in after:
            continue
        updated = after.replace('duration: number): string {', 'duration: number, finished = Date.now(), replay = false): string {').replace(
            'const verb = verbs[Math.floor(Math.random()*verbs.length)];', 'const verb = "Worked";').replace(
            '    const verbs = ["Crunched", "Crafted", "Baked", "Sautéed", "Cooked", "Brewed", "Simmered", "Worked"];\n', '').replace(
            'new Date().toTimeString().slice(0,5);', '''new Date(finished).toTimeString().slice(0,5);
    if (replay) return `✻ Worked for ${formatWorkedDuration(duration)} · done ${time}`;''')
        # A message's own timestamp survives replay; the entry's timestamp
        # records completion and must not be used as the live verb seed.
        dynamic = updated.replace('replay = false', 'replay = false, seed = finished').replace(
            'const verb = "Worked";', '''const verbs = ["Crunched", "Crafted", "Baked", "Sautéed", "Cooked", "Brewed", "Simmered", "Worked"];
    const verb = verbs[Math.abs(Math.trunc(seed)) % verbs.length];''').replace('✻ Worked for', '✻ ${verb} for')
        rules[i] = (path, updated if updated in installed else after if after in installed else before, dynamic)
    for i, (path, before, after) in enumerate(rules):
        if 'completion: completionLabel(pi,durationMs)' in after:
            rules[i] = (path, after if after in installed else before, after.replace(
                'completionLabel(pi,durationMs)', 'completionLabel(pi,durationMs,Date.now(),false,message.timestamp)'))
    rules += [
      (ui, 'function registerThinkingLabels(pi: ExtensionAPI): void {', '''function registerThinkingLabels(pi: ExtensionAPI): void {
    // Derive wall time from this branch only. Tool calls, notifications,
    // compaction and retries never become a new user request.
    function branchClock(ctx: any, replay: boolean): number | undefined {
        let start: number | undefined;
        for (const entry of ctx.sessionManager.getBranch()) {
            const m = entry.message;
            if (!m) continue;
            const stamp = Date.parse(entry.timestamp);
            if (m.role === "user" && Number.isFinite(stamp)) start ??= stamp;
            if (m.role !== "assistant") continue;
            if (m.stopReason === "aborted") { start = undefined; continue; }
            if (m.stopReason !== "stop") continue;
            if (replay && start !== undefined && stamp >= start && !workedDurationByMessage.has(m)) {
                const duration = stamp - start;
                workedDurationByMessage.set(m, {duration, completion: completionLabel(pi,duration,stamp,true)});
            }
            start = undefined;
        }
        return start;
    }
    pi.on("session_start", async (_event, ctx) => { if (ctx.hasUI) branchClock(ctx,true); });
    pi.on("session_tree", async (_event, ctx) => { if (ctx.hasUI) branchClock(ctx,true); });'''),
      (ui, 'if (started !== undefined && isFinalAssistantMessage) {\n\t\t\t\tconst durationMs = Date.now() - started;\n\t\t\t\tconst sessionTotalMs', '''const requestStart = isFinalAssistantMessage ? branchClock(ctx,false) ?? started : undefined;
            if (requestStart !== undefined) {
                const durationMs = Math.max(0,Date.now() - requestStart);
                const sessionTotalMs'''),
    ]
    path, before, after = rules[-2]
    rules[-2] = (path, after if after in installed else before, after.replace(
        'completionLabel(pi,duration,stamp,true)', 'completionLabel(pi,duration,stamp,true,m.timestamp)'))
    return rules
