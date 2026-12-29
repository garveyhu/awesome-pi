"""Command rendering, grouping and compact task output."""

from pathlib import Path


def build(packages: Path):
    rules = []
    cc = 'pi-claude-code-ui/extensions/index.ts'
    wait_anchor = 'return (args: any, theme: Theme, ctx: any) => renderGenericToolCall(toolName, args, theme, ctx);'
    source = (packages / cc).read_text()
    # Upgrade the previously installed wait/log renderer as one complete block.
    start = 'return (args: any, theme: Theme, ctx: any) => {\n                if (toolName!=="bg_wait" && toolName!=="bg_logs")'
    if start in source:
        pos = source.index(start)
        end = '\n            };'
        wait_anchor = source[pos:source.index(end, pos) + len(end)]
    rules += [
     # Claude UI overrides the task package's own renderers. Keep Ctrl+O for details.
     ('pi-claude-code-ui/extensions/index.ts',
      'new Set(["edit", "write", "apply_patch"]);',
      'new Set(["edit", "write", "apply_patch", "bg_start", "bg_wait"]);'),
     ('pi-claude-code-ui/extensions/index.ts',
      'const summary = ` ${light} ${sentence}${running ? "…" : ""}${elapsed}${failed}${toolOutputDetailHint(undefined as any, this.expanded, true)}`;',
      'const summary = `   ${FG_DIM}${sentence}${running ? "…" : ""}${elapsed}${failed}${TRANSPARENT_RESET}`;'),
     ('pi-claude-code-ui/extensions/index.ts',
      'const body = summary\n\t\t? `${label} ${WRAP_MARK}${theme.fg(summaryColor, cleanDisplayText(summary))}`',
      '''const body = summary && tool === "Bash"
        ? `${label}(${WRAP_MARK}${theme.fg("text", cleanDisplayText(summary))})`
        : summary
        ? `${label} ${WRAP_MARK}${theme.fg(summaryColor, cleanDisplayText(summary))}`'''),
     ('pi-claude-code-ui/extensions/index.ts',
      'const summary = stableCallSummary(ctx, "_callSummary", () => summarizeGenericToolCall(name, args, theme, sp));',
      r'''if (name === "bg_start" || name === "bg_wait") {
        const start = name === "bg_start";
        const arg = String(start ? args?.command ?? args?.name ?? "" : args?.id ?? "").replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
        const label = theme.bold(start ? "Bash" : "Task Output");
        return makeText(ctx.lastComponent, toolStatusDot(ctx,theme) + theme.fg("toolTitle",label) + "(" + WRAP_MARK + theme.fg("text",ctx.expanded ? arg : summarizeText(arg,120)) + ")");
    }
    const summary = stableCallSummary(ctx, "_callSummary", () => summarizeGenericToolCall(name, args, theme, sp));'''),
     ('pi-claude-code-ui/extensions/index.ts',
      'function renderGenericToolResult(name: string, result: any, options: any, theme: Theme, ctx: any): Text {',
      '''function renderGenericToolResult(name: string, result: any, options: any, theme: Theme, ctx: any): Text {
    if (!options?.expanded && !options?.isPartial && !ctx.isError && result.details?.id) {
        if (name === "bg_start") return makeText(ctx.lastComponent, withBranch(theme.fg("muted", `Running in the background (/bg-attach ${result.details.id})`), theme));
        if (name === "bg_wait") {
            const d = result.details;
            const label = d.timedOut ? "Still running" : d.status === "completed" ? "Completed" : d.status === "stopped" ? "Stopped" : "Failed";
            return makeText(ctx.lastComponent, withBranch(theme.fg(d.timedOut || d.status === "completed" ? "muted" : "error", label),theme));
        }
    }'''),
     ('pi-claude-code-ui/extensions/index.ts',
      'const nonEmpty = collectNonEmptyLines(exit ? output.slice(0, exit.index) : output, expanded ? undefined : (keepTail ?? 0));',
      'const nonEmpty = collectNonEmptyLines(exit ? output.slice(0, exit.index) : output, expanded ? undefined : Math.max(keepTail ?? 0, bashCollapsedLimit()));'),
     ('pi-claude-code-ui/extensions/index.ts',
      'const mode = bashOutputMode();\n\t\t\tif (mode === "summary") return makeText(ctx.lastComponent, withBranch(text, theme));',
      r'''const mode = bashOutputMode();
            if (!expanded && mode === "summary") {
                const rows = nonEmpty.lines.slice(-bashCollapsedLimit()).map(line => theme.fg("toolOutput",summarizeText(stripAnsi(line).replace(/[\x00-\x1f\x7f-\x9f]/g," "), 180)));
                if (nonEmpty.total > rows.length) rows.unshift(theme.fg("muted",`… +${lineCountLabel(nonEmpty.total - rows.length)}`));
                if (ctx.isError || !rows.length || details?.truncation?.truncated) rows.push(text);
                return makeText(ctx.lastComponent, withBranch(rows.join("\n"), theme, false, false, false));
            }'''),
     ('pi-claude-code-ui/extensions/index.ts',
      'buildPreviewText(nonEmpty.lines, false, theme, collapsed, nonEmpty.total,',
      'buildPreviewText(nonEmpty.lines, true, theme, collapsed, nonEmpty.total,'),
     ('pi-claude-code-ui/extensions/index.ts',
      'When calling bash, include displaySummary: a concise user-facing purpose in the user\'s current language.',
      'When calling bash, include displaySummary: a short Chinese description of the task, not the command itself.'),
     ('pi-claude-code-ui/extensions/index.ts',
      'const fileEdit = ctx.argsComplete === true || ctx.executionStarted === true ? cachedBashFileEdit(command) : undefined;',
      '''const intent = bashIntentLabel(args,ctx);
            if (intent && !rewrite) return commandTask(ctx,theme,intent,command);
            const fileEdit = ctx.argsComplete === true || ctx.executionStarted === true ? cachedBashFileEdit(command) : undefined;'''),
     ('pi-claude-code-ui/extensions/index.ts',
      'ctx.state._openAiPatchFiles = [];\n\t// Agent / subagent tools get a size-breathing pending marker, not on/off ●.',
      '''ctx.state._openAiPatchFiles = [];
    if (name === "bg_start" && cleanIntentLabel(args?.name)) {
        return commandTask(ctx, theme, cleanIntentLabel(args.name), String(args.command ?? ""), true);
    }
    // Agent / subagent tools get a size-breathing pending marker, not on/off ●.'''),
     ('pi-claude-code-ui/extensions/index.ts',
      'if (active) {\n\t\t\t\t\t// The call in progress, without the live "(N lines)" count.',
      '''const intent = getToolName(active) === "bash" && cleanIntentLabel(active?.args?.displaySummary);
                if (intent && typeof active.args.command === "string") {
                    header[1] = clampLineWidth(` ${light} ${intent}${elapsed}${failed}${TRANSPARENT_RESET}`,safeWidth);
                    const rows = commandPreview(active.args.command,safeWidth-7,false);
                    rows.forEach((line,i) => header.push(clampLineWidth(`${FG_DIM}${i ? "       " : "   └ $ "}${line}${TRANSPARENT_RESET}`,safeWidth)));
                } else if (active) {
                    // The call in progress, without the live "(N lines)" count.'''),
     # UI-only compact task descriptions. Never change the canonical tool result.
     (cc, 'return value instanceof ToolExecutionComponent && !NON_GROUPABLE_TOOL_NAMES.has(getToolName(value))',
      'return value instanceof ToolExecutionComponent && getToolName(value)!=="bg_logs" && !NON_GROUPABLE_TOOL_NAMES.has(getToolName(value))'),
     (cc, wait_anchor,
      '''return (args: any, theme: Theme, ctx: any) => {
                if (toolName!=="bg_wait" && toolName!=="bg_logs") return renderGenericToolCall(toolName,args,theme,ctx);
                const d=this.result?.details;
                const logs=toolName==="bg_logs";
                const missing=!ctx.isPartial && !d?.id;
                const failed=ctx.isError || missing || (!logs && d?.status==="failed");
                syncToolCallStatus({...ctx,isError:failed});
                const title=cleanIntentLabel(d?.name);
                const task=title ? `Background command "${title}"` : "Background command";
                const reason=Number.isInteger(d?.exitCode) ? `exit code ${d.exitCode}` : cleanIntentLabel(d?.signal);
                const outcome=ctx.isPartial ? (logs ? "Reading background logs" : "Waiting for background command") :
                    missing ? `${task} not found` : ctx.isError ? `${task} ${logs ? "log read" : "wait"} failed` :
                    logs ? `${task} logs read` : d.timedOut ? `${task} still running (wait timed out)` :
                    d.status==="completed" ? `${task} completed${reason ? ` (${reason})` : ""}` :
                    d.status==="failed" || d.status==="stopped" ? `${task} ${d.status}${reason ? ` with ${reason}` : ""}` : `${task} running`;
                return makeText(ctx.lastComponent,toolStatusDot(ctx,theme)+WRAP_MARK+theme.fg("text",outcome));
            };'''),
     (cc, 'renderGenericToolResult(toolName, result, options, theme, ctx);',
      '''(toolName==="bg_wait" || toolName==="bg_logs") && !options.expanded && !ctx.isError && result.details?.id
                    ? makeText(ctx.lastComponent,"") : renderGenericToolResult(toolName, result, options, theme, ctx);'''),
     (cc,'text += theme.fg("muted", ` (${nonEmpty.total} lines)`);',
      '''if (!ctx.isError && !rewrite && !details?.truncation?.truncated && (!nonEmpty.total || output.trim()==="(no output)")) {
                return makeText(ctx.lastComponent,expanded ? withBranch(theme.fg("muted","(no output)"),theme) : "");
            }
            text += theme.fg("muted", ` (${lineCountLabel(nonEmpty.total)})`);'''),
    ]
    # Fold standalone results only. Keep the original renderer for live output,
    # failures, images, edits and expanded rows (including expanded groups).
    rules += [
     ('pi-claude-code-ui/extensions/index.ts',
      'const subject = this.expanded ? "" : getRepeatedToolSubject(this.tools, groupedName);',
      'const subject = this.expanded || groupedName === "bash" ? "" : getRepeatedToolSubject(this.tools, groupedName);'),
     ('pi-claude-code-ui/extensions/index.ts',
      'const lines = originalRender.call(this, width);\n\t\tif (this[TOOL_HOVER_KEY] !== true || !Array.isArray(lines)) return lines;',
      r'''const compact = () => {
            const result = this.result;
            if (!result || this.isPartial || result.isError || this.expanded || this.hideComponent ||
                isToolGroupComponent(this[COMPONENT_PARENT]) || result.content?.some((c:any)=>c.type==="image")) return;
            const name = getToolName(this), d = result.details;
            if (d?.id && (name === "bg_logs" || (name === "bg_wait" && !d.timedOut && d.status === "completed"))) return [];
            let label: string;
            if (name === "bg_start" && d?.id) label = `Started background command “${cleanIntentLabel(this.args?.name) || d.id}”`;
            else if (["bash","read","grep","find","ls"].includes(name) && !isBashFileEditTool(this) && !d?.diff) label = groupSentence([this], false);
            else return;
            return ["", clampLineWidth(`   ${FG_DIM}${label}${TRANSPARENT_RESET}`, width)];
        };
        const lines = compact() ?? originalRender.call(this, width);
        if (this[TOOL_HOVER_KEY] !== true || !Array.isArray(lines)) return lines;'''),
    ]
    # Restore the upstream English counts on settled rows, including older installs.
    signature = 'function groupSentence(tools: any[], running: boolean): string {\n'
    old = signature + '    // Fast commands often finish between frames.'
    counts = '\tconst counts = new Map<string, number>();'
    if old in source:
        begin = source.index(old)
        rules.append((cc, source[begin:source.index(counts, begin)] + counts, signature + counts))
    # Pending group headers wrap; never replace the intent with a clipped count.
    for i, (path, before, after) in enumerate(rules):
        if 'header[1] = clampLineWidth(` ${light} ${intent}' not in after: continue
        wrapped = after.replace('header[1] = clampLineWidth(` ${light} ${intent}${elapsed}${failed}${TRANSPARENT_RESET}`,safeWidth);',
          '''const title = wrapTextWithAnsi(`${intent}${elapsed}${failed}${TRANSPARENT_RESET}`,Math.max(1,safeWidth-3));
                    header.splice(1,1,...title.map((line,i)=>clampLineWidth(`${i ? "   " : ` ${light} `}${line}`,safeWidth)));''')
        rules[i] = (path, after if after in source else before, wrapped)
    # Skill reads have their own status row, including on transcript rebuild.
    for i, (path, before, after) in enumerate(rules):
        if 'getToolName(value)!=="bg_logs"' in after:
            updated = after.replace('getToolName(value)!=="bg_logs"', 'getToolName(value)!=="bg_logs" && !isSkillRead(value)')
        elif 'const compact = () =>' in after:
            updated = after.replace('if (!result || this.isPartial', 'if (!result || isSkillRead(this) || this.isPartial')
        else:
            continue
        rules[i] = (path, after if after in source else before, updated)
    rules += [
     (cc, 'function isGroupableTool(value: unknown):', '''function isSkillRead(tool: any): boolean {
    return getToolName(tool) === "read" && basename(String(tool.args?.path ?? "")) === "SKILL.md";
}
function isGroupableTool(value: unknown):'''),
     (cc, r'''const line =
					theme.fg("customMessageLabel", `\x1b[1m[skill]\x1b[22m `) +
					theme.fg("customMessageText", skillName);
				return makeText(ctx.lastComponent, `${toolStatusDot(ctx, theme)}${line}${liveLineCountTrailing(ctx, theme)}`);''',
      '''const line = theme.fg("toolTitle", theme.bold("Skill")) + theme.fg("text", `(${cleanDisplayText(skillName)})`);
                return makeText(ctx.lastComponent, `${toolStatusDot(ctx, theme)}${line}`);'''),
     (cc, 'const mode = readOutputMode();\n\t\t\tif (mode === "hidden"', '''const mode = readOutputMode();
            if (!ctx.isError && basename(String(ctx.args?.path ?? "")) === "SKILL.md" && !expanded &&
                result.content.some((b:any)=>b.type === "text" && b.text.trim())) {
                const partial = (ctx.args?.offset ?? 1) > 1 || ctx.args?.limit != null || result.details?.truncation?.truncated;
                return makeText(ctx.lastComponent, withBranch(theme.fg("muted", partial ? "Read skill excerpt" : "Loaded skill"), theme));
            }
            if (mode === "hidden"'''),
    ]
    return rules
