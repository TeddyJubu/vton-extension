import { del, entries, set, setMany } from "idb-keyval";

export type Item = { id: string; src: string };
export const internal = "application/x-atelier-item";

export function dragWardrobeItem(data: DataTransfer, item: Item) {
  data.effectAllowed = "copy";
  data.setData(internal, item.id);
}

export function dropped(data: DataTransfer) {
  if (data.files.length) return data.files[0]!;
  const template = document.createElement("template");
  template.innerHTML = data.getData("text/html");
  return (
    template.content.querySelector("img")?.getAttribute("src") ||
    data
      .getData("text/uri-list")
      .split(/\r?\n/)
      .find((s) => s && !s.startsWith("#")) ||
    data.getData("text/plain").trim()
  );
}

export class NeedsAccess extends Error {
  constructor(
    public url: string,
    public origin: string,
  ) {
    super(`Allow image import from ${new URL(url).hostname}?`);
  }
}

async function download(url: string) {
  if (!/^(https?:\/\/|data:image\/)/i.test(url))
    throw Error("Drop an image or upload a saved copy.");
  const origin = new URL(url).origin + "/*";
  try {
    const response = await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok || Number(response.headers.get("content-length")) > 16e6)
      throw Error();
    return await response.blob();
  } catch {
    if (
      url.startsWith("http") &&
      !(await chrome.permissions.contains({ origins: [origin] }))
    )
      throw new NeedsAccess(url, origin);
    throw Error("Image unavailable. Upload a saved copy instead.");
  }
}
export async function normalize(input: File | string) {
  const file = typeof input === "string" ? await download(input) : input;
  if (file.size > 16e6 || !/^image\/(jpeg|png|webp|gif|avif)$/.test(file.type))
    throw Error("Choose a JPG, PNG, WebP, GIF or AVIF under 16 MB.");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.91);
}

export async function collection(): Promise<Item[]> {
  return (await entries<string, string>())
    .reverse()
    .map(([id, src]) => ({ id, src }));
}
export const save = (...sources: string[]) =>
  setMany(sources.map((src) => [`${Date.now()}-${crypto.randomUUID()}`, src]));
/** A fixed ID, so using the sample again replaces it instead of adding a copy. */
export const saveSample = (src: string) => set("0-sample", src);
export const remove = (id: string) => del(id);

export function listen(importPhoto: (url: string, model: boolean) => void) {
  // Serialize claims: the wake-up message can arrive during the initial read.
  async function claim() {
    const win = await chrome.windows.getCurrent();
    for (const [key, job] of Object.entries(
      await chrome.storage.session.get(null),
    )) {
      if (!key.startsWith(`capture:${win.id}:`)) continue;
      await chrome.storage.session.remove(key);
      const capture = job as { url: string; model: boolean };
      importPhoto(capture.url, capture.model);
    }
  }
  let queue = claim();
  const wake = () => {
    queue = queue.then(claim);
  };
  chrome.runtime.onMessage.addListener(wake);
  return () => chrome.runtime.onMessage.removeListener(wake);
}
