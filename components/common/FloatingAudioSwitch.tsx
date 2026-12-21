"use client";
import React, { useEffect, useRef } from "react";
import { useAudio } from "@/context/AudioContext";

const SIZE = 28;
const POINTS = 3;
const AMPLITUDE = 10;
const SPEED = 0.3;
const BASELINE = 14;

/** The wave outline at phase `t`; the same curve react-wavify drew. */
function wavePath(t: number): string {
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i <= POINTS; i++) {
    const phase = ((t + (i + (i % POINTS))) * SPEED * 100) / 100;
    const swing = Math.sin(phase) * AMPLITUDE;
    pts.push({ x: (i / POINTS) * SIZE, y: Math.sin(phase) * swing + BASELINE });
  }
  const curve = (c: { x: number; y: number }, p: { x: number; y: number }) =>
    ` C ${c.x} ${c.y} ${c.x} ${c.y} ${p.x} ${p.y}`;
  let ctrl = { x: (pts[1].x - pts[0].x) / 2, y: 2 * pts[1].y - pts[0].y };
  let d = `M ${pts[0].x} ${pts[0].y}` + curve(ctrl, pts[1]);
  for (let i = 1; i < pts.length - 1; i++) {
    ctrl = { x: 2 * pts[i].x - ctrl.x, y: 2 * pts[i].y - ctrl.y };
    d += curve(ctrl, pts[i + 1]);
  }
  return `${d} L ${SIZE} ${SIZE} L 0 ${SIZE} Z`;
}

/**
 * Writes the path straight to the DOM each frame. A setState per frame (what
 * react-wavify did, even while paused) trips React 19's update-loop guard
 * (error #185) on slow pages and re-rendered the switch 60 times a second.
 */
function AudioWave({ playing }: { playing: boolean }) {
  const pathRef = useRef<SVGPathElement>(null);
  const elapsed = useRef(0);

  useEffect(() => {
    const path = pathRef.current;
    if (!path || !playing || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      elapsed.current += now - last;
      last = now;
      path.setAttribute("d", wavePath((elapsed.current * Math.PI) / 1000));
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  return (
    <svg width={SIZE} height={SIZE} className="block" aria-hidden="true">
      <path ref={pathRef} d={wavePath(0)} fill="currentColor" />
    </svg>
  );
}

const FloatingAudioSwitch = () => {
  const { isPlaying, toggleAudio } = useAudio(); // Get audio state and actions from context

  return (
    <div className="floating-audio fixed bottom-8 right-10 z-[2000] hidden lg:block">
      {/* aria-pressed carries the state, so the visible On/Off is hidden from assistive tech. */}
      <button
        type="button"
        onClick={toggleAudio}
        aria-pressed={isPlaying}
        className="press surface group inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-full bg-bCARD py-2 pl-4 pr-2 text-[13px] font-medium text-secondaryT hover:text-foreground"
      >
        <span>
          Sound{" "}
          <span aria-hidden="true" className={isPlaying ? "font-semibold text-bICON" : "font-semibold text-foreground"}>
            {isPlaying ? "on" : "off"}
          </span>
        </span>
        {/* Neutral at rest; the accent marks only the playing state. */}
        <span
          className={`relative block overflow-hidden rounded-full bg-foreground/[0.08] ${isPlaying ? "text-bICON" : "text-foreground/40"}`}
        >
          {/* Inner glow: pulses from CSS (.audio-glow) while playing */}
          <span
            data-playing={isPlaying}
            className={`audio-glow absolute inset-0 rounded-full ${isPlaying ? "bg-current" : ""}`}
          />
          <AudioWave playing={isPlaying} />
        </span>
      </button>
    </div>
  );
};

export default FloatingAudioSwitch;
