// Run after npm run build -- --mode replay. Pass --out for the raw local samples.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const { values } = parseArgs({
  options: { runs: { type: "string", default: "5" }, out: { type: "string" } },
});
const runs = Number(values.runs);
assert.ok(Number.isSafeInteger(runs) && runs > 0, "--runs must be a positive integer");
const dist = resolve(".output/chrome-mv3-replay");
const cases = [
  { pose: "fixture", renderer: "canvas" },
  { pose: "fixture", renderer: "three" },
  { pose: "movenet", renderer: "canvas" },
  { pose: "movenet", renderer: "three" },
];

function percentiles(values) {
  if (!values.length) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const at = (p) => sorted[Math.ceil(p * sorted.length) - 1];
  return { count: sorted.length, p50: at(0.5), p95: at(0.95), max: at(1) };
}

async function execute({ pose, renderer }) {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true, viewport: { width: 380, height: 820 },
    deviceScaleFactor: 1,
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`,
      "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const external = [];
    await context.route(/^https?:\/\//, (route) => {
      external.push(route.request().url());
      return route.abort();
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(new URL("/offline-replay.html", worker.url()).href);
    const cdp = await context.newCDPSession(page);
    const heap = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      return (await cdp.send("Runtime.getHeapUsage")).usedSize;
    };
    const run = async () => {
      const started = performance.now();
      await page.getByRole("button", { name: "Start replay" }).click();
      await page.getByText("Completed 120 frames.", { exact: true }).waitFor();
      const metrics = JSON.parse(await page.locator("#metrics").textContent());
      assert.equal(metrics.failure, "");
      assert.equal(metrics.renderFailure, "");
      assert.equal(metrics.cpuMs.length, 120);
      assert.equal(metrics.frameIntervals.length, 119);
      const sum = metrics.frameIntervals.reduce((total, value) => total + value, 0);
      return { ...metrics, wallMs: performance.now() - started, fps: sum ? 119000 / sum : null };
    };
    await page.getByLabel("Pose source").selectOption(pose);
    await page.getByLabel("Renderer").selectOption(renderer);
    const initialHeap = await heap();
    await run();
    const warmedHeap = await heap();
    const sample = await run();
    const releasedHeap = await heap();
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return { ...sample, initialHeap, warmedHeap, releasedHeap };
  } finally {
    await context.close();
  }
}

const samples = cases.map(() => []);
for (let i = 0; i < runs; i++) {
  const order = Array.from(cases.keys());
  // Alternate order to spread time-of-run effects across the matched workload.
  if (i % 2) order.reverse();
  for (const index of order) samples[index].push(await execute(cases[index]));
}

const summary = cases.map((config, index) => {
  const group = samples[index];
  const measure = (select) => percentiles(group.flatMap(select));
  return {
    ...config,
    fps: measure((s) => [s.fps]),
    frameCpuMs: measure((s) => s.cpuMs),
    frameIntervalMs: measure((s) => s.frameIntervals),
    workerInferenceMs: measure((s) => s.inference),
    poseLatencyMs: measure((s) => s.latencies),
    rendererCpuMs: measure((s) => s.graphics?.rendererCpuMs ?? []),
    gpuMs: measure((s) => s.graphics?.gpuMs ?? []),
    displayedAlignmentPx: measure((s) => s.alignmentPx),
    workerAlignmentPx: measure((s) => s.poseAlignmentPx),
    displayAlignmentCounts: group.map((s) => s.alignmentPx.length),
    results: group.map((s) => s.stream?.results ?? null),
    drops: group.map((s) => s.stream?.drops ?? null),
    released: group.map((s) => s.released ?? null),
    hardware: group[0].graphics?.hardware ?? null,
    timerAvailable: group.map((s) => s.graphics?.timerAvailable ?? null),
    dpr: group.map((s) => s.graphics?.dpr ?? null),
    peakGraphicsResources: group.map((s) => s.graphics?.peak ?? null),
    afterGraphicsDispose: group.map((s) => s.graphics?.afterDispose ?? null),
    postGcHeapDeltaBytes: measure((s) => [s.releasedHeap - s.warmedHeap]),
  };
});

console.log(JSON.stringify({ runs, summary }, null, 2));
if (values.out) await writeFile(values.out, JSON.stringify({ runs, summary, samples }, null, 2), { mode: 0o600 });
