import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/react/collapsible";
import { Input, InputClear, InputGroup } from "@ui-sdk/react/input";
import { Toggle, ToggleIcon } from "@ui-sdk/react/toggle";
import { Check, X } from "lucide-react";
import { useId, useState } from "react";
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
  "Applies this remix to your photo using 1 fal.ai render. Charges may apply.";

interface NormalizedControl {
  key: string;
  control: RecipeControl;
  options: string[];
  value: string | boolean;
}

type Edits = Record<string, string | boolean>;

function normalizeControls(
  controls: RecipeControl[] | undefined,
  edits: Edits,
): NormalizedControl[] {
  if (!Array.isArray(controls)) return [];
  const seenKeys = new Set<string>();

  return controls.flatMap<NormalizedControl>((control, index) => {
    const baseKey =
      typeof control.id === "string" && control.id.trim().length > 0
        ? control.id.trim()
        : `control-${index}`;
    let key = baseKey;
    while (seenKeys.has(key)) key = `${key}-${index}`;
    seenKeys.add(key);

    // Never add a hidden refinement to a paid render by default.
    const edit = edits[key];
    if (control.kind === "choice") {
      const options = Array.from(
        new Set(
          (Array.isArray(control.options) ? control.options : [])
            .map((opt) => (typeof opt === "string" ? opt.trim() : ""))
            .filter(Boolean),
        ),
      );
      if (!options.length) return [];
      const requested = edit ?? (index === 0 ? control.defaultValue : undefined);
      const value = typeof requested === "string" && options.includes(requested)
        ? requested
        : (options.find((option) => KEEP_OPTION_RE.test(option)) ?? "");
      return { key, control, options, value };
    }

    return { key, control, options: [], value: edit === true };
  });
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

function instructionFor({ control, value }: NormalizedControl) {
  if (typeof value === "boolean") {
    return value ? formatToggleInstruction(control) : "";
  }
  return value && !KEEP_OPTION_RE.test(value)
    ? formatChoiceInstruction(control, value)
    : "";
}

interface ToolProps {
  props: StylingRecipeProps;
  live: StylistLiveContext;
  actions: StylistActions;
}

export function StylingRecipeTool(input: ToolProps) {
  const { title, baseIntent, initialPrompt } = input.props;
  const identity = JSON.stringify([title, baseIntent, initialPrompt]);
  return <RecipeEditor key={identity} {...input} />;
}

function RecipeEditor({ props, live, actions }: ToolProps) {
  const noteId = useId();
  const billingId = useId();
  const [edits, setEdits] = useState<Edits>({});
  const [extraNote, setExtraNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const controls = normalizeControls(props.controls, edits);
  const choices = controls.filter((item) => item.control.kind === "choice");
  const toggles = controls.filter((item) => item.control.kind === "toggle");
  const main = choices[0] ?? toggles[0];
  const refinements = toggles.filter((item) => item !== main);
  const detailsCount = controls.filter((item) => item !== main && instructionFor(item)).length
    + Number(Boolean(extraNote.trim()));
  const instruction = joinInstructionParts([
    ...controls.map(instructionFor),
    extraNote,
  ]);
  const hasPhoto = Boolean(live.result || live.model);
  const disabled = live.busy || submitting || undoing;
  const applyDisabled = disabled || !hasPhoto || !instruction;

  async function handleApplyRemix() {
    if (applyDisabled) return;
    setSubmitting(true);
    try {
      await actions.applyRemixRender(instruction, props.title);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUndoAgent() {
    if (disabled) return;
    setUndoing(true);
    try {
      await actions.undoAgentChanges();
    } finally {
      setUndoing(false);
    }
  }

  function renderControl({ key, control, options, value }: NormalizedControl) {
    function update(next: string | boolean) {
      setEdits((prev) => ({ ...prev, [key]: next }));
    }

    if (control.kind === "toggle") {
      return (
        <Toggle
          key={key}
          className="recipe-toggle"
          pressed={value === true}
          disabled={disabled}
          aria-label={control.label}
          onPressedChange={update}
        >
          <ToggleIcon className="recipe-check">{value && <Check />}</ToggleIcon>
          {control.label}
        </Toggle>
      );
    }

    return (
      <fieldset key={key} className="recipe-field">
        <legend>{control.label}</legend>
        <div className="recipe-choice-group">
          {options.map((option) => (
            <Toggle
              key={option}
              className="recipe-choice"
              pressed={value === option}
              disabled={disabled}
              aria-label={`${control.label}: ${option}`}
              onPressedChange={(pressed, details) => {
                if (!pressed && KEEP_OPTION_RE.test(option)) details.cancel();
                else update(pressed ? option : "");
              }}
            >
              <span>{option}</span>
              <ToggleIcon className="recipe-check">
                {value === option && <Check />}
              </ToggleIcon>
            </Toggle>
          ))}
        </div>
      </fieldset>
    );
  }

  return (
    <div className="recipe-tool">
      {main && renderControl(main)}
      <Collapsible defaultOpen={!main}>
        <CollapsibleTrigger className="stylist-disclosure">
          Details and note
          {detailsCount > 0 && <span>({detailsCount})</span>}
        </CollapsibleTrigger>
        <CollapsiblePanel keepMounted>
          <div className="recipe-details">
            {choices.slice(1).map(renderControl)}
            {refinements.length > 0 && (
              <div role="group" aria-label="Styling touches">
                {refinements.map(renderControl)}
              </div>
            )}
            <div className="recipe-field">
              <label htmlFor={noteId}>Extra styling note</label>
              <InputGroup className="recipe-note">
                <Input
                  id={noteId}
                  value={extraNote}
                  onValueChange={setExtraNote}
                  disabled={disabled}
                  placeholder="Try a silk clutch"
                />
                <InputClear aria-label="Clear extra styling note">
                  <X aria-hidden="true" />
                </InputClear>
              </InputGroup>
            </div>
            <div className="recipe-secondary">
              <Button
                disabled={disabled || (!Object.keys(edits).length && !extraNote)}
                onClick={() => {
                  setEdits({});
                  setExtraNote("");
                }}
              >
                Reset
              </Button>
              <Button disabled={disabled} onClick={handleUndoAgent}>
                Undo AI changes
              </Button>
            </div>
          </div>
        </CollapsiblePanel>
      </Collapsible>
      <div className="recipe-actions">
        {!hasPhoto && <p role="status">Add a photo to apply your remix.</p>}
        <Button
          className="stylist-primary"
          disabled={applyDisabled}
          data-agent-confirm={CONFIRM_REMIX_COPY}
          aria-describedby={billingId}
          onClick={handleApplyRemix}
        >
          {submitting ? "Applying…" : "Apply remix · 1 render"}
        </Button>
        <p id={billingId}>fal.ai may charge for this render.</p>
      </div>
    </div>
  );
}
