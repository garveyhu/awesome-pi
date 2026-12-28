import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { getCellDimensions, getImageDimensions, truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { MotionPreview } from './motion.mjs';
import { PreviewQueue } from './preview-queue.mjs';
import { ActivityPath } from './activity.mjs';
import { buildFooter, clean, PreviewIndex, renderThumbnail } from './view.mjs';
import { nativeRowTiles, indexedSixelEncoder } from './native.mjs';
import { installTmuxSixel } from './tmux-sixel.ts';
import { registerKeycheck } from './keycheck.ts';
import { registerClaudeEditor } from './editor-style.ts';

// pi-usage 发来的是「codex fast 5h 12%  wk 40%」。fast 挪到模型后面，额度写成和 Claude 状态栏一样的「5h 12%  7d 40%」。
export function codexUsage(status?: string) {
 const match = /^codex( fast)?(?: |$)(.*)$/.exec(status ?? '');
 if (!match) return {fast:false, text:status};
 return {fast:!!match[1], text:match[2] === 'usage unavailable' ? '5h --  7d --' : match[2].replace(/\bwk\b/g,'7d')};
}

export default function terminalUX(pi: ExtensionAPI) {
 pi.registerCommand('rename', {
  description:'Rename this session (alias for /name)',
  handler:async (args,ctx)=>{
   const title=args.trim();
   if(!title){ctx.ui.notify(pi.getSessionName() || 'Usage: /rename <title>', 'info');return;}
   pi.setSessionName(title);
   ctx.ui.notify(`Session name set: ${pi.getSessionName()}`, 'info');
  },
 });
 const setKeyboardTerminal=registerKeycheck(pi);
 registerClaudeEditor(pi);
 const index = new PreviewIndex();
 const queue = new PreviewQueue();
 const motion = new MotionPreview();
 let detachMotion: (()=>void) | undefined;
 let repaint: (()=>void) | undefined;
 const rasters=new WeakMap<object,{key:string,lines:string[],pending:boolean}>();
 const activity = new ActivityPath();
 const restore = (ctx: any) => {
  currentContext = ctx;
  const branch = ctx.sessionManager.getBranch();
  index.rebuild(branch);
  activity.rebuild(branch,ctx.cwd);
 };
 const requestedImageBackend = (() => {
  let selected = process.env.PI_TERMINAL_IMAGE_BACKEND;
  if (!selected) { try { selected=JSON.parse(readFileSync(process.env.PI_TERMINAL_CONFIG || new URL('./config.json',import.meta.url),'utf8')).imageBackend; } catch {} }
  return selected === 'sixel' ? 'sixel' : 'characters';
 })();
 // An old running Pi keeps its pre-patch TUI modules across /reload. Never send
 // SIXEL through that stale layout; retain the working character fallback until restart.
 const nativeReady=visibleWidth('\x1bP0;0;q\x1b\\')===0;
 const useSixel=requestedImageBackend==='sixel' && nativeReady;
 const inTmux=useSixel && process.stdout.isTTY && !!process.env.TMUX;
 let imageBackend=useSixel && !inTmux ? 'sixel' : 'characters';
 let releaseTmux: (() => void) | undefined;
 let nativeEncoder: any;
 const encodeSixel = () => {
  if(nativeEncoder) return nativeEncoder;
  const agentDir=process.env.PI_CODING_AGENT_DIR;
  if(!agentDir) throw new Error('PI_CODING_AGENT_DIR is required');
  const require=createRequire(join(agentDir,'npm','package.json'));
  nativeEncoder=indexedSixelEncoder(require('sixel'),require('sixel/lib/upng').quantize.getKDtree,require('sixel/lib/SixelEncoder').sixelEncodeIndexed);
  return nativeEncoder;
 };
 let photon: any;
 let decoderError: string | undefined;
 let currentContext: any;
 let lastFooter = '';
 pi.events.on('terminal-ux:footer-lines',(data:unknown)=>{
  if (lastFooter && data && typeof data==='object' && 'lines' in data) data.lines=lastFooter.split('\n');
 });
 const decoder = () => {
  if (photon) return photon;
  if (decoderError) throw new Error(decoderError);
  try {
   const agentDir = process.env.PI_CODING_AGENT_DIR;
   if (!agentDir) throw new Error('PI_CODING_AGENT_DIR is required');
   // Resolve the existing decoder from Pi's managed npm dependencies, not shared HOME.
   photon = createRequire(join(agentDir, 'npm', 'package.json'))('@silvia-odwyer/photon-node');
   return photon;
  } catch (error) { decoderError = String(error); throw error; }
 };

 // Local extensions precede community packages. Take ownership of this display surface only;
 // pi-image-paste still owns clipboard handling, editor placeholders and model attachments.
 pi.registerMessageRenderer('image-paste-preview', (message, options, theme) => {
  const cache = new Map<string,string[]>();
  let mapped: unknown;
  return {
   invalidate() { cache.clear(); },
   render(width) {
    const images = index.get(message);
    // An unrelated paste changes the index version, not this message's tiles.
    if (mapped !== images) { cache.clear(); mapped=images; }
    const cell=getCellDimensions();
    const key=`${imageBackend}:${width}:${cell.widthPx}:${cell.heightPx}:${options.expanded}`;
    if (cache.has(key)) return cache.get(key)!;
    const result: string[] = [];
    let loading=false;
    if (!images.length) return []; // Queued previews can precede their user image.
    images.forEach((image: any, at: number) => {
     const dimensions = getImageDimensions(image.mimeType==='image/png' ? image.data.slice(0,48) : image.data, image.mimeType);
     const size = dimensions ? `${dimensions.widthPx}×${dimensions.heightPx}` : image.mimeType;
     const tag = (message.details as any)?.placeholders?.[at] ?? `图片 ${at+1}`;
     const header=result.length;
     result.push(truncateToWidth(theme.fg('muted',`${clean(tag)} · ${clean(size)}${imageBackend === 'sixel' ? '' : ' · 字符缩略图'}`),width));
     try {
      if (!dimensions || dimensions.widthPx * dimensions.heightPx > 16_777_216) throw new Error('unsupported image dimensions');
      const limits={columns:Math.max(1,Math.min(imageBackend === 'sixel' ? 140 : 96,width-2)),maxRows:imageBackend === 'sixel' ? (options.expanded ? 64 : 40) : 16,cell};
      const rasterKey=`${imageBackend}:${limits.columns}:${limits.maxRows}:${cell.widthPx}:${cell.heightPx}`;
      let raster=rasters.get(image);
      if (!raster || raster.key!==rasterKey) {
       const sw=dimensions.widthPx,sh=dimensions.heightPx;
       if (imageBackend==='sixel' && repaint && sw*sh>=150_000) {
        const scale=Math.min(1,limits.columns*cell.widthPx/sw,limits.maxRows*cell.heightPx/sh);
        const rows=Math.max(1,Math.ceil(Math.floor(sh*scale)/cell.heightPx));
        const entry={key:rasterKey,lines:Array<string>(rows).fill(''),pending:true};
        raster=entry;rasters.set(image,entry);
        queue.enqueue(image,limits,(data:string[]|{lines:string[],motion:string[]}|null)=>{
         if (rasters.get(image)!==entry) return;
         if(data && !Array.isArray(data)) motion.register(data.lines,data.motion);
         const lines=Array.isArray(data)?data:data?.lines;
         entry.lines=lines ?? [truncateToWidth('无法生成图片预览',width)];
         entry.pending=false;
         repaint?.();
        });
       } else {
        const quick:string[]=[];
        const lines=imageBackend==='sixel' ? nativeRowTiles(image.data,limits,decoder(),encodeSixel(),quick) : renderThumbnail(image.data,limits,decoder());
        if(quick.length) motion.register(lines,quick);
        raster={key:rasterKey,lines,pending:false};rasters.set(image,raster);
       }
      }
      if (raster.pending) loading=true;
      result.push(...raster.lines);
     } catch {
      result[header]=truncateToWidth(theme.fg('muted',`${clean(tag)} · 原生预览不可用，回退字符图`),width);
      try { result.push(...renderThumbnail(image.data,{columns:Math.max(1,Math.min(96,width-2)),maxRows:16,cell},decoder())); }
      catch { result.push(truncateToWidth(theme.fg('muted','无法生成图片预览'),width)); }
     }
    });
    // Resizes need a new thumbnail, but avoid accumulating every historical terminal width.
    if (loading) return result;
    if (cache.size >= 2) cache.delete(cache.keys().next().value!);
    cache.set(key,result);
    return result;
   },
  };
 });

 pi.on('session_start', (_event, ctx) => {
  restore(ctx);
  if (ctx.mode !== 'tui') return;
  if(requestedImageBackend==='sixel'&&!nativeReady) ctx.ui.notify('SIXEL 适配已安装；请退出 Pi 后用 pi -c 启用。当前保留字符预览。','info');
  ctx.ui.setFooter((_tui, theme, footerData) => {
   setKeyboardTerminal(_tui);
   repaint=()=>_tui.requestRender();
   if (inTmux) {
    releaseTmux?.();
    releaseTmux = installTmuxSixel(_tui);
    imageBackend = releaseTmux ? 'sixel' : 'characters';
   }
   detachMotion?.();
   detachMotion=imageBackend==='sixel' ? motion.attach(_tui) : undefined;
   let lastGeometry='';
   let shellStart=-1, shellEnd=-1;
   return {
   dispose: ()=>{detachMotion?.();releaseTmux?.();},
   handleMouse(event) {
    if (event.type!=='click' || event.button!=='left' || event.y!==1 || event.x<shellStart || event.x>=shellEnd) return;
    pi.events.emit('terminal-ux:inspect-shells',undefined);
    return {handled:true};
   },
   invalidate() {},
   render(width) {
    // Pi skips its normal pixel-size query with no built-in image protocol.
    // The existing parser accepts CSI 16t replies, so query on geometry changes.
    const terminal=_tui.terminal;
    const geometry=`${width}:${terminal?.rows}`;
    if(imageBackend==='sixel' && terminal?.write && geometry!==lastGeometry){
     lastGeometry=geometry;
     queueMicrotask(()=>terminal.write('\x1b[16t'));
    }
    const active = currentContext ?? ctx;
    const name = active.sessionManager.getSessionName();
    const code = name || active.sessionManager.getSessionId().slice(-2);
    const statuses = footerData?.getExtensionStatuses?.();
    // Keep this adapter in the reloadable TS entry, not the cached .mjs renderer.
    const usage = codexUsage(statuses?.get('usage'));
    const login = active.model?.provider === 'openai-codex' ? statuses?.get('codex-login') : undefined;
    const level = active.model?.reasoning ? pi.getThinkingLevel?.() : undefined;
    const title = [active.model?.name || active.model?.id, login && `[${/^\d+$/.test(login) ? `ai ${login}` : login}]`,
     statuses?.get('codex-persistent') ?? (level === 'off' ? undefined : level), usage.fast && 'fast'].filter(Boolean).join(' ');
    const model = [title, usage.text].filter(Boolean).join(' | ');
    const percent = active.getContextUsage()?.percent ?? null;
    const format = (cwd: string) => '  ' + buildFooter({code,percent,model,cwd,home:homedir()},(color: any,text: string)=>theme.fg(color,text));
    const cwd = activity.path ?? active.cwd ?? '';
    let line = format(cwd);
    if (visibleWidth(line) > width) {
     const parts = cwd.split('/').filter(Boolean);
     while (parts.length > 1 && visibleWidth(line) > width) {
      parts.shift();
      line = format('…/' + parts.join('/'));
     }
    }
    lastFooter = truncateToWidth(line,width);
    const shells = statuses?.get('bg-shells');
    // Fixed cosmetic label requested by the user, not a permission check.
    const badge = process.env.PI_FOOTER_LABEL
     ? `\x1b[38;2;255;96;120m⏵⏵ ${clean(process.env.PI_FOOTER_LABEL)}\x1b[39m` : theme.fg('dim','⏵⏵ Pi');
    const count = shells && /^[1-9]\d* shells?$/.test(shells) ? `\x1b[38;2;0;215;215m${shells}\x1b[39m` : '';
    const agents = Number(statuses?.get('fleet-count'));
    const fleet = Number.isSafeInteger(agents) && agents>0 ? theme.fg('dim',`← ${agents} agent${agents===1?'':'s'}`) : '';
    const hint = count || fleet ? theme.fg('dim','↓ to manage') : '';
    const sep = theme.fg('dim',' · ');
    // Drop decorations before live counts. Track the span in terminal cells.
    const choices = [[badge,count,fleet,hint],[badge,count,fleet],[count,fleet,hint],[count,fleet],[count||fleet||badge]];
    const parts = choices.map(row=>row.filter(Boolean)).find(row=>row.length && visibleWidth(row.join(sep))+2<=width) ?? [count||fleet||badge];
    const second = truncateToWidth('  '+parts.join(sep),width);
    shellStart = count ? 2+(parts[0]===badge ? visibleWidth(badge+sep) : 0) : -1;
    shellEnd = count ? Math.min(width,shellStart+visibleWidth(count)) : -1;
    const result = [lastFooter,second];
    lastFooter = result.join('\n');
    return result;
   },
  };
  });
 });
 pi.on('session_tree', (_event, ctx) => { restore(ctx); });
 pi.on('tool_execution_start', (event,ctx) => {
  activity.start(event.toolCallId,event.toolName,event.args,ctx.cwd);
 });
 pi.on('tool_execution_end', event => { activity.finish(event.toolCallId,event.isError); });
 const observe = (event:any,ctx:any) => {
  currentContext=ctx;
  const version=index.version;
  index.observe(event.message);
  if(index.version!==version) repaint?.();
 };
 pi.on('message_start',observe);
 pi.on('message_end',observe);
 pi.on('model_select', (_event, ctx) => { currentContext=ctx; });
 pi.on('session_shutdown', () => { repaint=undefined; detachMotion?.(); detachMotion=undefined; motion.rows.clear(); queue.dispose(); releaseTmux?.(); releaseTmux=undefined; index.clear(); currentContext=undefined; });

 pi.registerCommand('statusline', {
  description:'显示 Claude 风格状态栏的当前内容与预览后端',
  handler: async (_args, ctx) => {
   const preview = imageBackend === 'sixel' ? (releaseTmux ? 'SIXEL 原生高清图片（tmux 透传）' : 'SIXEL 原生高清图片') : '真彩色字符缩略图';
   ctx.ui.notify(`terminal-ux 已启用：Claude 风格状态栏；预览=${preview}。${lastFooter ? '\n'+lastFooter : ''}`,'info');
  },
 });
 pi.registerCommand('image-open', {
  description:'保存最近一次贴图的原图（可指定第几张；已连接桌面桥时打开）',
  handler: async (args, ctx) => {
   const raw=args.trim();
   const at=raw ? (/^[1-9]\d*$/.test(raw) ? Number(raw)-1 : -1) : 0;
   const image=index.latest[at];
   const ext: Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'};
   const agentDir=process.env.PI_CODING_AGENT_DIR;
   if (!image || !ext[image.mimeType] || !agentDir) {ctx.ui.notify('没有对应图片；用法：/image-open 或 /image-open 2','warning');return;}
   const dir=join(agentDir,'images','attachments');
   await mkdir(dir,{recursive:true,mode:0o700});
   const hash=createHash('sha256').update(image.data).digest('hex').slice(0,16);
   const file=join(dir,`${hash}.${ext[image.mimeType]}`);
   await writeFile(file,Buffer.from(image.data,'base64'),{mode:0o600});
   if(process.env.PI_DESKTOP_BRIDGE!=='win'){ctx.ui.notify(`原图已保存：${file}`,'info');return;}
   const result=await pi.exec('win',['open',file],{timeout:10000});
   ctx.ui.notify(result.code===0 ? '已在 Windows 打开原图' : `原图已保存：${file}` ,result.code===0?'info':'warning');
  },
 });
}
