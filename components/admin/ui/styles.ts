// Shared class names for admin forms and tables, so every screen looks alike.
// Tokens, shadows and easings come from app/admin/admin.css.

const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const fieldLook =
  "rounded-md border border-input bg-background text-sm text-foreground transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground hover:border-foreground/50 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

export const fieldClass = `block h-11 w-full px-3.5 disabled:opacity-60 ${fieldLook}`;

/** For a filter bar or a dense row: the same field at 36px. */
export const fieldCompactClass = `h-9 px-3 ${fieldLook}`;

export const textareaClass = `block min-h-24 w-full px-3.5 py-2.5 ${fieldLook}`;

// Press feedback on touch-down (:active), 160ms; a pill; label says what happens.
const buttonBase = `inline-flex shrink-0 items-center justify-center gap-2.5 whitespace-nowrap rounded-full font-semibold transition-[color,background-color,border-color,box-shadow,transform] duration-150 ease-out-strong motion-safe:enabled:active:scale-[0.97] ${focus} disabled:cursor-not-allowed disabled:opacity-60`;
// The small sizes stay 36px for a mouse and grow to a 44px target under a finger.
const smallBase = `${buttonBase} h-9 px-3.5 text-[13px] [@media(pointer:coarse)]:h-11`;

export const buttonVariants = {
  primary: `${buttonBase} h-12 bg-primary px-6 text-[1.0625rem] text-primary-foreground shadow-[var(--admin-glow)] hover:brightness-110`,
  /** The main action where a 48px pill is too big: a toolbar, or a card that saves by itself. */
  smallPrimary: `${smallBase} bg-primary text-primary-foreground hover:brightness-110`,
  secondary: `${buttonBase} h-12 border border-input bg-card px-6 text-[0.9375rem] hover:border-foreground/50 hover:bg-muted`,
  danger: `${buttonBase} h-12 bg-destructive px-6 text-[0.9375rem] text-destructive-foreground hover:brightness-110`,
  small: `${smallBase} border border-input bg-card hover:border-foreground/50 hover:bg-muted`,
  smallDanger: `${smallBase} border border-destructive/50 bg-card text-destructive hover:bg-destructive/10`,
} as const;

export type ButtonVariant = keyof typeof buttonVariants;

// Corners agree: 16px outside, 24px padding, 8-12px inside.
export const cardClass = "rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-[var(--admin-lift)]";
// Phones get the table at screen width (pages hide secondary columns there); wider screens keep a floor.
export const tableClass = "w-full text-left text-sm s640:min-w-[40rem]";
// One frame for every table: a card that scrolls sideways when it must.
export const tableFrameClass = "relative overflow-x-auto overscroll-x-contain rounded-2xl border border-border bg-card shadow-[var(--admin-lift)]";
/** The same card around a list whose rows carry their own padding and dividers. */
export const listFrameClass = "overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--admin-lift)]";
/** Rows inside a section card: a quiet outline, no second lift. */
export const insetListClass = "divide-y divide-border overflow-hidden rounded-xl border border-border";
/** On a `small` button beside others that matter more: no outline until it is pointed at. */
export const quietButtonClass = "border-transparent bg-transparent text-muted-foreground hover:text-foreground";
/** The tiles of the Media library: 2 columns on phones, 5 from 1280px. */
export const tileGridClass = "grid grid-cols-2 gap-4 s640:grid-cols-3 lg:grid-cols-4 s1280:grid-cols-5";
/**
 * A table's selection box. `block` drops the inline baseline gap, which pushed
 * the box below its row's text; a body cell adds `mt-0.5` so the 16px box
 * centres on the 20px first line.
 */
export const tableCheckClass = "block size-4 cursor-pointer accent-primary disabled:cursor-default";
/**
 * A form with an aside. One column on phones and tablets, where the save card
 * (`formSaveClass`, with a `data-pinned-save` attribute so admin.css keeps
 * focused fields clear of it) stays at the bottom of the screen; two columns from 1024px.
 * Flex below 1024px on purpose: a grid item cannot stick outside its own row.
 */
export const formAsideClass = "flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] s1280:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]";
export const formSaveClass = "sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-10 p-3 shadow-[var(--admin-pop)] lg:static lg:p-6 lg:shadow-[var(--admin-lift)]";
/** Paired fields: side by side when the column has room, which it does not between 1024px and 1279px beside the aside. */
export const fieldPairClass = "grid grid-cols-1 gap-4 s640:grid-cols-2 lg:grid-cols-1 s1280:grid-cols-2";
/** A segmented choice (period, view): `segmentItemClass` marks the current one in ink, so the violet stays with the page's action. */
export const segmentClass = "inline-flex max-w-full flex-wrap gap-0.5 rounded-full border border-border bg-card p-1";
export const segmentItemClass = (current: boolean) =>
  `inline-flex h-8 items-center whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold transition-colors duration-150 ${focus} [@media(pointer:coarse)]:h-10 ${current ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`;
/** A square-target icon button for a dense row (move, remove): 36px, 44px under a finger. Always with an aria-label. */
export const iconButtonClass = `inline-grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-[color,background-color,transform] duration-150 ease-out-strong hover:bg-muted hover:text-foreground motion-safe:enabled:active:scale-[0.94] ${focus} disabled:cursor-not-allowed disabled:opacity-35 [@media(pointer:coarse)]:size-11`;
/** On a `small` button for a row's delete: quiet until it is pointed at or focused, so a list is not a column of red. */
export const quietDangerClass = "border-transparent bg-transparent text-muted-foreground hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive focus-visible:text-destructive";
export const thClass = "px-3 py-2.5 text-xs font-semibold text-muted-foreground";
export const tdClass = "px-3 py-3.5 align-top";
export const badgeClass =
  "inline-flex items-center whitespace-nowrap rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground";
// Status in colour and words: mint means fine, amber means look here.
export const badgeSuccessClass = "inline-flex items-center whitespace-nowrap gap-1.5 rounded-full border border-success/40 bg-success/10 px-2.5 py-0.5 text-xs font-semibold text-success";
export const badgeWarningClass = "inline-flex items-center whitespace-nowrap gap-1.5 rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-xs font-semibold text-warning";
export const badgeDangerClass = "inline-flex items-center whitespace-nowrap gap-1.5 rounded-full border border-destructive/40 bg-destructive/10 px-2.5 py-0.5 text-xs font-semibold text-destructive";
// Ink, not violet: the accent is kept for actions and the current item, and a
// table full of violet links spends it.
export const linkClass = `rounded-sm font-semibold text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground ${focus}`;
