import assert from "node:assert/strict";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { mkdir,writeFile } from "node:fs/promises";
const [before,after,model,garment,out]=process.argv.slice(2);
assert.ok(before&&after&&model&&garment&&out,"old-build new-build model garment output-directory");
await mkdir(out,{recursive:true});
const reports=[];
for(const [label,dir] of [["before",before],["after",after]]){
  const ctx=await chromium.launchPersistentContext("",{channel:"chromium",headless:true,viewport:{width:1000,height:900},args:[`--disable-extensions-except=${resolve(dir)}`,`--load-extension=${resolve(dir)}`]});
  try{
    const network=[];await ctx.route(/^https?:\/\//,r=>{network.push(r.request().url());return r.abort();});
    const sw=ctx.serviceWorkers()[0]??await ctx.waitForEvent("serviceworker");const page=await ctx.newPage();
    const errors=[];page.on("pageerror",e=>errors.push(e.message));const consoleErrors=[];page.on("console",m=>{if(m.type()==="error")consoleErrors.push(m.text());});
    await page.goto(new URL("/live-lab.html",sw.url()).href);
    await page.locator("#person").setInputFiles(model);await page.locator("#garment").setInputFiles(garment);
    await page.locator("#backend").selectOption("webgpu");await page.locator("#renderer").selectOption("three");
    await page.locator("#show-landmarks").uncheck();
    await page.locator("#start").click();
    await page.waitForFunction(()=>{try{return JSON.parse(document.querySelector("#metrics").textContent).complete===true;}catch{return false;}},undefined,{timeout:30000});
    const stats=JSON.parse(await page.locator("#metrics").textContent());assert.equal(stats.error,null);assert.equal(stats.validTorsoPoses,1);assert.equal(stats.actualBackend,"webgpu");
    const opacity=page.locator("#opacity");
    await opacity.fill("0");
    await page.locator("#stage").screenshot({path:resolve(out,label+"-source.png")});
    await opacity.fill("100");
    await page.locator("#stage").screenshot({path:resolve(out,label+"-fit.png")});
    assert.deepEqual(network,[]);assert.deepEqual(errors,[]);assert.deepEqual(consoleErrors,[]);
    reports.push({label,stats});
  }finally{await ctx.close();}
}
await writeFile(resolve(out,"reports.json"),JSON.stringify(reports,null,2));console.log(JSON.stringify(reports));
