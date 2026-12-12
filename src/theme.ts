export type ThemeMode = "light" | "dark";

export const ACCENT_PRESETS = [
  "neutral",
  "violet",
  "blue",
  "green",
  "amber",
  "orange",
  "coral",
  "rose",
] as const;

export type AccentPreset = (typeof ACCENT_PRESETS)[number];

export interface StudioThemeConfig {
  mode: ThemeMode;
  accent: AccentPreset;
  /** Optional custom hex color (e.g. "#d97757") painted by the user or AI. */
  customHex?: string;
  /** Optional friendly name for the palette (e.g. "Editorial Terracotta"). */
  label?: string;
  /** When true, tint the studio background using the model's outfit color. */
  matchOutfit?: boolean;
}

export const DEFAULT_THEME: StudioThemeConfig = {
  mode: "light",
  accent: "neutral",
  label: "Atelier Studio",
  matchOutfit: false,
};

export interface CuratedPalette {
  id: string;
  label: string;
  mode: ThemeMode;
  accent: AccentPreset;
  swatch: string;
  customHex?: string;
}

export const CURATED_PALETTES: CuratedPalette[] = [
  {
    id: "atelier-ivory",
    label: "Ivory Ink",
    mode: "light",
    accent: "neutral",
    swatch: "#2c2e33",
  },
  {
    id: "editorial-rose",
    label: "Editorial Rose",
    mode: "light",
    accent: "rose",
    swatch: "#ed4e9d",
  },
  {
    id: "cobalt-studio",
    label: "Cobalt",
    mode: "light",
    accent: "blue",
    swatch: "#0562ef",
  },
  {
    id: "sage-atelier",
    label: "Sage Silk",
    mode: "light",
    accent: "green",
    swatch: "#0db879",
  },
  {
    id: "terracotta-warm",
    label: "Terracotta",
    mode: "light",
    accent: "coral",
    swatch: "#d96b43",
    customHex: "#d96b43",
  },
  {
    id: "midnight-violet",
    label: "Midnight Violet",
    mode: "dark",
    accent: "violet",
    swatch: "#8b68ff",
  },
  {
    id: "obsidian-gold",
    label: "Obsidian Gold",
    mode: "dark",
    accent: "amber",
    swatch: "#eab308",
    customHex: "#eab308",
  },
  {
    id: "noir-rose",
    label: "Noir Rose",
    mode: "dark",
    accent: "rose",
    swatch: "#ff7ab8",
  },
];

const THEME_STORAGE_KEY = "atelier.theme";
const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function normalizeHex(input?: string): string | undefined {
  if (!input) return undefined;
  const trimmed = input.trim();
  if (!HEX_RE.test(trimmed)) return undefined;
  if (trimmed.length === 4) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return trimmed.toLowerCase();
}

function hexToRgb(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Pick white or dark ink for maximum contrast on top of an accent fill. */
export function contrastInkForHex(hex: string): string {
  const lum = relativeLuminance(hexToRgb(hex));
  return lum > 0.42 ? "#16181d" : "#ffffff";
}

export function applyStudioTheme(theme: StudioThemeConfig) {
  const root = document.documentElement;
  root.dataset.theme = theme.mode;
  root.dataset.accent = theme.accent;

  const customHex = normalizeHex(theme.customHex);
  const customProps = [
    "--accent",
    "--accent-strong",
    "--accent-subtle",
    "--accent-foreground",
    "--control-on",
    "--control-fill",
    "--control-glyph",
    "--atelier-accent",
    "--atelier-accent-strong",
    "--atelier-accent-soft",
    "--atelier-accent-ink",
  ];

  if (customHex) {
    const ink = contrastInkForHex(customHex);
    const strong =
      theme.mode === "dark"
        ? `color-mix(in oklab, ${customHex} 82%, white)`
        : `color-mix(in oklab, ${customHex} 84%, black)`;
    const subtle =
      theme.mode === "dark"
        ? `color-mix(in oklab, ${customHex} 22%, transparent)`
        : `color-mix(in oklab, ${customHex} 14%, transparent)`;
    root.style.setProperty("--accent", customHex);
    root.style.setProperty("--accent-strong", strong);
    root.style.setProperty("--accent-subtle", subtle);
    root.style.setProperty("--accent-foreground", ink);
    root.style.setProperty("--control-on", customHex);
    root.style.setProperty("--control-fill", customHex);
    root.style.setProperty("--control-glyph", ink);
    root.style.setProperty("--atelier-accent", customHex);
    root.style.setProperty("--atelier-accent-strong", strong);
    root.style.setProperty("--atelier-accent-soft", subtle);
    root.style.setProperty("--atelier-accent-ink", ink);
  } else {
    for (const prop of customProps) root.style.removeProperty(prop);
  }
}

export async function loadSavedTheme(): Promise<StudioThemeConfig> {
  try {
    const stored = await chrome.storage.local.get(THEME_STORAGE_KEY);
    const raw = stored[THEME_STORAGE_KEY];
    if (raw && typeof raw === "object") {
      const candidate = raw as Partial<StudioThemeConfig>;
      const mode: ThemeMode = candidate.mode === "dark" ? "dark" : "light";
      const accent: AccentPreset = ACCENT_PRESETS.includes(
        candidate.accent as AccentPreset,
      )
        ? (candidate.accent as AccentPreset)
        : "neutral";
      return {
        mode,
        accent,
        customHex: normalizeHex(candidate.customHex),
        label:
          typeof candidate.label === "string"
            ? candidate.label
            : DEFAULT_THEME.label,
        matchOutfit: Boolean(candidate.matchOutfit),
      };
    }
  } catch {
    // Storage may be unavailable in non-extension contexts; fall back cleanly.
  }
  return DEFAULT_THEME;
}

export async function saveTheme(theme: StudioThemeConfig): Promise<void> {
  try {
    await chrome.storage.local.set({ [THEME_STORAGE_KEY]: theme });
  } catch {
    // Non-fatal in preview/test environments without storage.
  }
}

const COLOR_KEYWORDS: Array<{
  pattern: RegExp;
  accent: AccentPreset;
  customHex?: string;
  label: string;
}> = [
  {
    pattern: /\b(terracotta|rust|clay|burnt\s*orange|sienna)\b/i,
    accent: "coral",
    customHex: "#d96b43",
    label: "Terracotta",
  },
  {
    pattern: /\b(gold|champagne|brass|ochre)\b/i,
    accent: "amber",
    customHex: "#d4a017",
    label: "Champagne Gold",
  },
  {
    pattern: /\b(teal|cyan|aqua|turquoise)\b/i,
    accent: "green",
    customHex: "#0d9488",
    label: "Atelier Teal",
  },
  {
    pattern: /\b(indigo|navy|midnight\s*blue)\b/i,
    accent: "violet",
    customHex: "#4f46e5",
    label: "Midnight Indigo",
  },
  {
    pattern: /\b(burgundy|wine|crimson|maroon|plum)\b/i,
    accent: "rose",
    customHex: "#9f1239",
    label: "Velvet Burgundy",
  },
  {
    pattern: /\b(rose|pink|blush|magenta|berry|fuchsia)\b/i,
    accent: "rose",
    label: "Editorial Rose",
  },
  {
    pattern: /\b(violet|purple|lavender|lilac|amethyst)\b/i,
    accent: "violet",
    label: "Studio Violet",
  },
  {
    pattern: /\b(blue|cobalt|azure|sky|sapphire)\b/i,
    accent: "blue",
    label: "Cobalt",
  },
  {
    pattern: /\b(green|sage|emerald|olive|mint|forest)\b/i,
    accent: "green",
    label: "Sage Silk",
  },
  {
    pattern: /\b(amber|yellow|honey|sun|warm\s*gold)\b/i,
    accent: "amber",
    label: "Warm Amber",
  },
  {
    pattern: /\b(orange|peach|apricot|tangerine)\b/i,
    accent: "orange",
    label: "Apricot",
  },
  {
    pattern: /\b(coral|red|salmon|vermilion|scarlet)\b/i,
    accent: "coral",
    label: "Editorial Coral",
  },
  {
    pattern: /\b(neutral|monochrome|minimal|black|white|ivory|slate|gray|grey)\b/i,
    accent: "neutral",
    label: "Monochrome Ink",
  },
];

/** Extracts theme/color intent from a user message, if any. */
export function detectThemeIntent(
  prompt: string,
  current: StudioThemeConfig,
): StudioThemeConfig | null {
  const lower = prompt.toLowerCase();
  const hexMatch = prompt.match(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/i);
  const asksDark =
    /\b(dark|obsidian|noir|midnight|night\s*mode)\b/i.test(lower);
  const asksLight =
    /\b(light\s*(mode|theme)?|bright|day\s*mode|ivory|make\s+it\s+light|go\s+light|switch\s+to\s+light)\b/i.test(
      lower,
    );
  const asksMatchOutfit =
    /\b(match\s+(my\s+)?(outfit|photo|clothes|dress)|outfit\s+color|auto\s*tint)\b/i.test(
      lower,
    );
  const colorHint = COLOR_KEYWORDS.find((entry) => entry.pattern.test(lower));
  const explicitlyStylingUi =
    /\b(paint|color|colour|theme|palette|accent|tint|vibe|aesthetic|dark|light|mode|swatch)\b/i.test(
      lower,
    );

  if (!hexMatch && !asksDark && !asksLight && !asksMatchOutfit) {
    if (!colorHint || !explicitlyStylingUi) return null;
  }

  const mode: ThemeMode = asksDark
    ? "dark"
    : asksLight
      ? "light"
      : current.mode;

  if (hexMatch) {
    const hex = normalizeHex(hexMatch[0]);
    return {
      mode,
      accent: colorHint?.accent ?? "neutral",
      customHex: hex,
      label: `Custom ${hex?.toUpperCase()}`,
      matchOutfit: false,
    };
  }

  if (asksMatchOutfit) {
    return {
      ...current,
      mode,
      matchOutfit: true,
      customHex: undefined,
      label: "Outfit Adaptive",
    };
  }

  if (colorHint) {
    return {
      mode,
      accent: colorHint.accent,
      customHex: colorHint.customHex,
      label: mode === "dark" ? `${colorHint.label} Dark` : colorHint.label,
      matchOutfit: false,
    };
  }

  return {
    ...current,
    mode,
    label: mode === "dark" ? "Obsidian Studio" : "Atelier Studio",
  };
}
