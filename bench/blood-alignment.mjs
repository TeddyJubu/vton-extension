// blood check && blood lint && verified release build; see docs checkpoint.
// node bench/blood-alignment.mjs /absolute/path/vton-alignment.wasm
import assert from "node:assert/strict";
import fs from "node:fs";
import {createHash} from "node:crypto";
import {performance} from "node:perf_hooks";
import { createAlignment } from "../src/replay/reference.ts";
import { createBloodAlignment } from "./blood-alignment/host.mjs";
const bytes=fs.readFileSync(process.argv[2]),module=new WebAssembly.Module(bytes);
assert.deepEqual(WebAssembly.Module.imports(module),[]);
const poses=Array.from({length:120},(_,i)=>Float32Array.from({length:51},(_,j)=>j%3===2?.95:100+Math.sin(i*.08+j)*45+j));
const invalid=Float32Array.from(poses[0]);invalid[18]=NaN;
const low=Float32Array.from(poses[1]);low[6*3+2]=.1;
const edge=[new Float32Array(0),invalid,poses[0],low,poses[1],...poses,invalid,low];
let maxError=0;
const ref=createAlignment(),wasm=createBloodAlignment(module);
for(const p of edge){assert.equal(wasm.update(p),ref.update(p));for(let i=0;i<8;i++)maxError=Math.max(maxError,Math.abs(wasm.vertices[i]-ref.vertices[i]));}
assert.ok(maxError<=.001,`alignment parity exceeded tolerance: ${maxError}`);wasm.dispose();
const count=240000,rounds=9;
function measure(make){const a=make();let check=0;for(let i=0;i<20000;i++)a.update(poses[i%120]);
 const start=performance.now();for(let i=0;i<count;i++){a.update(poses[i%120]);check+=a.vertices[0]}
 const ms=performance.now()-start;a.dispose?.();return {ms,check};}
const samples={typescript:[],blood:[]};
for(let i=0;i<rounds;i++)for(const k of i%2?["blood","typescript"]:["typescript","blood"]){
 const r=measure(k==="blood"?()=>createBloodAlignment(module):createAlignment);
 samples[k].push(r);
}
for(let i=0;i<rounds;i++)assert.ok(Math.abs(samples.typescript[i].check-samples.blood[i].check)<count*.001);
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const ts=median(samples.typescript.map(x=>x.ms)),bl=median(samples.blood.map(x=>x.ms));
console.log(JSON.stringify({sha256:createHash("sha256").update(bytes).digest("hex"),size:bytes.length,imports:[],parityCases:edge.length,maxErrorPx:maxError,count,rounds,typescriptMs:ts,bloodMs:bl,improvementPercent:100*(ts-bl)/ts,promote:bl<=ts*.95,samples},null,2));
