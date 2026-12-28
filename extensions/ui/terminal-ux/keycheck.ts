import type { ExtensionAPI, KeybindingsManager } from '@earendil-works/pi-coding-agent';
import { matchesKey, truncateToWidth, type Component, type TUI } from '@earendil-works/pi-tui';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createForceInputController } from './force-input.ts';

const actions = ['tui.input.newLine', 'tui.input.submit', 'app.interrupt', 'app.message.copy', 'app.message.followUp'] as const;
type KeyEvent = { key: string; hex: string; actions: string[] };
type Report = { bindings: Record<string,string[]>; events: KeyEvent[] };

// Only record control/modified-key encodings, never ordinary typed text or pasted content.
export function describeKey(data: string, kb: KeybindingsManager): KeyEvent | undefined {
 if (!/^(?:[\r\n\x03\x04\x11\x18\x1b]|\x1b[\rc]|\x1b\[(?:\d+[;:]?)+[u~]|\[(?:13;[25]|27;[25];13)[u~])$/.test(data)) return;
 const keys = ['shift+enter','ctrl+enter','alt+enter','enter','ctrl+j','alt+c','ctrl+c','ctrl+x','ctrl+q','ctrl+d','escape'];
 const key = keys.find(key => matchesKey(data, key)) ?? '按键片段';
 return { key, hex: Buffer.from(data).toString('hex'), actions: actions.filter(action => kb.matches(data, action)) };
}

export function createKeycheck(tui: Pick<TUI,'requestRender'>, theme: {fg(color: any,text: string): string}, kb: KeybindingsManager, done: (report: Report) => void): Component {
 const report: Report = {bindings:Object.fromEntries(actions.map(action=>[action,kb.getKeys(action)])),events:[]};
 return {
  invalidate() {},
  render(width) {
   return [
    theme.fg('accent','按键检测：这里不会发送聊天，也不会调用模型'),
    '依次按 Shift+Enter、Ctrl+Enter、Alt+C、Ctrl+C；Ctrl+D 保存并返回。',
    ...actions.map(action=>`${action}: ${report.bindings[action].join(', ') || '(未绑定)'}`),
    ...report.events.slice(-8).map(event=>`${event.key} | hex=${event.hex} | ${event.actions.join(', ') || '(无匹配动作)'}`),
   ].map(line=>truncateToWidth(line,width));
  },
  handleInput(data) {
   if (matchesKey(data,'ctrl+d')) { done(report); return; }
   const event=describeKey(data,kb);
   if (!event) return;
   report.events.push(event);
   if (report.events.length>32) report.events.shift();
   tui.requestRender();
  },
 };
}

export function registerKeycheck(pi: ExtensionAPI) {
 let checking=false;
 const forceInput=createForceInputController();
 let terminal: {getFocusedComponent?:()=>unknown;hasActiveSelection?:()=>boolean;copyActiveSelectionToClipboard?:()=>Promise<boolean>} | undefined;
 let unsubscribe:(()=>void)|undefined;
 pi.on('session_start',(_event,ctx)=>{
  unsubscribe?.();
  unsubscribe=undefined;
  if(ctx.mode!=='tui') return;
  unsubscribe=ctx.ui.onTerminalInput(data=>{
   if(checking) return;
   // Busy: abort first, then dispatch the captured interactive input after the run settles.
   if(matchesKey(data,'ctrl+enter')) return forceInput.handle(ctx,terminal?.getFocusedComponent?.());
   // Windows maps Alt+C to Ctrl+C. Like Claude, prefer copying a transcript selection.
   // Without a selection, leave Ctrl+C untouched so it can still interrupt Pi.
   if(matchesKey(data,'ctrl+c') && terminal?.hasActiveSelection?.() && terminal.copyActiveSelectionToClipboard) {
    void terminal.copyActiveSelectionToClipboard().catch(()=>ctx.ui.notify('复制选区失败','warning'));
    return {consume:true};
   }
  });
 });
 pi.on('agent_settled',(_event,ctx)=>forceInput.settled(ctx));
 pi.on('session_shutdown',()=>{unsubscribe?.();unsubscribe=undefined;terminal=undefined;checking=false;forceInput.reset();});
 pi.registerCommand('keycheck', {
  description:'检测实际收到的换行、插话、复制与中断键，不发送聊天',
  handler:async (_args,ctx)=>{
   if (ctx.mode!=='tui') {ctx.ui.notify('keycheck 仅在交互终端可用','warning');return;}
   let report:Report|undefined;
   checking=true;
   try {
    report=await ctx.ui.custom<Report>((tui,theme,kb,done)=>createKeycheck(tui,theme,kb,done),{blocked:{kind:'question',message:'请测试快捷键，Ctrl+D 返回'}});
   } finally {checking=false;}
   if (!report) return;
   const agentDir=process.env.PI_CODING_AGENT_DIR;
   if (!agentDir) {ctx.ui.notify('未设置 PI_CODING_AGENT_DIR，未保存检测记录','warning');return;}
   const dir=join(agentDir,'state');
   await mkdir(dir,{recursive:true,mode:0o700});
   const path=join(dir,'keycheck.json');
   await writeFile(path,JSON.stringify({at:new Date().toISOString(),...report},null,2)+'\n',{mode:0o600});
   ctx.ui.notify(`按键检测已保存：${path}`,'info');
  },
 });
 return (tui: typeof terminal)=>{terminal=tui;};
}
