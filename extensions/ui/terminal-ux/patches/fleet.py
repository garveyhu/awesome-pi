"""Fleet dashboard, launch grouping and child navigation."""

from pathlib import Path


def build(packages: Path):
    rules = []
    cc = 'pi-claude-code-ui/extensions/index.ts'
    fleet = '@tintinweb/pi-subagents/src/ui/fleet-list.ts'
    viewer = '@tintinweb/pi-subagents/src/ui/conversation-viewer.ts'
    rules += [
     # FleetView owns left. Leave down to the editor only while there are shells.
     ('@tintinweb/pi-subagents/src/index.ts',
      'let fleetViewEnabled = true;',
      '''fleet.hasLiveShells = () => {
    const stats = {count:0};
    pi.events.emit("terminal-ux:shell-count",stats);
    return stats.count>0;
  };
  let fleetViewEnabled = true;'''),
     ('@tintinweb/pi-subagents/src/ui/fleet-list.ts',
      'export type FleetUICtx = {',
      'export type FleetUICtx = {\n  setStatus?(key:string, value:string|undefined): void;'),
     ('@tintinweb/pi-subagents/src/ui/fleet-list.ts',
      'const isActivator = matchesKey(data, "down") || matchesKey(data, "left");',
      'const isActivator = (matchesKey(data, "down") && !this.hasLiveShells()) || matchesKey(data, "left");'),
     ('@tintinweb/pi-subagents/src/ui/fleet-list.ts',
      '  setUICtx(ui: FleetUICtx): void {',
      '''  hasLiveShells = () => false;
  private footerCount = 0;
  setUICtx(ui: FleetUICtx): void {'''),
     ('@tintinweb/pi-subagents/src/ui/fleet-list.ts',
      'const hasRows = this.enabled && this.roster().length > 1;',
      '''const roster = this.enabled ? this.roster() : [];
    const hasRows = roster.length > 1;
    const count = roster.filter(row => row.kind === "agent" && (row.record.status === "running" || row.record.status === "queued")).length;
    if (count !== this.footerCount) {
      this.footerCount = count;
      this.ui.setStatus?.("fleet-count", count ? String(count) : undefined);
    }'''),
     ('@tintinweb/pi-subagents/src/ui/fleet-list.ts',
      '  dispose(): void {\n    if (this.timer)',
      '''  dispose(): void {
    if (this.footerCount) this.ui?.setStatus?.("fleet-count",undefined);
    this.footerCount = 0;
    if (this.timer)'''),
    ]
    # Multi-agent transcript, dashboard and focused conversation. Keep Pi's agent
    # manager, tool results, message routing and stop/steer controls unchanged.
    rules += [
     (cc, 'const previous = previousEntry.child;\n\tif (isToolGroupComponent(previous)) {',
      '''const previous = previousEntry.child;
    // Keep adjacent Agent launches together, not mixed with ordinary tools.
    const member = isToolGroupComponent(previous) ? previous.tools[0] : previous;
    if ((getToolName(component)==="Agent") !== (getToolName(member)==="Agent")) return;
	if (isToolGroupComponent(previous)) {'''),
     (cc, 'if (collapseToSingleRow) {',
      '''const launches = !this.expanded && this.tools.every((tool:any) => getToolName(tool)==="Agent" &&
        !tool.isPartial && !tool.result?.isError && tool.result?.details?.status==="background");
    if (launches) {
        const tree = ["",` ${light} ${total} background agents launched ${FG_DIM}(↓ to manage)${TRANSPARENT_RESET}`];
        this.tools.forEach((tool:any,i:number)=>{
            const label = cleanIntentLabel(tool.args?.description) || cleanIntentLabel(tool.args?.subagent_type) || "agent";
            tree.push(`    ${branchGlyph(i===total-1 ? "└" : "├")} ${label}`);
        });
        const block = tree.map(line=>clampLineWidth(line,safeWidth));
        recordLines(block,undefined);
        lines.push(...block);
    } else if (collapseToSingleRow) {'''),
     (cc, 'const statusLabel = status === "steered" ? "completed (turn limit)" : status;',
      '''if (!expanded) {
            const description = cleanIntentLabel(agent.description) || "agent";
            const outcome = status === "completed" ? "finished" : status === "steered" ? "finished (turn limit)" : status;
            const time = typeof agent.durationMs === "number" ? ` · ${formatWorkedDuration(agent.durationMs)}` : "";
            blocks.push([clampLineWidth(` ${dot} Agent "${description}" ${outcome}${theme.fg("dim",time)}`,width)]);
            continue;
        }
        const statusLabel = status === "steered" ? "completed (turn limit)" : status;'''),
     ('@tintinweb/pi-subagents/src/index.ts','function isFleetViewEnabled(): boolean { return fleetViewEnabled; }',
      '''function isFleetViewEnabled(): boolean { return fleetViewEnabled; }
  pi.events.on("terminal-ux:agent-count",(message:unknown)=>{
    if(message && typeof message==="object" && "count" in message) {
      message.count=manager.listAgents().filter(a=>!a.workflowId && !a.parentAgentId && !a.blocking && (a.status==="running" || a.status==="queued")).length;
    }
  });
  fleet.footerLines=()=>{
    const data={lines:[] as string[]};
    pi.events.emit("terminal-ux:footer-lines",data);
    return data.lines;
  };'''),
     ('@earendil-works/pi-coding-agent/dist/modes/interactive/chat-viewport.js',
      '''        ...(options.widgetsBelow === undefined ? [] : [{ component: options.widgetsBelow, shrink: 1, minSize: 0 }]),
        { component: options.footer, shrink: 1, minSize: 0 },''',
      '''        { component: options.footer, shrink: 1, minSize: 0 },
        ...(options.widgetsBelow === undefined ? [] : [{ component: options.widgetsBelow, shrink: 1, minSize: 0 }]),'''),
     # A background spawn returns before async session creation. An empty first
     # roster cancels FleetView's timer, so admit live records immediately.
     (fleet, 'a.workflowId === undefined && a.session && (',
      'a.workflowId === undefined && (a.session || a.status === "running" || a.status === "queued") && ('),
     (fleet, 'this.ui.notify(`Agent is ${record.status} — no session available.`, "info");',
      'this.ui.notify(record.status === "queued" ? "任务排队中，启动后可查看" : "子会话正在初始化，请稍后再点", "info");'),
     (fleet,'push(truncateToWidth("  " + theme.fg("dim", hint), width));',
      'if (this.active && !this.viewingAgentId) push(truncateToWidth("  " + theme.fg("dim", hint), width));'),
     (fleet,'const name = renderAgentName(record.type, theme, selected',
      'const name = record.type === "general-purpose" ? theme.fg(selected ? "text" : "muted", record.type) : renderAgentName(record.type, theme, selected'),
     (fleet,'const cursor = this.hoverIndex ?? (this.active ? sel : undefined);',
      '''const current = this.viewingAgentId ? rows.findIndex(row=>row.kind==="agent" && row.record.id===this.viewingAgentId)+1 : 0;
    const cursor = current || (this.hoverIndex ?? (this.active ? sel : undefined));'''),
     (fleet,'const selRow = Math.max(0, sel - 1);','const selRow = Math.max(0, (current || sel) - 1);'),
     (fleet,'      lines.push(line);\n      lineRoster.push(rosterIndex);',
      r'''      if (rosterIndex!==undefined && rosterIndex===cursor) {
        const bg="\x1b[48;2;52;52;52m";
        line=bg+theme.bold(truncateToWidth(line,width,"…",true)).replace(/\x1b\[(?:0?|49)m/g,s=>s+bg)+"\x1b[0m";
      }
      lines.push(line);
      lineRoster.push(rosterIndex);'''),
     (fleet,'return rosterIndex === cursor ? `${theme.fg("accent", "❯")} ` : "  ";','return rosterIndex === cursor && !this.viewingAgentId ? `${theme.fg("accent", "❯")} ` : "  ";'),
     (fleet,'private viewerClose:', 'footerLines: () => string[] = () => [];\n  private viewerClose:'),
     (fleet,'this.backgroundAction?.(record, message => this.ui?.notify(message, "info")),',
      '''this.backgroundAction?.(record, message => this.ui?.notify(message, "info")),
          (width:number)=>[...this.footerLines(),...this.renderBar(width,theme)],'''),
     (viewer,'private onBackground?: ViewerBackgroundAction,',
      '''private onBackground?: ViewerBackgroundAction,
    private fleetDock?: (width:number)=>string[],'''),
     (viewer,'  private footerTargets:', '  private dockRows = 0;\n  private footerTargets:'),
     (viewer,'const rows = Math.max(0, this.tui.terminal.rows);',
      '''const dock = this.fullscreen && this.fleetDock && this.tui.terminal.rows>=16 ? this.fleetDock(width) : [];
    this.dockRows = dock.length;
    const rows = Math.max(0, this.tui.terminal.rows-this.dockRows);'''),
     (viewer,'if (this.fullscreen) return Math.max(0, this.tui.terminal.rows - this.chromeLines());',
      'if (this.fullscreen) return Math.max(0, this.tui.terminal.rows - this.dockRows - this.chromeLines());'),
     (viewer,'event.y === this.tui.terminal.rows - 1','event.y === this.tui.terminal.rows - this.dockRows - 1'),
     (viewer,'event.y === this.tui.terminal.rows - 2','event.y === this.tui.terminal.rows - this.dockRows - 2'),
     (viewer,'return output;\n  }\n\n  /** Stoppable',
      'return [...output,...dock.map(line=>truncateToWidth(line,width,"…",true))];\n  }\n\n  /** Stoppable'),
     (viewer,'lines.push(th.fg("accent", "[User]"));\n        for (const line of wrapTextWithAnsi(text.trim(), width)) {\n          lines.push(line);\n        }',
      r'''lines.push(th.fg("dim",needsSeparator?"› You":"› From main"));
        const prompt=wrapTextWithAnsi(stripTerminalSequences(text.trim()),Math.max(1,width-2));
        prompt.forEach((line,i)=>lines.push("\x1b[48;2;52;52;52m"+truncateToWidth((i?"  ":"❯ ")+line,width,"…",true)+"\x1b[49m"));'''),
     (viewer,'lines.push(th.bold("[Assistant]"));','if (textParts.length) lines.push(th.fg("dim","● ")+th.bold(this.record.type));'),
     (viewer,'        for (const call of toolCalls) {\n          if (!this.toolRendering) {',
      '''        for (const call of toolCalls) {
          if(call.name==="bash" && !results.has(call.id) && this.record.status==="running" && typeof call.arguments?.command==="string") {
            const elapsed=Math.max(0,Math.floor((Date.now()-msg.timestamp)/1000));
            lines.push(th.fg("muted",`  Running 1 shell command · ${elapsed}s…`));
            lines.push(th.fg("dim",`    └ $ ${stripTerminalSequences(call.arguments.command).replace(/\\s+/g," ")}`));
            continue;
          }
          if (!this.toolRendering) {'''),
     (viewer,'      lines.push(hrMid);\n    }\n    if (this.composer) {',
      r'''      if (this.fullscreen) {
        const tag=truncateToWidth(` ${stripTerminalSequences(this.record.description)} `,Math.max(1,innerW-2));
        lines.push(row(th.fg("dim","─".repeat(Math.max(0,innerW-visibleWidth(tag))))+"\x1b[48;2;0;149;178m\x1b[30m"+tag+"\x1b[0m"));
      } else lines.push(hrMid);
    }
    if (this.composer) {'''),
     (viewer,'const footerLeft = visibleWidth(withCount) + visibleWidth(footerRight) + 1 <= innerW',
      '''const footerLeft = this.fullscreen && this.canSteer()
        ? th.fg("muted",`❯ Message @${this.record.type}…  `)+actions.join(sep)
        : visibleWidth(withCount) + visibleWidth(footerRight) + 1 <= innerW'''),
     (viewer,'const label = truncateToWidth(`[ ↓ ${text} · ${this.keys.jumpToLatestLabel()} ]`, innerW, "…");',
      'const label = truncateToWidth(` ${this.newMessages ? text : "Jump to bottom"} (${this.keys.jumpToLatestLabel().toLowerCase()}) ↓ `, innerW, "…");'),
     (viewer,'    // Keep the divider pinned above the footer, with the jump control centered',
      r'''    if (this.fullscreen && this.record.status==="running" && this.tui.terminal.rows>=14) {
      const frames=["·","✢","✳","✶","✻","✽","✻","✶","✳","✢"];
      const frame=frames[Math.floor(Date.now()/180)%frames.length];
      const verbs=["Crafting","Metamorphosing","Perambulating","Crunching"];
      const verb=verbs[Math.abs(this.record.startedAt)%verbs.length];
      const used=tokens>=1000 ? `${(tokens/1000).toFixed(1)}k` : String(tokens);
      const time=duration.replace(" (running)","");
      lines.push(row(`\x1b[38;2;215;119;87m${frame} ${verb}…\x1b[39m`+th.fg("dim",` (${time} · ↓ ${used} tokens)`)));
    }
    // Keep the divider pinned above the footer, with the jump control centered'''),
     (viewer,'return CHROME_LINES_BASE - (this.fullscreen ? 2 : 0)',
      'return CHROME_LINES_BASE + (this.fullscreen && this.record.status==="running" && this.tui.terminal.rows>=14 ? 1 : 0) - (this.fullscreen ? 2 : 0)'),
     (viewer,'if (this.record.status === "running" && this.activity) {',
      'if (!this.fullscreen && this.record.status === "running" && this.activity) {'),
     (viewer,'  private scrollOffset = 0;',
      '''  private scrollOffset = 0;
  private rosterPress?: (rowFromBottom:number)=>void;
  onRosterPress(fn:(rowFromBottom:number)=>void) { this.rosterPress=fn; return this; }'''),
     (viewer,'      if (event.y === this.tui.terminal.rows - this.dockRows - 1) {',
      '''      if (event.y >= this.tui.terminal.rows - this.dockRows && !this.composer) {
        this.rosterPress?.(this.tui.terminal.rows-event.y);
        return {handled:true};
      }
      if (event.y === this.tui.terminal.rows - this.dockRows - 1) {'''),
     (fleet, '  private viewingAgentId:', '  private nextViewKey?:string;\n  private viewingAgentId:'),
     (fleet, '        );\n      },\n      {\n        overlay: true,\n        overlayOptions: () => overlayOptions,',
      '''        ).onRosterPress((fromBottom:number)=>{
          const index=this.lineRoster[this.lineRoster.length-fromBottom];
          if(index===undefined) return;
          const next=this.roster()[index];
          if(!next || (next.kind==="agent" && next.record.id===this.viewingAgentId)) return;
          this.nextViewKey=entryKey(next);
          this.viewerClose?.();
        });
      },
      {
        overlay: true,
        overlayOptions: () => overlayOptions,'''),
     (fleet,'    this.viewingWorkflowId = undefined;\n    this.update();\n  }\n\n  // ---- Rendering',
      '''    this.viewingWorkflowId = undefined;
    const key=this.nextViewKey;
    this.nextViewKey=undefined;
    this.update();
    if(key && this.ui){
      const index=this.roster().findIndex(item=>entryKey(item)===key);
      if(index>=0){this.selectedIndex=index;this.openSelected();}
    }
  }

  // ---- Rendering'''),
    ]
    return rules
