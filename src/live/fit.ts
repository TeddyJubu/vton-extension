import type { Landmarks } from "../replay/reference";

export const width = 320;
export const height = 640;
export const maxPoseAgeMs = 300;
export type Point = { x: number; y: number };

export function containRect(w: number, h: number, dw = width, dh = height) {
  if (![w,h,dw,dh].every(v => Number.isFinite(v) && v > 0)) throw new Error("Invalid media dimensions");
  const scale = Math.min(dw / w, dh / h);
  return { x: (dw - w * scale) / 2, y: (dh - h * scale) / 2, width: w * scale, height: h * scale };
}

/** Front-facing torso only. Reject uncertain, offscreen, crossed or near-profile poses. */
export function torsoQuad(pose: Landmarks, minScore = 0.35): Float32Array | undefined {
  if (pose.length !== 51) return;
  const get = (i: number): Point | undefined => {
    const [x,y,score] = pose.subarray(i * 3, i * 3 + 3);
    if (x === undefined || y === undefined || score === undefined || ![x,y,score].every(Number.isFinite) ||
      score < minScore || x < 0 || x > width || y < 0 || y > height) return;
    return { x,y };
  };
  const a=get(5), b=get(6), c=get(11), d=get(12);
  if (!a || !b || !c || !d) return;
  // Preserve the ordering of the anatomical sides, even for a mirrored subject.
  const left = a.x < b.x ? a : b, right = left === a ? b : a;
  const hl = left === a ? c : d, hr = left === a ? d : c;
  const sw = right.x-left.x, hw=hr.x-hl.x;
  const torsoH=(hl.y+hr.y-left.y-right.y)/2;
  if (sw < 18 || hw < 12 || torsoH < 28 || sw / torsoH < 0.18 || sw / torsoH > 1.9 ||
      hw / sw < 0.28 || hw / sw > 2.0 || Math.abs(right.y-left.y) > torsoH * .65 ||
      Math.abs(hr.y-hl.y) > torsoH * .65) return;
  // A coarse shirt texture spans the torso and sleeves, not a physical cloth simulation.
  const expand = (l:Point,r:Point,k:number):[Point,Point] => [
    {x:l.x-(r.x-l.x)*k, y:l.y-(r.y-l.y)*k},
    {x:r.x+(r.x-l.x)*k, y:r.y+(r.y-l.y)*k},
  ];
  const [tl,tr]=expand(left,right,.30);
  // Hip keypoints describe skeletal joints, not garment edges. Keep a regular
  // shirt hem near the shoulder width instead of tapering into the pelvis.
  const bottomExpansion=(Math.max(hw*1.44,sw*1.35)/hw-1)/2;
  const [bl,br]=expand(hl,hr,bottomExpansion);
  tl.y-=torsoH*.09; tr.y-=torsoH*.09; bl.y+=torsoH*.03; br.y+=torsoH*.03;
  // Reject a mesh that would fold over or extrapolate more than a modest margin.
  const polygon = [tl,tr,br,bl];
  const cross = (p:Point,q:Point,r:Point) => (q.x-p.x)*(r.y-q.y)-(q.y-p.y)*(r.x-q.x);
  if (polygon.some((p,i)=>cross(p,polygon[(i+1)%4]!,polygon[(i+2)%4]!)<=1) ||
      polygon.some(p=>p.x < -width*.15 || p.x > width*1.15 || p.y < -height*.15 || p.y > height*1.15)) return;
  return new Float32Array([tl.x,tl.y,tr.x,tr.y,bl.x,bl.y,br.x,br.y]);
}

export function createFitTracker(alpha=.55) {
  let value:Float32Array|undefined;
  let timestamp=-Infinity;
  return {
    update(pose:Landmarks, now:number, captureTime=now) {
      const next=torsoQuad(pose);
      // Do not hold a jacket over a person when confidence drops or a very stale pose returns.
      if(!next || now-captureTime > maxPoseAgeMs) { value=undefined; timestamp=-Infinity; return false; }
      if(!value || captureTime-timestamp>maxPoseAgeMs) value=next;
      else for(let i=0;i<8;i++) value[i]=value[i]!+alpha*(next[i]!-value[i]!);
      timestamp=captureTime; return true;
    },
    get(now:number, still=false) { return value && (still || now-timestamp<=maxPoseAgeMs) ? value : undefined; },
    clear() { value=undefined; timestamp=-Infinity; },
  };
}

/** Remove only near-white background connected to the image boundary. Interior highlights survive. */
export function removeEdgeWhite(data: Uint8ClampedArray,w:number,h:number) {
  if(data.length!==w*h*4 || w<=0 || h<=0) throw new Error("Invalid garment pixels");
  const seen=new Uint8Array(w*h), queue=new Int32Array(w*h);
  let start=0,end=0,removed=0;
  const push=(i:number)=>{
    if(seen[i])return;seen[i]=1;
    const j=i*4,r=data[j]!,g=data[j+1]!,b=data[j+2]!,a=data[j+3]!;
    if(a<16 || (Math.min(r,g,b)>=235 && Math.max(r,g,b)-Math.min(r,g,b)<=20))queue[end++]=i;
  };
  for(let x=0;x<w;x++){push(x);push((h-1)*w+x);}
  for(let y=0;y<h;y++){push(y*w);push(y*w+w-1);}
  while(start<end){const i=queue[start++]!,x=i%w,y=Math.floor(i/w); if(data[i*4+3])removed++;data[i*4+3]=0;
    if(x>0)push(i-1);if(x<w-1)push(i+1);if(y>0)push(i-w);if(y<h-1)push(i+w);
  }
  return removed;
}

export function percentile(values:number[],p:number) {
  if(!values.length)return null;
  const sorted=[...values].sort((a,b)=>a-b);
  return sorted[Math.min(sorted.length-1,Math.max(0,Math.ceil(p*sorted.length)-1))]!;
}
