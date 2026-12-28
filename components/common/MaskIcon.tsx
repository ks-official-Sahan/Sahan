import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

/**
 * A monochrome SVG file painted in the current text colour through a CSS
 * mask, so it follows the theme like an inline `fill-current` icon while the
 * file itself is downloaded once and cached (instead of the SVG markup being
 * repeated in every page's HTML, RSC payload and client bundle). Decorative:
 * the surrounding label names the thing.
 */
export default function MaskIcon({ src, size, className }: { src: string; size?: number; className?: string }) {
  // Only the file differs per icon; the fixed mask rules live in `.mask-icon` (style/globals.css), not in every icon's HTML.
  const style = { width: size, height: size, "--mask-icon": `url("${src}")` } as CSSProperties;
  return <span aria-hidden="true" className={cn("mask-icon inline-block shrink-0 bg-current", className)} style={style} />;
}
