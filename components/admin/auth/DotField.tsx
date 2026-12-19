"use client";

import { useEffect, useRef } from "react";

// The sign-in ground is the admin's dot matrix (`.admin-dots`, plain CSS).
// This canvas lies over it and lights the dots near the pointer in the accent,
// trailing it with a little lag. It draws only while the pointer is moving or
// the glow is still catching up, never on a timer, and not at all for people
// who ask for reduced motion: they keep the still grid.

const STEP = 12; // must match `.admin-dots` background-size
const REACH = 150;

export default function DotField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let frame = 0;
    let width = 0;
    let height = 0;
    let target: { x: number; y: number } | null = null;
    const glow = { x: 0, y: 0, power: 0 };

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const draw = () => {
      frame = 0;
      const wanted = target ? 1 : 0;
      if (target) {
        glow.x += (target.x - glow.x) * 0.18;
        glow.y += (target.y - glow.y) * 0.18;
      }
      glow.power += (wanted - glow.power) * 0.12;
      context.clearRect(0, 0, width, height);
      if (glow.power > 0.01) {
        context.fillStyle = `hsl(${getComputedStyle(canvas).getPropertyValue("--primary")})`;
        const startX = Math.max(0, Math.floor((glow.x - REACH) / STEP));
        const endX = Math.min(Math.ceil(width / STEP), Math.ceil((glow.x + REACH) / STEP));
        const startY = Math.max(0, Math.floor((glow.y - REACH) / STEP));
        const endY = Math.min(Math.ceil(height / STEP), Math.ceil((glow.y + REACH) / STEP));
        for (let column = startX; column < endX; column += 1) {
          for (let row = startY; row < endY; row += 1) {
            const x = column * STEP + STEP / 2;
            const y = row * STEP + STEP / 2;
            const near = 1 - Math.hypot(x - glow.x, y - glow.y) / REACH;
            if (near <= 0) continue;
            context.globalAlpha = near * near * glow.power;
            context.beginPath();
            context.arc(x, y, 1 + near * 1.4, 0, Math.PI * 2);
            context.fill();
          }
        }
        context.globalAlpha = 1;
      }
      const settled = target ? Math.hypot(target.x - glow.x, target.y - glow.y) < 0.5 && glow.power > 0.99 : glow.power <= 0.01;
      if (!settled) frame = requestAnimationFrame(draw);
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };

    const move = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      const next = { x: event.clientX - box.left, y: event.clientY - box.top };
      if (!target) Object.assign(glow, next);
      target = next;
      wake();
    };
    const leave = () => {
      target = null;
      wake();
    };

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" />;
}
