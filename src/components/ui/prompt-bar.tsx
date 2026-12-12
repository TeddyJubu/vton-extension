import { useLayoutEffect, useState, type RefObject } from "react";
import "./prompt-bar.css";

const MAX_HEIGHT = 110;

/** Auto-growing text field with a send button. Enter sends; Shift+Enter adds a line. */
export function PromptBar({
  placeholder,
  ariaLabel,
  sendLabel,
  confirm,
  describedBy,
  maxLength,
  sendEnabled,
  defaultValue,
  autoFocus,
  inputRef,
  onSend,
}: {
  placeholder: string;
  ariaLabel: string;
  sendLabel: string;
  /** Agent confirmation disclosure for the send button. */
  confirm: string;
  describedBy: string;
  maxLength: number;
  /** False disables sending until the host enables it. */
  sendEnabled: boolean;
  /** Initial draft. The draft stays after sending, so a failed send can retry. */
  defaultValue: string;
  autoFocus: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onSend: (text: string) => void;
}) {
  const [draft, setDraft] = useState(defaultValue);
  const text = draft.trim();
  const canSend = !!text && sendEnabled;
  const focusInput = () => inputRef.current?.focus({ preventScroll: true });

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "0px";
    input.style.height = `${Math.min(input.scrollHeight, MAX_HEIGHT)}px`;
    input.style.overflowY = input.scrollHeight > MAX_HEIGHT ? "auto" : "hidden";
  }, [draft, inputRef]);

  function send() {
    if (!canSend) return;
    onSend(text);
    focusInput();
  }

  return (
    <div className="prompt-bar" role="presentation" onClick={focusInput}>
      <textarea
        ref={inputRef}
        rows={1}
        value={draft}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        data-agent-secret=""
        maxLength={maxLength}
        autoFocus={autoFocus}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            event.shiftKey ||
            event.nativeEvent.isComposing
          )
            return;
          event.preventDefault();
          send();
        }}
      />
      <button
        type="button"
        className="prompt-bar__send"
        disabled={!canSend}
        aria-label={sendLabel}
        data-agent-confirm={confirm}
        onMouseDown={(event) => event.preventDefault()}
        onClick={send}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="currentColor"
          stroke="currentColor"
          strokeLinejoin="round"
        >
          <path d="M12 4.5 18.5 11H14.25V19.5H9.75V11H5.5Z" />
        </svg>
      </button>
    </div>
  );
}
