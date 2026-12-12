import { createParser } from "@openuidev/react-lang";
import atelierSystemPrompt from "./atelier.txt?raw";
import {
  atelierLibrary,
  type ChecklistStepSpec,
  type ChoiceOptionSpec,
  type MetricItemSpec,
  type NoteItemSpec,
} from "./library";
import { museEndpoint, readKey } from "./render";
import {
  detectThemeIntent,
  type AccentPreset,
  type StudioThemeConfig,
  type ThemeMode,
} from "./theme";

export const STARTER_SUGGESTIONS: string[] = [
  "I want to try on clothes virtually",
  "Build a wardrobe packet to save outfits from the web",
  "Inspect an outfit photo and extract separate pieces",
  "Paint this studio in dark mode with rose accents",
];

export type ModuleKind =
  | "StudioTheme"
  | "ModelStage"
  | "PacketWardrobe"
  | "TryOnComposer"
  | "BeforeAfterStudio"
  | "CommentPinStudio"
  | "OutfitExtractor"
  | "RecentEditsDeck"
  | "ThemeStudio"
  | "GuidanceNote"
  | "SetupChecklist"
  | "StyleMetrics"
  | "ChoiceCards"
  | "StylingNotes"
  | "ApiKeysCard";

export type WorkspaceModule =
  | {
      id: string;
      kind: "StudioTheme";
      mode: ThemeMode;
      accent: AccentPreset;
      customHex?: string;
      label?: string;
      matchOutfit?: boolean;
    }
  | {
      id: string;
      kind: "ModelStage";
      heading?: string;
      hint?: string;
      compact?: boolean;
    }
  | {
      id: string;
      kind: "PacketWardrobe";
      heading?: string;
      defaultOpen?: boolean;
    }
  | {
      id: string;
      kind: "TryOnComposer";
      heading?: string;
      note?: string;
    }
  | {
      id: string;
      kind: "BeforeAfterStudio";
      heading?: string;
      orientation?: "horizontal" | "vertical";
    }
  | { id: string; kind: "CommentPinStudio"; heading?: string }
  | { id: string; kind: "OutfitExtractor"; heading?: string }
  | { id: string; kind: "RecentEditsDeck"; heading?: string }
  | { id: string; kind: "ThemeStudio"; heading?: string; showPicker?: boolean }
  | {
      id: string;
      kind: "GuidanceNote";
      tone: "info" | "success" | "warning" | "danger";
      title: string;
      body: string;
    }
  | {
      id: string;
      kind: "SetupChecklist";
      title: string;
      steps: ChecklistStepSpec[];
    }
  | { id: string; kind: "StyleMetrics"; items: MetricItemSpec[] }
  | {
      id: string;
      kind: "ChoiceCards";
      heading: string;
      options: ChoiceOptionSpec[];
    }
  | { id: string; kind: "StylingNotes"; items: NoteItemSpec[] }
  | { id: string; kind: "ApiKeysCard"; heading?: string };

export interface WorkspaceBlueprint {
  title: string;
  subtitle?: string;
  modules: WorkspaceModule[];
  customSuggestions?: string[];
}

export interface LiveStudioState {
  hasModel: boolean;
  packetCount: number;
  selectedCount: number;
  hasResult: boolean;
  generationsCount: number;
  hasOutfitAccent: boolean;
}

export interface ComposeTurnResult {
  blueprint: WorkspaceBlueprint | null;
  openui: string;
  reply: string;
  steps: string[];
  themeUpdate?: StudioThemeConfig;
  addedModules: ModuleKind[];
  removedModules: ModuleKind[];
  reset?: boolean;
}

const atelierParser = createParser(
  atelierLibrary.toJSONSchema(),
  atelierLibrary.root,
);

const q = (value: string) => JSON.stringify(value);

function formatArgList(args: Array<string | undefined>): string {
  // Trim trailing undefined optional arguments while keeping inner nulls.
  const trimmed = [...args];
  while (trimmed.length > 0 && trimmed[trimmed.length - 1] === undefined) {
    trimmed.pop();
  }
  return trimmed.map((arg) => (arg === undefined ? "null" : arg)).join(", ");
}

function serializeObject(record: Record<string, unknown>): string {
  const entries = Object.entries(record).filter(([, v]) => v !== undefined);
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}: ${serializeValue(v)}`)
    .join(", ")}}`;
}

function serializeValue(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") return q(value);
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (Array.isArray(value)) return `[${value.map(serializeValue).join(", ")}]`;
  if (typeof value === "object")
    return serializeObject(value as Record<string, unknown>);
  return "null";
}

function moduleStatement(mod: WorkspaceModule, live: LiveStudioState): string {
  switch (mod.kind) {
    case "StudioTheme":
      return `${mod.id} = StudioTheme(${formatArgList([
        q(mod.mode),
        q(mod.accent),
        mod.customHex ? q(mod.customHex) : undefined,
        mod.label ? q(mod.label) : undefined,
        mod.matchOutfit !== undefined ? String(mod.matchOutfit) : undefined,
      ])})`;
    case "ModelStage":
      return `${mod.id} = ModelStage(${formatArgList([
        mod.heading ? q(mod.heading) : undefined,
        mod.hint ? q(mod.hint) : undefined,
        mod.compact !== undefined ? String(mod.compact) : undefined,
      ])})`;
    case "PacketWardrobe":
      return `${mod.id} = PacketWardrobe(${formatArgList([
        mod.heading ? q(mod.heading) : undefined,
        mod.defaultOpen !== undefined ? String(mod.defaultOpen) : undefined,
      ])})`;
    case "TryOnComposer":
      return `${mod.id} = TryOnComposer(${formatArgList([
        mod.heading ? q(mod.heading) : undefined,
        mod.note ? q(mod.note) : undefined,
      ])})`;
    case "BeforeAfterStudio":
      return `${mod.id} = BeforeAfterStudio(${formatArgList([
        mod.heading ? q(mod.heading) : undefined,
        mod.orientation ? q(mod.orientation) : undefined,
      ])})`;
    case "CommentPinStudio":
      return `${mod.id} = CommentPinStudio(${formatArgList([
        mod.heading ? q(mod.heading) : undefined,
      ])})`;
    case "OutfitExtractor":
      return `${mod.id} = OutfitExtractor(${formatArgList([
        mod.heading ? q(mod.heading) : undefined,
      ])})`;
    case "RecentEditsDeck":
      return `${mod.id} = RecentEditsDeck(${formatArgList([
        mod.heading ? q(mod.heading) : undefined,
      ])})`;
    case "ThemeStudio":
      return `${mod.id} = ThemeStudio(${formatArgList([
        mod.heading ? q(mod.heading) : undefined,
        mod.showPicker !== undefined ? String(mod.showPicker) : undefined,
      ])})`;
    case "GuidanceNote":
      return `${mod.id} = GuidanceNote(${q(mod.tone)}, ${q(mod.title)}, ${q(mod.body)})`;
    case "SetupChecklist":
      return `${mod.id} = SetupChecklist(${q(mod.title)}, ${serializeValue(mod.steps)})`;
    case "StyleMetrics": {
      const items = mod.items.length
        ? mod.items
        : buildDefaultMetrics(live);
      return `${mod.id} = StyleMetrics(${serializeValue(items)})`;
    }
    case "ChoiceCards":
      return `${mod.id} = ChoiceCards(${q(mod.heading)}, ${serializeValue(mod.options)})`;
    case "StylingNotes":
      return `${mod.id} = StylingNotes(${serializeValue(mod.items)})`;
    case "ApiKeysCard":
      return `${mod.id} = ApiKeysCard(${formatArgList([
        mod.heading ? q(mod.heading) : undefined,
      ])})`;
  }
}

export function buildContextualSuggestions(
  blueprint: WorkspaceBlueprint,
  live: LiveStudioState,
): string[] {
  const kinds = new Set(blueprint.modules.map((m) => m.kind));
  const suggestions: string[] = [];

  if (!kinds.has("ModelStage")) {
    suggestions.push("Add my model photo stage");
  } else if (!live.hasModel) {
    suggestions.push("Add Wardrobe Packet while I pick a photo");
  }

  if (live.hasModel && !kinds.has("PacketWardrobe")) {
    suggestions.push("Add Wardrobe Packet & Try-On controls");
  }
  if (
    (live.hasModel || kinds.has("PacketWardrobe")) &&
    !kinds.has("TryOnComposer")
  ) {
    suggestions.push("Add Try-On render controls");
  }
  if (live.hasResult && !kinds.has("BeforeAfterStudio")) {
    suggestions.push("Add Before & After compare slider");
  }
  if (live.hasModel && !kinds.has("CommentPinStudio")) {
    suggestions.push("Add Pin Comment editor to tweak a spot");
  }
  if (live.packetCount > 0 && !kinds.has("OutfitExtractor")) {
    suggestions.push("Extract separate pieces from a packet photo");
  }
  if (live.generationsCount > 0 && !kinds.has("RecentEditsDeck")) {
    suggestions.push("Show Recent Edits card deck");
  }
  if (!kinds.has("ThemeStudio")) {
    suggestions.push(
      live.hasOutfitAccent
        ? "Paint studio colors to match my outfit"
        : "Open color & theme painter",
    );
  }
  if (!kinds.has("BeforeAfterStudio") && suggestions.length < 3) {
    suggestions.push("Add Before & After compare slider");
  }
  if (!kinds.has("SetupChecklist") && suggestions.length < 3) {
    suggestions.push("Show a guided try-on checklist");
  }

  return suggestions.slice(0, 3);
}

function buildDefaultMetrics(live: LiveStudioState): MetricItemSpec[] {
  return [
    {
      label: "Wardrobe packet",
      value: live.packetCount,
      context: live.packetCount === 1 ? "saved item" : "saved items",
      change: live.selectedCount > 0 ? `+${live.selectedCount} queued` : undefined,
    },
    {
      label: "Session looks",
      value: live.generationsCount,
      context: live.hasResult ? "ready to compare" : "renders this session",
    },
  ];
}

function buildTryOnChecklist(): ChecklistStepSpec[] {
  return [
    {
      id: "model",
      title: "Add your full-body photo",
      description: "Checked privately on your device with MoveNet.",
      actionLabel: "Upload model",
      prompt: "Focus on my model photo stage",
    },
    {
      id: "packet",
      title: "Save garments to My packet",
      description: "Drag images in or right-click any outfit on the web.",
      actionLabel: "Open packet",
      prompt: "Add my Wardrobe Packet",
    },
    {
      id: "render",
      title: "Render a virtual try-on",
      description: "Select up to 9 packet items and confirm the render.",
      actionLabel: "Add try-on",
      prompt: "Add Try-On render controls",
    },
    {
      id: "compare",
      title: "Compare & download",
      description: "Drag the Before/After divider or undo the AI edit.",
      actionLabel: "Add compare",
      prompt: "Add Before & After compare slider",
    },
  ];
}

function buildWorkflowChoices(): ChoiceOptionSpec[] {
  return [
    {
      value: "tryon",
      label: "Virtual Try-On Studio",
      description: "Start with your full-body photo and add tools step by step.",
      prompt: "I want to try on clothes virtually",
    },
    {
      value: "packet",
      label: "Wardrobe Packet Collector",
      description: "Gather dresses, shoes, and accessories from any store.",
      prompt: "Build a wardrobe packet to save outfits from the web",
    },
    {
      value: "extract",
      label: "Outfit Piece Extractor",
      description: "Split a full outfit photo into clean individual garment cards.",
      prompt: "Inspect an outfit photo and extract separate pieces",
    },
    {
      value: "theme",
      label: "Custom Color Painter",
      description: "Paint this sidebar dark, rose, terracotta, or any custom hex.",
      prompt: "Open color & theme painter",
    },
  ];
}

function buildStylingTips(): NoteItemSpec[] {
  return [
    {
      title: "Best photo for virtual try-on",
      content:
        "Use a well-lit, front-facing photo where your face and silhouette are clear. On-device pose checking runs locally before anything leaves your browser.",
    },
    {
      title: "Right-click any dress on the web",
      content:
        "Right-click any product photo on any store and choose 'Save to VTON packet' or 'Use as VTON model' — the side panel claims it automatically.",
    },
    {
      title: "Paint your own studio palette",
      content:
        "Ask in the prompt bar for dark mode, rose, sage, terracotta, any hex like #d96b43, or say 'match my outfit' to tint the studio from your photo.",
    },
  ];
}

/** Serializes a WorkspaceBlueprint into valid, top-down hoisted OpenUI Lang 1.0. */
export function serializeBlueprintToOpenUI(
  blueprint: WorkspaceBlueprint,
  live: LiveStudioState,
): string {
  const suggestions =
    blueprint.customSuggestions?.length
      ? blueprint.customSuggestions
      : buildContextualSuggestions(blueprint, live);

  const childIds = blueprint.modules.map((m) => m.id);
  const includePrompts = suggestions.length > 0;
  if (includePrompts) childIds.push("nextSteps");

  const lines: string[] = [
    `root = AtelierBoard(${formatArgList([
      q(blueprint.title),
      `[${childIds.join(", ")}]`,
      blueprint.subtitle ? q(blueprint.subtitle) : undefined,
    ])})`,
  ];

  for (const mod of blueprint.modules) {
    lines.push(moduleStatement(mod, live));
  }

  if (includePrompts) {
    lines.push(
      `nextSteps = QuickPrompts(${serializeValue(suggestions)}, ${q("What would you like to add next?")})`,
    );
  }

  return lines.join("\n");
}

/** Canonical vertical order for a narrow 360px side panel so stage actions sit directly under ModelStage. */
const MODULE_ORDER: Record<ModuleKind, number> = {
  StudioTheme: 10,
  GuidanceNote: 20,
  ModelStage: 30,
  TryOnComposer: 40,
  BeforeAfterStudio: 50,
  CommentPinStudio: 60,
  PacketWardrobe: 70,
  OutfitExtractor: 80,
  RecentEditsDeck: 90,
  ThemeStudio: 100,
  SetupChecklist: 110,
  StyleMetrics: 120,
  ChoiceCards: 130,
  StylingNotes: 140,
  ApiKeysCard: 150,
};

export function orderWorkspaceModules(
  modules: WorkspaceModule[],
): WorkspaceModule[] {
  return [...modules].sort(
    (a, b) => (MODULE_ORDER[a.kind] ?? 999) - (MODULE_ORDER[b.kind] ?? 999),
  );
}

function upsertModule(
  modules: WorkspaceModule[],
  next: WorkspaceModule,
): { modules: WorkspaceModule[]; added: boolean } {
  const existingIdx = modules.findIndex((m) => m.kind === next.kind);
  if (existingIdx !== -1) {
    const copy = [...modules];
    copy[existingIdx] = next;
    return { modules: orderWorkspaceModules(copy), added: false };
  }
  return {
    modules: orderWorkspaceModules([...modules, next]),
    added: true,
  };
}

function removeModuleKind(
  modules: WorkspaceModule[],
  kind: ModuleKind,
): { modules: WorkspaceModule[]; removed: boolean } {
  const filtered = modules.filter((m) => m.kind !== kind);
  return { modules: filtered, removed: filtered.length !== modules.length };
}

/** Deterministic, zero-key incremental OpenUI Lang composer. */
export function composeWorkspaceTurn(
  rawPrompt: string,
  current: WorkspaceBlueprint | null,
  live: LiveStudioState,
  currentTheme: StudioThemeConfig,
): ComposeTurnResult {
  const prompt = rawPrompt.trim();
  const lower = prompt.toLowerCase();

  // 1. Reset / start over -> return to clean AI sidebar
  if (
    /^(reset|clear|start over|fresh start|new session|empty|close workspace)\b/i.test(
      lower,
    ) ||
    /\b(reset\s+(the\s+)?(ui|workspace|studio|sidebar)|start\s+from\s+scratch)\b/i.test(
      lower,
    )
  ) {
    return {
      blueprint: null,
      openui: "",
      reply:
        "Cleared your workspace back to a clean slate. Your saved packet items and keys remain safe.",
      steps: ["Resetting generated layout", "Returning to clean sidebar"],
      addedModules: [],
      removedModules: current ? current.modules.map((m) => m.kind) : [],
      reset: true,
    };
  }

  let modules: WorkspaceModule[] = current ? [...current.modules] : [];
  let title = current?.title ?? "Your VTON Studio";
  let subtitle = current?.subtitle;
  const added: ModuleKind[] = [];
  const removed: ModuleKind[] = [];
  const steps: string[] = ["Interpreting your workspace preference"];
  const replies: string[] = [];

  const addMod = (mod: WorkspaceModule) => {
    const res = upsertModule(modules, mod);
    modules = res.modules;
    if (res.added) added.push(mod.kind);
  };
  const dropMod = (kind: ModuleKind) => {
    const res = removeModuleKind(modules, kind);
    modules = res.modules;
    if (res.removed) removed.push(kind);
  };

  // 2. Removal requests ("remove checklist", "hide packet", etc.)
  const wantsRemove = /\b(remove|hide|delete|drop|close)\b/i.test(lower);
  if (wantsRemove) {
    const targets: Array<[RegExp, ModuleKind, string]> = [
      [/\b(checklist|steps|guide)\b/i, "SetupChecklist", "checklist"],
      [/\b(metric|stats|counter)\b/i, "StyleMetrics", "metrics"],
      [/\b(tip|faq|notes|accordion)\b/i, "StylingNotes", "styling notes"],
      [/\b(color|theme|palette|picker)\b/i, "ThemeStudio", "color painter"],
      [/\b(packet|wardrobe)\b/i, "PacketWardrobe", "wardrobe packet"],
      [/\b(compare|before|after|slider)\b/i, "BeforeAfterStudio", "compare slider"],
      [/\b(comment|pin)\b/i, "CommentPinStudio", "pin comment studio"],
      [/\b(extract|inspect)\b/i, "OutfitExtractor", "outfit extractor"],
      [/\b(recent|history|deck)\b/i, "RecentEditsDeck", "recent edits deck"],
      [/\b(key|api|setting)\b/i, "ApiKeysCard", "API settings"],
      [/\b(choice|option|card)\b/i, "ChoiceCards", "choice cards"],
      [/\b(note|alert|banner)\b/i, "GuidanceNote", "guidance note"],
    ];
    const droppedLabels: string[] = [];
    for (const [pattern, kind, label] of targets) {
      if (pattern.test(lower)) {
        dropMod(kind);
        droppedLabels.push(label);
      }
    }
    if (droppedLabels.length > 0) {
      steps.push(`Removing ${droppedLabels.join(", ")} from OpenUI layout`);
      if (modules.length === 0) {
        return {
          blueprint: null,
          openui: "",
          reply: `Removed ${droppedLabels.join(", ")}. Your canvas is clean again.`,
          steps,
          addedModules: [],
          removedModules: removed,
          reset: true,
        };
      }
      const nextBlueprint: WorkspaceBlueprint = { title, subtitle, modules };
      return {
        blueprint: nextBlueprint,
        openui: serializeBlueprintToOpenUI(nextBlueprint, live),
        reply: `Removed ${droppedLabels.join(", ")} while keeping the rest of your studio intact.`,
        steps,
        addedModules: [],
        removedModules: removed,
      };
    }
  }

  // 3. Color / Theme painting intent
  const themeUpdate = detectThemeIntent(prompt, currentTheme);
  const asksThemePainter =
    /\b(color\s*picker|theme\s*(studio|painter|controls)|paint\s*(studio|sidebar|colors|palette)|open\s+color)\b/i.test(
      lower,
    );

  if (themeUpdate) {
    steps.push(
      `Painting palette: ${themeUpdate.label ?? themeUpdate.accent} (${themeUpdate.mode})`,
    );
    addMod({
      id: "studioTheme",
      kind: "StudioTheme",
      mode: themeUpdate.mode,
      accent: themeUpdate.accent,
      customHex: themeUpdate.customHex,
      label: themeUpdate.label,
      matchOutfit: themeUpdate.matchOutfit,
    });
    if (!current) {
      title = "Studio Palette";
      subtitle = "Painted to your preference";
    }
    if (asksThemePainter || !current) {
      addMod({
        id: "themeStudio",
        kind: "ThemeStudio",
        heading: "Paint your studio",
        showPicker: true,
      });
    }
    replies.push(
      themeUpdate.matchOutfit
        ? "Enabled outfit-adaptive tinting — your sidebar now echoes your model's garment palette."
        : `Painted your sidebar in ${themeUpdate.label ?? themeUpdate.accent} (${themeUpdate.mode} mode).`,
    );
  } else if (asksThemePainter) {
    steps.push("Loading ThemeStudio with Arc ColorPicker & ThemeSwitch");
    if (!current) {
      title = "Studio Palette";
      subtitle = "Customize your sidebar colors live";
    }
    addMod({
      id: "themeStudio",
      kind: "ThemeStudio",
      heading: "Paint your studio",
      showPicker: true,
    });
    replies.push(
      "Added the live Color & Theme Painter — pick any curated swatch, flip dark/light, or dial in a custom hex.",
    );
  }

  // 4. Full studio shortcut
  const asksFull =
    /\b(full\s+(studio|workspace|app)|all\s+(tools|modules)|everything|complete\s+studio)\b/i.test(
      lower,
    );

  // 5. Domain workflow intents
  const asksTryOn =
    /\b(try\s*-?\s*on|virtual\s*tri(al|on|y)|wear|dress|outfit\s+on\s+me|model\s*(photo|stage)|full\s*body|upload\s*(my\s*)?photo)\b/i.test(
      lower,
    );
  const asksPacket =
    /\b(packet|wardrobe|closet|collect|save\s+(outfits|clothes|garments)|add\s+(items|clothes|garments)|shopping)\b/i.test(
      lower,
    );
  const asksRenderControls =
    /\b(try-?on\s*(control|render|composer)|render\s*(scene|control|look)|stage\s+items)\b/i.test(
      lower,
    );
  const asksCompare =
    /\b(compare|before\s*(and|&|\/)?\s*after|divider|slider|curtain|diff)\b/i.test(
      lower,
    );
  const asksComment =
    /\b(comment|pin|spot|tweak|recolor|edit\s+a\s+spot|point\s+edit)\b/i.test(
      lower,
    );
  const asksExtract =
    /\b(extract|inspect|inventory|separate\s+piece|isolate|split\s+outfit)\b/i.test(
      lower,
    );
  const asksRecent =
    /\b(recent|history|earlier\s+look|card\s*deck|previous\s+edit|generations)\b/i.test(
      lower,
    );
  const asksChecklist =
    /\b(checklist|step\s*by\s*step|guided|walkthrough|onboard)\b/i.test(lower);
  const asksMetrics =
    /\b(metric|stats|summary|progress|dashboard|overview)\b/i.test(lower);
  const asksTips =
    /\b(tip|faq|help|how\s+does|best\s+photo|advice|notes)\b/i.test(lower);
  const asksKeys =
    /\b(api\s*key|fal\.?ai|muse|settings|credential|token)\b/i.test(lower);
  const asksChoices =
    /\b(choose|options|what\s+can\s+you|show\s+components|what\s+tools|catalog|menu)\b/i.test(
      lower,
    );

  if (asksFull) {
    title = "Complete Fitting Studio";
    subtitle = "All core VTON modules composed with OpenUI";
    steps.push("Composing full multi-module fitting studio");
    addMod({
      id: "modelStage",
      kind: "ModelStage",
      heading: "Model stage",
      hint: "Drop a clear full-body photo or upload one from your device.",
    });
    addMod({
      id: "packetWardrobe",
      kind: "PacketWardrobe",
      heading: "My wardrobe packet",
      defaultOpen: true,
    });
    addMod({
      id: "tryOnComposer",
      kind: "TryOnComposer",
      heading: "Try-on staging",
    });
    addMod({
      id: "beforeAfter",
      kind: "BeforeAfterStudio",
      heading: "Before & After",
    });
    addMod({
      id: "recentEdits",
      kind: "RecentEditsDeck",
      heading: "Recent edits",
    });
    replies.push(
      "Composed your complete fitting studio: Model Stage, Wardrobe Packet, Try-On staging, Before & After compare, and Recent Edits.",
    );
  } else {
    // Progressive Virtual Try-On flow: ask for full-body photo FIRST!
    if (asksTryOn) {
      if (!current) {
        title = "Virtual Try-On";
        subtitle = live.hasModel
          ? "Ready to style your look"
          : "Step 1 · Add your full-body photo";
      }
      steps.push("Selecting ModelStage from the fixed catalog");
      addMod({
        id: "modelStage",
        kind: "ModelStage",
        heading: live.hasModel ? "Your model photo" : "Your full-body photo",
        hint: "Drop a clear full-body photo here or click to upload. Pose validation runs privately on your device.",
        compact: false,
      });
      if (!live.hasModel && !modules.some((m) => m.kind === "PacketWardrobe")) {
        addMod({
          id: "tryOnGuide",
          kind: "GuidanceNote",
          tone: "info",
          title: "Start with your photo",
          body: "Upload a full-body photo above. Once it loads, tell me what to add next — like your Wardrobe Packet, Compare slider, or custom colors.",
        });
        replies.push(
          "Let's start simple: I've loaded the Model Stage so you can drop your full-body photo first. Once it's in, I'll guide you to add clothes and try-on controls.",
        );
      } else {
        if (!modules.some((m) => m.kind === "PacketWardrobe")) {
          addMod({
            id: "packetWardrobe",
            kind: "PacketWardrobe",
            heading: "My wardrobe packet",
            defaultOpen: true,
          });
        }
        addMod({
          id: "tryOnComposer",
          kind: "TryOnComposer",
          heading: "Try-on staging",
        });
        replies.push(
          "Your Model Stage is ready alongside your Wardrobe Packet and Try-On controls.",
        );
      }
    }

    if (asksPacket) {
      if (!current && !asksTryOn) {
        title = "Wardrobe Packet";
        subtitle = "Collect clothes from anywhere on the web";
      }
      steps.push("Mounting PacketWardrobe (FolderFloat + IndexedDB)");
      dropMod("GuidanceNote");
      addMod({
        id: "packetWardrobe",
        kind: "PacketWardrobe",
        heading: "My wardrobe packet",
        defaultOpen: true,
      });
      if (live.hasModel || modules.some((m) => m.kind === "ModelStage")) {
        addMod({
          id: "tryOnComposer",
          kind: "TryOnComposer",
          heading: "Try-on staging",
        });
      }
      replies.push(
        "Added your Wardrobe Packet — drag any garment image in, upload from disk, or right-click any product photo on the web.",
      );
    }

    if (asksRenderControls && !asksPacket && !asksTryOn) {
      steps.push("Mounting TryOnComposer");
      addMod({
        id: "tryOnComposer",
        kind: "TryOnComposer",
        heading: "Try-on staging",
      });
      replies.push(
        "Added Try-On render controls so you can stage selected packet items and render on demand.",
      );
    }

    if (asksCompare) {
      if (!current) {
        title = "Compare Studio";
        subtitle = "Spring-physics Before & After review";
      }
      steps.push("Mounting BeforeAfterStudio (Arc ImageCompare + UI-SDK Undo)");
      addMod({
        id: "beforeAfter",
        kind: "BeforeAfterStudio",
        heading: "Before & After",
        orientation: /\bvertical\b/i.test(lower) ? "vertical" : "horizontal",
      });
      replies.push(
        "Added the Before & After compare studio with a draggable spring divider, UI-SDK toggle, and one-click AI Undo.",
      );
    }

    if (asksComment) {
      if (!current) {
        title = "Pin Comment Studio";
        subtitle = "Click any spot on your photo to edit";
      }
      steps.push("Mounting CommentPinStudio");
      if (!modules.some((m) => m.kind === "ModelStage")) {
        addMod({
          id: "modelStage",
          kind: "ModelStage",
          heading: "Model stage",
          compact: true,
        });
      }
      addMod({
        id: "commentStudio",
        kind: "CommentPinStudio",
        heading: "Edit by pin comment",
      });
      replies.push(
        "Added the Pin Comment editor — place a pin anywhere on the photo and describe the targeted tweak.",
      );
    }

    if (asksExtract) {
      if (!current) {
        title = "Outfit Extractor";
        subtitle = "Inventory & isolate individual garments";
      }
      steps.push("Mounting OutfitExtractor + PacketWardrobe");
      addMod({
        id: "outfitExtractor",
        kind: "OutfitExtractor",
        heading: "Extract outfit pieces",
      });
      addMod({
        id: "packetWardrobe",
        kind: "PacketWardrobe",
        heading: "My wardrobe packet",
        defaultOpen: true,
      });
      replies.push(
        "Added the Outfit Extractor — pick any outfit photo from your packet (or upload one) to inventory and isolate individual garments.",
      );
    }

    if (asksRecent) {
      steps.push("Mounting RecentEditsDeck (3D CardSwap)");
      addMod({
        id: "recentEdits",
        kind: "RecentEditsDeck",
        heading: "Recent edits",
      });
      replies.push(
        "Added the Recent Edits card deck so you can flip back to any look from this session.",
      );
    }

    if (asksChecklist) {
      if (!current) {
        title = "Guided Try-On Setup";
        subtitle = "Build your studio one step at a time";
      }
      steps.push("Mounting SetupChecklist (Arc OnboardingChecklist)");
      addMod({
        id: "setupChecklist",
        kind: "SetupChecklist",
        title: "Your Try-On Checklist",
        steps: buildTryOnChecklist(),
      });
      replies.push(
        "Added an interactive setup checklist — it checks off steps automatically as you build and upload.",
      );
    }

    if (asksMetrics) {
      steps.push("Mounting StyleMetrics (Arc MetricCards)");
      addMod({
        id: "styleMetrics",
        kind: "StyleMetrics",
        items: buildDefaultMetrics(live),
      });
      replies.push("Added live session metrics to track your packet and looks.");
    }

    if (asksTips) {
      if (!current) {
        title = "Atelier Guide";
        subtitle = "Tips for great virtual try-ons";
      }
      steps.push("Mounting StylingNotes (Arc Accordion)");
      addMod({
        id: "stylingNotes",
        kind: "StylingNotes",
        items: buildStylingTips(),
      });
      replies.push("Opened quick styling and workflow tips below.");
    }

    if (asksKeys) {
      if (!current) {
        title = "Provider Keys";
        subtitle = "Stored locally in this browser only";
      }
      steps.push("Mounting ApiKeysCard (privacy-protected)");
      addMod({
        id: "apiKeys",
        kind: "ApiKeysCard",
        heading: "Provider API keys",
      });
      replies.push(
        "Loaded the local API key card so you can configure fal.ai and Meta Muse privately.",
      );
    }

    if (asksChoices) {
      if (!current) {
        title = "Choose Your Studio";
        subtitle = "Pick a module to compose with OpenUI";
      }
      steps.push("Mounting ChoiceCards (Arc RadioCards)");
      addMod({
        id: "workflowChoices",
        kind: "ChoiceCards",
        heading: "What would you like to build?",
        options: buildWorkflowChoices(),
      });
      replies.push(
        "Pick any starting workflow below and I'll compose those exact components on demand.",
      );
    }
  }

  // Fallback for open-ended / greeting prompts when no specific keyword matched
  if (replies.length === 0) {
    steps.push("Composing interactive ChoiceCards to guide your layout");
    if (!current) {
      title = "Atelier Assistant";
      subtitle = "Pick what to load first";
    }
    addMod({
      id: "workflowChoices",
      kind: "ChoiceCards",
      heading: "Pick your first module",
      options: buildWorkflowChoices(),
    });
    replies.push(
      `I can build that right here from our fixed studio components. Choose a starting module below — or ask for a photo stage, wardrobe packet, compare slider, or any color palette.`,
    );
  }

  // Drop stale ChoiceCards once user picks a real studio module
  if (
    added.some(
      (k) =>
        k === "ModelStage" ||
        k === "PacketWardrobe" ||
        k === "OutfitExtractor" ||
        k === "BeforeAfterStudio",
    ) &&
    !asksChoices
  ) {
    dropMod("ChoiceCards");
  }

  steps.push("Streaming OpenUI Lang program to Renderer");

  const nextBlueprint: WorkspaceBlueprint = {
    title,
    subtitle,
    modules,
  };

  return {
    blueprint: nextBlueprint,
    openui: serializeBlueprintToOpenUI(nextBlueprint, live),
    reply: replies.join(" "),
    steps,
    themeUpdate: themeUpdate ?? undefined,
    addedModules: added,
    removedModules: removed,
  };
}

/**
 * Optional live LLM composition via Meta Muse Ember 1.1 using the exact generated
 * OpenUI Lang 1.0 fixed-catalog system prompt (`src/atelier.txt`).
 * Validates the generated program with `@openuidev/react-lang`'s parser before accepting.
 */
export async function composeWithMuseLLM(
  prompt: string,
  currentOpenUI: string,
  live: LiveStudioState,
  currentTheme: StudioThemeConfig,
  signal: AbortSignal,
): Promise<{ openui: string; reply: string } | null> {
  const museKey = await readKey("muse");
  if (!museKey) return null;

  // Keep static OpenUI system prompt FIRST for optimal prefix caching.
  const system = `${atelierSystemPrompt}

## Incremental Evolution Context
- You are composing a narrow 360px Chrome Side Panel for a Virtual Dress Try-On Atelier.
- NEVER invent component names outside the signatures above.
- Keep existing active modules when the user asks to ADD something new, unless they ask to remove or reset.
- Current session state: hasModel=${live.hasModel}, packetCount=${live.packetCount}, selectedCount=${live.selectedCount}, hasResult=${live.hasResult}, generationsCount=${live.generationsCount}, themeMode=${currentTheme.mode}, themeAccent=${currentTheme.accent}${currentTheme.customHex ? `, customHex=${currentTheme.customHex}` : ""}.
${currentOpenUI ? `\nCurrent OpenUI program:\n${currentOpenUI}` : "\nCurrent OpenUI program: (empty — starting fresh)"}`;

  const response = await fetch(museEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${museKey}`,
    },
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
    body: JSON.stringify({
      model: "muse-ember-1.1",
      temperature: 0.25,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
    }),
  });

  if (!response.ok) return null;
  const payload = await response.json().catch(() => null);
  const raw = payload?.choices?.[0]?.message?.content;
  if (typeof raw !== "string" || !raw.trim()) return null;

  const cleaned = raw
    .trim()
    .replace(/^```(?:openui|openui-lang|text)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  if (!cleaned.includes("AtelierBoard(")) return null;

  // Validate against the fixed library schema so hallucinated components never reach the user.
  const parsed = atelierParser.parse(cleaned);
  const fatalErrors = (parsed.meta?.errors ?? []).filter(
    (err) => err.severity !== "warning",
  );
  if (fatalErrors.length > 0 || !parsed.root) return null;

  return {
    openui: cleaned,
    reply: "Composed your updated studio directly with Muse + OpenUI Lang.",
  };
}
