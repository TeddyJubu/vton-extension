import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const [video,garment,out,runsRaw="3"]=process.argv.slice(2);
const runs=Number(runsRaw);assert.ok(video&&garment&&out&&Number.isInteger(runs)&&runs>=1&&runs<=10,"video garment report [runs]");
const dir=resolve(".output/chrome-mv3-replay"), results=[];
for(let run=0;run<runs;run++){
  for(const backend of run%2?["webgpu","cpu"]:["cpu","webgpu"]){
    const ctx=await chromium.launchPersistentContext("",{headless:true,channel:"chromium",viewport:{width:1000,height:900},args:[`--disable-extensions-except=${dir}`,`--load-extension=${dir}`]});
    try{
      const network=[];await ctx.route(/^https?:\/\//,r=>{network.push(r.request().url());return r.abort();});
      const worker=ctx.serviceWorkers()[0]??await ctx.waitForEvent("serviceworker");const page=await ctx.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
      await page.goto(new URL("/live-lab.html",worker.url()).href);
      await page.locator("#person").setInputFiles(video);await page.locator("#garment").setInputFiles(garment);
      await page.locator("#backend").selectOption(backend);await page.locator("#renderer").selectOption("three");
      await page.locator("#start").click();await page.waitForFunction(()=>document.querySelector("#status").textContent.startsWith("Video finished"),undefined,{timeout:30000});
      const data=JSON.parse(await page.locator("#metrics").textContent());assert.equal(data.actualBackend,backend);
      assert.equal(data.error,null);assert.equal(data.released.tensors,0);assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
      results.push({run,backend,...data});console.log(JSON.stringify(results.at(-1)));
    }finally{await ctx.close();}
  }
}
await writeFile(out,JSON.stringify({description:"Synthetic transformed human image video; no real-motion or physical fit ground truth; all HTTP blocked; same renderer, resolution and clip; alternating fresh profiles",results},null,2));
