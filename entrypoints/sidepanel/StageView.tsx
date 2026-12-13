import { Renderer } from "@openuidev/react-lang";
import { Toggle } from "@ui-sdk/react/toggle";
import { Columns2, History, LoaderCircle, Undo2, Upload, X } from "lucide-react";
import {
  lazy,
  Suspense,
  useState,
  type DragEvent,
  type RefObject,
} from "react";
import { ImageCompare } from "../../src/components/arc/image-compare/image-compare";
import { Button } from "../../src/components/ui/button";
import { HalftoneGlassSquircle } from "../../src/components/ui/image-generation-loader";
import fittingSketch from "../../src/fitting-sketch.svg";
import { dropped, internal } from "../../src/images";
import { placement } from "../../src/library";
import type { CommentTurn, PhotoComment } from "../../src/render";
import type { GenerationEntry } from "../../src/stylist-types";

const CommentEditor = lazy(() =>
  import("./CommentEditor").then((m) => ({ default: m.CommentEditor })),
);
const CommentHistory = lazy(() =>
  import("./CommentEditor").then((m) => ({ default: m.CommentHistory })),
);

export function StageView({
  model,
  result,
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
  const [dragOver, setDragOver] = useState(false);
  const visiblePhoto = preview && result ? result : model;
  const hasResult = Boolean(result && model);
  const showSplit = hasResult && splitMode && !commentPhoto;

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    if (busy || checking || event.dataTransfer.types.includes(internal)) return;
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
          if (!busy && !checking && !e.dataTransfer.types.includes(internal)) setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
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
              {showSplit ? (
                <ImageCompare
                  className="stage-split"
                  aspectRatio="3 / 4"
                  labels={false}
                  label="Compare before and after try-on"
                  before={<img src={model} alt="Original model photo" />}
                  after={<img src={result} alt="Edited scene" />}
                />
              ) : (
                <img
                  key={visiblePhoto === model ? "before" : "after"}
                  ref={photoRef}
                  src={visiblePhoto}
                  alt={preview && result ? "Edited scene" : "Model photo"}
                  className="stage-photo"
                  data-editable={hasResult && !busy && !commentPhoto}
                  onClick={() => {
                    if (hasResult && !busy && !commentPhoto) {
                      onOpenCommentAtPhoto();
                    }
                  }}
                />
              )}
            </div>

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
                    <Renderer
                      library={placement}
                      response={placementUi || 'root = Placement("Analyze")'}
                      isStreaming
                    />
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
