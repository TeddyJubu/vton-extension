import { createParser } from "@openuidev/react-lang";
import { stylistLibrary } from "./library";
import { museEndpoint, readKey } from "./render";
import type {
  StylistLiveContext,
  StylistToolKind,
} from "./stylist-types";
import { detectThemeIntent, type StudioThemeConfig } from "./theme";

export interface StylistChip {
  label: string;
  prompt: string;
  tool: StylistToolKind;
}

export const toolTitles = {
  FitCritique: "Fit feedback",
  StylingRecipe: "Remix this look",
  OutfitCompare: "Compare clothes",
  LookCompareStrip: "Compare try-ons",
  SheetPieceExtractor: "Extract outfit pieces",
  PalettePreview: "Studio palette",
} satisfies Record<StylistToolKind, string>;

export interface StylistTurnResult {
  tool: StylistToolKind;
  openui: string;
  summary: string;
  themePreview?: StudioThemeConfig;
  usedLiveLlm?: boolean;
}

const stylistParser = createParser(
  stylistLibrary.toJSONSchema(),
  stylistLibrary.root,
);

const q = (v: string) => JSON.stringify(v);

function serializeVal(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "string") return q(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `[${v.map(serializeVal).join(", ")}]`;
  if (typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>).filter(
      ([, val]) => val !== undefined,
    );
    return `{${entries.map(([k, val]) => `${q(k)}: ${serializeVal(val)}`).join(", ")}}`;
  }
  return "null";
}

function formatArgs(args: Array<string | undefined>): string {
  const out = [...args];
  while (out.length > 0 && out[out.length - 1] === undefined) out.pop();
  return out.map((a) => (a === undefined ? "null" : a)).join(", ");
}

/**
 * Generates 3–4 calm, state-aware zero-typing chips shown when opening ✨ / ⌘K.
 */
export function buildStylistChips(live: StylistLiveContext): StylistChip[] {
  const chips: StylistChip[] = [];

  if (live.result) {
    chips.push({
      label: toolTitles.FitCritique,
      prompt: "Critique the fit, drape, and occasion vibe of this look",
      tool: "FitCritique",
    });
    chips.push({
      label: toolTitles.StylingRecipe,
      prompt: "Remix this look",
      tool: "StylingRecipe",
    });
  }

  if (live.items.length >= 2) {
    chips.push({
      label: toolTitles.OutfitCompare,
      prompt: "Compare my saved clothes and pick the best one",
      tool: "OutfitCompare",
    });
  }

  if (live.generations.length >= 2) {
    chips.push({
      label: `Compare ${live.generations.length} try-ons`,
      prompt: "Compare my recent try-on looks side by side",
      tool: "LookCompareStrip",
    });
  }

  if (live.items.length >= 1) {
    chips.push({
      label: "Extract outfit pieces",
      prompt: "Extract separate pieces from my selected outfit photo",
      tool: "SheetPieceExtractor",
    });
  }

  if (!live.result) {
    chips.push({
      label: "Build styling recipe",
      prompt: "Help me tune an evening remix styling recipe",
      tool: "StylingRecipe",
    });
  }

  chips.push({
    label: live.outfitAccent ? "Match dress colors" : "Studio theme",
    prompt: live.outfitAccent
      ? "Match the studio colors to my outfit"
      : "Open studio theme & palette preview",
    tool: "PalettePreview",
  });

  // Deduplicate by tool and keep crisp count (max 4).
  const seen = new Set<StylistToolKind>();
  return chips
    .filter((chip) => {
      if (seen.has(chip.tool)) return false;
      seen.add(chip.tool);
      return true;
    })
    .slice(0, 4);
}

function extractOccasion(prompt: string): string {
  const match = prompt.match(
    /\b(?:for\s+(?:a|an|the)?\s*)([a-z0-9\s'-]{3,36}?)(?:[?.!,]|$|\band\b|\bwith\b|\bsuggest\b)/i,
  );
  if (match?.[1]) {
    const cleaned = match[1].trim();
    if (cleaned.length >= 3) return cleaned;
  }
  if (/wedding/i.test(prompt)) return "garden wedding";
  if (/date|dinner|evening|cocktail|gala|party/i.test(prompt))
    return "evening dinner";
  if (/office|work|interview|meeting/i.test(prompt)) return "smart office";
  if (/beach|vacation|summer|brunch/i.test(prompt)) return "summer brunch";
  return "everyday wear";
}

function classifyTool(
  prompt: string,
  live: StylistLiveContext,
): StylistToolKind {
  const lower = prompt.toLowerCase();

  // 1. Theme / palette
  if (
    detectThemeIntent(prompt, live.theme) ||
    /\b(palette|theme|dark\s*mode|light\s*mode|paint\s+studio|studio\s+color)\b/i.test(
      lower,
    )
  ) {
    return "PalettePreview";
  }

  // 2. Session look history comparison
  if (
    /\b(recent\s*(tries|looks|edits)|last\s*\d*\s*(tries|looks|renders)|history|versions|compare\s+my\s+(last|recent|previous)|compare\s+(?:\d+\s+)?try-?ons)\b/i.test(
      lower,
    )
  ) {
    return "LookCompareStrip";
  }

  // 3. Piece extractor
  if (
    /\b(extract|isolate|split|separate\s+piece|pull\s+the|cutout|shop\s+the\s+look|inventory)\b/i.test(
      lower,
    )
  ) {
    return "SheetPieceExtractor";
  }

  // 4. Cross-store outfit comparison
  if (
    /\b(compare|which\s+(dress|one|outfit|item|clothes)|best\s+(dress|outfit|option)|rank|versus|\bvs\b|choose\s+between|pick\s+between)\b/i.test(
      lower,
    )
  ) {
    return "OutfitCompare";
  }

  // 5. Styling recipe / remix tweaks
  if (
    /\b(remix|recipe|evening|casual|shorten|lengthen|hem|heels|sandals|jacket|wrap|accessor|jewelry|belt|bag|tweak|adjust|elevate|dress\s+up|dress\s+down|layer)\b/i.test(
      lower,
    )
  ) {
    return "StylingRecipe";
  }

  // 6. Fit & occasion critique (default when a try-on exists or critique words appear)
  if (
    live.result ||
    /\b(fit|critique|drape|proportion|flatter|how\s+does|does\s+this\s+work|wedding|occasion|feedback|analyze|review)\b/i.test(
      lower,
    )
  ) {
    return "FitCritique";
  }

  return live.items.length >= 2 ? "OutfitCompare" : "StylingRecipe";
}

/**
 * Deterministic instant OpenUI Lang 1.0 compiler for all 6 ephemeral micro-tools.
 * Guarantees valid AST, instant streaming, and zero-latency responsiveness.
 */
export function composeStylistTool(
  prompt: string,
  live: StylistLiveContext,
  shortcut?: StylistToolKind,
): StylistTurnResult {
  const cleanPrompt = prompt.trim() || "Critique my current look";
  const tool = shortcut ?? classifyTool(cleanPrompt, live);
  const occasion = extractOccasion(cleanPrompt);

  switch (tool) {
    case "FitCritique": {
      const hasLook = Boolean(live.result || live.model);
      const remixOptions = [
        {
          id: "heels",
          label: "Gold strappy heels",
          instruction: "Add warm metallic gold strappy heeled sandals",
        },
        {
          id: "wrap",
          label: "Ivory linen wrap",
          instruction: "Drape a lightweight ivory linen shawl over the shoulders",
        },
        {
          id: "hem",
          label: "Knee-length hem",
          instruction: "Tailor the hemline cleanly to just above the knee",
        },
        {
          id: "jewelry",
          label: "Minimal gold hoops",
          instruction: "Add subtle sculpted gold hoop earrings and a slim bracelet",
        },
      ];
      const summary = hasLook
        ? "Check where the hem falls and whether the fabric pulls at the waist."
        : "Add a photo or try on an outfit to get feedback.";

      const openui = [
        `root = StylistToolFrame(${formatArgs([
          q(toolTitles.FitCritique),
          "tool",
          q("OpenUI"),
          serializeVal(["Remix this look", "Compare my clothes"]),
        ])})`,
        `tool = FitCritique(${formatArgs([
          q("What to look for"),
          q(summary),
          "[]",
          serializeVal(remixOptions),
          q(occasion),
          String(Boolean(live.hasKeys.muse && (live.result || live.model))),
        ])})`,
      ].join("\n");

      return { tool, openui, summary };
    }

    case "OutfitCompare": {
      const count = Math.min(live.items.length, 4);
      const recommendation =
        count >= 2
          ? "Choose a piece to try on."
          : "Save at least two pieces to compare them.";

      const openui = [
        `root = StylistToolFrame(${formatArgs([
          q(toolTitles.OutfitCompare),
          "tool",
          q("OpenUI"),
          serializeVal(["Extract outfit pieces", "Fit feedback"]),
        ])})`,
        `tool = OutfitCompare(${formatArgs([
          q(`Best for ${occasion}`),
          q(occasion),
          q(recommendation),
          "0",
          "[]",
          String(Boolean(live.hasKeys.muse && count >= 2)),
        ])})`,
      ].join("\n");

      return { tool, openui, summary: recommendation };
    }

    case "StylingRecipe": {
      const controls = [
        {
          id: "vibe",
          label: "Mood",
          kind: "choice",
          options: ["Editorial", "Evening", "Minimal", "Relaxed"],
          defaultValue: shortcut
            ? undefined
            : /evening|dinner|party|gala/i.test(cleanPrompt)
              ? "Evening"
              : /casual|relaxed|day/i.test(cleanPrompt)
                ? "Relaxed"
                : undefined,
          instructionTemplate: "Shift the overall styling mood toward {value}",
        },
        {
          id: "hem",
          label: "Hemline",
          kind: "choice",
          options: ["Keep length", "Midi", "Knee", "Mini"],
          defaultValue: "Keep length",
          instructionTemplate: "Tailor garment hemline to {value}",
        },
        {
          id: "gold",
          label: "Gold jewelry",
          kind: "toggle",
          instructionTemplate: "Add delicate sculpted gold jewelry accents",
        },
        {
          id: "outerwear",
          label: "Cropped blazer",
          kind: "toggle",
          instructionTemplate:
            "Layer a tailored cropped structured blazer cleanly over the shoulders",
        },
        {
          id: "footwear",
          label: "Strappy heels",
          kind: "toggle",
          instructionTemplate: "Pair with sleek minimalist strappy heels",
        },
      ];

      const openui = [
        `root = StylistToolFrame(${formatArgs([
          q(toolTitles.StylingRecipe),
          "tool",
          q("OpenUI"),
          serializeVal(["Fit feedback", "Compare try-ons"]),
        ])})`,
        `tool = StylingRecipe(${formatArgs([
          q("Remix"),
          q(cleanPrompt),
          serializeVal(controls),
        ])})`,
      ].join("\n");

      return {
        tool,
        openui,
        summary: "Choose a mood or add a styling note.",
      };
    }

    case "SheetPieceExtractor": {
      const selectedIdx = live.selected[0]
        ? Math.max(
            0,
            live.items.findIndex((i) => i.id === live.selected[0]?.id),
          )
        : 0;
      const focusMatch = cleanPrompt.match(
        /\b(jacket|coat|dress|boots|shoes|bag|handbag|belt|hat|scarf|sunglasses|pants|skirt|top)\b/i,
      );

      const openui = [
        `root = StylistToolFrame(${formatArgs([
          q(toolTitles.SheetPieceExtractor),
          "tool",
          q("OpenUI"),
          serializeVal(["Compare my clothes", "Remix this look"]),
        ])})`,
        `tool = SheetPieceExtractor(${formatArgs([
          q("Shop the look"),
          String(selectedIdx),
          focusMatch?.[1] ? q(focusMatch[1]) : undefined,
        ])})`,
      ].join("\n");

      return {
        tool,
        openui,
        summary: "Scan a saved outfit photo and isolate individual pieces.",
      };
    }

    case "LookCompareStrip": {
      const note =
        live.generations.length >= 2
          ? "Drag the divider to compare."
          : "Try on two looks to compare them here.";

      const openui = [
        `root = StylistToolFrame(${formatArgs([
          q(toolTitles.LookCompareStrip),
          "tool",
          q("OpenUI"),
          serializeVal(["Fit feedback", "Remix this look"]),
        ])})`,
        `tool = LookCompareStrip(${formatArgs([
          q("Recent try-on looks"),
          q(note),
          "true",
        ])})`,
      ].join("\n");

      return { tool, openui, summary: note };
    }

    case "PalettePreview": {
      const detected =
        detectThemeIntent(cleanPrompt, live.theme) ?? live.theme;
      const note = detected.matchOutfit
        ? "Tinting the studio subtly from your active outfit."
        : `Previewing ${detected.label ?? detected.accent} (${detected.mode}). Revert anytime in one click.`;

      const openui = [
        `root = StylistToolFrame(${formatArgs([
          q(toolTitles.PalettePreview),
          "tool",
          q("OpenUI"),
          serializeVal(["Fit feedback", "Compare my clothes"]),
        ])})`,
        `tool = PalettePreview(${formatArgs([
          q(detected.mode),
          q(detected.accent),
          detected.customHex ? q(detected.customHex) : undefined,
          detected.label ? q(detected.label) : undefined,
          detected.matchOutfit ? "true" : "false",
          q(note),
        ])})`,
      ].join("\n");

      return {
        tool,
        openui,
        summary: note,
        themePreview: detected,
      };
    }
  }
}

const OPENUI_SYSTEM_PROMPT = `You emit ONLY valid OpenUI Lang 1.0 (no markdown fences, no prose) for a narrow 360px Virtual Try-On Chrome Side Panel Stylist Sheet.
Root MUST be:
root = StylistToolFrame(toolTitle, tool, badge, followUpChips)
tool = StylingRecipe(title, baseIntent, controls, subtitle, initialPrompt)
Use one choice with up to four short options first, followed by at most four optional refinements.
Each control has id, label, kind ("choice" or "toggle"), options for choices, and instructionTemplate (use {value} for a choice).
Only set defaultValue on the first choice when the user explicitly requested that option.`;

/**
 * Optionally asks Muse Ember 1.1 to synthesize tailored OpenUI Lang copy/props,
 * validates strictly against stylistLibrary's AST parser, and falls back
 * seamlessly to the deterministic compiler on any error or missing key.
 */
export async function composeStylistWithMuse(
  prompt: string,
  live: StylistLiveContext,
  signal: AbortSignal,
): Promise<StylistTurnResult> {
  const fallback = composeStylistTool(prompt, live);
  const museKey = await readKey("muse").catch(() => "");
  if (!museKey) return fallback;

  try {
    const contextSummary = JSON.stringify({
      hasModel: Boolean(live.model),
      hasResult: Boolean(live.result),
      savedClothesCount: live.items.length,
      selectedClothesCount: live.selected.length,
      generationsCount: live.generations.length,
      currentTheme: live.theme,
      recentHumanChanges: live.recentChanges.slice(-5).map((d) => ({
        label: d.label,
        key: d.key,
        value: d.value,
      })),
    });

    const response = await fetch(museEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${museKey}`,
      },
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      body: JSON.stringify({
        model: "muse-ember-1.1",
        temperature: 0.4,
        messages: [
          { role: "system", content: OPENUI_SYSTEM_PROMPT },
          {
            role: "user",
            content: `Studio state: ${contextSummary}\nUser request: ${prompt}\nEmit valid OpenUI Lang only.`,
          },
        ],
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });

    if (!response.ok) return fallback;
    const data = await response.json().catch(() => null);
    const rawContent: unknown = data?.choices?.[0]?.message?.content;
    if (typeof rawContent !== "string") return fallback;

    const cleaned = rawContent
      .trim()
      .replace(/^```(?:openui|txt|text)?\s*/i, "")
      .replace(/\s*```$/, "");

    const parsed = stylistParser.parse(cleaned);
    const fatalErrors = (parsed.meta?.errors ?? []).filter(
      (err: { severity?: string }) => err.severity !== "warning",
    );
    const tool = parsed.root?.props.tool;
    if (
      fatalErrors.length > 0 || parsed.meta.incomplete ||
      !tool || typeof tool !== "object" ||
      !("typeName" in tool) || tool.typeName !== fallback.tool
    ) return fallback;

    return {
      ...fallback,
      openui: cleaned,
      usedLiveLlm: true,
    };
  } catch {
    return fallback;
  }
}
