// The worker receives one preview at a time. No filesystem output, network or model calls.
import {parentPort,workerData} from 'node:worker_threads';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {indexedSixelEncoder,nativeRowTiles} from './native.mjs';
import {renderThumbnail} from './view.mjs';
const require=createRequire(join(workerData,'npm','package.json'));
const photon=require('@silvia-odwyer/photon-node');
const encode=indexedSixelEncoder(require('sixel'),require('sixel/lib/upng').quantize.getKDtree,require('sixel/lib/SixelEncoder').sixelEncodeIndexed);
parentPort.on('message',({data,limits})=>{
 try {
  const motion=[];
  const lines=nativeRowTiles(data,limits,photon,encode,motion);
  parentPort.postMessage({lines,motion});
 }
 catch {
  try {parentPort.postMessage(renderThumbnail(data,{...limits,columns:Math.min(96,limits.columns),maxRows:16},photon));}
  catch {parentPort.postMessage(null);}
 }
});
