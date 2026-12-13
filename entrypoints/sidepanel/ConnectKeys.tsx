import { Check, ExternalLink, LoaderCircle, LockKeyhole } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "../../src/components/ui/button";
import {
  checkKey,
  cleanKey,
  readKey,
  saveKey,
  type Provider,
} from "../../src/render";
import "./Onboarding.css";

export const providerInfo = {
  fal: {
    name: "fal.ai",
    label: "fal.ai API key",
    purpose: "Makes your try-on images.",
    href: "https://fal.ai/dashboard/keys",
    steps:
      "Sign in, create a key with the API preset, then copy it. Your account needs some credit.",
    lookalike: /^LLM_/,
    other: "Meta",
  },
  muse: {
    name: "Meta",
    label: "Meta Model API key",
    purpose: "Works out how each item should be worn.",
    href: "https://dev.meta.ai/",
    steps:
      "Sign in, open API keys, choose Create API key, then copy it. Meta shows it only once.",
    lookalike: /^[\da-f]{8}-[\da-f-]{27}:/i,
    other: "fal.ai",
  },
} as const;

type Status = "idle" | "checking" | "connected" | "unchecked" | "error";

/** One key: cleaned, checked with its provider for free, and saved unless rejected. */
export function useKeyField(provider: Provider) {
  const info = providerInfo[provider];
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");
  const latest = useRef(0);

  const finish = (next: Status, text: string) => {
    setStatus(next);
    setMessage(text);
    return next;
  };

  function edit(value: string) {
    latest.current++;
    setDraft(value);
    finish("idle", "");
  }

  async function submit(value = draft): Promise<Status> {
    const key = cleanKey(value);
    if (!key) return finish("error", `Paste your ${info.name} key here.`);
    if (/\s/.test(key))
      return finish("error", "That has a space in it. Copy just the key.");
    if (info.lookalike.test(key))
      return finish(
        "error",
        `That looks like your ${info.other} key. Paste your ${info.name} key here.`,
      );
    const run = ++latest.current;
    finish("checking", `Checking with ${info.name}…`);
    const answer = await checkKey(provider, key);
    // The user edited the field while this check was running.
    if (run !== latest.current) return "idle";
    if (answer === "rejected")
      return finish(
        "error",
        `${info.name} didn’t accept this key. Copy it again, or create a new one.`,
      );
    try {
      await saveKey(provider, key);
    } catch {
      return finish("error", "Chrome couldn’t save this key. Try again.");
    }
    if (run !== latest.current) return "idle";
    if (answer === "ok") {
      setDraft("");
      return finish("connected", `${info.name} accepted this key.`);
    }
    return finish(
      "unchecked",
      `Saved, but ${info.name} couldn’t be reached to check it.`,
    );
  }

  return { draft, edit, finish, message, status, submit };
}

function ConnectField({
  provider,
  field,
  inputRef,
  onPasted,
}: {
  provider: Provider;
  field: ReturnType<typeof useKeyField>;
  inputRef: RefObject<HTMLInputElement | null>;
  onPasted: () => void;
}) {
  const info = providerInfo[provider];
  const id = `connect-${provider}`;
  const { status, message } = field;

  if (status === "connected")
    return (
      <div className="connect-field" data-status={status}>
        <div className="connect-field__head">
          <strong>{info.name}</strong>
          <span className="connect-field__ok" role="status">
            <Check aria-hidden="true" /> Connected
          </span>
        </div>
        <Button
          className="text-button"
          aria-label={`Change ${info.name} key`}
          onClick={() => {
            field.edit("");
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
        >
          Change key
        </Button>
      </div>
    );

  return (
    <div className="connect-field" data-status={status}>
      <div className="connect-field__head">
        <label htmlFor={id}>{info.label}</label>
        <a href={info.href} target="_blank" rel="noreferrer">
          Get {info.name} key <ExternalLink aria-hidden="true" />
        </a>
      </div>
      <p id={`${id}-help`}>
        {info.purpose} {info.steps}
      </p>
      <input
        ref={inputRef}
        id={id}
        type="password"
        data-agent-secret=""
        autoComplete="off"
        spellCheck={false}
        placeholder="Paste key"
        value={field.draft}
        aria-invalid={status === "error"}
        aria-describedby={`${id}-help ${id}-status`}
        onChange={(event) => {
          const { value } = event.target;
          field.edit(value);
          if ((event.nativeEvent as InputEvent).inputType === "insertFromPaste")
            void field.submit(value).then((next) => {
              if (next === "connected") onPasted();
            });
        }}
      />
      <p id={`${id}-status`} className="connect-field__status" role="status">
        {status === "checking" && (
          <LoaderCircle className="spin" aria-hidden="true" />
        )}
        {message}
      </p>
    </div>
  );
}

export function ConnectKeys({
  onConnected,
  onSkip,
  skipLabel,
}: {
  onConnected: () => void;
  onSkip: () => void;
  skipLabel: string;
}) {
  const fal = useKeyField("fal");
  const muse = useKeyField("muse");
  const falInput = useRef<HTMLInputElement>(null);
  const museInput = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // A key saved earlier (or before the panel was closed) is already connected.
  useEffect(() => {
    for (const [provider, field] of [
      ["fal", fal],
      ["muse", muse],
    ] as const)
      void readKey(provider).then(
        (key) => key && field.finish("connected", ""),
        () => field.finish("error", "Chrome couldn’t read saved keys."),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statuses = [fal.status, muse.status];
  const checking = statuses.includes("checking");
  const saved = (status: Status) =>
    status === "connected" || status === "unchecked";
  const allConnected = statuses.every((status) => status === "connected");
  const usable = statuses.every(saved);

  // Runs after the accepted field has been swapped out, so focus can't be lost.
  const [pasted, setPasted] = useState(0);
  useEffect(() => {
    if (pasted)
      (falInput.current ?? museInput.current ?? button.current)?.focus();
  }, [pasted]);
  const nextEmpty = () => setPasted((count) => count + 1);

  return (
    <form
      className="onboarding connect"
      aria-labelledby="connect-title"
      data-agent-hidden=""
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (checking) return;
        const results = await Promise.all(
          [fal, muse].map((field) =>
            field.status === "connected" ? "connected" : field.submit(),
          ),
        );
        if (results.every((result) => result === "connected")) onConnected();
        else if (results[0] === "error") falInput.current?.focus();
        else if (results[1] === "error") museInput.current?.focus();
      }}
    >
      <header>
        <h2 id="connect-title">Connect your accounts</h2>
        <p>
          VTON runs on your own fal.ai and Meta accounts. Paste a key from each
          to start. Checking a key is free.
        </p>
      </header>
      <ConnectField
        provider="fal"
        field={fal}
        inputRef={falInput}
        onPasted={nextEmpty}
      />
      <ConnectField
        provider="muse"
        field={muse}
        inputRef={museInput}
        onPasted={nextEmpty}
      />
      <div className="onboarding__actions">
        <Button
          ref={button}
          type="submit"
          className="primary"
          disabled={checking}
        >
          {checking
            ? "Checking…"
            : allConnected
              ? "Continue"
              : usable
                ? "Check again"
                : "Connect"}
        </Button>
        {usable && !allConnected && (
          <Button className="secondary" onClick={onConnected}>
            Continue without checking
          </Button>
        )}
        <Button className="text-button" onClick={onSkip}>
          {skipLabel}
        </Button>
      </div>
      <p className="connect__privacy">
        <LockKeyhole aria-hidden="true" />
        <span>
          Keys are saved in this browser only. Each one is sent only to the
          service it belongs to.
        </span>
      </p>
    </form>
  );
}
