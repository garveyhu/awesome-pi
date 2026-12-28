"""Command preview, mouse detail levels and upgrades from earlier layouts."""

from pathlib import Path


def build(packages: Path):
    rules = []
    rules += [
     ('pi-claude-code-ui/extensions/index.ts',
      'function renderBashCommandBlock(',
      r'''// Use the same preview for standalone commands and an active grouped call.
function commandPreview(command: string, width: number, expanded: boolean): string[] {
    const limit = expanded ? expandedPreviewLimit() : bashCommandPreviewLimit();
    if (!command || !limit || width < 3) return [];
    const clean = PiTui.stripTerminalSequences(command).replace(/\t/g,"  ").replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,"");
    const rows = wrapTextWithAnsi(expanded ? clean : clean.slice(0,width * limit * 3),width);
    const shown = rows.slice(0,limit);
    if (rows.length > limit || (!expanded && clean.length > width * limit * 3)) {
        shown[limit-1] = truncateToWidth(shown[limit-1],width-1,"") + "…";
    }
    return shown;
}

function commandTask(ctx: any, theme: Theme, label: string, command: string, background = false): Text {
    const started = ctx.state?.[BASH_STARTED_AT_KEY];
    const elapsed = background ? undefined : ctx.durationMs ?? (typeof started === "number" ? Date.now()-started : undefined);
    const time = typeof elapsed === "number" ? theme.fg("dim",` (${formatBashDuration(elapsed)})`) : "";
    const header = toolStatusDot(ctx,theme) + CLIP_MARK + theme.fg("text",label) + time;
    const rows = commandPreview(command,Math.max(1,(ctx.state?._diffComponentWidth ?? 80)-6),ctx.expanded && extraToolOutputExpanded);
    const lines = rows.map((line,i) => theme.fg("dim", (i ? "      " : "  └ $ ") + line));
    return makeResponsiveDiffText(ctx,ctx.lastComponent,[header,...lines].join("\n"));
}

function renderBashCommandBlock('''),
    ]
    # Match both a clean install and the earlier ten-row preview.
    ui_path = 'pi-claude-code-ui/extensions/index.ts'
    preview = r'''const renderDetails = proto.render;
    function originalRender(this:any, width:number) {
        const lines = renderDetails.call(this,width);
        if (!this.expanded || extraToolOutputExpanded || lines.length <= 20 ||
            !["bash","bg_start","bg_wait","bg_logs"].includes(getToolName(this)) ||
            isBashFileEditTool(this) || this.result?.details?.diff || this.result?.content?.some((c:any)=>c.type==="image")) return lines;
        const hint = clampLineWidth(`   ${FG_DIM}… +${lines.length-19} lines · ctrl+shift+o for more${TRANSPARENT_RESET}`,width);
        return [...lines.slice(0,11),hint,...lines.slice(-8)];
    }
    proto.render = function patchedToolHoverRender(width: number) {'''
    previous_preview = preview.replace('lines.length <= 20', 'lines.length <= 10').replace(
        'lines.length-19', 'lines.length-9').replace('slice(0,11)', 'slice(0,6)').replace('slice(-8)', 'slice(-3)')
    anchor = 'const originalRender = proto.render;\n\tproto.render = function patchedToolHoverRender(width: number) {'
    rules.append((ui_path, previous_preview if previous_preview in (packages/ui_path).read_text() else anchor, preview))
    # Upgrade the previous injected commandTask before matching its complete block.
    if 'const rows = commandPreview(command,Math.max(1,(ctx.state?._diffComponentWidth ?? 80)-6),ctx.expanded);' in (packages/'pi-claude-code-ui/extensions/index.ts').read_text():
        rules.insert(0, ('pi-claude-code-ui/extensions/index.ts',
        'const rows = commandPreview(command,Math.max(1,(ctx.state?._diffComponentWidth ?? 80)-6),ctx.expanded);',
        'const rows = commandPreview(command,Math.max(1,(ctx.state?._diffComponentWidth ?? 80)-6),ctx.expanded && extraToolOutputExpanded);'))
    # Pi ignores setToolsExpanded(currentValue); invalidate the current rows instead.
    rules.append(('pi-claude-code-ui/extensions/index.ts',
     'writeSettingsKey("extraToolOutputExpanded", enabled);',
     '''writeSettingsKey("extraToolOutputExpanded", enabled);
    for (const parent of CHAT_CONTAINERS) parent.invalidate?.();
    requestChatRender(undefined);'''))
    # Keep mouse detail local to the clicked row/group. Migrate earlier injected
    # blocks atomically, so reapplying never duplicates commandTask or the renderer.
    installed_ui = (packages/ui_path).read_text()
    for index, (path, before, after) in enumerate(rules):
        if path != ui_path: continue
        if 'function commandTask(' in after:
            updated = after.replace('ctx.expanded && extraToolOutputExpanded);', '''ctx.expanded && (extraToolOutputExpanded || ctx.state?._mouseFull));
    if (ctx.state) ctx.state._commandClipped = rows.at(-1)?.endsWith("…") === true;''')
        elif after == preview:
            updated = preview.replace('if (!this.expanded || extraToolOutputExpanded || lines.length <= 20 ||', '''const state = this.rendererState;
        state._mouseMore = false;
        if (!this.expanded || extraToolOutputExpanded || state._mouseFull ||''').replace('const hint = clampLineWidth', '''state._mouseMore = lines.length > 20 || state._commandClipped === true;
        if (lines.length <= 20) return lines;
        const hint = clampLineWidth''').replace('ctrl+shift+o for more','点击查看全部')
        else: continue
        previous = updated if updated in installed_ui else after if after in installed_ui else before
        updated = updated.replace('toolStatusDot(ctx,theme) + CLIP_MARK + theme.fg("text",label)',
                                  'toolStatusDot(ctx,theme) + WRAP_MARK + theme.fg("text",label)')
        rules[index] = (path, previous, updated)
    rules += [
     (ui_path, 'const expanded = !targets.some((tool) => tool.expanded === true);',
      '''const expanded = !targets.some((tool) => tool.expanded === true);
    if (!expanded && expandMouseDetail(group, targets, event)) return { handled: true };'''),
     (ui_path, 'function toggleToolRowByClick(tool: any, event: TuiMouseEvent): { handled: true } | undefined {',
      '''function expandMouseDetail(owner:any, tools:any[], event?:TuiMouseEvent):boolean {
    if (extraToolOutputExpanded || tools.some(t=>t.rendererState?._mouseFull)) return false;
    const clipped = tools.filter(t=>t.expanded && t.rendererState?._mouseMore);
    if (!clipped.length) return false;
    const ui = clipped[0].ui;
    keepClickedRowInPlace(ui,true,owner,event);
    for (const tool of clipped) {
        tool.rendererState._mouseFull = true;
        tool.invalidate();
    }
    if (owner !== clipped[0]) owner.clearRenderCache?.();
    ui?.requestRender?.();
    return true;
}

function toggleToolRowByClick(tool: any, event: TuiMouseEvent): { handled: true } | undefined {'''),
     (ui_path, 'if (!toggleExpandedComponent(tool, event)) return undefined;',
      '''if (expandMouseDetail(tool,[tool],event)) return { handled: true };
    if (!toggleExpandedComponent(tool, event)) return undefined;'''),
     (ui_path, 'const run = function patchedToolMutation(this: any, ...args: any[]) {',
      '''const run = function patchedToolMutation(this: any, ...args: any[]) {
            if (method === "setExpanded" && this.rendererState) {
                this.rendererState._mouseFull = false;
                this.rendererState._mouseMore = false;
            }'''),
     (ui_path, 'if (this.expanded === expanded && this.tools.every((tool) => tool.expanded === expanded)) return;',
      'if (this.expanded === expanded && this.tools.every((tool) => tool.expanded === expanded && !tool.rendererState?._mouseFull)) return;'),
    ]
    # A repeated click on the title is always a shortcut back to the summary.
    # Single rows keep leading padding; grouped rows strip it before recording tops.
    for index, (path, before, after) in enumerate(rules):
        if path != ui_path or not after.startswith('function expandMouseDetail('): continue
        updated = after.replace('    const ui = clipped[0].ui;', '''    if (event && isToolGroupComponent(owner)) {
        const target = mouseLayoutTarget(owner.mouseLayout,event);
        if (!target?.component || event.y === target.top) return false;
    } else if (event) {
        const title = owner.render(event.width).findIndex((line:string) => {
            const plain = stripAnsi(line).trim();
            return plain && !/^[╭╰─│ ]+$/.test(plain);
        });
        if (event.y === title) return false;
    }
    const ui = clipped[0].ui;''')
        rules[index] = (path, after if after in installed_ui else before, updated)
    return rules
