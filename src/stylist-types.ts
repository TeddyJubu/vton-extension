import type { ReactNode } from "react";
import type { Item } from "./images";
import type { AccentPreset, StudioThemeConfig, ThemeMode } from "./theme";

export type StylistToolKind =
  | "FitCritique"
  | "OutfitCompare"
  | "StylingRecipe"
  | "SheetPieceExtractor"
  | "LookCompareStrip"
  | "PalettePreview";

export interface GenerationEntry {
  id: number;
  src: string;
  at: number;
  label?: string;
  source?: "tryon" | "pin" | "remix";
}

export interface CritiqueMetric {
  label: string;
  value: string;
  tone?: "good" | "neutral" | "warn";
}

export interface RemixOption {
  id: string;
  label: string;
  instruction: string;
  selected?: boolean;
}

export interface OutfitCompareOption {
  itemIndex: number;
  title: string;
  score: number;
  verdict: string;
  bestFor?: string;
}

export interface RecipeControl {
  id: string;
  label: string;
  kind: "toggle" | "choice";
  options?: string[];
  defaultValue?: string | boolean;
  instructionTemplate: string;
}

export interface ObservedDelta {
  label: string;
  key: string;
  value: unknown;
  previous: unknown;
  source: string;
  at: number;
}

export interface StylistLiveContext {
  model: string;
  result: string;
  visiblePhoto: string;
  items: Item[];
  selected: Item[];
  generations: GenerationEntry[];
  theme: StudioThemeConfig;
  outfitAccent?: string;
  hasKeys: { fal: boolean; muse: boolean };
  busy: boolean;
  recentChanges: ObservedDelta[];
}

export interface StylistActions {
  /** Apply a remix instruction to the active look (user must click confirmation-gated button). */
  applyRemixRender: (instruction: string, label?: string) => Promise<void>;
  /** Stage a selection of wardrobe items in the fixed studio with reversible Keep / Revert. */
  stageItemSelection: (itemIds: string[], note?: string) => Promise<void>;
  /** Select items and run a confirmed try-on render. */
  selectAndTryItems: (itemIds: string[]) => Promise<void>;
  /** Save isolated piece cutouts directly into IndexedDB and refresh the clothes rail. */
  saveExtractedItems: (sources: string[]) => Promise<void>;
  /** Restore a prior generated look onto the main stage. */
  restoreLook: (generationId: number) => void;
  /** Open the stage in split-curtain comparison mode for a look. */
  compareLook: (generationId: number) => void;
  /** Download a photo from the studio or a tool. */
  downloadImage: (src: string, filename?: string) => void;
  /** Live-apply a studio theme configuration. */
  applyTheme: (next: StudioThemeConfig) => void;
  /** Revert to a previously captured theme snapshot. */
  revertTheme: (previous: StudioThemeConfig) => void;
  /** Open Settings drawer (e.g. when API keys are missing). */
  openSettings: () => void;
  /** Close the Stylist GenUI overlay sheet. */
  closeSheet: () => void;
  /** Trigger another prompt inside the Stylist sheet. */
  runPrompt: (prompt: string) => void;
  /** Undo only AI-initiated UI-SDK control changes. */
  undoAgentChanges: () => Promise<void>;
}

export interface FitCritiqueProps {
  headline: string;
  summary: string;
  occasion?: string;
  metrics: CritiqueMetric[];
  remixOptions: RemixOption[];
  autoAnalyze?: boolean;
}

export interface OutfitCompareProps {
  heading: string;
  occasion: string;
  recommendation: string;
  winnerIndex: number;
  options: OutfitCompareOption[];
  autoAnalyze?: boolean;
}

export interface StylingRecipeProps {
  title: string;
  subtitle?: string;
  baseIntent: string;
  controls: RecipeControl[];
  initialPrompt?: string;
}

export interface SheetPieceExtractorProps {
  heading: string;
  itemIndex?: number;
  focusHint?: string;
}

export interface LookCompareStripProps {
  heading: string;
  note?: string;
  highlightLatest?: boolean;
}

export interface PalettePreviewProps {
  mode: ThemeMode;
  accent: AccentPreset;
  customHex?: string;
  label?: string;
  matchOutfit?: boolean;
  note?: string;
}

export interface StylistToolFrameProps {
  toolTitle: string;
  badge?: string;
  children: ReactNode;
  followUpChips?: string[];
}

export interface StylistRuntime {
  live: StylistLiveContext;
  actions: StylistActions;
  renderFrame: (props: StylistToolFrameProps) => ReactNode;
  renderFitCritique: (props: FitCritiqueProps) => ReactNode;
  renderOutfitCompare: (props: OutfitCompareProps) => ReactNode;
  renderStylingRecipe: (props: StylingRecipeProps) => ReactNode;
  renderSheetPieceExtractor: (props: SheetPieceExtractorProps) => ReactNode;
  renderLookCompareStrip: (props: LookCompareStripProps) => ReactNode;
  renderPalettePreview: (props: PalettePreviewProps) => ReactNode;
}
