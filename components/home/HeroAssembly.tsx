"use client";

import { useEffect, useRef } from "react";

import type { PageContent } from "@/lib/cms/registry";
import Link from "next/link";
import { homeHref } from "@/lib/nav";
import { useReducedMotion } from "@/lib/use-reduced-motion";

// The product, taken apart. Each labelled layer is also a link to the part of
// the page that proves it, so the picture doubles as navigation.
const LAYERS = [
  { label: "Interface", section: "works" },
  { label: "API", section: "services" },
  { label: "Database", section: "toolbox" },
  { label: "Deploy", section: "process" },
] as const;

const PLATE_TONES = ["accent", "card", "mid", "ink", "card"] as const;

/**
 * Hero picture. After first paint and when the browser is idle, the three.js
 * scene loads, arrives assembled and comes apart once: drag turns it, hover
 * lifts a layer, scrolling puts it back together. The server also sends a
 * static CSS stack and the four links, shown only without JavaScript or WebGL.
 */
const HeroAssembly = ({ show, className }: { show: PageContent<"home">["visibility"]; className?: string }) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    let cancelled = false;
    let cleanup: (() => void) | undefined;
    const labels = Array.from(wrap.querySelectorAll<HTMLElement>("[data-layer]"));

    const start = async () => {
      try {
        const { mountAssembly } = await import("./hero-assembly-scene");
        if (cancelled) return;
        cleanup = mountAssembly(wrap, canvas, {
          labels,
          reduceMotion,
          onSelect: (index) => {
            const target = document.getElementById(LAYERS[index].section);
            if (target) target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
            else labels[index].click();
          },
        });
      } catch (error) {
        // No WebGL, or the chunk failed to load: show the static stack, which is a complete hero.
        wrap.setAttribute("data-fallback", "");
        console.warn("Hero 3D scene unavailable, keeping the static picture.", error);
      }
    };

    // A slow or stalled chunk must not leave the hero empty: show the static stack meanwhile.
    const slow = window.setTimeout(() => {
      if (!wrap.hasAttribute("data-ready")) wrap.setAttribute("data-fallback", "");
    }, 4000);

    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(start, { timeout: 1500 })
      : window.setTimeout(start, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(slow);
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
      cleanup?.();
    };
  }, [reduceMotion]);

  return (
    <div ref={wrapRef} className={`assembly ${className ?? ""}`}>
      <div aria-hidden="true" className="assembly-static">
        <div className="assembly-iso">
          {PLATE_TONES.map((tone, i) => (
            <span key={i} data-tone={tone} style={{ "--z": 2 - i } as React.CSSProperties} />
          ))}
        </div>
      </div>
      <canvas ref={canvasRef} aria-hidden="true" className="assembly-canvas" />
      <ul aria-label="What I build, layer by layer" className="assembly-labels">
        {LAYERS.map((layer, i) => (
          <li key={layer.label}>
            <Link href={homeHref(`#${layer.section}`, show)} data-layer style={{ top: `calc(24% + ${i} * max(15%, 24px))` }}>
              <span aria-hidden="true" className="assembly-n">
                {i + 1}
              </span>
              {layer.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default HeroAssembly;
