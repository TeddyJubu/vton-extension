import "./style.css";
import { createPoseStream } from "../../src/replay/pose-stream";
import { parsePoseBackend } from "../../src/replay/pose-protocol";
import type { Landmarks } from "../../src/replay/reference";
import { containRect, createFitTracker, height, maxPoseAgeMs, percentile, removeEdgeWhite, width } from "../../src/live/fit";
import { makeGarmentRenderer, type GarmentRenderer } from "../../src/live/garment-renderer";
import { buildShirtMesh, forearmCapsules, profileGarment, smoothPose, triangles, type GarmentProfile } from "../../src/live/mesh";

const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const person=byId<HTMLInputElement>("person"), garment=byId<HTMLInputElement>("garment"), removeWhite=byId<HTMLInputElement>("remove-white"), neckline=byId<HTMLSelectElement>("neckline");
const backend=byId<HTMLSelectElement>("backend"), rendererChoice=byId<HTMLSelectElement>("renderer");
const landmarksEnabled=byId<HTMLInputElement>("show-landmarks"), opacity=byId<HTMLInputElement>("opacity"), fitWidth=byId<HTMLInputElement>("fit-width"), fitLength=byId<HTMLInputElement>("fit-length"), fitLift=byId<HTMLInputElement>("fit-lift"), preserveArms=byId<HTMLInputElement>("preserve-arms");
const startButton=byId<HTMLButtonElement>("start"),cameraButton=byId<HTMLButtonElement>("camera"),stopButton=byId<HTMLButtonElement>("stop");
const status=byId<HTMLDivElement>("status"),metrics=byId<HTMLPreElement>("metrics");
const stage=byId<HTMLDivElement>("stage"),source=byId<HTMLCanvasElement>("source"),overlay=byId<HTMLCanvasElement>("overlay"),landmarkCanvas=byId<HTMLCanvasElement>("landmarks");
const background=source.getContext("2d")!,debug=landmarkCanvas.getContext("2d")!;
type Session={
  kind:"photo"|"video"|"camera"; tracker:ReturnType<typeof createFitTracker>;
  stream?:ReturnType<typeof createPoseStream>; renderer?:GarmentRenderer; requestedBackend:string; profile?:GarmentProfile; rigPose?:Landmarks; meshPose?:Landmarks; mesh?:ReturnType<typeof buildShirtMesh>; meshSettings?:string; articulated:number; renderedMeshes:number;
  capture?:OffscreenCanvas; rect?:ReturnType<typeof containRect>; texture?:HTMLCanvasElement; video?:HTMLVideoElement; url?:string; media?:MediaStream;
  raf?:number; frameCallback?:number; startAt:number; lastAt:number; lastUpdate:number; lastPoseAt:number;
  firstResultAt?:number; sequence:number; poses:number; fresh:number; valid:number; display:number; latency:number[]; inference:number[];
  actual:string; hardware:string; fallback:string; renderMode:string; pose?:Landmarks; released?:unknown; error:string; photoDone:boolean;
};
let current:Session|undefined, cleaning=false;
const edges=[[5,6],[5,7],[7,9],[6,8],[8,10],[5,11],[6,12],[11,12],[11,13],[13,15],[12,14],[14,16]];

function clearStage(){background.clearRect(0,0,width,height);overlay.getContext("2d")?.clearRect(0,0,width,height);debug.clearRect(0,0,width,height);}
function controls(active:boolean){for(const el of [person,garment,removeWhite,neckline,backend,rendererChoice,startButton,cameraButton])el.disabled=active;stopButton.disabled=!active;}
function stat(id:string,value:string){byId<HTMLElement>(id).textContent=value;}
function record(samples:number[],n:number){if(Number.isFinite(n)){samples.push(n);if(samples.length>300)samples.shift();}}
function drawSource(image:CanvasImageSource,w:number,h:number){
  const rect=containRect(w,h);background.fillStyle="#101712";background.fillRect(0,0,width,height);background.drawImage(image,rect.x,rect.y,rect.width,rect.height);return rect;
}
function drawDebug(pose:Landmarks|undefined,foreground=false){
  debug.clearRect(0,0,width,height);if(!pose)return;
  // Conservative forearm foreground redraw. No skin classification or inferred body depth.
  if(foreground&&preserveArms.checked)for(const {from,to,radius:r} of forearmCapsules(pose)){
    const dx=to.x-from.x,dy=to.y-from.y,len=Math.hypot(dx,dy);
    if(len<1)continue;const theta=Math.atan2(dy,dx),normal=theta-Math.PI/2;
    debug.save();debug.beginPath();
    debug.arc(from.x,from.y,r,theta+Math.PI/2,theta-Math.PI/2);
    debug.lineTo(to.x+Math.cos(normal)*r,to.y+Math.sin(normal)*r);
    debug.arc(to.x,to.y,r,theta-Math.PI/2,theta+Math.PI/2);debug.closePath();
    debug.clip();debug.drawImage(source,0,0);debug.restore();
  }
  if(!landmarksEnabled.checked)return;
  debug.strokeStyle="#e4f4a6";debug.fillStyle="#e4f4a6";debug.lineWidth=1.5;
  const valid=(i:number)=>pose[i*3+2]!>=.35&&pose[i*3]!>=0&&pose[i*3]!<=width&&pose[i*3+1]!>=0&&pose[i*3+1]!<=height;
  for(const [a,b] of edges){if(!valid(a!)||!valid(b!))continue;debug.beginPath();debug.moveTo(pose[a!*3]!,pose[a!*3+1]!);debug.lineTo(pose[b!*3]!,pose[b!*3+1]!);debug.stroke();}
  for(let i=0;i<17;i++){if(!valid(i))continue;debug.beginPath();debug.arc(pose[i*3]!,pose[i*3+1]!,3,0,Math.PI*2);debug.fill();}
}
function redraw(s:Session,now=performance.now()){
  const still=s.kind==="photo"&&s.photoDone;
  const fresh=still||now-s.lastPoseAt<=maxPoseAgeMs;
  const valid=s.tracker.get(now,still) && s.rigPose && s.profile;
  const key=[fitWidth.value,fitLength.value,fitLift.value].join("/");
  if(valid){
    if(s.meshPose!==s.rigPose||s.meshSettings!==key){
      s.meshPose=s.rigPose;s.meshSettings=key;
      s.mesh=buildShirtMesh(s.rigPose!,s.profile!,{widthScale:Number(fitWidth.value)/100,lengthScale:Number(fitLength.value)/100,lift:Number(fitLift.value)/100});
      if(s.mesh){s.renderedMeshes++;if(s.mesh.articulation>0)s.articulated++;}
    }
  }else{s.mesh=undefined;s.meshPose=undefined;}
  s.renderer?.draw(s.mesh?.points,Number(opacity.value)/100);
  drawDebug(fresh?(s.rigPose??s.pose):undefined,!!s.mesh);
  if(s.renderer)s.renderMode=s.renderer.mode;
}
function metricsFor(s:Session, final=false){
  const elapsed=s.startAt?Math.max(0,s.lastAt-s.startAt):0;
  const duration=elapsed/1000, p50=percentile(s.latency,.5), p95=percentile(s.latency,.95);
  const rate=duration&&s.kind!=="photo"?s.fresh/duration:null;
  const fps=duration&&s.kind!=="photo"?s.display/duration:null;
  stat("fps",fps===null?"—":fps.toFixed(1));stat("rate",rate===null?"—":rate.toFixed(1));
  stat("source-fps",duration&&s.kind!=="photo"?(s.sequence/duration).toFixed(1):"—");stat("valid-rate",s.poses?(100*s.valid/s.poses).toFixed(0)+"%":"—");
  stat("latency",p50===null?"—":p50.toFixed(1)+" ms");stat("actual",s.actual||"Starting…");
  metrics.textContent=JSON.stringify({source:s.kind,requestedBackend:s.requestedBackend,actualBackend:s.actual||null,hardware:s.hardware||null,fallbackReason:s.fallback||null,renderer:s.renderMode||null,
    captureFrames:s.sequence,acceptedPoses:s.poses,freshPoses:s.fresh,validTorsoPoses:s.valid,displayFrames:s.display,elapsedMs:Math.round(elapsed),
    freshPosesPerSec:rate,acceptedPosesPerSec:duration&&s.kind!=="photo"?s.poses/duration:null,displayFps:fps,latencyP50Ms:p50,latencyP95Ms:p95,inferenceP50Ms:percentile(s.inference,.5),sampleCount:s.latency.length,
    meshTriangles:triangles.length/3,meshUpdates:s.renderedMeshes,articulatedUpdates:s.articulated,lastArticulation:s.mesh?.articulation??null,stream:s.stream?{...s.stream.stats}:null,released:s.released??null,error:s.error||null,complete:final},null,2);
}
async function loadTexture(file:File){
  if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>25*1024*1024)throw new Error("Choose a PNG, JPEG or WebP garment under 25 MB.");
  const image=await createImageBitmap(file);
  try{
    if(image.width*image.height>32_000_000)throw new Error("Garment image is too large.");
    const fit=Math.min(1,512/Math.max(image.width,image.height));const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(image.width*fit));canvas.height=Math.max(1,Math.round(image.height*fit));
    const ctx=canvas.getContext("2d",{willReadFrequently:true})!;ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
    if(removeWhite.checked){removeEdgeWhite(pixels.data,canvas.width,canvas.height);ctx.putImageData(pixels,0,0);}
    let minX=canvas.width,minY=canvas.height,maxX=-1,maxY=-1;
    for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++)if(pixels.data[(y*canvas.width+x)*4+3]!>20){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}
    if(maxX<minX||maxY<minY)throw new Error("No visible garment remained. Turn off white-background removal or use transparent PNG.");
    const cropped=document.createElement("canvas");cropped.width=maxX-minX+1;cropped.height=maxY-minY+1;
    const crop=cropped.getContext("2d")!;
    crop.drawImage(canvas,minX,minY,cropped.width,cropped.height,0,0,cropped.width,cropped.height);
    // Flat product photos show the inside/back of a collar. Explicit neckline
    // choice removes only the central opening; it is not an automatic garment classifier.
    if(neckline.value!=="preserve"){
      const w=cropped.width,h=cropped.height,cx=w*.5;
      crop.save();crop.globalCompositeOperation="destination-out";crop.beginPath();
      if(neckline.value==="open"){
        crop.moveTo(cx-w*.088,-1);crop.lineTo(cx+w*.088,-1);crop.lineTo(cx+w*.074,h*.11);
        crop.quadraticCurveTo(cx+w*.045,h*.19,cx,h*.245);crop.quadraticCurveTo(cx-w*.045,h*.19,cx-w*.074,h*.11);crop.closePath();
      }else{
        crop.ellipse(cx,-h*.014,w*.106,h*.105,0,0,Math.PI*2);
      }
      crop.fillStyle="#000";crop.fill();crop.restore();
    }
    canvas.width=canvas.height=0;return cropped;
  }finally{image.close();}
}

function finishLocalVideo(s:Session){
  if(current!==s||s.kind!=="video")return;
  // Retain the rendered last frame of a user-selected local video for inspection;
  // never do this for camera, explicit Stop, tab hiding, or navigation.
  try{
    redraw(s);
    const layer=stage.querySelector<HTMLCanvasElement>("canvas.garment-layer:not([hidden])");
    if(layer)background.drawImage(layer,0,0,width,height);
    background.drawImage(landmarkCanvas,0,0,width,height);
    debug.clearRect(0,0,width,height);
    void stopSession("Video finished · final preview retained locally. Resources released.",false);
  }catch(error){fail(s,error);}
}
async function stopSession(message="Stopped · local resources released.",clear=true){
  const s=current;if(!s)return;current=undefined;cleaning=true;stopButton.disabled=true;
  if(s.raf!==undefined)cancelAnimationFrame(s.raf);
  if(s.frameCallback!==undefined)s.video?.cancelVideoFrameCallback(s.frameCallback);
  s.media?.getTracks().forEach(track=>track.stop());
  if(s.video){s.video.onended=null;s.video.onerror=null;s.video.pause();s.video.srcObject=null;s.video.removeAttribute("src");s.video.load();}
  if(s.url)URL.revokeObjectURL(s.url);
  s.renderer?.dispose();
  if(s.texture)s.texture.width=s.texture.height=0;
  if(s.capture)s.capture.width=s.capture.height=0;
  if(clear)clearStage();
  if(s.stream)s.released=await s.stream.stop();
  metricsFor(s,true);status.textContent=message;controls(false);cleaning=false;
}
function fail(s:Session,error:unknown){if(current!==s)return;s.error=String(error);void stopSession("Stopped · "+s.error);}
function submit(s:Session,rect:ReturnType<typeof containRect>){
  if(current!==s||!s.stream)return;
  // The worker applies its own 192px letterbox. Exclude existing display bars
  // so landscape camera footage is not effectively downsized twice.
  if(!s.rect){s.rect=rect;s.capture=new OffscreenCanvas(Math.max(1,Math.round(rect.width)),Math.max(1,Math.round(rect.height)));}
  else if(Math.abs(s.rect.width-rect.width)>0.01||Math.abs(s.rect.height-rect.height)>0.01)throw new Error("Media dimensions changed; restart the test.");
  const capture=s.capture!;
  const ctx=capture.getContext("2d")!;ctx.drawImage(source,rect.x,rect.y,rect.width,rect.height,0,0,capture.width,capture.height);
  s.stream.submit(s.sequence++,capture.transferToImageBitmap(),performance.now());
}
function beginWorker(s:Session){
  s.stream=createPoseStream((pose,latency)=>{
    if(current!==s)return;
    const now=performance.now(),captured=now-latency;s.poses++;s.firstResultAt??=now;
    record(s.latency,latency);record(s.inference,pose.inferenceMs);s.actual=pose.backend??"unknown";s.hardware=pose.hardware??"";s.fallback=pose.fallbackReason??"";
    if(latency<=maxPoseAgeMs)s.fresh++;
    s.lastPoseAt=s.kind==="photo"?now:captured;
    const rect=s.rect,cap=s.capture;
    if(!rect||!cap)return;
    const mapped=pose.landmarks;
    for(let i=0;i<17;i++){mapped[i*3]=mapped[i*3]!*(rect.width/cap.width)+rect.x;mapped[i*3+1]=mapped[i*3+1]!*(rect.height/cap.height)+rect.y;}
    s.pose=mapped;
    s.photoDone=s.kind==="photo";
    const valid=s.tracker.update(mapped,now,s.kind==="photo"?now:captured);if(valid){s.valid++;s.rigPose=smoothPose(s.rigPose,mapped);}else{s.rigPose=undefined;s.mesh=undefined;s.meshPose=undefined;}
    status.textContent=(s.fallback?"CPU fallback · ":"")+(s.kind==="photo"?(valid?"Photo analyzed · inspect alignment.":"Photo analyzed · torso uncertain; garment hidden."):(valid?"Tracking · front-facing torso":"Tracking · pose uncertain/stale; garment hidden."));
    if(s.kind==="photo"){s.lastAt=now;redraw(s,now);metricsFor(s);
      void s.stream?.stop().then(released=>{if(current===s){s.released=released;metricsFor(s,true);}});
    }
  },message=>fail(s,message),undefined,parsePoseBackend(s.requestedBackend));
}
function animation(s:Session,now:number){
  if(current!==s)return;
  try{s.display++;s.lastAt=now;redraw(s,now);
    if(now-s.lastUpdate>=250){s.lastUpdate=now;metricsFor(s);}
    s.raf=requestAnimationFrame(n=>animation(s,n));
  }catch(error){fail(s,error);}
}
function onVideoFrame(s:Session){
  if(current!==s||!s.video)return;
  try{
    const v=s.video;if(v.readyState>=2&&v.videoWidth>0&&v.videoHeight>0){const rect=drawSource(v,v.videoWidth,v.videoHeight);submit(s,rect);}
    s.frameCallback=v.requestVideoFrameCallback(()=>onVideoFrame(s));
  }catch(error){fail(s,error);}
}
async function begin(kind:Session["kind"]){
  if(current||cleaning)return;
  const file=person.files?.[0],garmentFile=garment.files?.[0];
  if(!garmentFile){status.textContent="Choose a garment image first.";return;}
  if(kind!=="camera"&&!file){status.textContent="Choose a person photo or video first.";return;}
  if(kind==="photo"&&(!file||!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>25*1024*1024)){status.textContent="Choose a PNG, JPEG, or WebP photo under 25 MB.";return;}
  if(kind==="video"&&(!file||!/^video\/(mp4|webm)$/.test(file.type)||file.size>100*1024*1024)){status.textContent="Choose an MP4 or WebM video under 100 MB.";return;}
  const s:Session={kind,tracker:createFitTracker(),startAt:0,lastAt:0,lastUpdate:0,lastPoseAt:-Infinity,sequence:0,poses:0,fresh:0,valid:0,display:0,articulated:0,renderedMeshes:0,latency:[],inference:[],actual:"",hardware:"",fallback:"",renderMode:"",error:"",photoDone:false,requestedBackend:backend.value};
  current=s;controls(true);clearStage();status.textContent="Preparing local tracking…";metricsFor(s);
  try{
    const texture=await loadTexture(garmentFile);
    if(current!==s){texture.width=texture.height=0;return;}
    s.texture=texture;s.profile=profileGarment(texture.getContext("2d")!.getImageData(0,0,texture.width,texture.height).data,texture.width,texture.height);s.renderer=makeGarmentRenderer(stage,overlay,texture,rendererChoice.value==="three",source);s.renderMode=s.renderer.mode;
    beginWorker(s);
    if(kind==="photo"){
      const image=await createImageBitmap(file!);
      try{if(current!==s)return;
        if(image.width*image.height>32_000_000)throw new Error("Person image is too large.");
        const rect=drawSource(image,image.width,image.height);s.startAt=s.lastAt=performance.now();submit(s,rect);
      }finally{image.close();}
      return;
    }
    const v=document.createElement("video");s.video=v;v.muted=true;v.playsInline=true;v.preload="auto";
    v.onended=()=>{if(current===s)finishLocalVideo(s);};
    v.onerror=()=>fail(s,"Unable to decode the selected video.");
    if(kind==="camera"){
      if(!navigator.mediaDevices?.getUserMedia)throw new Error("Camera is unsupported in this browser.");
      status.textContent="Waiting for your camera permission…";
      // Only the explicit Camera button calls this. No audio, recording, remote transfer or persistence.
      const media=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:480},frameRate:{ideal:30}},audio:false});
      if(current!==s){media.getTracks().forEach(track=>track.stop());return;}
      s.media=media;v.srcObject=media;
      for(const track of media.getTracks())track.addEventListener("ended",()=>{if(current===s)void stopSession("Camera disconnected · resources released.");},{once:true});
    }else{s.url=URL.createObjectURL(file!);v.src=s.url;}
    await v.play();if(current!==s)return;
    if(typeof v.requestVideoFrameCallback!=="function")throw new Error("Video frame callbacks are unsupported in this browser.");
    s.startAt=s.lastAt=performance.now();status.textContent=kind==="camera"?"Camera active · local tracking only.":"Playing local video · tracking.";
    s.frameCallback=v.requestVideoFrameCallback(()=>onVideoFrame(s));s.raf=requestAnimationFrame(n=>animation(s,n));
  }catch(error){fail(s,error);}
}
startButton.onclick=()=>void begin(person.files?.[0]?.type.startsWith("video/")?"video":"photo");
cameraButton.onclick=()=>void begin("camera");
stopButton.onclick=()=>void stopSession();
for(const el of [opacity,landmarksEnabled,fitWidth,fitLength,fitLift,preserveArms])el.oninput=()=>{if(current?.kind==="photo"&&current.photoDone)redraw(current);};
document.addEventListener("visibilitychange",()=>{if(document.hidden&&current)void stopSession("Paused for privacy · session released when tab hidden.");});
window.addEventListener("pagehide",()=>{if(current)void stopSession();});
