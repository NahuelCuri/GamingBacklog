// The colour palettes a library can use. The only copy of these values:
// paletteCss() turns them into the CSS that app/layout.tsx renders.
// The neutral light ramp is shared and lives in app/globals.css.

import { LIBRARY_KEYS, type LibraryKey } from "@/config/libraries";
import type { ThemeMode } from "@/lib/theme";

export type PaletteKey = "mint" | "sand" | "iris" | "sky" | "teal" | "pink" | "gold" | "graphite";

type Token =
  | "bg" | "surface" | "card" | "topchip" | "inset" | "chip" | "chip2"
  | "text" | "text2" | "text3" | "muted2" | "muted" | "dim" | "dim2"
  | "accent2" | "accent" | "accent3" | "accent4" | "onAccent";

export type DarkTokens = Record<Token, string>;
export type LightTokens = Pick<DarkTokens, "accent" | "accent2" | "accent3" | "accent4" | "onAccent">;

export interface Palette {
  key: PaletteKey;
  name: string;
  dark: DarkTokens;
  light: LightTokens;
}

export const PALETTES: Palette[] = [
  {
    key: "mint",
    name: "Mint",
    dark: {
      bg: "#0d0f0e", surface: "#121412", card: "#141614", topchip: "#151816", inset: "#0f110f", chip: "#20241f", chip2: "#181b19",
      text: "#e8ebe8", text2: "#c8d6cb", text3: "#b7bfb9", muted2: "#9aa39c", muted: "#8b938d", dim: "#59605b", dim2: "#3a413c",
      accent2: "#c2e6cd", accent: "#9ce6b0", accent3: "#5b9e73", accent4: "#7fb894", onAccent: "#0d0f0e",
    },
    light: { accent: "#28754a", accent2: "#1e5c39", accent3: "#3f8a5e", accent4: "#3a7552", onAccent: "#ffffff" },
  },
  {
    key: "sand",
    name: "Sand",
    dark: {
      bg: "#100d0a", surface: "#16120d", card: "#17130e", topchip: "#181410", inset: "#120f0b", chip: "#241d15", chip2: "#1b160f",
      text: "#ece7e0", text2: "#d8ccbb", text3: "#c3b6a4", muted2: "#a89a86", muted: "#948873", dim: "#6b5f4d", dim2: "#453d30",
      accent2: "#ecdcc2", accent: "#d8b98f", accent3: "#b08a5a", accent4: "#c3a878", onAccent: "#0d0f0e",
    },
    light: { accent: "#8a6028", accent2: "#6d4a1c", accent3: "#a27a45", accent4: "#80633c", onAccent: "#ffffff" },
  },
  {
    key: "iris",
    name: "Iris",
    dark: {
      bg: "#0c0d12", surface: "#12131b", card: "#13141c", topchip: "#14151d", inset: "#0f1016", chip: "#202230", chip2: "#171826",
      text: "#e7e8ef", text2: "#cccedd", text3: "#b7b9cc", muted2: "#9598b0", muted: "#83879c", dim: "#565a72", dim2: "#383b4c",
      accent2: "#cbceef", accent: "#a9aee0", accent3: "#7d82c0", accent4: "#9a9ed0", onAccent: "#0d0f0e",
    },
    light: { accent: "#565cae", accent2: "#434891", accent3: "#7277c4", accent4: "#5f64a6", onAccent: "#ffffff" },
  },
  {
    key: "sky",
    name: "Sky",
    dark: {
      bg: "#0b0e0f", surface: "#111517", card: "#121618", topchip: "#131719", inset: "#0e1213", chip: "#1b2225", chip2: "#151b1d",
      text: "#e6ecec", text2: "#c6d4d5", text3: "#b4c2c3", muted2: "#93a3a4", muted: "#83908f", dim: "#556062", dim2: "#374042",
      accent2: "#c2e4e6", accent: "#8ecfd6", accent3: "#5a9ba3", accent4: "#7fbac1", onAccent: "#0d0f0e",
    },
    light: { accent: "#1f7080", accent2: "#175866", accent3: "#3b8a99", accent4: "#33717d", onAccent: "#ffffff" },
  },
  {
    key: "teal",
    name: "Teal",
    dark: {
      bg: "#0c0e0f", surface: "#0f1213", card: "#14181a", topchip: "#161a1b", inset: "#0c0e0f", chip: "#1d2326", chip2: "#171c1d",
      text: "#e9edee", text2: "#c6cfcc", text3: "#b4bfbc", muted2: "#9aa7a4", muted: "#8a9693", dim: "#5f6b68", dim2: "#343d3f",
      accent2: "#9fd8d1", accent: "#5fb8b0", accent3: "#41877f", accent4: "#70b3ac", onAccent: "#06201e",
    },
    light: { accent: "#28766f", accent2: "#1f6b65", accent3: "#3f8f88", accent4: "#33756f", onAccent: "#ffffff" },
  },
  {
    key: "pink",
    name: "Pink",
    dark: {
      bg: "#110c0f", surface: "#171115", card: "#191317", topchip: "#1a1418", inset: "#130e11", chip: "#281d24", chip2: "#1d161a",
      text: "#efe6eb", text2: "#dccbd4", text3: "#c8b5bf", muted2: "#ae9aa4", muted: "#9a8791", dim: "#6e5d66", dim2: "#473a41",
      accent2: "#f6cfe0", accent: "#f2a3c7", accent3: "#b96a90", accent4: "#d08cad", onAccent: "#0d0f0e",
    },
    light: { accent: "#b03a78", accent2: "#8f2b5f", accent3: "#c65b93", accent4: "#a5487a", onAccent: "#ffffff" },
  },
  {
    key: "gold",
    name: "Gold",
    dark: {
      bg: "#0f0e09", surface: "#14130d", card: "#16150e", topchip: "#17160f", inset: "#11100a", chip: "#242115", chip2: "#1a1810",
      text: "#ecebe1", text2: "#d8d4be", text3: "#c2bda6", muted2: "#a5a089", muted: "#908b75", dim: "#66624f", dim2: "#423f31",
      accent2: "#efe4b4", accent: "#e6cf73", accent3: "#a8954a", accent4: "#c4b266", onAccent: "#0d0f0e",
    },
    light: { accent: "#7d6510", accent2: "#62500c", accent3: "#978032", accent4: "#766329", onAccent: "#ffffff" },
  },
  {
    key: "graphite",
    name: "Graphite",
    dark: {
      bg: "#0d0e0f", surface: "#121415", card: "#141617", topchip: "#151718", inset: "#0f1011", chip: "#202325", chip2: "#181a1c",
      text: "#e8eaeb", text2: "#cbd0d4", text3: "#b8bdc1", muted2: "#9ba0a4", muted: "#8b9094", dim: "#5a5f63", dim2: "#3a3e41",
      accent2: "#dde1e4", accent: "#c6ccd1", accent3: "#868d93", accent4: "#a5acb2", onAccent: "#0d0f0e",
    },
    light: { accent: "#565e64", accent2: "#40474c", accent3: "#767e85", accent4: "#5f676d", onAccent: "#ffffff" },
  },
];

/** For keys read from storage: another version of the app may know other palettes. */
export const isPaletteKey = (v: unknown): v is PaletteKey => PALETTES.some((p) => p.key === v);

/** What each library looks like until the user picks another. */
export const DEFAULT_PALETTE: Record<LibraryKey, PaletteKey> = {
  games: "mint",
  books: "sand",
  movies: "iris",
  expenses: "sky",
  trips: "teal",
};

/** Home, Settings and sign-in: no palette. The same values as app/globals.css. */
export const NEUTRAL: Record<ThemeMode, { bg: string; accent: string }> = {
  dark: { bg: "#0d0f0e", accent: "#d6d8d6" },
  light: { bg: "#f2f4ef", accent: "#7c847e" },
};

/** A library's colours for use outside its own pages, where its CSS tokens don't apply. */
export interface LibraryColors {
  /** For the current theme. */
  accent: string;
  /** The dark accent, for surfaces that stay dark in light mode. */
  onDark: string;
  bg: string;
}

export function libraryColors(palettes: Record<LibraryKey, PaletteKey>, mode: ThemeMode): Record<LibraryKey, LibraryColors> {
  return Object.fromEntries(
    LIBRARY_KEYS.map((library) => {
      const { dark, light } = PALETTES.find((p) => p.key === palettes[library])!;
      const colors: LibraryColors = {
        accent: mode === "dark" ? dark.accent : light.accent,
        onDark: dark.accent,
        bg: mode === "dark" ? dark.bg : NEUTRAL.light.bg,
      };
      return [library, colors];
    }),
  ) as Record<LibraryKey, LibraryColors>;
}

function declarations(tokens: Partial<DarkTokens>): string {
  return Object.entries(tokens)
    .map(([token, value]) => `--${token}:${value}`)
    .join(";");
}

/**
 * A dark and a light rule per palette. Each matches data-palette on <html> or on
 * any element inside it, so a part of the page can preview another palette.
 */
export function paletteCss(): string {
  return PALETTES.flatMap(({ key, dark, light }) => {
    const at = `[data-palette="${key}"]`;
    const inDark = ':root:not([data-theme="light"])';
    const inLight = ':root[data-theme="light"]';
    return [
      `${inDark}${at}, ${inDark} ${at}{${declarations(dark)}}`,
      `${inLight}${at}, ${inLight} ${at}{${declarations(light)};--fab-accent:${dark.accent}}`,
    ];
  }).join("\n");
}
