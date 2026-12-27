import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicMaterial, OrthographicCamera, Scene, SRGBColorSpace, WebGLRenderer } from "three";
import { width,height } from "./fit";

type Quad=Float32Array;
export interface GarmentRenderer {
  draw(quad:Quad|undefined,opacity:number):void;
  dispose():void;
  readonly mode:string;
}

/** Draw the same two affine triangles when WebGL2 is unavailable or lost. */
function triangle(ctx:CanvasRenderingContext2D,source:HTMLCanvasElement,quad:Quad,ids:[number,number,number]) {
  const src=[[0,0],[source.width,0],[0,source.height],[source.width,source.height]];
  const [i,j,k]=ids, [u0,v0]=src[i]!,[u1,v1]=src[j]!,[u2,v2]=src[k]!;
  const x0=quad[i*2]!,y0=quad[i*2+1]!,x1=quad[j*2]!,y1=quad[j*2+1]!,x2=quad[k*2]!,y2=quad[k*2+1]!;
  const det=(u1!-u0!)*(v2!-v0!)-(u2!-u0!)*(v1!-v0!);
  if(!det)return;
  const a=((x1-x0)*(v2!-v0!)-(x2-x0)*(v1!-v0!))/det;
  const b=((y1-y0)*(v2!-v0!)-(y2-y0)*(v1!-v0!))/det;
  const c=((u1!-u0!)*(x2-x0)-(u2!-u0!)*(x1-x0))/det;
  const d=((u1!-u0!)*(y2-y0)-(u2!-u0!)*(y1-y0))/det;
  ctx.save();ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.lineTo(x2,y2);ctx.closePath();ctx.clip();
  ctx.transform(a,b,c,d,x0-a*u0!-c*v0!,y0-b*u0!-d*v0!);ctx.drawImage(source,0,0);ctx.restore();
}
export function makeCanvasGarment(canvas:HTMLCanvasElement,texture:HTMLCanvasElement):GarmentRenderer {
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Canvas overlay unavailable");
  return {mode:"Canvas 2D",draw(quad,opacity){ctx.clearRect(0,0,width,height);if(!quad)return;
    ctx.save();ctx.globalAlpha=opacity;triangle(ctx,texture,quad,[0,2,1]);triangle(ctx,texture,quad,[2,3,1]);ctx.restore();},
    dispose(){ctx.clearRect(0,0,width,height);}};
}
export function makeGarmentRenderer(stage:HTMLElement,canvas:HTMLCanvasElement,texture:HTMLCanvasElement,preferGpu:boolean):GarmentRenderer {
  const fallback=makeCanvasGarment(canvas,texture);
  if(!preferGpu)return fallback;
  const gpuCanvas=document.createElement("canvas");gpuCanvas.className="garment-layer";gpuCanvas.setAttribute("aria-hidden","true");
  const context=gpuCanvas.getContext("webgl2",{alpha:true,antialias:false});
  if(!context)return fallback;
  let renderer:WebGLRenderer;
  try{renderer=new WebGLRenderer({canvas:gpuCanvas,context,alpha:true});}catch{context.getExtension("WEBGL_lose_context")?.loseContext();return fallback;}
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));renderer.setSize(width,height,false);renderer.setClearColor(0,0);
  const scene=new Scene(),camera=new OrthographicCamera(0,width,height,0,.1,10);camera.position.z=2;
  const geometry=new BufferGeometry(), positions=new Float32Array(12);
  const position=new BufferAttribute(positions,3).setUsage(DynamicDrawUsage);
  geometry.setAttribute("position",position);geometry.setAttribute("uv",new BufferAttribute(new Float32Array([0,1,1,1,0,0,1,0]),2));geometry.setIndex([0,2,1,2,3,1]);
  const map=new CanvasTexture(texture);map.colorSpace=SRGBColorSpace;
  const material=new MeshBasicMaterial({map,transparent:true,depthWrite:false,side:DoubleSide});
  const mesh=new Mesh(geometry,material);mesh.frustumCulled=false;scene.add(mesh);
  let lost=false,disposed=false;
  const lose=(e:Event)=>{e.preventDefault();lost=true;gpuCanvas.hidden=true;canvas.hidden=false;};
  const restore=()=>{lost=false;map.needsUpdate=true;gpuCanvas.hidden=false;canvas.hidden=true;};
  gpuCanvas.addEventListener("webglcontextlost",lose);gpuCanvas.addEventListener("webglcontextrestored",restore);
  stage.insertBefore(gpuCanvas,stage.querySelector("#landmarks"));canvas.hidden=true;
  return {
    get mode(){return lost||context.isContextLost()?"Canvas 2D (fallback)":"Three.js WebGL2";},
    draw(quad,opacity){if(disposed)return;if(lost||context.isContextLost()){gpuCanvas.hidden=true;canvas.hidden=false;fallback.draw(quad,opacity);return;}
      mesh.visible=!!quad;material.opacity=opacity;
      if(quad){for(let i=0;i<4;i++){positions[i*3]=quad[i*2]!;positions[i*3+1]=height-quad[i*2+1]!;}position.needsUpdate=true;}
      renderer.render(scene,camera);
    },
    dispose(){if(disposed)return;disposed=true;gpuCanvas.removeEventListener("webglcontextlost",lose);gpuCanvas.removeEventListener("webglcontextrestored",restore);
      geometry.dispose();map.dispose();material.dispose();renderer.dispose();renderer.forceContextLoss();gpuCanvas.remove();canvas.hidden=false;fallback.dispose();}
  };
}
