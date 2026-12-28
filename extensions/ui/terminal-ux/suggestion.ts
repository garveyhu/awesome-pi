// Local next-turn suggestions: never send chat history to a second model, and
// never copy commands, paths, credentials or a tool's instructions into drafts.
export function nextPrompt(branch: any[]): string {
 for (let i=branch.length-1;i>=0;i--) {
  const msg=branch[i]?.message;
  if (!msg || msg.role==='custom') continue;
  if (msg.role!=='assistant' || (msg.stopReason && msg.stopReason!=='stop')) return '';
  const text=typeof msg.content==='string' ? msg.content : (msg.content ?? [])
   .filter((b:any)=>b.type==='text').map((b:any)=>b.text).join('\n');
  const tail=text.replace(/```[\s\S]*?```/g,'').slice(-700);
  if (!tail.trim()) return '';
  if (/重启 Pi|重启后|重新加载|\/reload/i.test(tail)) return '怎么验证改动生效了？';
  if (/失败|报错|未通过|异常|超时|连不上|不生效/.test(tail)) return '再查一下具体原因';
  if (/方案|选项|选择|哪种|哪一个/.test(tail)) return '你推荐哪种？为什么？';
  if (/测试环境|打包|安装包|编译/.test(tail)) return '帮我核对一下测试结果';
  if (/截图|界面|样式|预览|布局/.test(tail)) return '对照截图看看还有哪些差异';
  if (/测试通过|已通过|已修复|已改|已完成|改好|修好|已提交|已更新|实现了/.test(tail)) return '再检查一下有没有遗漏';
  if (/下一步|接下来|待办|还需要/.test(tail)) return '下一步怎么做？';
  return '';
 }
 return '';
}
