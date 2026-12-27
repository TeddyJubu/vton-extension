# VTON Fitting Room

A private, local-first Chrome side panel for trying products on a model photo and building a personal packet of separate garment, accessory and object images.

## Install and open

Use Node 22.12+ and desktop Chrome. From this directory:

```sh
npm ci
npm run build
```

Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and select `.output/chrome-mv3`. Pin **VTON — Fitting Room** and open the side panel.

## First run

The panel opens on **Connect your accounts**, with a masked field for a fal.ai key and one for a Meta Model API key. Both are required. Each key is checked with its provider as you paste it, or when you press **Connect**. A rejected key is not saved. If a provider can't be reached, the key is saved and you can check again or continue.

Choose **Look around first** to open the studio without connecting. The studio asks for missing keys when you render. Your wardrobe stays on this device, but you need to add your model photo again after closing the panel.

A message that looks like an API key is not sent from the chat box; the key form opens instead.

## Use the fitting room

1. Right-click a product image and choose **VTON — Fitting Room › Add to wardrobe**, or upload or drop it into **Clothes**. Saving an item does not select it. Add a full-length photo with your face visible by dropping it on the stage, uploading it, or choosing **Use as my photo**. The extension checks for a person on your device.
2. Drag up to nine items from **Clothes** or **Wardrobe** onto your photo. You can also click an item or focus it and press Space or Enter. Click a floating thumbnail to remove it, or **Clear** to start over without deleting saved items. Choose **Try it on** or **Try on N items** to send the original photo and selected pieces for one render. Compare the result with the original or download it before closing the panel.
3. Double-click a packet thumbnail, or use its keyboard- and touch-accessible expand button, to open a full-width preview. A preview or save never contacts a provider. If the photo shows a person from head to feet, **Add as model** puts it on the stage and starts fresh, as **Replace** does. The photo also stays in My packet. This check runs on your device with a bundled pose model (MoveNet Lightning, Apache 2.0, in `public/pose`). **Extract objects** sends the selected original photo to Muse (Meta) once to identify visible products and where they are. Each piece is listed with a close-up cut from your photo on this device. This does not create separate images.
4. Review the inventory and estimated details. Use **Select all** or **Clear selection** to adjust the checked pieces. The footer shows the exact number of fal.ai edits that could be billed. **Generate N images** is the explicit confirmation; each selected object is processed in its own sequential request. **Stop** aborts the current request and prevents queued requests; completed images remain available. A request already submitted may still finish and incur a charge. Closing the dialog discards unsaved images.
5. Dragging a checked generated piece into **My packet** saves the whole checked group; dragging an unchecked generated piece saves only that image. You can also use the keyboard-accessible **Save selected** button. Saved pieces are removed from the selection. The original packet photo stays unchanged.
6. Change or remove your keys in **Settings**. Every render, comment edit and extraction needs both a fal.ai and a Meta Model API key.

### Edit by comment

Select the comment icon beside **Replace**, then click a spot in the visible photo. Click again to reposition the pin, or use arrow keys on the photo (Shift for finer movement). Enter an instruction such as “Change this dress to red” or “Remove this chair.” Press **Enter** or the send arrow to submit one edit. Escape cancels a draft. Render or cancel any queued packet items before entering comment mode.

Choose **Reply** to continue a pin’s thread on the currently visible photo, or **Add new comment** for a separate thread. Shift+Enter adds a line. Closing comments keeps this model’s threads in memory. Replacing or clearing the model, reloading or closing the panel clears them.

Placing a pin is local. On submission, Muse receives a marked copy, the instruction and up to six previous exchanges from that thread. Muse can answer questions without rendering. For edits, fal.ai receives the clean photo and the resulting prompt. The pin guides interpretation, not a precise mask. Charges may apply even if you cancel after sending. Compare or undo the result as with a packet render.

## Provider calls, cost and limits

- Key checks call `https://api.fal.ai/v1/models/pricing` and `https://api.meta.ai/v1/models`. They send only the key, never a photo, and generate nothing.
- Object inventory calls `https://api.meta.ai/v1/chat/completions` with `muse-ember-1.1` once per **Extract objects** action. It sends the original image once. It may incur a charge under the Meta Model API account.
- Separate object images call `https://fal.run/blackforestlabs/flux-3/klein/edit-image` once per selected product, using one image request at a time. The source image is sent for each edit. The confirmation text estimates obscured or cropped sections and gives the exact number of potential edits before submission. Provider pricing and credits vary by account; check the current provider billing pages.
- Try-on rendering sends the model and all selected items to Muse, then to fal.ai for one edit. Every paid call requires an explicit user action. There are no automatic paid retries. For extraction, a retry only targets selected, missing images and requires a new count confirmation. **Stop** prevents queued object edits, but the current submitted request may still finish and incur a charge. Closing the dialog aborts client work and discards unsaved images; a submitted provider request may still finish and be billed.
- Images are normalized locally to JPEG, at most 1600 pixels on the longest edge. Imported source files must be supported image formats and under 16 MB. The generated output is expected inline; flagged, malformed or unreadable provider responses are not saved.
- Product descriptions and provider responses are treated as untrusted text and displayed as text, not markup or OpenUI code. Only locally generated list indices enter the inventory UI description.

## Privacy and storage

Provider calls go directly from the extension to the named provider endpoints. There is no application server, upload host, preview call, or network request when you save an image. Only use photos you have permission to process; the providers' processing and retention policies apply after you submit an image.

The fal.ai and Meta keys stay in this browser's `chrome.storage.local`, restricted to trusted extension contexts. Keys are never synced or sent to an application server, and masked inputs clear after saving. Local extension storage is not an encrypted vault: someone with access to the browser profile or extension developer tools may read it. Removing a key here deletes the local copy, not the provider credential; revoke it with the provider if needed.

Packet images are locally normalized JPEGs in extension IndexedDB. The original packet item is never replaced by an isolated result. Remove packet entries with their **Remove item** control. Model photos and current try-on edits live in memory only. Right-click handoff URLs are kept temporarily in Chrome session storage until claimed; remote imports omit cookies and may prompt for permission to access the image host. Protected URLs, blob images and pages that block dragging may require uploading a saved file.

## Development and verification

Experimental, default-off local AR tracking lab: [setup, privacy and measured results](docs/live-tracking-lab.md); [articulated garment visual improvements](docs/articulated-garment.md).


Run these commands from `extension/`:

```sh
npm run check
npm run build
npm test
node ../.agents/skills/vton-openui-uisdk-showcase/scripts/audit-stack-invariants.mjs .
```

Playwright tests use an isolated Chromium profile, strict UI-SDK mode, synthetic images and mocked HTTP requests. They make no live AI calls, use no personal photos or keys, and run no paid services. Screenshots captured by the polish regression flow are temporary files in `.wxt/vton-polish-evidence/`.

Side panel cold-start benchmark (after `npm run build`; one fresh browser per run, 4× CPU throttle, all HTTP blocked):

```sh
node bench.mjs --runs 9                      # local Chromium
BROWSERBASE_API_KEY=… BROWSERBASE_PROJECT_ID=… node bench.mjs --browserbase --runs 7
```

Results live in `bench/` (see `bench/RESULTS.md`).

The logo source is `src/logo.svg`. Re-export `public/icon/*.png` if you change it; the 128px icon has 16px of padding, as the Chrome Web Store asks, and the 16px and 32px icons use a tighter crop (`viewBox="680 680 640 640"`) so the letters stay readable.

Regenerate OpenUI specs after component schema changes:

```sh
npx openui generate src/library.tsx --export studio -o src/studio.txt
npx openui generate src/library.tsx --export inventory -o src/inventory.txt
```

### Arc components

`src/components/arc/` holds the free (MIT) components and blocks from [Arc](https://uiarc.dev). No screen uses them yet, so they add nothing to the build. Each item's docs are at `https://uiarc.dev/components/<name>/markdown`.

- Arc needs its tokens: import `src/components/arc/foundation.css` with the first component you use. It sets `--surface` and focus outlines for the whole page, so check the panel's own controls afterwards.
- Use UI-SDK, not Arc, for controls the agent reads or drives.
- Add or update an item with `npx shadcn@latest add @uiarc/<name>`. Updating `changelog-feed`, `newsletter-signup` or `site-header` brings back a `next/image` import; replace it with `ArcImage` from `lib/arc-provider`.

This build stores provider keys and photos locally. It is a generative editing tool, not a fit, measurement or product-authenticity guarantee.
