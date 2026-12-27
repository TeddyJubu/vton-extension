import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { createAlignment } from "../src/replay/reference.ts";
import { createAdaptiveDpr } from "../src/replay/adaptive-dpr.ts";
import { createPoseStream } from "../src/replay/pose-stream.ts";
import { letterbox, mapLandmarks, parsePoseBackend } from "../src/replay/pose-protocol.ts";

const production = resolve(".output/chrome-mv3");
const replay = resolve(".output/chrome-mv3-replay");

test("replay is excluded from the default build and leaves the MV3 manifest identical", async () => {
  const files = await readdir(production, { recursive: true });
  assert.ok(!files.some((name) => /offline-replay|pose-stream|three|\.wasm$/.test(name)));
  const manifest = (dir) => readFile(resolve(dir, "manifest.json"), "utf8").then(JSON.parse);
  assert.deepEqual(await manifest(production), await manifest(replay));
  assert.ok((await readdir(replay)).includes("offline-replay.html"));
});

test("reference initializes, smooths, and holds through invalid or low-confidence measurements", () => {
  const alignment = createAlignment(0.5);
  const pose = new Float32Array(51);
  assert.equal(alignment.update(pose), false);
  pose.fill(1);
  assert.equal(alignment.update(pose), true);
  pose.fill(3);
  assert.equal(alignment.update(pose), true);
  assert.deepEqual([...alignment.vertices], Array(8).fill(2));
  pose[6 * 3 + 2] = NaN;
  assert.equal(alignment.update(pose), true);
  assert.deepEqual([...alignment.vertices], Array(8).fill(2));
  assert.equal(alignment.update(new Float32Array(0)), true);
  assert.deepEqual([...alignment.vertices], Array(8).fill(2));
});

async function openReplay(t, args = [], init) {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true,
    args: [`--disable-extensions-except=${replay}`, `--load-extension=${replay}`, ...args],
  });
  t.after(() => context.close());
  const requests = [];
  await context.route(/^https?:\/\//, (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const page = await context.newPage();
  if (init) await page.addInitScript(init);
  const loaded = [];
  page.on("request", (request) => loaded.push(request.url()));
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(new URL("/offline-replay.html", worker.url()).href);
  return { page, requests, errors, loaded };
}

test("reference replay is user-started, finite, and restartable offline", async (t) => {
  const { page, requests, errors } = await openReplay(t);
  const start = page.getByRole("button", { name: "Start replay" });
  const stop = page.getByRole("button", { name: "Stop" });
  assert.ok(await stop.isDisabled());
  await start.click();
  await stop.click();
  await page.getByText("Replay stopped.", { exact: true }).waitFor();
  await start.click();
  await page.getByText("Completed 120 frames.", { exact: true }).waitFor();
  assert.ok(await stop.isDisabled());
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("MoveNet y/x/score is mapped to source x/y/score through two letterbox orientations", () => {
  for (const [width, height] of [[320, 640], [640, 320], [192, 192]]) {
    const { x, y, scale } = letterbox(width, height);
    const raw = new Float32Array(51);
    for (let i = 0; i < 17; i++) {
      raw[i * 3] = (y + i * scale) / 192;
      raw[i * 3 + 1] = (x + (width - i) * scale) / 192;
      raw[i * 3 + 2] = i / 16;
    }
    const mapped = mapLandmarks(raw, width, height);
    for (let i = 0; i < 17; i++) {
      assert.ok(Math.abs(mapped[i * 3] - (width - i)) < 0.0001);
      assert.ok(Math.abs(mapped[i * 3 + 1] - i) < 0.0001);
      assert.equal(mapped[i * 3 + 2], i / 16);
    }
  }
  assert.throws(() => mapLandmarks(new Float32Array(49), 320, 640), /output length/);
});

test("stream keeps one active frame and one newest pending frame, ignores stale replies and releases ownership", async () => {
  const sent = [];
  const applied = [];
  const closed = [];
  let terminated = 0;
  const worker = { postMessage: (message) => sent.push(message), terminate: () => { terminated++; } };
  const stream = createPoseStream(({ sequence }) => applied.push(sequence), assert.fail, worker);
  const frame = (sequence) => ({ close: () => closed.push(sequence) });
  const reply = (data) => worker.onmessage({ data });
  stream.submit(0, frame(0));
  for (let i = 1; i <= 50; i++) stream.submit(i, frame(i));
  assert.deepEqual(sent.map((value) => value.sequence), [0]);
  assert.deepEqual(closed, Array.from({ length: 49 }, (_, i) => i + 1));
  reply({ type: "pose", sequence: 50 });
  assert.deepEqual(applied, []);
  reply({ type: "pose", sequence: 0 });
  assert.deepEqual(sent.map((value) => value.sequence), [0, 50]);
  reply({ type: "pose", sequence: 0 });
  stream.submit(49, frame(49));
  stream.submit(51, frame(51));
  const stopped = stream.stop();
  assert.equal(stream.stop(), stopped);
  assert.equal(sent.at(-1).type, "dispose");
  reply({ type: "pose", sequence: 50 });
  const released = { type: "disposed", modelLoads: 1, closedBitmaps: 2, tensors: 0 };
  reply(released);
  assert.equal(await stopped, released);
  assert.equal(terminated, 1);
  assert.equal(stream.busy, false);
  assert.deepEqual(applied, [0]);
  assert.deepEqual(stream.stats, { submitted: 52, sent: 2, results: 1, drops: 50, stale: 4, closedOnMain: 51 });
  assert.deepEqual(closed.slice(-2), [49, 51]);
});

test("the real persistent worker reloads only between sessions and disposes tensors and bitmaps", async (t) => {
  const { page, requests, errors } = await openReplay(t);
  await page.getByLabel("Pose source").selectOption("movenet");
  const start = page.getByRole("button", { name: "Start replay" });
  const stop = page.getByRole("button", { name: "Stop" });
  await start.click();
  await stop.click();
  await page.getByText("Replay stopped.", { exact: true }).waitFor();
  for (let run = 0; run < 2; run++) {
    await start.click();
    await page.getByText("Completed 120 frames.", { exact: true }).waitFor();
    const stats = JSON.parse(await page.locator("#metrics").textContent());
    assert.equal(stats.failure, "");
    assert.equal(stats.stream.submitted, 120);
    assert.ok(stats.stream.results >= 2);
    assert.equal(stats.scoredPoses, stats.stream.results);
    assert.ok(stats.stream.drops > 0);
    assert.equal(stats.stream.sent + stats.stream.drops, 120);
    assert.equal(stats.stream.closedOnMain, stats.stream.drops);
    assert.equal(stats.released.closedBitmaps, stats.stream.sent);
    assert.equal(stats.released.modelLoads, 1);
    assert.equal(stats.released.tensors, 0);
    assert.equal(new Set(stats.tensors).size, 1);
    if (process.env.REPLAY_REPORT === "1") console.log(JSON.stringify(stats));
  }
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("worker construction failure switches to the finite TypeScript fixture replay", async (t) => {
  const { page, errors, requests } = await openReplay(t, [], () => {
    window.Worker = class { constructor() { throw new Error("Fixture worker construction failure"); } };
  });
  await page.getByLabel("Pose source").selectOption("movenet");
  await page.getByRole("button", { name: "Start replay" }).click();
  await page.getByText("MoveNet unavailable. Replaying fixture landmarks.").waitFor();
  await page.getByText("Completed 120 frames.", { exact: true }).waitFor();
  const stats = JSON.parse(await page.locator("#metrics").textContent());
  assert.match(stats.failure, /Fixture worker construction failure/);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});

test("adaptive DPR changes only after sustained load and recovers within the native cap", () => {
  const dpr = createAdaptiveDpr(3);
  assert.equal(dpr.ratio, 2);
  for (let i = 0; i < 7; i++) assert.equal(dpr.sample(20), 2);
  assert.equal(dpr.sample(20), 1.75);
  for (let i = 0; i < 64; i++) dpr.sample(20);
  assert.equal(dpr.ratio, 0.75);
  for (let i = 0; i < 44; i++) assert.equal(dpr.sample(3), 0.75);
  for (let i = 0; i < 12; i++) dpr.sample(3);
  assert.equal(dpr.ratio, 1);
  for (let i = 0; i < 225; i++) dpr.sample(3);
  assert.equal(dpr.ratio, 2);
  assert.equal(createAdaptiveDpr(0.5).ratio, 0.5);

  const uneven = createAdaptiveDpr(1);
  for (let i = 0; i < 16; i++) uneven.sample(i % 2 ? 15 : 24);
  assert.equal(uneven.ratio, 0.75);
});

const swiftShader = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

test("lazy Three.js reuses resources, aligns the fixture, falls back during loss, and restores", async (t) => {
  const { page, errors, requests, loaded } = await openReplay(t, swiftShader);
  const threeRequests = () => loaded.filter((url) => /\/three-renderer-[^/]+\.js$/.test(url));
  const start = page.getByRole("button", { name: "Start replay" });
  const webgl = page.getByRole("img", { name: "Synthetic torso alignment preview (WebGL2)" });
  const fallback = page.locator("#preview");
  assert.equal(await webgl.count(), 0);
  assert.equal(threeRequests().length, 0);
  await page.getByLabel("Renderer").selectOption("three");
  await start.click();
  await webgl.waitFor();
  assert.equal(threeRequests().length, 1);
  const shot = await webgl.screenshot();
  const pixels = await page.evaluate(async (encoded) => {
    const image = new Image();
    image.src = "data:image/png;base64," + encoded;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    return [[0.5, 0.38], [0.1, 0.38]].map(([x, y]) => [...ctx.getImageData(Math.floor(x * image.width), Math.floor(y * image.height), 1, 1).data]);
  }, shot.toString("base64"));
  assert.ok(pixels[0][2] > pixels[0][0] + 45, `blue overlay at torso center: ${pixels[0]}`);
  assert.ok(pixels[1][0] >= 220 && pixels[1][2] >= 220, `fixture background outside overlay: ${pixels[1]}`);
  await webgl.evaluate((canvas) => {
    window.loseReplayContext = canvas.getContext("webgl2").getExtension("WEBGL_lose_context");
    window.loseReplayContext.loseContext();
  });
  await fallback.waitFor();
  // Allow several animation frames to exercise the Canvas 2D render path.
  await page.evaluate(() => new Promise((done) => {
    let frames = 0;
    function wait() {
      if (++frames === 5) done();
      else requestAnimationFrame(wait);
    }
    requestAnimationFrame(wait);
  }));
  await page.evaluate(() => window.loseReplayContext.restoreContext());
  await webgl.waitFor();
  await page.getByText("Completed 120 frames.", { exact: true }).waitFor();
  const metrics = JSON.parse(await page.locator("#metrics").textContent());
  assert.equal(metrics.renderFailure, "");
  assert.deepEqual(metrics.graphics.peak, { geometries: 2, textures: 2, programs: 2, calls: 2, triangles: 4 });
  assert.deepEqual(metrics.graphics.afterDispose, { geometries: 0, textures: 0, programs: 0 });
  assert.equal(metrics.graphics.contextLosses, 1);
  assert.equal(metrics.graphics.restorations, 1);
  assert.ok(metrics.graphics.canvasFrames >= 2);
  assert.equal(metrics.alignmentPx.length, 120);
  assert.ok(Math.max(...metrics.alignmentPx) < 5);
  assert.equal(await webgl.count(), 0);

  await start.click();
  await webgl.waitFor();
  await page.getByRole("button", { name: "Stop" }).click();
  assert.equal(await webgl.count(), 0);
  assert.equal(JSON.parse(await page.locator("#metrics").textContent()).graphics.afterDispose.textures, 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});

test("WebGL2 initialization failure leaves a working Canvas 2D renderer", async (t) => {
  const { page, errors, requests } = await openReplay(t, ["--disable-webgl"]);
  await page.getByLabel("Renderer").selectOption("three");
  await page.getByRole("button", { name: "Start replay" }).click();
  await page.getByText("WebGL2 unavailable. Using Canvas 2D.").waitFor();
  await page.getByText("Completed 120 frames.", { exact: true }).waitFor();
  const metrics = JSON.parse(await page.locator("#metrics").textContent());
  assert.match(metrics.renderFailure, /WebGL2 is unavailable/);
  assert.equal(metrics.alignmentPx.length, 120);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});

test("GPU selection is opt-in and an unavailable WebGL backend falls back to CPU", async (t) => {
  assert.equal(parsePoseBackend(null), "cpu");
  assert.equal(parsePoseBackend("unknown"), "cpu");
  assert.equal(parsePoseBackend("webgpu"), "webgpu");
  const {page, requests, errors} = await openReplay(t, ["--disable-webgl", "--disable-gpu", "--disable-software-rasterizer"]);
  const u = new URL(page.url()); u.searchParams.set("backend", "webgl");
  await page.goto(u.href);
  await page.getByLabel("Pose source").selectOption("movenet");
  await page.getByRole("button",{name:"Start replay"}).click();
  await page.getByText("Completed 120 frames.",{exact:true}).waitFor();
  const m=JSON.parse(await page.locator("#metrics").textContent());
  assert.equal(m.failure,"");
  assert.equal(m.requestedBackend,"webgl");
  assert.ok(m.poses.length>0);
  assert.ok(m.poses.every(p=>p.backend==="cpu" && p.fallbackReason));
  assert.equal(m.released.tensors,0);
  assert.deepEqual(requests,[]);
  assert.deepEqual(errors,[]);
});
