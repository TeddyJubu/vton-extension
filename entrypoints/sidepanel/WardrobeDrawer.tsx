import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Toggle } from "@ui-sdk/react/toggle";
import { Check, Expand, Plus, Sparkles, X } from "lucide-react";
import { useEffect, useState, type CSSProperties, type DragEvent } from "react";
import { Button } from "../../src/components/ui/button";
import { plural } from "../../src/format";
import { dragWardrobeItem, dropped, internal, type Item } from "../../src/images";
import { maxSceneItems } from "../../src/render";
import FolderFloat from "./FolderFloat";

export function WardrobeDrawer({
  open,
  onOpenChange,
  items,
  selected,
  busy,
  hasModel,
  onToggleItem,
  onInspectItem,
  onRemoveItem,
  onAddFile,
  onDropInput,
  onTrySelected,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: Item[];
  selected: Item[];
  busy: boolean;
  hasModel: boolean;
  onToggleItem: (item: Item, pressed: boolean, smooth?: boolean) => void;
  onInspectItem: (item: Item) => void;
  onRemoveItem: (item: Item) => void;
  onAddFile: () => void;
  onDropInput: (input: File | string) => void;
  onTrySelected: () => void;
}) {
  const [folderOpen, setFolderOpen] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Auto-fan the playful physics folder whenever the drawer opens.
  useEffect(() => {
    if (open) setFolderOpen(true);
    else setDragging(false);
  }, [open]);

  const selectedIds = new Set(selected.map((s) => s.id));

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    if (busy || event.dataTransfer.types.includes(internal)) return;
    const input = dropped(event.dataTransfer);
    if (input) onDropInput(input);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} modal="trap-focus">
      <DialogBackdrop className="sheet-backdrop" data-dragging={dragging} />
      <DialogContent
        className="wardrobe-sheet"
        data-dragging={dragging}
        inert={!open}
        aria-label="Wardrobe"
      >
        <div className="sheet-grab" aria-hidden="true" />
        <div className="wardrobe-sheet__head">
          <div>
            <DialogTitle className="wardrobe-sheet__title">
              Wardrobe
            </DialogTitle>
            <DialogDescription className="wardrobe-sheet__sub">
              {plural(items.length, "saved item")} · Layer up to {maxSceneItems}
            </DialogDescription>
          </div>
          <div className="wardrobe-sheet__head-actions">
            <Button
              type="button"
              className="compact-btn"
              aria-label="Add to wardrobe"
              onClick={onAddFile}
              disabled={busy}
            >
              <Plus size={14} aria-hidden="true" /> Add
            </Button>
            <DialogClose
              className="sheet-close-btn"
              aria-label="Close wardrobe drawer"
            >
              <X size={15} aria-hidden="true" />
            </DialogClose>
          </div>
        </div>

        <div
          className="wardrobe-sheet__body packet"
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
          <FolderFloat
            open={folderOpen}
            onOpenChange={setFolderOpen}
            items={items}
          >
            {items.length === 0 ? (
              <p className="wardrobe-empty">
                Drop images here, upload with Add, or right-click any outfit on
                the web.
              </p>
            ) : (
              items.map((item, index) => {
                const isSelected = selectedIds.has(item.id);
                const tilt = `${((index % 5) - 2) * 2.2}deg`;
                const delay = `${Math.min(index, 6) * 40}ms`;
                return (
                  <div
                    key={item.id}
                    className="card"
                    style={
                      {
                        "--tilt": tilt,
                        "--delay": delay,
                      } as CSSProperties
                    }
                  >
                    <Toggle
                      className="stamp wardrobe-card__img-btn"
                      aria-label={`Select saved item ${index + 1}`}
                      pressed={isSelected}
                      disabled={busy}
                      draggable={hasModel && !busy}
                      onDragStart={(event) => {
                        dragWardrobeItem(event.dataTransfer, item);
                        setDragging(true);
                      }}
                      onDragEnd={() => setDragging(false)}
                      onPressedChange={(pressed, { reason }) =>
                    onToggleItem(item, pressed, reason === "press")
                  }
                      onDoubleClick={() => onInspectItem(item)}
                    >
                      <img
                        src={item.src}
                        alt={`Saved clothing item ${index + 1}`}
                        draggable={false}
                      />
                      <span className="wardrobe-card__check" aria-hidden="true">
                          <Check size={11} strokeWidth={3} />
                        </span>
                    </Toggle>
                    <div className="wardrobe-card__tools">
                      <button
                        type="button"
                        className="wardrobe-card__mini"
                        aria-label={`Inspect and extract item ${index + 1}`}
                        title="Inspect & extract pieces"
                        disabled={busy}
                        onClick={() => onInspectItem(item)}
                      >
                        <Expand size={11} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="wardrobe-card__mini danger"
                        data-agent-hidden=""
                        aria-label={`Remove item ${index + 1}`}
                        title="Remove"
                        disabled={busy}
                        onClick={() => onRemoveItem(item)}
                      >
                        <X size={11} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </FolderFloat>
        </div>

        <div className="wardrobe-sheet__foot">
          <Button
            type="button"
            className="wardrobe-sheet__done"
            onClick={() => onOpenChange(false)}
          >
            Done
          </Button>
          {selected.length > 0 && hasModel && (
            <Button
              type="button"
              className="wardrobe-sheet__try"
              disabled={busy}
              data-agent-confirm="Sends your photo and selected clothes to Meta and fal.ai to render a try-on. Charges may apply."
              onClick={() => {
                onOpenChange(false);
                onTrySelected();
              }}
            >
              <Sparkles size={14} aria-hidden="true" />
              {selected.length === 1
                ? "Try it on"
                : `Try on ${selected.length} items`}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
