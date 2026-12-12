import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import {
  stylistInferenceAdapter,
  tryOnRendererAdapter,
} from "./server/providers.mjs";

test("placement drives the edit and rejects unexpected programs", async (t) => {
  const modes = ["Seat", "Wear", "Place", "Carry", "Unexpected"];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const body = JSON.parse(options.body);
    const instruction = body.contents[0].parts[0].text;
    const part = body.generationConfig.responseModalities
      ? { inlineData: { mimeType: "image/png", data: "YQ==" } }
      : { text: `root = Placement("${modes.shift()}")` };
    if (part.inlineData) assert.match(instruction, /Seat the main person/);
    return Response.json({ candidates: [{ content: { parts: [part] } }] });
  });
  const images = ["data:image/jpeg;base64,YQ==", "data:image/jpeg;base64,Yg=="];
  const seat = await stylistInferenceAdapter(images);
  assert.match(await tryOnRendererAdapter(images, seat), /^data:image\/png/);
  for (const mode of ["Wear", "Place", "Carry"])
    assert.equal(await stylistInferenceAdapter(images), mode);
  await assert.rejects(stylistInferenceAdapter(images), /placement/);
});

async function openPanel(t, width = 360, height = 820) {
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
    if (/^https?:/.test(request.url())) network.push(request);
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route(/^https?:\/\//, (route) =>
    route.fulfill({ status: 451, body: "Blocked by the isolated test." }),
  );
  page.setDefaultTimeout(6000);
  await page.addInitScript(() => {
    globalThis.__UI_SDK_STRICT__ = true;
  });
  await page.setViewportSize({ width, height });
  await page.goto(new URL("/sidepanel.html", worker.url()).href);
  await page.getByText("Drop a model here").waitFor();
  return { context, page, worker, network, errors };
}

async function syntheticImages(page) {
  return page.evaluate(() => {
    const palettes = [
      ["#e9dfd0", "#8d5358"],
      ["#eadfce", "#725361"],
      ["#e9ddca", "#b68b58"],
      ["#eee2d2", "#52716d"],
      ["#eadbce", "#624958"],
      ["#eee3d6", "#a55e55"],
      ["#eee4d6", "#af715f"],
    ];
    return palettes.map(([paper, accent], index) => {
      const canvas = document.createElement("canvas");
      canvas.width = 240;
      canvas.height = 300;
      const context = canvas.getContext("2d");
      context.fillStyle = paper;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = accent;
      context.beginPath();
      context.moveTo(76 + index, 45);
      context.lineTo(164, 45);
      context.lineTo(193, 271);
      context.quadraticCurveTo(120, 288, 47, 271);
      context.closePath();
      context.fill();
      context.strokeStyle = "#d0ad7b";
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(88, 52);
      context.quadraticCurveTo(120, 70, 152, 52);
      context.moveTo(55, 240);
      context.quadraticCurveTo(120, 255, 185, 240);
      context.stroke();
      return canvas.toDataURL("image/png");
    });
  });
}

// A drawn figure the pose model reads as a person; `height` crops it.
async function drawnPerson(page, height = 600, shirt = "#b33a3a") {
  return page.evaluate(({ height, shirt }) => {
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
  }, { height, shirt });
}

const asFile = (src) => ({
  name: "photo.png",
  mimeType: "image/png",
  buffer: Buffer.from(src.split(",")[1], "base64"),
});

// Only photos of people are accepted as models. 300 x 375 is a 4:5 portrait.
async function uploadModel(page, shirt) {
  await page
    .getByLabel("Model file")
    .setInputFiles(asFile(await drawnPerson(page, 375, shirt)));
}

async function dropPacketImage(page, src) {
  await page.locator(".wallet").evaluate((wallet, image) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData(
      "text/html",
      `<img src="${image}" alt="synthetic editorial product illustration">`,
    );
    wallet.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer,
      }),
    );
  }, src);
  await page.getByText("Open packet", { exact: true }).waitFor();
}

async function saveTestKeys(
  page,
  falKey = "test-fal-isolate",
  museKey = "test-muse-isolate",
) {
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  if (
    !(await page
      .locator("#fal-key")
      .isVisible()
      .catch(() => false))
  )
    await settings.click();
  const falForm = page.locator("form", { has: page.locator("#fal-key") });
  const museForm = page.locator("form", { has: page.locator("#muse-key") });
  await page.locator("#fal-key").fill(falKey);
  await falForm.getByText("Save key", { exact: true }).click();
  await falForm
    .getByText("Key saved locally. Not yet validated.", { exact: true })
    .waitFor();
  await page.locator("#muse-key").fill(museKey);
  await museForm.getByText("Save key", { exact: true }).click();
  await museForm
    .getByText("Key saved locally. Not yet validated.", { exact: true })
    .waitFor();
  await settings.click();
  return { falKey, museKey };
}

test("strict MV3 panel: save, reopen, apply, confirm, compare and undo", async (t) => {
  const { page, errors, network } = await openPanel(t, 360, 760);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  const testKey = "test-only-fal-key";
  const museKey = "test-only-muse-key";
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await settings.click();
  const falForm = page.locator("form", { has: page.locator("#fal-key") });
  const museForm = page.locator("form", { has: page.locator("#muse-key") });
  const keyInput = page.getByLabel(/fal\.ai API key/);
  const museInput = page.getByLabel(/Meta Model API key/);
  assert.equal(await keyInput.getAttribute("type"), "password");
  assert.equal(await museInput.getAttribute("type"), "password");
  await keyInput.fill(testKey);
  await falForm.getByText("Save key", { exact: true }).click();
  await falForm
    .getByRole("status")
    .filter({ hasText: "Key saved locally" })
    .waitFor();
  assert.equal(await keyInput.inputValue(), "");
  await museInput.fill(museKey);
  await museForm.getByText("Save key", { exact: true }).click();
  await museForm
    .getByRole("status")
    .filter({ hasText: "Key saved locally" })
    .waitFor();
  assert.equal(await museInput.inputValue(), "");
  await page.reload();
  await settings.click();
  await falForm
    .getByText("Key saved on this device", { exact: true })
    .waitFor();
  await museForm
    .getByText("Key saved on this device", { exact: true })
    .waitFor();
  assert.equal(await keyInput.inputValue(), "");
  assert.equal(await museInput.inputValue(), "");
  assert.equal(await page.locator(".stored-key").count(), 2);
  await settings.hover();
  assert.equal(await settings.evaluate(el => {
    const style = getComputedStyle(el);
    return style.color !== style.backgroundColor;
  }), true);
  await page.screenshot({ path: resolve(evidence, "settings-360.png") });
  const stored = await page.evaluate(() => chrome.storage.local.get(null));
  assert.equal(stored["atelier.falKey"], testKey);
  assert.equal(stored["atelier.museKey"], museKey);
  assert.deepEqual(
    await page.evaluate(() => chrome.storage.sync.get(null)),
    {},
  );
  await falForm.getByText("Remove key", { exact: true }).click();
  await falForm
    .getByText("Key removed from this browser.", { exact: true })
    .waitFor();
  assert.deepEqual(
    await page.evaluate(() => chrome.storage.local.get("atelier.falKey")),
    {},
  );
  await keyInput.fill("replacement-test-key");
  await falForm.getByText("Save key", { exact: true }).click();
  await falForm
    .getByRole("status")
    .filter({ hasText: "Key saved locally" })
    .waitFor();
  await settings.click();
  assert.equal(network.length, 0);
  const sample = await page.evaluate(() =>
    document.createElement("canvas").toDataURL(),
  );
  const file = {
    name: "test.png",
    mimeType: "image/png",
    buffer: Buffer.from(sample.split(",")[1], "base64"),
  };
  await page.locator(".wallet").evaluate((wallet, src) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData(
      "text/html",
      `<a href="https://example.org"><img src="${src}"></a>`,
    );
    wallet.dispatchEvent(
      new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }),
    );
  }, sample);
  await page.getByText("Open packet", { exact: true }).waitFor();
  await page.reload();
  await uploadModel(page);
  await page.getByText("Choose from packet").click();
  const item = page.getByLabel("Apply item 1");
  await item.dragTo(page.locator(".canvas"));
  let requests = 0;
  let museRequests = 0;
  const musePrompt =
    "Seat the person from the first image on the chair from the second image, keeping identity and lighting.";
  await page.route("https://api.meta.ai/**", async (route) => {
    museRequests++;
    assert.equal(
      route.request().url(),
      "https://api.meta.ai/v1/chat/completions",
    );
    assert.equal(route.request().headers().authorization, `Bearer ${museKey}`);
    const body = route.request().postDataJSON();
    assert.equal(body.model, "muse-ember-1.1");
    const parts = body.messages[1].content;
    assert.equal(parts[0].type, "image_url");
    assert.equal(parts[1].type, "image_url");
    assert.ok(!JSON.stringify(body).includes(museKey));
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        choices: [
          { message: { content: `{"mode":"Seat","prompt":"${musePrompt}"}` } },
        ],
      }),
    });
  });
  await page.route("https://fal.run/**", async (route) => {
    requests++;
    assert.equal(
      route.request().url(),
      "https://fal.run/blackforestlabs/flux-3/klein/edit-image",
    );
    assert.equal(
      route.request().headers().authorization,
      "Key replacement-test-key",
    );
    const body = route.request().postDataJSON();
    assert.equal(body.image_urls.length, 2);
    assert.equal(body.prompt, musePrompt);
    assert.equal(body.sync_mode, true);
    assert.equal(body.enable_safety_checker, true);
    assert.ok(!JSON.stringify(body).includes("replacement-test-key"));
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ images: [{ url: sample }] }),
    });
  });
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(requests, 0);
  await item.click();
  const render = page.getByRole("button", { name: "Render scene" });
  await render.waitFor();
  await page.setViewportSize({ width: 360, height: 600 });
  await page.waitForTimeout(180);
  const renderButton = await render.boundingBox();
  const cancelButton = await page
    .getByRole("button", { name: "Cancel", exact: true })
    .boundingBox();
  for (const box of [renderButton, cancelButton]) {
    assert.ok(box && box.x >= 0 && box.y >= 0);
    assert.ok(box.x + box.width <= 360 && box.y + box.height <= 600);
  }
  await page.screenshot({
    path: resolve(evidence, "render-confirmation-360x600.png"),
  });
  await render.click();
  await page.getByAltText("Edited scene").waitFor();
  assert.equal(requests, 1);
  assert.equal(museRequests, 1);
  await page.getByText("Undo edit").click();
  await page.getByAltText("Model photo").waitFor();
  await page.route("https://fal.run/**", (route) =>
    route.fulfill({ status: 401, body: "unauthorized" }),
  );
  await item.click();
  await page.getByText("Render scene").click();
  await page
    .getByRole("alert")
    .filter({ hasText: "rejected the API key" })
    .waitFor();
  assert.equal(museRequests, 2);
  await page.getByLabel("Dismiss").click();
  await settings.click();
  await falForm.getByText("Remove key", { exact: true }).click();
  await falForm
    .getByText("Key removed from this browser.", { exact: true })
    .waitFor();
  await page.reload();
  await uploadModel(page);
  await page.getByText("Choose from packet").click();
  await item.click();
  await page.getByText("Render scene").click();
  await page
    .getByRole("alert")
    .filter({ hasText: "Add your fal.ai API key" })
    .waitFor();
  assert.equal(requests, 1);
  assert.equal(museRequests, 2);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    360,
  );
  assert.equal(network.length, 4);
  for (const request of network) {
    const origin = new URL(request.url()).origin;
    assert.ok(["https://fal.run", "https://api.meta.ai"].includes(origin));
    assert.ok(!request.url().includes("replacement-test-key"));
    assert.ok(!request.url().includes(museKey));
  }
  assert.deepEqual(
    await page.evaluate(() => chrome.storage.sync.get(null)),
    {},
  );
  assert.deepEqual(errors, []);
});

test("point comments target the contained photo, render on Enter and edit the current result", async (t) => {
  const { page, network, errors } = await openPanel(t, 360, 680);
  const images = await syntheticImages(page);
  await saveTestKeys(page);
  await uploadModel(page);
  const model = await page.getByAltText("Model photo").getAttribute("src");
  const toggle = page.getByLabel("Comment on photo");
  const target = page.getByLabel("Choose an edit point");
  const input = page.getByLabel("Edit instruction");
  await toggle.click();
  await target.waitFor();
  const rect = await target.boundingBox();
  assert.ok(Math.abs(rect.width / rect.height - 0.8) < 0.01);
  await page.locator(".canvas").click({ position: { x: 6, y: 100 } });
  assert.equal(await page.locator(".comment-pin").count(), 0);
  await target.click();
  await input.fill("Change the blue to red");
  await target.click({ position: { x: rect.width / 4, y: rect.height * 0.6 } });
  assert.equal(await input.inputValue(), "Change the blue to red");
  await page.setViewportSize({ width: 440, height: 760 });
  const moved = await target.boundingBox();
  const pin = await page.locator(".comment-pin").boundingBox();
  assert.ok(Math.abs(pin.x + pin.width/2 - moved.x - moved.width/4) < 2);
  assert.ok(Math.abs(pin.y + pin.height/2 - moved.y - moved.height*0.6) < 2);
  assert.equal(network.length, 0);
  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  await page.screenshot({ path: resolve(evidence, "comment.png") });
  const muse = [], fal = [];
  await page.route("https://api.meta.ai/**", route => {
    muse.push(route.request().postDataJSON().messages[1].content);
    const prompt = muse.length === 1 ? "Recolor the blue dress red." : "Remove the chair.";
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({prompt}) } }] } });
  });
  await page.route("https://fal.run/**", route => {
    fal.push(route.request().postDataJSON());
    return route.fulfill({ json: { images: [{ url: images[fal.length] }] } });
  });
  await page.keyboard.press("Enter");
  await page.getByAltText("Edited scene").waitFor();
  assert.equal(muse.length, 1);
  assert.match(muse[0][1].text, /2[45]\.\d% from the left and (59|60)\.\d% from the top.*Change the blue to red/);
  assert.ok(muse[0][0].image_url.url !== model);
  assert.equal(fal.length, 1);
  assert.ok(fal[0].image_urls.length === 1 && fal[0].image_urls[0] === model);
  assert.match(fal[0].prompt, /Recolor the blue dress red/);
  await toggle.click();
  await target.press("ArrowRight");
  await target.press("Enter");
  await input.fill("Remove that chair");
  await page.getByLabel("Apply comment").click();
  await page.waitForFunction(src => document.querySelector(".photo").src === src, images[2]);
  assert.ok(fal[1].image_urls[0] === images[1]);
  const confetti = page.locator(".download-confetti canvas");
  assert.equal(await confetti.count(), 0);
  const download = page.getByLabel("Download edit");
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  const bytes = [];
  for await (const chunk of await file.createReadStream()) bytes.push(chunk);
  assert.ok(Buffer.concat(bytes).equals(Buffer.from(images[2].split(",")[1], "base64")));
  await confetti.waitFor();
  await page.waitForFunction(() => {
    const source = document.querySelector(".download-confetti canvas");
    if (!source) return false;
    const sample = document.createElement("canvas");
    sample.width = sample.height = 64;
    const ctx = sample.getContext("2d");
    ctx.drawImage(source, 0, 0, 64, 64);
    return ctx.getImageData(0, 0, 64, 64).data.some(value => value > 0);
  });
  await page.screenshot({ path: resolve(evidence, "download-confetti.png") });
  await Promise.all([page.waitForEvent("download"), download.click()]);
  assert.equal(await confetti.count(), 1);
  await confetti.waitFor({ state: "detached" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await Promise.all([page.waitForEvent("download"), download.press("Enter")]);
  assert.equal(await confetti.count(), 0);
  await page.getByText("Undo edit").click();
  await page.waitForFunction(src => document.querySelector(".photo").src === src, images[1]);
  assert.deepEqual(errors, []);
});

test("comment sessions answer questions, isolate pin context and reset on replacement", async (t) => {
  const { page, network, errors } = await openPanel(t, 360, 680);
  const images = await syntheticImages(page);
  await saveTestKeys(page);
  const requests = [];
  const answers = [
    { reply: "A warm ivory would work well with the brown skirt." },
    { reply: "I paired the skirt with ivory.", prompt: "Change the top to warm ivory." },
    { reply: "Try a narrow belt." },
  ];
  await page.route("https://api.meta.ai/**", route => {
    const answer = answers[requests.length];
    requests.push(route.request().postDataJSON().messages[1].content[1].text);
    return route.fulfill({ json: { choices: [{message:{content: JSON.stringify(answer)}}] } });
  });
  await page.route("https://fal.run/**", route =>
    route.fulfill({json:{images:[{url:images[1]}]}}));
  await uploadModel(page);
  await page.getByAltText("Model photo").waitFor();
  const toggle = page.getByLabel("Comment on photo");
  const input = page.getByLabel("Edit instruction");
  const target = page.getByLabel("Choose an edit point");
  await toggle.click();
  await target.click();
  await input.fill("Which color would you suggest?");
  await input.press("Enter");
  await page.getByText(answers[0].reply).waitFor();
  assert.equal(network.length, 1);
  assert.equal(await page.getByAltText("Edited scene").count(), 0);
  await page.getByLabel("Reply to pin 1").click();
  await input.fill("Use that shade");
  await input.press("Shift+Enter");
  await page.keyboard.insertText("on the top.");
  assert.equal(network.length, 1);
  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  await page.locator(".comment-editor").screenshot({path: resolve(evidence, "thread.png"), animations:"disabled"});
  await input.press("Enter");
  await page.getByText(answers[1].reply).waitFor();
  await page.getByAltText("Edited scene").waitFor();
  assert.match(requests[1], /warm ivory/);
  assert.match(requests[1], /Use that shade\non the top/);
  await page.getByText("Add new comment…").click();
  await target.click();
  await input.fill("What about the waist?");
  await input.press("Enter");
  await page.getByText(answers[2].reply).waitFor();
  assert.doesNotMatch(requests[2], /ivory/);
  assert.equal(await page.locator(".comment-log article").count(), 2);
  await page.getByLabel("Cancel comment").click();
  await toggle.click();
  assert.equal(await page.locator(".comment-log article").count(), 2);
  await uploadModel(page, "#2f7d5b");
  await page.getByAltText("Model photo").waitFor();
  await toggle.click();
  await target.waitFor();
  assert.equal(await page.locator(".comment-log article").count(), 0);
  assert.equal(network.length, 4);
  assert.deepEqual(errors, []);
});

test("fal-only comments allow draft cancellation, retry and in-flight cancellation", async (t) => {
  const { page, network, errors } = await openPanel(t, 360, 600);
  const images = await syntheticImages(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.locator("#fal-key").fill("test-fal-only");
  await page.locator("form", { has: page.locator("#fal-key") }).getByText("Save key").click();
  await page.getByText("Key saved locally. Not yet validated.").waitFor();
  await page.getByRole("button", { name: "Settings" }).click();
  await uploadModel(page);
  const model = await page.getByAltText("Model photo").getAttribute("src");
  const toggle = page.getByLabel("Comment on photo");
  const input = page.getByLabel("Edit instruction");
  await toggle.click();
  await input.fill("Remove this");
  assert.ok(await page.getByLabel("Apply comment").isDisabled());
  await input.press("Escape");
  assert.equal(await input.count(), 0);
  await toggle.click();
  await page.getByLabel("Choose an edit point").click();
  await input.fill("Remove this");
  assert.equal(network.length, 0);
  let payload;
  await page.route("https://fal.run/**", route => {
    payload = route.request().postDataJSON();
    return route.fulfill({ status: 401, body: "unauthorized" });
  });
  await input.press("Enter");
  await page.getByRole("alert").waitFor();
  assert.equal(await input.inputValue(), "Remove this");
  assert.equal(payload.image_urls.length, 2);
  assert.ok(payload.image_urls[0] === model && payload.image_urls[1] !== model);
  assert.match(payload.prompt, /Remove this/);
  await page.getByLabel("Dismiss").click();
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.route("https://fal.run/**", async route => {
    await hold;
    await route.fulfill({ json: { images: [{ url: images[1] }] } }).catch(() => {});
  });
  const sent = page.waitForRequest("https://fal.run/**");
  await input.press("Enter");
  await sent;
  const processing = page.locator(".processing");
  await processing.getByRole("status").waitFor();
  const shader = processing.locator(".scene-loader canvas");
  await shader.waitFor();
  const pixels = () => shader.evaluate(canvas => canvas.toDataURL());
  const first = await pixels();
  await processing.locator(".scene-loader").hover({ position: { x: 20, y: 20 } });
  await page.waitForFunction(frame => document.querySelector(".scene-loader canvas").toDataURL() !== frame, first);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(100);
  const paused = await pixels();
  await page.waitForTimeout(150);
  assert.ok(await pixels() === paused);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForFunction(frame => document.querySelector(".scene-loader canvas").toDataURL() !== frame, paused);
  assert.match(await processing.evaluate(el => getComputedStyle(el).backdropFilter), /blur/);
  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  await page.screenshot({ path: resolve(evidence, "processing-360.png") });
  await shader.evaluate(canvas => canvas.getContext("webgl").getExtension("WEBGL_lose_context").loseContext());
  await processing.locator(".scene-loader svg").waitFor();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  release();
  await page.getByText("Applying your comment…").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".scene-loader").count(), 0);
  assert.equal(network.length, 2);
  assert.ok(await page.getByAltText("Model photo").getAttribute("src") === model);
  assert.equal(await page.getByAltText("Edited scene").count(), 0);
  assert.deepEqual(errors, []);
});

test("recent edits stay collapsed until opened and keep that choice for later edits", async (t) => {
  const { page, errors } = await openPanel(t, 360, 900);
  const images = await syntheticImages(page);
  await saveTestKeys(page);
  await uploadModel(page);
  await page.route("https://api.meta.ai/**", (route) =>
    route.fulfill({
      json: {
        choices: [
          { message: { content: JSON.stringify({ prompt: "Recolor it." }) } },
        ],
      },
    }),
  );
  let edits = 0;
  await page.route("https://fal.run/**", (route) =>
    route.fulfill({ json: { images: [{ url: images[++edits] }] } }),
  );
  const edit = async (expected) => {
    await page.getByLabel("Comment on photo").click();
    await page.getByLabel("Choose an edit point").click();
    await page.getByLabel("Edit instruction").fill("Recolor it");
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      (src) => document.querySelector(".photo").src === src,
      expected,
    );
  };
  const toggle = page.getByRole("button", { name: /^Recent edits/ });
  const deck = page.locator(".generation-history .card-swap");
  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });

  await edit(images[1]);
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await deck.count(), 0);
  await toggle.scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(evidence, "recent-closed.png") });

  await toggle.press("Enter");
  await deck.waitFor();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  await page.screenshot({ path: resolve(evidence, "recent-open.png") });

  await edit(images[2]);
  await deck.waitFor();
  await toggle.click();
  await deck.waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
});

test("floating nav reaches each studio action and explains the unavailable ones", async (t) => {
  const { page, network, errors } = await openPanel(t, 320, 640);
  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  const [garment] = await syntheticImages(page);
  const bar = page.locator("header");
  const studio = page.getByRole("button", { name: "Studio", exact: true });
  const item = (name) => page.getByRole("menuitem", { name });
  assert.ok(await page.getByRole("img", { name: "VTON" }).isVisible());
  assert.equal(
    await bar.evaluate((el) => el.scrollWidth > el.clientWidth),
    false,
  );

  await studio.focus();
  await page.keyboard.press("Enter");
  await item(/^Model/).waitFor();
  assert.match(await item(/^Comment/).textContent(), /Add a model first/);
  assert.match(await item(/^Recent edits/).textContent(), /No edits yet/);
  assert.equal(await item(/^Comment/).getAttribute("aria-disabled"), "true");
  await page.keyboard.press("Escape");
  await item(/^Model/).waitFor({ state: "detached" });
  assert.ok(await studio.evaluate((el) => el === document.activeElement));

  const pick = async (name, src) => {
    await studio.click();
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      item(name).click(),
    ]);
    await chooser.setFiles(asFile(src));
  };
  await pick(/^Model/, await drawnPerson(page));
  await page.getByAltText("Model photo").waitFor();
  await pick(/^Packet item/, garment);
  await page.getByLabel("Apply item 1").waitFor({ state: "attached" });

  await page.getByRole("button", { name: "Packet", exact: true }).click();
  await page.locator('.packet[data-open="true"]').waitFor();
  await page.evaluate(() => scrollTo({ top: 9999, behavior: "instant" }));
  assert.ok((await bar.boundingBox()).y >= 0, "The nav scrolled away");

  await studio.click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: resolve(evidence, "nav-320.png") });
  await item(/^Comment/).click();
  await page.getByLabel("Choose an edit point").waitFor();
  assert.deepEqual(network, []);
  assert.deepEqual(errors, []);
});

test("glass follows the outfit over a larger backdrop and clears with the model", async (t) => {
  const { page, network, errors } = await openPanel(t, 360, 680);
  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  for (const [color, channel] of [["#146ac2", 2], ["#b52b42", 0]]) {
    await uploadModel(page, color);
    await page.waitForFunction((channel) => {
      const rgb = document.querySelector("main").style.getPropertyValue("--outfit").match(/\d+/g)?.map(Number);
      return rgb && rgb[channel] > rgb[2 - channel] + 90;
    }, channel);
    assert.match(await page.locator("header").evaluate(el => getComputedStyle(el).backdropFilter), /blur/);
    assert.match(await page.locator(".glass-backdrop").evaluate(el => getComputedStyle(el).filter), /blur/);
    assert.equal(await page.locator(".photo").evaluate(el => getComputedStyle(el).filter), "none");
    await page.screenshot({ path: resolve(evidence, `glass-${channel}.png`), animations: "disabled" });
  }
  await page.getByLabel("Clear model").click();
  await page.getByLabel("Upload a model").waitFor();
  assert.equal(await page.locator("main[data-themed], .glass-backdrop").count(), 0);
  assert.equal(network.length, 0);
  assert.deepEqual(errors, []);
});

test("multiple drops stay local until one scene render with all references", async (t) => {
  const { page, network, errors } = await openPanel(t, 360, 600);
  const images = await syntheticImages(page);
  await saveTestKeys(page);
  await uploadModel(page);
  const model = await page.getByAltText("Model photo").getAttribute("src");
  const theme = page.locator("main[data-themed]");
  await theme.waitFor();
  const originalColor = await theme.evaluate(el => el.style.getPropertyValue("--outfit"));
  await dropPacketImage(page, images[1]);
  await dropPacketImage(page, images[2]);
  await page.getByLabel("Apply item 2").waitFor({ state: "attached" });
  await page.getByLabel("Open packet").click();
  const drop = async (n) => {
    const item = page.getByLabel(`Apply item ${n}`);
    const box = await item.boundingBox();
    await page.mouse.move(box.x + box.width / 2, Math.min(590, box.y + box.height / 2));
    await item.dragTo(page.locator(".canvas"));
  };
  const refs = await page.locator(".card img").evaluateAll(nodes => nodes.map(img => img.src));
  await drop(1);
  await page.getByAltText("Selected item").waitFor();
  await drop(2);
  await page.getByAltText("Selected item").nth(1).waitFor();
  const selected = page.getByAltText("Selected item");
  assert.equal(await selected.count(), 2);
  await drop(2);
  assert.equal(await selected.count(), 2);
  await page.getByLabel("Remove selection 1").click();
  assert.equal(await selected.count(), 1);
  await drop(1);
  await selected.nth(1).waitFor();
  assert.deepEqual(await selected.evaluateAll((nodes, refs) => nodes.map(img => refs.indexOf(img.src)), refs), [1, 0]);
  assert.equal(network.length, 0);
  const calls = [];
  await page.route("https://api.meta.ai/**", route => {
    const body = route.request().postDataJSON();
    calls.push(body.messages[1].content.filter(part => part.image_url).map(part => part.image_url.url));
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({
      mode: "Wear", prompt: "Use the second and third items on the person in the first photo.",
    }) } }] } });
  });
  await page.route("https://fal.run/**", route => {
    calls.push(route.request().postDataJSON().image_urls);
    return route.fulfill({ json: { images: [{ url: images[3] }] } });
  });
  await page.getByText("Render scene", { exact: true }).click();
  await page.getByAltText("Edited scene").waitFor();
  await page.waitForFunction(color =>
    document.querySelector("main").style.getPropertyValue("--outfit") !== color, originalColor);
  await page.getByText("View original").click();
  await page.waitForFunction(color =>
    document.querySelector("main").style.getPropertyValue("--outfit") === color, originalColor);
  const expected = [model, refs[1], refs[0]];
  assert.equal(calls.length, 2);
  for (const call of calls) assert.deepEqual(call.map(src => expected.indexOf(src)), [0, 1, 2]);
  assert.equal(await selected.count(), 0);
  assert.deepEqual(errors, []);
});

test("nine items fit one fal edit without Muse and a tenth stays out", async (t) => {
  const { page, network, errors } = await openPanel(t, 360, 820);
  const images = await syntheticImages(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Settings" }).click();
  await page.locator("#fal-key").fill("test-fal-only");
  await page.locator("form", { has: page.locator("#fal-key") }).getByText("Save key").click();
  await page.getByText("Key saved locally. Not yet validated.").waitFor();
  await page.getByRole("button", { name: "Settings" }).click();
  await uploadModel(page);
  await page.getByAltText("Model photo").waitFor();
  for (let i = 0; i < 10; i++) {
    await dropPacketImage(page, images[1 + (i % 6)]);
    await page.locator(".tray .card").nth(i).waitFor({ state: "attached" });
  }
  await page.getByLabel("Open packet").click();
  await page.getByLabel("Apply item 1", { exact: true }).waitFor();
  for (let i = 1; i <= 10; i++) {
    await page.getByLabel(`Apply item ${i}`, { exact: true }).press("Enter");
    await page.getByAltText("Selected item").nth(Math.min(i, 9) - 1).waitFor();
    assert.equal(await page.getByAltText("Selected item").count(), Math.min(i, 9));
  }
  await page.getByText(/One scene can include up to 9/).waitFor();
  assert.equal(await page.getByAltText("Selected item").count(), 9);
  assert.equal(network.length, 0);
  let submitted;
  await page.route("https://fal.run/**", route => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ json: { images: [{ url: images[3] }] } });
  });
  await page.getByText("Render scene", { exact: true }).click();
  await page.getByAltText("Edited scene").waitFor();
  assert.equal(network.length, 1);
  assert.equal(submitted.image_urls.length, 10);
  assert.match(submitted.prompt, /all 9 objects/);
  assert.deepEqual(errors, []);
});

test("six packet images fit above the folder without a clipped second row", async (t) => {
  const { page } = await openPanel(t, 350, 600);
  const cards = page.locator(".tray .card");
  for (const [index, src] of (await syntheticImages(page)).slice(0, 6).entries()) {
    await dropPacketImage(page, src);
    await cards.nth(index).waitFor({ state: "attached" });
  }
  await page.getByLabel("Open packet").click();
  await page.mouse.move(0, 0);
  await page.locator(".tray").evaluate(async (tray) => {
    await Promise.all(tray.parentElement.getAnimations({ subtree: true })
      .filter(animation => animation.effect.getTiming().iterations !== Infinity)
      .map(animation => animation.finished));
  });
  for (const width of [350, 440]) {
    await page.setViewportSize({ width, height: 600 });
    const tray = await page.locator(".tray").boundingBox();
    const folder = await page.locator(".wallet").boundingBox();
    for (const card of await cards.all()) {
      const rect = await card.boundingBox();
      assert.ok(rect.y >= tray.y);
      assert.ok(rect.y + rect.height <= tray.y + tray.height,
        `Card bottom ${rect.y + rect.height} exceeds tray bottom ${tray.y + tray.height}`);
      assert.ok(rect.y + rect.height <= folder.y);
    }
  }
});

test("folder keeps its proportions across panel heights and open states", async (t) => {
  const { page } = await openPanel(t, 360, 600);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const wallet = page.locator(".wallet");
  await dropPacketImage(page, (await syntheticImages(page))[0]);
  for (const height of [600, 960]) {
    await page.setViewportSize({ width: 360, height });
    for (const open of [false, true]) {
      if (open) await wallet.click();
      await page.mouse.move(0, 0);
      const { width, height: h } = await wallet.boundingBox();
      assert.ok(Math.abs(width / h - 8 / 7) < 0.01, `${width} × ${h}`);
      if (open) await wallet.click();
    }
  }
});

test("folder votes once per product, ignores plain backgrounds and recolors on removal", async (t) => {
  const { page, network, errors } = await openPanel(t, 360, 820);
  const photos = await page.evaluate(() => ["red", "red", "blue"].map((color, i) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 160;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 160, 160);
    ctx.fillStyle = color;
    ctx.fillRect(55 - i * 3, 18, 50 + i * 6, 124);
    return canvas.toDataURL();
  }));
  const wallet = page.locator(".wallet");
  const waitColor = (expected) => page.waitForFunction(color =>
    document.querySelector(".wallet").style.getPropertyValue("--folder-color") === color, expected);
  for (const [i, photo] of photos.entries()) {
    await dropPacketImage(page, photo);
    await wallet.locator(".folder-fan img").nth(i).waitFor();
  }
  await waitColor("#ff706b");
  await page.reload();
  await waitColor("#ff706b");
  await wallet.click();
  await page.getByLabel("Remove item 3").click();
  await waitColor("#639fff");
  await page.getByLabel("Remove item 2").click();
  await page.getByLabel("Remove item 1").click();
  await waitColor("");
  assert.equal(network.length, 0);
  assert.deepEqual(errors, []);
});

test("folder floats photos, respects reduced motion and restores focus on Escape", async (t) => {
  const { page, errors } = await openPanel(t);
  const toggle = page.getByLabel("Open packet");
  await toggle.click();
  await page.getByText("Add or drop an image into My packet.").waitFor();
  await toggle.click();
  await dropPacketImage(page, (await syntheticImages(page))[0]);
  await toggle.click();
  await page.mouse.move(0, 0);
  const card = page.locator(".tray .card");
  await page.waitForFunction(() => {
    const photo = document.querySelector(".tray .card");
    return Math.abs(parseFloat(photo.style.translate)) > 0.1;
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => !document.querySelector(".tray .card").style.translate);
  await page.getByLabel("Apply item 1").press("Escape");
  await card.waitFor({ state: "hidden" });
  assert.ok(await toggle.evaluate((el) => el === document.activeElement));
  await toggle.press("Enter");
  await page.getByLabel("Remove item 1").click();
  await page.getByText("Add or drop an image into My packet.").waitFor();
  assert.deepEqual(errors, []);
});

test("upload icon retains its light surface during and after hover", async (t) => {
  const { page, errors } = await openPanel(t);
  const orb = page.locator(".upload-orb");
  await page.mouse.move(0, 0);
  await orb.waitFor();
  const { x, y } = await orb.boundingBox();
  const capture = () => page.screenshot({
    animations: "disabled",
    clip: { x: x + 10, y: y + 10, width: 38, height: 38 },
  });
  const initial = await capture();
  for (let pass = 0; pass < 2; pass++) {
    await orb.hover();
    await page.waitForTimeout(500);
    const hovered = await capture();
    await page.mouse.move(0, 0);
    const restored = await capture();
    assert.ok(restored.equals(initial), "Hover permanently changed the upload icon");
    assert.ok(hovered.equals(initial), "Hover replaced the upload surface");
  }
  assert.deepEqual(errors, []);
});

test("packet previews are local, double-click is safe with or without a model", async (t) => {
  const { page, network } = await openPanel(t, 360, 820);
  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  const images = await syntheticImages(page);

  assert.equal(await page.getByRole("heading", { name: "Model" }).count(), 0);
  assert.equal(
    await page.getByRole("button", { name: "Upload a model" }).count(),
    1,
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: resolve(evidence, "empty-360.png") });
  await page.setViewportSize({ width: 400, height: 860 });
  await page.waitForTimeout(150);
  await page.screenshot({ path: resolve(evidence, "empty-400.png") });
  await dropPacketImage(page, images[0]);
  await page.getByLabel("Open packet").click();

  await page.getByLabel("Apply item 1").dblclick();
  await page.getByRole("dialog").waitFor();
  await page.getByRole("heading", { name: "Preview", exact: true }).waitFor();
  await page
    .getByText("Your original stays in My packet.", { exact: true })
    .waitFor();
  assert.equal(network.length, 0);
  assert.equal(await page.getByRole("alert").count(), 0);
  await page.setViewportSize({ width: 360, height: 820 });
  await page.waitForTimeout(350);
  const previewPhoto = await page
    .locator(".inspector-photo-frame")
    .boundingBox();
  assert.ok(previewPhoto && previewPhoto.width > 0.78 * 360);
  await page.screenshot({ path: resolve(evidence, "preview-360.png") });
  await page.setViewportSize({ width: 400, height: 860 });
  await page.waitForTimeout(150);
  await page.screenshot({ path: resolve(evidence, "preview-400.png") });
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(
    await page.evaluate(() =>
      document.activeElement?.getAttribute("aria-label"),
    ),
    "Apply item 1",
  );
  await page.getByRole("button", { name: "Preview item 1" }).click();
  await page.getByRole("dialog").waitFor();
  assert.equal(network.length, 0);
  await page.getByRole("button", { name: "Close preview" }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });

  await uploadModel(page);
  await page.getByAltText("Model photo").waitFor();
  const apply = page.getByLabel("Apply item 1");
  const stageBefore = await page.locator(".canvas").boundingBox();
  await apply.click();
  await page.getByText("Render scene", { exact: true }).waitFor();
  const stageSelected = await page.locator(".canvas").boundingBox();
  await page.waitForTimeout(350);
  const stageAfter = await page.locator(".canvas").boundingBox();
  assert.ok(
    stageBefore &&
      stageSelected &&
      stageAfter &&
      Math.abs(stageAfter.y - stageBefore.y) < 1 &&
      Math.abs(stageAfter.y - stageSelected.y) < 1,
  );
  assert.equal(await apply.isDisabled(), false);
  await apply.dblclick();
  await page.getByRole("dialog").waitFor();
  assert.equal(network.length, 0);
  assert.equal(await page.getByRole("alert").count(), 0);
  await page.getByRole("button", { name: "Close preview" }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.deepEqual(network, []);
});

test("full-body packet photos can become the model without any request", async (t) => {
  const { page, network, errors } = await openPanel(t, 360, 820);
  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  const [garment] = await syntheticImages(page);
  const add = page.getByRole("button", { name: "Add as model", exact: true });
  // Newest first: full body, cropped at the waist, garment only.
  for (const src of [garment, await drawnPerson(page, 300), await drawnPerson(page)])
    await dropPacketImage(page, src);
  await page.getByLabel("Apply item 3").waitFor({ state: "attached" });
  await page.getByLabel("Open packet").click();

  for (const [item, person] of [
    [2, "partial"],
    [3, "none"],
  ]) {
    await page.getByRole("button", { name: `Preview item ${item}` }).click();
    await page.locator(`.inspector-photo-frame[data-person="${person}"]`).waitFor();
    assert.equal(await add.count(), 0);
    await page.getByRole("button", { name: "Close preview" }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  }

  await page.getByRole("button", { name: "Preview item 1" }).click();
  const extract = page.getByRole("button", { name: "Extract objects" });
  await page.waitForTimeout(300);
  const before = await extract.boundingBox();
  await add.waitFor();
  // A paid button must not move under the pointer when this one appears.
  assert.deepEqual(await extract.boundingBox(), before);
  await page.screenshot({ path: resolve(evidence, "preview-person.png") });
  const src = await page.getByAltText("Enlarged packet item").getAttribute("src");
  await add.click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await page.getByAltText("Model photo").getAttribute("src"), src);
  assert.equal(await page.getByLabel(/^Apply item/).count(), 3);
  assert.deepEqual(network, []);
  assert.deepEqual(errors, []);
});

test("only photos of people can become the model, however they arrive", async (t) => {
  const { page, worker, network, errors } = await openPanel(t);
  const [garment] = await syntheticImages(page);
  // Trousers fill the frame like a pair of legs, so check them specifically.
  const trousers = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 424;
    canvas.height = 568;
    const g = canvas.getContext("2d");
    g.fillStyle = "#f0f0f0";
    g.fillRect(0, 0, 424, 568);
    g.fillStyle = "#b3aeb5";
    g.fill(
      new Path2D(
        "M130 26H296L314 200 298 542H218L212 240 206 542H128L112 200Z",
      ),
    );
    return canvas.toDataURL("image/png");
  });
  const photo = page.getByAltText("Model photo");
  const refused = async () => {
    const alert = page
      .getByRole("alert")
      .filter({ hasText: "No person found in that photo." });
    await alert.waitFor();
    await alert.getByLabel("Dismiss").click();
  };
  const upload = (src) =>
    page.getByLabel("Model file").setInputFiles(asFile(src));
  const drop = (src) =>
    page.locator(".canvas").evaluate((canvas, src) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData("text/html", `<img src="${src}">`);
      canvas.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
    }, src);
  // The same hand-off the right-click menu uses.
  const rightClick = async (src) => {
    const id = await page.evaluate(
      async () => (await chrome.windows.getCurrent()).id,
    );
    await worker.evaluate(
      async ({ id, src }) => {
        await chrome.storage.session.set({
          [`capture:${id}:test`]: { url: src, model: true },
        });
        await chrome.runtime.sendMessage("capture").catch(() => {});
      },
      { id, src },
    );
  };
  for (const add of [upload, drop, rightClick]) {
    await add(trousers);
    await refused();
    assert.equal(await photo.count(), 0);
  }
  await page.getByText("Drop a model here").waitFor();

  await rightClick(await drawnPerson(page));
  await photo.waitFor();
  const model = await photo.getAttribute("src");
  await upload(garment);
  await refused();
  assert.equal(await photo.getAttribute("src"), model);
  assert.deepEqual(network, []);
  assert.deepEqual(errors, []);
});

test("object inventory requires both keys and malformed Muse JSON never reaches fal", async (t) => {
  const missing = await openPanel(t);
  const images = await syntheticImages(missing.page);
  await dropPacketImage(missing.page, images[0]);
  await missing.page.getByLabel("Open packet").click();
  await missing.page.getByLabel("Apply item 1").dblclick();
  await missing.page.getByRole("dialog").waitFor();
  await missing.page.getByRole("button", { name: "Extract objects" }).click();
  await missing.page
    .getByRole("alert")
    .filter({ hasText: "Add both your Meta Model and fal.ai API keys" })
    .waitFor();
  assert.equal(missing.network.length, 0);
  await missing.page.getByRole("button", { name: "Open Settings" }).click();
  await missing.page.locator("#fal-key").waitFor({ state: "visible" });
  assert.equal(missing.network.length, 0);

  const malformed = await openPanel(t);
  const malformedImages = await syntheticImages(malformed.page);
  await dropPacketImage(malformed.page, malformedImages[0]);
  const keys = await saveTestKeys(malformed.page);
  let museRequests = 0;
  let falRequests = 0;
  await malformed.page.route("https://api.meta.ai/**", async (route) => {
    museRequests++;
    assert.equal(
      route.request().headers().authorization,
      `Bearer ${keys.museKey}`,
    );
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        choices: [
          {
            message: {
              content:
                '```json\n{"items":[{"name":"","detail":"missing name","inferred":false}]}\n```',
            },
          },
        ],
      }),
    });
  });
  await malformed.page.route("https://fal.run/**", async (route) => {
    falRequests++;
    await route.fulfill({ status: 500, body: "Should not be called." });
  });
  await malformed.page.getByLabel("Open packet").click();
  await malformed.page.getByLabel("Apply item 1").dblclick();
  await malformed.page.getByRole("dialog").waitFor();
  await malformed.page.getByRole("button", { name: "Extract objects" }).click();
  await malformed.page
    .getByRole("alert")
    .filter({ hasText: "unusable inventory" })
    .waitFor();
  assert.equal(museRequests, 1);
  assert.equal(falRequests, 0);
  assert.equal(
    new URL(malformed.network[0].url()).origin,
    "https://api.meta.ai",
  );
  assert.deepEqual(malformed.errors, []);
});

test("five-piece extraction confirms each fal edit, preserves partial success and saves once", async (t) => {
  const { page, network, errors } = await openPanel(t, 360, 820);
  const evidence = resolve(".wxt/vton-polish-evidence");
  mkdirSync(evidence, { recursive: true });
  const images = await syntheticImages(page);
  const sourceFixture = images[0];
  await dropPacketImage(page, sourceFixture);
  const keys = await saveTestKeys(page);
  await uploadModel(page);

  const pieces = [
    {
      name: "Silk scarf",
      detail: "Ivory silk scarf tied at the neck with a short draped tail",
      inferred: false,
    },
    {
      name: "Espresso wool coat",
      detail: "Long dark brown wool coat with a double-breasted front",
      inferred: false,
    },
    {
      name: "Gold chain belt",
      detail: "Fine gold chain at the waist, partly hidden beneath the coat",
      inferred: true,
    },
    {
      name: "Tortoiseshell sunglasses",
      detail: "Dark amber eyewear resting above the eyes",
      inferred: false,
    },
    {
      name: "Oxblood shoulder bag",
      detail: "Small oxblood leather bag carried at the left hip",
      inferred: false,
    },
  ];
  const providerOrder = [];
  const museCalls = [];
  const falCalls = [];
  let sourcePhoto = "";
  let beltFailed = false;
  await page.route("https://api.meta.ai/**", async (route) => {
    const request = route.request();
    const body = request.postDataJSON();
    assert.equal(request.url(), "https://api.meta.ai/v1/chat/completions");
    assert.equal(request.headers().authorization, `Bearer ${keys.museKey}`);
    assert.equal(body.model, "muse-ember-1.1");
    assert.ok(!JSON.stringify(body).includes(keys.museKey));
    const content = body.messages[1].content;
    if (content.at(-1)?.text === "Inventory the products in the first image.") {
      providerOrder.push("muse-inventory");
      museCalls.push(body);
      assert.match(body.messages[0].content, /Inventory every distinct/);
      assert.equal(content.length, 2);
      assert.equal(content[0].type, "image_url");
      assert.equal(
        content[0].image_url.url.startsWith("data:image/jpeg;base64,"),
        true,
      );
      sourcePhoto = content[0].image_url.url;
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          choices: [
            {
              message: {
                content: `\`\`\`json\n${JSON.stringify({ items: [...pieces, { ...pieces[0] }] })}\n\`\`\``,
              },
            },
          ],
        }),
      });
      return;
    }
    providerOrder.push("muse-tryon");
    museCalls.push(body);
    assert.equal(
      body.messages[1].content.filter((part) => part.type === "image_url")
        .length,
      2,
    );
    assert.equal(
      body.messages[0].content.includes("first image is the person"),
      true,
    );
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        choices: [
          {
            message: {
              content:
                '{"mode":"Wear","prompt":"Dress the first image in the second image garment with natural folds and lighting."}',
            },
          },
        ],
      }),
    });
  });
  await page.route("https://fal.run/**", async (route) => {
    const request = route.request();
    const body = request.postDataJSON();
    falCalls.push(body);
    assert.equal(
      request.url(),
      "https://fal.run/blackforestlabs/flux-3/klein/edit-image",
    );
    assert.equal(request.headers().authorization, `Key ${keys.falKey}`);
    assert.equal(body.num_images, 1);
    assert.equal(body.sync_mode, true);
    assert.equal(body.output_format, "png");
    assert.equal(body.enable_safety_checker, true);
    assert.ok(!JSON.stringify(body).includes(keys.falKey));
    if (body.image_urls.length === 1) {
      providerOrder.push("fal-isolate");
      assert.equal(body.image_urls[0], sourcePhoto);
      assert.match(
        body.prompt,
        /^A clean studio product photograph of only the /,
      );
      assert.match(
        body.prompt,
        /Reconstruct hidden or cropped sections plausibly/,
      );
      const callNumber = falCalls.filter(
        (call) => call.image_urls.length === 1,
      ).length;
      const pieceIndex = pieces.findIndex((piece) =>
        body.prompt.includes(piece.name),
      );
      if (callNumber === 3 && !beltFailed) {
        beltFailed = true;
        await route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({
            images: [
              {
                url: images[pieceIndex + 2],
                has_nsfw_concepts: [true],
              },
            ],
          }),
        });
        return;
      }
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          images: [{ url: images[pieceIndex + 2] }],
        }),
      });
      return;
    }
    providerOrder.push("fal-tryon");
    assert.equal(body.image_urls.length, 2);
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ images: [{ url: images[5] }] }),
    });
  });

  await page.getByLabel("Open packet").click();
  await page.getByLabel("Apply item 1").dblclick();
  await page.getByRole("dialog").waitFor();
  await page.setViewportSize({ width: 360, height: 820 });
  await page.waitForTimeout(300);
  const previewPhoto = await page
    .locator(".inspector-photo-frame")
    .boundingBox();
  assert.ok(previewPhoto && previewPhoto.width > 0.78 * 360);
  await page.screenshot({
    path: resolve(evidence, "inventory-preview-360.png"),
  });
  await page.setViewportSize({ width: 400, height: 860 });
  await page.waitForTimeout(150);
  await page.screenshot({
    path: resolve(evidence, "inventory-preview-400.png"),
  });
  await page.getByRole("button", { name: "Extract objects" }).click();
  await page.getByText("5 pieces", { exact: true }).waitFor();
  assert.equal(await page.locator(".piece-row").count(), 5);
  assert.equal(await page.getByText("Estimated details").count(), 1);
  const details = page.locator(".piece-details").first();
  await details.locator("summary").click();
  assert.equal(await details.evaluate((node) => node.open), true);
  await page.getByText("5 selected", { exact: true }).waitFor();
  await details.locator("summary").press("Enter");
  assert.equal(await details.evaluate((node) => node.open), false);
  assert.equal(await page.locator(".packet-drop-target").count(), 0);
  assert.equal(
    await page.getByRole("button", { name: /Save selected/ }).count(),
    0,
  );
  await page.getByRole("button", { name: "Clear selection" }).click();
  await page.getByText("0 selected", { exact: true }).waitFor();
  assert.equal(falCalls.length, 0);
  await page.getByRole("button", { name: "Select all" }).click();
  await page.getByText("5 selected", { exact: true }).waitFor();
  assert.equal(museCalls.length, 1);
  assert.equal(falCalls.length, 0);
  assert.equal(providerOrder.join(","), "muse-inventory");

  await page.setViewportSize({ width: 360, height: 600 });
  const shortDialog = await page.locator(".inspector-dialog").boundingBox();
  const shortFooter = await page.locator(".inspector-footer").boundingBox();
  assert.ok(
    shortDialog &&
      shortFooter &&
      shortFooter.y >= shortDialog.y &&
      shortFooter.y + shortFooter.height <= shortDialog.y + shortDialog.height,
  );
  assert.ok(
    (await page.locator(".piece-list").evaluate((list) => list.clientHeight)) >
      0,
  );
  await page.screenshot({
    path: resolve(evidence, "inventory-review-360x600.png"),
  });
  await page.setViewportSize({ width: 360, height: 820 });
  await page.waitForTimeout(180);

  const resultsDialog = await page.locator(".inspector-dialog").boundingBox();
  assert.ok(
    resultsDialog &&
      resultsDialog.y >= 0 &&
      resultsDialog.y + resultsDialog.height <= 820,
  );
  await page.screenshot({
    path: resolve(evidence, "inventory-review-360.png"),
  });
  await page.setViewportSize({ width: 400, height: 860 });
  await page.waitForTimeout(150);
  await page.screenshot({
    path: resolve(evidence, "inventory-review-400.png"),
  });
  await page.getByText(/Potential fal\.ai charges: 5 image edits/).waitFor();
  const generate = page.getByRole("button", { name: "Generate 5 images" });
  assert.match(
    await generate.getAttribute("data-agent-confirm"),
    /5 image edits/,
  );
  assert.equal(falCalls.length, 0);
  await generate.click();
  await page.getByText("5 images processed.", { exact: true }).waitFor();
  assert.equal(
    falCalls.filter((call) => call.image_urls.length === 1).length,
    5,
  );
  await page
    .getByRole("alert")
    .filter({ hasText: "fal.ai flagged this image" })
    .waitFor();
  assert.equal(await page.getByText(/Failed · select to retry/).count(), 1);
  assert.equal(await page.getByText(/Ready · drag to packet/).count(), 4);

  const retry = page.getByRole("button", { name: "Retry 1 missing image" });
  assert.match(
    await retry.getAttribute("data-agent-confirm"),
    /Potential fal\.ai charges: 1 image edit/,
  );
  await retry.click();
  await page.getByText("1 image processed.", { exact: true }).waitFor();
  assert.equal(
    falCalls.filter((call) => call.image_urls.length === 1).length,
    6,
  );
  assert.equal(await page.getByText(/Failed · select to retry/).count(), 0);
  assert.equal(await page.locator(".piece-row img").count(), 5);
  await page
    .locator(".piece-row img")
    .evaluateAll((imgs) =>
      Promise.all(imgs.map((image) => image.decode().catch(() => undefined))),
    );
  await page.waitForTimeout(150);

  await page.setViewportSize({ width: 360, height: 820 });
  const isolatedDialog = await page.locator(".inspector-dialog").boundingBox();
  const stickyFooter = await page.locator(".inspector-footer").boundingBox();
  const statusRow = await page.locator(".inventory-progress").boundingBox();
  assert.ok(
    isolatedDialog &&
      stickyFooter &&
      stickyFooter.y >= isolatedDialog.y &&
      stickyFooter.y + stickyFooter.height <=
        isolatedDialog.y + isolatedDialog.height,
  );
  assert.ok(
    isolatedDialog &&
      statusRow &&
      statusRow.y >= isolatedDialog.y &&
      statusRow.y + statusRow.height <=
        isolatedDialog.y + isolatedDialog.height,
  );
  assert.ok(
    (await page.locator(".piece-list").evaluate((list) => list.clientHeight)) >
      0,
  );
  await page.screenshot({
    path: resolve(evidence, "isolated-results-360.png"),
  });
  await page.setViewportSize({ width: 400, height: 860 });
  await page.waitForTimeout(150);
  await page.screenshot({
    path: resolve(evidence, "isolated-results-400.png"),
  });

  await page.getByRole("button", { name: "Select Gold chain belt" }).click();
  await page
    .getByRole("button", { name: "Select Tortoiseshell sunglasses" })
    .click();
  await page
    .getByRole("button", { name: "Select Oxblood shoulder bag" })
    .click();
  await page
    .locator(".piece-row")
    .nth(0)
    .locator("img")
    .dragTo(page.locator(".packet-drop-target"));
  await page
    .getByRole("status")
    .filter({ hasText: "Saved 2 images to My packet." })
    .waitFor();
  await page.getByText("0 selected", { exact: true }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Select Silk scarf" }).isDisabled(),
    true,
  );
  await page
    .getByRole("button", { name: "Select Oxblood shoulder bag" })
    .click();
  const saveOne = page.getByRole("button", { name: "Save selected · 1" });
  await saveOne.focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("status")
    .filter({ hasText: "Saved 1 image to My packet." })
    .waitFor();
  await page.getByText("0 selected", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Save selected · 0" }).waitFor();
  assert.equal(await page.locator(".tray .card").count(), 4);
  assert.equal(providerOrder.length, 7);

  await page.setViewportSize({ width: 360, height: 820 });
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByText("Close packet", { exact: true }).waitFor();
  await page.waitForTimeout(240);
  await page.screenshot({ path: resolve(evidence, "packet-360.png") });
  await page.setViewportSize({ width: 400, height: 860 });
  await page.waitForTimeout(150);
  await page.screenshot({ path: resolve(evidence, "packet-400.png") });
  await page.getByLabel("Open packet").click();
  await page.getByText("Open packet", { exact: true }).waitFor();
  await page.waitForTimeout(220);
  await page.screenshot({ path: resolve(evidence, "packet-closed-400.png") });
  await page.setViewportSize({ width: 360, height: 820 });
  await page.waitForTimeout(150);
  await page.screenshot({ path: resolve(evidence, "packet-closed-360.png") });
  await page.setViewportSize({ width: 400, height: 860 });
  await page.waitForTimeout(150);
  await page.getByLabel("Open packet").click();
  await page.locator(".tray .card").first().waitFor();
  const packetSources = await page
    .locator(".tray .card img")
    .evaluateAll((imgs) => imgs.map((image) => image.getAttribute("src")));
  assert.equal(packetSources.length, 4);
  assert.equal(new Set(packetSources).size, 4);
  assert.ok(packetSources.includes(sourcePhoto));
  await page.reload();
  await page.getByText("Drop a model here").waitFor();
  await page.getByLabel("Open packet").click();
  await page.locator(".tray .card").first().waitFor();
  assert.equal(await page.locator(".tray .card").count(), 4);
  await uploadModel(page);
  await page.getByLabel("Apply item 1").waitFor();
  await page.getByLabel("Apply item 1").click();
  await page.getByText("Render scene", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Render scene" }).click();
  await page.getByAltText("Edited scene").waitFor();

  assert.equal(museCalls.length, 2);
  assert.equal(
    falCalls.filter((call) => call.image_urls.length === 1).length,
    6,
  );
  assert.equal(
    falCalls.filter((call) => call.image_urls.length === 2).length,
    1,
  );
  assert.deepEqual(providerOrder, [
    "muse-inventory",
    "fal-isolate",
    "fal-isolate",
    "fal-isolate",
    "fal-isolate",
    "fal-isolate",
    "fal-isolate",
    "muse-tryon",
    "fal-tryon",
  ]);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    400,
  );
  for (const request of network) {
    const origin = new URL(request.url()).origin;
    assert.ok(["https://fal.run", "https://api.meta.ai"].includes(origin));
    assert.ok(!request.url().includes(keys.falKey));
    assert.ok(!request.url().includes(keys.museKey));
  }
  assert.deepEqual(errors, []);
});

test("closing during object generation prevents the next fal request", async (t) => {
  const { page, network, errors } = await openPanel(t);
  const images = await syntheticImages(page);
  await dropPacketImage(page, images[0]);
  const keys = await saveTestKeys(page);
  let falCalls = 0;
  let signalFalStarted;
  const falStarted = new Promise((resolve) => {
    signalFalStarted = resolve;
  });
  await page.route("https://api.meta.ai/**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        choices: [
          {
            message: {
              content:
                '{"items":[{"name":"Silk scarf","detail":"Ivory silk scarf tied at the neck with a short draped tail","inferred":false},{"name":"Espresso wool coat","detail":"Long dark brown wool coat with a double-breasted front","inferred":false},{"name":"Gold chain belt","detail":"Fine gold chain at the waist beneath the coat","inferred":true}]}',
            },
          },
        ],
      }),
    }),
  );
  await page.route("https://fal.run/**", async (route) => {
    falCalls++;
    if (falCalls === 1) signalFalStarted();
    assert.equal(route.request().headers().authorization, `Key ${keys.falKey}`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    try {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ images: [{ url: images[3] }] }),
      });
    } catch {
      // The dialog's abort signal can close the in-flight mock route.
    }
  });
  await page.getByLabel("Open packet").click();
  await page.getByLabel("Apply item 1").dblclick();
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: "Extract objects" }).click();
  await page.getByText("3 pieces", { exact: true }).waitFor();
  await page.getByText(/Stop prevents future requests/).waitFor();
  await page.getByRole("button", { name: "Generate 3 images" }).click();
  await falStarted;
  assert.equal(falCalls, 1);
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.waitForTimeout(800);
  assert.equal(falCalls, 1);
  assert.equal(
    network.filter((request) => request.url().startsWith("https://fal.run/"))
      .length,
    1,
  );
  assert.deepEqual(errors, []);
});

test("Stop keeps completed images, saves them, and prevents queued requests", async (t) => {
  const { page, network, errors } = await openPanel(t);
  const images = await syntheticImages(page);
  await dropPacketImage(page, images[0]);
  const keys = await saveTestKeys(page);
  let falCalls = 0;
  let signalSecondStarted;
  let releaseSecond;
  const secondStarted = new Promise((resolve) => {
    signalSecondStarted = resolve;
  });
  const secondRelease = new Promise((resolve) => {
    releaseSecond = resolve;
  });
  await page.route("https://api.meta.ai/**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        choices: [
          {
            message: {
              content:
                '{"items":[{"name":"Silk scarf","detail":"Ivory silk scarf tied at the neck with a short draped tail","inferred":false},{"name":"Espresso wool coat","detail":"Long dark brown wool coat with a double-breasted front","inferred":false},{"name":"Gold chain belt","detail":"Fine gold chain at the waist beneath the coat","inferred":true}]}',
            },
          },
        ],
      }),
    }),
  );
  await page.route("https://fal.run/**", async (route) => {
    falCalls++;
    assert.equal(route.request().headers().authorization, `Key ${keys.falKey}`);
    if (falCalls === 1) {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ images: [{ url: images[3] }] }),
      });
      return;
    }
    if (falCalls === 2) signalSecondStarted();
    await secondRelease;
    try {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ images: [{ url: images[4] }] }),
      });
    } catch {
      // The request may already have been aborted by Stop.
    }
  });
  await page.getByLabel("Open packet").click();
  await page.getByLabel("Apply item 1").dblclick();
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: "Extract objects" }).click();
  await page.getByText("3 pieces", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Generate 3 images" }).click();
  await secondStarted;
  await page.locator(".inventory-progress .piece-loader canvas").waitFor();
  await page
    .getByText("Creating 2 of 3: Espresso wool coat", { exact: true })
    .waitFor();
  assert.equal(falCalls, 2);
  assert.equal(
    await page.getByRole("button", { name: "Stop generation" }).count(),
    1,
  );
  assert.equal(
    await page.getByRole("button", { name: /Generate|Retry/ }).count(),
    0,
  );
  assert.equal(await page.getByText("Ready · drag to packet").count(), 1);
  await page
    .getByText("Closing discards unsaved images.", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Stop generation" }).click();
  assert.equal(await page.locator(".piece-loader").count(), 0);
  releaseSecond();
  await page
    .getByText("Stopped. Completed images are still available to save.", {
      exact: true,
    })
    .waitFor();
  assert.equal(
    await page.getByText("Not generated yet", { exact: true }).count(),
    2,
  );
  await page
    .getByText("Closing discards unsaved images.", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Save selected · 1" }).waitFor();
  await page.waitForTimeout(150);
  assert.equal(falCalls, 2);
  await page.getByRole("button", { name: "Save selected · 1" }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "Saved 1 image to My packet." })
    .waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Select Silk scarf" }).isDisabled(),
    true,
  );
  assert.equal(
    network.filter((request) => request.url().startsWith("https://fal.run/"))
      .length,
    2,
  );
  assert.deepEqual(errors, []);
});
