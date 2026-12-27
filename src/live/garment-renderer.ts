import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicMaterial, OrthographicCamera, Scene, SRGBColorSpace, WebGLRenderer } from "three";
import { width,height } from "./fit";
import { triangles,uvs } from "./mesh";

export interface GarmentRenderer {
  draw(points:Float32Array|undefined,opacity:number):void;
  dispose():void;
  readonly mode:string;
}
function triangle(ctx:CanvasRenderingContext2D,source:HTMLCanvasElement,points:Float32Array,i:number,j:number,k:number){
  const u0=uvs[i*2]!*source.width,v0=uvs[i*2+1]!*source.height,u1=uvs[j*2]!*source.width,v1=uvs[j*2+1]!*source.height,u2=uvs[k*2]!*source.width,v2=uvs[k*2+1]!*source.height;
  const x0=points[i*2]!,y0=points[i*2+1]!,x1=points[j*2]!,y1=points[j*2+1]!,x2=points[k*2]!,y2=points[k*2+1]!;
  const det=(u1-u0)*(v2-v0)-(u2-u0)*(v1-v0);if(!det)return;
  const a=((x1-x0)*(v2-v0)-(x2-x0)*(v1-v0))/det,b=((y1-y0)*(v2-v0)-(y2-y0)*(v1-v0))/det;
  const c=((u1-u0)*(x2-x0)-(u2-u0)*(x1-x0))/det,d=((u1-u0)*(y2-y0)-(u2-u0)*(y1-y0))/det;
  ctx.save();ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.lineTo(x2,y2);ctx.closePath();ctx.clip();
  ctx.transform(a,b,c,d,x0-a*u0-c*v0,y0-b*u0-d*v0);ctx.drawImage(source,0,0);ctx.restore();
}
export function makeCanvasGarment(canvas:HTMLCanvasElement,texture:HTMLCanvasElement):GarmentRenderer{
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Canvas overlay unavailable");
  let last:Float32Array|undefined,alpha=-1;
  return{mode:"Canvas 2D",draw(points,opacity){
    if(points===last&&alpha===opacity)return;last=points;alpha=opacity;
    ctx.clearRect(0,0,width,height);if(!points)return;
    ctx.save();ctx.globalAlpha=opacity;
    for(let i=0;i<triangles.length;i+=3)triangle(ctx,texture,points,triangles[i]!,triangles[i+1]!,triangles[i+2]!);
    ctx.restore();
  },dispose(){last=undefined;ctx.clearRect(0,0,width,height);}};
}
export function makeGarmentRenderer(stage:HTMLElement,canvas:HTMLCanvasElement,texture:HTMLCanvasElement,preferGpu:boolean,body:HTMLCanvasElement):GarmentRenderer{
  const fallback=makeCanvasGarment(canvas,texture);if(!preferGpu)return fallback;
  const gpuCanvas=document.createElement("canvas");gpuCanvas.className="garment-layer";gpuCanvas.setAttribute("aria-hidden","true");
  const context=gpuCanvas.getContext("webgl2",{alpha:true,antialias:true});
  if(!context)return fallback;
  let renderer:WebGLRenderer;
  try{renderer=new WebGLRenderer({canvas:gpuCanvas,context,alpha:true,antialias:true});}catch{context.getExtension("WEBGL_lose_context")?.loseContext();return fallback;}
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));renderer.setSize(width,height,false);renderer.setClearColor(0,0);
  const scene=new Scene(),camera=new OrthographicCamera(0,width,height,0,.1,10);camera.position.z=2;
  const geometry=new BufferGeometry(),positions=new Float32Array(uvs.length/2*3),texcoords=uvs.slice();
  for(let i=1;i<texcoords.length;i+=2)texcoords[i]=1-texcoords[i]!;
  const position=new BufferAttribute(positions,3).setUsage(DynamicDrawUsage);
  geometry.setAttribute("position",position);geometry.setAttribute("uv",new BufferAttribute(texcoords,2));geometry.setIndex(triangles);
  const map=new CanvasTexture(texture);map.colorSpace=SRGBColorSpace;
  const bodyMap=new CanvasTexture(body);bodyMap.colorSpace=SRGBColorSpace;
  const material=new MeshBasicMaterial({map,transparent:true,depthWrite:false,side:DoubleSide});
  // A conservative local illumination hint from neutral underlying fabric.
  // Never transfer the source person's garment color into the product texture.
  material.onBeforeCompile=shader=>{
    shader.uniforms.bodyMap={value:bodyMap};
    shader.vertexShader="varying vec2 vBodyUv;\n"+shader.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nvBodyUv=vec2(position.x/320.0,position.y/640.0);");
    shader.fragmentShader="varying vec2 vBodyUv;\nuniform sampler2D bodyMap;\n"+shader.fragmentShader.replace("#include <map_fragment>","#include <map_fragment>\nvec3 localBody=texture2D(bodyMap,clamp(vBodyUv,0.0,1.0)).rgb;\nfloat spread=max(max(localBody.r,localBody.g),localBody.b)-min(min(localBody.r,localBody.g),localBody.b);\nfloat lum=dot(localBody,vec3(0.2126,0.7152,0.0722));\nfloat neutral=1.0-smoothstep(0.055,0.22,spread);\nfloat shade=clamp(0.78+lum*0.62,0.82,1.12);\ndiffuseColor.rgb*=mix(1.0,shade,neutral*0.48);");
  };
  const mesh=new Mesh(geometry,material);mesh.frustumCulled=false;scene.add(mesh);
  let lost=false,disposed=false,last:Float32Array|undefined;
  const lose=(e:Event)=>{e.preventDefault();lost=true;gpuCanvas.hidden=true;canvas.hidden=false;};
  const restore=()=>{lost=false;map.needsUpdate=true;bodyMap.needsUpdate=true;last=undefined;gpuCanvas.hidden=false;canvas.hidden=true;};
  gpuCanvas.addEventListener("webglcontextlost",lose);gpuCanvas.addEventListener("webglcontextrestored",restore);
  stage.insertBefore(gpuCanvas,stage.querySelector("#landmarks"));canvas.hidden=true;
  return{
    get mode(){return lost||context.isContextLost()?"Canvas 2D (fallback)":"Three.js WebGL2";},
    draw(points,opacity){if(disposed)return;if(lost||context.isContextLost()){gpuCanvas.hidden=true;canvas.hidden=false;fallback.draw(points,opacity);return;}
      mesh.visible=!!points;material.opacity=opacity;bodyMap.needsUpdate=true;
      if(points&&points!==last){for(let i=0;i<points.length/2;i++){positions[i*3]=points[i*2]!;positions[i*3+1]=height-points[i*2+1]!;}position.needsUpdate=true;last=points;}
      renderer.render(scene,camera);
    },
    dispose(){if(disposed)return;disposed=true;gpuCanvas.removeEventListener("webglcontextlost",lose);gpuCanvas.removeEventListener("webglcontextrestored",restore);
      geometry.dispose();map.dispose();bodyMap.dispose();material.dispose();renderer.dispose();renderer.forceContextLoss();gpuCanvas.remove();canvas.hidden=false;fallback.dispose();}
  };
}
