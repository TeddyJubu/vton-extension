import { Toggle } from "@ui-sdk/react/toggle";
import { Columns2, History, LoaderCircle, Undo2, Upload, X } from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type RefObject,
} from "react";
import { Button } from "../../src/components/ui/button";
import { HalftoneGlassSquircle } from "../../src/components/ui/image-generation-loader";
import fittingSketch from "../../src/fitting-sketch.svg";
import { dropped, internal, type Item } from "../../src/images";
import type { CommentTurn, PhotoComment } from "../../src/render";
import type { GenerationEntry } from "../../src/stylist-types";

// Only needed once a result exists / while rendering; keep motion + OpenUI off the startup path.
const ImageCompare = lazy(() =>
  import("../../src/components/arc/image-compare/image-compare").then((m) => ({
    default: m.ImageCompare,
  })),
);
const PlacementStatus = lazy(() => import("./PlacementStatus"));
const CommentEditor = lazy(() =>
  import("./CommentEditor").then((m) => ({ default: m.CommentEditor })),
);
const CommentHistory = lazy(() =>
  import("./CommentEditor").then((m) => ({ default: m.CommentHistory })),
);

export function StageView({
  model,
  result,
  selected,
  onDropItem,
  onRemoveItem,
  preview,
  splitMode,
  checking,
  busy,
  placementUi,
  generations,
  canUndo,
  commentPhoto,
  commentThread,
  threads,
  photoRef,
  onPreviewChange,
  onSplitModeChange,
  onUploadClick,
  onClearModel,
  onDropModel,
  onCancelRender,
  onUndo,
  onOpenHistory,
  onOpenCommentAtPhoto,
  onReplyThread,
  onSubmitComment,
  onCloseComment,
}: {
  model: string;
  result: string;
  selected: Item[];
  onDropItem: (id: string) => void;
  onRemoveItem: (item: Item) => void;
  preview: boolean;
  splitMode: boolean;
  checking: boolean;
  busy: boolean;
  placementUi: string;
  generations: GenerationEntry[];
  canUndo: boolean;
  commentPhoto?: HTMLImageElement;
  commentThread?: number;
  threads: CommentTurn[][];
  photoRef: RefObject<HTMLImageElement | null>;
  onPreviewChange: (pressed: boolean) => void;
  onSplitModeChange: (pressed: boolean) => void;
  onUploadClick: () => void;
  onClearModel: () => void;
  onDropModel: (input: File | string) => void;
  onCancelRender: () => void;
  onUndo: () => void;
  onOpenHistory: () => void;
  onOpenCommentAtPhoto: () => void;
  onReplyThread: (index: number) => void;
  onSubmitComment: (comment: PhotoComment) => void;
  onCloseComment: () => void;
}) {
  const [dragOver, setDragOver] = useState<"photo" | "item" | null>(null);
  const [outfitScroll, setOutfitScroll] = useState({ up: false, down: false });
  const cards = useRef<HTMLDivElement>(null);
  const canDrop = !busy && !checking && !commentPhoto;
  const visiblePhoto = preview && result ? result : model;
  const hasResult = Boolean(result && model);
  const showSplit = hasResult && splitMode && !commentPhoto;

  const syncOutfitScroll = useCallback(() => {
    const list = cards.current;
    if (!list) {
      setOutfitScroll((prev) =>
        prev.up || prev.down ? { up: false, down: false } : prev,
      );
      return;
    }
    const maxScroll = Math.max(0, list.scrollHeight - list.clientHeight);
    const up = list.scrollTop > 2;
    const down = list.scrollTop < maxScroll - 2;
    setOutfitScroll((prev) =>
      prev.up === up && prev.down === down ? prev : { up, down },
    );
  }, []);

  useLayoutEffect(() => {
    const list = cards.current;
    if (list && !list.contains(document.activeElement)) {
      list.scrollTop = list.scrollHeight;
    }
    syncOutfitScroll();
  }, [selected, model, busy, syncOutfitScroll]);

  useEffect(() => {
    const list = cards.current;
    if (!list || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => syncOutfitScroll());
    ro.observe(list);
    return () => ro.disconnect();
  }, [selected.length, model, busy, commentPhoto, syncOutfitScroll]);

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(null);
    if (!canDrop) return;
    if (event.dataTransfer.types.includes(internal)) {
      if (model) onDropItem(event.dataTransfer.getData(internal));
      return;
    }
    const input = dropped(event.dataTransfer);
    if (input) onDropModel(input);
  }

  return (
    <section className="stage-shell" aria-label="Fitting stage">
      <div
        className="stage-frame"
        data-empty={!model}
        data-over={dragOver}
        data-busy={busy}
        onDragOver={(e) => {
          e.preventDefault();
          const item = e.dataTransfer.types.includes(internal);
          if (!canDrop || (item && !model)) {
            e.dataTransfer.dropEffect = "none";
            return;
          }
          e.dataTransfer.dropEffect = "copy";
          setDragOver(item ? "item" : "photo");
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(null);
        }}
        onDrop={handleDrop}
      >
        {!model ? (
          <button
            type="button"
            className="stage-empty"
            onClick={onUploadClick}
            disabled={checking || busy}
            aria-label="Add your full-body photo"
          >
            <span className="stage-art" aria-hidden="true">
              <img src={fittingSketch} alt="" draggable={false} />
            </span>
            <span className="stage-empty__copy" role="status">
              <strong>
                {checking ? "Checking your photo…" : "Your fitting room"}
              </strong>
              <span>
                {checking
                  ? "Verifying on this device"
                  : "Drop a full-length photo with your face in view."}
              </span>
            </span>
            {checking && (
              <LoaderCircle
                className="stage-empty__spin spin"
                size={18}
                aria-hidden="true"
              />
            )}
          </button>
        ) : (
          <>
            <div className="stage-media">
              {/* Both photos stay mounted, so Before and After crossfade and can be reversed midway. */}
              {[model, result].map((src, index) => {
                const after = index === 1;
                const shown = !showSplit && after === (visiblePhoto !== model);
                return (
                  src && (
                    <img
                      key={after ? src : "before"}
                      ref={shown ? photoRef : undefined}
                      src={src}
                      alt={shown ? (after ? "Edited scene" : "Model photo") : ""}
                      aria-hidden={!shown}
                      className="stage-photo"
                      decoding="sync"
                      draggable={false}
                      data-shown={shown}
                      data-editable={shown && hasResult && !busy && !commentPhoto}
                      onClick={() => {
                        if (hasResult && !busy && !commentPhoto) {
                          onOpenCommentAtPhoto();
                        }
                      }}
                    />
                  )
                );
              })}
              {showSplit && (
                <Suspense
                  fallback={<img src={result} alt="" className="stage-photo" draggable={false} />}
                >
                  <ImageCompare
                    className="stage-split"
                    aspectRatio="3 / 4"
                    labels={false}
                    label="Compare before and after try-on"
                    before={<img src={model} alt="Original model photo" />}
                    after={<img src={result} alt="Edited scene" />}
                  />
                </Suspense>
              )}
            </div>

            {selected.length > 0 && !busy && !commentPhoto && (
              <div
                ref={cards}
                className="stage-outfit"
                data-dense={selected.length >= 4 || undefined}
                data-more-up={outfitScroll.up || undefined}
                data-more-down={outfitScroll.down || undefined}
                role="group"
                aria-label="Selected for try-on"
                onScroll={syncOutfitScroll}
              >
                {selected.map((item, index) => (
                  <Button
                    key={item.id}
                    type="button"
                    className="stage-outfit__card"
                    disabled={checking}
                    aria-label={`Remove item ${index + 1} from try-on`}
                    title="Remove from try-on"
                    onClick={(event) => {
                      const button = event.currentTarget;
                      const next = button.nextElementSibling ?? button.previousElementSibling;
                      if (next instanceof HTMLElement) next.focus();
                      else document.getElementById(`wardrobe-item-${item.id}`)?.focus();
                      onRemoveItem(item);
                    }}
                  >
                    <img src={item.src} alt="" draggable={false} />
                    <X size={14} aria-hidden="true" />
                  </Button>
                ))}
              </div>
            )}

            {/* Top-left: Before / After + Split toggle (only once a result exists) */}
            {hasResult && !commentPhoto && (
              <div className="stage-seg" role="group" aria-label="Compare mode">
                <button
                  type="button"
                  className={`stage-seg__btn ${!preview && !splitMode ? "active" : ""}`}
                  aria-pressed={!preview && !splitMode}
                  onClick={() => {
                    onSplitModeChange(false);
                    onPreviewChange(false);
                  }}
                >
                  Before
                </button>
                <Toggle
                  className="stage-seg__btn stage-seg__after"
                  aria-label="Show edit"
                  pressed={preview && !splitMode}
                  onPressedChange={(pressed) => {
                    onSplitModeChange(false);
                    onPreviewChange(pressed);
                  }}
                >
                  After
                </Toggle>
                <Toggle
                  className="stage-seg__split"
                  aria-label="Split compare"
                  title="Split curtain compare"
                  pressed={splitMode}
                  onPressedChange={(pressed) => onSplitModeChange(pressed)}
                >
                  <Columns2 size={13} aria-hidden="true" />
                </Toggle>
              </div>
            )}

            {/* Top-right: Change photo + clear */}
            {!busy && !commentPhoto && (
              <div className="stage-top-right">
                <button
                  type="button"
                  className="stage-pill-light"
                  onClick={onUploadClick}
                  aria-label="Change photo"
                >
                  <Upload size={12} aria-hidden="true" /> Change
                </button>
                <button
                  type="button"
                  className="stage-pill-icon"
                  data-agent-hidden=""
                  onClick={onClearModel}
                  aria-label="Remove model photo"
                  title="Remove photo"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Bottom-left: Contextual Session History pill (ONLY when >= 2 renders exist) */}
            {generations.length >= 2 && !busy && !commentPhoto && (
              <button
                type="button"
                className="stage-pill-dark stage-bl"
                onClick={onOpenHistory}
                aria-label={`Compare ${generations.length} session looks`}
              >
                <History size={12} aria-hidden="true" /> {generations.length}{" "}
                looks
              </button>
            )}

            {/* Bottom-right: Contextual Undo pill (ONLY when undoable) */}
            {canUndo && !busy && !commentPhoto && (
              <button
                type="button"
                className="stage-pill-light stage-br"
                onClick={onUndo}
                aria-label="Undo edit"
              >
                <Undo2 size={12} aria-hidden="true" /> Undo
              </button>
            )}

            {/* Render overlay */}
            {busy && !commentPhoto && (
              <div className="stage-loading" role="status" aria-live="polite">
                <HalftoneGlassSquircle
                  className="stage-loader-squircle"
                  dotScale={7}
                />
                <div className="stage-loading__meta">
                  <span className="stage-loading__mode">
                    <Suspense fallback={"\u00a0"}>
                      <PlacementStatus
                        response={placementUi || 'root = Placement("Analyze")'}
                      />
                    </Suspense>
                  </span>
                  <span className="stage-loading__sub">
                    Rendering your look…
                  </span>
                </div>
                <Button
                  type="button"
                  className="stage-loading__cancel"
                  onClick={onCancelRender}
                >
                  Cancel
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Contextual Pin Comment Editor (only mounted when Edit a detail is active) */}
      {commentPhoto && (
        <div
          className="stage-comment-tray comment-editor"
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) onCloseComment();
          }}
        >
          <div className="stage-comment-tray__head">
            <strong>Edit a detail</strong>
            <button
              type="button"
              className="stage-comment-tray__close"
              onClick={onCloseComment}
              aria-label={busy ? "Cancel detail edit" : "Close detail editor"}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <Suspense>
            <CommentEditor
              key={commentThread ?? "new"}
              photo={commentPhoto}
              busy={busy}
              thread={commentThread}
              initial={
                commentThread !== undefined
                  ? threads[commentThread]?.at(-1)
                  : undefined
              }
              onSubmit={onSubmitComment}
            />
          </Suspense>
          {threads.length > 0 && (
            <Suspense>
              <CommentHistory
                threads={threads}
                onReply={onReplyThread}
                busy={busy}
              />
            </Suspense>
          )}
        </div>
      )}
    </section>
  );
}
