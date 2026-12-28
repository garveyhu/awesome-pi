"""Hover-only copy icon, mouse reporting and silent clipboard success."""

from pathlib import Path


def build(packages: Path):
    rules = []
    ui_path = 'pi-claude-code-ui/extensions/index.ts'
    installed_ui = (packages/ui_path).read_text()
    copy_code = Path(__file__).with_name('pi-code-copy.ts').read_text()
    copy_anchor = 'function patchAssistantFullscreenMouse(): void {'
    copy_start = '// Copy from Markdown, not terminal rows:'
    copy_before = copy_anchor
    if copy_start in installed_ui:
        copy_before = installed_ui[installed_ui.index(copy_start):installed_ui.index(copy_anchor)] + copy_anchor
    rules += [
     (ui_path,copy_before,copy_code+'\n'+copy_anchor),
     (ui_path,'proto.handleMouse = function patchedAssistantHandleMouse(event: TuiMouseEvent) {',
      '''const renderMessage = proto.render;
    proto.render = function(width:number) { return codeCopyLines(this,renderMessage.call(this,width)); };
    proto.handleMouse = function patchedAssistantHandleMouse(event: TuiMouseEvent) {
        const copy = codeCopyMouse(this,event);
        if (copy) return copy;'''),
    ]
    # tmux otherwise requests drag-only reporting, so hover controls never appear.
    rules.append(('@earendil-works/pi-tui/dist/tui-alt-screen.js',
     'const mouseSequence = process.env.TMUX !== undefined ||',
     'const mouseSequence = process.env.TMUX !== undefined ? ENABLE_ALL_MOTION_MOUSE :'))
    alt_screen = '@earendil-works/pi-tui/dist/tui-alt-screen.js'
    rules += [
     (alt_screen,'async copyTextToClipboard(text) {','async copyTextToClipboard(text, {silentSuccess = false} = {}) {'),
     (alt_screen,'this.flash(ok ? "Copied!" : typeof result', 'if (!ok || !silentSuccess) this.flash(ok ? "Copied!" : typeof result'),
     (alt_screen,'this.flash("Copied!");', 'if (!silentSuccess) this.flash("Copied!");'),
    ]
    # Ctrl+C uses the active selection path. Keep errors visible, not the success toast.
    rules.append((alt_screen, 'return this.copyTextToClipboard(text);\n    }\n    /** Drop the text selection',
                  'return this.copyTextToClipboard(text, {silentSuccess:true});\n    }\n    /** Drop the text selection'))
    return rules
