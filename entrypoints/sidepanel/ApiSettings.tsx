import { Check, LockKeyhole } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../src/components/ui/button";
import { readKey, removeKey, saveKey, type Provider } from "../../src/render";

function KeyField({
  provider,
  title,
  description,
  placeholder,
  disabled,
}: {
  provider: Provider;
  title: string;
  description: string;
  placeholder: string;
  disabled: boolean;
}) {
  const [saved, setSaved] = useState(false);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    readKey(provider).then(
      (key) => setSaved(!!key),
      () => setStatus("Could not read local storage."),
    );
  }, [provider]);
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setStatus("");
        try {
          await saveKey(provider, draft);
          setDraft("");
          setSaved(true);
          setStatus("Key saved locally. Not yet validated.");
        } catch {
          setStatus("Could not save. Enter a key without spaces.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor={`${provider}-key`}>
        {title}
        {saved && (
          <span className="stored-key">
            <Check aria-hidden="true" /> Saved
          </span>
        )}
      </label>
      <p className="note">{description}</p>
      <input
        id={`${provider}-key`}
        type="password"
        data-agent-secret=""
        autoComplete="off"
        spellCheck={false}
        value={draft}
        placeholder={
          saved ? "A key is saved. Enter a replacement." : placeholder
        }
        onChange={(event) => setDraft(event.target.value)}
      />
      <div className="row">
        <Button type="submit" disabled={busy || !draft.trim() || disabled}>
          Save key
        </Button>
        <Button
          type="button"
          disabled={busy || !saved || disabled}
          onClick={async () => {
            setBusy(true);
            try {
              await removeKey(provider);
              setDraft("");
              setSaved(false);
              setStatus("Key removed from this browser.");
            } catch {
              setStatus("Could not remove the key. Try again.");
            } finally {
              setBusy(false);
            }
          }}
        >
          Remove key
        </Button>
      </div>
      <p role="status">
        {status || (saved ? "Key saved on this device" : "No API key saved")}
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
        <LockKeyhole aria-hidden="true" /> Provider API keys
      </h2>
      <p>
        Keys stay in this browser, never synced or stored on our server. Each
        key goes only to its provider when you confirm a request.
      </p>
      <KeyField
        provider="fal"
        title="fal.ai API key"
        description="FLUX.3 Klein · Required for renders and extraction."
        placeholder="Paste your fal.ai key"
        disabled={disabled}
      />
      <KeyField
        provider="muse"
        title="Meta Model API key"
        description="Muse Ember 1.1 · Required for extraction and chat. Optional for try-on."
        placeholder="Paste your Meta Model API key"
        disabled={disabled}
      />
      <p>
        Local storage is not an encrypted vault. Removing a key here does not
        revoke it at the provider.
      </p>
    </section>
  );
}
