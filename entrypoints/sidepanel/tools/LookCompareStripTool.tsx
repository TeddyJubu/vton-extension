import { Toggle } from "@ui-sdk/react/toggle";
import { ArrowLeftRight, Check, Columns2, Download } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ImageCompare } from "../../../src/components/arc/image-compare/image-compare";
import { Button } from "../../../src/components/ui/button";
import type {
  GenerationEntry,
  LookCompareStripProps,
  StylistActions,
  StylistLiveContext,
} from "../../../src/stylist-types";
import "./LookCompareStripTool.css";

interface Comparison {
  latest: number;
  active: number;
  other?: number;
  activeOnLeft: boolean;
}

function lookName(look: GenerationEntry) {
  return look.label?.trim() || `Look ${look.id}`;
}

function downloadFilename(look: GenerationEntry) {
  const base = lookName(look)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return `atelier-${base || `look-${look.id}`}.png`;
}

export function LookCompareStripTool({
  live,
  actions,
}: {
  props: LookCompareStripProps;
  live: StylistLiveContext;
  actions: StylistActions;
}) {
  const [choice, setChoice] = useState<Comparison>();
  const [choosing, setChoosing] = useState(false);
  const picker = useRef<HTMLButtonElement>(null);
  const selectedLabel = useId();
  const looks = [...live.generations].sort(
    (a, b) => b.at - a.at || b.id - a.id,
  );
  const latest = looks[0];
  if (!latest) {
    return (
      <p className="lcs-empty" role="status">
        Try on an outfit to compare it with your original photo.
      </p>
    );
  }

  // New renders start a fresh comparison, even if history rolled off the end.
  const pair = choice?.latest === latest.id ? choice : undefined;
  const selected = looks.find((look) => look.id === pair?.active) ?? latest;
  const other =
    looks.find((look) => look.id === pair?.other) ??
    looks.find((look) => look !== selected);
  const activeOnLeft = pair?.activeOnLeft ?? false;
  const [left, right] = activeOnLeft ? [selected, other] : [other, selected];
  const current = {
    latest: latest.id,
    active: selected.id,
    other: other?.id,
    activeOnLeft,
  };

  function label(look: GenerationEntry) {
    const name = lookName(look);
    return looks.some((entry) => entry !== look && lookName(entry) === name)
      ? `${name} (${look.id})`
      : name;
  }

  function caption(look: GenerationEntry | undefined) {
    if (!look) return <span>Original</span>;
    if (!other) return <span id={selectedLabel}>{label(look)}</span>;
    const active = look === selected;
    return (
      <Toggle
        className="lcs-choice"
        aria-label={`Select ${label(look)}`}
        pressed={active}
        onPressedChange={(pressed, details) => {
          if (!pressed || active) return details.cancel();
          setChoice({
            ...current,
            active: look.id,
            other: selected.id,
            activeOnLeft: look === left,
          });
        }}
      >
        {active && <Check aria-hidden="true" />}
        <span id={active ? selectedLabel : undefined}>{label(look)}</span>
      </Toggle>
    );
  }

  function photo(look: GenerationEntry | undefined) {
    return (
      <img
        src={look?.src ?? live.model}
        alt={look ? label(look) : "Original photo"}
        draggable={false}
      />
    );
  }

  return (
    <div className="lcs-tool">
      {other || live.model ? (
        <div className="lcs-stage">
          <ImageCompare
            className="lcs-compare-frame"
            before={photo(left)}
            after={photo(right)}
            aspectRatio="3 / 4"
            labels={false}
            label={`Compare ${left ? label(left) : "Original"} and ${right ? label(right) : "Original"}`}
          />
          <div className="lcs-pair">
            {caption(left)}
            <Button
              className="lcs-swap-btn"
              aria-label="Swap sides"
              title="Swap sides"
              onClick={() =>
                setChoice({ ...current, activeOnLeft: !activeOnLeft })
              }
            >
              <ArrowLeftRight aria-hidden="true" />
            </Button>
            {caption(right)}
          </div>
        </div>
      ) : (
        <div className="lcs-stage">
          {photo(selected)}
          <p id={selectedLabel} className="lcs-empty" role="status">
            Try on another outfit to compare it with {label(selected)}.
          </p>
        </div>
      )}

      {looks.length > 2 && (
        <div>
          <Button
            ref={picker}
            className="stylist-disclosure"
            aria-expanded={choosing}
            onClick={() => setChoosing(!choosing)}
          >
            Change {activeOnLeft ? "left" : "right"} try-on
          </Button>
          {choosing && (
            <div className="lcs-options">
              {looks
                .filter((look) => look !== left && look !== right)
                .map((look) => (
                  <Button
                    className="lcs-option"
                    key={look.id}
                    aria-label={`Choose ${label(look)}`}
                    onClick={() => {
                      setChoice({ ...current, active: look.id });
                      setChoosing(false);
                      picker.current?.focus();
                    }}
                  >
                    {photo(look)}
                    <span>{label(look)}</span>
                  </Button>
                ))}
            </div>
          )}
        </div>
      )}

      <div className="lcs-actions">
        <Button
          className="stylist-primary"
          disabled={live.busy}
          aria-describedby={selectedLabel}
          onClick={() => {
            actions.restoreLook(selected.id);
            actions.closeSheet();
          }}
        >
          Restore to stage
        </Button>
        <Button
          className="lcs-secondary"
          aria-describedby={selectedLabel}
          onClick={() =>
            actions.downloadImage(selected.src, downloadFilename(selected))
          }
        >
          <Download aria-hidden="true" />
          <span>Save</span>
        </Button>
        {live.model && (
          <Button
            className="lcs-secondary"
            disabled={live.busy}
            aria-describedby={selectedLabel}
            onClick={() => {
              actions.compareLook(selected.id);
              actions.closeSheet();
            }}
          >
            <Columns2 aria-hidden="true" />
            <span>Compare with original</span>
          </Button>
        )}
      </div>
    </div>
  );
}
