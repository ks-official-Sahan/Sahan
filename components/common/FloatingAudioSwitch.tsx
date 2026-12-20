"use client";
import React, { useEffect, useRef } from "react";
import { useAudio } from "@/context/AudioContext";

const SIZE = 40;
const POINTS = 3;
const AMPLITUDE = 15;
const SPEED = 0.3;
const BASELINE = 20;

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
      <path ref={pathRef} d={wavePath(0)} fill="#84cc16" />
    </svg>
  );
}

const FloatingAudioSwitch = () => {
  const { isPlaying, toggleAudio } = useAudio(); // Get audio state and actions from context

  return (
    <div className="floating-audio fixed bottom-8 right-10 z-[2000] hidden lg:block">
      <div className="flex items-center gap-4">
        <div className="text-[12px] font-medium">
          AUDIO{" "}
          <span className="text-bICON">{isPlaying ? "ON" : "OFF"}</span>
        </div>
        <button
          type="button"
          onClick={toggleAudio}
          aria-label={isPlaying ? "Pause background audio" : "Play background audio"}
          aria-pressed={isPlaying}
          className="cursor-pointer relative rounded-full overflow-hidden border backdrop-blur-sm hover:shadow-[inset_0_0_8px_4px_rgba(132,204,22,0.4)] hover:border-bCHIPSELECTED hover:scale-[98%] transition-shadow duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bCHIPSELECTED"
        >
          {/* Inner glow: pulses from CSS (.audio-glow) while playing */}
          <div
            data-playing={isPlaying}
            className="audio-glow absolute inset-0 rounded-full"
            style={{
              backgroundColor: isPlaying ? "rgba(132,204,22,0.4)" : "",
            }}
          />
          <AudioWave playing={isPlaying} />
        </button>
      </div>
    </div>
  );
};

export default FloatingAudioSwitch;
