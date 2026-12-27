---
name: Sahan Admin
description: Ink ground, one violet action colour, a 12px dot matrix. The /admin instrument.
colors:
  background: "hsl(165 14% 6.5%)"
  background-light: "hsl(150 16% 96.5%)"
  foreground: "hsl(150 12% 88%)"
  foreground-light: "hsl(165 22% 10%)"
  card: "hsl(165 11% 9.5%)"
  card-light: "hsl(0 0% 100%)"
  popover: "hsl(165 10% 12%)"
  popover-light: "hsl(0 0% 100%)"
  primary: "hsl(250 100% 82%)"
  primary-light: "hsl(252 86% 58%)"
  primary-foreground: "hsl(252 60% 12%)"
  primary-foreground-light: "hsl(0 0% 100%)"
  muted: "hsl(165 9% 14.5%)"
  muted-light: "hsl(150 12% 93%)"
  muted-foreground: "hsl(160 7% 66%)"
  muted-foreground-light: "hsl(165 8% 36%)"
  border: "hsl(165 8% 18%)"
  border-light: "hsl(150 10% 86%)"
  input: "hsl(165 7% 40%)"
  input-light: "hsl(160 6% 52%)"
  ring: "hsl(250 100% 82%)"
  ring-light: "hsl(252 86% 58%)"
  destructive: "hsl(2 90% 70%)"
  destructive-light: "hsl(0 74% 44%)"
  destructive-foreground: "hsl(0 60% 8%)"
  destructive-foreground-light: "hsl(0 0% 100%)"
  success: "hsl(158 62% 62%)"
  success-light: "hsl(160 84% 24%)"
  warning: "hsl(42 92% 62%)"
  warning-light: "hsl(32 92% 30%)"
typography:
  headline:
    fontFamily: "Manrope, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  stat:
    fontFamily: "Manrope, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 300
    letterSpacing: "-0.025em"
  button-label:
    fontFamily: "Manrope, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
  body:
    fontFamily: "Manrope, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.25rem"
  label:
    fontFamily: "Manrope, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: "1.25rem"
  caption:
    fontFamily: "Manrope, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: "1rem"
rounded:
  sm: "8px"
  md: "10px"
  lg: "12px"
  "2xl": "16px"
  "3xl": "24px"
  full: "9999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "6": "24px"
  "8": "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.button-label}"
    rounded: "{rounded.full}"
    height: "48px"
    padding: "0 24px"
  button-secondary:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    height: "48px"
    padding: "0 24px"
  button-small:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    height: "36px"
    padding: "0 14px"
  field:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    height: "44px"
    padding: "0 14px"
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.2xl}"
    padding: "24px"
  badge-success:
    textColor: "{colors.success}"
    typography: "{typography.caption}"
    rounded: "{rounded.full}"
    padding: "2px 10px"
  nav-row:
    textColor: "{colors.muted-foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    height: "40px"
    padding: "0 12px"
  otp-cell:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    height: "56px"
---

# Design System: Sahan Admin

Scope: everything under `/admin`. The public site keeps its own identity (lime accent, Poppins) and is not documented here. See the last section.

## Overview

**Creative North Star: "The Instrument on a Dot Matrix"**

The admin is a working instrument. One ground, tinted ink in dark and paper with a breath of mint in light. One loud colour, electric violet, marks only the thing to press, the current place and focus. Everything else is neutral. The 12px dot matrix recurs as the signature: the brand mark, the stat-tile trends, the loading skeletons, the empty states and the sign-in ground all use the same grid.

Dark is the default theme (`app/admin/layout.tsx`, `defaultTheme="dark"`). Light is the same system with the depth carried by shadow instead of plane colour.

Rejected, per the direction contract: neutral grey cards with a blue button, and a hero, shop, player or pricing layout. A working admin has none of these.

**Key Characteristics:**
- Ink, never pure black; text never pure white in dark.
- Violet is rare. Mint means OK. Amber means look here.
- Manrope everywhere. Large numbers use Manrope Light.
- Pill actions, 16px cards, 24px sheets.
- Motion is short, transform and opacity only, and always has a reduced-motion path.

## Colors

Tokens are HSL channel values on `:root:has(.admin-root)` (light) and `:root.dark:has(.admin-root)` (dark), in `app/admin/admin.css`. They are unlayered and win over the site tokens in `style/globals.css`. Consume them as `hsl(var(--primary))`. The frontmatter holds the same values; light values carry the `-light` suffix.

Dark is the plane model: the lighter the surface, the closer it sits (background, then card, then popover).

### Primary
- **Electric Violet** (`primary`, light `hsl(252 86% 58%)`): primary button fill, current nav row text and icon, focus ring, stat-tile icon when attention (value above zero), chart-1. Dark uses a lightened violet, `hsl(250 100% 82%)`, for 8.6:1 on ink.
- **Violet Ink** (`primary-foreground`): text on violet. Dark `hsl(252 60% 12%)`; light is white.

### Neutral
- **Ink Ground** (`background`): page and field fill. Dark is tinted, not black.
- **Plane Card** (`card`): cards, stat tiles, sheets, nav group. Dark steps up 3 points from ground.
- **Popover Plane** (`popover`): toasts. Lightest dark plane.
- **Muted Fill** (`muted`, same as `secondary` and `accent`): hover fill, icon discs, neutral badge fill.
- **Ink Text** (`foreground`): body and titles. Dark is 88% lightness, never white.
- **Secondary Text** (`muted-foreground`): captions, table headers, inactive nav. Light: 5.4:1 on muted surface.
- **Edge** (`border`): dividers and card borders. Quiet.
- **Control Edge** (`input`): field and secondary button borders. Dark `hsl(165 7% 40%)`, light `hsl(160 6% 52%)`.

### Status
- **Mint** (`success`): OK states only. Light `hsl(160 84% 24%)`, dark `hsl(158 62% 62%)`. Used as text with a 40% border and 10% fill.
- **Amber** (`warning`): look-here states only. Light `hsl(32 92% 30%)`, dark `hsl(42 92% 62%)`. Same badge treatment as mint.
- **Destructive** (`destructive`, `destructive-foreground`): errors and danger buttons. Light `hsl(0 74% 44%)` with white text; dark `hsl(2 90% 70%)` with `hsl(0 60% 8%)` text.

### Charts
- `chart-1` to `chart-5` exist per theme (violet, mint, amber, blue, pink). The dashboard draws only in primary and foreground alpha (see Sparkline). Charts beyond chart-1 are defined, not used by the dot matrix.

### Named Rules
**The One Loud Colour Rule.** Violet is used only for the primary action, the current nav item, focus rings, and attention state (stat tile with a value above zero). The brief also names unread state; no unread UI exists in code. Table links are ink, not violet (`linkClass` in `components/admin/ui/styles.ts`). A table full of violet links spends the accent.

**The Word-And-Colour Rule.** Status is colour and words together. Mint means fine and amber means look here, and the label says which.

### Contrast (copied from admin.css comments)
- Light: text 15.7:1; secondary text 5.4:1 on the muted surface; white on violet 6.4:1; control edge 3.3:1.
- Dark: violet 8.6:1 on ink; text about 87% lightness, never white.
- Brief target: body text at least 4.5:1; control edges at least 3:1.

## Typography

Font: Manrope variable (weight 200 to 800), self-hosted. Two `@font-face` rules in `app/admin/admin.css` point at `app/fonts/manrope-latin-ext.woff2` and `app/fonts/manrope-latin.woff2`, both unicode-ranged, `font-display: swap`. The unlock page loads its own copy at `/fonts/manrope-latin.woff2` (`public/fonts/`); only the Latin subset is there. Feature settings on admin roots: `"ss01", "cv11"`. Antialiasing on.

### Hierarchy
- **Page title (h1)**: 1.75rem (28px), line 1.15, weight 600, tracking -0.025em, `text-wrap: balance`. From 768px: 2rem (32px). One rule for every admin screen via `.admin-root #admin-main h1`; screens must not set their own h1 size.
- **Stat number**: 2.5rem (40px), weight 300, tabular numerals, tracking-tight. Rendered by `RollingNumber`.
- **Button label**: primary 1.0625rem (17px) weight 600, sentence case. Secondary and danger 0.9375rem (15px). Small 13px. Quick-action pills 14px.
- **Body**: 0.875rem (14px) on a 20px line; body default line-height 1.5 (admin.css).
- **Label**: 0.875rem weight 600 above each field. Nav group heading 0.75rem weight 600.
- **Caption and table header**: 0.75rem weight 600, muted. Badges 0.75rem weight 600. Keyboard hint 11px.
- **Topbar title**: 0.9375rem weight 600, tracking-tight.
- **OTP digit**: 1.25rem (20px) weight 600, tabular numerals.

### Named Rules
**The One Title Rule.** Page titles inherit the h1 rule. Screens do not restyle h1.

**The Light Numbers Rule.** Large figures are Manrope Light (300). Headings are 600. Nothing in between is set for display.

## Layout

- **Breakpoints** (`tailwind.config.ts`): `xs` max 479px; `sm` max 767px; `s480` 480px; `s640` 640px; `s768` 768px; `lg` 1024px; `s1280` 1280px. The `s` steps are min-width and are the ones to use. `theme.screens` replaces Tailwind's defaults, so `s1280:` is the 1280px step, and `xl:` is redefined here as 1536px (not Tailwind's 1280px). Use `s1280:` for 1280px.
- **Rail**: fixed, 256px (16rem) at 1024px and up. Collapsed, 68px (4.25rem), icons only with tooltips. Hidden below 1024px, replaced by a drawer (`MobileNav`). Collapse state is a cookie; Ctrl/Cmd+B toggles it.
- **Top bar**: sticky, 56px (`h-14`), `z-30`, `bg-background/95`. From 1024px the two side columns are equal (`lg:flex-1 lg:basis-0`), and the search sits in the centre at 288px (`lg:w-72`) so it stays centred.
- **Content column**: `px-4 py-6`; from 768px `px-8 py-8`. Content is offset by the rail width from 1024px. Every page sits in one centred column capped at 1400px (`AdminShell`), so titles share a left edge and nothing stretches across a wide display. Pages do not centre or cap themselves; a form may set a narrower reading width (`max-w-2xl` to `max-w-5xl`) with the left edge kept.
- **Page header** (`components/admin/ui/PageHeader.tsx`): parent link above the title on any page below a list, title with optional badges, one sentence of description (70ch), actions right-aligned and wrapping under the title on narrow screens. At most one primary button per view.
- **Tables**: one bordered, rounded wrapper. Below 640px a table shows the row's name, state and actions; other columns are hidden (`hidden s640:table-cell`) and their key facts repeat as a small second line under the name. Columns that only fit a desktop table (project category, status and order; audit target) hide below 1024px. The permission matrix is the exception: every column stays, the first column is sticky and the table scrolls sideways.
- **Account**: two columns from 1280px (identity left, sign-in methods right).
- **Fresh state**: every panel page wraps its content in `FreshState` (`components/admin/ui/FreshState.tsx`). Next keeps a visited page mounted and hidden; without the wrapper an edit form reopened after a save showed the values from before it. A link or a redirect starts the page from server values; browser back and forward still restore a draft.
- **A secret shown once** (`components/admin/ui/SecretOnce.tsx`, API client and webhook secrets): copied on arrival, with a "Done, hide it" button and a countdown; it hides itself after two minutes and is dropped on leaving the page, so browser Back never shows it again.
- **Compact field** (`fieldCompactClass`): the standard field at 36px, for filter bars and dense rows.
- **Form with an aside** (`formAsideClass`, project and experience editors): one column below 1024px, where the save card (`formSaveClass`) stays pinned 12px above the bottom of the screen so saving never needs a scroll; two columns from 1024px with a 300px aside, 340px from 1280px, 380px from 1536px. The form uses the whole content column. Paired fields (`fieldPairClass`) sit side by side from 640px, go back to one column between 1024px and 1279px where the aside makes the column narrow, and pair again from 1280px.
- **Stat tiles**: 1 column; 2 columns from 640px; 4 columns from 1280px on the dashboard row (`[@media(min-width:1280px)]:grid-cols-4`, `app/admin/(panel)/page.tsx` line 298 and the tiles skeleton at line 862). The traffic panel grids use the same 1280px media query.
- **Leads**: stacked rows below 640px (`s640:hidden` list); table from 640px (`hidden s640:block`).
- **Forms**: one column; two or more columns from 640px (`s640:grid-cols-2`); some filter rows five columns at 1024px.
- **Settings**: two columns (12rem side, flexible content) from 1024px.
- **Sheet**: bottom sheet below 768px, max 88dvh; right-hand panel 28rem wide and full height from 768px.
- **Auth pages**: centred column on the dot ground, `px-4 py-10`, `gap-8`.

## Elevation & Depth

Dark: depth is the plane, not shadow. Ground (6.5% lightness), then card (9.5%), then popover (12%). The only shadow is an inset top highlight plus a soft drop on sheets and the auth card.

Light: depth is shadow. Shadows fall downward.

### Shadow Vocabulary
- **`--admin-lift`** (cards, lists, stat tiles, tables). Light: `0 1px 2px hsl(165 30% 10% / 0.05), 0 12px 28px -16px hsl(165 30% 10% / 0.16)`. Dark: `inset 0 1px 0 hsl(0 0% 100% / 0.045)`.
- **`--admin-pop`** (sheets, toasts, auth card, skeleton card). Light: `0 2px 6px hsl(165 30% 10% / 0.08), 0 24px 48px -20px hsl(165 30% 10% / 0.28)`. Dark: `inset 0 1px 0 hsl(0 0% 100% / 0.06), 0 24px 48px -20px hsl(0 0% 0% / 0.7)`.
- **`--admin-glow`** (primary button only). Light: `0 1px 0 hsl(0 0% 100% / 0.25) inset, 0 8px 18px -8px hsl(252 86% 58% / 0.6)`. Dark: `0 1px 0 hsl(0 0% 100% / 0.35) inset, 0 10px 28px -10px hsl(250 100% 82% / 0.55)`. The button glows; it does not cast a plain shadow.

### Named Rules
**The Plane-Not-Shadow Rule.** In dark, a lighter plane is closer. Do not add a drop shadow to a dark card to show depth.

**The Glow-Only-Primary Rule.** Only the primary button glows. No other control carries `--admin-glow`.

## Shapes

- **Pills** (`rounded-full`): every button, badge, icon disc, quick-action pill, and the sheet grab handle.
- **Nav rows**: 12px (`lg`).
- **Fields and textarea**: 10px (`md`). Auth password and fields: 12px (`rounded-xl`).
- **Cards, stat tiles, lists, tables**: 16px (`2xl`).
- **Sheets, auth card, skeleton card**: 24px (`3xl`). Sheets round only the outer edge.
- **Inner radius rule**: cards carry 24px padding and inner items sit 8 to 12px inside. Corners agree: outer radius minus padding roughly equals inner radius (see `cardClass` in `components/admin/ui/styles.ts`).
- **Borders**: 1px `border` token on cards and fields. Focus uses a 2px ring at 40% (fields) or full (buttons).

## Components

### Buttons
Shared base (`buttonBase` in `components/admin/ui/styles.ts`): inline-flex, centred, 10px gap, nowrap, pill, weight 600, 150ms colour and transform transition on `--ease-out`. Pressed: `scale(0.97)` under `motion-safe` on `:active` for enabled buttons. Focus: 2px violet ring with a 2px offset in the background colour. Disabled: 60% opacity, not-allowed cursor.
- **Primary**: 48px (`h-12`), 24px side padding, violet fill, violet-foreground text, `--admin-glow`, 17px weight 600. Hover: brightness 110%.
- **Secondary**: 48px, 1px `input` border, card fill, 15px. Hover: border to foreground at 50%, fill to muted.
- **Danger**: 48px, destructive fill, destructive-foreground text, 15px. Hover brightness 110%.
- **Small**: 36px (`h-9`), 14px side padding, 13px text, card fill and `input` border. On a coarse pointer it grows to 44px (`[@media(pointer:coarse)]:h-11`).
- **Small danger**: same size, destructive text, border at 50% destructive, hover tint at 10%.
- **Quick-action pills**: small button at 44px (`h-11`) with 16px side padding, 14px text and a muted icon. Scroll sideways below 768px (`no-scrollbar`).

- **Icon button** (`iconButtonClass`): 36px circle, 44px on a coarse pointer, muted icon, always with an `aria-label`. `MoveButtons` is the Up and Down pair of an ordered list.
- **Small primary** (`buttonVariants.smallPrimary`): the one main action inside a dense card or toolbar (Upload image, Save an upload chain). It counts as the view's one primary button.
- **Quiet button** (`quietButtonClass` on `small`): a rare action in a row of actions (Make read-only, Empty account). Muted and borderless until it is pointed at or focused.
- **Quiet delete** (`quietDangerClass` on `small`): a row's delete is muted until it is pointed at or focused, so a list is not a column of red.

### Switch
`.admin-switch` on a real checkbox: 44 by 26px, ink when on, muted knob when off. The hit area reaches 44px on a coarse pointer. It says on or off for a feature; a choice among many stays a checkbox. No transition under reduced motion, and the native box comes back in forced colours.

### Segmented choice
`segmentClass` and `segmentItemClass(current)`: a pill group for a period or a view. The current item is ink, not violet. 32px, 40px on a coarse pointer.

### Fields
- **Style**: 44px (`h-11`), 10px radius, 1px `input` border, background fill, 14px text, 14px side padding. Hover: border to foreground at 50%. Placeholder in muted text.
- **Focus**: border to ring, 2px ring at 40% (`ring-ring/40`). No offset.
- **Textarea**: minimum 96px (`min-h-24`), 10px vertical padding.
- **Disabled**: 60% opacity.
- **Sign-in password field**: 56px (`h-14`), 12px radius (`rounded-xl`), 16px side padding, 16px text (`[&_input]` overrides in `LoginForm.tsx`). Labels sit above the field at 14px weight 600. The email field was not checked for the 56px override.

### Cards
16px radius, 24px padding, 1px border, card fill, `--admin-lift`. Gaps of 16px between groups and 8px between lines. Stat tiles are cards that link (see below).

### Stat Tile
A card link (`components/admin/dashboard/StatTile.tsx`) with a label row (14px, muted, weight 600) and an icon disc (36px, muted fill; violet fill when `tone="attention"` and the value is above zero). The number is 40px Light via `RollingNumber`. A caption below (12px, muted) can carry the change, as a semibold figure. The optional trend is a 7.5 by 1.25rem dot-matrix sparkline. Hover: border to foreground at 25%. Pressed: scale 0.985 under `motion-safe`.

### Status Band
`StatusBand` with up to three `Status` cells: the state of one feature in one card, stacked on phones and side by side from 768px. Each cell is a named region: 12px label, 24px Light figure, one muted line. Used by the AI and Chatbot overviews and by Settings.

### Notice
`Notice` with `tone="danger"` or `"warning"`: icon and tint carry the tone, the text stays ink. `alert` only for news, not for a standing fact. Never a coloured bar on one side.

### Lists
`listFrameClass`: the table card around rows that are not a table (topics, chains, chatbot destinations). Rows are divided by a line and carry their own padding; never a card inside a card.

### Progress Bar
`ProgressBar`: 6px, ink on muted, `aria-hidden`. The words beside it say the same.

### Settings page
`SettingsLayout`: a section list (chip row on small screens, sticky 12rem column from 1024px) beside sections split by a line, at most 896px wide. Used by Settings, Blog writer and Chatbot settings.

### Badges
Pill, 1px border, 10px side padding, 2px vertical padding, 12px weight 600.
- **Neutral**: muted fill, border edge, muted text.
- **Success**: mint text, mint border at 40%, mint fill at 10%.
- **Warning**: amber text, amber border at 40%, amber fill at 10%.
- **Danger** (`badgeDangerClass`): red text, red border at 40%, red fill at 10%. Down, failed, spam.

### Tables
Minimum width 40rem inside a scrolling container (`tableFrameClass`: `overflow-x-auto`, 16px radius, lift shadow; every table uses it). A log row that only leads to its record (emails, chatbot conversations) is a `LinkRow`: a click anywhere on it opens the record, while the link in its first cell stays the keyboard and screen-reader route. Selection boxes use `tableCheckClass` (16px, `block`, so the box sits on the first text line instead of below it). A control whose column folds away on a narrow screen is repeated under the row's name, so no action is desktop-only (projects: feature and order; experience: order; webhook deliveries: the failure reason). Headers 12px weight 600, muted, 12px by 10px padding. Cells 14px, 14px by 12px padding, top-aligned. Table links use `linkClass`: ink, weight 600, underline at 30% that goes full on hover.

### Navigation
- **Rows**: 40px (`min-h-10`) full rail width, 12px radius, 12px side padding, 14px text, 12px gap between icon and label. Idle: muted, weight 500; hover: accent fill, foreground text. Current: primary at 13% fill, foreground text, weight 600, violet icon (`aria-current="page"`).
- **Group heading**: 36px (`h-9`), 12px weight 600, muted. Folds with a chevron; the group holding the current page cannot fold (`aria-disabled`). Accordion uses `grid-template-rows` 200ms.
- **Shortcut keys**: shown on hover or focus, fine pointers only (`[@media(hover:hover)]`). Two-key, space separated (`g p`, `n p`). Convention in `lib/admin/nav.ts`.
- **Collapsed rail**: icon only, label as tooltip (`RailTooltip`) and `sr-only` text.

### Toasts
Popover fill, 16px radius, 16px padding, max width 384px (`max-w-sm`), 14px medium text, pop shadow. Slide in from the edge they sit on (transform and opacity, 300ms `--ease-out`). Success draws its check (see Motion). Info icon muted. Error icon uses hard-coded Tailwind red (`text-red-600 dark:text-red-400`), not a token; recorded as drift, not canonized. Dismiss button 36px, muted, circular.

### Sheet
Native `<dialog>`, card fill, 1px border, pop shadow, 24px top or left radius (outer edge only). Header: 20px by 24px padding, bottom border. Footer: 16px by 24px, top border. Close: 44px circle (`size-11`). Backdrop: ink at 55% (`hsl(165 30% 4% / 0.55)`) with 3px blur; the command palette skips the blur.

### Confirm dialog
`components/admin/ui/ConfirmDialog.tsx`, mounted once in the panel layout. Never `window.confirm`, `alert` or `prompt`.
- `confirmAction(message, label)` for yes or no, `confirmSubmit` on a submit button, `askText` for one line of text, `useLeaveGuard(dirty)` for unsaved changes. `ConfirmSubmitButton` wraps the usual form case.
- The text up to the first question mark is the title (18px, weight 600); the rest says what follows, 14px muted. The confirming button repeats the action ("Delete post"), never "OK" or "Yes".
- Destructive actions use the danger button. Cancel is first in the page and has focus first.
- Phones: a bottom sheet with stacked buttons, clear of the home indicator. From 480px: centred, at most 448px, 16px radius. Reduced motion: a fade only.
- Closing the tab still shows the browser's own warning. A page cannot replace that one.
- Typed confirmation (`TypedConfirm`) stays for restores and other changes that are hard to undo.

### Empty State
Dot-matrix ground (`.admin-dots`), 16px radius, 1px border, 24px side padding, 56px top and bottom padding, centred. Icon disc 56px, card fill, violet icon. Title 18px weight 600. Description 14px muted, 448px max.

### Skeleton
`.admin-skeleton`: card fill, the same 12px dot grid, and a violet-tinted sweep (1.4s, `--ease-in-out`, infinite). Shapes match the content they stand in for (heading bars 28px on auth, 32px on panel; 164px for stat tiles; 144px for panels). Used in `app/admin/(panel)/loading.tsx`, `AuthSkeleton` (24px card), and streamed tile placeholders. A wait shows layout, not a spinner.

`PanelLoading` takes a `variant` that mirrors the page it stands in for: `table` (action, filter row, rows), `form`, `formAside` (fields with an image and save column), `sections` (stacked form cards), `editor`, `dashboard`, `detail`, `cards`, and `title` for the shell before the page is known. Each panel page wraps its content in `<Suspense fallback={<PanelLoading variant=… />}>`; a new page picks the variant that matches its layout.

### One-time code (six cells)
Shared by email code and authenticator code (`OtpField` in `components/admin/auth/LoginForm.tsx`).
- Six cells in a 6-column grid, 8px gap (10px from 480px). Each cell 56px (`h-14`), 12px radius, 1px `input` border, background fill, 20px weight 600 tabular text.
- One real `<input>` sits over the cells, transparent, with `inputMode="numeric"`, `autoComplete="one-time-code"`, `maxLength={20}` for paste. The value is stripped to digits and cut to 6.
- Filled cell: border foreground at 50%. Complete (6 digits): border violet.
- The cell the next digit lands in takes the focus ring (`.otp-current`, 2px ring at 40%) while the real input has keyboard focus (`.peer:focus-visible ~ div > .otp-current`).
- On the sixth digit the form submits itself (`requestSubmit`), unless a request is already pending. Pending dims the cells to 60%.
- Error text under the field: 14px destructive, `animate-[admin-rise_180ms]`.

### Dot Matrix (signature)
One 12px grid, used in every place a surface waits, is empty or identifies the product. Locations:
- Brand mark (`BrandMark`): a 4 by 5 grid spelling an S, 4px pitch, violet dots on the S and foreground at 15% elsewhere. Rail header.
- Stat-tile sparkline (`Sparkline`): 5 rows, last-day column in violet, lit days foreground at 45%, zero days foreground at 15%. Server-rendered SVG.
- Ground (`.admin-dots`): empty states and the auth layout.
- Skeleton (`.admin-skeleton`): loading states.
- Sign-in field (`DotField`): a canvas over the ground that lights dots near the pointer in violet with a short lag. It draws only while the pointer moves and is idle when still or when reduced motion is set.
- Unlock page: the same grid painted by hand (see below).

## Motion

### Tokens
- `--ease-out`: `cubic-bezier(0.23, 1, 0.32, 1)`. Default for feedback and entrance.
- `--ease-in-out`: `cubic-bezier(0.77, 0, 0.175, 1)`. Skeleton sweep.
- `--ease-drawer`: `cubic-bezier(0.32, 0.72, 0, 1)`. Sheet, as a literal in `.admin-sheet`.
- Durations: feedback 150ms (buttons, fields, rows); state 200ms (stat tile, nav accordion, sheet close); toast 300ms; sheet open 320ms; cascade 280ms; roll 300ms; check draw 380ms (80ms delay); skeleton sweep 1400ms.
- Brief target: feedback within 100ms, done within 300ms. Shipped press and colour transitions run 150ms; not all paths meet the 100ms target.

### Named animations
- **Cascade** (`.admin-cascade`): list items rise 6px with opacity 0 to 1, 280ms. The first eight step in at 35 to 145ms; the rest arrive with the last one (158ms).
- **Rise** (`admin-rise`): error text, 180ms. Also the content of an opened `<details>` and of an editor card (`.admin-reveal`), 200ms.
- **Disclosure chevron** (`.admin-disclosure` on a plain-text `<summary>`): rotates 90 degrees, 150ms.
- **Numbers by day**: a chart's daily table sits in a closed disclosure under the chart. A long run of zero days is never on screen by default.
- **Roll** (`.admin-roll`, `RollingNumber`): each digit strip starts 70% up at 0.4 opacity and settles, 300ms, staggered 25ms per digit.
- **Sweep** (`.admin-skeleton::after`): highlight moves across, infinite, 1.4s.
- **Toast slide**: transform and opacity transition, 300ms. A `@starting-style` gives the entry.
- **Row glide** (`components/admin/ui/FlipBody.tsx`): after a reorder in the projects and experience lists, each moved row slides from its old place to its new one, `translateY` only, 200ms, `--ease-out`. Nothing moves under reduced motion. It replaces drag-to-reorder: the arrow buttons stay the one way to reorder, for keyboard and touch alike.
- **Toast exit** (`.admin-toast[data-leaving]`): back down the edge it came from, `translateY(100%) scale(0.96)` and opacity to 0 over 200ms, faster than the 300ms entry. `lib/admin/toast.ts` removes the toast after `TOAST_EXIT_MS`. Reduced motion keeps the fade only.
- **Check draw** (`.admin-draw`): stroke-dashoffset from 1 to 0, 380ms, 80ms delay, on success toasts.
- **Sheet**: slides from its edge (bottom below 768px, right from 768px). Open 320ms, close 200ms: exit faster than enter. Backdrop fades 200ms.
- **Nav accordion**: `grid-template-rows` 0fr to 1fr, opacity, 200ms.
- **Press**: scale 0.97 on buttons, 0.985 on stat tiles, under `motion-safe`.

### Reduced motion
- Skeleton sweep and cascade: `animation: none`.
- Toasts: transition on opacity only; the `@starting-style` transform is removed.
- Check draw: no transition.
- Sheet: slide removed; fade kept (opacity 200ms).
- Roll: `animation: none`.
- Nav accordion, chevron, rail, press scale: `motion-reduce` or `motion-safe` removes the transition.
- Error rise: `motion-reduce:animate-none`.
- Dot field: no drawing; the still grid stays.

### Rules
**The Keyboard Stillness Rule.** Surfaces opened hundreds of times a day, mostly by keyboard, do not animate. The command palette (`.command-palette[open]`) appears at once, with no lift and no backdrop blur.

**The Transform-And-Opacity Rule.** Positional and scale motion uses transform and opacity only. Colour and border changes use their own short transitions on state.

**The Exit-Faster Rule.** Exits are shorter than entrances (sheet 200ms out, 320ms in).

**The Every-Motion-Has-A-Still Rule.** Every named animation has a reduced-motion path listed above.

## Shapes and Icons

Icons come from `components/icons/Icon` (Lucide and Tabler names). Quick-action icons are 16px (`size-4`), sheet close 20px (`size-5`). Quick-action icons are muted; the nav icon is violet only on the current row.

## Do's and Don'ts

### Do:
- **Do** put violet on the primary action, the current nav row, and focus rings.
- **Do** pair status colour with a word: mint for OK, amber for look here.
- **Do** use the shared class strings in `components/admin/ui/styles.ts` for fields, buttons, cards, tables and links.
- **Do** submit a six-digit code as soon as the sixth digit lands.
- **Do** give every motion a reduced-motion path.

### Don't:
- **Don't** make table links violet; they are ink (`linkClass`).
- **Don't** animate command-palette open or close; it is keyboard-initiated and high-frequency.
- **Don't** use `xl:` for 1280px; `theme.screens` has no `xl`. Use `[@media(min-width:1280px)]:`.
- **Don't** use pure black or pure white text, or a drop shadow on dark cards.
- **Don't** replace a skeleton with a spinner.

## Unlock page (plain CSS, not Tailwind)

`lib/admin/unlock-form.ts` builds the break-glass unlock page as a static HTML string. It repeats the admin tokens by hand in its own `:root` block, dark only, and paints the dot grid on its body. These values are not read from `admin.css`. When a token changes in `admin.css`, change the matching value in `unlock-form.ts` in the same commit. Current values: background `#0e1312`, card `#161b1a`, foreground `#dde4e0`, muted `#a2aeaa`, border `#2a3230`, input `#5f6d69`, accent `#b3a3ff`, accent-foreground `#140c31`, error `#f7726e`, dot `rgba(221,228,224,.11)`. Its button is 48px, pill, violet fill (`#b3a3ff`), 17px weight 600.

## Public site (not covered)

The public site keeps its older identity (lime accent, Poppins). Its tokens live in `style/globals.css` and its fonts in `lib/fonts.ts`. This file does not document the public site, and it is undocumented: treat it as a separate system with no written record here.
