import { Toggle } from "@ui-sdk/react/toggle";
import Matter from "matter-js";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { Item } from "../../src/images";
import { dominantColor, mostCommon } from "./folderColor";
import "./FolderFloat.css";

const { Bodies, Body, Composite, Engine } = Matter;

// Keep native drag-and-drop in charge of the pointer. Spring each photo
// toward its layout slot so collisions can't push controls out of reach.
function floatPhotos(tray: HTMLDivElement) {
  const cards = Array.from(tray.querySelectorAll<HTMLElement>(".card"));
  const folder = tray.closest(".folder-float") ?? tray;
  const engine = Engine.create({ gravity: { x: 0, y: 0 } });
  const slots = cards.map((card, i) => {
    const x = card.offsetLeft + card.offsetWidth / 2;
    const y = card.offsetTop + card.offsetHeight / 2;
    const body = Bodies.rectangle(
      x,
      y,
      card.offsetWidth + 4,
      card.offsetHeight + 4,
      {
        inertia: Infinity,
        frictionAir: 0.1,
        restitution: 0.55,
      },
    );
    return { card, x, y, body, phase: i * 2.4 };
  });
  Composite.add(
    engine.world,
    slots.map(({ body }) => body),
  );
  let frame = 0;
  let last = performance.now();
  function tick(now: number) {
    const dt = Math.min(1000 / 60, now - last);
    last = now;
    if (!folder.matches(":hover") && !tray.matches(":focus-within")) {
      const t = now / 1000;
      for (const { x, y, body, phase } of slots) {
        const k = body.mass * 0.000018;
        Body.applyForce(body, body.position, {
          x: (x - body.position.x + 5 * Math.sin(t * 0.9 + phase)) * k,
          y: (y - body.position.y + 5 * Math.cos(t * 1.3 + phase)) * k,
        });
      }
      Engine.update(engine, dt);
      for (const { card, body, x, y } of slots) {
        card.style.translate = `${(body.position.x - x).toFixed(1)}px ${(body.position.y - y).toFixed(1)}px`;
      }
    }
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    Composite.clear(engine.world, false);
    Engine.clear(engine);
    for (const card of cards) card.style.removeProperty("translate");
  };
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: Item[];
  children: ReactNode;
};

export default function FolderFloat({
  open,
  onOpenChange,
  items,
  children,
}: Props) {
  const tray = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const count = items.length;
  const [color, setColor] = useState<string>();

  useEffect(() => {
    const photos =
      tray.current!.querySelectorAll<HTMLImageElement>(".card img");
    const votes = new Map<HTMLImageElement, string>();
    function update() {
      setColor(mostCommon(Array.from(photos, (photo) => votes.get(photo))));
    }
    function sample(photo: HTMLImageElement) {
      const tone = dominantColor(photo);
      if (tone) votes.set(photo, tone);
    }
    const controller = new AbortController();
    for (const photo of photos) {
      if (photo.complete) sample(photo);
      else
        photo.addEventListener(
          "load",
          () => {
            sample(photo);
            update();
          },
          { once: true, signal: controller.signal },
        );
    }
    update();
    return () => controller.abort();
  }, [items]);

  useEffect(() => {
    const el = tray.current;
    if (!el || !open || !count) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let stop: (() => void) | undefined;
    let timer: number;
    const reset = () => {
      clearTimeout(timer);
      stop?.();
      stop = undefined;
      if (!motion.matches)
        timer = window.setTimeout(
          () => {
            stop = floatPhotos(el);
          },
          520 + Math.min(count - 1, 5) * 45,
        );
    };
    const observer = new ResizeObserver(reset);
    observer.observe(el);
    motion.addEventListener("change", reset);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", reset);
      clearTimeout(timer);
      stop?.();
    };
  }, [open, count]);

  return (
    <div
      className="folder-float"
      data-open={open}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          onOpenChange(false);
          trigger.current?.focus();
        }
      }}
    >
      <Toggle
        ref={trigger}
        className="wallet"
        style={{ "--folder-color": color } as CSSProperties}
        aria-label="Open packet"
        aria-expanded={open}
        aria-controls="packet-tray"
        pressed={open}
        onPressedChange={onOpenChange}
      >
        <span className="folder-back" aria-hidden="true" />
        <span className="folder-fan" aria-hidden="true">
          {items.slice(0, 3).map((item) => (
            <img key={item.id} src={item.src} alt="" draggable={false} />
          ))}
        </span>
        <span className="folder-front">
          <span>
            {open ? "Close packet" : count ? "Open packet" : "Drop items here"}
          </span>
          <span className="folder-sub">
            {count} {count === 1 ? "image" : "images"}
          </span>
          {count > 0 && (
            <img
              className="folder-badge"
              src={items[0]!.src}
              alt=""
              draggable={false}
            />
          )}
        </span>
      </Toggle>
      <div className="folder-cloud" inert={!open} id="packet-tray">
        <div className="tray" ref={tray}>
          {children}
        </div>
      </div>
    </div>
  );
}
