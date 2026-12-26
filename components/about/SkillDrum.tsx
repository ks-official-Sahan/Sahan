"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

import SkillGlyph from "@/components/common/SkillGlyph";
import Icon from "@/components/icons/Icon";
import { skillVars } from "@/lib/skills/brand-color";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import type { Skill } from "@/types/skills";

const control =
  "press flex size-11 items-center justify-center rounded-full border border-bBORDERFADE bg-bCARD transition-[color,border-color,opacity] enabled:hover:border-bICON enabled:hover:text-bICON disabled:opacity-40";

/**
 * Every skill on the face of an upright drum, one screen tall however many there are.
 * It is a native scroller, so touch momentum, the wheel, the keyboard and find-in-page
 * all work; the curve is a CSS view timeline per item (.skill-drum in globals.css) that
 * runs on the compositor. Without timelines, or under reduced motion, it is a flat grid.
 */
const SkillDrum = ({ skills }: { skills: Skill[] }) => {
  const drumRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; at: number; velocity: number } | null>(null);
  const reduceMotion = useReducedMotion();
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  // React skips the render when neither value changed, so this is not one render per scroll event.
  const readEdges = useCallback(() => {
    const drum = drumRef.current;
    if (!drum) return;
    setAtStart(drum.scrollTop <= 1);
    setAtEnd(drum.scrollTop + drum.clientHeight >= drum.scrollHeight - 1);
  }, []);

  // Columns change with the width, and with them where the end is.
  useEffect(() => {
    const drum = drumRef.current;
    if (!drum) return;
    const resized = new ResizeObserver(readEdges);
    resized.observe(drum);
    return () => resized.disconnect();
  }, [readEdges, skills]);

  const turn = (px: number) => drumRef.current?.scrollBy({ top: px, behavior: reduceMotion ? "auto" : "smooth" });
  const step = (direction: 1 | -1) => turn(direction * (drumRef.current?.clientHeight ?? 0) * 0.6);

  // Touch already drags a scroller natively; this gives a mouse the same grip.
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, at: event.timeStamp, velocity: 0 };
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const grip = drag.current;
    if (!grip) return;
    const moved = grip.y - event.clientY;
    event.currentTarget.scrollTop += moved;
    drag.current = { y: event.clientY, at: event.timeStamp, velocity: moved / Math.max(1, event.timeStamp - grip.at) };
  };
  const onPointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const grip = drag.current;
    drag.current = null;
    // A flick keeps turning; held still before letting go, it stays put.
    if (grip && event.type === "pointerup" && event.timeStamp - grip.at < 60 && Math.abs(grip.velocity) > 0.1) turn(grip.velocity * 325);
  };

  return (
    <div className="mt-10">
      <div
        ref={drumRef}
        role="region"
        aria-label="All skills"
        // Scrollable regions must be reachable by keyboard.
        tabIndex={0}
        onScroll={readEdges}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        className="skill-drum no-scrollbar h-[clamp(300px,56svh,460px)] cursor-grab select-none overflow-y-auto overflow-x-hidden rounded-[16px] border border-bBORDERFADE bg-bFCARD active:cursor-grabbing"
      >
        <ul className="grid grid-cols-3 gap-2 px-2 py-12 s768:grid-cols-4 s768:gap-3 s768:px-4 lg:grid-cols-6">
          {skills.map((skill) => (
            <li
              key={skill.name}
              style={skillVars(skill)}
              className="skill-drum-item flex min-h-[92px] min-w-0 flex-col items-center justify-center gap-2 rounded-[12px] border border-bBORDERFADE bg-bCARD px-1 py-3 text-center text-[length:clamp(11px,3.2vw,14px)] font-medium leading-tight"
            >
              <span aria-hidden="true" className="text-[color:var(--skill-light)] dark:text-[color:var(--skill-dark)]">
                <SkillGlyph skill={skill} size={32} />
              </span>
              {skill.name}
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-3 flex justify-center gap-2">
        <button type="button" aria-label="Previous skills" disabled={atStart} onClick={() => step(-1)} className={control}>
          <Icon name="arrow-narrow-up" className="size-5" />
        </button>
        <button type="button" aria-label="Next skills" disabled={atEnd} onClick={() => step(1)} className={control}>
          <Icon name="arrow-narrow-down" className="size-5" />
        </button>
      </div>
    </div>
  );
};

export default SkillDrum;
