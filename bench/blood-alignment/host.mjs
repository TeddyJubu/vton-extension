// Offline WASM research adapter only. Never imported by the shipped extension.
import assert from "node:assert/strict";
const torso=[6,5,12,11];
export function createBloodAlignment(module, alpha=.35, minimumScore=.3) {
 assert.deepEqual(WebAssembly.Module.imports(module),[]);
 const e=new WebAssembly.Instance(module,{}).exports;
 e.__wasm_call_ctors?.();
 assert.ok(e.memory instanceof WebAssembly.Memory && typeof e.vton_smooth==="function");
 const input=e.blood_alloc(32,16)>>>0, output=e.blood_alloc(32,16)>>>0;
 assert.ok(input && output && Math.abs(output-input)>=32,"disjoint allocations required");
 let memory=e.memory.buffer,targets=new Float32Array(memory,input,8),
  vertices=new Float32Array(memory,output,8),ready=false,disposed=false;
 vertices.fill(0);
 function refresh(){
  if(memory!==e.memory.buffer){memory=e.memory.buffer;targets=new Float32Array(memory,input,8);vertices=new Float32Array(memory,output,8)}
 }
 return {
  get vertices(){if(disposed)throw new Error("Alignment disposed");refresh();return vertices},
  update(pose){
   if(disposed)throw new Error("Alignment disposed");
   if(pose.length!==51 || !torso.every(j=>Number.isFinite(pose[j*3])&&Number.isFinite(pose[j*3+1])&&Number.isFinite(pose[j*3+2])&&pose[j*3+2]>=minimumScore))return ready;
   refresh();
   for(let i=0;i<4;i++){targets[i*2]=pose[torso[i]*3];targets[i*2+1]=pose[torso[i]*3+1]}
   const rc=e.vton_smooth(input,8,output,8,ready?1:0,alpha);
   if(rc!==1)throw new Error("WASM alignment rejected buffers");
   ready=true;return ready;
  },
  dispose(){if(!disposed){disposed=true;e.blood_free(input,32);e.blood_free(output,32)}},
 };
}
