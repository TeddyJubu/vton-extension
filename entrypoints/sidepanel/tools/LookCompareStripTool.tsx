import { Toggle } from "@ui-sdk/react/toggle";
import { ArrowLeftRight, Columns2, Download, RotateCcw } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ImageCompare } from "../../../src/components/arc/image-compare/image-compare";
import { Button } from "../../../src/components/ui/button";
import { clockTime, plural } from "../../../src/format";
import type {
  GenerationEntry,
  LookCompareStripProps,
  StylistActions,
  StylistLiveContext,
} from "../../../src/stylist-types";
import "./LookCompareStripTool.css";

interface LookCandidate {
  id: string;
  kind: "original" | "generation";
  src: string;
  label: string;
  chipLabel: string;
  ariaName: string;
  meta: string;
  sourceTag?: string;
  isLatest?: boolean;
  lookIndex?: number;
  generation?: GenerationEntry;
}

const ORIGINAL_ID = "original";

function truncateLabel(value: string, max = 18): string {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function buildDownloadFilename(candidate: LookCandidate): string {
  const base = candidate.label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = candidate.lookIndex ? `look-${candidate.lookIndex}` : "look";
  return `atelier-${base || suffix}.png`;
}

export function LookCompareStripTool({
  props,
  live,
  actions,
}: {
  props: LookCompareStripProps;
  live: StylistLiveContext;
  actions: StylistActions;
}) {
  const activeMetaId = useId();
  const heading = props.heading?.trim() || "Compare looks";
  const highlightLatest = props.highlightLatest !== false;

  const chronological = useMemo(
    () => [...live.generations].sort((a, b) => a.at - b.at || a.id - b.id),
    [live.generations],
  );

  const candidates = useMemo<LookCandidate[]>(() => {
    if (!chronological.length) return [];

    const remixTotal = chronological.filter(
      (gen) => !gen.label?.trim() && gen.source === "remix",
    ).length;
    const pinTotal = chronological.filter(
      (gen) => !gen.label?.trim() && gen.source === "pin",
    ).length;
    let remixSeen = 0;
    let pinSeen = 0;

    const generationCards: LookCandidate[] = chronological.map((gen, idx) => {
      const lookIndex = idx + 1;
      const isLatest = idx === chronological.length - 1;
      const customLabel = gen.label?.trim();

      let label: string;
      let sourceTag: string | undefined;

      if (customLabel) {
        label = customLabel;
        if (gen.source === "remix") sourceTag = "Remix";
        else if (gen.source === "pin") sourceTag = "Pin";
      } else if (gen.source === "remix") {
        remixSeen += 1;
        label = remixTotal > 1 ? `Remix ${remixSeen}` : "Remix";
      } else if (gen.source === "pin") {
        pinSeen += 1;
        label = pinTotal > 1 ? `Pin edit ${pinSeen}` : "Pin edit";
      } else {
        label = `Look ${lookIndex}`;
      }

      const ariaName =
        label === `Look ${lookIndex}` ? label : `${label} (Look ${lookIndex})`;

      return {
        id: `gen:${gen.id}`,
        kind: "generation",
        src: gen.src,
        label,
        chipLabel: truncateLabel(label),
        ariaName,
        meta: clockTime(gen.at),
        sourceTag,
        isLatest,
        lookIndex,
        generation: gen,
      };
    });

    const newestFirst = [...generationCards].reverse();
    if (!live.model) return newestFirst;

    const originalCandidate: LookCandidate = {
      id: ORIGINAL_ID,
      kind: "original",
      src: live.model,
      label: "Original",
      chipLabel: "Original",
      ariaName: "Original",
      meta: "Base photo",
    };

    return [originalCandidate, ...newestFirst];
  }, [chronological, live.model]);

  const candidateMap = useMemo(
    () => new Map(candidates.map((candidate) => [candidate.id, candidate])),
    [candidates],
  );

  const latestGen = chronological.at(-1);
  const previousGen =
    chronological.length >= 2
      ? chronological[chronological.length - 2]
      : undefined;

  const defaultSlots = useMemo(() => {
    if (!latestGen) return { a: "", b: "" };
    const b = `gen:${latestGen.id}`;
    if (previousGen) return { a: `gen:${previousGen.id}`, b };
    if (live.model) return { a: ORIGINAL_ID, b };
    return { a: b, b };
  }, [latestGen, previousGen, live.model]);

  const [slots, setSlots] = useState(defaultSlots);
  const latestGenId = latestGen?.id ?? null;
  const prevLatestIdRef = useRef<number | null>(latestGenId);

  useEffect(() => {
    if (prevLatestIdRef.current !== latestGenId) {
      prevLatestIdRef.current = latestGenId;
      setSlots(defaultSlots);
    }
  }, [latestGenId, defaultSlots]);

  const fallbackCandidate = candidates[0];
  const latestCandidate =
    candidates.find((c) => c.kind === "generation" && c.isLatest) ??
    candidates.find((c) => c.kind === "generation");

  if (
    live.generations.length === 0 ||
    !fallbackCandidate ||
    !latestCandidate ||
    !latestCandidate.generation
  ) {
    return (
      <section className="lcs-tool" aria-label={heading}>
        <header className="lcs-header">
          <div className="lcs-header__row">
            <h3 className="lcs-title">{heading}</h3>
            <span className="lcs-count">0 looks</span>
          </div>
          {props.note && <p className="lcs-note">{props.note}</p>}
        </header>
        <div className="lcs-empty" role="status">
          <span className="lcs-empty__icon" aria-hidden="true">
            <Columns2 />
          </span>
          <p className="lcs-empty__copy">
            No try-on looks yet this session. Try on an outfit first, then
            compare versions here.
          </p>
        </div>
      </section>
    );
  }

  const leftId = candidateMap.has(slots.a) ? slots.a : defaultSlots.a;
  const rightId = candidateMap.has(slots.b) ? slots.b : defaultSlots.b;
  const leftCandidate = candidateMap.get(leftId) ?? fallbackCandidate;
  const rightCandidate = candidateMap.get(rightId) ?? latestCandidate;

  const activeCandidate =
    rightCandidate.kind === "generation" && rightCandidate.generation
      ? rightCandidate
      : leftCandidate.kind === "generation" && leftCandidate.generation
        ? leftCandidate
        : latestCandidate;

  const activeSlot: "a" | "b" =
    rightCandidate.id === activeCandidate.id
      ? "b"
      : leftCandidate.id === activeCandidate.id
        ? "a"
        : "b";

  const activeGeneration =
    activeCandidate.generation ?? latestCandidate.generation;
  const isAlreadyOnStage = Boolean(
    live.result && live.result === activeGeneration.src,
  );
  const canSwap = candidates.length > 1 && leftCandidate.id !== rightCandidate.id;

  function assignSlot(slot: "a" | "b", targetId: string) {
    setSlots((current) => {
      const curA = candidateMap.has(current.a) ? current.a : defaultSlots.a;
      const curB = candidateMap.has(current.b) ? current.b : defaultSlots.b;

      if (slot === "a") {
        if (targetId === curA) return { a: curA, b: curB };
        if (targetId === curB && candidates.length > 1) {
          return { a: targetId, b: curA };
        }
        return { a: targetId, b: curB };
      }

      if (targetId === curB) return { a: curA, b: curB };
      if (targetId === curA && candidates.length > 1) {
        return { a: curB, b: targetId };
      }
      return { a: curA, b: targetId };
    });
  }

  function swapSides() {
    if (!canSwap) return;
    setSlots({ a: rightCandidate.id, b: leftCandidate.id });
  }

  return (
    <section className="lcs-tool" aria-label={heading}>
      <header className="lcs-header">
        <div className="lcs-header__row">
          <h3 className="lcs-title">{heading}</h3>
          <span className="lcs-count">
            {plural(live.generations.length, "look")}
          </span>
        </div>
        {props.note && <p className="lcs-note">{props.note}</p>}
      </header>

      <div className="lcs-stage">
        <div className="lcs-ab-bar" aria-label="Active comparison pair">
          <div className="lcs-ab-pill lcs-ab-pill--a">
            <span className="lcs-slot-tag lcs-slot-tag--a" aria-hidden="true">
              A
            </span>
            <span className="lcs-ab-label" title={leftCandidate.label}>
              {leftCandidate.label}
            </span>
          </div>

          <button
            type="button"
            className="lcs-swap-btn"
            aria-label="Swap A and B sides"
            title="Swap A and B"
            disabled={!canSwap}
            onClick={swapSides}
          >
            <ArrowLeftRight aria-hidden="true" />
          </button>

          <div className="lcs-ab-pill lcs-ab-pill--b">
            <span className="lcs-ab-label" title={rightCandidate.label}>
              {rightCandidate.label}
            </span>
            <span className="lcs-slot-tag lcs-slot-tag--b" aria-hidden="true">
              B
            </span>
          </div>
        </div>

        <div className="lcs-compare-frame">
          <ImageCompare
            before={
              <img
                src={leftCandidate.src}
                alt={`${leftCandidate.ariaName} on side A`}
                draggable={false}
              />
            }
            after={
              <img
                src={rightCandidate.src}
                alt={`${rightCandidate.ariaName} on side B`}
                draggable={false}
              />
            }
            aspectRatio="4 / 5"
            labels={[leftCandidate.chipLabel, rightCandidate.chipLabel]}
            label={`Compare ${leftCandidate.ariaName} and ${rightCandidate.ariaName}`}
          />
        </div>

        {candidates.length === 1 && (
          <p className="lcs-single-hint">
            Generate another look or add a base photo to compare two versions
            side by side.
          </p>
        )}
      </div>

      <div className="lcs-strip-section">
        <div className="lcs-strip-head">
          <span className="lcs-strip-label">Session strip</span>
          <span className="lcs-strip-hint">Tap photo for B · or pick A / B</span>
        </div>

        <div className="lcs-strip" role="list" aria-label="Session looks">
          {candidates.map((candidate) => {
            const isA = leftCandidate.id === candidate.id;
            const isB = rightCandidate.id === candidate.id;
            const showLatest = Boolean(candidate.isLatest && highlightLatest);

            return (
              <div
                key={candidate.id}
                role="listitem"
                className="lcs-card"
                data-kind={candidate.kind}
                data-side-a={isA || undefined}
                data-side-b={isB || undefined}
                data-latest={showLatest || undefined}
              >
                <button
                  type="button"
                  className="lcs-card__thumb"
                  aria-label={`Compare ${candidate.ariaName} on side B`}
                  onClick={() => assignSlot("b", candidate.id)}
                >
                  <img src={candidate.src} alt="" draggable={false} />
                  {(isA || isB) && (
                    <span className="lcs-thumb-badges" aria-hidden="true">
                      {isA && (
                        <span className="lcs-thumb-badge lcs-thumb-badge--a">
                          A
                        </span>
                      )}
                      {isB && (
                        <span className="lcs-thumb-badge lcs-thumb-badge--b">
                          B
                        </span>
                      )}
                    </span>
                  )}
                  {showLatest && (
                    <span className="lcs-latest-pill" aria-hidden="true">
                      Latest
                    </span>
                  )}
                </button>

                <div className="lcs-card__meta">
                  <span className="lcs-card__title" title={candidate.label}>
                    {candidate.label}
                  </span>
                  <span className="lcs-card__sub">
                    {candidate.sourceTag
                      ? `${candidate.sourceTag} · ${candidate.meta}`
                      : candidate.meta}
                  </span>
                </div>

                <div className="lcs-card__slots">
                  <Toggle
                    className="lcs-slot-toggle lcs-slot-toggle--a"
                    pressed={isA}
                    aria-label={`Assign ${candidate.ariaName} to side A`}
                    onPressedChange={(next, details) => {
                      if (!next) {
                        details.cancel();
                        return;
                      }
                      assignSlot("a", candidate.id);
                    }}
                  >
                    A
                  </Toggle>
                  <Toggle
                    className="lcs-slot-toggle lcs-slot-toggle--b"
                    pressed={isB}
                    aria-label={`Assign ${candidate.ariaName} to side B`}
                    onPressedChange={(next, details) => {
                      if (!next) {
                        details.cancel();
                        return;
                      }
                      assignSlot("b", candidate.id);
                    }}
                  >
                    B
                  </Toggle>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="lcs-actions-panel">
        <div id={activeMetaId} className="lcs-active-meta">
          <div className="lcs-active-meta__left">
            <span
              className={`lcs-slot-tag lcs-slot-tag--${activeSlot}`}
              aria-hidden="true"
            >
              {activeSlot.toUpperCase()}
            </span>
            <strong className="lcs-active-name">{activeCandidate.label}</strong>
            <span className="lcs-active-time">
              {clockTime(activeGeneration.at)}
            </span>
          </div>
          {isAlreadyOnStage && (
            <span className="lcs-on-stage">On stage</span>
          )}
        </div>

        <div className="lcs-actions">
          <Button
            className="lcs-action-btn lcs-action-btn--primary"
            disabled={live.busy}
            aria-describedby={activeMetaId}
            onClick={() => {
              actions.restoreLook(activeGeneration.id);
              actions.closeSheet();
            }}
          >
            <RotateCcw aria-hidden="true" />
            <span>Restore to stage</span>
          </Button>

          <Button
            className="lcs-action-btn lcs-action-btn--secondary"
            aria-describedby={activeMetaId}
            onClick={() => {
              actions.downloadImage(
                activeGeneration.src,
                buildDownloadFilename(activeCandidate),
              );
            }}
          >
            <Download aria-hidden="true" />
            <span>Download</span>
          </Button>

          <Button
            className="lcs-action-btn lcs-action-btn--subtle"
            disabled={live.busy}
            aria-describedby={activeMetaId}
            onClick={() => {
              actions.compareLook(activeGeneration.id);
              actions.closeSheet();
            }}
          >
            <Columns2 aria-hidden="true" />
            <span>Split on stage</span>
          </Button>
        </div>
      </div>
    </section>
  );
}
