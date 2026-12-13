export function setPagePicker(enabled: boolean) {
  const state = globalThis as typeof globalThis & {
    __atelierPickerCleanup?: () => void;
  };
  state.__atelierPickerCleanup?.();
  if (!enabled) return;

  const host = document.createElement("div");
  host.dataset.atelierPicker = "";
  host.style.cssText =
    "all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  const outline = document.createElement("div");
  outline.style.cssText =
    "position:fixed;display:none;box-sizing:border-box;border:3px solid #a44c29;border-radius:6px;box-shadow:0 0 0 2px white;background:rgba(164,76,41,.08)";
  const hint = document.createElement("div");
  hint.textContent = "VTON image picker · Click an image to add · Esc to exit";
  hint.style.cssText =
    "position:fixed;bottom:20px;left:20px;max-width:calc(100vw - 64px);padding:12px;background:#24201d;color:white;border-radius:8px;font:13px/1.5 system-ui";
  shadow.append(outline, hint);
  document.documentElement.append(host);

  const prevCursor = document.documentElement.style.cursor;
  document.documentElement.style.cursor = "crosshair";

  type Target = { element: Element; rect: DOMRect; url: string };
  let point: { x: number; y: number } | undefined;
  let lastTarget: Target | undefined;
  let frame = 0;

  const resolveUrl = (raw?: string) => {
    if (!raw) return "";
    try {
      const href = new URL(raw, location.href).href;
      return /^(https?:|data:image\/|blob:|chrome-extension:)/i.test(href)
        ? href
        : "";
    } catch {
      return "";
    }
  };

  const findTarget = (x: number, y: number): Target | undefined => {
    const elements = document.elementsFromPoint(x, y);
    for (const element of elements) {
      if (element instanceof HTMLImageElement) {
        const url = resolveUrl(
          element.currentSrc || element.src || element.dataset.src,
        );
        if (!url) continue;
        const rect = element.getBoundingClientRect();
        if (rect.width < 20 || rect.height < 20) continue;
        return { element, rect, url };
      }
    }
    for (const element of elements) {
      if (
        !(element instanceof HTMLElement) ||
        element === document.documentElement ||
        element === document.body
      ) {
        continue;
      }
      const bg = getComputedStyle(element).backgroundImage;
      if (!bg || bg === "none") continue;
      const match = bg.match(/url\(["']?([^"')]+)["']?\)/i);
      const url = resolveUrl(match?.[1]);
      if (!url) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) continue;
      return { element, rect, url };
    }
    return undefined;
  };

  const draw = () => {
    frame = 0;
    const target = point ? findTarget(point.x, point.y) : undefined;
    lastTarget = target;
    if (!target) {
      outline.style.display = "none";
      return;
    }
    Object.assign(outline.style, {
      display: "block",
      left: `${target.rect.left}px`,
      top: `${target.rect.top}px`,
      width: `${target.rect.width}px`,
      height: `${target.rect.height}px`,
    });
  };

  const refresh = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  const move = (event: PointerEvent) => {
    point = { x: event.clientX, y: event.clientY };
    refresh();
  };
  const leave = () => {
    point = undefined;
    lastTarget = undefined;
    refresh();
  };
  const cleanup = () => {
    cancelAnimationFrame(frame);
    host.remove();
    document.documentElement.style.cursor = prevCursor;
    document.removeEventListener("pointermove", move, true);
    document.removeEventListener("pointerleave", leave, true);
    document.removeEventListener("click", click, true);
    document.removeEventListener("keydown", key, true);
    window.removeEventListener("scroll", refresh, true);
    window.removeEventListener("resize", refresh);
    window.removeEventListener("pagehide", cleanup);
    delete state.__atelierPickerCleanup;
  };
  const click = (event: MouseEvent) => {
    if (event.button !== 0) return;
    const target = findTarget(event.clientX, event.clientY) ?? lastTarget;
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    let url = target.url;
    if (url.startsWith("blob:") && target.element instanceof HTMLImageElement) {
      try {
        const canvas = document.createElement("canvas");
        canvas.width =
          target.element.naturalWidth || Math.round(target.rect.width);
        canvas.height =
          target.element.naturalHeight || Math.round(target.rect.height);
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(target.element, 0, 0, canvas.width, canvas.height);
          url = canvas.toDataURL("image/jpeg", 0.92);
        }
      } catch {
        // Fall back to original URL if canvas is tainted.
      }
    }
    cleanup();
    void chrome.runtime
      .sendMessage({ type: "atelier-picker-picked", url })
      .catch(() => {});
  };
  const key = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    cleanup();
    void chrome.runtime
      .sendMessage({ type: "atelier-picker-stopped" })
      .catch(() => {});
  };
  state.__atelierPickerCleanup = cleanup;
  document.addEventListener("pointermove", move, true);
  document.addEventListener("pointerleave", leave, true);
  document.addEventListener("click", click, true);
  document.addEventListener("keydown", key, true);
  window.addEventListener("scroll", refresh, true);
  window.addEventListener("resize", refresh);
  window.addEventListener("pagehide", cleanup);
}
