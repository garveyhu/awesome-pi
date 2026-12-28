"""Unified diff layout and replay-safe edit context."""

from pathlib import Path


def build(packages: Path):
    rules = []
    rules += [
     # Compact unified diffs: keep Shiki and grapheme-aware wrapping, remove the
     # frame and use a continuous change background from line number to right edge.
     ('pi-claude-code-ui/extensions/index.ts',
      'const gw = nw + 5;\n\tconst cw = Math.max(20, tw - gw);',
      'const gw = nw + 3;\n\tconst cw = Math.max(1, tw - gw);'),
     ('pi-claude-code-ui/extensions/index.ts',
      'const out: string[] = [diffRule(tw)];', 'const out: string[] = []; // frameless unified diff'),
     ('pi-claude-code-ui/extensions/index.ts',
      'out.push(diffRule(tw));', '/* No bottom rule beneath a unified diff. */'),
     ('pi-claude-code-ui/extensions/index.ts',
      '''const border = borderFg ? `${borderFg}▌${D_RST}` : `${BG_BASE} `;
		const numFg = borderFg || FG_LNUM;
		const gutter = `${border}${gutterBg}${lnum(num, nw, numFg)}${signFg}${sign} ${D_RST}${DIVIDER} `;
		const cont = `${border}${gutterBg}${" ".repeat(nw + 2)}${D_RST}${DIVIDER} `;
		const rows = wrapAnsi(tabs(body), cw, adaptiveWrapRows(), bodyBg);''',
      r'''const gutter = `${bodyBg}${lnum(num, nw, borderFg || FG_LNUM)} ${sign} ${D_RST}`;
        const cont = `${bodyBg}${" ".repeat(gw)}${D_RST}`;
        // Restore the row background after syntax highlighting resets.
        const painted = tabs(body).replace(/\x1b\[(?:0?|49)m/g, reset => reset + bodyBg);
        const rows = wrapAnsi(painted, cw, adaptiveWrapRows(), bodyBg);'''),
     ('pi-claude-code-ui/extensions/index.ts',
      'emitRow(line.newNum, " ", BG_BASE, dc.fgCtx, `${BG_BASE}${D_DIM}${hl}`, BG_BASE);',
      'emitRow(line.newNum, " ", BG_BASE, dc.fgCtx, hl);'),
     ('pi-claude-code-ui/extensions/index.ts',
      'out.push(`${BG_BASE}${FG_DIM}${"─".repeat(half1)}${label}${"─".repeat(half2)}${D_RST}`);',
      'out.push(`${FG_DIM}  …${label}${D_RST}`);'),
     # Prefer the actual saved edit patch, including file context and line numbers.
     # Never reread a changed file when replaying a session.
     ('pi-claude-code-ui/extensions/index.ts',
      'const lines: DiffLine[] = [];\n\tlet added = 0;\n\tlet removed = 0;\n\tfor (let hi = 0; hi < patch.hunks.length; hi++) {',
      '''return fromStructuredPatch(patch, oldContent.length + newContent.length);
}

function fromStructuredPatch(patch: ReturnType<typeof Diff.structuredPatch>, chars: number): ParsedDiff {
    const lines: DiffLine[] = [];
    let added = 0;
    let removed = 0;
    for (let hi = 0; hi < patch.hunks.length; hi++) {'''),
     ('pi-claude-code-ui/extensions/index.ts',
      'return { lines, added, removed, chars: oldContent.length + newContent.length };\n}\n\nfunction getCachedParsedDiff(',
      'return { lines, added, removed, chars }; // source size for highlighting limits\n}\n\nfunction getCachedParsedDiff('),
     ('pi-claude-code-ui/extensions/index.ts',
      'function renderEditPreviewBody(',
      r'''function savedEditView(ctx: any, theme: Theme, path: string, label: string, patch: string): Text | undefined {
    const state = ctx.state;
    if (state._savedSource !== patch) {
        state._savedSource = patch;
        state._savedRender = undefined;
        state._savedDiff = undefined;
        try {
            const parsed = Diff.parsePatch(patch)[0];
            if (!parsed?.hunks.length) return;
            // Pi stores four lines of context. Trim only unchanged outer lines.
            for (const h of parsed.hunks) {
                if (h.lines.slice(0,4).filter(l => l.startsWith(" ")).length === 4) {
                    h.lines.shift(); h.oldStart++; h.newStart++; h.oldLines--; h.newLines--;
                }
                if (h.lines.slice(-4).filter(l => l.startsWith(" ")).length === 4) {
                    h.lines.pop(); h.oldLines--; h.newLines--;
                }
            }
            state._savedDiff = fromStructuredPatch(parsed,patch.length);
        } catch { return; }
    }
    const diff: ParsedDiff = state._savedDiff;
    if (!diff?.lines.length) return;
    const dc = resolveDiffColors(theme);
    const title = toolStatusDot(ctx,theme) + theme.fg("muted","Updated ") + WRAP_MARK + theme.bold(label) + " " + summarizeDiff(diff.added,diff.removed);
    if (!diffWidthReady(ctx)) return makeResponsiveDiffText(ctx,ctx.lastComponent,title);
    const width = contextDiffWidth(ctx);
    const key = `${width}:${ctx.expanded}:${_toolBranchVisualEpoch}`;
    if (state._savedRender?.key !== key) {
        const frame = state._savedRender = {key,body:""};
        renderUnified(diff,lang(path),ctx.expanded ? MAX_RENDER_LINES : diffCollapsedLimit(),dc,width)
            .then(body => { if (state._savedRender === frame) { frame.body = body; safeInvalidate(ctx); } })
            .catch(() => { if (state._savedRender === frame) { state._savedDiff = undefined; safeInvalidate(ctx); } });
    }
    const body = state._savedRender.body;
    return makeResponsiveDiffText(ctx,ctx.lastComponent,body ? title + "\n" + body.split("\n").map((line:string)=>branchIndent(line,false,theme)).join("\n") : title);
}

function renderEditPreviewBody('''),
     ('pi-claude-code-ui/extensions/index.ts',
      'const finished = ctx.state._editResult as Record<string, unknown> | undefined;',
      '''const finished = ctx.state._editResult as Record<string, unknown> | undefined;
            if (!ctx.isError && typeof finished?.patch === "string") {
                const saved = savedEditView(ctx,theme,fp,sp(fp),finished.patch);
                if (saved) return saved;
            }'''),
     ('pi-claude-code-ui/extensions/index.ts',
      'if ((result as any).details?._type === "editInfo") {',
      '''if (ctx.state._savedDiff?.lines.length && ctx.state._savedSource === result.details?.patch) return makeText(ctx.lastComponent, "");
            if ((result as any).details?._type === "editInfo") {'''),
     ('pi-claude-code-ui/extensions/index.ts',
      'const summary = diffSummaryWithMeta(diff.added, diff.removed, hunks, mode);',
      'const summary = theme.fg("muted",record.created ? "Created " : "Updated ") + theme.bold(record.path) + " " + summarizeDiff(diff.added,diff.removed);'),
     ('pi-claude-code-ui/extensions/index.ts',
      'const header = bashFileEditHeader(fileEdit, ctx.state?._bashFileEdits, theme, rowCwd, (path) => shortPath(rowCwd, path), toolStatusDot(ctx, theme), "");',
      'const header = toolHeader("Bash", summarizeText(command, 130), theme, toolStatusDot(ctx, theme));'),
     ('pi-claude-code-ui/extensions/index.ts',
      r'return records!.length > 1 ? `${theme.fg("accent", sp(resolveBashEditPath(ctx.cwd ?? process.cwd(), edit, record.path)))}\n${block}` : block;',
      r'return block; // Each summary already names its own file.'),
     ('pi-claude-code-ui/extensions/index.ts',
      r'withFinalBranchBlock(blocks.join("\n"), theme, false, records.length === 1)',
      r'blocks.map(block => withBranch(block, theme, false, false, false)).join("\n")'),
     ('pi-claude-code-ui/extensions/index.ts',
      r'const richSummary = diffSummaryWithMeta(d.diff.added, d.diff.removed, hunks, mode);',
      r'const richSummary = summarizeDiff(d.diff.added, d.diff.removed);'),
     ('pi-claude-code-ui/extensions/index.ts',
      r'ctx.state._wdt = withFinalBranchBlock(`${richSummary}\n${rendered}`, theme);',
      r'ctx.state._wdt = withBranch(`${richSummary}\n${rendered}`, theme, false, false, false);'),
     ('pi-claude-code-ui/extensions/index.ts',
      r'ctx.state._nft = withFinalBranchBlock(`${richSummary}\n${rendered}`, theme);',
      r'ctx.state._nft = withBranch(`${richSummary}\n${rendered}`, theme, false, false, false);'),
    ]
    # Keep a recognized in-place edit visible when checks follow it. Snapshot only
    # the parser's explicit targets; never infer edits from the repository status.
    parser = 'pi-claude-code-ui/extensions/bash-file-edit.ts'
    ui = 'pi-claude-code-ui/extensions/index.ts'
    rules += [
        (parser, 'if (!files) {\n\t\t\tinPlace.length = 0;\n\t\t\tbreak;\n\t\t}',
         'if (!files) break; // Preserve the explicit sed/perl prefix before a test command.'),
        (parser, 'if (!args) {\n\t\t\tinPlace.length = 0;\n\t\t\tbreak;\n\t\t}',
         'if (!args) break; // Do not parse further redirects as edit targets.'),
        (ui, 'function renderBashFileEditResult(edit: BashFileEdit,',
         'function renderBashFileEditResult(output: string, edit: BashFileEdit,'),
        (ui, 'const body = renderBashFileEditResult(fileEdit, records,',
         'const body = renderBashFileEditResult(output, fileEdit, records,'),
        (ui, 'if (records.length === 0) return makeText(ctx.lastComponent, withBranch(theme.fg("muted", "✓ no changes"), theme));',
         '''if (records.length === 0 && output.trim() && output.trim() !== "(no output)") return undefined;
    if (records.length === 0) return makeText(ctx.lastComponent, withBranch(theme.fg("muted", "✓ no changes"), theme));'''),
        (ui, '// With several files the first line is a path, not a status line.',
         r'''// Keep verification output above the diff without flooding the transcript.
    if (output.trim() && output.trim() !== "(no output)") {
        const limit = ctx.expanded ? expandedPreviewLimit() : 3;
        const log = collectNonEmptyLines(output, limit);
        const rows = log.lines.map(line => truncateToWidth(PiTui.stripTerminalSequences(line), Math.max(1, contextDiffWidth(ctx)), "…"));
        if (log.total > rows.length) rows.unshift(`… +${log.total - rows.length} lines`);
        if (rows.length) blocks.unshift(theme.fg("muted", rows.join("\n")));
    }'''),
    ]
    return rules
