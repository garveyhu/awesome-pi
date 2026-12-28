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
export function recall({root,cwd,trusted,query}){
 if(!trusted || !inside(root,cwd))return [];
 let project=projectRoot(root,cwd);
 if(project===root && directory(join(root,'Projects'))===join(root,'Projects')){
  const named=readdirSync(join(root,'Projects'),{withFileTypes:true}).filter(entry=>entry.isDirectory() &&
   entry.name.length>=3 && !entry.name.startsWith('.') && query.toLowerCase().includes(entry.name.toLowerCase()));
  if(named.length===1)project=join(root,'Projects',named[0].name);
 }
 const terms=keywords(query.slice(0,1500)+' '+(project===root?'':basename(project)));
 if(!terms.length)return [];
 const memory=join(root,'.agents/memory'), journal=join(root,'.agents/journal');
 const candidates=[...files(memory,2).filter(p=>basename(p)!=='README.md'),
  ...files(journal,2).filter(p=>/\/\d{4}\/\d\d\/\d\d\.md$/.test(p)).slice(0,7)];
 if(project!==root)candidates.push(join(project,'README.md'),...files(join(project,'docs'),1).slice(0,12),...files(join(project,'specs/current'),0).slice(0,8));
 const hits=[];
 for(const path of candidates){
  const doc=read(root,path);if(!doc || doc.real!==path)continue;
  const name=relative(root,path);
  let best=0,body='';
  for(const paragraph of doc.text.split(/\n\s*\n|\n(?=## |[-*] )/)){
   const part=paragraph.trim().slice(0,650);if(!part || !safeNote(part))continue;
   const haystack=part.toLowerCase();
   const score=terms.reduce((n,t)=>n+((t==='pi'?/\bpi\b/.test(haystack):haystack.includes(t))?Math.min(6,t.length):0),0);
   if(score>best){best=score;body=part;}
  }
  if(best>=2)hits.push({name,body,score:best});
 }
 const ranked=hits.sort((a,b)=>b.score-a.score);
 const first=new Map();
 for(const item of ranked){
  const kind=item.name.startsWith('.agents/')?item.name.split('/')[1]:'project';
  if(!first.has(kind))first.set(kind,item);
 }
 return [...new Set([...first.values(),...ranked])].slice(0,4);
}
