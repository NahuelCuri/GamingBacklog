import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { LIBRARY_KEYS } from "./libraries";
import { DEFAULT_PALETTE, NEUTRAL, PALETTES, libraryColors, paletteCss } from "./palettes";

/** WCAG 2 contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// The light neutrals are read from the stylesheet so the two can't drift apart.
const css = readFileSync(resolve(__dirname, "../app/globals.css"), "utf8");
const lightBlock = /^:root\[data-theme="light"\] \{([^}]*)\}/m.exec(css)?.[1] ?? "";

const darkBlock = /^:root \{([^}]*)\}/m.exec(css)?.[1] ?? "";

function token(block: string, name: string): string {
  const value = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`).exec(block)?.[1];
  if (!value) throw new Error(`no --${name} in globals.css`);
  return value;
}

const lightNeutral = (name: string) => token(lightBlock, name);

const lightGrounds = [lightNeutral("bg"), lightNeutral("card")];

describe("contrast", () => {
  it("measures the WCAG ratio", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  it("keeps the shared light text readable", () => {
    for (const ground of lightGrounds) {
      expect(contrast(lightNeutral("muted"), ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(lightNeutral("text"), ground)).toBeGreaterThanOrEqual(7);
      expect(contrast(lightNeutral("neg"), ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(lightNeutral("note"), ground)).toBeGreaterThanOrEqual(4.5);
    }
  });

  describe.each(PALETTES)("$key", ({ dark, light }) => {
    it("is readable in dark", () => {
      for (const ground of [dark.bg, dark.card]) {
        for (const color of [dark.accent, dark.accent2, dark.muted]) {
          expect(contrast(color, ground)).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrast(dark.text, ground)).toBeGreaterThanOrEqual(7);
        expect(contrast(dark.accent3, ground)).toBeGreaterThanOrEqual(3);
        expect(contrast(dark.accent4, ground)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(dark.onAccent, dark.accent)).toBeGreaterThanOrEqual(4.5);
    });

    it("is readable in light", () => {
      for (const ground of lightGrounds) {
        expect(contrast(light.accent, ground)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(light.accent2, ground)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(light.accent3, ground)).toBeGreaterThanOrEqual(3);
        expect(contrast(light.accent4, ground)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(light.onAccent, light.accent)).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe("palettes", () => {
  const keys = PALETTES.map((p) => p.key);

  it("has unique keys", () => {
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("has an existing default for every library", () => {
    for (const library of LIBRARY_KEYS) expect(keys).toContain(DEFAULT_PALETTE[library]);
  });

  it("keeps the dark accent for the library button, which stays dark in light mode", () => {
    const fabBg = lightNeutral("fab-bg");
    for (const { key, dark } of PALETTES) {
      expect(paletteCss()).toMatch(new RegExp(`:root\\[data-theme="light"\\] \\[data-palette="${key}"\\]\\{[^}]*--fab-accent:${dark.accent}`));
      expect(contrast(dark.accent, fabBg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("writes a dark and a light rule for every palette", () => {
    const out = paletteCss();
    for (const key of keys) {
      const at = `[data-palette="${key}"]`;
      for (const root of [':root:not([data-theme="light"])', ':root[data-theme="light"]']) {
        expect(out).toContain(`${root}${at}, ${root} ${at}{--`);
      }
    }
  });
});

describe("library colours", () => {
  it("has the same neutrals as the stylesheet", () => {
    expect(NEUTRAL.dark).toEqual({ bg: token(darkBlock, "bg"), accent: token(darkBlock, "accent") });
    const noLibrary = /^:root\[data-theme="light"\]:not\(\[data-collection\]\) \{([^}]*)\}/m.exec(css)?.[1] ?? "";
    expect(NEUTRAL.light).toEqual({ bg: lightNeutral("bg"), accent: token(noLibrary, "accent") });
  });

  it("follows the chosen palette and the theme", () => {
    const chosen = { ...DEFAULT_PALETTE, games: "pink" } as const;
    const pink = PALETTES.find((p) => p.key === "pink")!;
    expect(libraryColors(chosen, "dark").games).toEqual({ accent: pink.dark.accent, onDark: pink.dark.accent, bg: pink.dark.bg });
    expect(libraryColors(chosen, "light").games).toEqual({ accent: pink.light.accent, onDark: pink.dark.accent, bg: NEUTRAL.light.bg });
  });

  // A fixed colour here would not move with the palette. oklch() category colours are meant to stay.
  it("are written nowhere else in the library configs and logic", () => {
    const root = resolve(__dirname, "..");
    const sources = (dir: string) =>
      readdirSync(resolve(root, dir))
        .filter((f) => f.endsWith(".ts") && !f.includes(".test."))
        .map((f) => `${dir}/${f}`);
    for (const file of [...sources("config/collections"), "config/libraries.ts", ...sources("lib/collection")]) {
      const fixed = readFileSync(resolve(root, file), "utf8").match(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b|rgba?\(/gi);
      expect(fixed, file).toBeNull();
    }
  });
});
