import { Renderer } from "@openuidev/react-lang";
import { createAgent } from "@ui-sdk/react/agent";
import { createHistory, stageChanges } from "@ui-sdk/react/history";
import { observe } from "@ui-sdk/react/observe";
import { Toggle } from "@ui-sdk/react/toggle";
import {
  Download,
  Check,
  Columns2,
  LockKeyhole,
  RefreshCw,
  Sparkles,
  Undo2,
  MessageSquarePlus,
  Expand,
  Plus,
  Settings as SettingsIcon,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
} from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Button } from "../../src/components/ui/button";
import { HalftoneGlassSquircle } from "../../src/components/ui/image-generation-loader";
import {
  collection,
  dropped,
  internal,
  listen,
  NeedsAccess,
  normalize,
  remove,
  saveBatch,
  save,
  type Item,
} from "../../src/images";
import { placement, Slots, studio } from "../../src/library";
import {
  maxSceneItems,
  editComment,
  type PhotoComment,
  type CommentTurn,
  readKey,
  saveKey,
  removeKey,
  render,
} from "../../src/render";
import { Inspector } from "./Inspector";
import UploadOrb from "./UploadOrb";
import "./style.css";
import FolderFloat from "./FolderFloat";
import { outfitColor } from "./folderColor";
import { CommentEditor, CommentHistory } from "./CommentEditor";
import { PaperConfetti } from "./PaperConfetti";
import { Toaster, toast } from "../../src/components/ui/toaster";
import { CardSwap } from "../../src/components/ui/card-swap";

const agent = createAgent({
  allow: (step) => !step.confirm && step.action === "setPressed",
});
const history = createHistory(agent, {
  keys: ["pressed"],
  within: () => document.querySelector("#compare"),
});
const layout =
  "root = Studio([canvas, packet])\ncanvas = Canvas()\npacket = Packet()";
const MAX_GENERATIONS = 6;
type Generation = { id: number; src: string; at: number };
function KeyField({
  provider,
  title,
  description,
  placeholder,
  disabled,
}: {
  provider: "fal" | "muse";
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

function App() {
  const [settings, setSettings] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [model, setModel] = useState("");
  const [result, setResult] = useState("");
  const [celebration, setCelebration] = useState(0);
  const finishCelebration = useCallback(() => setCelebration(0), []);
  const [preview, setPreview] = useState(false);
  const visiblePhoto = preview ? result : model;
  const [accent, setAccent] = useState<string>();
  const photoRef = useRef<HTMLImageElement>(null);
  const [commentPhoto, setCommentPhoto] = useState<HTMLImageElement>();
  const [threads, setThreads] = useState<CommentTurn[][]>([]);
  const [thread, setThread] = useState<number>();
  const [showComments, setShowComments] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<Error>();
  const [accessModel, setAccessModel] = useState(false);
  const [target, setTarget] = useState("");
  const [selected, setSelected] = useState<Item[]>([]);
  const charge = `Send the model and ${selected.length} item${selected.length === 1 ? "" : "s"} to Muse (if configured) and fal.ai for one edit. Charges may apply, even if canceled.`;
  const [inspected, setInspected] = useState<Item>();
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [ui, setUi] = useState("");
  const [compared, setCompared] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const modelInput = useRef<HTMLInputElement>(null);
  const itemInput = useRef<HTMLInputElement>(null);
  const pendingClick = useRef<number | undefined>(undefined);
  const revision = useRef(0);
  const generationId = useRef(0);

  function cancelPendingClick() {
    if (pendingClick.current !== undefined) {
      window.clearTimeout(pendingClick.current);
      pendingClick.current = undefined;
    }
  }
  function cancel() {
    controller.current?.abort();
    controller.current = null;
    setSelected([]);
    setCommentPhoto(undefined);
    setUi("");
  }
  function inspect(item: Item) {
    cancelPendingClick();
    if (controller.current) return;
    setError(undefined);
    setInspected(item);
  }
  function thumbnailClick(event: MouseEvent<HTMLButtonElement>, item: Item) {
    if (event.detail === 0) {
      cancelPendingClick();
      choose(item);
      return;
    }
    if (event.detail > 1) {
      cancelPendingClick();
      return;
    }
    cancelPendingClick();
    pendingClick.current = window.setTimeout(() => {
      pendingClick.current = undefined;
      choose(item);
    }, 300);
  }
  function replace(src: string) {
    cancelPendingClick();
    cancel();
    setThreads([]);
    setShowComments(false);
    history.clear();
    setGenerations([]);
    setResult("");
    setPreview(false);
    if (!src) setAccent(undefined);
    setModel(src);
  }
  async function importPhoto(input: File | string, isModel: boolean) {
    cancelPendingClick();
    setError(undefined);
    const version = isModel ? ++revision.current : 0;
    try {
      const src = await normalize(input);
      if (isModel) {
        if (version === revision.current) replace(src);
      } else {
        await save(src);
        setItems(await collection());
        toast.success("Added to My packet");
      }
    } catch (e) {
      if (!isModel || version === revision.current) {
        setAccessModel(isModel);
        setError(e as Error);
      }
    }
  }
  useEffect(() => {
    collection().then(setItems).catch(setError);
    const stop = observe((change) => {
      if (change.label === "Show edit" && change.source !== "agent")
        setCompared(true);
    });
    const unsubscribe = listen(importPhoto);
    return () => {
      cancelPendingClick();
      controller.current?.abort();
      stop();
      unsubscribe();
    };
  }, []);

  function choose(item: Item) {
    cancelPendingClick();
    if (controller.current || inspected) return;
    if (!model) return setError(Error("Add a model photo first."));
    if (commentPhoto)
      return setError(
        Error("Finish or cancel your comment before adding items."),
      );
    if (selected.some((entry) => entry.id === item.id)) return;
    if (selected.length >= maxSceneItems)
      return setError(
        Error(
          `One scene can include up to ${maxSceneItems} items. Remove one to add another.`,
        ),
      );
    setError(undefined);
    setSelected((current) => [...current, item]);
  }
  function restoreGeneration(index: number) {
    const generation = generations[index];
    if (!generation || controller.current) return;
    cancelPendingClick();
    setResult(generation.src);
    setPreview(true);
    setCompared(true);
    toast.info(
      "Restored that edit",
      "Compare it with the model or download it.",
    );
  }
  function deselect(id: string) {
    setSelected((current) => current.filter((entry) => entry.id !== id));
    setError(undefined);
  }
  function openComment(index?: number) {
    cancelPendingClick();
    const photo = photoRef.current;
    if (!photo?.naturalWidth)
      return setError(Error("Wait for the photo to load."));
    setError(undefined);
    setThread(index);
    setCommentPhoto(photo);
    setShowComments(true);
  }
  function closeComments() {
    setCommentPhoto(undefined);
    setShowComments(false);
    setError(undefined);
  }
  async function generate(comment?: PhotoComment) {
    if ((!comment && !selected.length) || controller.current) return;
    setError(undefined);
    cancelPendingClick();
    const job = new AbortController();
    controller.current = job;
    setUi('root = Placement("Analyze")');
    try {
      const base = comment
        ? visiblePhoto
        : preview && result
          ? await normalize(result)
          : model;
      if (job.signal.aborted || controller.current !== job) return;
      let image: string;
      if (comment) {
        const sent = Date.now();
        const index = thread ?? threads.length;
        const previous = threads[index] ?? [];
        const response = await editComment(base, comment, job.signal, previous);
        if (job.signal.aborted || controller.current !== job) return;
        const updated = [...threads];
        updated[index] = [
          ...previous,
          { ...comment, sent, answered: Date.now(), reply: response.reply },
        ];
        setThreads(updated);
        setCommentPhoto(undefined);
        if (!response.image) return;
        image = response.image;
      } else {
        image = await render(
          base,
          selected.map((item) => item.src),
          (next) => {
            if (!job.signal.aborted && controller.current === job) setUi(next);
          },
          job.signal,
        );
      }
      if (job.signal.aborted || controller.current !== job) return;
      // The agent can only stage a visible control. Commit the comparison first.
      flushSync(() => {
        setModel(base);
        setResult(image);
        setPreview(false);
        setCompared(false);
        setCommentPhoto(undefined);
        setSelected([]);
      });
      setGenerations((current) =>
        [
          ...current,
          { id: ++generationId.current, src: image, at: Date.now() },
        ].slice(-MAX_GENERATIONS),
      );
      toast.success(
        comment ? "Edit applied" : "Scene rendered",
        comment ? undefined : "View the edit, compare, or download it.",
      );
      history.clear();
      const control = agent.snapshot().find((c) => c.label === "Show edit");
      const staged = await stageChanges(agent, [
        { ref: control?.ref ?? "Show edit", key: "pressed", value: true },
      ]);
      if (job.signal.aborted || controller.current !== job) return;
      if (!staged.applied.length)
        throw Error("Preview unavailable. Choose View edit to see the result.");
    } catch (e) {
      if (!job.signal.aborted && controller.current === job) {
        if (
          e instanceof Error &&
          e.message === "Add your fal.ai API key in Settings first."
        )
          setSettings(true);
        setError(e as Error);
      }
    } finally {
      if (controller.current === job) {
        controller.current = null;
        setUi("");
      }
    }
  }
  function drop(event: DragEvent, isModel: boolean) {
    event.preventDefault();
    event.stopPropagation();
    cancelPendingClick();
    setTarget("");
    const data = event.dataTransfer;
    if (data.types.includes(internal)) {
      const item = items.find((i) => i.id === data.getData(internal));
      if (item && isModel) choose(item);
    } else importPhoto(dropped(data), isModel);
  }
  const canvas = (
    <section className="workspace">
      {model && (
        <div className="row">
          <h2>Model</h2>
          <div className="row">
            <Toggle
              className="comment-toggle"
              aria-label="Comment on photo"
              title={
                selected.length
                  ? "Render or cancel selected items first"
                  : "Comment on photo"
              }
              disabled={!!ui || !!selected.length}
              pressed={!!commentPhoto}
              onPressedChange={(active) =>
                active ? openComment() : closeComments()
              }
            >
              <MessageSquarePlus aria-hidden="true" />
            </Toggle>
            <Button
              data-agent-hidden=""
              onClick={() => modelInput.current?.click()}
              disabled={!!controller.current}
            >
              <RefreshCw aria-hidden="true" /> Replace
            </Button>
            <Button
              data-agent-hidden=""
              aria-label="Clear model"
              onClick={() => {
                revision.current++;
                replace("");
              }}
            >
              <X />
            </Button>
          </div>
        </div>
      )}
      <div
        className="canvas"
        data-over={target === "model"}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setTarget("model");
        }}
        onDrop={(e) => drop(e, true)}
      >
        {model && (
          <img
            className="glass-backdrop"
            src={visiblePhoto}
            alt=""
            draggable={false}
            data-agent-hidden=""
          />
        )}
        {model ? (
          <img
            key={visiblePhoto}
            ref={photoRef}
            className="photo"
            onLoad={({ currentTarget }) =>
              setAccent(outfitColor(currentTarget))
            }
            draggable={false}
            data-agent-hidden=""
            alt={preview ? "Edited scene" : "Model photo"}
            src={visiblePhoto}
          />
        ) : (
          <div className="empty">
            <Button
              className="drop-well"
              aria-label="Upload a model"
              onClick={() => {
                cancelPendingClick();
                modelInput.current?.click();
              }}
            >
              <UploadOrb />
              <span className="drop-title">Drop a model here</span>
              <span className="drop-instruction">
                or click to upload a photo
              </span>
            </Button>
          </div>
        )}
        {ui && (
          <div className="processing">
            <HalftoneGlassSquircle
              className="scene-loader"
              size="sm"
              dotScale={19}
              interactive
              aria-hidden="true"
            />
            {commentPhoto ? (
              <strong role="status">Applying your comment…</strong>
            ) : (
              <Renderer library={placement} response={ui} isStreaming />
            )}
            <Button onClick={cancel}>Cancel</Button>
          </div>
        )}
      </div>
      {selected.length > 0 && !ui && (
        <div className="scene-selection">
          <div className="row">
            <strong aria-live="polite">
              {selected.length} of {maxSceneItems} items
            </strong>
            <Button onClick={cancel}>Cancel</Button>
          </div>
          <div className="scene-items">
            {selected.map((item, index) => (
              <button
                key={item.id}
                aria-label={`Remove selection ${index + 1}`}
                onClick={() => deselect(item.id)}
              >
                <img src={item.src} alt="Selected item" draggable={false} />
                <X aria-hidden="true" />
              </button>
            ))}
          </div>
          <p>{charge}</p>
          <Button
            className="primary"
            data-agent-confirm={charge}
            onClick={() => generate()}
          >
            <Sparkles aria-hidden="true" /> Render scene
          </Button>
        </div>
      )}
      <div
        id="compare"
        className="row"
        hidden={!result || !!selected.length || !!commentPhoto}
      >
        <Toggle
          aria-label="Show edit"
          pressed={preview}
          onPressedChange={setPreview}
        >
          <Columns2 aria-hidden="true" />{" "}
          {preview ? "View original" : "View edit"}
        </Toggle>
        {preview && !compared && (
          <Button
            onClick={async () => {
              await history.undoSource("agent");
            }}
          >
            <Undo2 aria-hidden="true" /> Undo edit
          </Button>
        )}
        <a
          href={result}
          download="vton-edit"
          aria-label="Download edit"
          title="Download edit"
          onClick={() => {
            if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
              setCelebration((value) => value + 1);
          }}
        >
          <Download />
        </a>
      </div>
      {generations.length > 0 && !ui && !selected.length && !commentPhoto && (
        <section className="generation-history" aria-label="Recent edits">
          <div className="row">
            <h2>Recent edits</h2>
            <small>
              Latest {MAX_GENERATIONS} kept · this session only
            </small>
          </div>
          <CardSwap
            ariaLabel="Recent edits"
            theme="light"
            width={176}
            height={228}
            cardDistance={26}
            verticalDistance={34}
            depth={70}
            visibleCards={3}
            delay={5000}
            autoplay={generations.length > 1}
            items={generations.map((generation, index) => ({
              title: `Edit ${index + 1} · ${new Date(generation.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`,
              image: generation.src,
            }))}
            onCardClick={restoreGeneration}
          />
        </section>
      )}
      {showComments &&
        !selected.length &&
        (commentPhoto || threads.length > 0) && (
          <section className="comment-editor" aria-label="Session comments">
            <div className="row comment-heading">
              <strong>Comments</strong>
              <Button
                aria-label="Cancel comment"
                disabled={!!ui}
                onClick={closeComments}
              >
                <X />
              </Button>
            </div>
            <CommentHistory
              threads={threads}
              onReply={openComment}
              busy={!!ui}
            />
            {commentPhoto ? (
              <CommentEditor
                key={thread ?? "new"}
                initial={
                  thread === undefined ? undefined : threads[thread]?.at(-1)
                }
                thread={thread}
                photo={commentPhoto}
                busy={!!ui}
                onSubmit={generate}
                onClose={closeComments}
              />
            ) : (
              <Button
                className="new-comment"
                disabled={!!ui}
                onClick={() => openComment()}
              >
                <MessageSquarePlus /> Add new comment…
              </Button>
            )}
          </section>
        )}
      {model &&
        !selected.length &&
        !ui &&
        !commentPhoto &&
        !(showComments && threads.length) && (
          <p className="hint">
            {!open && items.length > 0 ? (
              <Button
                onClick={() =>
                  agent.act({
                    steps: [
                      {
                        ref: "Open packet",
                        action: "setPressed",
                        args: [true],
                      },
                    ],
                  })
                }
              >
                Choose from packet
              </Button>
            ) : (
              "Drag or click items to add them to the scene."
            )}
          </p>
        )}
    </section>
  );

  const packet = (
    <section
      className="packet"
      data-open={open}
      data-over={target === "packet"}
    >
      <div className="row">
        <h2>
          My packet <small aria-live="polite">{items.length}</small>
        </h2>
        <Button
          onClick={() => {
            cancelPendingClick();
            itemInput.current?.click();
          }}
        >
          <Plus />
          Add item
        </Button>
      </div>
      <FolderFloat open={open} onOpenChange={setOpen} items={items}>
        {!items.length && <p>Add or drop an image into My packet.</p>}
        {items.map((item, index) => (
          <div
            key={item.id}
            className="card"
            style={
              {
                "--delay": Math.min(index, 5) * 45 + "ms",
                "--tilt": Math.sin(index * 2.4 - 1) * 4 + "deg",
              } as CSSProperties
            }
          >
            <button
              draggable
              onDragStart={(e) => {
                cancelPendingClick();
                e.dataTransfer.setData(internal, item.id);
                e.dataTransfer.effectAllowed = "copy";
              }}
              onDragEnd={() => {
                cancelPendingClick();
                setTarget("");
              }}
              aria-label={`Apply item ${index + 1}`}
              aria-pressed={selected.some((entry) => entry.id === item.id)}
              disabled={!!controller.current}
              onClick={(event) => thumbnailClick(event, item)}
              onDoubleClick={() => inspect(item)}
            >
              <img draggable={false} alt="" src={item.src} />
            </button>
            <button
              className="preview-item"
              aria-label={`Preview item ${index + 1}`}
              title={`Preview item ${index + 1}`}
              disabled={!!controller.current}
              onClick={() => inspect(item)}
            >
              <Expand aria-hidden="true" />
            </button>
            <button
              data-agent-hidden=""
              className="remove"
              aria-label={`Remove item ${index + 1}`}
              disabled={!!controller.current}
              onClick={() => {
                cancelPendingClick();
                remove(item.id)
                  .then(() => {
                    deselect(item.id);
                    return collection();
                  })
                  .then((next) => {
                    setItems(next);
                    toast({
                      title: "Removed from My packet",
                      actionLabel: "Undo",
                      onAction: () => {
                        void save(item.src).then(collection).then(setItems);
                      },
                    });
                  })
                  .catch(setError);
              }}
            >
              <X />
            </button>
          </div>
        ))}
      </FolderFloat>
      {open && items.length > 0 && (
        <p className="packet-hint">
          Click to add · double-click or expand to preview.
        </p>
      )}
    </section>
  );
  return (
    <>
      <main
        data-themed={(!!model && !!accent) || undefined}
        style={{ "--outfit": model ? accent : undefined } as CSSProperties}
        onPointerDownCapture={(event) => {
          if (!(event.target as Element).closest(".card")) cancelPendingClick();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setTarget("packet");
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null))
            setTarget("");
        }}
        onDrop={(e) => drop(e, false)}
      >
        <header className="row">
          <h1>
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path
                  d="M4.5 5.5h3.8L12 15.8l3.7-10.3h3.8L14.2 19h-4.4L4.5 5.5Z"
                  fill="currentColor"
                />
              </svg>
            </span>
            <span className="wordmark">VTON</span>
          </h1>
          <Button
            className="settings-button"
            aria-label="Settings"
            aria-expanded={settings}
            title="Settings"
            onClick={() => {
              cancelPendingClick();
              setSettings(!settings);
            }}
          >
            <SettingsIcon aria-hidden="true" />
          </Button>
        </header>
        {settings && (
          <section
            className="api-settings"
            aria-label="Provider API keys"
            data-agent-hidden=""
          >
            <h2>
              <LockKeyhole aria-hidden="true" /> Provider API keys
            </h2>
            <p>
              Keys stay in this browser, never synced or stored on our server.
              Each key goes only to its provider when you confirm a request.
            </p>
            <KeyField
              provider="fal"
              title="fal.ai API key"
              description="FLUX.3 Klein · Required for renders and extraction."
              placeholder="Paste your fal.ai key"
              disabled={!!controller.current}
            />
            <KeyField
              provider="muse"
              title="Meta Model API key"
              description="Muse Ember 1.1 · Required for extraction and chat. Optional for try-on."
              placeholder="Paste your Meta Model API key"
              disabled={!!controller.current}
            />
            <p>
              Local storage is not an encrypted vault. Removing a key here does
              not revoke it at the provider.
            </p>
          </section>
        )}
        <input
          hidden
          type="file"
          aria-label="Model file"
          accept="image/*"
          ref={modelInput}
          onChange={(e) => {
            if (e.target.files?.[0]) importPhoto(e.target.files[0], true);
            e.target.value = "";
          }}
        />
        <input
          hidden
          type="file"
          aria-label="Item file"
          accept="image/*"
          multiple
          ref={itemInput}
          onChange={(e) => {
            Array.from(e.target.files ?? []).forEach((file) =>
              importPhoto(file, false),
            );
            e.target.value = "";
          }}
        />
        <Slots.Provider value={{ canvas, packet }}>
          <Renderer library={studio} response={layout} isStreaming={false} />
        </Slots.Provider>
        {error && (
          <aside role="alert">
            {error.message}
            {error instanceof NeedsAccess && (
              <Button
                onClick={async () => {
                  if (
                    await chrome.permissions.request({
                      origins: [error.origin],
                    })
                  )
                    importPhoto(error.url, accessModel);
                  else
                    setError(
                      Error("Access declined. Upload a saved copy instead."),
                    );
                }}
              >
                Allow
              </Button>
            )}
            <Button aria-label="Dismiss" onClick={() => setError(undefined)}>
              <X />
            </Button>
          </aside>
        )}
      </main>
      {celebration > 0 && (
        <PaperConfetti key={celebration} onFinish={finishCelebration} />
      )}
      <Toaster />
      {inspected && (
        <Inspector
          key={inspected.id}
          item={inspected}
          onClose={() => setInspected(undefined)}
          onSettings={() => {
            setInspected(undefined);
            setSettings(true);
          }}
          onSave={async (sources) => {
            await saveBatch(sources);
            setItems(await collection());
            setOpen(true);
          }}
        />
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
