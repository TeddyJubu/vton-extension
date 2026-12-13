import { Toggle } from "@ui-sdk/react/toggle";
import { Check, ChevronRight, Ellipsis, FolderOpen, Plus } from "lucide-react";
import { useState, type DragEvent } from "react";
import { Button } from "../../src/components/ui/button";
import { dragWardrobeItem, dropped, internal, type Item } from "../../src/images";

export function ClothesRail({
  items,
  selected,
  busy,
  hasModel,
  onToggleItem,
  onInspectItem,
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
  onAddClick: () => void;
  onOpenDrawer: () => void;
  onDropItem: (input: File | string) => void;
  onClearSelection: () => void;
}) {
  const selectedIds = new Set(selected.map((s) => s.id));
  const [dragOver, setDragOver] = useState(false);

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    if (busy || event.dataTransfer.types.includes(internal)) return;
    const input = dropped(event.dataTransfer);
    if (input) onDropItem(input);
  }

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

      <div className="clothes-rail__track">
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
                className="rail-tile__more"
                aria-label={`Inspect item ${index + 1}`}
                title="Inspect & extract pieces"
                disabled={busy}
                onClick={(e) => {
                  e.stopPropagation();
                  onInspectItem(item);
                }}
              >
                <Ellipsis aria-hidden="true" />
              </button>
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
    </section>
  );
}
