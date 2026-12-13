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
  hint.textContent = "VTON image picker · Hover an image · Esc to exit";
  hint.style.cssText =
    "position:fixed;bottom:20px;left:20px;max-width:calc(100vw - 64px);padding:12px;background:#24201d;color:white;border-radius:8px;font:13px/1.5 system-ui";
  shadow.append(outline, hint);
  document.documentElement.append(host);
  let point: { x: number; y: number } | undefined;
  let frame = 0;
  const draw = () => {
    frame = 0;
    const image =
      point &&
      document
        .elementsFromPoint(point.x, point.y)
        .find(
          (element) =>
            element instanceof HTMLImageElement && element.currentSrc,
        );
    if (!(image instanceof HTMLImageElement)) {
      outline.style.display = "none";
      return;
    }
    const rect = image.getBoundingClientRect();
    Object.assign(outline.style, {
      display: "block",
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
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
    refresh();
  };
  const cleanup = () => {
    cancelAnimationFrame(frame);
    host.remove();
    document.removeEventListener("pointermove", move, true);
    document.removeEventListener("pointerleave", leave, true);
    document.removeEventListener("keydown", key, true);
    window.removeEventListener("scroll", refresh, true);
    window.removeEventListener("resize", refresh);
    window.removeEventListener("pagehide", cleanup);
    delete state.__atelierPickerCleanup;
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
  document.addEventListener("keydown", key, true);
  window.addEventListener("scroll", refresh, true);
  window.addEventListener("resize", refresh);
  window.addEventListener("pagehide", cleanup);
}
