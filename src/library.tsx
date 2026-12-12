import {
  createLibrary,
  defineAction,
  defineComponent,
  useTriggerAction,
} from "@openuidev/react-lang";
import { createContext, Fragment, useContext, type ReactNode } from "react";
import { z } from "zod/v4";
import type { AccentPreset, ThemeMode } from "./theme";

export interface ChecklistStepSpec {
  id: string;
  title: string;
  description?: string;
  actionLabel?: string;
  prompt?: string;
}

export interface MetricItemSpec {
  label: string;
  value: number;
  suffix?: string;
  context: string;
  change?: string;
}

export interface ChoiceOptionSpec {
  value: string;
  label: string;
  description?: string;
  prompt: string;
}

export interface NoteItemSpec {
  title: string;
  content: string;
}

export interface AtelierRuntime {
  renderModelStage: (props: {
    heading?: string;
    hint?: string;
    compact?: boolean;
  }) => ReactNode;
  renderPacketWardrobe: (props: {
    heading?: string;
    defaultOpen?: boolean;
  }) => ReactNode;
  renderTryOnComposer: (props: {
    heading?: string;
    note?: string;
  }) => ReactNode;
  renderBeforeAfter: (props: {
    heading?: string;
    orientation?: "horizontal" | "vertical";
  }) => ReactNode;
  renderCommentStudio: (props: { heading?: string }) => ReactNode;
  renderOutfitExtractor: (props: { heading?: string }) => ReactNode;
  renderRecentEdits: (props: { heading?: string }) => ReactNode;
  renderThemeStudio: (props: {
    heading?: string;
    showPicker?: boolean;
  }) => ReactNode;
  renderStudioThemeBanner: (props: {
    mode: ThemeMode;
    accent: AccentPreset;
    customHex?: string;
    label?: string;
    matchOutfit?: boolean;
  }) => ReactNode;
  renderGuidanceNote: (props: {
    tone: "info" | "success" | "warning" | "danger";
    title: string;
    body: string;
  }) => ReactNode;
  renderSetupChecklist: (props: {
    title: string;
    steps: ChecklistStepSpec[];
  }) => ReactNode;
  renderStyleMetrics: (props: { items: MetricItemSpec[] }) => ReactNode;
  renderQuickPrompts: (props: {
    heading?: string;
    suggestions: string[];
    onSelect: (prompt: string) => void;
  }) => ReactNode;
  renderChoiceCards: (props: {
    heading: string;
    options: ChoiceOptionSpec[];
    onSelect: (option: ChoiceOptionSpec) => void;
  }) => ReactNode;
  renderStylingNotes: (props: { items: NoteItemSpec[] }) => ReactNode;
  renderApiKeysCard: (props: { heading?: string }) => ReactNode;
  renderBoardShell: (props: {
    title: string;
    subtitle?: string;
    children: ReactNode;
  }) => ReactNode;
}

const emptyRuntime: AtelierRuntime = {
  renderModelStage: () => null,
  renderPacketWardrobe: () => null,
  renderTryOnComposer: () => null,
  renderBeforeAfter: () => null,
  renderCommentStudio: () => null,
  renderOutfitExtractor: () => null,
  renderRecentEdits: () => null,
  renderThemeStudio: () => null,
  renderStudioThemeBanner: () => null,
  renderGuidanceNote: () => null,
  renderSetupChecklist: () => null,
  renderStyleMetrics: () => null,
  renderQuickPrompts: () => null,
  renderChoiceCards: () => null,
  renderStylingNotes: () => null,
  renderApiKeysCard: () => null,
  renderBoardShell: ({ children }) => <>{children}</>,
};

export const AtelierRuntimeContext =
  createContext<AtelierRuntime>(emptyRuntime);

// Legacy slot contexts kept intact for Inspector.tsx and studio compatibility.
export const Slots = createContext<{ canvas: ReactNode; packet: ReactNode }>({
  canvas: null,
  packet: null,
});
export const InventorySlots = createContext<{
  renderPiece: (index: number) => ReactNode;
}>({ renderPiece: () => null });

// ---------------------------------------------------------------------------
// Custom OpenUI Actions
// ---------------------------------------------------------------------------

export const sendPromptAction = defineAction({
  name: "SendPrompt",
  description:
    "Sends a guided user prompt back to the Atelier composer to add, refine, or paint UI modules.",
  params: z.object({
    prompt: z.string(),
  }),
});

export const applyThemeAction = defineAction({
  name: "ApplyTheme",
  description: "Paints the sidebar theme mode and accent color live.",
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

// ---------------------------------------------------------------------------
// Fixed Catalog of Generative UI Components (VTON Studio + Arc Components)
// ---------------------------------------------------------------------------

const StudioTheme = defineComponent({
  name: "StudioTheme",
  description:
    "Paints the sidebar theme mode (light/dark), accent color, or custom hex palette and displays an interactive palette pill.",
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
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderStudioThemeBanner(props),
});

const ModelStage = defineComponent({
  name: "ModelStage",
  description:
    "Interactive full-body model photo upload & fitting stage with local MoveNet person validation, dropzone, replace/clear, and render progress.",
  props: z.object({
    heading: z.string().optional(),
    hint: z.string().optional(),
    compact: z.boolean().optional(),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderModelStage(props),
});

const PacketWardrobe = defineComponent({
  name: "PacketWardrobe",
  description:
    "Local IndexedDB garment & accessory collection with FolderFloat fan animation, drag-to-stage, selection, and double-click inspection.",
  props: z.object({
    heading: z.string().optional(),
    defaultOpen: z.boolean().optional(),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderPacketWardrobe(props),
});

const TryOnComposer = defineComponent({
  name: "TryOnComposer",
  description:
    "Try-on staging tray showing queued packet items, transparent billing disclosure, and confirmation-gated Render scene button.",
  props: z.object({
    heading: z.string().optional(),
    note: z.string().optional(),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderTryOnComposer(props),
});

const BeforeAfterStudio = defineComponent({
  name: "BeforeAfterStudio",
  description:
    "Spring-physics Before/After split divider (Arc ImageCompare) paired with UI-SDK Show edit toggle, selective Undo AI edit, and confetti Download.",
  props: z.object({
    heading: z.string().optional(),
    orientation: z.enum(["horizontal", "vertical"]).optional(),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderBeforeAfter(props),
});

const CommentPinStudio = defineComponent({
  name: "CommentPinStudio",
  description:
    "Point-and-edit pin studio for placing a pin on the model photo and submitting targeted styling edits or questions.",
  props: z.object({
    heading: z.string().optional(),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderCommentStudio(props),
});

const OutfitExtractor = defineComponent({
  name: "OutfitExtractor",
  description:
    "Outfit garment inventory & separate product isolator launcher connected to Inspector.",
  props: z.object({
    heading: z.string().optional(),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderOutfitExtractor(props),
});

const RecentEditsDeck = defineComponent({
  name: "RecentEditsDeck",
  description:
    "3D stacked card deck (CardSwap) of recent try-on renders from this session; click a card to restore that look.",
  props: z.object({
    heading: z.string().optional(),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderRecentEdits(props),
});

const ThemeStudio = defineComponent({
  name: "ThemeStudio",
  description:
    "Interactive studio color painter with Arc ThemeSwitch, curated accent ChipGroup, and full ColorPicker.",
  props: z.object({
    heading: z.string().optional(),
    showPicker: z.boolean().optional(),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderThemeStudio(props),
});

const GuidanceNote = defineComponent({
  name: "GuidanceNote",
  description:
    "Stylist tip, status note, or gentle guidance callout rendered with Arc Alert.",
  props: z.object({
    tone: z.enum(["info", "success", "warning", "danger"]),
    title: z.string(),
    body: z.string(),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderGuidanceNote(props),
});

const SetupChecklist = defineComponent({
  name: "SetupChecklist",
  description:
    "Guided interactive progress checklist (Arc OnboardingChecklist) that tracks live try-on milestones.",
  props: z.object({
    title: z.string(),
    steps: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        description: z.string().optional(),
        actionLabel: z.string().optional(),
        prompt: z.string().optional(),
      }),
    ),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderSetupChecklist(props),
});

const StyleMetrics = defineComponent({
  name: "StyleMetrics",
  description:
    "Compact 2-column grid of animated Arc MetricCards summarizing session progress or styling scores.",
  props: z.object({
    items: z.array(
      z.object({
        label: z.string(),
        value: z.number(),
        suffix: z.string().optional(),
        context: z.string(),
        change: z.string().optional(),
      }),
    ),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderStyleMetrics(props),
});

const QuickPrompts = defineComponent({
  name: "QuickPrompts",
  description:
    "Contextual next-step clickable prompt suggestions that evolve the generated UI on demand.",
  props: z.object({
    suggestions: z.array(z.string()),
    heading: z.string().optional(),
  }),
  component: ({ props }) => {
    const runtime = useContext(AtelierRuntimeContext);
    const triggerAction = useTriggerAction();
    return runtime.renderQuickPrompts({
      heading: props.heading,
      suggestions: props.suggestions,
      onSelect: (prompt) => triggerAction(prompt),
    });
  },
});

const ChoiceCards = defineComponent({
  name: "ChoiceCards",
  description:
    "Interactive Arc RadioCards for asking structured preference questions that immediately evolve the studio.",
  props: z.object({
    heading: z.string(),
    options: z.array(
      z.object({
        value: z.string(),
        label: z.string(),
        description: z.string().optional(),
        prompt: z.string(),
      }),
    ),
  }),
  component: ({ props }) => {
    const runtime = useContext(AtelierRuntimeContext);
    const triggerAction = useTriggerAction();
    return runtime.renderChoiceCards({
      heading: props.heading,
      options: props.options,
      onSelect: (option) => triggerAction(option.prompt),
    });
  },
});

const StylingNotes = defineComponent({
  name: "StylingNotes",
  description:
    "Collapsible styling tips or workflow FAQs rendered with Arc Accordion.",
  props: z.object({
    items: z.array(
      z.object({
        title: z.string(),
        content: z.string(),
      }),
    ),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderStylingNotes(props),
});

const ApiKeysCard = defineComponent({
  name: "ApiKeysCard",
  description:
    "Privacy-protected local API key configuration panel (fal.ai and Meta Muse) shown on demand.",
  props: z.object({
    heading: z.string().optional(),
  }),
  component: ({ props }) =>
    useContext(AtelierRuntimeContext).renderApiKeysCard(props),
});

const AtelierModule = z.union([
  StudioTheme.ref,
  ModelStage.ref,
  PacketWardrobe.ref,
  TryOnComposer.ref,
  BeforeAfterStudio.ref,
  CommentPinStudio.ref,
  OutfitExtractor.ref,
  RecentEditsDeck.ref,
  ThemeStudio.ref,
  GuidanceNote.ref,
  SetupChecklist.ref,
  StyleMetrics.ref,
  QuickPrompts.ref,
  ChoiceCards.ref,
  StylingNotes.ref,
  ApiKeysCard.ref,
]);

const AtelierBoard = defineComponent({
  name: "AtelierBoard",
  description:
    "Root container for the user's on-demand generated Virtual Try-On sidebar workspace.",
  props: z.object({
    title: z.string(),
    children: z.array(AtelierModule),
    subtitle: z.string().optional(),
  }),
  component: ({ props, renderNode }) =>
    useContext(AtelierRuntimeContext).renderBoardShell({
      title: props.title,
      subtitle: props.subtitle,
      children: renderNode(props.children),
    }),
});

export const atelierLibrary = createLibrary({
  root: "AtelierBoard",
  components: [
    AtelierBoard,
    StudioTheme,
    ModelStage,
    PacketWardrobe,
    TryOnComposer,
    BeforeAfterStudio,
    CommentPinStudio,
    OutfitExtractor,
    RecentEditsDeck,
    ThemeStudio,
    GuidanceNote,
    SetupChecklist,
    StyleMetrics,
    QuickPrompts,
    ChoiceCards,
    StylingNotes,
    ApiKeysCard,
  ],
  actions: [sendPromptAction, applyThemeAction],
  componentGroups: [
    {
      name: "Workspace Root & Theme",
      components: ["AtelierBoard", "StudioTheme", "ThemeStudio"],
      notes: [
        "- Always emit root = AtelierBoard(title, subtitle, [...]) with each child declared as its own top-level statement.",
        "- Only include modules the user asked for or clearly needs next; keep the 360px sidebar focused and uncluttered.",
        "- Include StudioTheme(mode, accent, customHex, label, matchOutfit) whenever painting colors or changing theme.",
      ],
    },
    {
      name: "VTON Core Modules",
      components: [
        "ModelStage",
        "PacketWardrobe",
        "TryOnComposer",
        "BeforeAfterStudio",
        "CommentPinStudio",
        "OutfitExtractor",
        "RecentEditsDeck",
        "ApiKeysCard",
      ],
      notes: [
        "- Start a virtual try-on journey with ModelStage so the user can upload their full-body photo first.",
        "- Add PacketWardrobe and TryOnComposer when the user is ready to collect clothes or render a try-on.",
        "- Add BeforeAfterStudio to compare edits with a spring divider, or CommentPinStudio for pin-based edits.",
      ],
    },
    {
      name: "Guidance & Interactive Arc Components",
      components: [
        "GuidanceNote",
        "SetupChecklist",
        "StyleMetrics",
        "QuickPrompts",
        "ChoiceCards",
        "StylingNotes",
      ],
      notes: [
        "- End most layouts with a concise QuickPrompts module (2-4 suggestions) guiding the user to their next step.",
        "- Use ChoiceCards when letting the user pick a workflow or aesthetic direction.",
      ],
    },
  ],
});

// ---------------------------------------------------------------------------
// Existing focused libraries kept intact for render progress & Inspector
// ---------------------------------------------------------------------------

const Canvas = defineComponent({
  name: "Canvas",
  description: "Model and result viewer",
  props: z.object({}),
  component: () => useContext(Slots).canvas,
});
const Packet = defineComponent({
  name: "Packet",
  description: "Local collection",
  props: z.object({}),
  component: () => useContext(Slots).packet,
});
const Studio = defineComponent({
  name: "Studio",
  description: "Workspace with a model above a packet",
  props: z.object({ children: z.array(z.union([Canvas.ref, Packet.ref])) }),
  component: ({ props, renderNode }) => <>{renderNode(props.children)}</>,
});
export const studio = createLibrary({
  root: "Studio",
  components: [Studio, Canvas, Packet],
});

const messages = {
  Analyze: "Reading the scene...",
  Wear: "Fitting the garment...",
  Carry: "Styling the accessory...",
  Seat: "Adjusting the seated pose...",
  Place: "Placing the object...",
};
const Placement = defineComponent({
  name: "Placement",
  description: "Show the chosen interaction between the subject and product",
  props: z.object({
    mode: z.enum(["Analyze", "Wear", "Carry", "Seat", "Place"]),
  }),
  component: ({ props }) => (
    <strong role="status">{messages[props.mode]}</strong>
  ),
});
export const placement = createLibrary({
  root: "Placement",
  components: [Placement],
});

const PieceList = defineComponent({
  name: "PieceList",
  description: "Renders the locally identified product rows by index.",
  props: z.object({ indices: z.array(z.number().int().nonnegative()) }),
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
