import assert from "node:assert/strict";
import test from "node:test";
import { buildShirtMesh,forearmCapsules,profileGarment,smoothPose,triangles,unfolded,uvs } from "../src/live/mesh.ts";
function pose(raised=false,mirror=false){
 const p=new Float32Array(51);
 const pts=[[5,211,183],[6,109,183],[11,194,321],[12,126,321],[7,230,raised?178:251],[8,90,251],[9,247,raised?120:316],[10,82,318]];
 for(const [i,x,y] of pts){p[i*3]=mirror?320-x:x;p[i*3+1]=y;p[i*3+2]=.95;}return p;
}
const profile={left:.24,right:.76,leftCuff:{x:.10,y:.38},rightCuff:{x:.90,y:.38},aspect:1.02};
test("shirt mesh follows raised elbow while torso center is stable and no triangles fold",()=>{
 const down=buildShirtMesh(pose(false),profile),raised=buildShirtMesh(pose(true),profile);
 assert.ok(down&&raised);assert.ok(unfolded(down.points)&&unfolded(raised.points));assert.equal(triangles.length/3,288);
 assert.ok(down.articulation>0&&raised.articulation>0);
 let rightWingMotion=0,torsoMotion=0;
 for(let i=0;i<uvs.length;i+=2){
   const movement=Math.hypot(down.points[i]-raised.points[i],down.points[i+1]-raised.points[i+1]);
   if(uvs[i]>.8&&uvs[i+1]>.25&&uvs[i+1]<.5)rightWingMotion=Math.max(rightWingMotion,movement);
   if(uvs[i]>.38&&uvs[i]<.62)torsoMotion=Math.max(torsoMotion,movement);
 }
 assert.ok(rightWingMotion>8,`wing motion=${rightWingMotion}`);assert.ok(torsoMotion<1,`torso motion=${torsoMotion}`);
});
test("mirrored, invalid, profile and uncertain geometry",()=>{
 assert.ok(buildShirtMesh(pose(false,true),profile));
 const bad=pose();bad[5*3+2]=.01;assert.equal(buildShirtMesh(bad,profile),undefined);
 const crossed=pose();crossed[11*3]=50;assert.equal(buildShirtMesh(crossed,profile),undefined);
 const profilePose=pose();profilePose[5*3]=160;profilePose[6*3]=155;assert.equal(buildShirtMesh(profilePose,profile),undefined);
});
test("adjustable width, length and lift are bounded and change the mesh shape",()=>{
 const base=buildShirtMesh(pose(),profile),wide=buildShirtMesh(pose(),profile,{widthScale:1.2,lengthScale:1.05,lift:.05});
 assert.ok(base&&wide);assert.ok(unfolded(wide.points));assert.notDeepEqual(base.points,wide.points);
 const bounded=buildShirtMesh(pose(),profile,{widthScale:5,lengthScale:5,lift:-5});assert.ok(bounded);assert.ok(unfolded(bounded.points));
});
test("profile extraction uses the lower opaque body, not sleeve extent; no divisions by zero",()=>{
 const w=100,h=100,data=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if((x>=24&&x<=75)||(y>=16&&y<=45&&x>=3&&x<=96))data[(y*w+x)*4+3]=255;
 const found=profileGarment(data,w,h);assert.ok(Math.abs(found.left-.24)<.03);assert.ok(Math.abs(found.right-.75)<.03);
 assert.ok(found.leftCuff.x<found.left&&found.rightCuff.x>found.right);
});
test("forearm geometry and smoothing: only confident joints, no body depth claims",()=>{
 const p=pose(),q=pose(true);assert.equal(forearmCapsules(p).length,2);
 q[9*3+2]=.1;assert.equal(forearmCapsules(q).length,1);
 const smoothed=smoothPose(p,q,.5);assert.equal(smoothed[7*3+1],(p[7*3+1]+q[7*3+1])/2);
 assert.equal(smoothed[9*3+2],q[9*3+2]);
});
