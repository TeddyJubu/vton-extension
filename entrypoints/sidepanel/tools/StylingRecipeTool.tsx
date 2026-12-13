import { Toggle, ToggleIcon } from "@ui-sdk/react/toggle";
import {
  Check,
  ChevronDown,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "../../../src/components/ui/button";
import type {
  RecipeControl,
  StylistActions,
  StylistLiveContext,
  StylingRecipeProps,
} from "../../../src/stylist-types";
import "./StylingRecipeTool.css";

const KEEP_OPTION_RE = /^(keep\b|unchanged$|none$|original$|no change$|as is$)/i;
const CONFIRM_REMIX_COPY =
  "Applies this styling recipe to your photo using 1 fal.ai render. Charges may apply.";

interface NormalizedControl {
  key: string;
  control: RecipeControl;
  options: string[];
  defaultValue: string | boolean;
  neutralChoiceValue: string;
}

type ControlSection =
  | { kind: "choice"; item: NormalizedControl }
  | { kind: "toggles"; key: string; items: NormalizedControl[] };

function normalizeControls(controls: RecipeControl[] | undefined): NormalizedControl[] {
  if (!Array.isArray(controls)) return [];
  const seenKeys = new Set<string>();

  return controls.map((control, index) => {
    const baseKey =
      typeof control.id === "string" && control.id.trim().length > 0
        ? control.id.trim()
        : `control-${index}`;
    let key = baseKey;
    if (seenKeys.has(key)) {
      key = `${baseKey}-${index}`;
    }
    seenKeys.add(key);

    if (control.kind === "choice") {
      const options = Array.from(
        new Set(
          (Array.isArray(control.options) ? control.options : [])
            .map((opt) => (typeof opt === "string" ? opt.trim() : ""))
            .filter(Boolean),
        ),
      );
      const rawDefault =
        typeof control.defaultValue === "string"
          ? control.defaultValue.trim()
          : "";
      const defaultValue =
        rawDefault && options.includes(rawDefault)
          ? rawDefault
          : (options[0] ?? "");
      const neutralChoiceValue =
        options[0] && KEEP_OPTION_RE.test(options[0])
          ? options[0]
          : defaultValue;

      return {
        key,
        control,
        options,
        defaultValue,
        neutralChoiceValue,
      };
    }

    const defaultValue =
      typeof control.defaultValue === "boolean"
        ? control.defaultValue
        : typeof control.defaultValue === "string"
          ? /^(true|yes|on|1)$/i.test(control.defaultValue.trim())
          : false;

    return {
      key,
      control,
      options: [],
      defaultValue,
      neutralChoiceValue: "",
    };
  });
}

function buildInitialValues(
  items: NormalizedControl[],
): Record<string, string | boolean> {
  const next: Record<string, string | boolean> = {};
  for (const item of items) {
    next[item.key] = item.defaultValue;
  }
  return next;
}

function formatChoiceInstruction(control: RecipeControl, value: string): string {
  const template =
    typeof control.instructionTemplate === "string"
      ? control.instructionTemplate.trim()
      : "";
  if (!template) return `${control.label}: ${value}`;
  if (template.includes("{value}")) {
    return template.replaceAll("{value}", value);
  }
  return `${template}: ${value}`;
}

function formatToggleInstruction(control: RecipeControl): string {
  const template =
    typeof control.instructionTemplate === "string"
      ? control.instructionTemplate.trim()
      : "";
  if (!template) return control.label.trim();
  return template.replaceAll("{value}", control.label.trim());
}

function cleanInstructionSegment(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").replace(/\.+$/, "").trim();
}

function joinInstructionParts(parts: string[]): string {
  const cleaned = parts.map(cleanInstructionSegment).filter(Boolean);
  if (cleaned.length === 0) return "";
  return cleaned
    .map((segment) => (/[.!?]$/.test(segment) ? segment : `${segment}.`))
    .join(" ");
}

export function StylingRecipeTool({
  props,
  live,
  actions,
}: {
  props: StylingRecipeProps;
  live: StylistLiveContext;
  actions: StylistActions;
}) {
  const idPrefix = useId();
  const planTextId = `${idPrefix}-render-plan`;

  const normalizedControls = useMemo(
    () => normalizeControls(props.controls),
    [props.controls],
  );

  const recipeIdentity = `${props.title ?? ""}::${props.baseIntent ?? ""}::${props.initialPrompt ?? ""}`;
  const prevIdentityRef = useRef(recipeIdentity);

  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    buildInitialValues(normalizedControls),
  );
  const [extraNote, setExtraNote] = useState("");
  const [planExpanded, setPlanExpanded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [undoing, setUndoing] = useState(false);

  useEffect(() => {
    if (prevIdentityRef.current !== recipeIdentity) {
      prevIdentityRef.current = recipeIdentity;
      setValues(buildInitialValues(normalizedControls));
      setExtraNote("");
      setPlanExpanded(false);
      return;
    }

    // Merge defaults for controls that arrive incrementally during OpenUI streaming.
    setValues((prev) => {
      let changed = false;
      const next: Record<string, string | boolean> = { ...prev };
      for (const item of normalizedControls) {
        if (!(item.key in next)) {
          next[item.key] = item.defaultValue;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [recipeIdentity, normalizedControls]);

  const sections = useMemo<ControlSection[]>(() => {
    const out: ControlSection[] = [];
    for (const item of normalizedControls) {
      if (item.control.kind === "choice") {
        if (item.options.length === 0) continue;
        out.push({ kind: "choice", item });
      } else {
        const last = out[out.length - 1];
        if (last && last.kind === "toggles") {
          last.items.push(item);
        } else {
          out.push({
            kind: "toggles",
            key: `toggles-${item.key}`,
            items: [item],
          });
        }
      }
    }
    return out;
  }, [normalizedControls]);

  const hasChoiceSections = useMemo(
    () => sections.some((section) => section.kind === "choice"),
    [sections],
  );

  const { activeTweaks, composedInstruction, isAtDefault } = useMemo(() => {
    const tweaks: Array<{ id: string; instruction: string }> = [];
    let allAtDefault = extraNote.length === 0;

    for (const item of normalizedControls) {
      const current =
        item.key in values ? values[item.key] : item.defaultValue;
      if (current !== item.defaultValue) {
        allAtDefault = false;
      }

      if (item.control.kind === "choice") {
        if (item.options.length === 0) continue;
        const val = typeof current === "string" ? current : "";
        const isActive =
          val.length > 0 &&
          val !== item.neutralChoiceValue &&
          !KEEP_OPTION_RE.test(val);
        if (isActive) {
          tweaks.push({
            id: item.key,
            instruction: formatChoiceInstruction(item.control, val),
          });
        }
      } else if (Boolean(current)) {
        tweaks.push({
          id: item.key,
          instruction: formatToggleInstruction(item.control),
        });
      }
    }

    const trimmedNote = extraNote.trim();
    if (trimmedNote) {
      tweaks.push({
        id: "__extra_note__",
        instruction: trimmedNote,
      });
    }

    return {
      activeTweaks: tweaks,
      composedInstruction: joinInstructionParts(
        tweaks.map((entry) => entry.instruction),
      ),
      isAtDefault: allAtDefault,
    };
  }, [normalizedControls, values, extraNote]);

  const activeCount = activeTweaks.length;
  const hasPhoto = Boolean(live.result || live.model);
  const controlsDisabled = live.busy || submitting;
  const applyDisabled = controlsDisabled || !hasPhoto || activeCount === 0;
  const resetDisabled = controlsDisabled || isAtDefault;

  const stagedBadgeText =
    activeCount === 1 ? "1 tweak staged" : `${activeCount} tweaks staged`;

  function setControlValue(key: string, nextValue: string | boolean) {
    setValues((prev) =>
      prev[key] === nextValue ? prev : { ...prev, [key]: nextValue },
    );
  }

  function handleReset() {
    setValues(buildInitialValues(normalizedControls));
    setExtraNote("");
    setPlanExpanded(false);
  }

  async function handleApplyRemix() {
    if (applyDisabled || !composedInstruction) return;
    setSubmitting(true);
    try {
      await actions.applyRemixRender(composedInstruction, props.title);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUndoAgent() {
    if (controlsDisabled || undoing) return;
    setUndoing(true);
    try {
      await actions.undoAgentChanges();
    } finally {
      setUndoing(false);
    }
  }

  return (
    <section
      className="recipe-tool"
      aria-label={props.title || "Styling recipe"}
    >
      <header className="recipe-tool__header">
        <div className="recipe-tool__heading">
          <h3 className="recipe-tool__title">{props.title}</h3>
          {props.subtitle && (
            <p className="recipe-tool__subtitle">{props.subtitle}</p>
          )}
        </div>
      </header>

      {sections.length > 0 && (
        <div className="recipe-tool__controls">
          {sections.map((section) => {
            if (section.kind === "choice") {
              const { item } = section;
              const { control, options, neutralChoiceValue } = item;
              const labelId = `${idPrefix}-label-${item.key}`;
              const currentRaw =
                item.key in values ? values[item.key] : item.defaultValue;
              const currentVal =
                typeof currentRaw === "string"
                  ? currentRaw
                  : String(item.defaultValue);
              const choiceIsActive =
                currentVal.length > 0 &&
                currentVal !== neutralChoiceValue &&
                !KEEP_OPTION_RE.test(currentVal);

              return (
                <div className="recipe-choice-row" key={item.key}>
                  <div className="recipe-choice-row__head">
                    <span className="recipe-field-label" id={labelId}>
                      {control.label}
                    </span>
                    {choiceIsActive && (
                      <span className="recipe-choice-row__state">Edited</span>
                    )}
                  </div>
                  <div
                    className="recipe-choice-group"
                    role="group"
                    aria-labelledby={labelId}
                  >
                    {options.map((option) => {
                      const isPressed = currentVal === option;
                      const isActiveOption =
                        isPressed &&
                        option !== neutralChoiceValue &&
                        !KEEP_OPTION_RE.test(option);

                      return (
                        <Toggle
                          key={option}
                          className="recipe-choice-pill"
                          pressed={isPressed}
                          disabled={controlsDisabled}
                          data-active-tweak={isActiveOption ? "true" : undefined}
                          aria-label={`${control.label}: ${option}`}
                          onPressedChange={(nextPressed, details) => {
                            if (nextPressed) {
                              setControlValue(item.key, option);
                            } else if (option !== neutralChoiceValue) {
                              setControlValue(item.key, neutralChoiceValue);
                            } else {
                              details.cancel();
                            }
                          }}
                        >
                          {option}
                        </Toggle>
                      );
                    })}
                  </div>
                </div>
              );
            }

            const clusterLabelId = `${idPrefix}-${section.key}`;
            return (
              <div className="recipe-toggle-section" key={section.key}>
                {hasChoiceSections && (
                  <span className="recipe-field-label" id={clusterLabelId}>
                    Styling touches
                  </span>
                )}
                <div
                  className="recipe-toggle-cluster"
                  role="group"
                  aria-labelledby={hasChoiceSections ? clusterLabelId : undefined}
                  aria-label={hasChoiceSections ? undefined : "Styling touches"}
                >
                  {section.items.map((item) => {
                    const isOn = Boolean(
                      item.key in values ? values[item.key] : item.defaultValue,
                    );
                    return (
                      <Toggle
                        key={item.key}
                        className="recipe-toggle-pill"
                        pressed={isOn}
                        disabled={controlsDisabled}
                        aria-label={item.control.label}
                        onPressedChange={(nextPressed) => {
                          setControlValue(item.key, nextPressed);
                        }}
                      >
                        <ToggleIcon className="recipe-toggle-pill__icon">
                          {isOn ? (
                            <Check size={12} strokeWidth={2.5} />
                          ) : (
                            <Plus size={12} strokeWidth={2.2} />
                          )}
                        </ToggleIcon>
                        <span className="recipe-toggle-pill__label">
                          {item.control.label}
                        </span>
                      </Toggle>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="recipe-note">
        <div className="recipe-note__input-wrap">
          <input
            type="text"
            className="recipe-note__input"
            value={extraNote}
            disabled={controlsDisabled}
            aria-label="Extra styling note"
            placeholder="Optional detail (e.g. silk clutch, softer lighting)…"
            onChange={(event) => setExtraNote(event.target.value)}
          />
          {extraNote.length > 0 && !controlsDisabled && (
            <button
              type="button"
              className="recipe-note__clear"
              aria-label="Clear extra styling note"
              onClick={() => setExtraNote("")}
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div
        className="recipe-plan"
        data-has-tweaks={activeCount > 0 ? "true" : "false"}
      >
        <button
          type="button"
          className="recipe-plan__trigger"
          aria-expanded={planExpanded}
          aria-controls={planTextId}
          onClick={() => setPlanExpanded((prev) => !prev)}
        >
          <span className="recipe-plan__title">
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>Render plan</span>
          </span>
          <span className="recipe-plan__meta">
            <span
              className="recipe-plan__badge"
              data-active={activeCount > 0 ? "true" : "false"}
            >
              {activeCount > 0 && (
                <span className="recipe-plan__dot" aria-hidden="true" />
              )}
              {stagedBadgeText}
            </span>
            <ChevronDown
              size={14}
              aria-hidden="true"
              className="recipe-plan__chevron"
              data-expanded={planExpanded ? "true" : "false"}
            />
          </span>
        </button>

        <div
          id={planTextId}
          className="recipe-plan__body"
          data-expanded={planExpanded ? "true" : "false"}
          aria-live="polite"
        >
          {activeCount > 0 ? (
            <p className="recipe-plan__instruction">{composedInstruction}</p>
          ) : (
            <p className="recipe-plan__empty">
              Adjust a choice, toggle a detail, or add a note to preview your
              edit instruction.
            </p>
          )}
        </div>
      </div>

      {!hasPhoto && (
        <p className="recipe-tool__notice" role="status">
          Add or capture a model photo first to apply this remix.
        </p>
      )}

      <div className="recipe-tool__actions">
        <Button
          className="primary recipe-apply-btn"
          disabled={applyDisabled}
          data-agent-confirm={CONFIRM_REMIX_COPY}
          onClick={handleApplyRemix}
        >
          <Sparkles size={14} aria-hidden="true" />
          <span>{submitting ? "Applying…" : "Apply remix · 1 render"}</span>
        </Button>

        <Button
          className="recipe-reset-btn"
          disabled={resetDisabled}
          onClick={handleReset}
        >
          <RotateCcw size={13} aria-hidden="true" />
          <span>Reset</span>
        </Button>
      </div>

      <div className="recipe-tool__footer">
        <p className="recipe-tool__billing">
          Tune freely for $0 — charges apply only when you press Apply remix.
        </p>
        <Button
          className="recipe-undo-btn"
          disabled={controlsDisabled || undoing}
          onClick={handleUndoAgent}
        >
          <Undo2 size={12} aria-hidden="true" />
          <span>Undo AI</span>
        </Button>
      </div>
    </section>
  );
}
