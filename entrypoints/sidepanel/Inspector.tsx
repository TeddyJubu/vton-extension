import { Renderer } from "@openuidev/react-lang";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Toggle } from "@ui-sdk/react/toggle";
import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  LoaderCircle,
  PackageOpen,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Button } from "../../src/components/ui/button";
import { HalftoneGlassSquircle } from "../../src/components/ui/image-generation-loader";
import { InventorySlots, inventory } from "../../src/library";
import { identify, isolate, type Piece } from "../../src/render";
import type { Item } from "../../src/images";

const inventoryMime = "application/x-vton-inventory-rows";

type Row = {
  piece: Piece;
  src?: string;
  status: "waiting" | "working" | "ready" | "failed";
  saved: boolean;
};

type InspectorProps = {
  item: Item;
  onClose: () => void;
  onSave: (sources: string[]) => Promise<void>;
  onSettings: () => void;
};

export function Inspector({
  item,
  onClose,
  onSave,
  onSettings,
}: InspectorProps) {
  const [rows, setRows] = useState<Row[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [phase, setPhase] = useState<
    "preview" | "identifying" | "review" | "generating" | "results"
  >("preview");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const [saveStatus, setSaveStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [jobActive, setJobActive] = useState(false);
  const operation = useRef<AbortController | undefined>(undefined);
  const operationLock = useRef(false);
  const jobCount = useRef(0);
  const saveLock = useRef(false);
  const alive = useRef(true);
  const response = useMemo(
    () => `root = PieceList([${rows.map((_, index) => index).join(", ")}])`,
    [rows],
  );

  useEffect(
    () => () => {
      alive.current = false;
      operation.current?.abort();
    },
    [],
  );

  function close() {
    operation.current?.abort();
    onClose();
  }

  async function identifyPieces() {
    if (operationLock.current) return;
    operationLock.current = true;
    const job = new AbortController();
    operation.current = job;
    setPhase("identifying");
    setError("");
    setSaveStatus("");
    try {
      const pieces = await identify(item.src, job.signal);
      if (job.signal.aborted || !alive.current) return;
      setRows(
        pieces.map((piece) => ({
          piece,
          status: "waiting",
          saved: false,
        })),
      );
      setSelected(new Set(pieces.map((_, index) => index)));
      setPhase("review");
    } catch (cause) {
      if (!job.signal.aborted && alive.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not identify objects. Check your keys and try again.",
        );
        setPhase("preview");
      }
    } finally {
      if (operation.current === job) {
        operation.current = undefined;
        operationLock.current = false;
      }
    }
  }

  const missingSelected = rows.filter(
    (row, index) => selected.has(index) && !row.src,
  );
  const savableSelected = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row, index }) => selected.has(index) && row.src && !row.saved);
  const selectableIndices = rows
    .map((row, index) => (!row.saved ? index : -1))
    .filter((index) => index >= 0);
  const allSelected =
    selectableIndices.length > 0 &&
    selectableIndices.every((index) => selected.has(index));

  async function generateMissing() {
    if (operationLock.current || !missingSelected.length) return;
    operationLock.current = true;
    const job = new AbortController();
    operation.current = job;
    const queue = rows
      .map((row, index) => ({ row, index }))
      .filter(
        ({ row, index }) => selected.has(index) && !row.src && !row.saved,
      );
    jobCount.current = queue.length;
    setJobActive(true);
    setPhase("generating");
    setError("");
    setSaveStatus("");
    let completed = 0;
    try {
      for (const { row, index } of queue) {
        if (job.signal.aborted || !alive.current) break;
        setProgress(
          `Creating ${completed + 1} of ${queue.length}: ${row.piece.name}`,
        );
        setRows((current) =>
          current.map((entry, entryIndex) =>
            entryIndex === index ? { ...entry, status: "working" } : entry,
          ),
        );
        try {
          const src = await isolate(item.src, row.piece, job.signal);
          if (job.signal.aborted || !alive.current) break;
          setRows((current) =>
            current.map((entry, entryIndex) =>
              entryIndex === index ? { ...entry, src, status: "ready" } : entry,
            ),
          );
        } catch (cause) {
          if (job.signal.aborted) break;
          if (alive.current) {
            setRows((current) =>
              current.map((entry, entryIndex) =>
                entryIndex === index ? { ...entry, status: "failed" } : entry,
              ),
            );
            setError(
              cause instanceof Error
                ? `${row.piece.name}: ${cause.message}`
                : `${row.piece.name}: Image creation failed.`,
            );
          }
        }
        completed++;
      }
      if (alive.current && !job.signal.aborted) {
        setProgress(
          completed
            ? `${completed} image${completed === 1 ? "" : "s"} processed.`
            : "",
        );
        setPhase("results");
      }
    } finally {
      if (operation.current === job) {
        operation.current = undefined;
        operationLock.current = false;
        if (alive.current) {
          setJobActive(false);
          if (job.signal.aborted) {
            setPhase("results");
            setProgress(
              "Stopped. Completed images are still available to save.",
            );
          }
        }
      }
    }
  }

  function stopGeneration() {
    const job = operation.current;
    if (!job || phase !== "generating") return;
    job.abort();
    setRows((current) =>
      current.map((row) =>
        row.status === "working" ? { ...row, status: "waiting" } : row,
      ),
    );
    setProgress("Stopped. Completed images are still available to save.");
    setPhase("results");
  }

  async function saveIndices(indices: number[]) {
    if (saveLock.current) return;
    const unique = [...new Set(indices)].filter(
      (index) => Number.isInteger(index) && index >= 0 && index < rows.length,
    );
    const ready = unique
      .map((index) => ({ index, row: rows[index]! }))
      .filter(({ row }) => row.src && !row.saved);
    if (!ready.length) return;
    saveLock.current = true;
    setSaving(true);
    setSaveStatus("");
    try {
      await onSave(ready.map(({ row }) => row.src!));
      if (!alive.current) return;
      const savedIndices = new Set(ready.map(({ index }) => index));
      setRows((current) =>
        current.map((row, index) =>
          savedIndices.has(index) ? { ...row, saved: true } : row,
        ),
      );
      setSelected((current) => {
        const next = new Set(current);
        for (const index of savedIndices) next.delete(index);
        return next;
      });
      setSaveStatus(
        `Saved ${ready.length} image${ready.length === 1 ? "" : "s"} to My packet.`,
      );
    } catch {
      if (alive.current) setError("Could not save to My packet. Try again.");
    } finally {
      saveLock.current = false;
      if (alive.current) setSaving(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!event.dataTransfer.types.includes(inventoryMime)) return;
    try {
      const indices: unknown = JSON.parse(
        event.dataTransfer.getData(inventoryMime),
      );
      if (!Array.isArray(indices) || !indices.every(Number.isInteger)) return;
      void saveIndices(indices as number[]);
    } catch {
      setError("That selection could not be saved. Drag a generated image.");
    }
  }

  const generationCount = missingSelected.length;
  const disclosedCount = jobActive ? jobCount.current : generationCount;
  const reviewing =
    phase === "review" || phase === "generating" || phase === "results";
  const billingSummary = `Potential fal.ai charges: ${disclosedCount} image edit${disclosedCount === 1 ? "" : "s"}`;
  const billingDetails =
    "Each edit sends the photo to fal.ai once. Hidden details are estimated. Stop prevents future requests, but the current edit may still be billed.";
  const hasUnsavedImages = rows.some((row) => row.src && !row.saved);

  function renderPiece(index: number) {
    const row = rows[index];
    if (!row) return null;
    return (
      <article
        className="piece-row"
        key={`${index}-${row.piece.name}`}
        data-ready={!!row.src}
        draggable={!!row.src && !row.saved}
        onDragStart={(event) => {
          if (!row.src || row.saved) {
            event.preventDefault();
            return;
          }
          const indices = selected.has(index)
            ? rows
                .map((candidate, candidateIndex) =>
                  selected.has(candidateIndex) &&
                  candidate.src &&
                  !candidate.saved
                    ? candidateIndex
                    : -1,
                )
                .filter((candidateIndex) => candidateIndex >= 0)
            : [index];
          event.dataTransfer.setData(inventoryMime, JSON.stringify(indices));
          event.dataTransfer.effectAllowed = "copy";
        }}
      >
        <div className="piece-image">
          {row.src ? (
            <img
              src={row.src}
              alt={`Isolated ${row.piece.name}`}
              draggable={false}
            />
          ) : row.status === "working" ? (
            <div className="piece-working" aria-label="Creating image">
              <LoaderCircle aria-hidden="true" />
            </div>
          ) : (
            <span className="piece-index" aria-hidden="true">
              {String(index + 1).padStart(2, "0")}
            </span>
          )}
          {row.saved && (
            <span className="piece-saved">
              <Check aria-hidden="true" /> Saved
            </span>
          )}
        </div>
        <div className="piece-copy">
          <div className="piece-heading">
            <div className="piece-title">
              <h3>{row.piece.name}</h3>
              {row.piece.inferred && (
                <span className="inferred">Estimated details</span>
              )}
            </div>
            <Toggle
              className="piece-select"
              aria-label={`Select ${row.piece.name}`}
              disabled={jobActive || row.saved}
              pressed={selected.has(index)}
              onPressedChange={(pressed) =>
                setSelected((current) => {
                  const next = new Set(current);
                  if (pressed) next.add(index);
                  else next.delete(index);
                  return next;
                })
              }
            >
              {selected.has(index) ? (
                <Check aria-hidden="true" />
              ) : (
                <Plus aria-hidden="true" />
              )}
            </Toggle>
          </div>
          <details className="piece-details">
            <summary>
              <span className="sr-only">Details for {row.piece.name}: </span>
              <span>{row.piece.detail}</span>
              <ChevronDown aria-hidden="true" />
            </summary>
          </details>
          {phase !== "review" && (
            <span className="piece-status">
              {row.src
                ? row.saved
                  ? "In your packet"
                  : "Ready · drag to packet"
                : row.status === "working"
                  ? "Creating image…"
                  : row.status === "failed"
                    ? "Failed · select to retry"
                    : "Not generated yet"}
            </span>
          )}
        </div>
      </article>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogBackdrop className="inspector-backdrop" />
      <DialogContent
        className={`inspector-dialog${phase === "preview" ? " inspector-dialog-preview" : ""}`}
        initialFocus="content"
        data-inventory={reviewing || undefined}
      >
        <div className="inspector-header">
          {reviewing && (
            <img
              className="inventory-source"
              src={item.src}
              alt=""
              draggable={false}
            />
          )}
          <div>
            <DialogTitle>{reviewing ? "Your pieces" : "Preview"}</DialogTitle>
            <DialogDescription>
              Your original stays in My packet.
            </DialogDescription>
          </div>
          <DialogClose className="icon-button" aria-label="Close preview">
            <X aria-hidden="true" />
          </DialogClose>
        </div>

        {phase === "preview" && (
          <div className="inspector-preview">
            <div className="inspector-photo-frame">
              <img src={item.src} alt="Enlarged packet item" />
            </div>
            <div className="inspector-intro">
              <p className="privacy-note">
                Muse (Meta) will analyze this photo once. Charges may apply.
                Review pieces before paying for image edits.
              </p>
              {error && (
                <div className="inspector-error" role="alert">
                  <span>{error}</span>
                  {error.startsWith("Add both") && (
                    <Button onClick={onSettings}>Open Settings</Button>
                  )}
                </div>
              )}
              <Button
                className="primary extract-button"
                data-agent-confirm="Send this packet photo to Muse (Meta) once to identify visible products. This call may cost."
                onClick={identifyPieces}
              >
                <Sparkles aria-hidden="true" />
                Extract objects
              </Button>
            </div>
          </div>
        )}

        {phase === "identifying" && (
          <div className="inspector-progress" role="status" aria-live="polite">
            <LoaderCircle aria-hidden="true" />
            <h2>Reading the details</h2>
            <p>Muse is making one inventory of the visible products.</p>
          </div>
        )}

        {reviewing && (
          <>
            <div className="inspector-inventory">
              <div className="inventory-heading">
                <div className="inventory-counts">
                  <h2>
                    {rows.length
                      ? `${rows.length} piece${rows.length === 1 ? "" : "s"}`
                      : "No products found"}
                  </h2>
                  <span className="selection-count" aria-live="polite">
                    {selected.size} selected
                  </span>
                </div>
                <Button
                  className="selection-toggle"
                  disabled={!selectableIndices.length || jobActive}
                  onClick={() =>
                    setSelected(
                      allSelected ? new Set() : new Set(selectableIndices),
                    )
                  }
                >
                  {allSelected ? "Clear selection" : "Select all"}
                </Button>
              </div>
              {rows.length ? (
                <InventorySlots.Provider value={{ renderPiece }}>
                  <div className="piece-list">
                    <Renderer
                      library={inventory}
                      response={response}
                      isStreaming={false}
                    />
                  </div>
                </InventorySlots.Provider>
              ) : (
                <div className="inventory-empty">
                  <PackageOpen aria-hidden="true" />
                  <p>Muse did not find a distinct product in this photo.</p>
                </div>
              )}
              {phase === "generating" && (
                <div
                  className="inventory-progress"
                  role="status"
                  aria-live="polite"
                >
                  <HalftoneGlassSquircle
                    className="piece-loader"
                    size="sm"
                    dotScale={7}
                    aria-hidden="true"
                  />
                  {progress}
                </div>
              )}
              {phase === "results" && progress && (
                <p className="inventory-progress" role="status">
                  {progress}
                </p>
              )}
              {error && (
                <p className="inspector-error" role="alert">
                  {error}
                </p>
              )}
              {saveStatus && (
                <p className="save-status" role="status">
                  {saveStatus}
                </p>
              )}
            </div>
            <footer className="inspector-footer">
              {hasUnsavedImages && (
                <div
                  className="packet-drop-target"
                  data-over="false"
                  onDragOver={(event) => {
                    if (event.dataTransfer.types.includes(inventoryMime)) {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "copy";
                      event.currentTarget.dataset.over = "true";
                    }
                  }}
                  onDragLeave={(event) => {
                    event.currentTarget.dataset.over = "false";
                  }}
                  onDrop={(event) => {
                    event.currentTarget.dataset.over = "false";
                    handleDrop(event);
                  }}
                >
                  <div>
                    <strong>My packet</strong>
                    <small>Drag a selection or a single image here.</small>
                  </div>
                  <ArrowDownToLine aria-hidden="true" />
                </div>
              )}
              <div className="inspector-actions">
                <p className="billing-note">
                  {disclosedCount ? (
                    <>
                      <strong>{billingSummary}</strong>
                      {billingDetails}
                    </>
                  ) : phase === "review" && rows.length ? (
                    "Select pieces to generate individual images."
                  ) : (
                    "Only completed images can be saved. Your original stays unchanged."
                  )}
                </p>
                {phase === "generating" ? (
                  <Button
                    key="stop-generation"
                    className="stop-generation"
                    onClick={stopGeneration}
                    aria-label="Stop generation"
                  >
                    Stop
                  </Button>
                ) : !jobActive && generationCount > 0 ? (
                  <Button
                    key={
                      rows.some((row) => row.status === "failed")
                        ? "retry-images"
                        : "generate-images"
                    }
                    className="primary"
                    data-agent-confirm={`${billingSummary}. ${billingDetails}`}
                    onClick={generateMissing}
                  >
                    <Sparkles aria-hidden="true" />
                    {rows.some((row) => row.status === "failed")
                      ? `Retry ${generationCount} missing image${generationCount === 1 ? "" : "s"}`
                      : `Generate ${generationCount} image${generationCount === 1 ? "" : "s"}`}
                  </Button>
                ) : null}
                {hasUnsavedImages && (
                  <>
                    <span className="closing-note">
                      Closing discards unsaved images.
                    </span>
                    <Button
                      className="save-selected"
                      disabled={!savableSelected.length || saving}
                      onClick={() =>
                        saveIndices(savableSelected.map(({ index }) => index))
                      }
                    >
                      {saving
                        ? "Saving…"
                        : `Save selected · ${savableSelected.length}`}
                    </Button>
                  </>
                )}
              </div>
            </footer>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
