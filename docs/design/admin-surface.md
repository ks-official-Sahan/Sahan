# Admin surface brief

Mode: Operate. Scope: everything under `/admin`. The public site keeps its own
identity (lime signal accent, `style/globals.css`); the admin deliberately does
not share it.

## Direction contract

THESIS: The admin is an instrument drawn on a dot matrix. It refuses the
category default of neutral grey cards with a blue button: one ground, one loud
colour, one recurring mark.

OWN-WORLD: Ink ground tinted mint (never pure black), white-on-paper in light.
Electric violet is the only loud colour and appears only on the primary action,
the current item, focus and unread state. Mint means "OK", amber means "look
here". Manrope for everything; large numbers are Manrope Light. Pills for
actions, 16px cards, 24px sheets. The dot matrix is the signature: the brand
mark, stat-tile trends, loading skeletons, empty states and the sign-in ground
are all the same 12px grid.

STORY: The owner opens the admin, sees what needs a reply, acts in one or two
taps, and leaves knowing it landed.

FIRST VIEWPORT: Rail left (248px, collapsible) with the dot-matrix S; sticky
56px top bar with the ⌘K search centred; page title 32px; four stat tiles with
one light 40px number each and a dot-matrix trend; panels below.

FORM: pinned by the user after two re-rolls. seed: none (pinned) — "Ink, mint,
violet dots".

FINISH: unreviewed and undocumented is unfinished; this build ends with the
finish review, the verdict, DESIGN.md, and every shipping raster carrying its
provenance

## Numeric specs to hold

- Primary button: 48px tall, 24px side padding, pill, 17px semibold, sentence case.
- Sign-in fields: 56px tall, 16px apart, 32px before the button; label above.
- Cards: 24px padding, 16px between groups, 8px between lines; inner radius = outer − padding.
- Dark accent 8.6:1 on ink; body text ≥ 4.5:1; control edges ≥ 3:1.
- Motion: feedback within 100ms, done within 300ms; transform and opacity only;
  every animation has a `prefers-reduced-motion` path.
- Touch targets 44px under a coarse pointer.

## Brief items deliberately not applied

A working admin has no hero, shop, player, map or pricing table, so the brief's
patterns for those surfaces have no home here. "Live 3D hero" became the
pointer-lit dot field on sign-in (2D canvas, idle when the pointer is still).
