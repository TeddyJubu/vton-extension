// Side panel cold-start benchmark.
//   node bench.mjs [--runs 7] [--browserbase] [--dist .output/chrome-mv3] [--out result.json]
// Local: launches Chromium with the built extension (.output/chrome-mv3).
// --browserbase: uploads the build as an extension and runs in a Browserbase
// session (needs BROWSERBASE_API_KEY and BROWSERBASE_PROJECT_ID).
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const RUNS = Number(arg("runs", 7));
const REMOTE = process.argv.includes("--browserbase");
const OUT = arg("out");
const DIST = resolve(arg("dist", ".output/chrome-mv3"));
const READY = "Add your full-body photo";

/** Bytes the side panel must fetch before first paint: html + entry js + its static imports + css. */
function initialBytes() {
  const html = readFileSync(join(DIST, "sidepanel.html"), "utf8");
  const seen = new Set();
  const queue = [...html.matchAll(/(?:src|href)="\/([^"]+\.(?:js|css))"/g)].map(
    (m) => m[1],
  );
  let bytes = Buffer.byteLength(html);
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(join(DIST, file), "utf8");
    bytes += Buffer.byteLength(text);
    // Static imports only; dynamic import() chunks are deferred and not counted.
    if (file.endsWith(".js"))
      for (const m of text.matchAll(
        /(?:^|[;}\n])\s*import\s*(?:[\w$*{},\s]+from\s*)?["']\.?\.?\/?([^"']+\.js)["']/g,
      ))
        queue.push(join("chunks", m[1].replace(/^(chunks\/)?/, "")));
  }
  return { bytes, files: seen.size };
}

const totalBytes = (dir) =>
  readdirSync(dir, { recursive: true })
    .map((f) => statSync(join(dir, f)))
    .filter((s) => s.isFile())
    .reduce((a, s) => a + s.size, 0);

let uploaded; // one extension upload per benchmark, reused by every session
async function browserbase() {
  const key = process.env.BROWSERBASE_API_KEY;
  const projectId = process.env.BROWSERBASE_PROJECT_ID;
  if (!key || !projectId)
    throw new Error("Set BROWSERBASE_API_KEY and BROWSERBASE_PROJECT_ID");
  const api = (path, init) =>
    fetch(`https://api.browserbase.com/v1${path}`, {
      ...init,
      headers: { "X-BB-API-Key": key, ...init?.headers },
    }).then(async (r) =>
      r.ok
        ? r.json()
        : Promise.reject(new Error(`${path} ${r.status} ${await r.text()}`)),
    );
  uploaded ??= (() => {
    const zip = join(mkdtempSync(join(tmpdir(), "bench-")), "ext.zip");
    execFileSync("zip", ["-qr", zip, "."], { cwd: DIST });
    const form = new FormData();
    form.append("file", new Blob([readFileSync(zip)]), "ext.zip");
    return api("/extensions", { method: "POST", body: form });
  })();
  const ext = await uploaded;
  const session = await api("/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId, extensionId: ext.id }),
  });
  console.error(`Browserbase session ${session.id}`);
  const browser = await chromium.connectOverCDP(session.connectUrl);
  const context = browser.contexts()[0];
  return { context, close: () => browser.close() };
}

async function local() {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  return { context, close: () => context.close() };
}

async function measure(context, origin) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 380, height: 820 });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Performance.enable");
  // 4x CPU slowdown (Lighthouse mobile default): steadier numbers, parse/eval cost shows up.
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const net = { requests: 0, bytes: 0 };
  cdp.on("Network.requestWillBeSent", () => net.requests++);
  cdp.on("Network.dataReceived", (e) => (net.bytes += e.dataLength));
  // Same block-all-network rule as the test suite: no real provider calls.
  await page.route(/^https?:\/\//, (r) => r.fulfill({ status: 451, body: "" }));
  await page.addInitScript((label) => {
    let longTasks = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) longTasks += e.duration;
    }).observe({ type: "longtask", buffered: true });
    const tick = () => {
      const ready = [...document.querySelectorAll("button")].some(
        (b) =>
          b.getAttribute("aria-label") === label ||
          b.textContent?.trim() === label,
      );
      if (ready)
        globalThis.__bench = {
          ready: performance.now(),
          longTasks: () => longTasks,
        };
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, READY);
  await page.goto(`${origin}/sidepanel.html`);
  await page.waitForFunction(() => globalThis.__bench, null, {
    timeout: 30000,
  });
  await page.waitForTimeout(1000); // let deferred work settle before reading cost
  await cdp.send("HeapProfiler.collectGarbage");
  const { metrics } = await cdp.send("Performance.getMetrics");
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
  const inPage = await page.evaluate(() => ({
    ready: globalThis.__bench.ready,
    longTasks: globalThis.__bench.longTasks(),
    fcp:
      performance.getEntriesByName("first-contentful-paint")[0]?.startTime ??
      null,
  }));
  await page.close();
  return {
    readyMs: inPage.ready,
    fcpMs: inPage.fcp,
    longTaskMs: inPage.longTasks,
    domInteractiveMs: inPage.domInteractive,
    scriptMs: m.ScriptDuration * 1000,
    styleMs: m.RecalcStyleDuration * 1000,
    layoutMs: m.LayoutDuration * 1000,
    taskMs: m.TaskDuration * 1000,
    heapMB: m.JSHeapUsedSize / 2 ** 20,
    domNodes: m.Nodes,
    requests: net.requests,
    loadedKB: net.bytes / 1024,
  };
}

const median = (xs) => {
  const s = xs.filter((x) => x != null).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

// A fresh browser per run, so every run is a true cold start (no V8 code cache).
async function coldRun() {
  const { context, close } = REMOTE ? await browserbase() : await local();
  try {
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker", { timeout: 20000 }));
    const origin = `chrome-extension://${new URL(worker.url()).host}`;
    await worker.evaluate(() =>
      chrome.storage.local.set({ "atelier.setup": "skipped" }),
    );
    return await measure(context, origin);
  } finally {
    await close();
  }
}

{
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await coldRun());
  const summary = Object.fromEntries(
    Object.keys(runs[0]).map((k) => [k, median(runs.map((r) => r[k]))]),
  );
  const result = {
    target: REMOTE ? "browserbase" : "local",
    runs: RUNS,
    date: new Date().toISOString(),
    median: summary,
    initialKB: initialBytes().bytes / 1024,
    distKB: totalBytes(DIST) / 1024,
  };
  console.log(JSON.stringify(result, null, 2));
  if (OUT)
    writeFileSync(OUT, JSON.stringify({ ...result, raw: runs }, null, 2));
}
