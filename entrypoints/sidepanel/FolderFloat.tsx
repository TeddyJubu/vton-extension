import { Toggle } from "@ui-sdk/react/toggle";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { plural } from "../../src/format";
import type { Item } from "../../src/images";
import { dominantColor, mostCommon } from "./folderColor";
import "./FolderFloat.css";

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
    // Load the physics engine while the opening animation plays.
    const physics = import("./floatPhotos");
    let stop: (() => void) | undefined;
    let timer: number | undefined;
    const halt = () => {
      clearTimeout(timer);
      timer = undefined;
      stop?.();
      stop = undefined;
    };
    const reset = () => {
      halt();
      if (motion.matches) return;
      const current = window.setTimeout(
        async () => {
          const { floatPhotos } = await physics;
          if (timer === current) stop = floatPhotos(el);
        },
        520 + Math.min(count - 1, 5) * 45,
      );
      timer = current;
    };
    const observer = new ResizeObserver(reset);
    observer.observe(el);
    motion.addEventListener("change", reset);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", reset);
      halt();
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
        aria-label={open ? "Close folder" : "Open folder"}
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
            {open ? "Close folder" : count ? "Open folder" : "Drop items here"}
          </span>
          <span className="folder-sub">{plural(count, "image")}</span>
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
