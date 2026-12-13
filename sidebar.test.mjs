import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";

/** Free key checks: "good-…" keys pass, anything else is refused. */
const answerKeyCheck = (route) => {
  const ok = /good-/.test(route.request().headers().authorization ?? "");
  return route.fulfill({
    status: ok ? 200 : 401,
    contentType: "application/json",
    body: "{}",
  });
};
const isKeyCheck = (request) =>
  /api\.fal\.ai\/v1\/models\/pricing|api\.meta\.ai\/v1\/models$/.test(
    request.url(),
  );

const fulfillMuse = (content) => (route) =>
  isKeyCheck(route.request())
    ? route.fallback()
    : route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ choices: [{ message: { content } }] }),
      });
const wearPlan = JSON.stringify({
  mode: "Wear",
  prompt: "Dress the person in the first image in the second image's garment.",
});

async function openSidebar(
  t,
  width = 380,
  height = 820,
  stored = { "atelier.guide": "done" },
) {
  const path = resolve(".output/chrome-mv3");
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${path}`, `--load-extension=${path}`],
  });
  t.after(() => context.close());
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker", { timeout: 10000 }));
  const page = await context.newPage();
  const network = [];
  const errors = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url()) && !isKeyCheck(request))
      network.push(request);
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route(/^https?:\/\//, (route) =>
    route.fulfill({ status: 451, body: "Blocked by isolated test." }),
  );
  await page.route(/api\.fal\.ai|api\.meta\.ai\/v1\/models$/, answerKeyCheck);
  await worker.evaluate((values) => chrome.storage.local.set(values), stored);
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => {
    globalThis.__UI_SDK_STRICT__ = true;
  });
  await page.setViewportSize({ width, height });
  await page.goto(new URL("/sidepanel.html", worker.url()).href);
  if (stored["atelier.guide"] === "done")
    await page.getByText("Build your fitting room as you go").waitFor();
  return { context, page, worker, network, errors };
}

async function drawnPerson(page, height = 600, shirt = "#b33a3a") {
  return page.evaluate(
    ({ height, shirt }) => {
      const canvas = document.createElement("canvas");
      canvas.width = 300;
      canvas.height = height;
      const g = canvas.getContext("2d");
      g.lineCap = g.lineJoin = "round";
      const line = (color, width, ...points) => {
        g.strokeStyle = color;
        g.lineWidth = width;
        g.beginPath();
        for (let i = 0; i < points.length; i += 2)
          g.lineTo(points[i], points[i + 1]);
        g.stroke();
      };
      const dot = (color, x, y, rx, ry) => {
        g.fillStyle = color;
        g.beginPath();
        g.ellipse(x, y, rx, ry, 0, 0, 7);
        g.fill();
      };
      g.fillStyle = "#e9e9ec";
      g.fillRect(0, 0, 300, 600);
      const skin = "#c98f6b";
      dot("#2a1c16", 150, 88, 34, 42);
      line(skin, 20, 150, 120, 150, 150);
      dot(skin, 150, 92, 25, 33);
      dot("#1b1311", 141, 88, 3.5, 2.5);
      dot("#1b1311", 159, 88, 3.5, 2.5);
      line("#a86f50", 3, 150, 92, 149, 102);
      line("#8c3f3a", 3, 142, 111, 158, 111);
      line(skin, 17, 108, 168, 92, 240, 88, 305);
      line(skin, 17, 192, 168, 208, 240, 212, 305);
      line("#2c4a7c", 34, 124, 330, 122, 430, 120, 525);
      line("#2c4a7c", 34, 176, 330, 178, 430, 180, 525);
      line(shirt, 24, 112, 166, 98, 222);
      line(shirt, 24, 188, 166, 202, 222);
      g.fillStyle = shirt;
      g.fillRect(108, 152, 84, 178);
      dot("#222", 114, 548, 20, 10);
      dot("#222", 186, 548, 20, 10);
      return canvas.toDataURL("image/png");
    },
    { height, shirt },
  );
}

async function syntheticGarment(page) {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 300;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#efe5d8";
    ctx.fillRect(0, 0, 240, 300);
    ctx.fillStyle = "#9f3a4e";
    ctx.beginPath();
    ctx.moveTo(76, 45);
    ctx.lineTo(164, 45);
    ctx.lineTo(193, 271);
    ctx.quadraticCurveTo(120, 288, 47, 271);
    ctx.closePath();
    ctx.fill();
    return canvas.toDataURL("image/png");
  });
}

const asFile = (src, name = "photo.png") => ({
  name,
  mimeType: "image/png",
  buffer: Buffer.from(src.split(",")[1], "base64"),
});

test("starts as clean Ask Atelier AI sidebar without preloading the full app", async (t) => {
  const { page, network, errors } = await openSidebar(t, 380, 800);
  await page.emulateMedia({ reducedMotion: "reduce" });

  // Clean start state: starter suggestions & prompt composer visible, NO preloaded model stage or packet wallet
  assert.equal(await page.getByRole("heading", { name: "Ask Atelier" }).count(), 1);
  assert.equal(
    await page.getByRole("button", { name: "I want to try on clothes virtually" }).count(),
    1,
  );
  assert.equal(await page.locator(".canvas").count(), 0);
  assert.equal(await page.locator(".wallet").count(), 0);

  // Zero horizontal overflow at 380px
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    380,
  );

  // Capture clean start state evidence
  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  await page.screenshot({ path: resolve(evidence, "sidebar-start-380.png") });

  assert.equal(network.length, 0);
  assert.deepEqual(errors, []);
});

test("progressive OpenUI flow: virtual try-on -> full-body upload -> wardrobe packet -> render -> compare & undo", async (t) => {
  const { page, network, errors } = await openSidebar(t, 380, 820);
  await page.emulateMedia({ reducedMotion: "reduce" });

  // 1. Click guided starter suggestion for virtual try-on
  await page
    .getByRole("button", { name: "I want to try on clothes virtually" })
    .click();

  // Only ModelStage (and intro guidance + next prompts) should be generated, NOT PacketWardrobe yet
  await page.getByText("Drop a model here").waitFor();
  assert.equal(await page.locator(".packet").count(), 0);

  // Inspect live OpenUI Lang program via header button
  await page.getByRole("button", { name: "Inspect OpenUI code" }).click();
  const codeBlock = page.locator(".openui-inspector__code");
  await codeBlock.waitFor();
  const openuiCode = await codeBlock.textContent();
  assert.match(openuiCode, /root = AtelierBoard\("Virtual Try-On"/);
  assert.match(openuiCode, /modelStage = ModelStage\(/);
  await page.getByRole("button", { name: "Close OpenUI inspector" }).click();

  // 2. Upload full-body photo into the generated ModelStage module
  const personSrc = await drawnPerson(page, 600, "#7c2d42");
  await page.getByLabel("Model file").setInputFiles(asFile(personSrc));
  await page.getByAltText("Model photo").waitFor();

  // Next-step guided prompt now offers Wardrobe Packet & Try-On controls
  await page
    .getByRole("button", { name: "Add Wardrobe Packet & Try-On controls" })
    .click();
  await page.locator(".packet").waitFor();
  assert.equal(await page.getByAltText("Model photo").count(), 1);

  // 3. Save API keys via Settings drawer (stay local, never synced)
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const falForm = page.locator("form", { has: page.locator("#fal-key") });
  const museForm = page.locator("form", { has: page.locator("#muse-key") });
  await page.locator("#fal-key").fill("good-fal-sidebar-key");
  await falForm.getByText("Save key", { exact: true }).click();
  await falForm.getByRole("status").filter({ hasText: "fal.ai accepted it" }).waitFor();
  await page.locator("#muse-key").fill("good-muse-sidebar-key");
  await museForm.getByText("Save key", { exact: true }).click();
  await museForm.getByRole("status").filter({ hasText: "Meta accepted it" }).waitFor();
  await page.route("https://api.meta.ai/**", fulfillMuse(wearPlan));
  await page.getByRole("button", { name: "Settings", exact: true }).click();

  // 4. Add a garment to My packet, stage it, and render via mocked fal.ai
  const garmentSrc = await syntheticGarment(page);
  await page.getByLabel("Item file").setInputFiles(asFile(garmentSrc, "dress.png"));
  await page.getByLabel("Apply item 1").waitFor();
  await page.getByLabel("Apply item 1").click();

  const renderBtn = page.getByRole("button", { name: "Render scene" });
  await renderBtn.waitFor();

  // Verify TryOnComposer (Render scene) sits directly below ModelStage and ABOVE PacketWardrobe
  const stageOrder = await page.evaluate(() => {
    const stage = document.querySelector(".workspace");
    const composer = document.querySelector(".scene-selection");
    const packet = document.querySelector(".packet");
    if (!stage || !composer || !packet) return false;
    return (
      Boolean(stage.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      Boolean(composer.compareDocumentPosition(packet) & Node.DOCUMENT_POSITION_FOLLOWING)
    );
  });
  assert.equal(stageOrder, true);

  await page.route("https://fal.run/**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ images: [{ url: garmentSrc }] }),
    });
  });

  await renderBtn.click();
  await page.getByAltText("Edited scene").waitFor();

  // BeforeAfterStudio automatically composed directly below ModelStage (above PacketWardrobe)
  await page.getByRole("heading", { name: "Before & After" }).waitFor();
  const compareOrder = await page.evaluate(() => {
    const stage = document.querySelector(".workspace");
    const compare = document.querySelector(".compare-module");
    const packet = document.querySelector(".packet");
    if (!stage || !compare || !packet) return false;
    return (
      Boolean(stage.compareDocumentPosition(compare) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      Boolean(compare.compareDocumentPosition(packet) & Node.DOCUMENT_POSITION_FOLLOWING)
    );
  });
  assert.equal(compareOrder, true);
  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  await page.screenshot({ path: resolve(evidence, "sidebar-tryon-compare-380.png") });
  await page.getByRole("button", { name: "Undo edit" }).click();
  await page.getByAltText("Model photo").waitFor();

  assert.equal(network.length, 2);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    380,
  );
  assert.deepEqual(errors, []);
});

test("on-demand color painting, dark mode, module removal, and clean reset", async (t) => {
  const { page, network, errors } = await openSidebar(t, 380, 800);
  await page.emulateMedia({ reducedMotion: "reduce" });

  // 1. Ask to paint studio in dark mode with custom terracotta hex
  const composer = page.getByLabel("Ask Atelier");
  await composer.fill("Paint this studio dark with #d96b43 terracotta");
  await composer.press("Enter");

  await page.getByText("Paint your studio").waitFor();
  const themeState = await page.evaluate(() => ({
    mode: document.documentElement.dataset.theme,
    accentVar: document.documentElement.style.getPropertyValue("--atelier-accent"),
  }));
  assert.equal(themeState.mode, "dark");
  assert.equal(themeState.accentVar, "#d96b43");

  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  await page.screenshot({ path: resolve(evidence, "sidebar-dark-painted-380.png") });

  // 2. Add another module incrementally
  await composer.fill("Add my model photo stage");
  await composer.press("Enter");
  await page.getByText("Drop a model here").waitFor();

  // 3. Remove just the color painter while keeping the model stage
  await composer.fill("Remove color painter");
  await composer.press("Enter");
  assert.equal(await page.locator(".theme-studio").count(), 0);
  assert.equal(await page.getByText("Drop a model here").count(), 1);

  // 4. Reset back to clean AI sidebar
  await page.getByRole("button", { name: "Reset workspace" }).click();
  await page.getByText("Build your fitting room as you go").waitFor();
  assert.equal(await page.locator(".canvas").count(), 0);

  assert.equal(network.length, 0);
  assert.deepEqual(errors, []);
});

test("on-device person check rejects non-person model uploads and keys stay local only", async (t) => {
  const { page, network, errors } = await openSidebar(t, 380, 800);
  await page.emulateMedia({ reducedMotion: "reduce" });

  // Save keys and verify local-only storage + cleared masked inputs
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const falInput = page.getByLabel(/fal\.ai API key/);
  const museInput = page.getByLabel(/Meta Model API key/);
  assert.equal(await falInput.getAttribute("type"), "password");
  assert.equal(await museInput.getAttribute("type"), "password");

  const falForm = page.locator("form", { has: page.locator("#fal-key") });
  const museForm = page.locator("form", { has: page.locator("#muse-key") });
  await falInput.fill("good-local-fal-key");
  await falForm.getByText("Save key", { exact: true }).click();
  await falForm.getByRole("status").filter({ hasText: "accepted it" }).waitFor();
  assert.equal(await falInput.inputValue(), "");

  await museInput.fill("good-local-muse-key");
  await museForm.getByText("Save key", { exact: true }).click();
  await museForm.getByRole("status").filter({ hasText: "accepted it" }).waitFor();
  assert.equal(await museInput.inputValue(), "");

  assert.deepEqual(await page.evaluate(() => chrome.storage.sync.get(null)), {});
  await page.getByRole("button", { name: "Settings", exact: true }).click();

  // Try uploading a plain garment (no person) as model -> rejected locally
  await page.getByRole("button", { name: "I want to try on clothes virtually" }).click();
  await page.getByText("Drop a model here").waitFor();
  const garmentSrc = await syntheticGarment(page);
  await page.getByLabel("Model file").setInputFiles(asFile(garmentSrc, "dress.png"));
  await page.getByRole("alert").filter({ hasText: "No person found" }).waitFor();

  assert.equal(network.length, 0);
  assert.deepEqual(errors, []);
});

test("on-demand OutfitExtractor launches Inspector and extracts pieces with explicit confirmation", async (t) => {
  const { page, network, errors } = await openSidebar(t, 380, 820);
  await page.emulateMedia({ reducedMotion: "reduce" });

  // Configure keys
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const falForm = page.locator("form", { has: page.locator("#fal-key") });
  const museForm = page.locator("form", { has: page.locator("#muse-key") });
  await page.locator("#fal-key").fill("good-extract-fal-key");
  await falForm.getByText("Save key", { exact: true }).click();
  await falForm.getByRole("status").filter({ hasText: "accepted it" }).waitFor();
  await page.locator("#muse-key").fill("good-extract-muse-key");
  await museForm.getByText("Save key", { exact: true }).click();
  await museForm.getByRole("status").filter({ hasText: "accepted it" }).waitFor();
  await page.getByRole("button", { name: "Settings", exact: true }).click();

  // Click Outfit Extractor starter suggestion
  await page
    .getByRole("button", { name: "Inspect an outfit photo and extract separate pieces" })
    .click();
  await page.getByRole("heading", { name: "Extract outfit pieces" }).waitFor();

  const garmentSrc = await syntheticGarment(page);
  await page.getByLabel("Item file").setInputFiles(asFile(garmentSrc, "outfit.png"));
  await page.getByRole("button", { name: "Inspect packet item 1" }).click();
  await page.getByRole("dialog").waitFor();

  await page.route(
    "https://api.meta.ai/**",
    fulfillMuse(
      '{"items":[{"name":"Crimson slip dress","detail":"Structured matte crimson dress","inferred":false}]}',
    ),
  );
  await page.route("https://fal.run/**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ images: [{ url: garmentSrc }] }),
    }),
  );

  await page.getByRole("button", { name: "Extract objects" }).click();
  await page.getByText("1 piece", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Generate 1 image" }).click();
  await page.getByRole("button", { name: "Save selected · 1" }).waitFor();
  await page.getByAltText("Isolated Crimson slip dress").waitFor();
  await shot(page, "pieces-ready-380");
  await page.getByRole("button", { name: "Save selected · 1" }).click();
  await page.getByRole("status").filter({ hasText: "Saved 1 image to My packet." }).waitFor();

  assert.equal(network.length, 2);
  assert.deepEqual(errors, []);
});

test("dark mode keeps crisp contrast across dropzone, settings, staged render, and compare controls", async (t) => {
  const { page, errors } = await openSidebar(t, 380, 820);
  await page.emulateMedia({ reducedMotion: "reduce" });

  // Switch to dark mode via header button
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");

  // Helper to resolve any CSS color (including oklch/color-mix) to rendered sRGB and compute WCAG contrast
  const checkContrast = (selector) =>
    page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const resolveColor = (cssColor) => {
        if (!cssColor || cssColor === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = cssColor;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b, alpha] = ctx.getImageData(0, 0, 1, 1).data;
        return { r, g, b, a: alpha / 255 };
      };
      const lum = ({ r, g, b }) => {
        const f = (c) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const fg = resolveColor(getComputedStyle(el).color);
      let bgNode = el;
      let bg = null;
      while (bgNode && bgNode instanceof Element) {
        const parsed = resolveColor(getComputedStyle(bgNode).backgroundColor);
        if (parsed.a > 0.5) {
          bg = parsed;
          break;
        }
        bgNode = bgNode.parentElement;
      }
      if (!bg) return null;
      const l1 = Math.max(lum(fg), lum(bg));
      const l2 = Math.min(lum(fg), lum(bg));
      return { ratio: (l1 + 0.05) / (l2 + 0.05), fg, bg };
    }, selector);

  // 1. Settings drawer Save key button must have >= 4.5:1 contrast when enabled
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator("#fal-key").fill("good-dark-mode-fal-key");
  const saveContrast = await checkContrast('.api-settings form button[type="submit"]');
  assert.ok(saveContrast && saveContrast.ratio >= 4.5, `Save key contrast too low: ${JSON.stringify(saveContrast)}`);
  await page.locator('.api-settings form button[type="submit"]').first().click();
  await page.locator("#muse-key").fill("good-dark-mode-muse-key");
  await page.locator('.api-settings form button[type="submit"]').last().click();
  await page.getByText("Meta accepted it").waitFor();
  await page.route("https://api.meta.ai/**", fulfillMuse(wearPlan));
  await page.getByRole("button", { name: "Settings", exact: true }).click();

  // 2. Empty ModelStage drop-well must be dark surface with >= 7:1 title contrast
  await page.getByRole("button", { name: "I want to try on clothes virtually" }).click();
  await page.getByText("Drop a model here").waitFor();
  const dropContrast = await checkContrast(".drop-title");
  assert.ok(dropContrast && dropContrast.ratio >= 7, `Dropzone contrast too low: ${JSON.stringify(dropContrast)}`);
  assert.ok(dropContrast.bg.r < 50 && dropContrast.bg.g < 50 && dropContrast.bg.b < 60, `Dropzone bg not dark: ${JSON.stringify(dropContrast.bg)}`);

  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  await page.screenshot({ path: resolve(evidence, "sidebar-dark-dropzone-380.png") });

  // 3. Upload model + packet item + render -> verify Render scene, Show edit, and Download contrast
  const personSrc = await drawnPerson(page, 600, "#5b3b8c");
  await page.getByLabel("Model file").setInputFiles(asFile(personSrc));
  await page.getByAltText("Model photo").waitFor();
  await page.getByRole("button", { name: "Add Wardrobe Packet & Try-On controls" }).click();
  const garmentSrc = await syntheticGarment(page);
  await page.getByLabel("Item file").setInputFiles(asFile(garmentSrc, "dress.png"));
  await page.getByLabel("Apply item 1").click();
  await page.getByRole("button", { name: "Render scene" }).waitFor();

  const renderContrast = await checkContrast(".scene-selection .primary");
  assert.ok(renderContrast && renderContrast.ratio >= 4.5, `Render scene contrast too low: ${JSON.stringify(renderContrast)}`);

  await page.route("https://fal.run/**", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ images: [{ url: garmentSrc }] }) }),
  );
  await page.getByRole("button", { name: "Render scene" }).click();
  await page.getByRole("heading", { name: "Before & After" }).waitFor();

  const downloadContrast = await checkContrast("#compare a");
  assert.ok(downloadContrast && downloadContrast.ratio >= 4.5, `Download button contrast too low: ${JSON.stringify(downloadContrast)}`);

  await page.screenshot({ path: resolve(evidence, "sidebar-dark-studio-380.png") });
  assert.deepEqual(errors, []);
});

// ---------------------------------------------------------------------------
// First run
// ---------------------------------------------------------------------------
const bothKeys = {
  "atelier.falKey": "good-fal",
  "atelier.museKey": "good-muse",
};
const shots = resolve(".wxt/onboarding-evidence");
const shot = (page, name) => {
  mkdirSync(shots, { recursive: true });
  return page.screenshot({ path: resolve(shots, `${name}.png`) });
};
const noOverflow = async (page, width) =>
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    width,
  );
const storedKeys = (page) =>
  page.evaluate(() =>
    chrome.storage.local.get(["atelier.falKey", "atelier.museKey"]),
  );
async function paste(page, selector, text) {
  await page.locator(selector).focus();
  // Same event Chrome sends for a real paste, without touching the clipboard.
  await page.locator(selector).evaluate((input, value) => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(input, value);
    input.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }),
    );
  }, text);
}

for (const [width, height, theme] of [
  [320, 640, "light"],
  [380, 820, "dark"],
  [440, 900, "light"],
])
  test(`first run: connect, photo, sample dress, result (${width}px ${theme})`, async (t) => {
    const { page, network, errors } = await openSidebar(t, width, height, {});
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (theme === "dark")
      await page.getByRole("button", { name: "Switch to dark mode" }).click();

    // Keys go in form fields; there is no chat box to paste them into.
    await page.getByRole("heading", { name: "Connect your accounts" }).waitFor();
    assert.equal(await page.getByLabel("Ask Atelier").count(), 0);
    for (const label of ["fal.ai API key", "Meta Model API key"])
      assert.equal(
        await page.getByLabel(label).getAttribute("type"),
        "password",
      );
    await shot(page, `1-connect-${width}-${theme}`);
    await noOverflow(page, width);

    await paste(page, "#connect-fal", 'FAL_KEY="good-fal"');
    await page.getByRole("button", { name: "Change fal.ai key" }).waitFor();
    await page.waitForFunction(
      () => document.activeElement?.id === "connect-muse",
    );
    await paste(page, "#connect-muse", "good-muse");
    await page.getByRole("button", { name: "Change Meta key" }).waitFor();
    await shot(page, `2-connected-${width}-${theme}`);
    assert.deepEqual(await storedKeys(page), bothKeys);
    await page.getByRole("button", { name: "Continue" }).click();

    await page.getByRole("heading", { name: "Add a photo of you" }).waitFor();
    assert.equal(await page.getByLabel("Ask Atelier").count(), 0);
    await shot(page, `3-photo-${width}-${theme}`);
    await noOverflow(page, width);
    await page
      .getByLabel("Model file")
      .setInputFiles(asFile(await drawnPerson(page)));

    await page
      .getByRole("heading", { name: "Pick something to wear" })
      .waitFor();
    await page.getByRole("button", { name: /Take it from any shop/ }).click();
    await shot(page, `4-wear-${width}-${theme}`);
    await noOverflow(page, width);
    await page.getByRole("button", { name: /Use our sample dress/ }).click();

    await page.getByRole("heading", { name: "Ready to try it on" }).waitFor();
    await shot(page, `5-ready-${width}-${theme}`);
    await noOverflow(page, width);
    assert.equal(network.length, 0, "nothing is sent before Try it on");

    const result = await syntheticGarment(page);
    let finish;
    const held = new Promise((done) => (finish = done));
    await page.route("https://api.meta.ai/**", fulfillMuse(wearPlan));
    await page.route("https://fal.run/**", async (route) => {
      await held;
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ images: [{ url: result }] }),
      });
    });
    await page.getByRole("button", { name: "Try it on" }).click();
    await page.getByRole("button", { name: "Cancel" }).waitFor();
    await page.waitForTimeout(400);
    await shot(page, `6-working-${width}-${theme}`);
    finish();

    await page.getByRole("heading", { name: "Here’s your look" }).waitFor();
    await page.getByAltText("Your new look").waitFor();
    for (const name of ["Try something else on", "Open the full studio"])
      assert.ok(
        await page.getByRole("button", { name }).isVisible(),
        `${name} is visible`,
      );
    await page.waitForTimeout(300);
    await shot(page, `7-result-${width}-${theme}`);
    await noOverflow(page, width);
    assert.equal(network.length, 2);
    assert.equal(await page.getByRole("alert").count(), 0);

    // Trying another item starts again from the original photo.
    await page.getByRole("button", { name: "Try something else on" }).click();
    await page
      .getByRole("heading", { name: "Pick something to wear" })
      .waitFor();
    await page.getByRole("button", { name: "Wear saved item 1" }).click();
    await page.getByRole("button", { name: "Try it on" }).click();
    await page.getByRole("heading", { name: "Here’s your look" }).waitFor();
    const renders = network.filter((request) =>
      request.url().startsWith("https://fal.run"),
    );
    assert.equal(renders.length, 2);
    const [first, second] = renders.map((r) => r.postDataJSON().image_urls[0]);
    assert.equal(first, second, "each look starts from the original photo");

    await page.getByRole("button", { name: "Open the full studio" }).click();
    await page.getByLabel("Ask Atelier").waitFor();
    await page.getByRole("heading", { name: "Before & After" }).waitFor();
    await shot(page, `8-studio-${width}-${theme}`);
    assert.deepEqual(errors, []);
  });

test("guide: a bad photo and an empty fal.ai balance say what to do next", async (t) => {
  const { page, errors } = await openSidebar(t, 380, 820, {
    ...bothKeys,
    "atelier.guide": "active",
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page
    .getByLabel("Model file")
    .setInputFiles(asFile(await syntheticGarment(page), "dress.png"));
  const alert = page.getByRole("alert");
  await alert.filter({ hasText: "No person found" }).waitFor();
  const above = await page.evaluate(
    () =>
      document.querySelector(".sidebar-alert").getBoundingClientRect().bottom <=
      document.querySelector(".guide").getBoundingClientRect().top,
  );
  assert.ok(above, "the error sits above the step it is about");
  await shot(page, "no-person-380");

  await page
    .getByLabel("Model file")
    .setInputFiles(asFile(await drawnPerson(page)));
  await page.getByRole("button", { name: /Use our sample dress/ }).click();
  await page.route("https://api.meta.ai/**", fulfillMuse(wearPlan));
  await page.route("https://fal.run/**", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: '{"detail":"User is locked. Reason: Exhausted balance."}',
    }),
  );
  await page.getByRole("button", { name: "Try it on" }).click();
  await alert.filter({ hasText: "needs credit" }).waitFor();
  await page.getByRole("link", { name: "Add credit" }).waitFor();
  // Nothing is lost: the same button is ready again.
  assert.ok(await page.getByRole("button", { name: "Try it on" }).isEnabled());
  await shot(page, "no-credit-380");
  assert.deepEqual(errors, []);
});

test("first run: wrong, swapped and unreachable keys explain themselves", async (t) => {
  const { page, network, errors } = await openSidebar(t, 380, 820, {});
  await page.emulateMedia({ reducedMotion: "reduce" });
  const fal = page.getByLabel("fal.ai API key");
  const muse = page.getByLabel("Meta Model API key");
  const connect = page.getByRole("button", { name: "Connect", exact: true });

  await connect.click();
  await page.getByText("Paste your fal.ai key here.").waitFor();
  await page.getByText("Paste your Meta key here.").waitFor();
  assert.equal(
    await page.evaluate(() => document.activeElement?.id),
    "connect-fal",
  );

  await fal.fill("LLM_123_meta-key-in-the-wrong-box");
  await muse.fill("bad-muse");
  await connect.click();
  await page.getByText("That looks like your Meta key.").waitFor();
  await page.getByText("Meta didn’t accept this key.").waitFor();
  assert.equal(await muse.getAttribute("aria-invalid"), "true");
  await shot(page, "errors-380");
  assert.deepEqual(await storedKeys(page), {}, "rejected keys are not saved");

  // Offline: keys are kept, and the person isn't stuck.
  await page.route(/api\.fal\.ai|api\.meta\.ai/, (route) => route.abort());
  await fal.fill("good-fal");
  await muse.fill("good-muse");
  await connect.click();
  await page.getByText("fal.ai couldn’t be reached").waitFor();
  await page.getByRole("button", { name: "Continue without checking" }).waitFor();
  await shot(page, "offline-380");
  assert.deepEqual(await storedKeys(page), bothKeys);
  await page.unroute(/api\.fal\.ai|api\.meta\.ai/);
  await page.getByRole("button", { name: "Check again" }).click();
  await page.getByRole("heading", { name: "Add a photo of you" }).waitFor();

  assert.equal(network.length, 0);
  assert.deepEqual(errors, []);
});

test("first run: closing halfway resumes, and skipping asks for keys only at render", async (t) => {
  const { page, network, errors } = await openSidebar(t, 380, 820, {
    "atelier.falKey": "good-fal",
  });
  await page.emulateMedia({ reducedMotion: "reduce" });

  // A key saved earlier stays connected, so only Meta is asked for.
  await page.getByRole("button", { name: "Change fal.ai key" }).waitFor();
  await paste(page, "#connect-muse", "good-muse");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("heading", { name: "Add a photo of you" }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Add a photo of you" }).waitFor();

  // Skip, then try to render with no keys.
  await page.getByRole("button", { name: "Skip the guide" }).click();
  await page.getByText("Build your fitting room as you go").waitFor();
  await page.reload();
  await page.getByText("Build your fitting room as you go").waitFor();
  await page.evaluate(() =>
    chrome.storage.local.remove(["atelier.falKey", "atelier.museKey"]),
  );
  await page
    .getByRole("button", { name: "I want to try on clothes virtually" })
    .click();
  await page
    .getByLabel("Model file")
    .setInputFiles(asFile(await drawnPerson(page)));
  await page.getByAltText("Model photo").waitFor();
  await page
    .getByLabel("Item file")
    .setInputFiles(asFile(await syntheticGarment(page), "dress.png"));
  await page.getByLabel("Apply item 1").click();
  await page.getByRole("button", { name: "Render scene" }).click();
  await page.getByRole("heading", { name: "Connect your accounts" }).waitFor();
  await page.getByLabel("fal.ai API key").fill("good-fal");
  await page.getByLabel("Meta Model API key").fill("good-muse");
  await page.getByLabel("Meta Model API key").press("Enter");

  // Back where they were, with the item still chosen.
  await page.getByRole("button", { name: "Render scene" }).waitFor();
  assert.equal(network.length, 0);
  assert.deepEqual(errors, []);
});

test("first run: closing after both keys connect still opens the guide", async (t) => {
  const { page, errors } = await openSidebar(t, 380, 820, {});
  await paste(page, "#connect-fal", "good-fal");
  await page.getByRole("button", { name: "Change fal.ai key" }).waitFor();
  await paste(page, "#connect-muse", "good-muse");
  await page.getByRole("button", { name: "Change Meta key" }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Add a photo of you" }).waitFor();
  assert.deepEqual(errors, []);
});

test("guide: the sample dress is saved once and can be rendered after skipping", async (t) => {
  const { page, network, errors } = await openSidebar(t, 380, 820, {
    "atelier.falKey": "good-fal",
    "atelier.museKey": "good-muse",
    "atelier.guide": "active",
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page
    .getByLabel("Model file")
    .setInputFiles(asFile(await drawnPerson(page)));
  const sample = page.getByRole("button", { name: "Use our sample dress" });
  // A double-click must not stage, or pay for, two dresses.
  await sample.evaluate((button) => (button.click(), button.click()));
  await page.getByRole("heading", { name: "Ready to try it on" }).waitFor();
  await page.waitForTimeout(400);
  await page.getByText("Sends your photo and 1 item to").waitFor();
  await page.getByRole("button", { name: "Change item" }).click();
  await sample.click();
  await page.getByRole("heading", { name: "Ready to try it on" }).waitFor();

  await page.getByRole("button", { name: "Skip the guide" }).click();
  await page.getByRole("button", { name: "Render scene" }).waitFor();
  assert.equal(await page.getByLabel("Apply item 1").count(), 1);
  assert.equal(await page.getByLabel("Apply item 2").count(), 0);
  assert.equal(network.length, 0);
  assert.deepEqual(errors, []);
});

test("a pin comment survives adding missing keys in Settings", async (t) => {
  const { page, network, errors } = await openSidebar(t);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page
    .getByRole("button", { name: "I want to try on clothes virtually" })
    .click();
  await page
    .getByLabel("Model file")
    .setInputFiles(asFile(await drawnPerson(page)));
  await page.getByAltText("Model photo").waitFor();
  await page.getByLabel("Comment on photo").click();
  await page.getByLabel("Choose an edit point").click();
  const input = page.getByLabel("Edit instruction");
  await input.fill("Make the jacket blue");
  await page.getByLabel("Apply comment").click();

  await page.getByRole("button", { name: "Open Settings" }).click();
  for (const key of ["fal", "muse"]) {
    await page.locator(`#${key}-key`).fill(`good-${key}`);
    await page.locator(`#${key}-key`).press("Enter");
  }
  await page.getByText("Meta accepted it").waitFor();
  assert.equal(await input.inputValue(), "Make the jacket blue");
  assert.equal(await page.locator(".comment-pin").count(), 1);
  // Saving keys never sends the comment by itself.
  assert.equal(network.length, 0);

  let sent = 0;
  await page.route("https://api.meta.ai/**", (route) => {
    if (isKeyCheck(route.request())) return route.fallback();
    sent++;
    return route.fulfill({ status: 500, body: "{}" });
  });
  await page.getByLabel("Apply comment").click();
  await page.getByRole("alert").waitFor();
  assert.ok(sent > 0);
  assert.deepEqual(errors, []);
});

test("a key pasted into chat is never sent or shown", async (t) => {
  const { page, network, errors } = await openSidebar(t);
  const chat = page.getByLabel("Ask Atelier");
  for (const key of [
    "LLM_1234567890_abcdefgh",
    "my key is 0a1b2c3d-1111-2222-3333-444455556666:00112233445566778899aabbccddeeff",
  ]) {
    await chat.fill(key);
    await chat.press("Enter");
    await page.getByRole("alert").filter({ hasText: "wasn’t sent" }).waitFor();
    assert.equal(await chat.inputValue(), "");
    assert.equal(await page.getByText(key).count(), 0);
  }
  await page.locator("#fal-key").waitFor();
  assert.equal(network.length, 0);
  assert.deepEqual(errors, []);
});

test("first run works from the keyboard alone", async (t) => {
  const { page, errors } = await openSidebar(t, 380, 820, {});
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("heading", { name: "Connect your accounts" }).waitFor();
  const focused = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      return el?.id || el?.getAttribute("aria-label") || el?.textContent.trim();
    });
  const tabTo = async (name) => {
    for (let i = 0; i < 15; i++) {
      if ((await focused())?.startsWith(name)) return;
      await page.keyboard.press("Tab");
    }
    assert.fail(`could not Tab to ${name}; stopped at ${await focused()}`);
  };
  await tabTo("connect-fal");
  await page.keyboard.type("good-fal");
  await tabTo("connect-muse");
  await page.keyboard.type("good-muse");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Add a photo of you" }).waitFor();
  assert.equal(await focused(), "guide-title");
  await tabTo("Choose a photo");
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles(asFile(await drawnPerson(page)));
  await page.getByRole("heading", { name: "Pick something to wear" }).waitFor();
  await tabTo("Use our sample dress");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Ready to try it on" }).waitFor();
  await tabTo("Try it on");
  assert.deepEqual(errors, []);
});

test("a picture right-clicked before setup is waiting in step 2", async (t) => {
  const { page, worker, errors } = await openSidebar(t, 380, 820, {});
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("heading", { name: "Connect your accounts" }).waitFor();
  const garment = await syntheticGarment(page);
  const win = await page.evaluate(() =>
    chrome.windows.getCurrent().then(({ id }) => id),
  );
  await worker.evaluate(
    async ({ garment, win }) => {
      await chrome.storage.session.set({
        [`capture:${win}:test`]: { url: garment, model: false },
      });
      await chrome.runtime.sendMessage("capture").catch(() => {});
    },
    { garment, win },
  );
  await page.getByText("Saved for later").waitFor();
  await paste(page, "#connect-fal", "good-fal");
  await page.getByRole("button", { name: "Change fal.ai key" }).waitFor();
  await paste(page, "#connect-muse", "good-muse");
  await page.getByRole("button", { name: "Continue" }).click();
  await page
    .getByLabel("Model file")
    .setInputFiles(asFile(await drawnPerson(page)));
  await page.getByRole("button", { name: "Wear saved item 1" }).waitFor();
  await page.waitForTimeout(300);
  await shot(page, "captured-380");
  await page.getByRole("button", { name: "Wear saved item 1" }).click();
  await page.getByRole("heading", { name: "Ready to try it on" }).waitFor();
  assert.deepEqual(errors, []);
});

test("every identified piece shows a close-up from the photo before any paid edit", async (t) => {
  const { page, network, errors } = await openSidebar(t, 380, 820, {
    ...bothKeys,
    "atelier.guide": "done",
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page
    .getByRole("button", {
      name: "Inspect an outfit photo and extract separate pieces",
    })
    .click();
  await page
    .getByLabel("Item file")
    .setInputFiles(asFile(await drawnPerson(page), "outfit.png"));
  await page.getByRole("button", { name: "Inspect packet item 1" }).click();
  const piece = (name, box) => ({
    name,
    detail: `${name} worn by the person in the photo`,
    inferred: name === "Left shoe",
    box,
  });
  await page.route(
    "https://api.meta.ai/**",
    fulfillMuse(
      JSON.stringify({
        items: [
          piece("Red shirt", [300, 250, 700, 550]),
          piece("Blue jeans", [330, 540, 670, 900]),
          piece("Left shoe", [310, 890, 450, 1001]),
          piece("No position", undefined),
          piece("Backwards", [700, 500, 300, 200]),
          piece("Not numbers", "somewhere"),
        ],
      }),
    ),
  );
  await page.getByRole("button", { name: "Extract objects" }).click();
  await page.getByText("6 pieces", { exact: true }).waitFor();

  const photos = await page.evaluate(async () => {
    const images = [...document.querySelectorAll(".piece-image img")];
    return Promise.all(
      images.map(async (img) => {
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const g = canvas.getContext("2d");
        const { naturalWidth: w, naturalHeight: h } = img;
        g.drawImage(img, w / 2, h / 2, 1, 1, 0, 0, 1, 1);
        return { w, h, middle: [...g.getImageData(0, 0, 1, 1).data] };
      }),
    );
  });
  assert.equal(photos.length, 6);
  const spills = await page.evaluate(() =>
    [...document.querySelectorAll(".piece-image")].some((frame) => {
      const img = frame.querySelector("img").getBoundingClientRect();
      const box = frame.getBoundingClientRect();
      return img.height > box.height + 1 || img.width > box.width + 1;
    }),
  );
  assert.equal(spills, false, "the whole picture fits its frame");
  const [shirt, jeans, shoe, ...whole] = photos;
  assert.ok(shirt.middle[0] > 150 && shirt.middle[2] < 90, "shirt is red");
  assert.equal(jeans.w, jeans.h);
  assert.ok(shoe.w < 100, "shoe is a close-up, not the whole photo");
  for (const photo of whole)
    assert.deepEqual([photo.w, photo.h], [300, 600], "falls back to the photo");
  await page.waitForTimeout(300);
  await shot(page, "pieces-380");
  assert.equal(network.length, 1, "one Meta request, no fal.ai edit");
  assert.deepEqual(errors, []);
});
