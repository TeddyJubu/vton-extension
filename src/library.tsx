import {
  createLibrary,
  defineAction,
  defineComponent,
} from "@openuidev/react-lang";
import { createContext, Fragment, useContext, type ReactNode } from "react";
import { z } from "zod/v4";
import type {
  StylistActions,
  StylistLiveContext,
  StylistRuntime,
} from "./stylist-types";
import { DEFAULT_THEME } from "./theme";

// ---------------------------------------------------------------------------
// Contexts
// ---------------------------------------------------------------------------

const emptyLive: StylistLiveContext = {
  model: "",
  result: "",
  visiblePhoto: "",
  items: [],
  selected: [],
  generations: [],
  theme: DEFAULT_THEME,
  hasKeys: { fal: false, muse: false },
  busy: false,
  recentChanges: [],
};

const noopAsync = async () => {};
const noop = () => {};

const emptyActions: StylistActions = {
  applyRemixRender: noopAsync,
  stageItemSelection: noopAsync,
  selectAndTryItems: noopAsync,
  saveExtractedItems: noopAsync,
  restoreLook: noop,
  compareLook: noop,
  downloadImage: noop,
  applyTheme: noop,
  revertTheme: noop,
  openSettings: noop,
  closeSheet: noop,
  runPrompt: noop,
  undoAgentChanges: noopAsync,
};

const emptyRuntime: StylistRuntime = {
  live: emptyLive,
  actions: emptyActions,
  renderFrame: ({ children }) => <>{children}</>,
  renderFitCritique: () => null,
  renderOutfitCompare: () => null,
  renderStylingRecipe: () => null,
  renderSheetPieceExtractor: () => null,
  renderLookCompareStrip: () => null,
  renderPalettePreview: () => null,
};

export const StylistRuntimeContext =
  createContext<StylistRuntime>(emptyRuntime);

// Kept intact for Inspector.tsx and render placement status.
export const InventorySlots = createContext<{
  renderPiece: (index: number) => ReactNode;
}>({ renderPiece: () => null });

// ---------------------------------------------------------------------------
// Custom OpenUI Actions
// ---------------------------------------------------------------------------

export const sendPromptAction = defineAction({
  name: "SendPrompt",
  description:
    "Runs a follow-up styling question or summons another ephemeral Stylist micro-tool.",
  params: z.object({
    prompt: z.string(),
  }),
});

export const applyThemeAction = defineAction({
  name: "ApplyTheme",
  description: "Live-previews a studio light/dark mode and accent color.",
  params: z.object({
    mode: z.enum(["light", "dark"]),
    accent: z.enum([
      "neutral",
      "violet",
      "blue",
      "green",
      "amber",
      "orange",
      "coral",
      "rose",
    ]),
    customHex: z.string().optional(),
    label: z.string().optional(),
  }),
});

export const stageLookAction = defineAction({
  name: "StageLook",
  description:
    "Stages specific saved clothing items in the fixed studio rail (reversible preview, never auto-renders).",
  params: z.object({
    itemIndices: z.array(z.number().int().min(0)),
    note: z.string().optional(),
  }),
});

// ---------------------------------------------------------------------------
// The 6 Sharp Ephemeral GenUI Tools (rendered inside the Stylist Sheet)
// ---------------------------------------------------------------------------

const FitCritique = defineComponent({
  name: "FitCritique",
  description:
    "Occasion & fit critique of the user's current try-on look with 3 concise metrics, tailored styling notes, and one-tap remix chips.",
  props: z.object({
    headline: z.string(),
    summary: z.string(),
    metrics: z.array(
      z.object({
        label: z.string(),
        value: z.string(),
        tone: z.enum(["good", "neutral", "warn"]).optional(),
      }),
    ),
    remixOptions: z.array(
      z.object({
        id: z.string(),
        label: z.string(),
        instruction: z.string(),
        selected: z.boolean().optional(),
      }),
    ),
    occasion: z.string().optional(),
    autoAnalyze: z.boolean().optional(),
  }),
  component: ({ props }) =>
    useContext(StylistRuntimeContext).renderFitCritique(props),
});

const OutfitCompare = defineComponent({
  name: "OutfitCompare",
  description:
    "Side-by-side comparison matrix ranking the user's saved packet clothes for a specific occasion or vibe, with Try winner and Stage winner actions.",
  props: z.object({
    heading: z.string(),
    occasion: z.string(),
    recommendation: z.string(),
    winnerIndex: z.number().int().min(0),
    options: z.array(
      z.object({
        itemIndex: z.number().int().min(0),
        title: z.string(),
        score: z.number().min(0).max(100),
        verdict: z.string(),
        bestFor: z.string().optional(),
      }),
    ),
    autoAnalyze: z.boolean().optional(),
  }),
  component: ({ props }) =>
    useContext(StylistRuntimeContext).renderOutfitCompare(props),
});

const StylingRecipe = defineComponent({
  name: "StylingRecipe",
  description:
    "Interactive remix builder with live toggles and style choices so the user tunes accessories, hemline, or vibe before confirming 1 render.",
  props: z.object({
    title: z.string(),
    baseIntent: z.string(),
    controls: z.array(
      z.object({
        id: z.string(),
        label: z.string(),
        kind: z.enum(["toggle", "choice"]),
        options: z.array(z.string()).optional(),
        defaultValue: z.union([z.string(), z.boolean()]).optional(),
        instructionTemplate: z.string(),
      }),
    ),
    subtitle: z.string().optional(),
    initialPrompt: z.string().optional(),
  }),
  component: ({ props }) =>
    useContext(StylistRuntimeContext).renderStylingRecipe(props),
});

const SheetPieceExtractor = defineComponent({
  name: "SheetPieceExtractor",
  description:
    "In-sheet outfit piece extractor that scans a saved photo, lists detected garments, isolates selected cutouts, and saves them to the Clothes rail.",
  props: z.object({
    heading: z.string(),
    itemIndex: z.number().int().min(0).optional(),
    focusHint: z.string().optional(),
  }),
  component: ({ props }) =>
    useContext(StylistRuntimeContext).renderSheetPieceExtractor(props),
});

const LookCompareStrip = defineComponent({
  name: "LookCompareStrip",
  description:
    "Session look history strip letting the user compare any two generated try-on looks with a split curtain, restore one to the stage, or download.",
  props: z.object({
    heading: z.string(),
    note: z.string().optional(),
    highlightLatest: z.boolean().optional(),
  }),
  component: ({ props }) =>
    useContext(StylistRuntimeContext).renderLookCompareStrip(props),
});

const PalettePreview = defineComponent({
  name: "PalettePreview",
  description:
    "Live studio color & theme previewer supporting light/dark mode, curated accents, custom hex colors, or matching the outfit color, with one-click Revert.",
  props: z.object({
    mode: z.enum(["light", "dark"]),
    accent: z.enum([
      "neutral",
      "violet",
      "blue",
      "green",
      "amber",
      "orange",
      "coral",
      "rose",
    ]),
    customHex: z.string().optional(),
    label: z.string().optional(),
    matchOutfit: z.boolean().optional(),
    note: z.string().optional(),
  }),
  component: ({ props }) =>
    useContext(StylistRuntimeContext).renderPalettePreview(props),
});

const EphemeralToolRef = z.union([
  FitCritique.ref,
  OutfitCompare.ref,
  StylingRecipe.ref,
  SheetPieceExtractor.ref,
  LookCompareStrip.ref,
  PalettePreview.ref,
]);

const StylistToolFrame = defineComponent({
  name: "StylistToolFrame",
  description:
    "Root ephemeral container inside the Stylist bottom sheet. Holds exactly one focused interactive micro-tool plus optional follow-up chips.",
  props: z.object({
    toolTitle: z.string(),
    tool: EphemeralToolRef,
    badge: z.string().optional(),
    followUpChips: z.array(z.string()).optional(),
  }),
  component: ({ props, renderNode }) =>
    useContext(StylistRuntimeContext).renderFrame({
      toolTitle: props.toolTitle,
      badge: props.badge,
      followUpChips: props.followUpChips,
      children: renderNode(props.tool),
    }),
});

export const stylistLibrary = createLibrary({
  root: "StylistToolFrame",
  components: [
    StylistToolFrame,
    FitCritique,
    OutfitCompare,
    StylingRecipe,
    SheetPieceExtractor,
    LookCompareStrip,
    PalettePreview,
  ],
  componentGroups: [
    {
      name: "Ephemeral Stylist Micro-Tools",
      components: [
        "StylistToolFrame",
        "FitCritique",
        "OutfitCompare",
        "StylingRecipe",
        "SheetPieceExtractor",
        "LookCompareStrip",
        "PalettePreview",
      ],
      notes: [
        "Always emit exactly ONE focused micro-tool inside root = StylistToolFrame(title, toolRef, badge, followUpChips).",
        "Never stack multiple tools at once; keep the sheet crisp and scannable for a 360px side panel.",
      ],
    },
  ],
  actions: [sendPromptAction, applyThemeAction, stageLookAction],
});

// ---------------------------------------------------------------------------
// Lightweight OpenUI libraries kept for render status & piece extraction
// ---------------------------------------------------------------------------

const Placement = defineComponent({
  name: "Placement",
  description: "Shows the active try-on placement mode while rendering.",
  props: z.object({
    mode: z.enum(["Analyze", "Wear", "Carry", "Seat", "Place"]),
  }),
  component: ({ props }) => <>{props.mode}</>,
});

export const placement = createLibrary({
  root: "Placement",
  components: [Placement],
});

const PieceList = defineComponent({
  name: "PieceList",
  description: "Lists detected garment pieces for extraction.",
  props: z.object({ indices: z.array(z.number().int().min(0)) }),
  component: ({ props }) => {
    const { renderPiece } = useContext(InventorySlots);
    return (
      <>
        {props.indices.map((index) => (
          <Fragment key={index}>{renderPiece(index)}</Fragment>
        ))}
      </>
    );
  },
});

export const inventory = createLibrary({
  root: "PieceList",
  components: [PieceList],
});
