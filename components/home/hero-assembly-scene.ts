// The live 3D hero: a product taken apart into its layers. Loaded lazily by
// HeroAssembly.tsx after first paint, so three.js never blocks LCP.
//
// Cost controls: flat materials (no lights, no shadows), one draw per plate,
// DPR capped at 2, and the loop only runs while a spring is still moving and
// the canvas is on screen. A settled, untouched scene costs zero frames.
import {
  Color,
  EdgesGeometry,
  ExtrudeGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Raycaster,
  Scene,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";

type Tone = "accent" | "card" | "mid" | "ink";

// Plate footprint (x, z), thickness and corner radius, in world units.
const W = 2.8;
const D = 3.8;
const T = 0.14;
const R = 0.34;
const GAP_CLOSED = T + 0.03;
const HOVER_LIFT = 0.24;
const INTRO = 0.8;
// The camera's elevation: how much of a world-space Y step shows on screen.
const CAMERA = new Vector3(6, 5.2, 6);
const Y_ON_SCREEN = Math.cos(Math.atan2(CAMERA.y, Math.hypot(CAMERA.x, CAMERA.z)));
const FOOTPRINT_HALF_HEIGHT = 1.3;
const VIEW_WIDTH = 8.6;
const MIN_GAP_OPEN = 0.62;
const FLOOR = 0.14;
/** px between callout links, the smallest tap spacing WCAG 2.5.8 allows. */
const LABEL_GAP = 24;
// Shortest view that still holds the footprint, four open gaps and a margin.
const MIN_VIEW_HEIGHT = 2 * FOOTPRINT_HALF_HEIGHT + 4 * MIN_GAP_OPEN * Y_ON_SCREEN + 0.9;
// The stack sits left of centre, leaving the right third for the callouts.
const STACK_AT = 0.38;

// Bars drawn on each plate, as [centre x, centre z, width, depth, opacity] in
// fractions of the footprint. Few shapes per plate: they read as "screen",
// "routes", "tables", "one switch" without any text.
const BARS: Record<number, [number, number, number, number, number][]> = {
  0: [
    [-0.22, -0.34, 0.36, 0.09, 0.85],
    [0, -0.06, 0.8, 0.3, 0.14],
    [-0.1, 0.22, 0.6, 0.09, 0.4],
    [-0.2, 0.36, 0.4, 0.09, 0.85],
  ],
  1: [
    [0, -0.3, 0.8, 0.09, 0.85],
    [0, -0.1, 0.8, 0.09, 0.85],
    [0, 0.1, 0.8, 0.09, 0.85],
  ],
  2: [
    [0, -0.24, 0.8, 0.14, 0.85],
    [0, 0.01, 0.8, 0.14, 0.85],
    [0, 0.26, 0.8, 0.14, 0.85],
  ],
  3: [[0, 0, 0.4, 0.09, 0.85]],
  4: [],
};
const TONES: Tone[] = ["accent", "card", "mid", "ink", "card"];

function roundedRect(w: number, h: number, r: number) {
  const x = -w / 2;
  const y = -h / 2;
  const s = new Shape();
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export interface AssemblyOptions {
  /** One callout per labelled plate, top to bottom. */
  labels: HTMLElement[];
  reduceMotion: boolean;
  /** Called when a plate is clicked (not dragged). */
  onSelect: (index: number) => void;
}

/** Mounts the scene. Returns a cleanup function. Throws if WebGL is unavailable. */
export function mountAssembly(wrap: HTMLElement, canvas: HTMLCanvasElement, options: AssemblyOptions) {
  const { labels, reduceMotion, onSelect } = options;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new Scene();
  const camera = new OrthographicCamera();
  camera.position.copy(CAMERA);
  camera.lookAt(0, 0, 0);
  const stack = new Group();
  scene.add(stack);

  // Geometry is shared by every plate; only materials differ.
  const body = new ExtrudeGeometry(roundedRect(W, D, R), { depth: T, bevelEnabled: false, curveSegments: 10 });
  body.rotateX(-Math.PI / 2);
  body.translate(0, -T / 2, 0);
  const edges = new EdgesGeometry(body, 40);
  const line = new LineBasicMaterial();
  const disposables: { dispose: () => void }[] = [body, edges, line];

  const plates = TONES.map((tone, i) => {
    const face = new MeshBasicMaterial();
    const side = new MeshBasicMaterial();
    const mesh = new Mesh(body, [face, side]);
    const group = new Group();
    group.add(mesh, new LineSegments(edges, line));
    const bars = BARS[i].map(([cx, cz, w, d, opacity]) => {
      const geometry = new ShapeGeometry(roundedRect(w * W, d * D, Math.min(0.08, (d * D) / 2)), 6);
      geometry.rotateX(-Math.PI / 2);
      const material = new MeshBasicMaterial({ transparent: opacity < 1, opacity });
      const bar = new Mesh(geometry, material);
      bar.position.set(cx * W, T / 2 + 0.004, cz * D);
      group.add(bar);
      disposables.push(geometry, material);
      return material;
    });
    disposables.push(face, side);
    stack.add(group);
    return { tone, group, mesh, face, side, bars };
  });

  // Colours come from the page's own tokens, so both themes are covered.
  const recolor = () => {
    const ink = new Color(getComputedStyle(wrap).color);
    const ground = new Color(cssVar("--b-bg"));
    const fills: Record<Tone, Color> = {
      accent: new Color(cssVar("--b-chip-selected")),
      card: new Color(cssVar("--b-card")),
      mid: new Color(cssVar("--b-chip")),
      ink,
    };
    line.color.copy(ink);
    for (const plate of plates) {
      const fill = fills[plate.tone];
      plate.face.color.copy(fill);
      plate.side.color.copy(fill).lerp(ink, plate.tone === "ink" ? 0 : 0.16);
      // Bars contrast with their own plate in both themes: the accent keeps dark marks.
      const mark = plate.tone === "ink" ? ground : plate.tone === "accent" ? new Color(cssVar("--ink")) : ink;
      for (const bar of plate.bars) bar.color.copy(mark);
    }
  };
  recolor();

  // Layout state, recomputed on resize.
  let width = 0;
  let height = 0;
  let viewHeight = 0;
  let gapOpen = 1.2;
  let midY = 0;
  // Stacked layout (scene above the copy): the stack closes upward and the box
  // is pinned meanwhile, so the copy rises into the space the parts give up.
  let stacked = false;
  let range = 1; // scroll distance, in px, over which the stack closes
  let follow = 0; // share of that scroll the box travels with the page
  // Where the browser can, the pin runs as a scroll-driven CSS animation on the
  // compositor (see .assembly[data-pin]), so it cannot trail a touch scroll.
  const cssPin = !reduceMotion && CSS.supports("animation-timeline: scroll()");
  let snap = false; // stacked layout: the next frame follows the scroll exactly
  let labelLeft: number[] = [];

  // Spring state: each plate's height, and the stack's turn.
  const y = plates.map(() => 0);
  const vy = plates.map(() => 0);
  let yaw = 0;
  let vYaw = 0;
  let progress = 0; // 0 = taken apart (top of page), 1 = assembled (hero scrolled out)
  let hovered = -1;
  let dragging = false;
  let visible = true;
  let frame = 0;
  let last = 0;
  let seeded = false;
  // Entrance: the scene arrives assembled and comes apart once, 0 to 1 over INTRO seconds.
  let intro = reduceMotion ? 1 : 0;
  let introTime = 0;

  const targetY = (i: number) => {
    const eased = progress * progress * (3 - 2 * progress);
    const open = GAP_CLOSED + (gapOpen - GAP_CLOSED) * intro;
    const gap = open + (GAP_CLOSED - open) * eased;
    const top = midY + 2 * (stacked ? gapOpen : gap);
    return top - i * gap + (hovered === i ? HOVER_LIFT : 0);
  };
  const targetYaw = () => progress * 0.7;

  const point = new Vector3();
  const placeLabels = () => {
    let above = -Infinity;
    labels.forEach((label, i) => {
      // Anchor on the plate's near-right corner area, so the leader touches the part.
      point.set(W * 0.3, T / 2, -D * 0.3).applyAxisAngle(stack.up, yaw);
      point.y += y[i];
      point.project(camera);
      const px = (point.x * 0.5 + 0.5) * width;
      // On a small phone the parts sit closer than a fingertip: keep the links 24px apart.
      const py = Math.max((-point.y * 0.5 + 0.5) * height, above + LABEL_GAP * (1 - progress));
      above = py;
      label.style.transform = `translate3d(0, ${py.toFixed(1)}px, 0) translateY(-50%)`;
      label.style.setProperty("--lead", Math.max(0, labelLeft[i] - px).toFixed(1));
      label.style.opacity = String(clamp(1 - progress * 1.6, 0, 1));
    });
  };

  const render = () => {
    plates.forEach((plate, i) => {
      plate.group.position.y = y[i];
    });
    stack.rotation.y = yaw;
    renderer.render(scene, camera);
    placeLabels();
  };

  const settled = () =>
    !dragging &&
    intro === 1 &&
    Math.abs(vYaw) < 0.002 &&
    Math.abs(yaw - targetYaw()) < 0.002 &&
    y.every((value, i) => Math.abs(vy[i]) < 0.002 && Math.abs(value - targetY(i)) < 0.002);

  const tick = (now: number) => {
    frame = 0;
    // The frame timestamp can predate the wake() that asked for it; never step backwards.
    const dt = clamp((now - last) / 1000, 0, 0.033) || 0.016;
    last = now;
    if (intro < 1) {
      introTime += dt;
      intro = 1 - (1 - Math.min(1, introTime / INTRO)) ** 3;
    }
    if (reduceMotion || snap) {
      snap = false;
      plates.forEach((_, i) => {
        y[i] = targetY(i);
        vy[i] = 0;
      });
    } else {
      plates.forEach((_, i) => {
        // Critically damped, solved exactly (stable at any frame time). Fast
        // enough that the parts track the scroll with no visible lag; a touch
        // slower lower down for a little follow-through.
        const omega = 40 - i * 2;
        const offset = y[i] - targetY(i);
        const carry = (vy[i] + omega * offset) * dt;
        const decay = Math.exp(-omega * dt);
        vy[i] = (vy[i] - omega * carry) * decay;
        y[i] = targetY(i) + (offset + carry) * decay;
      });
    }
    if (reduceMotion) {
      yaw = targetYaw();
      vYaw = 0;
    } else {
      if (!dragging) {
        vYaw += (-320 * (yaw - targetYaw()) - 34 * vYaw) * dt;
        yaw += vYaw * dt;
      }
    }
    render();
    if (!settled()) wake();
  };
  const wake = () => {
    if (frame || !visible) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  const resize = () => {
    width = wrap.clientWidth;
    height = wrap.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    // Zoom out on wide, short boxes until the open stack fits top to bottom.
    const viewWidth = Math.max(VIEW_WIDTH, (MIN_VIEW_HEIGHT * width) / height);
    viewHeight = (viewWidth * height) / width;
    camera.left = -viewWidth * STACK_AT;
    camera.right = viewWidth * (1 - STACK_AT);
    camera.top = viewHeight / 2;
    camera.bottom = -viewHeight / 2;
    camera.near = 0.1;
    camera.far = 60;
    camera.updateProjectionMatrix();
    // Open the stack as far as the box allows; tall boxes get a taller stack.
    // Headroom above for the hover lift, a sliver below so the last plate's edge is never cut.
    const headroom = Math.min(0.9, viewHeight * 0.08);
    gapOpen = clamp(
      (viewHeight - 2 * FOOTPRINT_HALF_HEIGHT - headroom - FLOOR) / (4 * Y_ON_SCREEN),
      MIN_GAP_OPEN,
      1.6,
    );
    const topY = (viewHeight / 2 - FOOTPRINT_HALF_HEIGHT - headroom) / Y_ON_SCREEN;
    // A box taller than the open stack centres it instead of parking it at the top.
    midY = Math.min(topY - 2 * gapOpen, 0);
    stacked = getComputedStyle(wrap).position !== "absolute";
    // The stack must finish closing while it is still on screen. Stacked: the
    // range is exactly the height the closing stack frees, and the box is fully
    // pinned. Side by side: a fraction of the viewport, and the box follows the
    // page part of the way (compositor-only transform).
    range = stacked
      ? Math.max(60, (4 * (gapOpen - GAP_CLOSED) * Y_ON_SCREEN * height) / viewHeight)
      : Math.max(160, Math.min(height * 0.5, window.innerHeight * 0.42));
    follow = stacked ? 1 : 0.45;
    if (cssPin) {
      wrap.style.setProperty("--pin-range", `${range.toFixed(1)}px`);
      wrap.style.setProperty("--pin-shift", `${(range * follow).toFixed(1)}px`);
      wrap.setAttribute("data-pin", "");
    }
    labelLeft = labels.map((label) => {
      label.style.top = "0"; // the static layout's top gives way to the per-frame transform
      return label.offsetLeft;
    });
    if (!seeded) {
      seeded = true;
      plates.forEach((_, i) => {
        y[i] = targetY(i);
      });
    }
    render();
    onScroll();
    wake();
  };

  const onScroll = () => {
    if (reduceMotion) return;
    const next = clamp(window.scrollY / range, 0, 1);
    if (!cssPin) wrap.style.transform = `translate3d(0, ${(Math.min(window.scrollY, range) * follow).toFixed(1)}px, 0)`;
    if (next === progress) return;
    progress = next;
    // Pinned box and rising copy leave no room for spring lag: track the scroll exactly.
    snap = stacked;
    wake();
  };

  // Pointer: hover lifts a part, drag turns the stack with inertia, a click opens that part's section.
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const meshes = plates.map((plate) => plate.mesh);
  let downX = 0;
  let lastX = 0;
  let lastMove = 0;
  let moved = 0;

  const setHovered = (index: number) => {
    if (index === hovered) return;
    hovered = index;
    labels.forEach((label, i) => label.toggleAttribute("data-active", i === index));
    canvas.style.cursor = index >= 0 && index < labels.length ? "pointer" : "grab";
    wake();
  };
  const pick = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(meshes, false)[0];
    return hit ? meshes.findIndex((mesh) => mesh === hit.object) : -1;
  };
  const onPointerDown = (event: PointerEvent) => {
    downX = lastX = event.clientX;
    lastMove = performance.now();
    moved = 0;
    dragging = !reduceMotion;
    setHovered(pick(event));
    canvas.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!dragging) {
      if (event.pointerType === "mouse") setHovered(pick(event));
      return;
    }
    const now = performance.now();
    const turn = (event.clientX - lastX) * 0.007;
    moved = Math.max(moved, Math.abs(event.clientX - downX));
    yaw += turn;
    vYaw = turn / Math.max(0.008, (now - lastMove) / 1000);
    lastX = event.clientX;
    lastMove = now;
    wake();
  };
  const onPointerUp = (event: PointerEvent) => {
    const wasClick = moved < 6;
    dragging = false;
    vYaw = clamp(vYaw, -9, 9);
    if (wasClick && hovered >= 0 && hovered < labels.length) onSelect(hovered);
    if (event.pointerType !== "mouse") setHovered(-1);
    wake();
  };
  const onPointerLeave = () => {
    if (!dragging) setHovered(-1);
  };
  const onLabelOver = (event: Event) => setHovered(labels.indexOf(event.currentTarget as HTMLElement));
  const onLabelOut = () => setHovered(-1);

  const onContextLost = (event: Event) => {
    // The static stack takes over; the browser restores the context when it can.
    event.preventDefault();
    wrap.removeAttribute("data-ready");
    wrap.setAttribute("data-fallback", "");
  };
  const onContextRestored = () => {
    wrap.removeAttribute("data-fallback");
    wrap.setAttribute("data-ready", "");
    wake();
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  for (const label of labels) {
    label.addEventListener("pointerenter", onLabelOver);
    label.addEventListener("pointerleave", onLabelOut);
    label.addEventListener("focus", onLabelOver);
    label.addEventListener("blur", onLabelOut);
  }
  window.addEventListener("scroll", onScroll, { passive: true });

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(wrap);
  const intersectionObserver = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) wake();
  });
  intersectionObserver.observe(wrap);
  const themeObserver = new MutationObserver(() => {
    recolor();
    render();
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

  resize();
  onScroll();
  canvas.style.cursor = "grab";
  wrap.removeAttribute("data-fallback");
  wrap.setAttribute("data-ready", "");

  return () => {
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    intersectionObserver.disconnect();
    themeObserver.disconnect();
    window.removeEventListener("scroll", onScroll);
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerUp);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    canvas.removeEventListener("webglcontextlost", onContextLost);
    canvas.removeEventListener("webglcontextrestored", onContextRestored);
    for (const label of labels) {
      label.removeEventListener("pointerenter", onLabelOver);
      label.removeEventListener("pointerleave", onLabelOut);
      label.removeEventListener("focus", onLabelOver);
      label.removeEventListener("blur", onLabelOut);
      label.removeAttribute("style");
      label.removeAttribute("data-active");
    }
    wrap.removeAttribute("data-ready");
    wrap.style.transform = "";
    wrap.removeAttribute("data-pin");
    for (const item of disposables) item.dispose();
    renderer.dispose();
  };
}
