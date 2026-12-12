import { CornerDownRight, MapPin, Sparkles } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { clockTime } from "../../src/format";
import type { CommentTurn, PhotoComment } from "../../src/render";
import { Button } from "../../src/components/ui/button";
import { ThoughtLine } from "../../src/components/ui/thought-line";
import { PromptBar } from "../../src/components/ui/prompt-bar";

const disclosure =
  "Enter sends your photo and thread context to Muse if set. Edits use fal.ai. Without Muse, every message requests an edit. Charges may apply.";
const center = { x: 0.5, y: 0.5 };
const moves: Record<string, [x: number, y: number] | undefined> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};
const clamp = (value: number) => Math.max(0, Math.min(1, value));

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
          <time dateTime={new Date(time).toISOString()}>{clockTime(time)}</time>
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
            const move = moves[event.key];
            if (!move) return;
            event.preventDefault();
            const { x, y } = point ?? center;
            const step = event.shiftKey ? 0.01 : 0.05;
            setPoint({
              x: clamp(x + move[0] * step),
              y: clamp(y + move[1] * step),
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
                : (point ?? center),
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
            placeholder={initial ? "Add a reply…" : "Add a comment…"}
            ariaLabel="Edit instruction"
            sendLabel="Apply comment"
            confirm={disclosure}
            maxLength={1000}
            describedBy="comment-cost"
            sendEnabled={!!point}
            defaultValue={submitted}
            autoFocus={!!initial}
            inputRef={input}
            onSend={(text) => {
              setSubmitted(text);
              if (point) onSubmit({ x: point.x, y: point.y, text });
            }}
          />
          <p id="comment-cost">{disclosure}</p>
        </>
      )}
    </div>
  );
}
