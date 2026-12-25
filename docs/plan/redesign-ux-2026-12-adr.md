# ADR: Public site UX/motion/SEO evolution (2026-12)

Status: in progress on branch `redesign/ux-motion-seo`.

## Context

The owner asked for a redesign pass across UI/UX, motion, SEO/AEO/GEO/SXO,
performance, accessibility and architecture, with e2e specs kept current.
Decisions confirmed with the owner (2026-12-14):

- Primary visitor: clients first, recruiters always one click away.
- Visual scope: **evolve the current identity** (lime signal accent, CRT
  mascot, dark-first with a real light theme). No replacement visual world.
- Admin: UX and motion polish only; structure unchanged.

Product truth lives in `PRODUCT.md`.

## Decisions

1. **One token source for the public site.** The site paints with the `--b-*`
   hex tokens (`style/globals.css`), not the shadcn HSL set. Dark-mode fixes
   land there: deep-grey ground (never `#000`), body text at ~87% white,
   lighter accent for text use, photos dimmed to 82% in dark, buttons glow
   instead of casting shadows in dark.
2. **Button primitives in CSS, not copy-pasted class strings.** The primary
   pill CTA was duplicated in 8+ files. It becomes `.btn` / `.btn-primary` /
   `.btn-quiet` component classes: 48px tall, 24px side padding, pill radius,
   one icon 10px from the label, lit top edge and downward shadow (glow in
   dark), press feedback on pointer-down (`scale(.97)`), 2px focus ring.
3. **Motion grammar.** CSS transitions (interruptible) over keyframes for UI;
   strong ease-out (`--ease-out`) for enter, faster exit; press feedback under
   100 ms, done under 300 ms; every hover gated by `(hover:hover) and
   (pointer:fine)`; reduced motion keeps opacity, drops movement. No new
   animation dependency: CSS + WAAPI cover springs via `linear()` easing.
4. **Honest UX.** No fake urgency, fake proof, confirm-shaming, pre-ticked
   opt-ins or hard exits. Stats stay computed from real data.
5. **SEO/AEO/GEO.** Fix only verified findings from the audits (see
   "Findings" below); existing agent-readiness work (Content-Signal, llms.txt,
   Markdown twins, api-catalog) stays.
6. **Out of scope** (no surface exists): checkout, pricing tables, order
   tracking, media players, star ratings, maps.

## Consequences

- Visual changes ripple through e2e selectors only where roles/names change;
  specs are updated in the same commit as the change.
- CMS copy defaults that change reach only fresh installs; existing rows in
  the database keep their text until edited in `/admin`.

## Findings and slices

Each slice: change, rebuild, run affected specs. Work is on branch
`redesign/ux-motion-seo`; the first pass is merged to `master`.

### Shipped in this pass

- **Tokens:** dark background deep grey (6.7% L), body text 87%, light-theme
  secondary text `#6b6b6b` (5.3:1), photos dimmed to 82% in dark, global 2px
  `:focus-visible` ring.
- **Buttons:** `.btn` primitives replace the duplicated CTA strings; hero CTA
  order is "Start a project" (primary) then "See my work".
- **Header:** no longer hides on scroll; it compacts and gains a blurred bar
  (large title shrinks into the top bar, never vanishes).
- **Mobile drawer:** pushes the page (`.site-page` slides and scales to 86%)
  instead of covering it; header and floating controls live outside the
  transformed `main` so `position: fixed` keeps working.
- **Theme switch:** radiogroup with roving tabindex and a sliding thumb;
  icons rotate into place.
- **Marquees:** CSS-only pause toggle (WCAG 2.2.2). A decorative caller passes
  `aria-hidden` to `Marquee`, which applies it to the copies, never the root,
  so the toggle is not focusable inside a hidden subtree.
- **FAQ:** grid-rows `0fr -> 1fr` grow; closed answers are `inert`.
- **Chat:** focus ring on the input (the modal panel keeps its Tab trap),
  sender runs grouped (tight within, loose between), messages slide in,
  typing dots wave.
- **Admin:** copy button morphs copy -> check; password toggle keeps one name
  ("Show password") with state in `aria-pressed`; shared button ring 2px.
- **Performance:** audio `preload="none"`; dead gsap import removed;
  `ParticlesX` reads the pointer into a ref (no re-render per mousemove);
  llms.txt fetches short posts in parallel instead of one by one.
- **SEO/GEO:** sitemap `lastmod` for projects; BlogPosting image fallback;
  Person image; ProfilePage on /about; /cv title; site description names
  freelance Next.js/React/mobile; llms.txt gains a "Hire me" section with
  contact channels; footer handle reads from config.

### Second pass (2026-12-15)

Measured on the production build before changing anything.

- **ChatWidget lazy-load: dropped.** Already split: `ChatWidgetLoader` uses
  `next/dynamic` with `ssr: false`, and the widget chunk is 3.5 KB gzip.
  Gating it on interaction would need a second launcher outside the chunk and
  a focus hand-off, for no measurable gain.
- **Icon motion bundle:** each animated icon was already its own dynamic
  chunk using `m.*`, but `Icon.tsx` imported `domAnimation` statically, so
  the feature bundle rode in every page's first load. `LazyMotion` now takes
  an async loader (`components/icons/motion-features.ts`, supported since
  motion 14.1), so it arrives with the first animated icon.
  Replaced on 2026-12-25: icons are drawn as plain markup, and motion loads
  on the first hover or focus (`components/icons/Icon.tsx`).
- **HeroMascot:** pointer and scroll reads coalesce to one
  `getBoundingClientRect` per animation frame (was one per event; 120Hz+
  pointers fire faster than frames).
- **Submit morph:** `SubmitButton` stacks idle and pending labels in one grid
  cell and crossfades them (opacity, 2px blur, 0.95 scale, 200ms ease-out),
  so the button never changes width; the pending label gets a spinner and
  `aria-busy`. Every admin button presses to 0.97 (motion-safe).
- **Sheet motion:** the native `<dialog>` slides from its edge (bottom on
  phones, right from 768px) with `@starting-style` and discrete
  `display`/`overlay` transitions, so close animates too (exit 200ms, enter
  320ms, drawer curve). Reduced motion keeps only the fade.
- **Password meter:** fields that set a new password run the same
  `checkPassword` as the server and show the first unmet rule as the field's
  description, plus a bar that fills to the minimum length.
- **CreativeWork:** `inLanguage` and `keywords` (from the tech list).

### Deferred

- **Toast exit motion:** needs a "leaving" state in `lib/admin/toast.ts`
  before removal; enter already animates.
- **FAQ answer length, about lead copy:** content changes. Defaults in code
  never reach rows already in the database, so edit them in the CMS.

## Works update (2026-12-15)

- **Curated order.** `/works` shows projects in sortOrder (admin up/down,
  or `pnpm db:sync-projects` from `contents/projects.ts`); the explorer no
  longer re-sorts by featured and year.
- **Link health.** A daily QStash job (`/api/cron/link-health`) marks dead
  links and promotes a live `mirror`. Only unreachable, 5xx, 404 and 410
  count as down, so a bot wall never hides a working site.
- **Live preview.** Click-to-load, sandboxed iframe, shown only where the
  link check saw headers that allow framing here. `frame-src` widened to
  `https:` for it; rich text still strips iframes.
- **Project page.** Header with status, links as real buttons (primary and
  quiet), facts beside the story from 768px, a "Screens" gallery, and a
  next-project link.
