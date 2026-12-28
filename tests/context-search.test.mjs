// Run with PI_CODING_AGENT_DIR pointing to a profile with the locked npm dependencies.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {outputPage,summarize} from '../extensions/context/workspace-context/history.mjs';
import {recall} from '../extensions/context/workspace-context/sources.mjs';
const record=(text,toolName='bash')=>({type:'message',message:{role:'toolResult',toolCallId:'a',toolName,content:[{type:'text',text}]}});

test('log lookup is literal, case insensitive, branch scoped and bounded',()=>{
 const text='x'.repeat(250000)+'🔍[Build.id]*=已完成'+'y'.repeat(250000);
 for(const tool of ['bash','bg_logs']){
  const branch=[record(text,tool)];
  const preview=summarize([branch[0].message,...Array(8).fill({role:'assistant'}),{role:'user'}]);
  assert.match(preview.messages[0].content[0].text,/query=/);
  assert.doesNotMatch(preview.messages[0].content[0].text,/已完成/);
  const hit=outputPage(branch,'a',0,'[BUILD.id]*');
  assert.match(hit,/250002/);assert.match(hit,/已完成/);assert.ok(hit.length<500);
  assert.match(outputPage(branch,'a',250003,'[Build.id]*'),/未找到/);
  assert.doesNotMatch(outputPage(branch,'b',0,'Build'),/已完成/);
  assert.equal(outputPage(branch,'a'),outputPage(branch,'a',0,'   '));
  assert.match(outputPage(branch,'a',0,'z'.repeat(161)),/过长/);
 }
 assert.doesNotMatch(outputPage([record(text,'read')],'a',0,'Build'),/已完成/);
});

test('dense results coalesce, separated hits resume and a boundary never drops a match',()=>{
 const branch=[record(('hit'+' '.repeat(600)).repeat(7))];
 const page=outputPage(branch,'a',0,'hit');
 assert.equal(page.match(/匹配位置/g).length,5);
 const next=Number(page.match(/沿用 query，offset=(\d+)/)[1]);
 assert.equal(outputPage(branch,'a',next,'hit').match(/匹配位置/g).length,2);
 assert.equal(outputPage([record('hit'+' '.repeat(239)+'hit')],'a',0,'hit').match(/匹配位置/g).length,2);
 assert.ok(outputPage([record('hit'.repeat(10000))],'a',0,'hit').length<3500);
});

test('manual search ranks headings over old mentions, supports filenames and late matches',t=>{
 const root=mkdtempSync(join(tmpdir(),'recall-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const path=join(root,'.agents/memory/decisions');mkdirSync(path,{recursive:true});
 const put=(name,text)=>writeFileSync(join(path,name+'.md'),text);
 for(let i=0;i<5;i++)put('z'+i,'# Other\n\nThe build workspace was mentioned in passing.');
 put('release-notes','# Handbook\n\n## Build workspace\n\n'+'x'.repeat(1670)+'needle-42');
 put('unsafe','# Build workspace\n\npassword=EXAMPLE');
 const query=(q,extra={})=>recall({root,cwd:root,trusted:true,query:q,...extra});
 assert.match(query('build workspace')[0].name,/release-notes/);
 assert.match(query('release-notes')[0].name,/release-notes/);
 assert.match(query('needle-42')[0].excerpt,/needle-42/);
 assert.deepEqual(query('build workspace',{automatic:true}),[]);
 assert.deepEqual(query('build workspace',{trusted:false}),[]);
 assert.equal(query('build workspace').some(x=>x.name.includes('unsafe')),false);
 assert.equal(query('build workspace').length,4);
});
