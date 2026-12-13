import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { Toggle } from "@ui-sdk/react/toggle";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Expand,
  FolderOpen,
  Plus,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Button } from "../../src/components/ui/button";
import { dragWardrobeItem, dropped, internal, type Item } from "../../src/images";

const DRAG_SLOP = 6;
const EDGE_TOLERANCE = 2;

type RailMetrics = {
  canScroll: boolean;
  canScrollLeft: boolean;
  canScrollRight: boolean;
  progress: number;
  thumbRatio: number;
};

const EMPTY_METRICS: RailMetrics = {
  canScroll: false,
  canScrollLeft: false,
  canScrollRight: false,
  progress: 0,
  thumbRatio: 1,
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function measureTrack(track: HTMLDivElement | null): RailMetrics {
  if (!track) return EMPTY_METRICS;
  const { scrollLeft, clientWidth, scrollWidth } = track;
  const maxScroll = Math.max(0, scrollWidth - clientWidth);
  const canScroll = maxScroll > EDGE_TOLERANCE;
  if (!canScroll) return EMPTY_METRICS;
  return {
    canScroll: true,
    canScrollLeft: scrollLeft > EDGE_TOLERANCE,
    canScrollRight: scrollLeft < maxScroll - EDGE_TOLERANCE,
    progress: clamp(scrollLeft / maxScroll, 0, 1),
    thumbRatio: clamp(clientWidth / scrollWidth, 0.2, 0.85),
  };
}

export function ClothesRail({
  items,
  selected,
  busy,
  hasModel,
  onToggleItem,
  onInspectItem,
  onExtractItem,
  onUseAsModel,
  onRemoveItem,
  onAddClick,
  onOpenDrawer,
  onDropItem,
  onClearSelection,
}: {
  items: Item[];
  selected: Item[];
  busy: boolean;
  hasModel: boolean;
  onToggleItem: (item: Item, pressed: boolean) => void;
  onInspectItem: (item: Item) => void;
  onExtractItem: (item: Item) => void;
  onUseAsModel: (item: Item) => void;
  onRemoveItem: (item: Item) => void;
  onAddClick: () => void;
  onOpenDrawer: () => void;
  onDropItem: (input: File | string) => void;
  onClearSelection: () => void;
}) {
  const selectedIds = new Set(selected.map((s) => s.id));
  const [dragOver, setDragOver] = useState(false);
  const [metrics, setMetrics] = useState<RailMetrics>(EMPTY_METRICS);
  const [sliding, setSliding] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);

  const trackRef = useRef<HTMLDivElement>(null);
  const scrubberTrackRef = useRef<HTMLSpanElement>(null);
  const prevBtnRef = useRef<HTMLButtonElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startScroll: number;
    moved: boolean;
  } | null>(null);
  const scrubPointerRef = useRef<number | null>(null);
  const swallowClickRef = useRef(false);
  const prevFirstIdRef = useRef<string | undefined>(undefined);
  const prevCountRef = useRef(0);

  const syncScroll = useCallback(() => {
    const next = measureTrack(trackRef.current);
    setMetrics((prev) =>
      prev.canScroll === next.canScroll &&
      prev.canScrollLeft === next.canScrollLeft &&
      prev.canScrollRight === next.canScrollRight &&
      Math.abs(prev.progress - next.progress) < 0.002 &&
      Math.abs(prev.thumbRatio - next.thumbRatio) < 0.002
        ? prev
        : next,
    );
  }, []);

  const firstItemId = items[0]?.id;
  useLayoutEffect(() => {
    const track = trackRef.current;
    // Newly saved items are prepended to the start; keep the latest addition visible
    // instead of letting scroll-snap follow older items to the far right.
    if (
      track &&
      items.length > prevCountRef.current &&
      firstItemId !== prevFirstIdRef.current
    ) {
      track.scrollLeft = 0;
    }
    prevFirstIdRef.current = firstItemId;
    prevCountRef.current = items.length;
    syncScroll();
  }, [firstItemId, items.length, syncScroll]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => syncScroll())
        : null;
    ro?.observe(track);

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      const maxScroll = track.scrollWidth - track.clientWidth;
      if (maxScroll <= EDGE_TOLERANCE) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const delta =
        event.deltaMode === 1
          ? event.deltaY * 16
          : event.deltaMode === 2
            ? event.deltaY * track.clientWidth
            : event.deltaY;
      const target = clamp(track.scrollLeft + delta, 0, maxScroll);
      if (Math.abs(target - track.scrollLeft) < 0.5) return;
      event.preventDefault();
      track.scrollLeft = target;
    };

    track.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      ro?.disconnect();
      track.removeEventListener("wheel", onWheel);
    };
  }, [syncScroll]);

  function slideBy(direction: -1 | 1) {
    const track = trackRef.current;
    if (!track) return;
    const step = Math.max(120, Math.round(track.clientWidth * 0.72));
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    const target = clamp(track.scrollLeft + direction * step, 0, maxScroll);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (direction === 1 && target >= maxScroll - EDGE_TOLERANCE) {
      if (document.activeElement === nextBtnRef.current) {
        (prevBtnRef.current ?? track)?.focus({ preventScroll: true });
      }
    } else if (direction === -1 && target <= EDGE_TOLERANCE) {
      if (document.activeElement === prevBtnRef.current) {
        (nextBtnRef.current ?? track)?.focus({ preventScroll: true });
      }
    }

    track.scrollTo({
      left: target,
      behavior: reduced ? "auto" : "smooth",
    });
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const track = trackRef.current;
    if (!track || track.scrollWidth - track.clientWidth <= EDGE_TOLERANCE) return;
    const target = event.target as HTMLElement | null;
    // Preserve native HTML5 garment drag-to-stage and card action buttons.
    if (
      target?.closest('[draggable="true"], .rail-tile__more, .rail-tile__remove')
    )
      return;
    swallowClickRef.current = false;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startScroll: track.scrollLeft,
      moved: false,
    };
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const current = dragRef.current;
    const track = trackRef.current;
    if (!current || !track || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (!current.moved) {
      if (Math.abs(dx) < DRAG_SLOP && Math.abs(dy) < DRAG_SLOP) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        dragRef.current = null;
        return;
      }
      current.moved = true;
      current.startX = event.clientX;
      current.startScroll = track.scrollLeft;
      setSliding(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    track.scrollLeft = current.startScroll - (event.clientX - current.startX);
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (current.moved) {
      swallowClickRef.current = true;
    }
    dragRef.current = null;
    setSliding(false);
  }

  function handleClickCapture(event: ReactMouseEvent<HTMLDivElement>) {
    if (swallowClickRef.current) {
      event.preventDefault();
      event.stopPropagation();
      swallowClickRef.current = false;
    }
  }

  function scrubTo(clientX: number) {
    const track = trackRef.current;
    const bar = scrubberTrackRef.current;
    if (!track || !bar) return;
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    if (maxScroll <= EDGE_TOLERANCE) return;
    const rect = bar.getBoundingClientRect();
    const thumbPx = rect.width * metrics.thumbRatio;
    const travel = Math.max(1, rect.width - thumbPx);
    const ratio = clamp((clientX - rect.left - thumbPx / 2) / travel, 0, 1);
    track.scrollLeft = ratio * maxScroll;
  }

  function handleScrubberDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    scrubPointerRef.current = event.pointerId;
    setScrubbing(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    scrubTo(event.clientX);
  }

  function handleScrubberMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (scrubPointerRef.current !== event.pointerId) return;
    scrubTo(event.clientX);
  }

  function handleScrubberEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (scrubPointerRef.current !== event.pointerId) return;
    scrubPointerRef.current = null;
    setScrubbing(false);
  }

  function focusNeighborAfterRemove(index: number) {
    const neighbor = items[index + 1] ?? items[index - 1];
    const nextFocus = neighbor
      ? document.getElementById(`wardrobe-item-${neighbor.id}`)
      : trackRef.current?.querySelector<HTMLElement>(".rail-tile--add");
    nextFocus?.focus();
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    if (busy || event.dataTransfer.types.includes(internal)) return;
    const input = dropped(event.dataTransfer);
    if (input) onDropItem(input);
  }

  const thumbOffsetPct =
    metrics.thumbRatio > 0
      ? metrics.progress * ((1 - metrics.thumbRatio) / metrics.thumbRatio) * 100
      : 0;

  return (
    <section
      className="clothes-rail"
      aria-label="Clothes"
      data-over={dragOver}
      onDragOver={(e) => {
        e.preventDefault();
        if (!busy && !e.dataTransfer.types.includes(internal)) setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={handleDrop}
    >
      <div className="clothes-rail__head">
        <div className="clothes-rail__title-group">
          <h2 className="clothes-rail__title">Clothes</h2>
          {selected.length > 0 && (
            <span className="clothes-rail__count">
              <span role="status">{selected.length} selected</span>
              <Button
                type="button"
                className="clothes-rail__clear"
                disabled={busy}
                onClick={() => {
                  document.getElementById(`wardrobe-item-${selected[0]!.id}`)?.focus();
                  onClearSelection();
                }}
              >
                Clear
              </Button>
            </span>
          )}
        </div>
        {items.length > 0 && (
          <button
            type="button"
            className="clothes-rail__drawer-btn"
            onClick={onOpenDrawer}
            aria-haspopup="dialog"
            aria-label={
              items.length > 4
                ? `All (${items.length}) items in wardrobe`
                : "Open wardrobe"
            }
          >
            <FolderOpen size={12} aria-hidden="true" />
            {items.length > 4 ? `All (${items.length})` : "Wardrobe"}
            <ChevronRight size={12} aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        className="clothes-rail__viewport"
        data-overflow={metrics.canScroll || undefined}
        data-more-left={metrics.canScrollLeft || undefined}
        data-more-right={metrics.canScrollRight || undefined}
        data-sliding={sliding || scrubbing || undefined}
      >
        {metrics.canScrollLeft && (
          <button
            ref={prevBtnRef}
            type="button"
            className="clothes-rail__nav clothes-rail__nav--prev"
            aria-label="Scroll clothes left"
            title="Slide left"
            onClick={() => slideBy(-1)}
          >
            <ChevronLeft size={15} aria-hidden="true" />
          </button>
        )}

        <div
          ref={trackRef}
          className="clothes-rail__track"
          tabIndex={-1}
          onScroll={syncScroll}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onClickCapture={handleClickCapture}
        >
          {items.map((item, index) => {
            const isSelected = selectedIds.has(item.id);
            return (
              <div key={item.id} className="rail-tile-wrap">
                <Toggle
                  className="stamp rail-tile"
                  id={`wardrobe-item-${item.id}`}
                  aria-label={`Wear item ${index + 1}`}
                  title={
                    isSelected
                      ? "Remove from try-on"
                      : hasModel
                        ? "Drag onto your photo or click to select"
                        : "Click to select"
                  }
                  draggable={hasModel && !busy}
                  onDragStart={(event) => dragWardrobeItem(event.dataTransfer, item)}
                  pressed={isSelected}
                  disabled={busy}
                  onPressedChange={(pressed) => onToggleItem(item, pressed)}
                  onDoubleClick={() => onInspectItem(item)}
                >
                  <img
                    src={item.src}
                    loading="lazy"
                    alt={`Clothing item ${index + 1}`}
                    draggable={false}
                  />
                  {isSelected && (
                    <span className="rail-tile__check" aria-hidden="true">
                      <Check size={10} strokeWidth={3} />
                    </span>
                  )}
                </Toggle>
                <button
                  type="button"
                  className="rail-tile__remove"
                  data-agent-hidden=""
                  aria-label={`Remove item ${index + 1}`}
                  title="Remove from clothes"
                  disabled={busy}
                  onClick={(e) => {
                    e.stopPropagation();
                    focusNeighborAfterRemove(index);
                    onRemoveItem(item);
                  }}
                >
                  <X size={12} strokeWidth={2.25} aria-hidden="true" />
                </button>
                <Menu
                  onAction={(value) => {
                    if (value === "toggle") onToggleItem(item, !isSelected);
                    else if (value === "preview") onInspectItem(item);
                    else if (value === "extract") onExtractItem(item);
                    else if (value === "use-model") onUseAsModel(item);
                    else if (value === "remove") {
                      requestAnimationFrame(() => focusNeighborAfterRemove(index));
                      onRemoveItem(item);
                    }
                  }}
                >
                  <MenuTrigger
                    className="rail-tile__more"
                    aria-label={`Options for item ${index + 1}`}
                    title="More options"
                    disabled={busy}
                  >
                    <Ellipsis aria-hidden="true" />
                  </MenuTrigger>
                  <MenuContent
                    className="rail-tile__menu"
                    side="top"
                    align="start"
                    sideOffset={6}
                    collisionPadding={10}
                  >
                    <MenuItem className="rail-tile__menu-item" value="toggle">
                      <MenuItemIcon>
                        <Check size={14} aria-hidden="true" />
                      </MenuItemIcon>
                      {isSelected ? "Remove from try-on" : "Select for try-on"}
                    </MenuItem>
                    <MenuItem className="rail-tile__menu-item" value="preview">
                      <MenuItemIcon>
                        <Expand size={14} aria-hidden="true" />
                      </MenuItemIcon>
                      Preview full image
                    </MenuItem>
                    <MenuItem
                      className="rail-tile__menu-item"
                      value="extract"
                      data-agent-confirm="Send this wardrobe photo to Muse (Meta) once to identify visible products. Charges may apply."
                    >
                      <MenuItemIcon>
                        <Sparkles size={14} aria-hidden="true" />
                      </MenuItemIcon>
                      Extract objects
                    </MenuItem>
                    <MenuItem className="rail-tile__menu-item" value="use-model">
                      <MenuItemIcon>
                        <UserRound size={14} aria-hidden="true" />
                      </MenuItemIcon>
                      Use as my photo
                    </MenuItem>
                    <MenuSeparator className="rail-tile__menu-sep" />
                    <MenuItem
                      className="rail-tile__menu-item"
                      value="remove"
                      destructive
                      data-agent-hidden=""
                    >
                      <MenuItemIcon>
                        <X size={14} aria-hidden="true" />
                      </MenuItemIcon>
                      Remove
                    </MenuItem>
                  </MenuContent>
                </Menu>
              </div>
            );
          })}

          <button
            type="button"
            className="stamp rail-tile rail-tile--add"
            aria-label="Add to wardrobe"
            disabled={busy}
            onClick={onAddClick}
          >
            <Plus size={17} aria-hidden="true" />
            Add
          </button>

          {items.length <= 1 && (
            <p className="clothes-rail__hint">
              Right-click a product photo while shopping to add it here.
            </p>
          )}
        </div>

        {metrics.canScrollRight && (
          <button
            ref={nextBtnRef}
            type="button"
            className="clothes-rail__nav clothes-rail__nav--next"
            aria-label="Scroll clothes right"
            title="More clothes on the right"
            onClick={() => slideBy(1)}
          >
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        )}
      </div>

      {metrics.canScroll && (
        <div
          className="clothes-rail__scrubber"
          data-dragging={scrubbing || undefined}
          aria-hidden="true"
          onPointerDown={handleScrubberDown}
          onPointerMove={handleScrubberMove}
          onPointerUp={handleScrubberEnd}
          onPointerCancel={handleScrubberEnd}
        >
          <span ref={scrubberTrackRef} className="clothes-rail__scrubber-track">
            <span
              className="clothes-rail__scrubber-thumb"
              style={{
                width: `${metrics.thumbRatio * 100}%`,
                transform: `translateX(${thumbOffsetPct}%)`,
              }}
            />
          </span>
        </div>
      )}
    </section>
  );
}
