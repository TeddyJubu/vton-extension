import { Toggle } from "@ui-sdk/react/toggle";
import {
  ArrowUpRight,
  Columns2,
  Download,
  ImagePlus,
  Palette,
  RotateCcw,
  Scissors,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { Accordion } from "../../src/components/arc/accordion/accordion";
import { Alert } from "../../src/components/arc/alert/alert";
import { Badge } from "../../src/components/arc/badge/badge";
import { ChipGroup } from "../../src/components/arc/chip-group/chip-group";
import { ColorPicker } from "../../src/components/arc/color-picker/color-picker";
import { ImageCompare } from "../../src/components/arc/image-compare/image-compare";
import { MetricCard } from "../../src/components/arc/metric-card/metric-card";
import { OnboardingChecklist } from "../../src/components/arc/onboarding-checklist/onboarding-checklist";
import { RadioCards } from "../../src/components/arc/radio-cards/radio-cards";
import { ThemeSwitch } from "../../src/components/arc/theme-switch/theme-switch";
import { Button } from "../../src/components/ui/button";
import { CardSwap } from "../../src/components/ui/card-swap";
import { clockTime, plural } from "../../src/format";
import type { Item } from "../../src/images";
import type {
  ChecklistStepSpec,
  ChoiceOptionSpec,
  MetricItemSpec,
  NoteItemSpec,
} from "../../src/library";
import { maxSceneItems } from "../../src/render";
import {
  CURATED_PALETTES,
  DEFAULT_THEME,
  normalizeHex,
  type AccentPreset,
  type StudioThemeConfig,
  type ThemeMode,
} from "../../src/theme";
import { ApiSettings } from "./ApiSettings";

export function AtelierBoardShell({
  title,
  subtitle,
  moduleCount,
  children,
}: {
  title: string;
  subtitle?: string;
  moduleCount: number;
  children: ReactNode;
}) {
  return (
    <div className="atelier-board">
      <div className="atelier-board__header">
        <div className="atelier-board__heading">
          <h2 className="atelier-board__title">{title}</h2>
          {subtitle && <p className="atelier-board__subtitle">{subtitle}</p>}
        </div>
        <Badge tone="neutral" size="sm" pill>
          {moduleCount} {moduleCount === 1 ? "module" : "modules"}
        </Badge>
      </div>
      <div className="atelier-board__stack">{children}</div>
    </div>
  );
}

export function StudioThemeBanner({
  mode,
  accent,
  customHex,
  label,
  matchOutfit,
  currentTheme,
  onApplyTheme,
}: {
  mode: ThemeMode;
  accent: AccentPreset;
  customHex?: string;
  label?: string;
  matchOutfit?: boolean;
  currentTheme: StudioThemeConfig;
  onApplyTheme: (theme: StudioThemeConfig) => void;
}) {
  // Apply declared OpenUI StudioTheme directives smoothly when they change.
  const normalizedHex = normalizeHex(customHex);
  useEffect(() => {
    const same =
      currentTheme.mode === mode &&
      currentTheme.accent === accent &&
      (currentTheme.customHex ?? "") === (normalizedHex ?? "") &&
      Boolean(currentTheme.matchOutfit) === Boolean(matchOutfit);
    if (!same) {
      onApplyTheme({
        mode,
        accent,
        customHex: normalizedHex,
        label: label ?? currentTheme.label,
        matchOutfit: Boolean(matchOutfit),
      });
    }
  }, [
    mode,
    accent,
    normalizedHex,
    label,
    matchOutfit,
    currentTheme.mode,
    currentTheme.accent,
    currentTheme.customHex,
    currentTheme.matchOutfit,
    currentTheme.label,
    onApplyTheme,
  ]);

  return (
    <section className="atelier-module theme-pill-bar" aria-label="Active studio palette">
      <div className="theme-pill-bar__info">
        <span
          className="theme-pill-bar__dot"
          style={normalizedHex ? { background: normalizedHex } : undefined}
          aria-hidden="true"
        />
        <div>
          <strong>{label ?? `${accent} · ${mode}`}</strong>
          <small>
            {matchOutfit
              ? "Tinted from your outfit"
              : normalizedHex
                ? `${mode} · ${normalizedHex.toUpperCase()}`
                : `${mode} · ${accent} accent`}
          </small>
        </div>
      </div>
      <div className="theme-pill-bar__actions">
        <ThemeSwitch
          theme={currentTheme.mode}
          iconOnly
          label={`Switch to ${currentTheme.mode === "dark" ? "light" : "dark"} mode`}
          onThemeChange={(next) =>
            onApplyTheme({ ...currentTheme, mode: next })
          }
        />
        <Button
          className="ghost-icon-btn"
          aria-label="Reset studio colors"
          title="Reset studio colors"
          onClick={() => onApplyTheme(DEFAULT_THEME)}
        >
          <RotateCcw aria-hidden="true" />
        </Button>
      </div>
    </section>
  );
}

export function ThemeStudioModule({
  heading = "Paint your studio",
  showPicker = true,
  theme,
  hasOutfitAccent,
  onApplyTheme,
}: {
  heading?: string;
  showPicker?: boolean;
  theme: StudioThemeConfig;
  hasOutfitAccent: boolean;
  onApplyTheme: (next: StudioThemeConfig) => void;
}) {
  const activePresetId =
    CURATED_PALETTES.find(
      (p) =>
        p.mode === theme.mode &&
        p.accent === theme.accent &&
        (p.customHex ?? "") === (theme.customHex ?? ""),
    )?.id ?? (theme.matchOutfit ? "match-outfit" : "");

  const chipOptions = [
    ...CURATED_PALETTES.map((p) => ({ value: p.id, label: p.label })),
    ...(hasOutfitAccent
      ? [{ value: "match-outfit", label: "Match outfit" }]
      : []),
  ];

  const pickerValue =
    theme.customHex ??
    CURATED_PALETTES.find((p) => p.id === activePresetId)?.swatch ??
    "#1769e0";

  return (
    <section className="atelier-module theme-studio" aria-label={heading}>
      <div className="atelier-module__head">
        <div className="atelier-module__title-row">
          <Palette className="module-icon" aria-hidden="true" />
          <h3>{heading}</h3>
        </div>
        <ThemeSwitch
          theme={theme.mode}
          label={`Switch to ${theme.mode === "dark" ? "light" : "dark"} mode`}
          onThemeChange={(next) => onApplyTheme({ ...theme, mode: next })}
        />
      </div>

      <ChipGroup
        label="Studio palettes"
        options={chipOptions}
        value={activePresetId ? [activePresetId] : []}
        multiple={false}
        maxVisible={8}
        onValueChange={(values) => {
          const picked = values[0];
          if (!picked) {
            onApplyTheme(DEFAULT_THEME);
            return;
          }
          if (picked === "match-outfit") {
            onApplyTheme({
              ...theme,
              matchOutfit: true,
              customHex: undefined,
              label: "Outfit Adaptive",
            });
            return;
          }
          const preset = CURATED_PALETTES.find((p) => p.id === picked);
          if (preset) {
            onApplyTheme({
              mode: preset.mode,
              accent: preset.accent,
              customHex: preset.customHex,
              label: preset.label,
              matchOutfit: false,
            });
          }
        }}
      />

      {showPicker && (
        <div className="theme-studio__picker">
          <ColorPicker
            label="Custom accent"
            value={pickerValue}
            background={theme.mode === "dark" ? "#131519" : "#ffffff"}
            defaultSwatches={[
              { id: "rose", color: "#ed4e9d" },
              { id: "violet", color: "#7747ff" },
              { id: "terracotta", color: "#d96b43" },
              { id: "sage", color: "#0db879" },
              { id: "gold", color: "#d4a017" },
              { id: "cobalt", color: "#0562ef" },
            ]}
            onValueChange={(hex) => {
              const clean = normalizeHex(hex.slice(0, 7));
              if (!clean) return;
              onApplyTheme({
                ...theme,
                customHex: clean,
                matchOutfit: false,
                label: `Custom ${clean.toUpperCase()}`,
              });
            }}
          />
        </div>
      )}
    </section>
  );
}

export function TryOnComposerModule({
  heading = "Try-on staging",
  note,
  selected,
  busy,
  hasModel,
  packetCount,
  charge,
  onDeselect,
  onCancel,
  onRender,
  onOpenPacket,
  onUploadModel,
}: {
  heading?: string;
  note?: string;
  selected: Item[];
  busy: boolean;
  hasModel: boolean;
  packetCount: number;
  charge: string;
  onDeselect: (id: string) => void;
  onCancel: () => void;
  onRender: () => void;
  onOpenPacket: () => void;
  onUploadModel: () => void;
}) {
  if (!selected.length) {
    return (
      <section className="atelier-module tryon-empty" aria-label={heading}>
        <div className="atelier-module__head">
          <h3>{heading}</h3>
          <Badge tone="neutral" size="sm" pill>
            0 / {maxSceneItems}
          </Badge>
        </div>
        <p className="module-copy">
          {note ??
            (!hasModel
              ? "Add your full-body model photo first, then pick garments from your packet to render."
              : packetCount > 0
                ? "Click or drag up to 9 items from your Wardrobe Packet to stage a virtual try-on."
                : "Add a dress or accessory to My packet, then click it to stage a try-on.")}
        </p>
        <div className="module-actions">
          {!hasModel ? (
            <Button className="primary" onClick={onUploadModel}>
              <ImagePlus aria-hidden="true" /> Upload model photo
            </Button>
          ) : (
            <Button onClick={onOpenPacket}>
              <Sparkles aria-hidden="true" />{" "}
              {packetCount > 0 ? "Choose from packet" : "Open wardrobe packet"}
            </Button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="atelier-module scene-selection" aria-label={heading}>
      <div className="row">
        <strong aria-live="polite">
          {selected.length} of {maxSceneItems} items
        </strong>
        <Button onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
      <div className="scene-items">
        {selected.map((item, index) => (
          <button
            key={item.id}
            type="button"
            aria-label={`Remove selection ${index + 1}`}
            onClick={() => onDeselect(item.id)}
          >
            <img src={item.src} alt="Selected item" draggable={false} />
            <X aria-hidden="true" />
          </button>
        ))}
      </div>
      <p>{charge}</p>
      <Button
        className="primary"
        disabled={busy}
        data-agent-confirm={charge}
        onClick={onRender}
      >
        <Sparkles aria-hidden="true" /> Render scene
      </Button>
    </section>
  );
}

export function BeforeAfterModule({
  heading = "Before & After",
  orientation = "horizontal",
  model,
  result,
  preview,
  compared,
  onPreviewChange,
  onUndoAgent,
  onDownload,
}: {
  heading?: string;
  orientation?: "horizontal" | "vertical";
  model: string;
  result: string;
  preview: boolean;
  compared: boolean;
  onPreviewChange: (next: boolean) => void;
  onUndoAgent: () => void;
  onDownload: () => void;
}) {
  if (!result || !model) {
    return (
      <section className="atelier-module compare-empty" aria-label={heading}>
        <div className="atelier-module__head">
          <h3>{heading}</h3>
          <Badge tone="info" size="sm" pill>
            Ready
          </Badge>
        </div>
        <p className="module-copy">
          Once you render a try-on or pin edit, drag the spring divider here to
          compare before &amp; after, undo AI changes, or download your look.
        </p>
      </section>
    );
  }

  return (
    <section className="atelier-module compare-module" aria-label={heading}>
      <div className="atelier-module__head">
        <h3>{heading}</h3>
        <Badge tone="success" size="sm" dot pill>
          Rendered
        </Badge>
      </div>
      <div className="compare-module__frame">
        <ImageCompare
          before={<img src={model} alt="Original model" draggable={false} />}
          after={<img src={result} alt="Try-on result" draggable={false} />}
          orientation={orientation}
          labels={["Original", "Try-On"]}
          label="Before and after try-on comparison"
          aspectRatio="4 / 5"
        />
      </div>
      <div id="compare" className="row compare-module__controls">
        <Toggle
          aria-label="Show edit"
          pressed={preview}
          onPressedChange={onPreviewChange}
        >
          <Columns2 aria-hidden="true" />{" "}
          {preview ? "View original" : "View edit"}
        </Toggle>
        {preview && !compared && (
          <Button onClick={onUndoAgent}>
            <Undo2 aria-hidden="true" /> Undo edit
          </Button>
        )}
        <a
          href={result}
          download="vton-edit"
          aria-label="Download edit"
          title="Download edit"
          onClick={onDownload}
        >
          <Download />
        </a>
      </div>
    </section>
  );
}

export function OutfitExtractorModule({
  heading = "Extract outfit pieces",
  items,
  busy,
  onInspect,
  onAddItem,
}: {
  heading?: string;
  items: Item[];
  busy: boolean;
  onInspect: (item: Item) => void;
  onAddItem: () => void;
}) {
  return (
    <section className="atelier-module extractor-module" aria-label={heading}>
      <div className="atelier-module__head">
        <div className="atelier-module__title-row">
          <Scissors className="module-icon" aria-hidden="true" />
          <h3>{heading}</h3>
        </div>
        <Button onClick={onAddItem} disabled={busy}>
          <ImagePlus aria-hidden="true" /> Add photo
        </Button>
      </div>
      {items.length ? (
        <>
          <p className="module-copy">
            Select any saved photo to inventory every visible garment and
            isolate separate clean product images.
          </p>
          <div className="extractor-grid">
            {items.slice(0, 6).map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className="extractor-thumb"
                disabled={busy}
                aria-label={`Inspect packet item ${idx + 1}`}
                onClick={() => onInspect(item)}
              >
                <img src={item.src} alt="" draggable={false} />
                <span>Inspect</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <p className="module-copy">
          Upload an outfit look or right-click any lookbook image on the web to
          extract individual dresses, bags, and shoes.
        </p>
      )}
    </section>
  );
}

export function RecentEditsModule({
  heading = "Recent edits",
  themeMode = "light",
  generations,
  maxGenerations,
  onRestore,
}: {
  heading?: string;
  themeMode?: ThemeMode;
  generations: Array<{ id: number; src: string; at: number }>;
  maxGenerations: number;
  onRestore: (index: number) => void;
}) {
  return (
    <section className="atelier-module generation-history" aria-label={heading}>
      <div className="atelier-module__head">
        <h3>{heading}</h3>
        <Badge tone="neutral" size="sm" pill>
          {plural(generations.length, "look")}
        </Badge>
      </div>
      {generations.length ? (
        <>
          <small>Latest {maxGenerations} kept · this session only</small>
          <CardSwap
            ariaLabel={heading}
            theme={themeMode}
            width={176}
            height={228}
            cardDistance={26}
            verticalDistance={34}
            depth={70}
            visibleCards={3}
            delay={5000}
            autoplay={generations.length > 1}
            items={generations.map((generation, index) => ({
              title: `Edit ${index + 1} · ${clockTime(generation.at)}`,
              image: generation.src,
            }))}
            onCardClick={onRestore}
          />
        </>
      ) : (
        <p className="module-copy">
          Your rendered looks from this session will stack here as an
          interactive 3D deck so you can jump back anytime.
        </p>
      )}
    </section>
  );
}

export function GuidanceNoteModule({
  tone,
  title,
  body,
}: {
  tone: "info" | "success" | "warning" | "danger";
  title: string;
  body: string;
}) {
  return (
    <div className="atelier-module atelier-module--bare">
      <Alert tone={tone} title={title}>
        {body}
      </Alert>
    </div>
  );
}

export function SetupChecklistModule({
  title,
  steps,
  completedIds,
  onPrompt,
  onUploadModel,
}: {
  title: string;
  steps: ChecklistStepSpec[];
  completedIds: string[];
  onPrompt: (prompt: string) => void;
  onUploadModel: () => void;
}) {
  return (
    <div className="atelier-module atelier-module--bare">
      <OnboardingChecklist
        key={completedIds.join(",")}
        title={title}
        doneTitle="Your fitting room is ready"
        defaultCompleted={completedIds}
        steps={steps.map((step) => ({
          id: step.id,
          title: step.title,
          description: step.description,
          actionLabel: step.actionLabel,
          onAction: () => {
            if (step.id === "model") {
              onUploadModel();
            } else if (step.prompt) {
              onPrompt(step.prompt);
            }
          },
        }))}
      />
    </div>
  );
}

export function StyleMetricsModule({ items }: { items: MetricItemSpec[] }) {
  return (
    <section className="atelier-metrics-grid" aria-label="Session metrics">
      {items.map((item, idx) => (
        <MetricCard
          key={`${item.label}-${idx}`}
          label={item.label}
          value={item.value}
          suffix={item.suffix}
          context={item.context}
          change={item.change}
        />
      ))}
    </section>
  );
}

export function QuickPromptsModule({
  heading = "Suggested next steps",
  suggestions,
  onSelect,
}: {
  heading?: string;
  suggestions: string[];
  onSelect: (prompt: string) => void;
}) {
  if (!suggestions.length) return null;
  return (
    <section className="quick-prompts" aria-label={heading}>
      <span className="quick-prompts__label">{heading}</span>
      <div className="quick-prompts__list">
        {suggestions.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            className="suggestion-row"
            onClick={() => onSelect(suggestion)}
          >
            <span>{suggestion}</span>
            <ArrowUpRight aria-hidden="true" />
          </button>
        ))}
      </div>
    </section>
  );
}

export function ChoiceCardsModule({
  heading,
  options,
  onSelect,
}: {
  heading: string;
  options: ChoiceOptionSpec[];
  onSelect: (option: ChoiceOptionSpec) => void;
}) {
  return (
    <section className="atelier-module choice-module" aria-label={heading}>
      <div className="atelier-module__head">
        <h3>{heading}</h3>
      </div>
      <RadioCards
        layout="list"
        options={options.map((opt) => ({
          value: opt.value,
          label: opt.label,
          description: opt.description,
        }))}
        onValueChange={(value) => {
          const picked = options.find((opt) => opt.value === value);
          if (picked) onSelect(picked);
        }}
      />
    </section>
  );
}

export function StylingNotesModule({ items }: { items: NoteItemSpec[] }) {
  return (
    <section className="atelier-module notes-module" aria-label="Styling notes">
      <Accordion
        items={items.map((item) => ({
          title: item.title,
          content: item.content,
        }))}
        defaultOpen={0}
      />
    </section>
  );
}

export function ApiKeysModule({
  heading,
  disabled,
}: {
  heading?: string;
  disabled: boolean;
}) {
  return (
    <div className="atelier-module atelier-module--bare" aria-label={heading}>
      <ApiSettings disabled={disabled} />
    </div>
  );
}
