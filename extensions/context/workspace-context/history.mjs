import {safeNote} from './sources.mjs';

export const CHECKPOINT='workspace-checkpoint';
export function textOf(message){
 const content=message?.content;
 return typeof content==='string'?content:(content??[]).filter(b=>b.type==='text').map(b=>b.text).join('\n');
}
export function summarize(messages,full=false){
 let saved=0,trimmed=0;
 if(full)return {messages,saved,trimmed};
 const latest=messages.findLastIndex(m=>m.role==='user');
 const result=messages.map((m,i)=>{
  if(i>=latest || i>=messages.length-8 || m.role!=='toolResult' || m.isError || !m.toolCallId ||
     !['bash','bg_logs'].includes(m.toolName) || m.details?.fileEdits?.length || m.details?.diff ||
     m.details?.status==='failed' || m.details?.exitCode || !Array.isArray(m.content) || m.content.some(b=>b.type!=='text'))return m;
  const text=textOf(m);
  if(text.length<=12000 || /\b(?:fatal|error|failed|failure|traceback|exception|panic)\b|失败|错误|异常/i.test(text))return m;
  const preview=`${text.slice(0,2000)}\n[… ${text.length-5000} characters omitted. Use context_output id=${m.toolCallId} query=<keyword> to locate a value, or offset=2000 to page …]\n${text.slice(-3000)}`;
  trimmed++;saved+=text.length-preview.length;
  return {...m,content:[{type:'text',text:preview}]};
 });
 return {messages:result,saved,trimmed};
}
export function outputPage(branch,id,offset=0,query=''){
 const message=branch.findLast(e=>e.type==='message' && e.message.role==='toolResult' && e.message.toolCallId===id)?.message;
 if(!message || !['bash','bg_logs'].includes(message.toolName))return '当前分支找不到此命令输出';
 const text=textOf(message),end=offset+8000;
 const key=query.trim();
 if(key){
  if(key.length>160)return '关键词过长，请缩短后重试';
  // Literal matching, retaining original UTF-16 offsets even for Unicode case folds.
  const pattern=new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi');
  pattern.lastIndex=offset;
  const results=[];
  let match;
  while((match=pattern.exec(text))){
   if(results.length===5){results.push(`[更多匹配：沿用 query，offset=${match.index}]`);break;}
   const from=Math.max(0,match.index-160),to=Math.min(text.length,pattern.lastIndex+240);
   results.push(`[匹配位置 ${match.index} · 原文 offset=${from}]\n${text.slice(from,to)}`);
   // Skip hits already visible, but keep matches crossing the snippet boundary.
   pattern.lastIndex=Math.max(pattern.lastIndex,to-key.length+1);
  }
  return results.join('\n\n') || '未找到匹配；可更换关键词或去掉 query 按 offset 分页。';
 }
 return text.slice(offset,end)+(text.length>end?`\n[context_output id=${id} offset=${end}]`:'');
}
export function checkpoint(branch){
 const edits=new Map();let count=0,failures=0;
 for(const e of branch){
  if(e.type==='compaction'){edits.clear();count=failures=0;continue;}
  const m=e.message;
  if(m?.role==='assistant')for(const b of m.content)if(b.type==='toolCall' && ['edit','write'].includes(b.name))edits.set(b.id,b.arguments?.path);
  if(m?.role==='toolResult'){
   if(m.isError){failures++;edits.delete(m.toolCallId);}
   else if(edits.has(m.toolCallId))count++;
  }
 }
 const done=new Set(branch.filter(e=>e.message?.role==='toolResult' && !e.message.isError).map(e=>e.message.toolCallId));
 const files=[...new Set([...edits].filter(([id,path])=>done.has(id) && typeof path==='string' && path.length<240 && safeNote(path) && !/secret|auth\.json|\.env|credentials/i.test(path)).map(([,p])=>p))].slice(-8);
 return {files,edits:count,failures};
}
export function checkpointText(branch,includeAuto=true){
 const manual=branch.findLast(e=>e.type==='custom' && e.customType===CHECKPOINT && e.data?.note)?.data.note;
 const last=includeAuto && branch.findLast(e=>e.type==='compaction');
 const auto=last && branch.findLast(e=>e.type==='custom' && e.customType===CHECKPOINT && e.data?.compaction===last.id)?.data;
 return [manual,auto && `上次压缩前：${auto.edits} 次文件编辑，${auto.failures} 次工具报错（可能已解决）。文件：${auto.files.join(', ')||'无'}。`].filter(Boolean).join('\n');
}
