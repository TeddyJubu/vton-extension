import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { containRect,createFitTracker,maxPoseAgeMs,removeEdgeWhite,torsoQuad } from "../src/live/fit.ts";

const production=resolve(".output/chrome-mv3"),replay=resolve(".output/chrome-mv3-replay");
function pose(){const p=new Float32Array(51);for(const [i,x,y] of [[5,210,190],[6,110,190],[11,193,320],[12,127,320]]){p[i*3]=x;p[i*3+1]=y;p[i*3+2]=.9;}return p;}

test("live lab never ships in the default build and doesn't widen MV3 permissions",async()=>{
  assert.ok(!(await readdir(production)).includes("live-lab.html"));
  assert.ok((await readdir(replay)).includes("live-lab.html"));
  assert.deepEqual(JSON.parse(await readFile(resolve(production,"manifest.json"))),JSON.parse(await readFile(resolve(replay,"manifest.json"))));
});
test("aspect ratio and quad validity, confidence, orientation, and age gates",()=>{
  assert.deepEqual(containRect(640,480),{x:0,y:200,width:320,height:240});
  assert.deepEqual(containRect(320,640),{x:0,y:0,width:320,height:640});
  assert.throws(()=>containRect(0,640));
  const p=pose(),q=torsoQuad(p);assert.ok(q);
  assert.ok(q[0]<110&&q[2]>210&&q[1]<190&&q[5]>320);
  const mirrored=p.slice();for(const i of [5,6,11,12])mirrored[i*3]=320-p[i*3];assert.ok(torsoQuad(mirrored));
  const t=createFitTracker();assert.equal(t.update(p,100,90),true);assert.ok(t.get(100));assert.equal(t.get(90+maxPoseAgeMs+1),undefined);
  assert.equal(t.update(p,500,100),false);assert.equal(t.get(500),undefined);
  assert.equal(t.update(p,510,510),true);
  const low=p.slice();low[17]=.01;assert.equal(t.update(low,520,520),false);assert.equal(t.get(520),undefined);
  const crossed=p.slice();crossed[11*3]=80;assert.equal(torsoQuad(crossed),undefined);
  const bad=p.slice();bad[15]=NaN;assert.equal(torsoQuad(bad),undefined);
});
test("edge white cutout keeps interior white and obeys alpha",()=>{
  const a=new Uint8ClampedArray(5*5*4);for(let i=0;i<25;i++)a.set([255,255,255,255],i*4);
  for(let y=1;y<=3;y++)for(let x=1;x<=3;x++)if(x!==2||y!==2)a.set([0,100,30,255],(y*5+x)*4);
  assert.equal(removeEdgeWhite(a,5,5),16);assert.equal(a[3],0);assert.equal(a[(2*5+2)*4+3],255);
});
async function open(t,init,extraArgs=[]){
  const context=await chromium.launchPersistentContext("",{channel:"chromium",headless:true,viewport:{width:1000,height:900},args:[`--disable-extensions-except=${replay}`,`--load-extension=${replay}`,...extraArgs]});
  t.after(()=>context.close());
  const requests=[];await context.route(/^https?:\/\//,r=>{requests.push(r.request().url());return r.abort();});
  const worker=context.serviceWorkers()[0]??await context.waitForEvent("serviceworker");
  const page=await context.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
  if(init)await page.addInitScript(init);
  await page.goto(new URL("/live-lab.html",worker.url()).href);
  return {page,context,requests,errors};
}
const image=process.env.VTON_LAB_MODEL,garment=process.env.VTON_LAB_GARMENT,video=process.env.VTON_LAB_VIDEO;
const metrics=page=>page.locator("#metrics").textContent().then(JSON.parse);
async function choose(page,input,garmentPath){
  await page.locator("#person").setInputFiles(input);await page.locator("#garment").setInputFiles(garmentPath);
}
async function complete(page){await page.waitForFunction(()=>{try{return JSON.parse(document.querySelector("#metrics").textContent).complete===true;}catch{return false;}}, {timeout:30000});return metrics(page);}
test("generated human photo + garment: actual WebGPU, one accepted pose, visible quad, teardown; compare CPU", {skip:!image||!garment},async t=>{
  const {page,requests,errors}=await open(t);await choose(page,image,garment);
  await page.getByRole("button",{name:"Start photo/video test"}).click();
  const gpu=await complete(page);
  assert.equal(gpu.actualBackend,"webgpu");assert.equal(gpu.validTorsoPoses,1);assert.equal(gpu.acceptedPoses,1);
  assert.equal(gpu.renderer,"Three.js WebGL2");assert.equal(gpu.meshTriangles,288);assert.ok(gpu.meshUpdates>=1);assert.ok(gpu.articulatedUpdates>=1);assert.equal(gpu.released.tensors,0);assert.equal(gpu.error,null);
  if(process.env.VTON_LAB_SCREENSHOT)await page.screenshot({path:process.env.VTON_LAB_SCREENSHOT});
  await page.getByRole("button",{name:"Stop & release"}).click();await page.waitForFunction(()=>!document.querySelector("#start").disabled);
  await page.locator("#backend").selectOption("cpu");await page.locator("#renderer").selectOption("canvas");
  await page.getByRole("button",{name:"Start photo/video test"}).click();const cpu=await complete(page);
  assert.equal(cpu.actualBackend,"cpu");assert.equal(cpu.validTorsoPoses,1);assert.equal(cpu.released.tensors,0);
  console.log("PHOTO",JSON.stringify({gpu,cpu}));assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
});
test("local motion video: finite unique presentation frames, no provider requests and resources released",{skip:!video||!garment},async t=>{
  const {page,requests,errors}=await open(t);await choose(page,video,garment);
  await page.getByRole("button",{name:"Start photo/video test"}).click();await page.waitForFunction(()=>document.querySelector("#status").textContent.startsWith("Video finished"),{timeout:30000});
  const result=await metrics(page);console.log("VIDEO",JSON.stringify(result));
  assert.equal(result.actualBackend,"webgpu");assert.ok(result.captureFrames>=90&&result.captureFrames<=160);assert.ok(result.acceptedPoses>=70);assert.ok(result.validTorsoPoses>=60);
  assert.equal(result.complete,true);assert.ok(result.meshUpdates>=60);assert.ok(result.articulatedUpdates>=60);
  const green=await page.locator("#source").evaluate(c=>{const d=c.getContext("2d").getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i+1]>d[i]+8&&d[i+1]>d[i+2]+8)n++;return n;});
  assert.ok(green>1000,"local video must retain the actual garment in final preview");assert.equal(result.released.tensors,0);assert.equal(result.error,null);assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
});
test("camera is never requested on load, explicit button requests video-only, stop releases all fake tracks",{skip:!garment},async t=>{
  const {page,requests,errors}=await open(t,()=>{
    window.calls=[];window.mockTracks=[];
    navigator.mediaDevices.getUserMedia=async constraints=>{
      window.calls.push(constraints);
      const c=document.createElement("canvas");c.width=320;c.height=640;const x=c.getContext("2d");x.fillStyle="#689";x.fillRect(0,0,320,640);
      const stream=c.captureStream(30);window.mockTracks=stream.getTracks();return stream;
    };
  });
  assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  await page.locator("#garment").setInputFiles(garment);
  await page.getByRole("button",{name:"Start camera (video only)"}).click();
  await page.waitForFunction(()=>window.calls.length===1);
  assert.equal((await page.evaluate(()=>window.calls[0])).audio,false);
  await page.getByRole("button",{name:"Stop & release"}).click();await page.waitForFunction(()=>!document.querySelector("#start").disabled);
  assert.ok(await page.evaluate(()=>window.mockTracks.every(track=>track.readyState==="ended")));
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
});
test("late camera permission completion after Stop releases returned tracks",{skip:!garment},async t=>{
  const {page,requests,errors}=await open(t,()=>{
    window.calls=0;window.mockTracks=[];
    navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{window.calls++;window.finishCamera=()=>{
      const c=document.createElement("canvas");c.width=64;c.height=64;c.getContext("2d").fillRect(0,0,64,64);
      const stream=c.captureStream(10);window.mockTracks=stream.getTracks();resolve(stream);
    };});
  });
  await page.locator("#garment").setInputFiles(garment);await page.getByRole("button",{name:"Start camera (video only)"}).click();
  await page.waitForFunction(()=>window.calls===1);await page.getByRole("button",{name:"Stop & release"}).click();await page.waitForFunction(()=>!document.querySelector("#start").disabled);
  await page.evaluate(()=>window.finishCamera());await page.waitForFunction(()=>window.mockTracks.length>0&&window.mockTracks.every(t=>t.readyState==="ended"));
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
});
test("camera denial fails closed; no model capture or provider network request",{skip:!garment},async t=>{
  const {page,requests,errors}=await open(t,()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException("Camera denied","NotAllowedError");};});
  await page.locator("#garment").setInputFiles(garment);await page.getByRole("button",{name:"Start camera (video only)"}).click();
  const result=await complete(page);assert.match(result.error,/Camera denied/);assert.equal(result.captureFrames,0);assert.equal(result.released.tensors,0);
  assert.ok(await page.getByRole("button",{name:"Start camera (video only)"}).isEnabled());assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
});
test("GPU unavailable: local photo automatically uses CPU and Canvas fallback", {skip:!image||!garment},async t=>{
  const {page,requests,errors}=await open(t,undefined,["--disable-gpu","--disable-software-rasterizer"]);await choose(page,image,garment);
  await page.getByRole("button",{name:"Start photo/video test"}).click();const result=await complete(page);
  assert.equal(result.actualBackend,"cpu");assert.ok(result.fallbackReason);assert.equal(result.renderer,"Canvas 2D");assert.equal(result.validTorsoPoses,1);assert.equal(result.released.tensors,0);assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
});
test("visibility loss releases a mock camera, without recording or reading a real camera",{skip:!garment},async t=>{
  const {page,requests,errors}=await open(t,()=>{
    window.mockTracks=[];
    navigator.mediaDevices.getUserMedia=async()=>{
      const c=document.createElement("canvas");c.width=320;c.height=640;c.getContext("2d").fillRect(0,0,320,640);
      const stream=c.captureStream(30);window.mockTracks=stream.getTracks();return stream;
    };
  });
  await page.locator("#garment").setInputFiles(garment);await page.getByRole("button",{name:"Start camera (video only)"}).click();
  await page.waitForFunction(()=>window.mockTracks.length>0);
  await page.evaluate(()=>{Object.defineProperty(document,"hidden",{configurable:true,value:true});document.dispatchEvent(new Event("visibilitychange"));});
  await page.waitForFunction(()=>!document.querySelector("#start").disabled);
  assert.ok(await page.evaluate(()=>window.mockTracks.every(t=>t.readyState==="ended")));assert.match(await page.locator("#status").textContent(),/Paused for privacy/);
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
});
test("mock camera with animated human-shaped photo exercises continuous tracking, not hardware capture",{skip:!image||!garment},async t=>{
  const {page,requests,errors}=await open(t,()=>{
    window.mockTracks=[];
    navigator.mediaDevices.getUserMedia=async()=>{
      const file=document.querySelector("#person").files[0], image=await createImageBitmap(file);
      const c=document.createElement("canvas");c.width=640;c.height=480;const x=c.getContext("2d");
      const paint=frame=>{x.fillStyle="#f0ece6";x.fillRect(0,0,640,480);x.drawImage(image,160+4*Math.sin(frame/8),0,320,480);};
      let frame=0;paint(frame++);
      const stream=c.captureStream(30);window.mockTracks=stream.getTracks();
      const timer=setInterval(()=>{if(window.mockTracks.every(t=>t.readyState==="ended")){clearInterval(timer);image.close();return;}paint(frame++);},1000/30);
      return stream;
    };
  });
  await choose(page,image,garment);await page.getByRole("button",{name:"Start camera (video only)"}).click();
  await page.waitForFunction(()=>{try{return JSON.parse(document.querySelector("#metrics").textContent).validTorsoPoses>=30;}catch{return false;}},undefined,{timeout:15000});
  await page.getByRole("button",{name:"Stop & release"}).click();const result=await complete(page);
  console.log("MOCK_CAMERA",JSON.stringify(result));
  assert.equal(result.actualBackend,"webgpu");assert.ok(result.validTorsoPoses>=30);assert.equal(result.released.tensors,0);assert.equal(result.error,null);assert.ok(await page.evaluate(()=>window.mockTracks.every(t=>t.readyState==="ended")));assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
});
