// Offline, opt-in research only. Matched fresh profiles and deterministic inputs.
// Run after npm run build -- --mode replay. Use --parity for 12 matched frames,
// or --runs 5 for 120 capture frames, --renderer both for Canvas and Three.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
const { values } = parseArgs({options:{
  runs:{type:"string",default:"5"}, renderer:{type:"string",default:"both"},
  parity:{type:"boolean",default:false}, out:{type:"string"}, backend:{type:"string",default:"all"},
}});
const runs = Number(values.runs);
assert.ok(Number.isSafeInteger(runs) && runs > 0 && runs <= 10);
const backends = values.backend === "all" ? ["cpu","webgl","webgpu"] : values.backend.split(",");
const renderers = values.renderer === "both" ? ["canvas","three"] : [values.renderer];
assert.ok(backends.every(b=>["cpu","webgl","webgpu"].includes(b)));
assert.ok(renderers.every(b=>["canvas","three"].includes(b)));
const cases = backends.flatMap(backend=>renderers.map(renderer=>({backend,renderer})));
const dist=resolve(".output/chrome-mv3-replay");
const pct=(a,p)=>a.length?[...a].sort((x,y)=>x-y)[Math.ceil(a.length*p)-1]:null;
const stats=a=>({n:a.length,p50:pct(a,.5),p95:pct(a,.95),max:pct(a,1)});
async function execute({backend,renderer}) {
 const context=await chromium.launchPersistentContext("",{channel:"chromium",headless:true,
  viewport:{width:380,height:820},deviceScaleFactor:1,
  args:[`--disable-extensions-except=${dist}`,`--load-extension=${dist}`,"--use-angle=metal"],
 });
 try{
  const external=[],errors=[];
  await context.route(/^https?:\/\//,route=>{external.push(route.request().url());return route.abort()});
  const worker=context.serviceWorkers()[0]??await context.waitForEvent("serviceworker");
  const page=await context.newPage();
  page.on("pageerror",error=>errors.push(error.message));
  const url=new URL("/offline-replay.html",worker.url());
  url.searchParams.set("backend",backend);
  if(values.parity)url.searchParams.set("parity","1");
  await page.goto(url.href);
  await page.getByLabel("Pose source").selectOption("movenet");
  await page.getByLabel("Renderer").selectOption(renderer);
  const run=async()=>{
   const t=performance.now();
   await page.getByRole("button",{name:"Start replay"}).click();
   await page.getByText(`Completed ${values.parity?12:120} frames.`,{exact:true}).waitFor({timeout:75000});
   const m=JSON.parse(await page.locator("#metrics").textContent());
   const wallMs=performance.now()-t;
   assert.equal(m.failure,"");assert.equal(m.renderFailure,"");
   assert.equal(m.frames,values.parity?12:120);
   assert.ok(m.stream.results>0);assert.equal(m.stream.results,m.poses.length);
   assert.equal(m.released.tensors,0);assert.equal(m.requestedBackend,backend);
   const total=m.frameIntervals.reduce((a,b)=>a+b,0);
   const inCapture=m.poses.filter(p=>p.acceptedAt<=m.captureElapsedMs).length;
   return {...m,wallMs,fps:values.parity?null:119000/total,acceptedPerSec:m.stream.results/(wallMs/1000),
    acceptedDuringCapture:inCapture,actualBackends:[...new Set(m.poses.map(p=>p.backend))],
    hardware:[...new Set(m.poses.map(p=>p.hardware))],fallbackReasons:[...new Set(m.poses.map(p=>p.fallbackReason).filter(Boolean))]};
  };
  if(!values.parity)await run();
  const sample=await run();assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  return sample;
 }finally{await context.close()}
}
const samples=cases.map(()=>[]);
for(let i=0;i<runs;i++){
 const order=cases.map((_,i)=>i);if(i%2)order.reverse();
 for(const n of order){
  const m=await execute(cases[n]);samples[n].push(m);
  console.error(JSON.stringify({round:i+1,...cases[n],actual:m.actualBackends,hardware:m.hardware,fallback:m.fallbackReasons,fps:m.fps,poses:m.stream.results,drops:m.stream.drops,posePerSec:m.acceptedPerSec,latency:stats(m.latencies)}));
 }
}
const summary=cases.map((c,i)=>{
 const a=samples[i],all=f=>a.flatMap(f);
 return {...c,actualBackends:[...new Set(all(s=>s.actualBackends))],hardware:[...new Set(all(s=>s.hardware))],fallbackReasons:[...new Set(all(s=>s.fallbackReasons))],
 fps:stats(all(s=>s.fps===null?[]:[s.fps])),inference:stats(all(s=>s.inference)),latency:stats(all(s=>s.latencies)),
 acceptedPerSec:stats(all(s=>[s.acceptedPerSec])),poseCounts:a.map(s=>s.stream.results),dropCounts:a.map(s=>s.stream.drops),
 acceptedDuringCapture:a.map(s=>s.acceptedDuringCapture),alignment:stats(all(s=>s.poseAlignmentPx)),
 displayedAlignment:stats(all(s=>s.alignmentPx)),initializationMs:stats(a.map(s=>s.poses[0].initializationMs).filter(Number.isFinite)),disposed:a.map(s=>s.released),
 graphicsHardware:a.map(s=>s.graphics?.hardware??null),frameCpu:stats(all(s=>s.cpuMs))};
});
const parityComparisons=[];
if(values.parity && backends.includes("cpu")){
 for(const renderer of renderers){
  const baseline=samples[cases.findIndex(c=>c.backend==="cpu"&&c.renderer===renderer)];
  for(const backend of backends.filter(b=>b!=="cpu")){
   const candidate=samples[cases.findIndex(c=>c.backend===backend&&c.renderer===renderer)];
   let xy=0,confidence=0,matched=0;
   const genuine=candidate.every(s=>s.actualBackends.length===1&&s.actualBackends[0]===backend&&s.fallbackReasons.length===0);
   for(let run=0;run<runs;run++){
    const a=baseline[run].poses,b=candidate[run].poses;
    assert.equal(a.length,12);assert.equal(b.length,12);
    for(let i=0;i<12;i++){
     assert.equal(a[i].sequence,b[i].sequence);
     assert.equal(a[i].landmarks.length,51);assert.equal(b[i].landmarks.length,51);
     matched++;
     for(let j=0;j<51;j++){
      const delta=Math.abs(a[i].landmarks[j]-b[i].landmarks[j]);assert.ok(Number.isFinite(delta));
      if(j%3===2)confidence=Math.max(confidence,delta);else xy=Math.max(xy,delta);
     }
    }
   }
   parityComparisons.push({backend,renderer,matched,xyMaxPx:xy,confidenceMax:confidence,genuine,passes:genuine&&xy<=.01&&confidence<=.0001});
  }
 }
}
const report={runs,parity:values.parity,summary,parityComparisons,samples};
console.log(JSON.stringify({summary,parityComparisons},null,2));if(values.out)await writeFile(values.out,JSON.stringify(report,null,2),{mode:0o600});
