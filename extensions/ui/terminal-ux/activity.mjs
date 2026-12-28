import { dirname, resolve } from 'node:path';
import { homedir } from 'node:os';

// Display only. Each Pi shell starts from the session cwd, not the last hint.
// Only accept leading literal directory changes; never evaluate shell input.
const change = /^(cd(?:\s+--)?|git\s+-C)\s+(?:'([^']+)'|"([^"$`\\]+)"|([^\s;&|<>"'`$()\\*?{}]+))(?=\s|;|&&|$)/;
function activityDir(name, args, base) {
 if (!args || !base) return;
 if (['read','edit','write','ls','find','grep'].includes(name)) {
  if (typeof args.path !== 'string' || !args.path) return;
  const path = resolve(base, args.path.replace(/^@/, '').replace(/^~(?=\/|$)/, homedir()));
  return ['read','edit','write'].includes(name) ? dirname(path) : path;
 }
 if (name !== 'bash' && name !== 'bg_start') return;
 let dir = typeof args.cwd === 'string' && args.cwd ? resolve(base,args.cwd) : undefined;
 let rest = typeof args.command === 'string' ? args.command.trimStart() : '';
 while (rest) {
  const match = change.exec(rest);
  if (!match) break;
  const path = match[2] ?? match[3] ?? match[4].replace(/^~(?=\/|$)/,homedir());
  if (path === '-') break;
  dir = resolve(dir ?? base, path);
  if (match[1].startsWith('git')) break;
  const next = /^[ \t]*(?:&&|;|\n)\s*/.exec(rest.slice(match[0].length));
  if (!next) break;
  rest = rest.slice(match[0].length + next[0].length);
 }
 return dir;
}

export class ActivityPath {
 pending = new Map();
 sequence = 0;
 last;
 start(id,name,args,base) {
  const path = activityDir(name,args,base);
  if (path) this.pending.set(id,{path,order:++this.sequence});
 }
 finish(id,failed) {
  const item = this.pending.get(id);
  this.pending.delete(id);
  if (!failed && item && item.order > (this.last?.order ?? 0)) this.last = item;
 }
 get path() {
  let latest = this.last;
  for (const item of this.pending.values()) if (!latest || item.order > latest.order) latest = item;
  return latest?.path;
 }
 rebuild(branch,base) {
  this.last = undefined;
  this.pending.clear();
  for (const {message:m} of branch) {
   if (m?.role === 'assistant' && Array.isArray(m.content)) {
    for (const part of m.content) if (part.type === 'toolCall') this.start(part.id,part.name,part.arguments,base);
   } else if (m?.role === 'toolResult') this.finish(m.toolCallId,m.isError);
  }
  this.pending.clear();
 }
}
