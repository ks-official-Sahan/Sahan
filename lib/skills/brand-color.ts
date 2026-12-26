import type { CSSProperties } from "react";

import type { Skill } from "@/types/skills";

/** The chip surfaces glyphs sit on (--b-chip in style/globals.css): the least contrast of any card. */
const SURFACE = { light: "#dcdcd7", dark: "#26272a" } as const;
/** WCAG 1.4.11: a graphic needed to understand the content. */
const MIN_CONTRAST = 3;

type Rgb = [number, number, number];

function parse(hex: string): Rgb | null {
  // The CMS also takes an alpha part; a fully opaque one (#rgbf, #rrggbbff) says nothing more than the colour.
  const match = /^#(?:([\da-f]{3})f?|([\da-f]{6})(?:ff)?)$/i.exec(hex.trim());
  const digits = match?.[1] ?? match?.[2];
  if (!digits) return null;
  const full = digits.length === 3 ? [...digits].map((c) => c + c).join("") : digits;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) return 1;
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

/** A brand colour, moved toward black (light theme) or white (dark) only as far as it takes to be seen. */
export function readableBrand(color: string, theme: keyof typeof SURFACE): string {
  const rgb = parse(color);
  if (!rgb) return color; // not an opaque hex colour: leave it alone
  const end = theme === "light" ? 0 : 255;
  for (let step = 0; step <= 20; step++) {
    const mixed = `#${rgb.map((v) => Math.round(v + (end - v) * (step / 20)).toString(16).padStart(2, "0")).join("")}`;
    if (contrast(mixed, SURFACE[theme]) >= MIN_CONTRAST) return mixed;
  }
  return color;
}

/**
 * Brand colours as CSS variables (light and dark), so server and client markup
 * match and Tailwind's `dark:` variant does the switching.
 */
export function skillVars(skill: Pick<Skill, "baseColor">): CSSProperties {
  const light = readableBrand(skill.baseColor.light, "light");
  const dark = readableBrand(skill.baseColor.dark, "dark");
  return { "--skill-light": light, "--skill-dark": dark, "--skill-light-tint": `${light}2e`, "--skill-dark-tint": `${dark}2e` } as CSSProperties;
}
