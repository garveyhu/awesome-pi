// Pi-only forced input. Keep the original interactive callback so paste expansion,
// image attachment ingestion and slash-command handling retain their native path.
export function createForceInputController() {
 let pending=[];
 const restore=(ctx,text)=>{
  const draft=ctx.ui.getEditorText();
  ctx.ui.setEditorText([text,draft].filter(Boolean).join('\n\n'));
 };
 return {
  handle(ctx,editor) {
   if(typeof editor?.onSubmit!=='function' || ctx.isIdle()) return {data:'\r'};
   const readText=()=>editor.getExpandedText?.() ?? ctx.ui.getEditorText();
   // Enter clears the editor and puts input in Pi's steering/follow-up queues.
   // Reuse Pi's dequeue action to atomically collect those queues before aborting.
   if(ctx.hasPendingMessages?.() || !readText().trim()) {
    editor.actionHandlers?.get('app.message.dequeue')?.();
   }
   const text=readText().trim();
   if(!text) return {consume:true};
   if(text.startsWith('/') || text.startsWith('!')) return {data:'\r'};
   const item={text,submit:editor.onSubmit.bind(editor)};
   pending.push(item);
   ctx.ui.setEditorText('');
   try {
    ctx.abort();
   } catch {
    pending=pending.filter(entry=>entry!==item);
    restore(ctx,text);
    ctx.ui.notify('中断失败，插话已恢复到输入框','warning');
   }
   return {consume:true};
  },
  async settled(ctx) {
   if(!pending.length) return;
   const batch=pending;
   pending=[];
   const text=batch.map(entry=>entry.text).join('\n\n');
   try {
    await batch.at(-1).submit(text);
   } catch {
    restore(ctx,text);
    ctx.ui.notify('提交失败，插话已恢复到输入框','warning');
   }
  },
  reset() {pending=[];},
 };
}
