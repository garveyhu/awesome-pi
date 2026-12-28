"""SIXEL rendering, wheel frames and the Show images setting."""

from pathlib import Path


def build(packages: Path):
    # Only the visible transcript: preserve the original prompt and coordinate hints for the model.
    rules = [('@earendil-works/pi-coding-agent/dist/modes/interactive/interactive-mode.js',
              'const textContent = this.getUserMessageText(message);',
              r'''const rawUserText = this.getUserMessageText(message);
                const textContent = Array.isArray(message.content) && message.content.some(b => b.type === "image")
                    ? rawUserText.replace(/\n(?:\n\[Image: original \d+x\d+, displayed at \d+x\d+\. Multiply coordinates by \d+\.\d{2} to map to original image\.\])+$/, "")
                    : rawUserText;''')]
    cc = 'pi-claude-code-ui/extensions/index.ts'
    rules += [
     # Pi 1.5.2 has no SIXEL image-line recognition. Row-sized SIXEL previews need
     # both layout classification and zero-width DCS handling, without enabling iTerm2.
     ('@earendil-works/pi-tui/dist/terminal-image.js',
      'return line.includes(KITTY_PREFIX) || line.includes(ITERM2_PREFIX);',
      'return line.includes(KITTY_PREFIX) || line.includes(ITERM2_PREFIX) || /\\x1bP[0-9;]*q/.test(line);'),
     ('@earendil-works/pi-tui/dist/utils.js',
      'if (next === "]" || next === "_") {',
      'if (next === "]" || next === "_" || next === "P") {'),
    ]
    # SIXEL tiles are independent rows, unlike Kitty/iTerm placements. Moving one
    # does not invalidate the entire screen. Coalesce view-only wheel frames while
    # large rasters are present, never delay immediate keyboard renders.
    rules += [
     ('@earendil-works/pi-tui/dist/tui-alt-screen.js',
      'const imageAnchorsNeedRedraw = screen.some((line, row) => changedRows[row] && (isImageLine(line) || isImageLine(this.previousScreen[row] ?? "")));',
      r'''const sharedImage = line => isImageLine(line) && !line.includes("\x1bP0;0;q");
        const imageAnchorsNeedRedraw = screen.some((line, row) => changedRows[row] && (sharedImage(line) || sharedImage(this.previousScreen[row] ?? "")));
        this.sixelFrame = screen.some(line => line.includes("\x1bP0;0;q"));'''),
     ('@earendil-works/pi-tui/dist/tui.js',
      'const delay = Math.max(0, TuiBase.MIN_RENDER_INTERVAL_MS - elapsed);',
      'const delay = Math.max(0, (this.sixelFrame && !this.contentChanged ? 42 : TuiBase.MIN_RENDER_INTERVAL_MS) - elapsed);'),
    ]
    # Native previews cache their own raster and may complete asynchronously.
    rules.append((cc,
     'proto.render = function patchedCustomMessageRender(width: number) {',
     '''proto.render = function patchedCustomMessageRender(width: number) {
        if (this.message?.customType==="image-paste-preview") return originalRender.call(this,width);'''))
    # Do not send raster payloads mid-gesture. Request the final static viewport
    # through the TUI, not by replaying stale coordinates into a newer frame.
    rules += [
     ('@earendil-works/pi-tui/dist/tui-alt-screen.js',
      '        this.routeWheel(wheelEvent, wheelDelta);',
      '        this.sixelMotion?.wheel();\n            this.routeWheel(wheelEvent, wheelDelta);'),
     ('@earendil-works/pi-tui/dist/tui-alt-screen.js',
      '        screen = this.compositeFlashes(screen, width, height);',
      '        screen = this.compositeFlashes(screen, width, height);\n        if (this.sixelMotion) screen = this.sixelMotion.paint(screen);'),
    ]
    # Show Pi's native switch even on tmux where our preview renderer supplies
    # SIXEL or character thumbnails. Never change model attachment handling.
    interactive = '@earendil-works/pi-coding-agent/dist/modes/interactive/'
    rules += [
     (interactive+'components/settings-selector.js',
      'if (supportsImages) {\n            // Insert after autocompact',
      '{\n            // Also control pasted previews in terminals without native image support.'),
     (interactive+'components/settings-selector.js',
      'items.splice(2, 0, {\n                id: "image-width-cells",',
      'if (supportsImages) items.splice(2, 0, {\n                id: "image-width-cells",'),
     (interactive+'components/settings-selector.js',
      'items.splice(supportsImages ? 3 : 1, 0, {', 'items.splice(supportsImages ? 3 : 2, 0, {'),
     (interactive+'components/custom-message.js',
      '    setExpanded(expanded) {',
      '''    setShowImages(enabled) {
        if (this.message.customType !== "image-paste-preview") return;
        this.previewHidden = !enabled;
    }
    render(width) {
        return this.previewHidden ? [] : super.render(width);
    }
    setExpanded(expanded) {'''),
     (interactive+'interactive-mode.js',
      'const component = new CustomMessageComponent(message, renderer, this.getMarkdownThemeWithSettings(), this.outputPad, this.getMarkdownTransformers(), options?.messageId, options?.timestamp);',
      '''const component = new CustomMessageComponent(message, renderer, this.getMarkdownThemeWithSettings(), this.outputPad, this.getMarkdownTransformers(), options?.messageId, options?.timestamp);
                    component.setShowImages(this.settingsManager.getShowImages());'''),
     (interactive+'interactive-mode.js',
      '''if (child instanceof ToolExecutionComponent) {
                            child.setShowImages(enabled);
                        }
                    }''',
      '''if (child instanceof ToolExecutionComponent || child instanceof CustomMessageComponent) {
                            child.setShowImages(enabled);
                        }
                    }
                    this.chatContainer.invalidate();
                    this.ui.requestRender();'''),
    ]
    return rules
