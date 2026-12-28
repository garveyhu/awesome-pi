import {Worker} from 'node:worker_threads';

// Keep base64 in the owning message until a worker is free. A terminal resize
// replaces the queued size for an image instead of cloning the entire history.
export class PreviewQueue {
 pending=new Map();
 worker=null;
 busy=false;
 failed=false;
 enqueue(image,limits,done){
  this.pending.set(image,{limits,done});
  this.pump();
 }
 pump(){
  if(this.busy || !this.pending.size)return;
  if(this.failed){
   const jobs=[...this.pending.values()];this.pending.clear();
   for(const {done} of jobs)queueMicrotask(()=>done(null));
   return;
  }
  const [image,{limits,done}]=this.pending.entries().next().value;
  this.pending.delete(image);
  this.busy=true;
  try {
   if(!this.worker){
    const worker=new Worker(new URL('./preview-worker.mjs',import.meta.url),{
     workerData:process.env.PI_CODING_AGENT_DIR,execArgv:[],
    });
    this.worker=worker;
    worker.on('error',()=>{this.failed=true;});
    worker.on('exit',()=>{
     if(worker!==this.worker)return;
     this.worker=null;
     if(this.busy){this.failed=true;this.finish(null);}
    });
    worker.on('message',lines=>{if(worker===this.worker)this.finish(lines);});
    worker.unref();
   }
   this.done=done;
   this.worker.postMessage({data:image.data,limits});
  }catch{
   this.failed=true;this.done=done;queueMicrotask(()=>this.finish(null));
  }
 }
 finish(lines){
  const done=this.done;this.done=null;this.busy=false;
  done?.(lines);this.pump();
 }
 dispose(){
  this.pending.clear();this.done=null;this.busy=false;this.failed=false;
  const worker=this.worker;this.worker=null;void worker?.terminate();
 }
}
