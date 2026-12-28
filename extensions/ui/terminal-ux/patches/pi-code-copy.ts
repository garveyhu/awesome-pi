// Copy from Markdown, not terminal rows: wrapping, highlighting and chrome are presentation only.
import { Lexer as CopyLexer } from 'marked';
type CopyBox = {top:number; bottom:number; right:number; text:string};
const codeCopyLayout = new WeakMap<object,{lines:string[]; boxes:CopyBox[]}>();
let hoveredCode: CopyBox | undefined;
function codeCopyLines(owner:any,lines:string[]):string[] {
    if (!Array.isArray(lines)) return lines;
    let layout=codeCopyLayout.get(owner);
    if (layout?.lines!==lines) {
        const boxes:CopyBox[]=[];
        layout={lines,boxes};codeCopyLayout.set(owner,layout);
        if (!lines.some(line=>line.includes(COPY_DROP_LINE))) return lines;
        const tokens=(owner.lastMessage?.content??[]).flatMap((block:any)=>
            block.type==='text' ? CopyLexer.lex(block.text).filter(t=>t.type==='code' && !PLAIN_FENCE_LANGS.has((t.lang??'').trim().toLowerCase())) : []);
        let top=-1;
        for(let y=0;y<lines.length;y++) {
            if(!lines[y].includes(COPY_DROP_LINE)) continue;
            const plain=PiTui.stripTerminalSequences(lines[y]).trimEnd();
            if(plain.trimStart().startsWith('╭')) top=y;
            if(top<0 || !plain.trimStart().startsWith('╰')) continue;
            const token=tokens[boxes.length];
            const header=PiTui.stripTerminalSequences(lines[top]).trimEnd();
            if(!token || !header.includes(` ${formatCodeBlockLanguageLabel(token.lang)} `)) {boxes.length=0;return lines;}
            boxes.push({top,bottom:y,right:visibleWidth(header)-2,text:token.text});
            top=-1;
        }
        if(boxes.length!==tokens.length) boxes.length=0;
    }
    if(!hoveredCode || !layout.boxes.includes(hoveredCode)) return lines;
    const out=lines.slice();
    for(const box of layout.boxes) {
        if(hoveredCode!==box) continue;
        const label=' ⧉ ';
        const x=box.right-visibleWidth(label);
        if(box.right<19) continue;
        const line=lines[box.top];
        out[box.top]=PiTui.sliceByColumn(line,0,x,true)+copySkip('\x1b[0m'+label+TRANSPARENT_RESET)+PiTui.sliceByColumn(line,box.right,visibleWidth(line)-box.right,true);
    }
    return out;
}
function codeCopyMouse(owner:any,event:TuiMouseEvent) {
    const box=codeCopyLayout.get(owner)?.boxes.find(b=>b.right>=19 && event.y>=b.top && event.y<=b.bottom);
    if(!box || !mouseDispatchTui) return;
    if(event.type==='move') {
        const changed=hoveredCode!==box;
        claimClickHover(box,()=>{if(hoveredCode===box) hoveredCode=undefined;});
        hoveredCode=box;
        return {handled:true as const,render:changed};
    }
    if(hoveredCode!==box || event.y!==box.top || event.x<box.right-3 || event.x>=box.right) return;
    // Claim the press before Pi starts text selection (which hides the pinned prompt).
    if(event.type==='press' && event.button==='left') return {handled:true as const};
    if(isPrimaryClick(event)) {
        const tui=mouseDispatchTui;
        void tui.copyTextToClipboard(box.text,{silentSuccess:true}).catch(()=>tui.flash('Copy failed'));
        return {handled:true as const};
    }
}
