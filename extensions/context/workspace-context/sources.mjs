import {readFileSync, realpathSync, readdirSync, statSync} from 'node:fs';
import {basename, dirname, join, relative, resolve, sep} from 'node:path';
import {createRequire} from 'node:module';

// A linked checkout may live outside the host's node_modules search path.
const dependencies=createRequire(process.env.PI_CODING_AGENT_DIR
 ? resolve(process.env.PI_CODING_AGENT_DIR,'npm','package.json') : import.meta.url);
const {parse}=dependencies('yaml');
const {minimatch}=dependencies('minimatch');

const inside=(base,path)=>path===base || path.startsWith(base+sep);
const banned=/(?:^|\/)(?:\.(?!(?:agents|claude|pi)\/)[^/]+|node_modules|sessions|secrets?|credentials?|resources|auth|cache|tmp)(?:\/|\.|$)/i;
const sensitive=/(?:-----BEGIN .*PRIVATE KEY|Bearer\s+\S+|(?:password|api[_-]?key|access[_-]?token|secret|密码|密钥)\s*[:=：]\s*\S+|sk-[A-Za-z0-9_-]{16,})/i;
export function safeNote(text){return !sensitive.test(text) && !/[\x00-\x08\x0b-\x1f\x7f]/.test(text);}
export function directory(path){try{return realpathSync(path);}catch{return '';}}
function files(dir,depth=1){
 if(directory(dir)!==dir)return [];
 const out=[];
 function walk(folder,left){
  let entries;try{entries=readdirSync(folder,{withFileTypes:true});}catch{return;}
  for(const entry of entries.sort((a,b)=>b.name.localeCompare(a.name))){
   if(out.length>=96)break;
   const path=join(folder,entry.name);
   if(entry.isFile() && /\.md$/i.test(entry.name))out.push(path);
   else if(left && entry.isDirectory() && !entry.name.startsWith('.'))walk(path,left-1);
  }
 }
 walk(dir,depth);return out;
}
function read(base,path){
 const real=directory(path);
 if(!real || !inside(base,real) || banned.test(relative(base,real)) || !/\.md$/i.test(real))return;
 try{
  const stat=statSync(real);
  if(!stat.isFile() || stat.size>196608)return;
  const text=readFileSync(real,'utf8');
  if(sensitive.test(text) || text.includes('\0'))return;
  return {real,text};
 }catch{return;}
}
function selector(text){
 const match=/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
 if(!match)return {};
 try{
  const data=parse(match[1],{maxAliasCount:0})??{};
  const out={};
  for(const key of ['paths','triggers'])if(Object.hasOwn(data,key)){
   const values=[data[key]].flat();
   if(!values.length || !values.every(x=>typeof x==='string' && x.trim() && x.length<256))return null;
   out[key]=values;
  }
  return out;
 }catch{return null;}
}
export function projectRoot(root,cwd){
 if(!inside(root,cwd))return '';
 const parts=relative(root,cwd).split(sep);
 if(['Projects','Bench'].includes(parts[0]) && parts[1])return join(root,...parts.slice(0,2));
 if(parts[0]==='Coding' && parts[2])return join(root,...parts.slice(0,3));
 if(parts[0]==='Environment' && parts[1])return join(root,...parts.slice(0,2));
 return cwd;
}
export function collectRules({root,cwd,agentDir,trusted,targets=[],query='',required=[],policy,budget=26000}){
 const prompt=query.toLowerCase();
 const items=[],skipped=[],seen=new Set();
 const central=join(root,'.agents/rules');
 const project=trusted && projectRoot(root,cwd);
 const allowed=path=>inside(central,path) || path===join(root,'.agents/README.md') ||
  (project && inside(project,path) && (project!==root || /^(?:AGENTS|CLAUDE)(?:\.override)?\.md$|^\.(?:claude|pi)\/rules\//i.test(relative(root,path))));
 const deferred=[];
 function add(path,depth=0,alreadyLoaded=false,conditional=false){
  if(depth>5 || seen.size>=64)return;
  const real=directory(path);
  if(!real || seen.has(real) || !allowed(real))return;
  const doc=read(root,real);if(!doc)return;
  const name=relative(root,real);
  // The host already carries its safety boundary and points to this navigation file.
  if(policy?.referencesOnly && policy.covered?.includes(name))return;
  if(conditional){
   const spec=selector(doc.text);
   if(!spec)return;
   const local=inside(central,real) && policy;
   const patterns=spec.paths??[];
   const triggers=[...(spec.triggers??[]),...(local?.triggers?.[relative(central,real)]??[])];
   if(!patterns.length && !triggers.length){
    if(local?.explicitOnly)return;
    if(inside(central,real)){deferred.push(real);return;}
   }else if(!triggers.some(t=>prompt.includes(t.toLowerCase())) && !targets.some(file=>patterns.some(pattern=>minimatch(relative(root,resolve(cwd,file)),pattern,{dot:true,nonegate:true}))))return;
  }
  seen.add(real);
  if(conditional && policy?.referencesOnly && inside(central,real) && !policy?.inline?.includes(relative(central,real))){
   const hint='按需读取原文';
   if(budget>=hint.length){items.push({name,body:hint,reference:true});budget-=hint.length;}
   else skipped.push(name);
   return;
  }
  const body=doc.text.replace(/^@([^\r\n]+\.md)[ \t]*$/gmi,(line,ref)=>{
   const target=resolve(dirname(real),ref.trim());
   if(inside(root,target))add(target,depth+1);
   return '';
  }).trim();
  if(alreadyLoaded || !body)return;
  if(body.length>budget){skipped.push(name);return;}
  budget-=body.length;items.push({name,body});
 }
 const linked=directory(join(agentDir,'rules'));
 if(linked===central){
  for(const file of policy?.always??['linux-workspace.md','_index.md'])add(join(central,file));
  add(join(root,'.agents/README.md'));
  for(const file of required)add(join(central,file));
  for(const file of files(central,2))add(file,0,false,true);
 }
 if(project){
  const dirs=[];
  for(let dir=cwd;inside(project,dir);dir=dirname(dir)){dirs.unshift(dir);if(dir===project)break;}
  if(project!==root)dirs.unshift(root);
  for(const dir of dirs){
   let loaded=false;
   for(const file of ['AGENTS.override.md','AGENTS.md','AGENTS.MD','CLAUDE.md','CLAUDE.MD']){
    const path=join(dir,file);if(!directory(path))continue;
    add(path,0,!loaded);loaded=true;
   }
   for(const folder of ['.claude/rules','.pi/rules'])for(const file of files(join(dir,folder),2))add(file,0,false,true);
  }
 }
 for(const file of deferred)add(file);
 return {items,skipped};
}

function keywords(text){
 const keys=new Set();
 for(const word of text.toLowerCase().match(/[a-z][a-z0-9_-]+|[\p{Script=Han}]{2,}/gu)??[]){
  if(keys.size>=48)break;
  if(/^[a-z]/.test(word)){if(!['the','and','for','with','this','that','from','test'].includes(word))keys.add(word);continue;}
  for(let i=0;i<word.length-1 && keys.size<48;i++){
   const pair=word.slice(i,i+2);if(!'一下 继续 如何 我们 这个 刚才 能不能 现在 上次 然后 可以 之前 帮我'.includes(pair))keys.add(pair);
  }
 }
 return [...keys];
}
// Discover from existing files only. Never run Git or follow a repository pointer outside the workspace.
function children(dir){
 try{return readdirSync(dir,{withFileTypes:true}).filter(e=>!e.name.startsWith('.') && safeNote(e.name)).slice(0,96);}catch{return [];}
}
function repository(root,path){
 for(let dir=path;inside(root,dir) && dir!==root;dir=dirname(dir)){
  const git=join(dir,'.git');
  if(directory(git)!==git)continue;
  try{
   const st=statSync(git);
   if(st.isDirectory())return dir;
   if(!st.isFile() || st.size>4096)return '';
   const link=/^gitdir: (.+)$/.exec(readFileSync(git,'utf8').trim());
   if(!link)return '';
   const target=resolve(dir,link[1]);
   if(!inside(root,target) || directory(target)!==target || basename(dirname(target))!=='worktrees')return '';
   const common=dirname(dirname(target));
   return basename(common)==='.git'?dirname(common):'';
  }catch{return '';}
 }
 return '';
}
function mentionedName(name,text){
 if(!/^[a-z0-9\p{Script=Han}._ -]+$/iu.test(name))return false;
 const chars=[...name.toLowerCase().replace(/[ ._-]/g,'')];
 if(chars.length<3 && !/\p{Script=Han}/u.test(name) || chars.length<2 || chars.length>64)return false;
 return new RegExp('(?:^|[^a-z0-9])'+chars.join('[ ._-]*')+'(?![a-z0-9])','i').test(text);
}
export function discoverProject({root,cwd,trusted,query='',targets=[]}){
 const base=join(root,'Projects');
 if(!trusted || !inside(root,cwd) || directory(base)!==base)return;
 const text=query.slice(0,3000), repo=repository(root,cwd);
 const paths=[cwd,...targets.slice(-8).map(t=>directory(resolve(cwd,t)))].filter(p=>p && inside(root,p));
 const candidates=[],topics=[];
 for(const entry of children(base)){
  if(!entry.isDirectory())continue;
  const dir=join(base,entry.name);
  const file=['AGENTS.override.md','AGENTS.md','CLAUDE.md','README.md'].map(n=>join(dir,n)).find(p=>directory(p)===p);
  if(!file)continue;
  const doc=read(root,file);if(!doc)continue;
  const title=/^#\s+([\p{Script=Han}]{2,12})(?=[（(\s]|$)/mu.exec(doc.text)?.[1];
  const code=join(dir,'code'), repos=new Set();
  if(directory(code)===code)for(const e of children(code)){
   const path=directory(join(code,e.name));
   if(path && inside(root,path) && path!==root && !banned.test(relative(root,path)))repos.add(path);
  }
  for(const [,ref] of [...doc.text.matchAll(/`([\w.-]+(?:\/[\w.-]+){1,6})`/g)].slice(0,48)){
   const path=resolve(root,ref);
   if(!ref.includes('..') && !banned.test(ref) && directory(path)===path && directory(join(path,'.git'))===join(path,'.git'))repos.add(path);
  }
  // A topic in a project introduction is a search lead, not proof of ownership.
  const intro=doc.text.slice(0,800).split('\n## ')[0];
  if((text.match(/[\p{Script=Han}]{3,}/gu)??[]).some(word=>{
   for(let i=0;i+4<=word.length;i++)if(intro.includes(word.slice(i,i+4)))return true;
   return false;
  }))topics.push(relative(root,file));
  const named=mentionedName(entry.name,text) || (title && mentionedName(title,text));
  const linked=[...repos].some(p=>p===repo || paths.some(t=>inside(p,t)));
  const repoNamed=[...repos].some(p=>mentionedName(basename(p),text));
  const direct=paths.some(t=>inside(dir,t));
  if(named || linked || direct || repoNamed)candidates.push({dir,entry:relative(root,file),reason:named?'项目名':direct?'项目目录':linked?'关联仓库':'仓库名',named});
 }
 const exact=candidates.filter(c=>c.named);
 const choices=exact.length?exact:candidates;
 if(!choices.length)return topics.length?{options:topics.slice(0,5)}:undefined;
 if(choices.length>1)return {options:choices.slice(0,5).map(c=>c.entry)};
 const match=choices[0];
 const refs=['specs/README.md','docs/README.md'].map(n=>join(match.dir,n)).filter(p=>directory(p)===p);
 if(repo && match.reason==='关联仓库' && repo!==root && !banned.test(relative(root,repo))){
  const rules=join(repo,'AGENTS.md');if(directory(rules)===rules)refs.push(rules);
 }
 return {...match,refs:refs.map(p=>relative(root,p))};
}
export function recall({root,cwd,trusted,query,automatic=false,discovery=discoverProject({root,cwd,trusted,query})}){
 if(!trusted || !inside(root,cwd))return [];
 const project=discovery?.dir??projectRoot(root,cwd);
 const terms=keywords(query.slice(0,1500));
 if(!terms.length)return [];
 const continuation=/之前|上次|最近|昨天|接着|继续|约定|回顾|上周|历史|进展|\b(?:resume|previous|yesterday|last time)\b/i.test(query);
 if(automatic && !continuation && !/记忆|决策|习惯|偏好|踩坑|原则|\b(?:remember|decision|preference)\b/i.test(query))return [];
 const memory=join(root,'.agents/memory'), journal=join(root,'.agents/journal');
 const journalSearch=!automatic || /上次|最近|昨天|接着|继续|上周|历史|进展|\b(?:resume|previous|yesterday|last time)\b/i.test(query);
 const candidates=[...files(memory,2).filter(p=>basename(p)!=='README.md'),
  ...(journalSearch?files(journal,2).filter(p=>/\/\d{4}\/\d\d\/\d\d\.md$/.test(p)).slice(0,7):[])];
 if(project!==root)candidates.push(join(project,'README.md'),join(project,'specs/README.md'),...files(join(project,'docs'),1).slice(0,12),...files(join(project,'specs/current'),0).slice(0,24));
 const hits=[];
 const weight=haystack=>terms.reduce((n,t)=>n+((t==='pi'?/\bpi\b/.test(haystack):haystack.includes(t))?Math.min(6,t.length):0),0);
 const chars=new Set(terms.join('').match(/\p{Script=Han}/gu)??[]);
 for(const path of candidates){
  const doc=read(root,path);if(!doc || doc.real!==path)continue;
  const name=relative(root,path);
  let best=0,body='';
  for(const paragraph of doc.text.split(/\n\s*\n|\n(?=## |[-*] )/)){
   const text=paragraph.trim();
   if(!text)continue;
   // Explicit searches also examine late matches in long paragraphs. Automatic
   // recall keeps its existing scan window and confidence threshold.
   for(let start=0;start<text.length;start+=500){
    const part=text.slice(start,start+650);
    const score=weight(part.toLowerCase());
    if(score>best && safeNote(part)){best=score;body=part;}
    if(automatic || start+650>=text.length)break;
   }
  }
  if(automatic){
   // Only count content evidence. A directory name alone never earns an automatic hit.
   const matches=terms.filter(t=>/^[a-z]/.test(t)?new RegExp(`\\b${t}\\b`,'i').test(body):body.includes(t));
   const weight=matches.reduce((sum,t)=>sum+Math.min(6,t.length),0);
   if(weight>=6 && matches.length>=2)hits.push({name,body:body.slice(0,320),score:weight});
  }else{
   let title='',heading=-1;
   for(const [,line] of doc.text.matchAll(/^#{1,3}[ \t]+(.+)$/gm)){
    const relevance=weight(line.toLowerCase());
    if(relevance>heading){title=line;heading=relevance;}
   }
   heading=Math.max(0,heading);
   const filename=Math.min(3,weight(basename(name,'.md').toLowerCase()));
   if(!body && filename && title && safeNote(title))body=title.slice(0,650);
   if(!body)continue;
   // A title hit is stronger than an incidental mention. Partial Chinese
   // character overlap breaks ties only after a complete term matched.
   const overlap=heading?[...chars].filter(ch=>title.includes(ch)).length:0;
   const score=best+2*heading+filename+Math.min(1.5,overlap/4);
   if(score>=2){
    const lower=body.toLowerCase();
    const position=terms.map(t=>lower.indexOf(t)).filter(n=>n>=0).sort((a,b)=>a-b)[0]??0;
    const start=Math.max(0,position-40);
    const excerpt=(start?'…':'')+body.slice(start,start+160);
    hits.push({name,body,score,excerpt});
   }
  }
 }
 const ranked=hits.sort((a,b)=>b.score-a.score);
 if(automatic)return ranked.filter(h=>h.score>=ranked[0].score*0.8).slice(0,2);
 return ranked.slice(0,4);
}
