// Injected in pi-background-tasks alongside /bg-attach. Never forward keys to a shell.
type ShellView = Pick<BgTask,'name'|'command'|'id'|'status'|'startedAt'|'endedAt'|'exitCode'|'mode'> & {tail?:string[]};
const earlier: ShellView[] = [];
const cleanShell = (s:string) => sanitizeLogOutput(s).replace(/[\x00-\x1f\x7f-\x9f]/g,' ');
function shellTail(task:BgTask) {
  const buffer=task.console.terminal.buffer.active;
  const tail:string[]=[];
  for(let i=buffer.length-1;i>=0 && tail.length<8;i--) {
    const text=buffer.getLine(i)?.translateToString(true) ?? '';
    if(text || tail.length) tail.unshift(cleanShell(text));
  }
  return tail;
}
// Keep bounded snapshots, not process handles or disposed terminal buffers.
pi.on('session_shutdown',()=>{ earlier.length=0; });
pi.on('tool_execution_end', event=>{
  if(event.toolName!=='bg_start' || event.isError) return;
  const task=tasks.get((event.result.details as any)?.id);
  if (!task) return;
  const save=async()=>{
    await flushConsole(task);
    if(!uiCtx || tasks.get(task.id)!==task) return;
    const {id,name,command,status,mode,startedAt,endedAt,exitCode}=task;
    earlier.unshift({id,name,command:command.slice(0,4096),status,mode,startedAt,endedAt,exitCode,tail:shellTail(task)});
    if(earlier.length>100) earlier.pop();
  };
  if(task.done.signal.aborted) void save();
  else task.done.signal.addEventListener('abort',()=>void save(),{once:true});
});
let inspecting=false;
async function inspectShells() {
  const ctx=uiCtx;
  if(inspecting || ctx?.mode!=='tui') return;
  if(!tasks.size && !earlier.length) return ctx.ui.notify('本次会话还没有后台任务','info');
  inspecting=true;
  try {
    await ctx.ui.custom<void>((tui,theme,_kb,done)=>{
      const initial=getRunningTasks();
      let detail:ShellView|undefined=initial.length===1 ? initial[0] : undefined;
      let selected=0, expanded=!initial.length, error='';
      let confirm:BgTask|undefined;
      let rows:(ShellView|null)[]=[], hits=new Map<number,number>();
      const timer=setInterval(()=>tui.requestRender(),500);
      timer.unref?.();
      const dim=(s:string)=>theme.fg('muted',s);
      const live=(job:ShellView|null|undefined):job is BgTask=>!!job && tasks.get(job.id)===job && job.status==='running';
      function open(i:number) {
        selected=i;
        if(rows[i]===null) expanded=!expanded;
        else detail=rows[i] ?? undefined;
        error=''; tui.requestRender();
      }
      return {
        dispose(){clearInterval(timer);},invalidate(){},
        render(width) {
          const height=Math.max(5,Math.min(20,tui.terminal.rows-2));
          const inner=Math.max(1,width-4);
          const lines=[theme.fg('dim','─'.repeat(width))];
          const add=(s='')=>lines.push('  '+truncateToWidth(s,inner));
          hits.clear();
          if(!detail) {
            const active=getRunningTasks();
            const past=[...Array.from(tasks.values()).filter(t=>t.status!=='running').reverse(),...earlier.filter(t=>!tasks.has(t.id))];
            const previous=rows[selected];
            rows=[...active,...(past.length?[null]:[]),...(expanded?past:[])];
            const same=rows.findIndex(row=>row===previous || (row && row.id===previous?.id));
            selected=same>=0?same:Math.max(0,Math.min(selected,rows.length-1));
            add(theme.bold('Background'));add(dim(`${active.length} shell${active.length===1?'':'s'}`));add();
            const limit=Math.max(1,height-7),first=Math.max(0,selected-limit+1);
            const col=Math.max(4,Math.min(56,inner-16));
            rows.slice(first,first+limit).forEach((job,i)=>{
              const n=first+i, current=selected===n;
              const cursor=current?'❯ ':'  ';
              if(!job && i>0) add();
              hits.set(lines.length,n);
              if(!job) return add(`${cursor}  Earlier in this session (${past.length}) ${expanded?'▾':'▸'}`);
              const cmd=truncateToWidth(cleanShell(job.command.slice(0,512)),col,'…',true);
              add(cursor+'● '+(current?'\x1b[38;2;171;182;240m'+cmd+'\x1b[39m':cmd)+'  '+dim(job.status));
            });
            add();
            add(dim('↑/↓ to navigate · x to stop · enter to view · esc to close'));
          } else {
            const job=detail;
            add(theme.bold(cleanShell(job.name))); add(dim('shell')); add();
            add(theme.bold('Status:   ')+job.status+(job.exitCode==null?'':` (exit code ${job.exitCode})`));
            add(theme.bold('Runtime:  ')+formatWidgetDuration((job.endedAt??Date.now())-job.startedAt));
            const cw=Math.max(1,inner-10);
            const cmd=wrapTextWithAnsi(cleanShell(job.command.slice(0,cw*6)),cw);
            cmd.slice(0,3).forEach((line,i)=>add((i?'          ':theme.bold('Command:  '))+(i===2 && cmd.length>3?truncateToWidth(line,Math.max(1,cw-1),'')+'…':line)));
            add();add(theme.bold('Output'));
            const output=tasks.get(job.id)===job?shellTail(job as BgTask):job.tail??earlier.find(t=>t.id===job.id)?.tail??[];
            for(const line of (output.length?output:['No output yet']).slice(-Math.max(1,height-lines.length-2))) add(dim(line));
            add();add(dim(`← go back · ${live(job)?'x to stop · ':''}enter/space to close · esc to close`));
          }
          if(confirm && !live(confirm)) confirm=undefined;
          if(confirm || error) lines[lines.length-1]=theme.fg('warning',confirm?`  Stop ${cleanShell(confirm.name)}? y confirm · n cancel`:'  '+error);
          if(lines.length>height) lines.splice(height-1,lines.length-height);
          return lines.map(l=>truncateToWidth(l,width));
        },
        handleMouse(e) {
          const i=hits.get(e.y);
          if(!detail && !confirm && e.type==='click' && e.button==='left' && i!==undefined) {
            open(i);return {handled:true};
          }
        },
        handleInput(key) {
          const job=detail??rows[selected];
          if(confirm) {
            const target=confirm;confirm=undefined;
            if(key==='y' && live(target)) void sendTaskSignal(target,'SIGTERM').catch(()=>{error='Stop failed';tui.requestRender();});
          } else if(matchesKey(key,'escape') || key===' ' || (detail && matchesKey(key,'enter'))) return done();
          else if(detail && matchesKey(key,'left')) {detail=undefined;error='';}
          else if(key==='x' && live(job)) confirm=job;
          else if(!detail && (matchesKey(key,'enter') || matchesKey(key,'right'))) return open(selected);
          else if(!detail && matchesKey(key,'up')) selected=Math.max(0,selected-1);
          else if(!detail && matchesKey(key,'down')) selected=Math.min(rows.length-1,selected+1);
          tui.requestRender();
        },
      };
    },{overlay:true,overlayOptions:{anchor:'bottom-center',width:'100%'}});
  } finally {inspecting=false;}
}
pi.events.on('terminal-ux:shell-count',(data:unknown)=>{
  if(data && typeof data==='object' && 'count' in data) data.count=runningTasks.size;
});
pi.events.on('terminal-ux:inspect-shells',inspectShells);
pi.registerCommand('shells',{description:'查看后台命令、运行时间和输出',handler:async()=>inspectShells()});
