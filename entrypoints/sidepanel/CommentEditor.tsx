import { ArrowUp, X } from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PhotoComment } from "../../src/render";
import { Button } from "../../src/components/ui/button";

const disclosure =
  "Enter sends the photo, target and instruction for one fal.ai edit, using Muse if configured. Charges may apply even if canceled.";

export function CommentEditor({
  photo,
  busy,
  onSubmit,
  onClose,
}: {
  busy: boolean;
  photo: HTMLImageElement;
  onSubmit: (comment: PhotoComment) => void;
  onClose: () => void;
}) {
  const [point, setPoint] = useState<{ x: number; y: number }>();
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const ratio = photo.naturalWidth / photo.naturalHeight;
  return (
    <div
      hidden={busy}
      className="comment-editor"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      {createPortal(
        <button
          hidden={busy}
          type="button"
          autoFocus
          className="comment-target"
          aria-label="Choose an edit point"
          aria-describedby="comment-help"
          style={{
            width: `min(100%, ${100 * ratio}cqh)`,
            height: `min(100%, ${100 / ratio}cqw)`,
          }}
          onKeyDown={(event) => {
            if (
              !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
                event.key,
              )
            )
              return;
            event.preventDefault();
            const { x, y } = point ?? { x: 0.5, y: 0.5 };
            const step = event.shiftKey ? 0.01 : 0.05;
            setPoint({
              x: Math.max(
                0,
                Math.min(
                  1,
                  x +
                    (event.key === "ArrowLeft"
                      ? -step
                      : event.key === "ArrowRight"
                        ? step
                        : 0),
                ),
              ),
              y: Math.max(
                0,
                Math.min(
                  1,
                  y +
                    (event.key === "ArrowUp"
                      ? -step
                      : event.key === "ArrowDown"
                        ? step
                        : 0),
                ),
              ),
            });
          }}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setPoint(
              event.detail
                ? {
                    x: (event.clientX - rect.left) / rect.width,
                    y: (event.clientY - rect.top) / rect.height,
                  }
                : (point ?? { x: 0.5, y: 0.5 }),
            );
            input.current?.focus();
          }}
        >
          {point && (
            <span
              className="comment-pin"
              style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
            />
          )}
        </button>,
        photo.parentElement!,
      )}
      <div className="row">
        <strong>Comment edit</strong>
        <Button aria-label="Cancel comment" onClick={onClose}>
          <X />
        </Button>
      </div>
      <p id="comment-help">
        {point
          ? "Click again to move the pin."
          : "Click the photo or use the arrow keys to place a pin."}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (point && text.trim()) onSubmit({ ...point, text: text.trim() });
        }}
      >
        <input
          ref={input}
          aria-label="Edit instruction"
          aria-describedby="comment-cost"
          data-agent-secret=""
          maxLength={1000}
          placeholder="Change this dress to red…"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button
          type="submit"
          aria-label="Apply comment"
          className="primary"
          data-agent-confirm={disclosure}
          disabled={!point || !text.trim()}
        >
          <ArrowUp />
        </Button>
      </form>
      <p id="comment-cost">{disclosure}</p>
    </div>
  );
}
