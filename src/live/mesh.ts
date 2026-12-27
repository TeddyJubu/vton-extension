import type { Landmarks } from "../replay/reference";
import { width,height,torsoQuad,percentile } from "./fit.ts";

type P={x:number;y:number};
const add=(a:P,b:P):P=>({x:a.x+b.x,y:a.y+b.y});
const sub=(a:P,b:P):P=>({x:a.x-b.x,y:a.y-b.y});
const mul=(a:P,k:number):P=>({x:a.x*k,y:a.y*k});
const mix=(a:P,b:P,k:number):P=>add(mul(a,1-k),mul(b,k));
const len=(a:P)=>Math.hypot(a.x,a.y);
const unit=(a:P):P=>mul(a,1/Math.max(1e-6,len(a)));
const dot=(a:P,b:P)=>a.x*b.x+a.y*b.y;
const perp=(a:P):P=>({x:-a.y,y:a.x});
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
const smooth=(v:number)=>{const t=clamp(v,0,1);return t*t*(3-2*t);};
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
export const GRID_X=12,GRID_Y=12;
export const uvs=new Float32Array((GRID_X+1)*(GRID_Y+1)*2);
export const triangles:number[]=[];
for(let y=0;y<=GRID_Y;y++)for(let x=0;x<=GRID_X;x++){
  const n=y*(GRID_X+1)+x;uvs[n*2]=x/GRID_X;uvs[n*2+1]=y/GRID_Y;
  if(x<GRID_X&&y<GRID_Y){const right=n+1,below=n+GRID_X+1;triangles.push(n,below,right,below,below+1,right);}
}
export type GarmentProfile={left:number;right:number;leftCuff:P;rightCuff:P;aspect:number};
export type FitControls={widthScale:number;lengthScale:number;lift:number};
export const defaultFit:FitControls={widthScale:.95,lengthScale:1,lift:0};

/** Estimate the hem width and sleeve silhouette from an already-cut-out front view. */
export function profileGarment(pixels:Uint8ClampedArray,w:number,h:number):GarmentProfile{
  if(w<=0||h<=0||pixels.length!==w*h*4)throw new Error("Invalid garment profile");
  const lefts:number[]=[],rights:number[]=[];
  for(let y=Math.round(h*.68);y<Math.floor(h*.93);y+=Math.max(1,Math.floor(h/30))){
    let l=w,r=-1;for(let x=0;x<w;x++)if(pixels[(y*w+x)*4+3]!>100){l=Math.min(l,x);r=Math.max(r,x);}
    if(r>l){lefts.push(l/w);rights.push(r/w);}
  }
  let left=percentile(lefts,.5)??.23,right=percentile(rights,.5)??.77;
  if(right-left<.28||right-left>.85){left=.23;right=.77;}
  // Sleeve extrema are inferred from the opaque wing, not the transparent bounding box.
  const cuff=(side:-1|1):P=>{
    let sx=0,sy=0,n=0;
    const seam=side<0?left:right;
    for(let y=Math.floor(h*.12);y<Math.ceil(h*.7);y++)for(let x=0;x<w;x++){
      const u=x/w,v=y/h,dist=(u-seam)*side;
      if(dist<.07||pixels[(y*w+x)*4+3]!<100)continue;
      const weight=dist*dist;sx+=u*weight;sy+=v*weight;n+=weight;
    }
    return n>0?{x:sx/n,y:sy/n}:{x:side<0?Math.max(.05,left-.14):Math.min(.95,right+.14),y:.39};
  };
  return{left,right,leftCuff:cuff(-1),rightCuff:cuff(1),aspect:w/h};
}

function joint(p:Landmarks,i:number,min=.35):P|undefined{
  const x=p[i*3]!,y=p[i*3+1]!,s=p[i*3+2]!;
  return [x,y,s].every(Number.isFinite)&&s>=min&&x>=0&&y>=0&&x<=width&&y<=height?{x,y}:undefined;
}
function row(v:number,values:number[]){
  const knots=[0,.17,.45,.72,1];
  for(let i=1;i<knots.length;i++)if(v<=knots[i]!)return lerp(values[i-1]!,values[i]!, (v-knots[i-1]!)/(knots[i]!-knots[i-1]!));
  return values.at(-1)!;
}
/** Reject folds. For a side-on or crossed torso the caller hides the overlay. */
export function unfolded(vertices:Float32Array){
  for(let k=0;k<triangles.length;k+=3){
    const a=triangles[k]!*2,b=triangles[k+1]!*2,c=triangles[k+2]!*2;
    const z=(vertices[b]!-vertices[a]!)*(vertices[c+1]!-vertices[a+1]!)-(vertices[b+1]!-vertices[a+1]!)*(vertices[c]!-vertices[a]!);
    if(!Number.isFinite(z)||z>=-.025)return false;
  }return true;
}
export function buildShirtMesh(pose:Landmarks,profile:GarmentProfile,controls:FitControls=defaultFit){
  if(!torsoQuad(pose))return;
  const a=joint(pose,5)!,b=joint(pose,6)!,c=joint(pose,11)!,d=joint(pose,12)!;
  const anatomicalLeft=a.x<b.x?5:6,ls=anatomicalLeft===5?a:b,rs=anatomicalLeft===5?b:a;
  const lh=anatomicalLeft===5?c:d,rh=anatomicalLeft===5?d:c;
  const shoulder=mix(ls,rs,.5),hip=mix(lh,rh,.5),delta=sub(hip,shoulder),th=len(delta),sw=len(sub(rs,ls)),hw=len(sub(rh,lh));
  if(th<28||sw<18)return;
  const lateral=unit(sub(rs,ls)),hipLateral=unit(sub(rh,lh));
  const axis=unit(delta),bodySpan=profile.right-profile.left,bodyCenter=(profile.right+profile.left)/2;
  const safeW=clamp(controls.widthScale,.8,1.35),safeL=clamp(controls.lengthScale,.8,1.3),lift=clamp(controls.lift,-.25,.25);
  const base=(u:number,v:number):P=>{
    const t=row(v,[-.19,-.035,.35,.68,.055+1]);
    const center=add(shoulder,mul(delta,t*safeL+lift));
    const cross=unit(mix(lateral,hipLateral,clamp(t,0,1)));
    const hem=Math.max(sw*.99,hw*1.52);
    const garmentWidth=row(v,[sw*.84,sw*1.16,sw*1.10,sw*1.04,hem])*safeW;
    return add(center,mul(cross,(u-bodyCenter)/bodySpan*garmentWidth));
  };
  const sleeve=(side:-1|1)=>{
    const seam=side<0?profile.left:profile.right;
    const pivotUV={x:seam,y:.17},cuff=side<0?profile.leftCuff:profile.rightCuff;
    const sourceAxis=unit({x:(cuff.x-pivotUV.x)*profile.aspect,y:cuff.y-pivotUV.y});
    const sourceLength=Math.max(.08,len({x:(cuff.x-pivotUV.x)*profile.aspect,y:cuff.y-pivotUV.y}));
    const s=side<0?ls:rs,elbow=joint(pose,side<0?(anatomicalLeft===5?7:8):(anatomicalLeft===5?8:7),.3);
    // Near profile/crossed arm is uncertain; neutral short-sleeve direction is safer.
    let dir=elbow?unit(sub(elbow,s)):unit(add(axis,mul(lateral,side*.22)));
    if(dot(dir,mul(lateral,side))<-.5)dir=unit(add(axis,mul(lateral,side*.15)));
    const targetLength=clamp(elbow?len(sub(elbow,s))*.47:th*.28,sw*.27,th*.46)*safeL;
    const pivot=base(seam,.17),scale=targetLength/sourceLength;
    return{seam,pivotUV,sourceAxis,dir,pivot,scale,side};
  };
  const wings=[sleeve(-1),sleeve(1)] as const;
  // Blend a shoulder-to-cuff rig into the trunk. Limit articulation on extreme
  // poses if a mesh cell would turn inside out.
  for(const strength of [1,.65,.35,0]){
    const points=new Float32Array(uvs.length);
    for(let i=0;i<uvs.length;i+=2){
      const u=uvs[i]!,v=uvs[i+1]!;
      let p=base(u,v);
      const wing=u<bodyCenter?wings[0]:wings[1];
      const distance=(u-wing.seam)*wing.side;
      const weight=smooth(distance/.17)*(1-smooth((v-.50)/.19))*strength;
      if(weight>0){
        const source={x:(u-wing.pivotUV.x)*profile.aspect,y:v-wing.pivotUV.y};
        const along=dot(source,wing.sourceAxis),across=dot(source,perp(wing.sourceAxis));
        // Preserve some cuff width rather than collapsing sleeves when arms hang down.
        const moved=add(wing.pivot,add(mul(wing.dir,along*wing.scale),mul(perp(wing.dir),across*wing.scale*.99)));
        p=mix(p,moved,weight);
      }
      points[i]=p.x;points[i+1]=p.y;
    }
    if(unfolded(points))return{points,articulation:strength};
  }
}
export function smoothPose(previous:Landmarks|undefined,next:Landmarks,alpha=.65):Landmarks{
  if(!previous)return next.slice();
  const p=next.slice();
  for(let i=0;i<51;i+=3){
    if(previous[i+2]!>=.3&&next[i+2]!>=.3){
      p[i]=lerp(previous[i]!,next[i]!,alpha);p[i+1]=lerp(previous[i+1]!,next[i+1]!,alpha);
    }
  }return p;
}
/** Approximate foreground forearm capsules. These are geometry hints, never depth/skin inference. */
export function forearmCapsules(pose:Landmarks){
  const a=joint(pose,5),b=joint(pose,6);if(!a||!b)return[];
  const r=clamp(len(sub(a,b))*.091,4,15);
  const out:Array<{from:P;to:P;radius:number}>=[];
  for(const [elbow,wrist] of [[7,9],[8,10]]){
    const e=joint(pose,elbow!,.4),w=joint(pose,wrist!,.4);if(!e||!w||len(sub(e,w))<10)continue;
    out.push({from:mix(e,w,.12),to:w,radius:r});
  }return out;
}
