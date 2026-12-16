import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { setPagePicker } from "./src/image-picker.ts";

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

const bothKeys = {
  "atelier.falKey": "good-fal",
  "atelier.museKey": "good-muse",
};

async function openSidebar(
  t,
  width = 380,
  height = 820,
  stored = { "atelier.setup": "skipped" },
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
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => {
    globalThis.__UI_SDK_STRICT__ = true;
  });
  await page.setViewportSize({ width, height });
  await page.goto(new URL("/sidepanel.html", worker.url()).href);
  if (stored["atelier.setup"] === "skipped" || (stored["atelier.falKey"] && stored["atelier.museKey"])) {
    await page.getByRole("button", { name: "Add your full-body photo" }).waitFor();
  }
  return { context, page, worker, network, errors };
}

test("image picker reports unavailable page access without leaving its button active", async (t) => {
  const { page, errors, network } = await openSidebar(t);
  const picker = page.getByRole("button", { name: "Pick an image from this page", exact: true });
  await picker.click();
  await page.getByText(/Open a regular webpage/).waitFor();
  assert.equal(await picker.getAttribute("aria-pressed"), "false");
  assert.deepEqual(errors, []);
  assert.equal(network.length, 0);
});

test("image picker outlines hovered images and cleans up on Escape and repeated activation", async (t) => {
  const { page, errors, network } = await openSidebar(t);
  await page.evaluate(setPagePicker, true);
  await page.evaluate(setPagePicker, true);
  const host = page.locator("[data-atelier-picker]");
  assert.equal(await host.count(), 1);
  const image = page.getByAltText("VTON", { exact: true });
  await image.hover();
  const outline = host.locator("div").first();
  await outline.waitFor({ state: "visible" });
  assert.deepEqual(await outline.boundingBox(), await image.boundingBox());
  await page.getByRole("button", { name: "Settings", exact: true }).hover();
  await outline.waitFor({ state: "hidden" });
  await page.keyboard.press("Escape");
  assert.equal(await host.count(), 0);
  await page.evaluate(setPagePicker, true);
  await page.evaluate(setPagePicker, false);
  assert.equal(await host.count(), 0);
  assert.deepEqual(errors, []);
  assert.equal(network.length, 0);
});

test("image picker requests host access on a webpage and clicks to pick an image", async (t) => {
  const { page, errors, network } = await openSidebar(t, 380, 820, bothKeys);
  const dressSrc = await syntheticGarment(page, "#0d9488");
  await page.getByRole("button", { name: "Wear item 1" }).waitFor();

  // Simulate a regular webpage tab where activeTab is absent until optional permission is granted.
  await page.evaluate(() => {
    let granted = false;
    chrome.tabs.query = async () => [
      { id: 4242, url: granted ? "https://shop.example/dress" : undefined },
    ];
    chrome.permissions.contains = async () => granted;
    chrome.permissions.request = async ({ origins }) => {
      if (origins.includes("https://*/*")) {
        granted = true;
        return true;
      }
      return false;
    };
    chrome.scripting.executeScript = async () => {
      if (!granted) throw new Error("Cannot access contents of the page.");
      return [];
    };
  });

  const picker = page.getByRole("button", { name: "Pick an image from this page", exact: true });
  await picker.click();
  await page.getByText(/Click an image on the page to add it/).waitFor();
  assert.equal(await picker.getAttribute("aria-pressed"), "true");

  // Verify setPagePicker click capture stops navigation, removes overlay, and emits picked URL.
  const rect = await page.evaluate(async (garmentUrl) => {
    const link = document.createElement("a");
    link.href = "#should-not-navigate";
    let navigated = false;
    link.addEventListener("click", (e) => {
      e.preventDefault();
      navigated = true;
    });
    const img = document.createElement("img");
    img.src = garmentUrl;
    img.style.cssText = "position:fixed;top:40px;left:40px;width:80px;height:100px;z-index:99999";
    link.append(img);
    document.body.append(link);
    await img.decode();
    let sent;
    const origSend = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = async (msg) => {
      sent = msg;
      return origSend(msg).catch(() => {});
    };
    window.__pickerLink = {
      check: () => ({ navigated, sent }),
      cleanup: () => {
        link.remove();
        chrome.runtime.sendMessage = origSend;
      },
    };
    const r = img.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, dressSrc);

  await page.evaluate(setPagePicker, true);
  await page.mouse.move(rect.x + 20, rect.y + 20);
  await page.locator("[data-atelier-picker] div").first().waitFor({ state: "visible" });
  await page.mouse.click(rect.x + 20, rect.y + 20);
  assert.equal(await page.locator("[data-atelier-picker]").count(), 0);
  const result = await page.evaluate(() => {
    const res = window.__pickerLink.check();
    window.__pickerLink.cleanup();
    return res;
  });
  assert.equal(result.navigated, false, "Picker click must block underlying link navigation");
  assert.equal(result.sent?.type, "atelier-picker-picked");
  assert.equal(result.sent?.url, dressSrc);

  assert.deepEqual(errors, []);
  assert.equal(network.length, 0);
});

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

async function syntheticGarment(page, color = "#9f3a4e") {
  return page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 300;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#efe5d8";
    ctx.fillRect(0, 0, 240, 300);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(76, 45);
    ctx.lineTo(164, 45);
    ctx.lineTo(193, 271);
    ctx.quadraticCurveTo(120, 288, 47, 271);
    ctx.closePath();
    ctx.fill();
    return canvas.toDataURL("image/png");
  }, color);
}

const asFile = (src, name = "photo.png") => ({
  name,
  mimeType: "image/png",
  buffer: Buffer.from(src.split(",")[1], "base64"),
});

const noOverflow = async (page) =>
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    page.viewportSize().width,
  );

// ---------------------------------------------------------------------------
// 1. Calm Fixed Studio at rest (zero chat clutter, zero overflow)
// ---------------------------------------------------------------------------
for (const width of [320, 380, 440]) {
  test(`calm fixed studio opens cleanly with sample dress and zero overflow (${width}px)`, async (t) => {
    const { page, network, errors } = await openSidebar(t, width, 800, bothKeys);
    await page.emulateMedia({ reducedMotion: "reduce" });

    // Fixed studio elements present
    await page.getByRole("button", { name: "Add your photo" }).waitFor();
    await page.getByRole("button", { name: "Wear item 1" }).waitFor();
    await page.getByRole("button", { name: "Open Stylist tools" }).waitFor();

    // No permanent chat box on main screen
    assert.equal(await page.getByLabel("Ask Stylist").count(), 0);
    // Contextual history pill hidden at 0 renders
    assert.equal(await page.locator(".stage-bl").count(), 0);

    await noOverflow(page);
    assert.equal(network.length, 0);
    assert.deepEqual(errors, []);
  });
}

// ---------------------------------------------------------------------------
// 2. Core Try-On flow + Playful Physics FolderFloat + Before/After & Undo
// ---------------------------------------------------------------------------
test("compact studio keeps actions in view and returns focus after Stylist dismissal", async (t) => {
  const { page, errors } = await openSidebar(t, 320, 560, bothKeys);
  const trigger = page.getByRole("button", { name: "Open Stylist tools" });
  const footer = await page.locator(".vton-footer").boundingBox();
  assert.ok(footer.y + footer.height <= 560);
  await trigger.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Ask Stylist");
  await page.keyboard.press("Escape");
  await page.getByLabel("Ask Stylist").waitFor({ state: "detached" });
  assert.ok(await trigger.evaluate((el) => el === document.activeElement));

  await trigger.click();
  await page.getByRole("button", { name: "Studio theme" }).click();
  const palette = page.getByLabel("Live palette preview");
  await palette.waitFor();
  await page.getByRole("button", { name: "Dark mode", exact: true }).click();
  assert.ok(await palette.evaluate((el) => el.contains(document.activeElement)));
  await page.getByLabel("Close Stylist").click();
  await page.locator(".stylist-sheet").waitFor({ state: "detached" });
  assert.ok(await trigger.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("Control+k");
  await page.getByRole("button", { name: "Studio theme" }).waitFor();
  assert.equal(await palette.count(), 0);
  await page.mouse.click(10, 20);
  await page.locator(".stylist-sheet").waitFor({ state: "detached" });
  assert.ok(await trigger.evaluate((el) => el === document.activeElement));
  await noOverflow(page);
  assert.deepEqual(errors, []);
});

test("wardrobe drags stage one outfit locally, with keyboard removal and a single confirmed render", async (t) => {
  const { page, network, errors } = await openSidebar(t, 320, 640, bothKeys);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const photo = page.getByAltText("Model photo");
  const cards = page.getByRole("group", { name: "Selected for try-on" }).getByRole("button");
  const first = button("Wear item 1");
  const second = button("Wear item 2");
  await first.waitFor();
  await page.getByLabel("Model file").setInputFiles(asFile(await drawnPerson(page)));
  await photo.waitFor();
  await page.getByLabel("Item file").setInputFiles(asFile(await syntheticGarment(page)));
  await second.waitFor();
  assert.ok(await button("Try it on").isDisabled());

  await first.dragTo(photo);
  await cards.first().waitFor();
  await first.dragTo(photo);
  assert.equal(await cards.count(), 1);
  assert.equal(await first.getAttribute("aria-pressed"), "true");
  await second.press("Space");
  await cards.nth(1).waitFor();
  await cards.first().press("Enter");
  assert.equal(await first.getAttribute("aria-pressed"), "false");
  assert.ok(await cards.first().evaluate((el) => document.activeElement === el));
  await button("Clear").press("Enter");
  assert.equal(await cards.count(), 0);
  assert.ok(await second.evaluate((el) => document.activeElement === el));
  assert.ok(await button("Try it on").isDisabled());

  await button("Open wardrobe").click();
  // The drawer covers the photo until the pointer actually starts moving.
  const saved = button("Select saved item 2");
  await saved.hover();
  const target = await photo.boundingBox();
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
  await page.locator('.stage-frame[data-over="item"]').waitFor();
  await page.mouse.up();
  await page.locator(".wardrobe-sheet").waitFor({ state: "detached" });
  await cards.first().waitFor();
  await first.dragTo(photo);
  await cards.nth(1).waitFor();
  const render = button("Try on 2 items");
  assert.ok(await render.getAttribute("data-agent-confirm"));
  assert.equal(network.length, 0);
  await noOverflow(page);

  const sources = await Promise.all([photo, second.locator("img"), first.locator("img")]
    .map((img) => img.getAttribute("src")));
  const result = await syntheticGarment(page, "#2563eb");
  await page.route("https://api.meta.ai/**", fulfillMuse(wearPlan));
  await page.route("https://fal.run/**", (route) =>
    route.fulfill({ json: { images: [{ url: result }] } }),
  );
  await render.click();
  await page.getByAltText("Edited scene").waitFor();
  assert.equal(network.length, 2);
  assert.deepEqual(network[1].postDataJSON().image_urls, sources);
  assert.equal(await cards.count(), 0);
  await second.dragTo(page.getByAltText("Edited scene"));
  await photo.waitFor();
  await cards.first().press("Enter");
  await page.getByAltText("Edited scene").waitFor();
  assert.ok(await second.evaluate((el) => document.activeElement === el));
  assert.deepEqual(errors, []);
});

test("the full clothes row stays usable at the nine-item limit", async (t) => {
  const { page, network, errors } = await openSidebar(t, 320, 560, bothKeys);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const tile = (n) => page.getByRole("button", { name: `Wear item ${n}`, exact: true });
  await tile(1).waitFor();
  await page.getByLabel("Model file").setInputFiles(asFile(await drawnPerson(page)));
  const photo = page.getByAltText("Model photo");
  await photo.waitFor();
  for (let i = 2; i <= 10; i++) {
    const garment = await syntheticGarment(page, `hsl(${i * 30} 40% 42%)`);
    await page.getByLabel("Item file").setInputFiles(asFile(garment));
    await tile(i).waitFor();
  }
  for (let i = 1; i <= 8; i++) await tile(i).press("Enter");
  await tile(10).dragTo(photo);
  await page.getByRole("button", { name: "Try on 9 items" }).waitFor();
  await tile(9).dragTo(photo);
  await page.getByRole("alert").filter({ hasText: "up to 9" }).waitFor();
  assert.equal(await tile(9).getAttribute("aria-pressed"), "false");
  const cards = page.getByRole("group", { name: "Selected for try-on" }).getByRole("button");
  assert.equal(await cards.count(), 9);
  await cards.last().click();
  assert.equal(await tile(10).getAttribute("aria-pressed"), "false");
  await noOverflow(page);
  assert.equal(network.length, 0);
  assert.deepEqual(errors, []);
});

test("clothes rail signals right overflow and slides by arrow, wheel, drag, and scrubber", async (t) => {
  const { page, network, errors } = await openSidebar(t, 380, 820, bothKeys);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const tile = (n) => page.getByRole("button", { name: `Wear item ${n}`, exact: true });
  const next = page.getByRole("button", { name: "Scroll clothes right", exact: true });
  const prev = page.getByRole("button", { name: "Scroll clothes left", exact: true });
  const viewport = page.locator(".clothes-rail__viewport");
  const track = page.locator(".clothes-rail__track");
  const scrubber = page.locator(".clothes-rail__scrubber");

  await tile(1).waitFor();
  assert.equal(await next.count(), 0);
  assert.equal(await prev.count(), 0);
  assert.equal(await scrubber.count(), 0);

  for (let i = 2; i <= 7; i++) {
    const garment = await syntheticGarment(page, `hsl(${i * 42} 46% 44%)`);
    await page.getByLabel("Item file").setInputFiles(asFile(garment));
    await tile(i).waitFor();
  }

  // Overflow cues immediately tell the user more images sit on the right.
  await next.waitFor();
  assert.equal(await viewport.getAttribute("data-more-right"), "true");
  assert.equal(await viewport.getAttribute("data-more-left"), null);
  assert.equal(await prev.count(), 0);
  await scrubber.waitFor();

  // Slide right with the chevron button and reach the end.
  await next.click();
  await prev.waitFor();
  const afterNext = await track.evaluate((el) => el.scrollLeft);
  assert.ok(afterNext > 0, "Clicking right chevron should scroll track right");
  assert.equal(await viewport.getAttribute("data-more-left"), "true");

  await next.click();
  await next.waitFor({ state: "detached" });
  assert.equal(await viewport.getAttribute("data-more-right"), null);

  // Slide back to the start via the interactive scrubber.
  const scrubBox = await scrubber.boundingBox();
  await page.mouse.click(scrubBox.x + 2, scrubBox.y + scrubBox.height / 2);
  await next.waitFor();
  assert.equal(await track.evaluate((el) => Math.round(el.scrollLeft)), 0);

  // Mouse wheel vertical scroll over the rail slides horizontally.
  const trackBox = await track.boundingBox();
  await page.mouse.move(trackBox.x + trackBox.width / 2, trackBox.y + trackBox.height / 2);
  await page.mouse.wheel(0, 160);
  await prev.waitFor();
  const afterWheel = await track.evaluate((el) => el.scrollLeft);
  assert.ok(afterWheel > 0, "Vertical wheel over rail should slide horizontally");

  // Pointer drag on the rail slides smoothly without accidentally selecting a tile.
  await page.mouse.move(trackBox.x + trackBox.width * 0.7, trackBox.y + trackBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(trackBox.x + trackBox.width * 0.25, trackBox.y + trackBox.height / 2, { steps: 8 });
  await page.mouse.up();
  const afterDrag = await track.evaluate((el) => el.scrollLeft);
  assert.ok(afterDrag > afterWheel, "Pointer drag left should slide further right");
  assert.equal(await page.locator(".rail-tile[data-pressed]").count(), 0);

  // Ellipsis button opens a compact options menu without launching the full preview modal.
  await page.mouse.click(scrubBox.x + 2, scrubBox.y + scrubBox.height / 2);
  await page.getByRole("button", { name: "Options for item 1", exact: true }).click();
  const menu = page.getByRole("menu");
  await menu.waitFor();
  assert.equal(await page.locator(".inspector-dialog").count(), 0);
  await menu.getByRole("menuitem", { name: "Select for try-on", exact: true }).click();
  await menu.waitFor({ state: "detached" });
  assert.equal(await tile(1).getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator(".inspector-dialog").count(), 0);

  // Preview full image inside the menu opens the Inspector modal on demand.
  await page.getByRole("button", { name: "Options for item 1", exact: true }).click();
  await menu.getByRole("menuitem", { name: "Preview full image", exact: true }).click();
  await page.locator(".inspector-dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".inspector-dialog").waitFor({ state: "detached" });

  // Inline cross button removes a card directly without opening Wardrobe.
  const removeFirst = page.getByRole("button", { name: "Remove item 1", exact: true });
  assert.equal(await removeFirst.getAttribute("data-agent-hidden"), "");
  await removeFirst.click();
  await tile(7).waitFor({ state: "detached" });
  assert.equal(await page.locator(".rail-tile[data-pressed]").count(), 0);

  await noOverflow(page);
  assert.equal(network.length, 0);
  assert.deepEqual(errors, []);
});

test("cancelled or failed try-ons preserve the selection", async (t) => {
  const { page, errors } = await openSidebar(t, 380, 820, bothKeys);
  await page.getByLabel("Model file").setInputFiles(asFile(await drawnPerson(page)));
  await page.getByAltText("Model photo").waitFor();
  const tile = page.getByRole("button", { name: "Wear item 1" });
  const render = page.getByRole("button", { name: "Try it on" });
  await tile.click();
  const held = Promise.withResolvers();
  await page.route("https://api.meta.ai/**", async (route) => {
    await held.promise;
    await route.fulfill({ status: 500 });
  });
  const started = page.waitForRequest("https://api.meta.ai/**");
  await render.click();
  await started;
  assert.ok(await tile.isDisabled());
  assert.ok(await page.getByRole("button", { name: "Rendering…" }).isDisabled());
  await page.getByRole("button", { name: "Cancel" }).click();
  held.resolve();
  const remove = page.getByRole("button", { name: "Remove item 1 from try-on" });
  await remove.waitFor();
  await render.click();
  await page.locator(".vton-alert").waitFor();
  assert.ok(await remove.isEnabled());
  assert.ok(await render.isEnabled());
  assert.deepEqual(errors, []);
});

test("core try-on, playful physics FolderFloat drawer, before/after split, and undo", async (t) => {
  const { page, network, errors } = await openSidebar(t, 380, 820, bothKeys);
  await page.emulateMedia({ reducedMotion: "reduce" });

  // Non-person upload rejected locally with zero network
  const dressSrc = await syntheticGarment(page);
  await page.getByLabel("Model file").setInputFiles(asFile(dressSrc, "dress.png"));
  await page.getByRole("alert").filter({ hasText: "No person found" }).waitFor();
  assert.equal(network.length, 0);

  // Full-body person upload accepted
  const personSrc = await drawnPerson(page, 600, "#7c2d42");
  await page.getByLabel("Model file").setInputFiles(asFile(personSrc, "me.png"));
  await page.getByAltText("Model photo").waitFor();

  // Saving a dress does not select it for the next render.
  const tryBtn = page.getByRole("button", { name: "Try it on" });
  await tryBtn.waitFor();
  assert.ok(await tryBtn.isDisabled());
  await page.getByRole("button", { name: "Wear item 1" }).press("Enter");
  assert.ok(
    await tryBtn.getAttribute("data-agent-confirm"),
    "Try it on must carry data-agent-confirm",
  );

  // Open playful physics FolderFloat wardrobe drawer
  await page.getByRole("button", { name: "Open wardrobe" }).click();
  await page.locator(".folder-float[data-open='true']").waitFor();
  await page.locator(".wallet").waitFor();
  await page.getByRole("button", { name: "Done" }).click();
  await page.locator(".wardrobe-sheet").waitFor({ state: "detached" });

  // Render try-on via mocked Muse + fal.ai
  const resultSrc = await syntheticGarment(page, "#2563eb");
  await page.route("https://api.meta.ai/**", fulfillMuse(wearPlan));
  await page.route("https://fal.run/**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ images: [{ url: resultSrc }] }),
    }),
  );

  await tryBtn.click();
  await page.getByAltText("Edited scene").waitFor();

  // Result footer switches to Download + Edit a detail
  await page.getByRole("button", { name: "Download" }).waitFor();
  await page.getByRole("button", { name: "Edit a detail" }).waitFor();

  // Split compare toggle activates Arc ImageCompare
  await page.getByRole("button", { name: "Split compare" }).click();
  await page.getByAltText("Original model photo").waitFor();
  await page.getByRole("button", { name: "Split compare" }).click();

  const edit = page.getByRole("button", { name: "Edit a detail" });
  await edit.click();
  const target = page.getByRole("button", { name: "Choose an edit point" });
  await target.waitFor();
  const box = await target.boundingBox();
  const ratio = await page.getByAltText("Edited scene").evaluate(
    (img) => img.naturalWidth / img.naturalHeight,
  );
  assert.ok(Math.abs(box.width - box.height * ratio) < 1);
  await target.press("ArrowRight");
  await target.press("Enter");
  await page.getByLabel("Edit instruction").fill("Shorten this hem");
  assert.ok(await page.getByLabel("Apply comment").getAttribute("data-agent-confirm"));
  await page.keyboard.press("Escape");
  await page.waitForFunction((button) => document.activeElement === button, await edit.elementHandle());

  // Undo reverts preview cleanly to original model photo
  await page.getByRole("button", { name: "Undo edit" }).click();
  await page.getByAltText("Model photo").waitFor();

  await noOverflow(page);
  assert.equal(network.length, 2);
  assert.deepEqual(errors, []);
});

// ---------------------------------------------------------------------------
// 3. All 6 Ephemeral GenUI Tools inside Dismissible Stylist Sheet (Cmd/Ctrl+K)
// ---------------------------------------------------------------------------
test("all 6 ephemeral GenUI tools summon via Stylist sheet, respect confirm/revert, and dismiss cleanly", async (t) => {
  const { page, errors } = await openSidebar(t, 380, 840, bothKeys);
  await page.emulateMedia({ reducedMotion: "reduce" });

  // Prepare model + 2 saved garments + 2 renders so all 6 tools exercise rich real state
  const personSrc = await drawnPerson(page, 600, "#4c2d7c");
  const dress2Src = await syntheticGarment(page, "#15803d");
  const result1Src = await syntheticGarment(page, "#b91c1c");
  const result2Src = await syntheticGarment(page, "#0f766e");

  await page.getByLabel("Model file").setInputFiles(asFile(personSrc));
  await page.getByAltText("Model photo").waitFor();
  await page.getByLabel("Item file").setInputFiles(asFile(dress2Src, "green.png"));
  await page.getByRole("button", { name: "Wear item 2" }).waitFor();

  let falCalls = 0;
  let holdComparison;
  let failFeedback = false;
  await page.route("https://api.meta.ai/**", (route) => {
    if (isKeyCheck(route.request())) return route.fallback();
    const body = route.request().postData() ?? "";
    if (body.includes("Inventory the products")) {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  items: [
                    {
                      name: "Emerald slip dress",
                      detail: "Satin emerald midi slip dress",
                      inferred: false,
                      box: [180, 120, 820, 900],
                    },
                  ],
                }),
              },
            },
          ],
        }),
      });
    }
    if (body.includes("Critique this look")) {
      if (failFeedback) return route.fulfill({ status: 500, body: "{}" });
      return fulfillMuse(JSON.stringify({
        summary: "The waist sits smoothly. A shorter hem would show off the shoes.",
        metrics: [{ label: "Drape", value: "Soft folds" }],
        remixOptions: [{ id: "hem", label: "Shorten hem", instruction: "Shorten the hem." }],
      }))(route);
    }
    if (body.includes("Compare these 2 garments")) {
      const reply = fulfillMuse(JSON.stringify({
        winnerIndex: 1,
        recommendation: "The lighter fabric works well for an outdoor ceremony.",
        options: [
          { itemIndex: 0, title: "Green dress", verdict: "Try a cropped jacket." },
          { itemIndex: 1, title: "Slip dress", verdict: "Pair it with sandals." },
        ],
      }));
      return Promise.resolve(holdComparison).then(() => reply(route));
    }
    if (body.includes("Build an evening styling recipe")) {
      return fulfillMuse([
        'root = StylistToolFrame("Remix", tool)',
        'tool = StylingRecipe("Evening", "An evening look", [{"id":"mood","label":"Mood","kind":"choice","options":["Evening","Vintage"],"defaultValue":"Evening","instructionTemplate":"Style for {value}"},{"id":"heels","label":"Heels","kind":"toggle","defaultValue":true,"instructionTemplate":"Add heels"}])',
      ].join("\n"))(route);
    }
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ choices: [{ message: { content: wearPlan } }] }),
    });
  });

  await page.route("https://fal.run/**", (route) => {
    falCalls++;
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        images: [{ url: falCalls % 2 === 1 ? result1Src : result2Src }],
      }),
    });
  });

  // Render the first outfit with both saved pieces.
  await page.getByRole("button", { name: "Wear item 1" }).click();
  await page.getByRole("button", { name: "Wear item 2" }).click();
  await page.getByRole("button", { name: "Try on 2 items" }).click();
  await page.getByAltText("Edited scene").waitFor();

  // Render 2nd look so session history has 2 looks
  await page.getByRole("button", { name: "Wear item 1" }).click();
  await page.getByRole("button", { name: "Try it on" }).click();
  await page.getByRole("button", { name: /Compare 2 session looks/i }).waitFor();

  // Open Stylist Sheet via topbar trigger
  await page.getByRole("button", { name: "Open Stylist tools" }).click();
  const cmdInput = page.getByLabel("Ask Stylist");
  await cmdInput.waitFor();

  const sheet = page.locator(".stylist-sheet");
  const back = sheet.getByRole("button", { name: "Back to Stylist tools" });
  const ask = sheet.getByRole("button", { name: "Ask a question" });
  await page.setViewportSize({ width: 320, height: 560 });
  for (const [label, title] of [
    ["Fit feedback", "Fit feedback"],
    ["Remix this look", "Remix this look"],
    ["Compare clothes", "Compare clothes"],
    ["Compare 2 try-ons", "Compare try-ons"],
  ]) {
    const shortcut = sheet.getByRole("button", { name: label, exact: true });
    await shortcut.click();
    await sheet.getByRole("heading", { name: title, exact: true }).waitFor();
    if (title === "Fit feedback") await sheet.getByText(/The waist sits smoothly/).waitFor();
    if (title === "Compare clothes") await sheet.getByText(/The lighter fabric/).waitFor();
    if (title === "Remix this look") await sheet.getByText("Mood", { exact: true }).waitFor();
    if (title === "Compare try-ons") await sheet.getByRole("slider").waitFor();
    assert.equal(await cmdInput.isVisible(), false);
    assert.equal(await sheet.getByText("94%", { exact: true }).isVisible(), false);
    assert.ok(await sheet.locator(".stylist-sheet__scroll").evaluate(
      (node) => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight + 1,
    ), `${title} should fit without scrolling`);
    await ask.click();
    assert.ok(await cmdInput.evaluate((el) => el === document.activeElement));
    await back.click();
    assert.ok(await shortcut.evaluate((el) => el === document.activeElement));
  }
  assert.equal(falCalls, 2, "Browsing Stylist tools must not start a render");
  await page.setViewportSize({ width: 380, height: 840 });

  // Security check: raw API key pasted into Stylist input is blocked and cleared
  await cmdInput.fill("LLM_1234567890_secretkey");
  await cmdInput.press("Enter");
  await page.getByRole("alert").filter({ hasText: "wasn’t sent" }).waitFor();
  assert.equal(await cmdInput.inputValue(), "");

  // --- Tool 1: FitCritique ---
  await cmdInput.fill("Does this work for a garden wedding?");
  await cmdInput.press("Enter");
  await sheet.getByText(/The waist sits smoothly/).waitFor();
  assert.equal(await sheet.getByText("Soft folds").isVisible(), false);
  await sheet.getByRole("button", { name: "Fit details" }).click();
  await sheet.getByText("Soft folds").waitFor();
  failFeedback = true;
  await sheet.getByRole("button", { name: "Refresh feedback" }).click();
  await sheet.getByRole("alert").filter({ hasText: /analyze this photo/ }).waitFor();
  assert.ok(await sheet.getByText(/The waist sits smoothly/).isVisible());
  failFeedback = false;
  await sheet.getByRole("button", { name: "Retry" }).click();
  await sheet.getByRole("button", { name: "Refresh feedback" }).waitFor();
  await sheet.getByRole("button", { name: "Adjustments" }).click();
  const remixApply = page.getByRole("button", { name: /Apply remix/i });
  assert.ok(await remixApply.isDisabled());
  await sheet.getByRole("button", { name: "Shorten hem" }).click();
  assert.ok(await remixApply.isEnabled());
  assert.ok(await remixApply.getAttribute("data-agent-confirm"));

  // --- Tool 2: OutfitCompare + UI-SDK reversible Stage pick ---
  let releaseComparison;
  holdComparison = new Promise((resolve) => { releaseComparison = resolve; });
  await ask.click();
  await cmdInput.fill("Compare my saved dresses for a wedding");
  await cmdInput.press("Enter");
  const tryPiece = sheet.getByRole("button", { name: /Try on selected piece/i });
  assert.ok(await tryPiece.isDisabled());
  await sheet.getByRole("button", { name: "Piece 1" }).click();
  releaseComparison();
  await sheet.getByText(/The lighter fabric/).waitFor();
  assert.equal(await sheet.getByRole("button", { name: "Green dress" }).getAttribute("aria-pressed"), "true");
  assert.ok(await tryPiece.getAttribute("data-agent-confirm"));
  await sheet.getByRole("button", { name: "Select without rendering" }).click();
  await page.locator(".staging-bar").waitFor();
  assert.equal(await page.locator(".rail-tile[data-agent-staged=true]").count(), 1);
  await page.locator(".staging-bar").getByRole("button", { name: "Revert" }).click();
  await page.locator(".staging-bar").waitFor({ state: "detached" });
  assert.equal(await page.locator(".rail-tile[data-pressed]").count(), 0);

  // --- Tool 3: StylingRecipe ---
  await ask.click();
  await cmdInput.fill("Build an evening styling recipe");
  await cmdInput.press("Enter");
  await sheet.getByRole("button", { name: "Mood: Vintage" }).waitFor();
  assert.equal(await sheet.getByRole("button", { name: "Mood: Evening" }).getAttribute("aria-pressed"), "true");
  const recipeNote = sheet.getByRole("textbox", { name: "Extra styling note", exact: true });
  assert.equal(await recipeNote.isVisible(), false);
  await sheet.getByRole("button", { name: "Details and note" }).click();
  await recipeNote.fill("Add sleek gold clutch");
  await sheet.getByRole("button", { name: "Details and note (1)" }).click();
  const recipeApply = page.getByRole("button", { name: /Apply remix/i });
  assert.ok(await recipeApply.getAttribute("data-agent-confirm"));
  const remixRequest = page.waitForRequest("https://fal.run/**");
  await recipeApply.click();
  const { prompt } = (await remixRequest).postDataJSON();
  assert.match(prompt, /Style for Evening/);
  assert.match(prompt, /Add sleek gold clutch/);
  assert.doesNotMatch(prompt, /Add heels/);
  // Sheet closes after applying remix and generates look #3
  await page.getByRole("button", { name: /Compare 3 session looks/i }).waitFor();
  assert.equal(await page.locator(".staging-bar").count(), 0);

  // --- Tool 5: LookCompareStrip (summoned by contextual "3 looks" pill!) ---
  await page.getByRole("button", { name: "Wear item 1" }).click();
  await page.getByAltText("Model photo").waitFor();
  await page.getByRole("button", { name: /Compare 3 session looks/i }).click();
  await sheet.getByRole("heading", { name: "Compare try-ons" }).waitFor();
  await page.getByRole("button", { name: "Restore to stage" }).waitFor();
  const divider = sheet.getByRole("slider");
  await divider.press("End");
  assert.equal(await divider.getAttribute("aria-valuenow"), "100");
  await sheet.getByRole("button", { name: "Swap sides" }).click();
  await sheet.getByRole("button", { name: "Change left try-on" }).click();
  await sheet.getByRole("button", { name: /^Choose / }).click();
  await sheet.getByRole("button", { name: "Restore to stage" }).click();
  await page.getByAltText("Edited scene").waitFor();
  assert.equal(await page.locator(".rail-tile[data-pressed]").count(), 0);

  // --- Tool 4: SheetPieceExtractor ---
  await sheet.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Open Stylist tools" }).click();
  await cmdInput.fill("Extract pieces from my dress photo");
  await cmdInput.press("Enter");
  await sheet.getByRole("heading", { name: "Extract outfit pieces" }).waitFor();
  await page.getByRole("button", { name: /Scan outfit pieces/i }).click();
  await page.getByRole("heading", { name: "Emerald slip dress" }).waitFor();
  await page.getByRole("button", { name: /Isolate selected/i }).click();
  await page.getByRole("button", { name: /Save 1 to Clothes/i }).waitFor();
  await page.getByRole("button", { name: /Save 1 to Clothes/i }).click();
  await page.getByRole("button", { name: "Wear item 3" }).waitFor();

  // --- Tool 6: PalettePreview + instant Revert ---
  await ask.click();
  await cmdInput.fill("Paint this studio dark with #d96b43 terracotta");
  await cmdInput.press("Enter");
  await page.getByLabel("Live palette preview").waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    "dark",
  );
  assert.equal(
    await page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--atelier-accent"),
    ),
    "#d96b43",
  );
  await page.getByRole("button", { name: "Revert" }).click();
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    "light",
  );

  // Escape dismisses the Stylist sheet back to calm studio
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  assert.equal(await page.getByLabel("Ask Stylist").count(), 0);

  await noOverflow(page);
  assert.deepEqual(errors, []);
});

// ---------------------------------------------------------------------------
// 4. First-run ConnectKeys + Right-click capture handoff + Local-only keys
// ---------------------------------------------------------------------------
test("first run connects keys locally, preserves right-click capture, and enters studio directly", async (t) => {
  const { page, worker, network, errors } = await openSidebar(t, 380, 820, {});
  await page.emulateMedia({ reducedMotion: "reduce" });

  await page.getByRole("heading", { name: "Connect your accounts" }).waitFor();
  const garment = await syntheticGarment(page, "#7c3aed");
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

  await page.locator("#connect-fal").fill("good-fal");
  await page.locator("#connect-muse").fill("good-muse");
  await page.getByRole("button", { name: "Connect", exact: true }).click();

  // Drops straight into the calm fixed Fitting Room (no multi-step guide)
  await page.getByRole("button", { name: "Add your full-body photo" }).waitFor();
  await page.getByRole("button", { name: "Wear item 1" }).waitFor();
  assert.equal(await page.locator(".rail-tile[data-pressed]").count(), 0);

  // Keys stay strictly in local storage, never sync storage
  assert.deepEqual(await page.evaluate(() => chrome.storage.sync.get(null)), {});
  assert.equal(network.length, 0);
  assert.deepEqual(errors, []);
});

// ---------------------------------------------------------------------------
// 5. Settings Drawer: Dark mode switch + WCAG contrast + Local API keys
// ---------------------------------------------------------------------------
test("Settings drawer switches dark mode with crisp contrast and validates keys locally", async (t) => {
  const { page, errors } = await openSidebar(t, 380, 820, {
    "atelier.setup": "skipped",
  });
  await page.emulateMedia({ reducedMotion: "reduce" });

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    "dark",
  );

  await page.locator("#fal-key").fill("good-settings-fal");
  await page.locator('.api-settings form button[type="submit"]').first().click();
  await page.getByText("fal.ai accepted it").waitFor();
  assert.equal(await page.locator("#fal-key").inputValue(), "");

  await page.getByRole("button", { name: "Customize colors" }).click();
  await page.getByLabel("Live palette preview").waitFor();
  await page.waitForFunction(() => document.activeElement?.closest(".stylist-sheet") !== null);
  await page.keyboard.press("Escape");
  await page.locator(".stylist-sheet").waitFor({ state: "detached" });
  assert.ok(await page.getByRole("button", { name: "Settings" }).evaluate(
    (button) => document.activeElement === button,
  ));
  await noOverflow(page);
  assert.deepEqual(errors, []);
});

// ---------------------------------------------------------------------------
// 6. Motion: every other test runs with reduced motion, so this one keeps it on
// ---------------------------------------------------------------------------
test("with motion on, changes blend instead of snapping and quick input is never lost", async (t) => {
  const { page, errors } = await openSidebar(t, 380, 820, bothKeys);
  await page.evaluate(() => {
    globalThis.moves = [];
    const start = Element.prototype.startViewTransition;
    Element.prototype.startViewTransition = function (options) {
      const transition = start.call(this, options);
      const move = { types: options.types, names: [] };
      globalThis.moves.push(move);
      transition.ready.then(
        () => {
          move.names = document
            .getAnimations()
            .map((animation) => animation.effect.pseudoElement)
            .filter((name) => name?.startsWith("::view-transition"));
        },
        () => {},
      );
      return transition;
    };
  });
  const settled = () =>
    page.waitForFunction(() =>
      document.getAnimations().every((a) => a.effect.getTiming().iterations === Infinity || a.playState === "finished"),
    );
  const moved = async (type, name) => {
    await page.waitForFunction(
      ([type, name]) =>
        globalThis.moves.some((m) => m.types.includes(type) && m.names.some((n) => n.includes(name))),
      [type, name],
    );
    await settled();
    await page.evaluate(() => { globalThis.moves.length = 0; });
  };

  await page.getByLabel("Model file").setInputFiles(asFile(await drawnPerson(page, 600, "#7c2d42"), "me.png"));
  await page.getByAltText("Model photo").waitFor();
  await moved("studio", "(stage)");

  for (const color of ["#0d9488", "#b91c1c"]) {
    const count = await page.locator(".rail-tile-wrap").count();
    await page.getByLabel("Item file").setInputFiles(asFile(await syntheticGarment(page, color), "dress.png"));
    await page.waitForFunction((n) => document.querySelectorAll(".rail-tile-wrap").length > n, count);
    await moved("clothes", "match-element");
  }

  // Two quick presses: the second lands while the first is still moving.
  for (const index of [1, 2]) {
    const box = await page.getByRole("button", { name: `Wear item ${index}`, exact: true }).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(60);
  }
  await page.getByRole("button", { name: "Try on 2 items" }).waitFor();
  await moved("outfit", "(footer)");

  await page.getByRole("button", { name: "Remove item 1 from try-on" }).click();
  await page.getByRole("button", { name: "Try it on" }).waitFor();
  await moved("outfit", "match-element");

  const resultSrc = await syntheticGarment(page, "#2563eb");
  await page.route("https://api.meta.ai/**", fulfillMuse(wearPlan));
  await page.route("https://fal.run/**", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ images: [{ url: resultSrc }] }) }),
  );
  await page.getByRole("button", { name: "Try it on" }).click();
  await page.getByAltText("Edited scene").waitFor();
  await page.getByRole("button", { name: "Download" }).waitFor();
  await page.locator(".stage-loading").waitFor({ state: "detached" });
  await moved("studio", "(stage)");

  // Before/After must stay reversible midway and never dim the stage.
  const after = page.getByRole("button", { name: "Show edit" });
  await page.getByRole("button", { name: "Before", exact: true }).click();
  const dimmest = await page.evaluate(async () => {
    let least = 1;
    const end = performance.now() + 500;
    while (performance.now() < end) {
      const [a, b] = [...document.querySelectorAll(".stage-photo")].map((img) => +getComputedStyle(img).opacity);
      least = Math.min(least, 1 - (1 - a) * (1 - b));
      await new Promise(requestAnimationFrame);
    }
    return least;
  });
  assert.ok(dimmest > 0.85, `stage dimmed to ${dimmest}`);
  await after.click();
  await page.getByAltText("Edited scene").waitFor();

  await page.getByRole("button", { name: "Edit a detail" }).click();
  await page.locator(".stage-comment-tray").waitFor();
  await moved("studio", "(tray)");
  await page.keyboard.press("Escape");
  await page.locator(".stage-comment-tray").waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement?.textContent?.includes("Edit a detail"));
  await settled();

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator(".settings-sheet:not([data-starting-style])").waitFor();
  await settled();
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await moved("theme", "(root)");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
  await page.getByRole("button", { name: "Close settings" }).click();
  await page.locator(".settings-sheet").waitFor({ state: "detached" });

  const tiles = await page.locator(".rail-tile-wrap").count();
  await page.getByRole("button", { name: "Remove item 1", exact: true }).click();
  await page.waitForFunction((n) => document.querySelectorAll(".rail-tile-wrap").length === n - 1, tiles);
  await moved("clothes", "match-element");

  await noOverflow(page);
  assert.deepEqual(errors, []);
});
