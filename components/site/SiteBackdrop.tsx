"use client";

import { useEffect, useRef } from "react";

// The sheet every public page sits on: a drafting grid with wiring routed along
// it, and a signal travelling down each wire. One fullscreen WebGL2 triangle.
//
// Cost controls: no noise loops or textures (every mark is an analytic distance,
// anti-aliased in the shader), FPS frames a second (the signals move a few px a
// frame, so more buys nothing), a pixel budget, and nothing drawn while the tab
// is hidden. Reduced motion gets one
// still frame. Without WebGL2 the canvas stays transparent and the plain ground shows.
const FPS = 20;
// Device pixels drawn at most. Never below one per CSS pixel though: an upscaled hairline goes soft.
const MAX_PIXELS = { fine: 2.6e6, coarse: 1e6 };

const VERT = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;    // device px
uniform float uDpr;
uniform float uT;     // seconds
uniform vec3 uInk;    // the page's text colour
uniform vec3 uMouse;  // css px, z = 1 while a fine pointer is over the page
out vec4 o;

const float MINOR = 24.0;
const float MAJOR = 120.0;
const float SPAN = 6.0;   // cells in one routing period

float hash(vec2 p, float seed) {
  uvec2 q = uvec2(ivec2(p) + 4096) * uvec2(1597334673u, 3812015801u);
  uint n = (q.x ^ q.y ^ uint(seed * 977.0)) * 1597334673u;
  n ^= n >> 15; n *= 2246822519u; n ^= n >> 13;
  return float(n) * (1.0 / 4294967295.0);
}

// 1 on a stroke of the given half-width, 0 off it, one device pixel of anti-aliasing.
float stroke(float d, float w) {
  float aa = 0.5 / uDpr;
  return 1.0 - smoothstep(w - aa, w + aa, d);
}

// Wires along one axis. q = (along, across) in css px. Returns (wire + pads, signal).
vec2 lane(vec2 q, float seed) {
  float row = floor(q.y / MAJOR + 0.5);
  float across = abs(q.y - row * MAJOR);
  if (across > 8.0) return vec2(0.0);
  float period = floor(q.x / (MAJOR * SPAN));
  vec2 id = vec2(period, row);
  if (hash(id, seed) > 0.36) return vec2(0.0);
  float from = (period * SPAN + 1.0 + floor(hash(id, seed + 1.0) * 2.0)) * MAJOR;
  float len = (2.0 + floor(hash(id, seed + 2.0) * 3.0)) * MAJOR;
  float x = q.x - from;
  // Pads: a ring at each end, the wire stopping at its rim.
  float end = min(length(vec2(x, across)), length(vec2(x - len, across)));
  float pad = stroke(abs(end - 4.5), 0.6);
  float inside = step(4.5, x) * step(x, len - 4.5);
  float wire = stroke(across, 0.6) * inside;
  // The signal: a head with a fading tail, running end to end, dim near both pads.
  float s = fract(uT * (0.05 + 0.05 * hash(id, seed + 3.0)) + hash(id, seed + 4.0));
  float behind = s * len - x;
  float tail = step(0.0, behind) * exp(-behind / 34.0);
  float signal = stroke(across, 1.1) * inside * tail * sin(3.14159 * s);
  return vec2(max(wire, pad), signal);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  vec2 size = uRes / uDpr;

  vec2 dMinor = abs(fract(p / MINOR - 0.5) - 0.5) * MINOR;
  vec2 dMajor = abs(fract(p / MAJOR - 0.5) - 0.5) * MAJOR;
  float minor = max(stroke(dMinor.x, 0.5), stroke(dMinor.y, 0.5));
  float major = max(stroke(dMajor.x, 0.5), stroke(dMajor.y, 0.5));
  // Register crosses where the major lines meet.
  float cross = max(stroke(dMajor.x, 0.6) * step(dMajor.y, 5.0), stroke(dMajor.y, 0.6) * step(dMajor.x, 5.0));

  vec2 wires = lane(p, 0.0) + lane(p.yx, 31.0);

  // Wires thin out behind the content column, so no line runs through a sentence at full strength.
  float column = min(size.x * 0.5 - 16.0, 860.0); // past the widest home container (1680 px)
  float quiet = mix(0.3, 1.0, smoothstep(column - 48.0, column + 48.0, abs(p.x - size.x * 0.5)));
  // A fine pointer lifts the grid around it.
  float near = uMouse.z * exp(-dot(p - uMouse.xy, p - uMouse.xy) / (2.0 * 150.0 * 150.0));

  float a = minor * (0.03 + 0.07 * near)
          + major * (0.045 + 0.08 * near)
          + cross * 0.14
          + (wires.x * 0.2 + wires.y * 0.6) * quiet;
  a = min(a, 0.7);
  o = vec4(uInk * a, a);
}`;

const SiteBackdrop = () => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    let dpr = 1;
    let frame = 0;
    let timer = 0;
    let last = 0;
    let time = Math.random() * 40;
    let ink = [0, 0, 0];
    const mouse = [0, 0, 0];
    let draw: (() => void) | null = null;
    let free = () => {};

    const readInk = () => {
      const parts = getComputedStyle(document.body).color.match(/[\d.]+/g) ?? [];
      ink = [0, 1, 2].map((i) => Number(parts[i] ?? 0) / 255);
    };

    const init = () => {
      const gl = canvas.getContext("webgl2", {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: "low-power",
      });
      if (!gl) return null;
      const compile = (type: number, source: string) => {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        return shader;
      };
      const vs = compile(gl.VERTEX_SHADER, VERT);
      const fs = compile(gl.FRAGMENT_SHADER, FRAG);
      const program = gl.createProgram()!;
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      free = () => {
        gl.deleteProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
      };
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        if (!gl.isContextLost()) console.warn("SiteBackdrop shader:", gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(program));
        free();
        return null;
      }
      gl.useProgram(program);
      const [uRes, uDpr, uT, uInk, uMouse] = ["uRes", "uDpr", "uT", "uInk", "uMouse"].map((name) =>
        gl.getUniformLocation(program, name),
      );
      return () => {
        if (!canvas.width || !canvas.height) return;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(uRes, canvas.width, canvas.height);
        gl.uniform1f(uDpr, dpr);
        gl.uniform1f(uT, time % 10000);
        gl.uniform3f(uInk, ink[0], ink[1], ink[2]);
        gl.uniform3f(uMouse, mouse[0], mouse[1], still.matches ? 0 : mouse[2]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        canvas.dataset.ready = "";
      };
    };

    const size = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const native = window.devicePixelRatio || 1;
      const budget = Math.sqrt((finePointer ? MAX_PIXELS.fine : MAX_PIXELS.coarse) / Math.max(width * height, 1));
      dpr = Math.max(Math.min(native, 2, budget), Math.min(native, 1));
      const w = Math.round(width * dpr);
      const h = Math.round(height * dpr);
      if (w === canvas.width && h === canvas.height) return; // resizing clears the canvas: only when it changed
      canvas.width = w;
      canvas.height = h;
      draw?.();
    };
    // One timer per frame, so an idle page pays for FPS callbacks a second, not 60.
    const tick = () => {
      timer = window.setTimeout(() => {
        frame = requestAnimationFrame((now) => {
          time += Math.min(now - last, 100) / 1000; // a stalled tab does not jump the scene
          last = now;
          draw?.();
          tick();
        });
      }, 1000 / FPS);
    };
    const stop = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
    const run = () => {
      stop();
      if (draw && !document.hidden && !still.matches) {
        last = performance.now();
        tick();
      } else draw?.();
    };
    const onLost = (event: Event) => {
      event.preventDefault();
      stop();
      draw = null;
      delete canvas.dataset.ready;
    };
    const onRestored = () => {
      draw = init();
      run();
    };
    const onMove = (event: PointerEvent) => {
      mouse[0] = event.clientX;
      mouse[1] = event.clientY;
      mouse[2] = 1;
    };
    const onLeave = () => {
      mouse[2] = 0;
    };

    // Compile at an idle moment: the sheet is decoration and must not delay first paint.
    const idle =
      "requestIdleCallback" in window
        ? (cb: () => void) => requestIdleCallback(cb, { timeout: 2000 })
        : (cb: () => void) => window.setTimeout(cb, 300);
    const cancelIdle = window.cancelIdleCallback ?? clearTimeout;
    const handle = idle(() => {
      readInk();
      draw = init();
      size();
      run();
    });

    const resizeObserver = new ResizeObserver(size);
    resizeObserver.observe(canvas);
    const themeObserver = new MutationObserver(() => {
      readInk();
      draw?.();
    });
    // A theme change may ease the text colour: read it again once it lands.
    const onColour = (event: TransitionEvent) => {
      if (event.target !== document.body || event.propertyName !== "color") return;
      readInk();
      draw?.();
    };
    document.body.addEventListener("transitionend", onColour);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    still.addEventListener("change", run);
    document.addEventListener("visibilitychange", run);
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    if (finePointer) {
      window.addEventListener("pointermove", onMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
    }

    return () => {
      cancelIdle(handle);
      stop();
      resizeObserver.disconnect();
      themeObserver.disconnect();
      document.body.removeEventListener("transitionend", onColour);
      still.removeEventListener("change", run);
      document.removeEventListener("visibilitychange", run);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      free();
    };
  }, []);

  // 100lvh: the mobile URL bar sliding away must not resize (and so clear) the canvas.
  return (
    <>
      {/* Static light behind the sheet: no per-frame cost, and it stays when WebGL does not. */}
      <div aria-hidden="true" className="site-glow pointer-events-none fixed left-0 top-0 -z-10 h-[100lvh] w-full" />
      <canvas ref={ref} aria-hidden="true" className="site-backdrop pointer-events-none fixed left-0 top-0 -z-10 h-[100lvh] w-full" />
    </>
  );
};

export default SiteBackdrop;
