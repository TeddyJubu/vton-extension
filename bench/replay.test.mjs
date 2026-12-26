import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { createAlignment } from "../src/replay/reference.ts";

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

async function openReplay(t, args = []) {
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
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(new URL("/offline-replay.html", worker.url()).href);
  return { page, requests, errors };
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
