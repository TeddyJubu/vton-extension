import { Check, LockKeyhole } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../src/components/ui/button";
import { readKey, removeKey, type Provider } from "../../src/render";
import { providerInfo, useKeyField } from "./ConnectKeys";

function KeyField({
  provider,
  disabled,
}: {
  provider: Provider;
  disabled: boolean;
}) {
  const info = providerInfo[provider];
  const [saved, setSaved] = useState(false);
  const field = useKeyField(provider);
  const busy = field.status === "checking";
  useEffect(() => {
    readKey(provider).then(
      (key) => setSaved(!!key),
      () => field.finish("error", "Could not read local storage."),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);
  return (
    <form
      data-status={field.status}
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await field.submit();
        if (result === "connected" || result === "unchecked") {
          field.edit("");
          setSaved(true);
          field.finish(
            result,
            result === "connected"
              ? `Key saved. ${info.name} accepted it.`
              : `Key saved, but ${info.name} couldn’t be reached to check it.`,
          );
        }
      }}
    >
      <label htmlFor={`${provider}-key`}>
        {info.label}
        {saved && (
          <span className="stored-key">
            <Check aria-hidden="true" /> Saved
          </span>
        )}
      </label>
      <p className="note">
        {info.purpose}{" "}
        <a href={info.href} target="_blank" rel="noreferrer">
          Get {info.name} key
        </a>
      </p>
      <input
        id={`${provider}-key`}
        type="password"
        data-agent-secret=""
        autoComplete="off"
        spellCheck={false}
        value={field.draft}
        aria-invalid={field.status === "error"}
        aria-describedby={`${provider}-key-status`}
        placeholder={saved ? "Paste a new key to replace it" : "Paste key"}
        onChange={(event) => field.edit(event.target.value)}
      />
      <div className="row">
        <Button
          type="submit"
          disabled={busy || !field.draft.trim() || disabled}
        >
          {busy ? "Checking…" : "Save key"}
        </Button>
        <Button
          type="button"
          disabled={busy || !saved || disabled}
          onClick={async () => {
            try {
              await removeKey(provider);
              field.edit("");
              setSaved(false);
              field.finish("idle", "Key removed from this browser.");
            } catch {
              field.finish("error", "Could not remove the key. Try again.");
            }
          }}
        >
          Remove key
        </Button>
      </div>
      <p role="status" id={`${provider}-key-status`}>
        {field.message || (saved ? "" : "No key saved")}
      </p>
    </form>
  );
}

export function ApiSettings({ disabled }: { disabled: boolean }) {
  return (
    <section
      className="api-settings"
      aria-label="Provider API keys"
      data-agent-hidden=""
    >
      <h2>
        <LockKeyhole aria-hidden="true" /> Your API keys
      </h2>
      <p>
        VTON needs both. Keys are saved in this browser only, and each one is
        sent only to the service it belongs to.
      </p>
      <KeyField provider="fal" disabled={disabled} />
      <KeyField provider="muse" disabled={disabled} />
      <p>
        Browser storage isn’t an encrypted vault. Removing a key here doesn’t
        cancel it with fal.ai or Meta.
      </p>
    </section>
  );
}
