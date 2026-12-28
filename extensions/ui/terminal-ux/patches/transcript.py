"""Selection, hidden thinking, jump label, tmux and the pinned prompt."""

from pathlib import Path


def build(packages: Path):
    rules = []
    rules += [
     # Paint the selection, not the underlying document. Do not alter Pi's copy
     # bounds: extending the background through blank lines is visual only.
     ('@earendil-works/pi-tui/dist/tui-alt-screen.js',
      r'''let result = "\x1b[7m";''',
      r'''const selectionStyle = "\x1b[27;38;2;208;208;208;48;2;25;76;125m";
        let result = selectionStyle;'''),
     ('@earendil-works/pi-tui/dist/tui-alt-screen.js',
      r'''result += "\x1b[7m";''','result += selectionStyle;'),
     ('@earendil-works/pi-tui/dist/tui-alt-screen.js',
      r'''return `${result}\x1b[27m`;''',r'''return `${result}\x1b[0m`; // restore unselected text via the styled slice'''),
     ('@earendil-works/pi-tui/dist/tui-alt-screen.js',
      '''            const lineWidth = visibleWidth(line);
            const columns = this.getSelectionColumns(line, row, screenSelection, minColumn, maxColumn);''',
      r'''            const lineWidth = visibleWidth(line);
            const columns = this.getSelectionColumns(line, row, screenSelection, minColumn, maxColumn);
            if (row < screenSelection.end.row) columns.end = maxColumn;
            // Leave the status mark in its own colour, as in Claude's gutter.
            if (columns.start <= minColumn + 3) {
                const prefix = stripTerminalSequences(sliceByColumn(line, minColumn, 5, true)).match(/^ {0,2}[●✻] /u);
                if (prefix) columns.start = Math.max(columns.start, minColumn + visibleWidth(prefix[0]));
            }'''),
     ('@earendil-works/pi-tui/dist/tui-alt-screen.js',
      'const selected = sliceByColumn(line, columns.start, columns.end - columns.start, true);',
      '''const selected = sliceByColumn(line, columns.start, columns.end - columns.start, true)
                + " ".repeat(Math.max(0, columns.end - Math.max(lineWidth, columns.start)));'''),
     # Empty hidden-thinking labels let Pi skip the placeholder and its spacer.
     ('pi-claude-code-ui/extensions/index.ts',
      '(this as any).hiddenThinkingLabel = "Thinking…";',
      '(this as any).hiddenThinkingLabel = ""; // no per-tool elapsed row'),
     ('@earendil-works/pi-coding-agent/dist/modes/interactive/tui-renderer.js',
      'const label = ` ↓ Jump to latest message${shortcut ? ` · ${shortcut}` : ""} `;\n                return theme.bg("selectedBg", theme.fg("text", label));',
      'const label = ` Jump to bottom${shortcut ? ` (${shortcut.toLowerCase()})` : ""} ↓ `;\n                return theme.bg("customMessageBg", theme.fg("text", label));'),
     # This workspace intentionally uses xterm. Keep the extended-keys-off warning.
     ('@earendil-works/pi-coding-agent/dist/modes/interactive/interactive-mode.js',
      'return "tmux extended-keys-format is xterm. Pi works best with csi-u. Add `set -g extended-keys-format csi-u` to ~/.tmux.conf and restart tmux.";',
      'return undefined; // Workspace accepts tmux xterm key reporting.'),
     # Compose the prompt over the transcript only; never insert a document row.
     ('pi-claude-code-ui/extensions/index.ts',
      'function patchFullscreenHoverExit(): void {',
      r'''function pinScrolledPrompt(tui: any, screen: string[], layout: any, width: number): string[] {
    const view = layout.primaryScrollView ?? tui.implicitScrollView;
    if (!view || view.isFollowingEnd || !view.scrollTop || tui.activeSearch || tui.hasOverlay() || tui.selectionPressActive || (tui.selectionAnchor && tui.hasActiveSelection())) return screen;
    const findBox = (box: any): any => {
        if (box?.scrollView === view) return box;
        for (const child of box?.children ?? []) {
            const found = findBox(child);
            if (found) return found;
        }
    };
    const box = findBox(layout.root);
    const lines = box?.scrollContentLines;
    const clip = box?.clip;
    if (!lines || !clip || clip.height < 3 || clip.width < 6 || isTerminalImageLine(screen[clip.y] ?? "") || screen[clip.y]?.includes("\x1bP")) return screen;
    // Assistant copy zones also use OSC 133 A. Only the decorated user marker
    // inside a copy-skip span denotes a real prompt, not a shell output line.
    for (let row = view.scrollTop; row >= 0; row--) {
        const line = lines[row];
        if (!line?.includes(USER_PROMPT_MARK) || !line.includes(COPY_SKIP_START)) continue;
        const mark = line.indexOf(COPY_SKIP_START);
        const end = line.indexOf(COPY_SKIP_END,mark);
        if (end < 0 || PiTui.stripTerminalSequences(line.slice(0,end)).trim() !== USER_PROMPT_MARK) continue;
        if (row === view.scrollTop) return screen;
        let label = PiTui.stripTerminalSequences(line.slice(end + COPY_SKIP_END.length)).trim();
        for (let i = row + 1; lines[i]?.includes(copySkip("   ")) && visibleWidth(label) < clip.width; i++) {
            label += " " + PiTui.stripTerminalSequences(lines[i]).trim();
        }
        const text = truncateToWidth(` ❯ ${label}`,clip.width,"…");
        const result = screen.slice();
        result[clip.y] = PiTui.compositeTuiLine(screen[clip.y] ?? "",withUserBand(text,clip.width,userMessageBandAnsi()),clip.x,clip.width,width);
        tui.pinnedPrompt = {view,row,y:clip.y,x:clip.x,width:clip.width};
        return result;
    }
    return screen;
}

function patchFullscreenHoverExit(): void {'''),
     ('pi-claude-code-ui/extensions/index.ts',
      'mouseDispatchTui = this;\n\t\tconst isMove =',
      '''const pin = this.pinnedPrompt;
        if (input.button === 0 && input.release && this.promptPress) {
            const pressed = this.promptPress;
            this.promptPress = undefined;
            if (pin && pin.view === pressed.view && pin.row === pressed.row && input.y === pin.y && input.x >= pin.x && input.x < pin.x + pin.width && !this.hasOverlay()) {
                pin.view.scrollTo(pin.row);
                this.requestViewRender();
            }
            return;
        }
        if (input.button === 0 && !input.release) {
            this.promptPress = undefined;
            if (pin && input.y === pin.y && input.x >= pin.x && input.x < pin.x + pin.width && !this.hasOverlay()) {
                this.promptPress = pin;
                return;
            }
        }
        if (this.promptPress && input.button === 32) return;
        mouseDispatchTui = this;
        const isMove ='''),
     ('pi-claude-code-ui/extensions/index.ts',
      'if (pressHoldsViewAtEnd(view)) {',
      'this.pinnedPrompt = undefined;\n\t\t\tif (pressHoldsViewAtEnd(view)) {'),
     ('pi-claude-code-ui/extensions/index.ts',
      'return originalIndicator.call(this, screen, layout, width);',
      'return pinScrolledPrompt(this, originalIndicator.call(this, screen, layout, width), layout, width);'),
    ]
    return rules
