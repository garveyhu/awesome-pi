"""Focused child editor, queued messages and child transcript."""

from pathlib import Path


def build(packages: Path):
    rules = []
    fleet = '@tintinweb/pi-subagents/src/ui/fleet-list.ts'
    viewer = '@tintinweb/pi-subagents/src/ui/conversation-viewer.ts'
    # Real fullscreen agent editor. Leave compact/regular-mode and read-only
    # conversation viewers on the upstream navigation-only implementation.
    subagents = '@tintinweb/pi-subagents/src/index.ts'
    rules += [
     (viewer,'import { type Component, type Focusable, Input, Markdown,',
      'import { Editor, CURSOR_MARKER, renderFakeCursor, sliceByColumn, type Component, type Focusable, Input, Markdown,'),
     (viewer,'private onSteer?: (message: string) => void,','private onSteer?: (message: string) => void | boolean | Promise<boolean>,'),
     (viewer,'this.fullscreen = tui.mode === "fullscreen";', 'this.fullscreen = tui.mode === "fullscreen";\n    this.initChat();'),
     (viewer,'  handleInput(data: string): void {\n    if (this.closed) return;',
      '  handleInput(data: string): void {\n    if (this.closed) return;\n    if (this.chat && this.chatInput(data)) return;'),
     (viewer,'    const view = this.viewport;\n    const onScrollbar =',
      '''    const view = this.viewport;
    if(this.chat && event.y>=this.chatTop && event.y<this.chatTop+this.chatHeight) {
      if(event.type==="click") this.chat.handleMouse({...event,y:event.y-this.chatTop,height:this.chatHeight});
      if(event.type!=="wheel") return {handled:true,render:event.type==="click"};
    }
    const onScrollbar ='''),
     (viewer,'    const th = this.theme;\n    const innerW =',
      '''    const chatLines=this.chat ? this.chatLines(width) : [];
    this.chatHeight=chatLines.length;
    const th = this.theme;
    const innerW ='''),
     (viewer,'    // Keep the footer on screen even in a terminal shorter than the chrome.',
      '    // Keep the footer on screen even in a terminal shorter than the chrome.\n    // Fullscreen chat returns before this point.'),
     (viewer,'    // Content area — rebuild every render (live data, no cache needed)',
      '''    // Content area — rebuild every render (live data, no cache needed)
    if(this.chat) this.chatTop=rows-this.chatHeight;'''),
     (viewer,'    // inside it. Neither scrolling nor new messages change its position.',
      r'''    // inside it. Neither scrolling nor new messages change its position.
    if(this.chat){
      if(!this.scrollView.isFollowingEnd && maxScroll>0) {
        const label=truncateToWidth(` Jump to bottom (${this.keys.jumpToLatestLabel().toLowerCase()}) ↓ `,width);
        const col=Math.floor((width-visibleWidth(label))/2);
        this.latestTarget={row:lines.length,start:col,end:col+visibleWidth(label)};
        lines.push(" ".repeat(col)+"\x1b[48;2;41;41;41m"+label+"\x1b[49m");
      }else lines.push("");
      const body=lines.slice(0,Math.max(0,this.chatTop));
      while(body.length<this.chatTop)body.push("");
      return [...body,...chatLines,...dock].slice(-this.tui.terminal.rows).map(line=>truncateToWidth(line,width,"",true));
    }'''),
     (viewer,'  private chromeLines(): number {',
      '''  private chromeLines(): number {
    if(this.chat) return 2 + (this.invocationLine()?1:0) + (this.record.status==="running" && this.tui.terminal.rows>=14?1:0) + 1 + this.chatHeight;'''),
     (viewer,'  dispose(): void {\n    this.closed = true;',
      '''  dispose(): void {
    this.closed = true;
    if(this.chat){
      this.chat.focused=false;
      this.chat.onChange=undefined;this.chat.onSubmit=undefined;
      if(!this.chat.getText() && !this.sending) ConversationViewer.drafts.delete(this.record);
    }'''),
     (fleet,'  private agentEntries(): AgentEntry[] {',
      '''  sendChat?: (record:AgentRecord, message:string)=>Promise<boolean>;
  private agentEntries(): AgentEntry[] {'''),
     (fleet,'(message: string) => this.manager.steer(record.id, message),',
      '(message: string) => this.sendChat ? this.sendChat(record,message) : this.manager.steer(record.id, message),'),
     (fleet,'    push("");\n\n    this.lineRoster = lineRoster;', '    this.lineRoster = lineRoster; // no trailing blank row'),
     (subagents,'  function setFleetViewEnabled(b: boolean): void {',
      '''  fleet.sendChat = async (record, message) => {
    const ctx=currentCtx;
    if (!ctx || manager.getRecord(record.id)!==record || !record.session) return false;
    if (record.status==="queued") return manager.steer(record.id,message);
    if (record.status==="running") {
      await steerAgent(record.session,message);
      record.resultConsumed=false;
      pi.events.emit("subagents:steered",{id:record.id,message});
      return true;
    }
    // Same admission, transcript and turn budget as a direct @handle resume.
    if (!isTopLevelAgent(record)) return false;
    return !!(await startBackgroundResume(ctx,record,message,{
      outputTranscript:getAgentConfig(record.type)?.outputTranscript ?? getOutputTranscriptDefault(),
      maxTurns:resumeTurnLimit(record),
    }));
  };
  function setFleetViewEnabled(b: boolean): void {'''),
     (subagents,'}, keybindings, (message: string) => manager.steer(record.id, message), showCost,',
      '}, keybindings, (message: string) => fleet.sendChat!(record,message), showCost,'),
    ]
    # The fullscreen agent viewer has its own text viewport and doesn't inherit
    # the main transcript's component hit testing or pending-message widget.
    rules += [
     (viewer,'    const messages = this.session.messages;',
      '''    const messages = this.session.messages;
    this.rowActions.clear();'''),
     (viewer,'      lines.push(th.fg("dim", "(waiting for first message...)"));',
      '''      if(this.chat) this.appendQueued(lines,width);
      if(!lines.length) lines.push(th.fg("dim", "(waiting for first message...)"));'''),
     (viewer,'    let needsSeparator = false;\n    for (const msg of messages) {',
      '''    let needsSeparator = false;
    for (const msg of messages) {
      if(this.chat && (msg.role==="user" || msg.role==="assistant")) {
        this.renderChatTurn(msg,lines,width,results,foldedCalls,needsSeparator);
        needsSeparator=true;
        continue;
      }'''),
     (viewer,'    // Streaming indicator for running agents',
      '''    if(this.chat) this.appendQueued(lines,width);
    // Streaming indicator for running agents'''),
     (viewer,'    const visible = contentLines.slice(visibleStart, visibleStart + viewportHeight);',
      '''    const visible = contentLines.slice(visibleStart, visibleStart + viewportHeight);
    this.paintedActions.clear();
    for(let i=0;i<visible.length;i++){
      const action=this.rowActions.get(visibleStart+i);
      if(action) this.paintedActions.set(lines.length+i,action);
    }'''),
     (viewer,'    if (event.type === "move") {\n      this.scrollView.setScrollbarActive(onScrollbar);',
      '''    if(!onScrollbar && event.type==="click" && event.button==="left") {
      const action=this.paintedActions.get(event.y);
      if(action){action();this.tui.requestRender();return {handled:true,render:true};}
    }
    if (event.type === "move") {
      this.scrollView.setScrollbarActive(onScrollbar);'''),
     (viewer,'      this.toolsExpanded = !this.toolsExpanded;',
      '      this.toolsExpanded = !this.toolsExpanded;\n      this.expandedCalls.clear();'),
     (viewer,'      component.setExpanded(this.toolsExpanded);',
      '      component.setExpanded(this.expandedCalls.get(call.id) ?? this.toolsExpanded);'),
    ]
    # The focused child uses the same SDK message components and gutters as main.
    rules += [
     (viewer,'import { type AgentSession, getMarkdownTheme, ToolExecutionComponent }',
      'import { type AgentSession, getMarkdownTheme, ToolExecutionComponent, AssistantMessageComponent, UserMessageComponent }'),
     (viewer,'const contentLines = this.fullscreen ? this.scrollView.render(width - 1) : this.buildContentLines(innerW);',
      'const contentLines = this.fullscreen ? this.scrollView.render(this.chat ? width : width - 1) : this.buildContentLines(innerW);'),
     (viewer,'lines.push(row(visible[i] ?? "", scrollbar));',
      '''if(this.chat) lines.push(truncateToWidth(visible[i] ?? "",width-(scrollbar?1:0),"",true)+(scrollbar??""));
      else lines.push(row(visible[i] ?? "", scrollbar));'''),
    ]
    start, end = '// workspace agent chat begin', '// workspace agent chat end'
    source = (packages / viewer).read_text()
    anchor = 'export class ConversationViewer implements Component, Focusable {'
    if start in source:
        anchor = source[source.index(start):source.index(end) + len(end)]
    block = Path(__file__).with_name('pi-agent-chat.ts').read_text()
    rules.append((viewer,anchor,('' if start in source else anchor+'\n') + start+'\n'+block+end))
    return rules
