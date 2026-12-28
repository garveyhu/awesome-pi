import { CustomEditor, type ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { nextPrompt } from './suggestion.ts';
import { CURSOR_MARKER, isKeyRelease, matchesKey, renderFakeCursor, sliceByColumn, truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';

const styledFactory = Symbol.for('terminal-ux:claude-editor');

export function registerClaudeEditor(pi: ExtensionAPI) {
 let suggestion = '';
 let redraw: (()=>void) | undefined;
 const refresh = (ctx:any) => {
  suggestion = ctx.mode==='tui' ? nextPrompt(ctx.sessionManager.getBranch()) : '';
  redraw?.();
 };
 pi.on('session_start',(_event,ctx)=>refresh(ctx));
 pi.on('session_tree',(_event,ctx)=>refresh(ctx));
 pi.on('agent_start',()=>{suggestion='';redraw?.();});
 pi.on('agent_settled',(event,ctx)=>{if(!event.aborted) refresh(ctx);});
 pi.on('session_shutdown',()=>{suggestion='';redraw=undefined;});
 // This documented event follows every extension's session_start. In particular,
 // image-paste has now installed its editor, which would overwrite an earlier wrapper.
 pi.on('resources_discover', (_event, ctx) => {
  if (ctx.mode !== 'tui') return;
  const ui = ctx.ui;
  const previous = ui.getEditorComponent();
  if ((previous as any)?.[styledFactory]) return;
  const factory = (tui: any, editorTheme: any, keybindings: any) => {
   // Keep the same instance: clipboard hooks, app actions, IME and mouse hit-testing
   // continue to belong to the original editor. Decorate rendering and handle Tab only for a visible hint.
   const editor = previous?.(tui, editorTheme, keybindings) ?? new CustomEditor(tui, editorTheme, keybindings);
   if (!editor.setPaddingX || !editor.getPaddingX) return editor;
   redraw=()=>tui.requestRender?.();
   const render = editor.render.bind(editor);
   const input = editor.handleInput.bind(editor);
   let shown='';
   const canSuggest = () => suggestion && editor.focused && !editor.getText() && !editor.isShowingAutocomplete?.() && ctx.isIdle() && !ctx.hasPendingMessages();
   editor.handleInput = (key:string) => {
    if (matchesKey(key,'down') && !isKeyRelease(key) && editor.focused && !editor.getText() && !editor.isShowingAutocomplete?.()) {
     const stats={count:0};
     pi.events.emit('terminal-ux:shell-count',stats);
     if (stats.count>0) {
      pi.events.emit('terminal-ux:inspect-shells',undefined);
      return;
     }
    }
    if (shown && shown===suggestion && canSuggest()) {
     if (matchesKey(key,'tab')) {
      const draft=shown;
      shown=suggestion='';
      editor.setText(draft);
      redraw?.();
      return;
     }
     if (matchesKey(key,'escape')) {
      shown=suggestion='';
      redraw?.();
      return;
     }
    }
    const result=input(key);
    if (suggestion && editor.getText()) shown=suggestion='';
    return result;
   };
   const grey = (text: string) => ui.theme?.fg('dim', text) ?? text;
   editor.render = (width: number) => {
    // Pi reapplies default appearance after construction and on thinking changes.
    // Reserve real editor padding so the cursor and mouse agree with the prompt.
    editor.setPaddingX(Math.max(2, editor.getPaddingX()));
    const originalBorder = editor.borderColor;
    editor.borderColor = grey;
    try {
     const lines = render(width);
     // Replace reserved cells, never insert columns or shift the IME cursor marker.
     // Very narrow terminals have insufficient padding; keep their native layout.
     if (width >= 5 && lines.length > 1) lines[1] = grey('❯') + ' ' + sliceByColumn(lines[1], 2, width - 2);
     shown='';
     if (width>=10 && lines[1]?.includes(CURSOR_MARKER) && canSuggest()) {
      const hint=truncateToWidth(suggestion,width-4);
      const [first,...rest]=Array.from(hint);
      lines[1]=grey('❯')+' '+CURSOR_MARKER+renderFakeCursor(first)+grey(rest.join(''))+' '.repeat(Math.max(0,width-2-visibleWidth(hint)));
      shown=suggestion;
     }
     return lines;
    } finally {
     editor.borderColor = originalBorder;
    }
   };
   return editor;
  };
  (factory as any)[styledFactory] = true;
  ui.setEditorComponent(factory);
 });
}
