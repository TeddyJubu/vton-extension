import { flushSync } from "react-dom";

/** What is changing. studio.css names the elements that move for each scope. */
export type SmoothScope = "studio" | "outfit" | "clothes" | "theme";

let queued:
  | { updates: Array<() => void>; types: Set<string>; done: Promise<void> }
  | undefined;
let applying = false;

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// TypeScript's DOM types only have this on Document so far.
type Host = Element & Pick<Document, "startViewTransition">;

/** The element whose contents move, or undefined to change instantly. */
function hostFor(scope: SmoothScope): Host | undefined {
  // ponytail: needs element-scoped view transitions; older Chrome swaps instantly.
  if (calm() || !("startViewTransition" in Element.prototype)) return undefined;
  if (scope === "theme") return document.documentElement as Element as Host;
  const drawer = document.querySelector<Host>(".wardrobe-sheet:not([data-ending-style])");
  if (scope === "clothes" && drawer) return drawer;
  const app = document.querySelector<Host>(".vton-app");
  // Fixed children shift while their host transitions, so leave an open Stylist sheet alone.
  return app && !app.querySelector('[role="dialog"]') ? app : undefined;
}

/**
 * Applies a React state update and blends the old screen into the new one.
 * Resolves once the DOM shows the update, not once the motion ends.
 * Not for changes an agent makes: it reads the result back straight away.
 */
export function smoothly(scope: SmoothScope, update: () => void): Promise<void> {
  if (applying) {
    update();
    return Promise.resolve();
  }
  // A second transition would cut the first one short, so share it.
  if (queued) {
    queued.updates.push(update);
    queued.types.add(scope);
    return queued.done;
  }
  const host = hostFor(scope);
  if (!host) {
    flushSync(update);
    return Promise.resolve();
  }
  const updates = [update];
  const transition = host.startViewTransition({
    types: [scope],
    update() {
      queued = undefined;
      applying = true;
      try {
        flushSync(() => updates.forEach((run) => run()));
      } finally {
        applying = false;
      }
    },
  });
  // Being interrupted is normal. A failed update still rejects updateCallbackDone.
  transition.ready.catch(() => {});
  transition.finished.catch(() => {});
  queued = {
    updates,
    types: transition.types as unknown as Set<string>,
    done: transition.updateCallbackDone.then(() => {}),
  };
  return queued.done;
}

/** Waits until an image can be painted, so a crossfade never shows a blank frame. */
export async function decoded(src: string): Promise<void> {
  const image = new Image();
  image.src = src;
  await image.decode().catch(() => {});
}

/** Ref callback: glides an auto-height element to its new height when its content changes. */
export function smoothHeight(element: HTMLElement | null) {
  if (!element) return;
  let last = 0;
  let glide: Animation | undefined;
  // Observers run after layout but before paint, so the new height never flashes.
  const observer = new ResizeObserver(() => {
    if (glide?.playState === "running") return;
    const next = element.offsetHeight;
    if (last && Math.abs(next - last) > 2 && !calm()) {
      const { transitionDuration } = getComputedStyle(element);
      glide = element.animate(
        { height: [`${last}px`, `${next}px`] },
        {
          duration: parseFloat(transitionDuration) * 1000 || 280,
          easing: "cubic-bezier(.22,1,.36,1)",
        },
      );
    }
    last = next;
    // studio.css holds this height while a tool loads, so the sheet never dips.
    element.style.setProperty("--last-height", `${next}px`);
  });
  observer.observe(element);
  return () => observer.disconnect();
}
