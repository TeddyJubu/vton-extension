import { Toggle, ToggleGroup, ToggleIcon } from "@ui-sdk/react/toggle";
import { Check, Moon, Sun, Undo2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { Button } from "../../../src/components/ui/button";
import type {
  PalettePreviewProps,
  StylistActions,
  StylistLiveContext,
} from "../../../src/stylist-types";
import {
  ACCENT_PRESETS,
  CURATED_PALETTES,
  DEFAULT_THEME,
  normalizeHex,
  type AccentPreset,
  type StudioThemeConfig,
  type ThemeMode,
} from "../../../src/theme";
import "./PalettePreviewTool.css";

const ACCENT_SWATCHES: Record<ThemeMode, Record<AccentPreset, string>> = {
  light: {
    neutral: "#35373c",
    violet: "#7747ff",
    blue: "#0562ef",
    green: "#0db879",
    amber: "#f3ad20",
    orange: "#f48120",
    coral: "#f15f55",
    rose: "#ed4e9d",
  },
  dark: {
    neutral: "#c4c7ce",
    violet: "#a78bff",
    blue: "#6ba3ff",
    green: "#53dca6",
    amber: "#ffcb62",
    orange: "#ffad5e",
    coral: "#ff9386",
    rose: "#ff8bc5",
  },
};

const MATCH_OUTFIT_VALUE = "match-outfit";

function capitalize(value: string): string {
  return value ? value[0]!.toUpperCase() + value.slice(1) : "";
}

function cssColorToHex(color?: string): string | undefined {
  if (!color) return undefined;
  const direct = normalizeHex(color);
  if (direct) return direct;
  const match = color
    .trim()
    .match(/^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i);
  if (!match) return undefined;
  const hex = [match[1]!, match[2]!, match[3]!]
    .map((channel) =>
      Math.max(0, Math.min(255, Number(channel)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
  return `#${hex}`;
}

function isSameTheme(a: StudioThemeConfig, b: StudioThemeConfig): boolean {
  return (
    a.mode === b.mode &&
    a.accent === b.accent &&
    (normalizeHex(a.customHex) ?? "") === (normalizeHex(b.customHex) ?? "") &&
    Boolean(a.matchOutfit) === Boolean(b.matchOutfit) &&
    (a.label ?? "").trim() === (b.label ?? "").trim()
  );
}

function fallbackLabel(accent: AccentPreset, mode: ThemeMode): string {
  const matched = CURATED_PALETTES.find(
    (palette) =>
      palette.mode === mode && palette.accent === accent && !palette.customHex,
  );
  if (matched) return matched.label;
  return mode === "dark"
    ? `${capitalize(accent)} Dark`
    : `${capitalize(accent)} Studio`;
}

export function PalettePreviewTool({
  props,
  live,
  actions,
}: {
  props: PalettePreviewProps;
  live: StylistLiveContext;
  actions: StylistActions;
}) {
  // Capture the user's pre-preview theme ONCE on mount so Revert always snaps back cleanly.
  const previousThemeRef = useRef<StudioThemeConfig>({ ...live.theme });
  const [snapshotTheme, setSnapshotTheme] = useState<StudioThemeConfig>(() => ({
    ...live.theme,
  }));
  const liveThemeRef = useRef<StudioThemeConfig>(live.theme);
  const actionsRef = useRef<StylistActions>(actions);

  useEffect(() => {
    liveThemeRef.current = live.theme;
    actionsRef.current = actions;
  });

  // Track the last streamed props payload applied so user clicks are never overwritten
  // and repeated renders with identical props never loop.
  const lastAppliedPropsKeyRef = useRef<string | null>(null);

  const normalizedPropMode: ThemeMode | undefined =
    props.mode === "dark" || props.mode === "light" ? props.mode : undefined;
  const normalizedPropAccent: AccentPreset | undefined =
    ACCENT_PRESETS.includes(props.accent) ? props.accent : undefined;
  const normalizedPropHex = normalizeHex(props.customHex);
  const normalizedPropMatchOutfit = Boolean(props.matchOutfit);
  const normalizedPropLabel =
    typeof props.label === "string" && props.label.trim()
      ? props.label.trim()
      : undefined;

  const hasDirective =
    normalizedPropMode !== undefined ||
    normalizedPropAccent !== undefined ||
    normalizedPropHex !== undefined ||
    props.matchOutfit !== undefined;

  const propsKey = hasDirective
    ? [
        normalizedPropMode ?? "",
        normalizedPropAccent ?? "",
        normalizedPropMatchOutfit ? "" : (normalizedPropHex ?? ""),
        normalizedPropLabel ?? "",
        normalizedPropMatchOutfit ? "1" : "0",
      ].join("|")
    : null;

  useEffect(() => {
    if (!propsKey) return;
    if (lastAppliedPropsKeyRef.current === propsKey) return;
    lastAppliedPropsKeyRef.current = propsKey;

    const current = liveThemeRef.current;
    const nextMode = normalizedPropMode ?? current.mode;
    const nextAccent = normalizedPropAccent ?? current.accent;
    const nextHex = normalizedPropMatchOutfit ? undefined : normalizedPropHex;
    const nextTheme: StudioThemeConfig = {
      mode: nextMode,
      accent: nextAccent,
      customHex: nextHex,
      label:
        normalizedPropLabel ??
        (normalizedPropMatchOutfit
          ? "Outfit Adaptive"
          : nextHex
            ? `Custom ${nextHex.toUpperCase()}`
            : fallbackLabel(nextAccent, nextMode)),
      matchOutfit: normalizedPropMatchOutfit,
    };

    if (!isSameTheme(current, nextTheme)) {
      actionsRef.current.applyTheme(nextTheme);
    }
  }, [
    propsKey,
    normalizedPropMode,
    normalizedPropAccent,
    normalizedPropHex,
    normalizedPropLabel,
    normalizedPropMatchOutfit,
  ]);

  const activeCustomHex = normalizeHex(live.theme.customHex);
  const isDark = live.theme.mode === "dark";
  const isMatchingOutfit = Boolean(live.theme.matchOutfit && live.outfitAccent);

  const activeSwatchColor = isMatchingOutfit
    ? live.outfitAccent!
    : (activeCustomHex ?? ACCENT_SWATCHES[live.theme.mode][live.theme.accent]);

  const pickerHex =
    activeCustomHex ??
    (isMatchingOutfit ? cssColorToHex(live.outfitAccent) : undefined) ??
    ACCENT_SWATCHES[live.theme.mode][live.theme.accent];

  const hexInputId = useId();
  const isHexFocusedRef = useRef(false);
  const [hexDraft, setHexDraft] = useState(pickerHex);
  const [hexInvalid, setHexInvalid] = useState(false);

  useEffect(() => {
    if (!isHexFocusedRef.current) {
      setHexDraft(pickerHex);
      setHexInvalid(false);
    }
  }, [pickerHex]);

  const activePreset = CURATED_PALETTES.find(
    (palette) =>
      !live.theme.matchOutfit &&
      palette.mode === live.theme.mode &&
      palette.accent === live.theme.accent &&
      (normalizeHex(palette.customHex) ?? "") === (activeCustomHex ?? ""),
  );

  const activeChipValue = isMatchingOutfit
    ? MATCH_OUTFIT_VALUE
    : activePreset?.id;

  const isPreviewModified = !isSameTheme(live.theme, snapshotTheme);

  const paletteTitle =
    live.theme.label?.trim() ||
    (isMatchingOutfit
      ? "Outfit Adaptive"
      : activeCustomHex
        ? `Custom ${activeCustomHex.toUpperCase()}`
        : fallbackLabel(live.theme.accent, live.theme.mode));

  const modeLabel = isDark ? "Dark" : "Light";
  const modeSummary = isMatchingOutfit
    ? `${modeLabel} · Matched to dress`
    : activeCustomHex
      ? `${modeLabel} · ${activeCustomHex.toUpperCase()}`
      : `${modeLabel} · ${capitalize(live.theme.accent)}`;

  const applyCustomHex = (cleanHex: string) => {
    const next: StudioThemeConfig = {
      ...live.theme,
      customHex: cleanHex,
      matchOutfit: false,
      label: `Custom ${cleanHex.toUpperCase()}`,
    };
    if (!isSameTheme(live.theme, next)) {
      actions.applyTheme(next);
    }
  };

  const handleModeToggle = (nextDark: boolean) => {
    const nextMode: ThemeMode = nextDark ? "dark" : "light";
    if (live.theme.mode === nextMode) return;
    actions.applyTheme({
      ...live.theme,
      mode: nextMode,
    });
  };

  const handlePaletteGroupChange = (values: string[]) => {
    const picked = values[0];
    if (!picked) return;

    if (picked === MATCH_OUTFIT_VALUE) {
      actions.applyTheme({
        ...live.theme,
        matchOutfit: true,
        customHex: undefined,
        label: "Outfit Adaptive",
      });
      return;
    }

    const preset = CURATED_PALETTES.find((palette) => palette.id === picked);
    if (!preset) return;
    actions.applyTheme({
      mode: preset.mode,
      accent: preset.accent,
      customHex: preset.customHex,
      label: preset.label,
      matchOutfit: false,
    });
  };

  const handleNativeColorChange = (e: ChangeEvent<HTMLInputElement>) => {
    const clean = normalizeHex(e.target.value);
    if (!clean) return;
    setHexDraft(clean);
    setHexInvalid(false);
    applyCustomHex(clean);
  };

  const handleHexInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setHexDraft(raw);

    const trimmed = raw.trim();
    if (!trimmed) {
      setHexInvalid(false);
      return;
    }

    const candidate = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
    const clean = normalizeHex(candidate);
    if (clean) {
      setHexInvalid(false);
      applyCustomHex(clean);
      return;
    }

    const digits = trimmed.replace(/^#/, "");
    const hasInvalidChars = /[^0-9a-f]/i.test(digits);
    setHexInvalid(hasInvalidChars || digits.length >= 6);
  };

  const handleHexBlur = () => {
    isHexFocusedRef.current = false;
    const trimmed = hexDraft.trim();
    const candidate = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
    const clean = normalizeHex(candidate);
    if (clean) {
      setHexDraft(clean);
      setHexInvalid(false);
      applyCustomHex(clean);
    } else {
      setHexDraft(pickerHex);
      setHexInvalid(false);
    }
  };

  const handleKeepPalette = () => {
    const kept = { ...live.theme };
    previousThemeRef.current = kept;
    setSnapshotTheme(kept);
    actions.closeSheet();
  };

  const handleRevert = () => {
    actions.revertTheme({ ...previousThemeRef.current });
  };

  const handleResetDefault = () => {
    actions.applyTheme({ ...DEFAULT_THEME });
  };

  return (
    <section className="palette-tool" aria-label="Live palette preview">
      <header className="palette-tool__header">
        <div className="palette-tool__identity">
          <span
            className="palette-tool__dot"
            style={{ background: activeSwatchColor }}
            aria-hidden="true"
          />
          <div className="palette-tool__meta">
            <strong className="palette-tool__title">{paletteTitle}</strong>
            <span className="palette-tool__summary">{modeSummary}</span>
          </div>
        </div>

        <Toggle
          className="palette-tool__mode-toggle"
          aria-label="Dark mode"
          pressed={isDark}
          onPressedChange={handleModeToggle}
        >
          <ToggleIcon className="palette-tool__mode-icon">
            {isDark ? <Moon size={13} /> : <Sun size={13} />}
          </ToggleIcon>
          <span>{modeLabel}</span>
        </Toggle>
      </header>

      {props.note?.trim() && (
        <p className="palette-tool__note">{props.note.trim()}</p>
      )}

      <div className="palette-tool__section">
        <div className="palette-tool__section-head">
          <span className="palette-tool__section-label">Curated palettes</span>
          <span
            className="palette-tool__status"
            data-modified={isPreviewModified ? "true" : "false"}
          >
            {isPreviewModified ? "Live preview" : "Saved"}
          </span>
        </div>

        <ToggleGroup
          className="palette-tool__swatches"
          aria-label="Curated studio palettes"
          value={activeChipValue ? [activeChipValue] : []}
          deselectable={false}
          onValueChange={handlePaletteGroupChange}
        >
          {live.outfitAccent && (
            <Toggle
              key={MATCH_OUTFIT_VALUE}
              value={MATCH_OUTFIT_VALUE}
              className="palette-tool__chip palette-tool__chip--outfit"
            >
              <span
                className="palette-tool__chip-dot palette-tool__chip-dot--outfit"
                style={{ background: live.outfitAccent }}
                aria-hidden="true"
              />
              <span className="palette-tool__chip-label">Match my dress</span>
              <span className="palette-tool__chip-tag" aria-hidden="true">
                Outfit tint
              </span>
            </Toggle>
          )}

          {CURATED_PALETTES.map((palette) => (
            <Toggle
              key={palette.id}
              value={palette.id}
              className="palette-tool__chip"
              data-palette-mode={palette.mode}
            >
              <span
                className="palette-tool__chip-dot"
                style={{ background: palette.swatch }}
                aria-hidden="true"
              />
              <span className="palette-tool__chip-label">{palette.label}</span>
            </Toggle>
          ))}
        </ToggleGroup>
      </div>

      <div className="palette-tool__custom-wrap">
        <div className="palette-tool__custom">
          <label htmlFor={hexInputId} className="palette-tool__custom-label">
            Custom hex
          </label>
          <div className="palette-tool__custom-controls">
            <label
              className="palette-tool__color-well"
              title="Pick custom accent color"
            >
              <input
                type="color"
                className="palette-tool__color-native"
                value={pickerHex}
                onChange={handleNativeColorChange}
                aria-label="Pick custom accent color"
              />
              <span
                className="palette-tool__color-preview"
                style={{ background: pickerHex }}
                aria-hidden="true"
              />
            </label>

            <input
              id={hexInputId}
              type="text"
              inputMode="text"
              spellCheck={false}
              autoComplete="off"
              maxLength={7}
              className="palette-tool__hex-input"
              aria-label="Custom accent hex"
              aria-invalid={hexInvalid || undefined}
              placeholder="#d96b43"
              value={hexDraft}
              onFocus={() => {
                isHexFocusedRef.current = true;
              }}
              onBlur={handleHexBlur}
              onChange={handleHexInputChange}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
            />
          </div>
        </div>

        {hexInvalid && (
          <p className="palette-tool__hex-error" role="status">
            Enter a 3- or 6-digit hex color, e.g. #d96b43
          </p>
        )}
      </div>

      <footer className="palette-tool__footer">
        <div className="palette-tool__actions">
          <Button
            className="palette-tool__btn palette-tool__btn--primary"
            onClick={handleKeepPalette}
          >
            <Check size={14} aria-hidden="true" />
            <span>Keep palette</span>
          </Button>

          <Button
            className="palette-tool__btn palette-tool__btn--secondary"
            onClick={handleRevert}
          >
            <Undo2 size={14} aria-hidden="true" />
            <span>Revert</span>
          </Button>

          <Button
            className="palette-tool__reset"
            title="Reset to default Atelier Studio theme"
            onClick={handleResetDefault}
          >
            Default
          </Button>
        </div>
      </footer>
    </section>
  );
}
