import { Renderer } from "@openuidev/react-lang";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import {
  AlertCircle,
  Check,
  ChevronDown,
  FolderPlus,
  LoaderCircle,
  PackageOpen,
  RefreshCw,
  Scissors,
  Settings,
  Sparkles,
  Square,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../../src/components/ui/button";
import { HalftoneGlassSquircle } from "../../../src/components/ui/image-generation-loader";
import { plural } from "../../../src/format";
import { InventorySlots, inventory } from "../../../src/library";
import {
  MissingKeys,
  NeedsCredit,
  closeUps,
  identify,
  isolate,
  type Piece,
} from "../../../src/render";
import type {
  SheetPieceExtractorProps,
  StylistActions,
  StylistLiveContext,
} from "../../../src/stylist-types";
import "./SheetPieceExtractorTool.css";

type PieceStatus = "waiting" | "working" | "ready" | "failed";
type ExtractorPhase = "idle" | "scanning" | "review" | "isolating" | "done";

type ExtractorRow = {
  id: string;
  piece: Piece;
  closeUp: string;
  src?: string;
  status: PieceStatus;
  saved: boolean;
  matchedFocus: boolean;
};

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "this",
  "that",
  "only",
  "just",
  "focus",
  "piece",
  "item",
  "extract",
  "isolate",
  "outfit",
]);

function clampItemIndex(index: number | undefined, length: number): number {
  if (length <= 0) return 0;
  const parsed =
    typeof index === "number" && Number.isFinite(index) ? Math.trunc(index) : 0;
  return Math.min(length - 1, Math.max(0, parsed));
}

function normalizeText(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function cleanFocusHint(hint?: string): string {
  if (!hint) return "";
  return hint.replace(/^\s*focus\s*:\s*/i, "").trim();
}

function findFocusMatchIndices(pieces: Piece[], focusHint?: string): Set<number> {
  const cleaned = cleanFocusHint(focusHint);
  const normalizedHint = normalizeText(cleaned);
  if (!normalizedHint) return new Set();

  const haystacks = pieces.map((piece) =>
    normalizeText(`${piece.name} ${piece.detail}`),
  );

  // 1. Direct case-insensitive substring match against normalized name + detail.
  const exactMatches = new Set<number>();
  haystacks.forEach((haystack, index) => {
    if (haystack.includes(normalizedHint)) exactMatches.add(index);
  });
  if (exactMatches.size > 0) return exactMatches;

  // 2. Fallback to meaningful keyword tokens for multi-word hints.
  const tokens = normalizedHint
    .split(" ")
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
  if (!tokens.length) return new Set();

  const allTokenMatches = new Set<number>();
  haystacks.forEach((haystack, index) => {
    if (tokens.every((token) => haystack.includes(token))) {
      allTokenMatches.add(index);
    }
  });
  if (allTokenMatches.size > 0) return allTokenMatches;

  const anyTokenMatches = new Set<number>();
  haystacks.forEach((haystack, index) => {
    if (tokens.some((token) => haystack.includes(token))) {
      anyTokenMatches.add(index);
    }
  });
  return anyTokenMatches;
}

function isKeyConfigError(cause: unknown, message: string): boolean {
  return (
    cause instanceof MissingKeys ||
    /\b(settings|api key|muse key|rejected)\b/i.test(message)
  );
}

export function SheetPieceExtractorTool({
  props,
  live,
  actions,
}: {
  props: SheetPieceExtractorProps;
  live: StylistLiveContext;
  actions: StylistActions;
}) {
  const items = live.items;
  const heading = props.heading?.trim() || "Extract outfit pieces";
  const focusLabel = cleanFocusHint(props.focusHint);

  const [selectedItemId, setSelectedItemId] = useState<string | null>(() => {
    if (!items.length) return null;
    return items[clampItemIndex(props.itemIndex, items.length)]?.id ?? null;
  });
  const [rows, setRows] = useState<ExtractorRow[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [phase, setPhase] = useState<ExtractorPhase>("idle");
  const [error, setError] = useState("");
  const [errorNeedsSettings, setErrorNeedsSettings] = useState(false);
  const [billingHref, setBillingHref] = useState("");
  const [progress, setProgress] = useState("");
  const [saveStatus, setSaveStatus] = useState("");
  const [saving, setSaving] = useState(false);

  const operationRef = useRef<AbortController | null>(null);
  const aliveRef = useRef(true);
  const saveLockRef = useRef(false);
  const sessionRef = useRef(0);
  const prevPropIndexRef = useRef(props.itemIndex);

  // Resolve active item by stable ID first so saving newly extracted cutouts
  // (which prepends them to live.items) never resets the current review list.
  const activeIndex = useMemo(() => {
    if (!items.length) return -1;
    if (selectedItemId) {
      const found = items.findIndex((item) => item.id === selectedItemId);
      if (found !== -1) return found;
    }
    return clampItemIndex(props.itemIndex, items.length);
  }, [items, selectedItemId, props.itemIndex]);

  const activeItem = activeIndex >= 0 ? items[activeIndex] : undefined;
  const activeItemId = activeItem?.id ?? null;
  const prevActiveIdRef = useRef<string | null>(activeItemId);

  const abortOperation = useCallback(() => {
    operationRef.current?.abort();
    operationRef.current = null;
  }, []);

  const resetExtractionState = useCallback(() => {
    setRows([]);
    setSelected(new Set());
    setPhase("idle");
    setError("");
    setErrorNeedsSettings(false);
    setBillingHref("");
    setProgress("");
    setSaveStatus("");
    setSaving(false);
  }, []);

  // Restore aliveRef in effect body for React 19 StrictMode safety and abort on unmount.
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      operationRef.current?.abort();
      operationRef.current = null;
    };
  }, []);

  // Sync if props.itemIndex explicitly changes while mounted.
  useEffect(() => {
    if (prevPropIndexRef.current === props.itemIndex) return;
    prevPropIndexRef.current = props.itemIndex;
    if (!items.length) {
      setSelectedItemId(null);
      return;
    }
    const nextId =
      items[clampItemIndex(props.itemIndex, items.length)]?.id ?? null;
    if (nextId !== activeItemId) {
      sessionRef.current += 1;
      abortOperation();
      setSelectedItemId(nextId);
      resetExtractionState();
    }
  }, [props.itemIndex, items, activeItemId, abortOperation, resetExtractionState]);

  // If the active photo disappears from live.items externally, abort and reset cleanly.
  useEffect(() => {
    if (prevActiveIdRef.current === activeItemId) return;
    prevActiveIdRef.current = activeItemId;
    sessionRef.current += 1;
    abortOperation();
    resetExtractionState();
  }, [activeItemId, abortOperation, resetExtractionState]);

  const selectTargetPhoto = useCallback(
    (nextId: string) => {
      if (!nextId || nextId === activeItemId) return;
      sessionRef.current += 1;
      abortOperation();
      prevActiveIdRef.current = nextId;
      setSelectedItemId(nextId);
      resetExtractionState();
    },
    [activeItemId, abortOperation, resetExtractionState],
  );

  const pieceListProgram = useMemo(
    () => `root = PieceList([${rows.map((_, index) => index).join(", ")}])`,
    [rows],
  );

  const jobActive = phase === "scanning" || phase === "isolating";
  const keysMissing = !live.hasKeys.fal || !live.hasKeys.muse;
  const missingKeySummary =
    !live.hasKeys.fal && !live.hasKeys.muse
      ? "Add your Meta Model API and fal.ai keys in Settings to scan and isolate garments."
      : !live.hasKeys.muse
        ? "Add your Meta Model API key in Settings to scan outfit pieces."
        : "Add your fal.ai key in Settings to generate isolated studio cutouts.";

  const unsavedRows = useMemo(
    () =>
      rows
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => !row.saved),
    [rows],
  );

  const unsavedSelected = useMemo(
    () => unsavedRows.filter(({ index }) => selected.has(index)),
    [unsavedRows, selected],
  );

  const missingSelected = useMemo(
    () => unsavedSelected.filter(({ row }) => !row.src),
    [unsavedSelected],
  );

  const savableSelected = useMemo(
    () => unsavedSelected.filter(({ row }) => Boolean(row.src)),
    [unsavedSelected],
  );

  const hasAnyUnsavedCutout = useMemo(
    () => unsavedRows.some(({ row }) => Boolean(row.src)),
    [unsavedRows],
  );

  const selectableIndices = useMemo(
    () => unsavedRows.map(({ index }) => index),
    [unsavedRows],
  );

  const allSelected =
    selectableIndices.length > 0 &&
    selectableIndices.every((index) => selected.has(index));

  const updateRow = useCallback((index: number, patch: Partial<ExtractorRow>) => {
    setRows((current) =>
      current.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    );
  }, []);

  async function scanPhoto() {
    if (!activeItem || operationRef.current) return;
    const job = new AbortController();
    const session = sessionRef.current;
    operationRef.current = job;
    setPhase("scanning");
    setError("");
    setErrorNeedsSettings(false);
    setBillingHref("");
    setProgress("Analyzing outfit with Meta Muse Ember…");
    setSaveStatus("");

    try {
      const detected = await identify(activeItem.src, job.signal);
      const cropped = await closeUps(activeItem.src, detected).catch(() => []);
      if (
        job.signal.aborted ||
        !aliveRef.current ||
        session !== sessionRef.current
      ) {
        return;
      }

      const focusMatches = findFocusMatchIndices(detected, focusLabel);
      const ordered = detected
        .map((piece, originalIndex) => ({
          id: `${activeItem.id}-${originalIndex}-${piece.name}`,
          piece,
          closeUp: cropped[originalIndex] ?? activeItem.src,
          status: "waiting" as PieceStatus,
          saved: false,
          matchedFocus: focusMatches.has(originalIndex),
          originalIndex,
        }))
        .sort((a, b) => {
          if (a.matchedFocus !== b.matchedFocus) {
            return a.matchedFocus ? -1 : 1;
          }
          return a.originalIndex - b.originalIndex;
        })
        .map(({ originalIndex: _originalIndex, ...row }) => row);

      const initialSelection = new Set<number>();
      if (focusMatches.size > 0) {
        ordered.forEach((row, index) => {
          if (row.matchedFocus) initialSelection.add(index);
        });
      } else {
        ordered.forEach((_, index) => initialSelection.add(index));
      }

      setRows(ordered);
      setSelected(initialSelection);
      setProgress("");
      setPhase("review");
    } catch (cause) {
      if (
        job.signal.aborted ||
        !aliveRef.current ||
        session !== sessionRef.current
      ) {
        return;
      }
      const message =
        cause instanceof Error
          ? cause.message
          : "Could not scan outfit pieces. Check your API keys and try again.";
      setError(message);
      setErrorNeedsSettings(isKeyConfigError(cause, message));
      setBillingHref(cause instanceof NeedsCredit ? cause.href : "");
      setProgress("");
      setPhase(rows.length > 0 ? "review" : "idle");
    } finally {
      if (operationRef.current === job) {
        operationRef.current = null;
      }
    }
  }

  function stopCurrentJob() {
    const job = operationRef.current;
    if (!job) return;
    job.abort();
    operationRef.current = null;

    if (phase === "scanning") {
      setPhase(rows.length > 0 ? "review" : "idle");
      setProgress("");
      return;
    }

    if (phase === "isolating") {
      setRows((current) =>
        current.map((row) =>
          row.status === "working" ? { ...row, status: "waiting" } : row,
        ),
      );
      setProgress("Stopped. Completed cutouts remain ready to save.");
      setPhase("done");
    }
  }

  async function isolateSelected() {
    if (!activeItem || operationRef.current || !missingSelected.length) return;
    const job = new AbortController();
    const session = sessionRef.current;
    operationRef.current = job;
    const queue = missingSelected;
    setPhase("isolating");
    setError("");
    setErrorNeedsSettings(false);
    setBillingHref("");
    setSaveStatus("");

    let completed = 0;
    let succeeded = 0;
    let haltedEarly = false;

    try {
      for (const { row, index } of queue) {
        if (
          job.signal.aborted ||
          !aliveRef.current ||
          session !== sessionRef.current
        ) {
          break;
        }
        setProgress(
          `Isolating ${completed + 1} of ${queue.length}: ${row.piece.name}`,
        );
        updateRow(index, { status: "working" });
        try {
          const isolatedSrc = await isolate(
            activeItem.src,
            row.piece,
            job.signal,
          );
          if (
            job.signal.aborted ||
            !aliveRef.current ||
            session !== sessionRef.current
          ) {
            break;
          }
          updateRow(index, { src: isolatedSrc, status: "ready" });
          succeeded += 1;
        } catch (cause) {
          if (
            job.signal.aborted ||
            !aliveRef.current ||
            session !== sessionRef.current
          ) {
            break;
          }
          const message =
            cause instanceof Error ? cause.message : "Cutout isolation failed.";
          updateRow(index, { status: "failed" });
          setError(`${row.piece.name}: ${message}`);
          setErrorNeedsSettings(isKeyConfigError(cause, message));
          setBillingHref(cause instanceof NeedsCredit ? cause.href : "");

          // Stop immediately if account keys or credits prevent further calls.
          if (cause instanceof MissingKeys || cause instanceof NeedsCredit) {
            haltedEarly = true;
            break;
          }
        }
        completed += 1;
      }

      if (
        aliveRef.current &&
        !job.signal.aborted &&
        session === sessionRef.current
      ) {
        setProgress(
          haltedEarly
            ? "Paused after account error."
            : succeeded > 0
              ? `${plural(succeeded, "cutout")} ready to save.`
              : "",
        );
        setPhase("done");
      }
    } finally {
      if (operationRef.current === job) {
        operationRef.current = null;
      }
    }
  }

  async function saveSelectedToClothes() {
    if (saveLockRef.current || !savableSelected.length) return;
    const session = sessionRef.current;
    const toSave = savableSelected;
    saveLockRef.current = true;
    setSaving(true);
    setError("");
    setErrorNeedsSettings(false);
    setBillingHref("");
    setSaveStatus("");

    try {
      await actions.saveExtractedItems(toSave.map(({ row }) => row.src!));
      if (!aliveRef.current || session !== sessionRef.current) return;
      const savedSet = new Set(toSave.map(({ index }) => index));
      setRows((current) =>
        current.map((row, index) =>
          savedSet.has(index) ? { ...row, saved: true } : row,
        ),
      );
      setSelected((current) => {
        const next = new Set(current);
        for (const index of savedSet) next.delete(index);
        return next;
      });
      setSaveStatus(`Saved ${plural(toSave.length, "piece")} to Clothes.`);
    } catch {
      if (aliveRef.current && session === sessionRef.current) {
        setError("Could not save cutouts to Clothes. Try again.");
      }
    } finally {
      saveLockRef.current = false;
      if (aliveRef.current && session === sessionRef.current) {
        setSaving(false);
      }
    }
  }

  const togglePiece = useCallback((index: number, pressed: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (pressed) next.add(index);
      else next.delete(index);
      return next;
    });
  }, []);

  const renderPiece = useCallback(
    (index: number) => {
      const row = rows[index];
      if (!row) return null;
      const isSelected = selected.has(index);
      const badgeKey = row.saved ? "saved" : row.status;
      const badgeLabel = row.saved ? "saved" : row.status;

      return (
        <article
          className="spe-piece-row"
          key={row.id}
          data-isolated={row.src ? "true" : undefined}
          data-matched={row.matchedFocus ? "true" : undefined}
          data-saved={row.saved ? "true" : undefined}
        >
          <div className="spe-piece-thumb">
            <img
              src={row.src ?? row.closeUp}
              alt={
                row.src
                  ? `Isolated studio cutout of ${row.piece.name}`
                  : `Close-up of ${row.piece.name}`
              }
              draggable={false}
            />
            {row.status === "working" && (
              <div
                className="spe-piece-working"
                aria-label={`Isolating ${row.piece.name}`}
              >
                <LoaderCircle className="spe-spin" aria-hidden="true" />
              </div>
            )}
          </div>

          <div className="spe-piece-body">
            <div className="spe-piece-top">
              <div className="spe-piece-title-wrap">
                <h4 className="spe-piece-name">{row.piece.name}</h4>
              </div>
              <Toggle
                className="spe-piece-toggle"
                aria-label={`Select ${row.piece.name}`}
                disabled={jobActive || row.saved}
                pressed={isSelected}
                onPressedChange={(pressed) => togglePiece(index, pressed)}
              >
                {isSelected && <Check aria-hidden="true" />}
              </Toggle>
            </div>

            <details className="spe-piece-details">
              <summary>
                <span className="spe-sr-only">
                  Details for {row.piece.name}:{" "}
                </span>
                <span className="spe-piece-detail-text">
                  {row.piece.detail}
                </span>
                <ChevronDown className="spe-chevron" aria-hidden="true" />
              </summary>
            </details>

            <div className="spe-piece-badges">
              <span
                className="spe-status-badge"
                data-status={badgeKey}
                aria-label={`Status: ${badgeLabel}`}
              >
                {badgeKey === "working" && (
                  <LoaderCircle className="spe-spin" aria-hidden="true" />
                )}
                {badgeKey === "saved" && <Check aria-hidden="true" />}
                {badgeKey === "failed" && <AlertCircle aria-hidden="true" />}
                <span>{badgeLabel}</span>
              </span>

              {row.matchedFocus && (
                <span className="spe-meta-tag spe-meta-tag--focus">
                  Focus match
                </span>
              )}

              {row.piece.inferred && (
                <span className="spe-meta-tag">Estimated</span>
              )}
            </div>
          </div>
        </article>
      );
    },
    [rows, selected, jobActive, togglePiece],
  );

  const inventorySlotsValue = useMemo(() => ({ renderPiece }), [renderPiece]);

  const showReviewArea =
    phase === "review" || phase === "isolating" || phase === "done";
  const matchedCount = useMemo(
    () => rows.filter((row) => row.matchedFocus).length,
    [rows],
  );

  return (
    <section className="spe-tool" aria-label={heading}>
      <header className="spe-header">
        <div className="spe-title-row">
          <Scissors className="spe-title-icon" aria-hidden="true" />
          <h3 className="spe-heading">{heading}</h3>
        </div>
        {focusLabel && (
          <span className="spe-focus-pill">
            <span className="spe-focus-dot" aria-hidden="true" />
            Focus: {focusLabel}
          </span>
        )}
      </header>

      {items.length === 0 ? (
        <div className="spe-empty" role="status">
          <PackageOpen className="spe-empty-icon" aria-hidden="true" />
          <p className="spe-empty-title">No outfit photos saved yet</p>
          <p className="spe-empty-copy">
            Right-click any dress or outfit photo on the web—or drop one into
            Clothes—to scan and isolate individual pieces.
          </p>
        </div>
      ) : (
        <>
          <div className="spe-picker-section">
            <div className="spe-picker-meta">
              <span className="spe-picker-label">Target photo</span>
              <span className="spe-picker-count">
                {activeIndex + 1} of {items.length}
              </span>
            </div>
            <ToggleGroup
              className="spe-thumb-strip"
              aria-label="Choose saved outfit photo to scan"
              orientation="horizontal"
              deselectable={false}
              value={activeItem ? [activeItem.id] : []}
              onValueChange={(next) => {
                const chosenId = next[0];
                if (chosenId) selectTargetPhoto(chosenId);
              }}
            >
              {items.map((item, index) => (
                <Toggle
                  key={item.id}
                  value={item.id}
                  className="spe-thumb-btn"
                  aria-label={`Outfit photo ${index + 1}`}
                >
                  <img
                    src={item.src}
                    alt=""
                    className="spe-thumb-img"
                    draggable={false}
                  />
                  <span className="spe-thumb-index" aria-hidden="true">
                    {index + 1}
                  </span>
                </Toggle>
              ))}
            </ToggleGroup>
          </div>

          {keysMissing && !error && (
            <div className="spe-alert" role="alert">
              <div className="spe-alert-main">
                <AlertCircle className="spe-alert-icon" aria-hidden="true" />
                <p className="spe-alert-text">{missingKeySummary}</p>
              </div>
              <Button
                className="spe-btn-settings"
                onClick={() => actions.openSettings()}
              >
                <Settings aria-hidden="true" />
                Open Settings
              </Button>
            </div>
          )}

          {!showReviewArea && activeItem && (
            <div className="spe-scan-card">
              <div className="spe-scan-preview">
                <img
                  src={activeItem.src}
                  alt={`Selected outfit photo ${activeIndex + 1}`}
                  draggable={false}
                />
              </div>
              <div className="spe-scan-body">
                {phase === "scanning" ? (
                  <div
                    className="spe-scanning-state"
                    role="status"
                    aria-live="polite"
                  >
                    <div className="spe-scanning-line">
                      <LoaderCircle className="spe-spin" aria-hidden="true" />
                      <span>Scanning outfit pieces…</span>
                    </div>
                    <p className="spe-scan-note">
                      Meta Muse Ember is locating garments and cropping local
                      previews.
                    </p>
                    <Button
                      className="spe-btn-stop spe-btn-compact"
                      onClick={stopCurrentJob}
                      aria-label="Cancel scan"
                    >
                      <Square aria-hidden="true" />
                      Stop
                    </Button>
                  </div>
                ) : (
                  <>
                    <p className="spe-scan-note">
                      Detect visible garments first with free local close-ups,
                      then isolate only the pieces you want.
                    </p>
                    <Button
                      className="primary spe-btn-primary"
                      data-agent-confirm="Sends the chosen photo to Meta Muse Ember to inventory garments. Charges may apply."
                      onClick={scanPhoto}
                    >
                      <Sparkles aria-hidden="true" />
                      Scan outfit pieces
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}

          {showReviewArea && (
            <div className="spe-review">
              <div className="spe-review-bar">
                <div className="spe-review-counts">
                  <span className="spe-review-total">
                    {rows.length > 0
                      ? plural(rows.length, "piece")
                      : "No pieces found"}
                  </span>
                  {rows.length > 0 && (
                    <span className="spe-review-selected" aria-live="polite">
                      {selected.size} selected
                      {focusLabel && matchedCount > 0
                        ? ` · ${matchedCount} match`
                        : ""}
                    </span>
                  )}
                </div>

                <div className="spe-review-tools">
                  {rows.length > 0 && (
                    <button
                      type="button"
                      className="spe-link-btn"
                      disabled={!selectableIndices.length || jobActive}
                      onClick={() =>
                        setSelected(
                          allSelected ? new Set() : new Set(selectableIndices),
                        )
                      }
                    >
                      {allSelected ? "Clear" : "Select all"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="spe-icon-link"
                    disabled={jobActive || saving}
                    data-agent-confirm="Sends the chosen photo to Meta Muse Ember to inventory garments. Charges may apply."
                    onClick={scanPhoto}
                    aria-label="Rescan current photo"
                    title="Rescan photo"
                  >
                    <RefreshCw aria-hidden="true" />
                  </button>
                </div>
              </div>

              {rows.length > 0 ? (
                <InventorySlots.Provider value={inventorySlotsValue}>
                  <div className="spe-piece-list">
                    <Renderer
                      library={inventory}
                      response={pieceListProgram}
                      isStreaming={false}
                    />
                  </div>
                </InventorySlots.Provider>
              ) : (
                <div className="spe-empty spe-empty--compact" role="status">
                  <PackageOpen className="spe-empty-icon" aria-hidden="true" />
                  <p className="spe-empty-copy">
                    No distinct garments were detected in this photo. Pick
                    another photo above or rescan.
                  </p>
                </div>
              )}

              {phase === "isolating" && progress && (
                <div
                  className="spe-progress"
                  role="status"
                  aria-live="polite"
                >
                  <HalftoneGlassSquircle
                    className="spe-progress-loader"
                    dotScale={6}
                  />
                  <span className="spe-progress-text">{progress}</span>
                </div>
              )}

              {phase === "done" && progress && (
                <p className="spe-progress-note" role="status" aria-live="polite">
                  {progress}
                </p>
              )}
            </div>
          )}

          {error && (
            <div className="spe-alert" role="alert">
              <div className="spe-alert-main">
                <AlertCircle className="spe-alert-icon" aria-hidden="true" />
                <div className="spe-alert-copy">
                  <p className="spe-alert-text">{error}</p>
                  {billingHref && (
                    <a
                      className="spe-alert-link"
                      href={billingHref}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open fal.ai billing
                    </a>
                  )}
                </div>
              </div>
              {(errorNeedsSettings || keysMissing) && (
                <Button
                  className="spe-btn-settings"
                  onClick={() => actions.openSettings()}
                >
                  <Settings aria-hidden="true" />
                  Open Settings
                </Button>
              )}
            </div>
          )}

          {saveStatus && (
            <div className="spe-confirm" role="status" aria-live="polite">
              <Check className="spe-confirm-icon" aria-hidden="true" />
              <span>{saveStatus}</span>
            </div>
          )}

          {showReviewArea && rows.length > 0 && (
            <footer className="spe-footer">
              <div className="spe-footer-actions">
                {phase === "isolating" ? (
                  <Button
                    className="spe-btn-stop"
                    onClick={stopCurrentJob}
                    aria-label="Stop isolation"
                  >
                    <Square aria-hidden="true" />
                    Stop
                  </Button>
                ) : missingSelected.length > 0 ? (
                  <Button
                    className="primary spe-btn-primary"
                    data-agent-confirm="Generates clean studio cutouts of the selected pieces using fal.ai. Charges may apply."
                    onClick={isolateSelected}
                  >
                    <Sparkles aria-hidden="true" />
                    Isolate selected ({missingSelected.length})
                  </Button>
                ) : null}

                {savableSelected.length > 0 && (
                  <Button
                    className="spe-btn-save"
                    disabled={saving || jobActive}
                    onClick={saveSelectedToClothes}
                  >
                    <FolderPlus aria-hidden="true" />
                    {saving
                      ? "Saving…"
                      : `Save ${savableSelected.length} to Clothes`}
                  </Button>
                )}
              </div>

              <p className="spe-footer-hint">
                {phase === "isolating"
                  ? "Stop cancels remaining requests; completed cutouts stay ready."
                  : missingSelected.length > 0
                    ? `Isolates ${plural(missingSelected.length, "selected piece")} on a seamless white studio backdrop.`
                    : savableSelected.length > 0
                      ? "Adds selected cutouts to Clothes while keeping your original photo."
                      : hasAnyUnsavedCutout
                        ? "Select ready pieces above to save them to Clothes."
                        : unsavedRows.length === 0
                          ? "All isolated pieces have been saved to Clothes."
                          : "Select pieces above to generate clean studio cutouts."}
              </p>
            </footer>
          )}
        </>
      )}
    </section>
  );
}
