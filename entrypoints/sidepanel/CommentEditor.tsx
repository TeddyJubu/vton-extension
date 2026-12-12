import { CornerDownRight, MapPin, Sparkles } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CommentTurn, PhotoComment } from "../../src/render";
import { Button } from "../../src/components/ui/button";
import { ThoughtLine } from "../../src/components/ui/thought-line";
import { PromptBar } from "../../src/components/ui/prompt-bar";

const disclosure =
  "Enter sends your photo and thread context to Muse if set. Edits use fal.ai. Without Muse, every message requests an edit. Charges may apply.";

function Message({
  agent = false,
  text,
  time,
}: {
  agent?: boolean;
  text: string;
  time?: number;
}) {
  return (
    <div className="comment-message">
      <span
        className={agent ? "comment-avatar agent" : "comment-avatar"}
        aria-hidden="true"
      >
        {agent ? <Sparkles size={14} /> : "Y"}
      </span>
      <div>
        <strong>{agent ? "VTON" : "You"}</strong>
        {time && (
          <time dateTime={new Date(time).toISOString()}>
            {new Date(time).toLocaleTimeString([], {
              hour: "numeric",
              minute: "2-digit",
            })}
          </time>
        )}
        <p data-agent-secret="">{text}</p>
      </div>
    </div>
  );
}

export function CommentHistory({
  threads,
  onReply,
  busy,
}: {
  threads: CommentTurn[][];
  onReply: (index: number) => void;
  busy: boolean;
}) {
  const log = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [threads]);
  if (!threads.length) return null;
  const ordered = threads
    .map((turns, index) => ({ turns, index }))
    .sort((a, b) => a.turns.at(-1)!.answered - b.turns.at(-1)!.answered);
  return (
    <div
      ref={log}
      role="log"
      className="comment-log"
      aria-label="Comment threads"
    >
      {ordered.map(({ turns, index }) => (
        <article key={index} aria-label={`Pin ${index + 1}`}>
          {turns.map((turn, i) => (
            <div className="comment-pair" key={i}>
              <Message text={turn.text} time={turn.sent} />
              <Message agent text={turn.reply} time={turn.answered} />
            </div>
          ))}
          <Button
            disabled={busy}
            className="thread-reply"
            aria-label={`Reply to pin ${index + 1}`}
            onClick={() => onReply(index)}
          >
            <CornerDownRight /> Reply <span>Pin {index + 1}</span>
          </Button>
        </article>
      ))}
    </div>
  );
}

export function CommentEditor({
  photo,
  busy,
  initial,
  thread,
  onSubmit,
  onClose,
}: {
  busy: boolean;
  initial?: PhotoComment;
  thread?: number;
  photo: HTMLImageElement;
  onSubmit: (comment: PhotoComment) => void;
  onClose: () => void;
}) {
  const [point, setPoint] = useState<{ x: number; y: number } | undefined>(
    initial,
  );
  const [submitted, setSubmitted] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const ratio = photo.naturalWidth / photo.naturalHeight;
  return (
    <div
      className="comment-composer"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      {createPortal(
        <button
          hidden={busy}
          type="button"
          autoFocus={!initial}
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
      {busy ? (
        <div className="pending-comment">
          <Message text={submitted} />
          <div className="comment-message">
            <span className="comment-avatar agent" aria-hidden="true">
              <Sparkles size={14} />
            </span>
            <div>
              <strong>VTON</strong>
              <ThoughtLine fontSize={13} collapsible={false} />
            </div>
          </div>
        </div>
      ) : (
        <>
          <p id="comment-help">
            <MapPin aria-hidden="true" size={13} />
            {point
              ? thread === undefined
                ? "Pinned · Click the photo to move"
                : `Replying to pin ${thread + 1} · Click to move`
              : "Click the photo or use arrow keys to pin."}
          </p>
          <PromptBar
            className="comment-prompt"
            sources={[]}
            commands={[]}
            models={[]}
            efforts={[]}
            width={400}
            radius={14}
            background="#ffffff"
            color="#26262b"
            menuBackground="#ffffff"
            placeholder={initial ? "Add a reply…" : "Add a comment…"}
            ariaLabel="Edit instruction"
            sendLabel="Apply comment"
            confirm={disclosure}
            maxLength={1000}
            secret
            describedBy="comment-cost"
            sendEnabled={!!point}
            clearOnSend={false}
            defaultValue={submitted}
            autoFocus={!!initial}
            inputRef={input}
            onSend={(value) => {
              setSubmitted(value);
              if (!busy && point)
                onSubmit({ x: point.x, y: point.y, text: value });
            }}
          />
          <p id="comment-cost">{disclosure}</p>
        </>
      )}
    </div>
  );
}
