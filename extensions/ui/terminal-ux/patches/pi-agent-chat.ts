  // Fullscreen only. Keep the editor and its undo/paste state local to this
  // agent, never to the main session or a sibling with the same display name.
  private static drafts = new WeakMap<AgentRecord, Editor>();
  private chat?: Editor;
  private chatTop = 0;
  private chatHeight = 0;
  private chatHint = '';
  private sending = false;
  private pasteGeneration = 0;
  private pasting = false;

  // Only inject plain text, as one bracketed paste. A delayed reply must not
  // follow a focus switch, new draft, or completed submission.
  private async pasteText() {
    if(this.pasting) return;
    this.pasting=true;
    const generation=this.pasteGeneration;
    try {
      const {execFile}=await import('node:child_process');
      const text=await new Promise<string>((resolve,reject)=>{
        execFile('win',['clip'],{encoding:'utf8',timeout:10000,maxBuffer:16*1024*1024},
          (err,value)=>err ? reject(err) : resolve(value));
      });
      if(!this.closed && this.focused && generation===this.pasteGeneration && text){
        this.chat!.handleInput('\x1b[200~'+text.replace(/\x1b\[20[01]~/g,'')+'\x1b[201~');
      }
    }catch{
      if(!this.closed && generation===this.pasteGeneration) this.chatHint='未读取到剪贴板文字';
    }finally{
      this.pasting=false;
      if(!this.closed) this.tui.requestRender();
    }
  }
  private initChat() {
    if (!this.fullscreen || !this.onSteer) return;
    const editor = ConversationViewer.drafts.get(this.record) ?? new Editor(this.tui, {
      borderColor: (s:string) => `\x1b[38;2;0;149;178m${s}\x1b[39m`,
      selectList: {} as any,
    }, {paddingX:2});
    this.chat = editor;
    ConversationViewer.drafts.set(this.record,editor);
    editor.onChange=()=>{ this.chatHint=''; };
    editor.onSubmit=async (message:string)=>{
      if (!message) return;
      this.pasteGeneration++;
      this.sending=true;
      this.outgoing=message;
      this.jumpToLatest();
      try {
        const accepted=await this.onSteer!(message);
        if (accepted===false) throw new Error('unavailable');
        this.chatHint='';
        if (!this.closed) this.jumpToLatest();
      } catch {
        editor.setText(message);
        this.chatHint='未发送，草稿已保留。请检查子会话状态';
      } finally {
        this.outgoing='';
        this.sending=false;
        if (!this.closed) this.tui.requestRender();
      }
    };
  }

  private chatInput(data:string) {
    const editor=this.chat!;
    if (this.sending) return true;
    if (process.env.PI_DESKTOP_BRIDGE==='win' && (matchesKey(data,'ctrl+v') || matchesKey(data,'alt+v'))) {
      void this.pasteText();
      return true;
    }
    if (matchesKey(data,'escape')) {
      this.closed=true;
      this.done(undefined);
      return true;
    }
    if (matchesKey(data,'ctrl+x') && !editor.getText() && this.isStoppable()) {
      if (this.stopArmed) {this.stopArmed=false;this.onStop?.();}
      else this.stopArmed=true;
      this.tui.requestRender();
      return true;
    }
    this.stopArmed=false;
    if (this.keys.expand(data) || this.keys.pageUp(data) || this.keys.pageDown(data) ||
        this.keys.bottom(data) || matchesKey(data,'ctrl+home')) return false;
    if (!editor.getText() && (matchesKey(data,'up') || matchesKey(data,'down'))) return false;
    // In particular x, b, m, j, k and q are text, not viewer hotkeys.
    editor.handleInput(data);
    this.tui.requestRender();
    return true;
  }

  private chatLines(width:number) {
    const editor=this.chat!;
    editor.focused=this.focused;
    const lines=editor.render(width).slice();
    if (width>=6) {
      const marker=this.theme.fg('dim','❯ ');
      if (!editor.getText()) {
        const hint=truncateToWidth(`Message @${this.record.alias || this.record.handle || this.record.type}…`,width-3);
        lines[1]=marker+(this.focused ? CURSOR_MARKER : '')+renderFakeCursor('M')+this.theme.fg('dim',hint.slice(1));
      } else lines[1]=marker+sliceByColumn(lines[1],2,width-2);
    }
    const hint=this.stopArmed ? '再按 Ctrl+X 停止任务' : this.chatHint;
    const tag=truncateToWidth(` ${stripTerminalSequences(hint || this.record.description).replace(/[\r\n]/g,' ')} `,Math.max(1,width-2));
    lines[0]=editor.borderColor('─'.repeat(Math.max(0,width-visibleWidth(tag))))+'\x1b[48;2;0;149;178m\x1b[30m'+tag+'\x1b[0m';
    return lines.map(line=>truncateToWidth(line,width,'',true));
  }

  // The overlay flattens the transcript to strings. Keep hit targets for the
  // last *painted* viewport, not the scroll offset of a later input event.
  private rowActions = new Map<number,()=>void>();
  private paintedActions = new Map<number,()=>void>();
  private foldedMessages = new WeakSet<object>();
  private expandedCalls = new Map<string,boolean>();
  private outgoing = '';

  private bindRows(start:number,end:number,action:()=>void) {
    for(let i=start;i<end;i++) this.rowActions.set(i,action);
  }
  // Render only visible text. Never pass hidden thinking, tool calls, or
  // timing metadata to a second assistant component inside this viewer.
  private bubbleCache=new WeakMap<object,{text:string,component:Component}>();
  private bubble(msg:AgentMessage,text:string,width:number):string[] {
    const user=msg.role==='user';
    if(this.toolRendering && (user || this.markdownMode()!=='off')) {
      try {
        let cached=this.bubbleCache.get(msg);
        if(!cached || cached.text!==text){
          const component=user ? new UserMessageComponent(text) : new AssistantMessageComponent(
            {...msg,role:'assistant',content:[{type:'text',text}]} as any,true);
          cached={text,component}; this.bubbleCache.set(msg,cached);
        }
        // Remove only external padding. Markdown's internal blank lines stay.
        const rows=cached.component.render(width);
        let first=0,end=rows.length;
        while(first<end && !stripTerminalSequences(rows[first]).trim()) first++;
        while(end>first && !stripTerminalSequences(rows[end-1]).trim()) end--;
        if(first<end) return rows.slice(first,end);
      }catch{ /* Fall back to literal text if Markdown cannot render. */ }
    }
    const body=wrapTextWithAnsi(text,Math.max(1,width-3));
    return body.map((line,i)=>{
      const row=truncateToWidth((i?'   ':user?' ❯ ':' ● ')+line,width,'…',true);
      return user?'\x1b[48;2;61;61;61m'+row+'\x1b[49m':row;
    });
  }

  private renderChatTurn(msg:Extract<AgentMessage,{role:'user'|'assistant'}>,lines:string[],width:number,
      results:Map<string,ToolResultPart>, folded:Set<string>,separator:boolean) {
    const th=this.theme;
    const text=typeof msg.content==='string'?msg.content:extractText(msg.content);
    const plain=stripTerminalSequences(text).trim();
    if(plain){
      if(separator && lines.length) lines.push('');
      const start=lines.length;
      const fromMain=msg.role==='user' && !separator;
      if(this.foldedMessages.has(msg)) {
        const label=fromMain?'From main':msg.role==='user'?'❯':'●';
        lines.push(th.fg('muted',` ▸ ${label} · ${plain.replace(/\s+/g,' ')}`));
      } else {
        if(fromMain) lines.push(th.fg('dim',' › From main'));
        lines.push(...this.bubble(msg,plain,width));
      }
      this.bindRows(start,lines.length,()=>{
        if(!this.foldedMessages.delete(msg)) this.foldedMessages.add(msg);
      });
    }
    if(msg.role!=='assistant') return;
    for(const call of msg.content){
      if(call.type!=='toolCall') continue;
      const result=results.get(call.id);
      const expanded=this.expandedCalls.get(call.id)??this.toolsExpanded;
      if(lines.length) lines.push('');
      const first=lines.length;
      const notRun=msg.stopReason==='aborted'?'Operation aborted':msg.stopReason==='error'?msg.errorMessage||'Error':undefined;
      if(call.name==='bash' && !result && !notRun && this.record.status==='running' && typeof call.arguments?.command==='string'){
        const elapsed=Math.max(0,Math.floor((Date.now()-(msg.timestamp??this.record.startedAt))/1000));
        const command=stripTerminalSequences(call.arguments.command);
        lines.push(th.fg('muted',`  ${expanded?'▾':'▸'} Running 1 shell command · ${elapsed}s…`));
        if(expanded){
          const {text,elided}=capResult(command);
          const rows=wrapTextWithAnsi(text,Math.max(1,width-6));
          rows.forEach((line,i)=>lines.push(th.fg('dim',(i?'      ':'  └ $ ')+line)));
          if(elided) lines.push(th.fg('dim',truncationNote(elided)));
          lines.push(th.fg('dim','      正在执行，尚无最终结果'));
        }else lines.push(th.fg('dim',`    └ $ ${command.replace(/\s+/g,' ')}`));
      }else if(this.toolRendering){
        folded.add(call.id);
        const rows=this.toolBlockLines(call,result,notRun,width);
        let begin=0,end=rows.length;
        while(begin<end && !stripTerminalSequences(rows[begin]).trim()) begin++;
        while(end>begin && !stripTerminalSequences(rows[end-1]).trim()) end--;
        lines.push(...rows.slice(begin,end));
      }else{
        lines.push(th.fg('muted',`  ${expanded?'▾':'▸'} ${call.name}`));
        if(expanded) lines.push(...this.rawLines(capResult(stripTerminalSequences(JSON.stringify(call.arguments??{}))).text,width,true));
      }
      this.bindRows(first,lines.length,()=>{
        this.expandedCalls.set(call.id,!expanded);
        const block=this.toolBlocks.get(call.id);
        if(block){block.component.setExpanded(!expanded);block.rows=undefined;}
      });
    }
  }

  private appendQueued(lines:string[],width:number) {
    // Pi removes queued input on message_start. Read the real queue rather
    // than saving a second transcript or matching repeated messages by text.
    const queued=[...(this.record.pendingSteers??[]),...(this.session.getSteeringMessages?.()??[]),
      ...(this.session.getFollowUpMessages?.()??[])];
    const show=(text:string,status:string)=>{
      lines.push('',this.theme.fg('muted','   '+status));
      lines.push(...this.bubble({role:'user',content:text,timestamp:0},stripTerminalSequences(text),width));
    };
    for(const text of queued) show(text,'已排队，等待子任务处理');
    if(this.outgoing && !queued.includes(this.outgoing)) show(this.outgoing,'发送中…');
  }
