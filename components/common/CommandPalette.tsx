"use client";

import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import Icon from "@/components/icons/Icon";
import ShortcutHint from "@/components/admin/shell/ShortcutHint";
import { pickRecent, pushRecent, rankCommands, type RankableGroup } from "@/lib/command-match";
import { cn } from "@/lib/utils";

export interface Command {
  id: string;
  label: string;
  /** Extra words that should find this command (not shown). */
  keywords?: string;
  icon?: ReactNode;
  /** Same-origin path only, so nothing in the list can send people off-site. */
  href?: string;
  /** Opens in a new tab. */
  newTab?: boolean;
  perform?: () => void;
  /** Two keys pressed in turn outside any field, e.g. "g l". Shown on the row, so the list teaches it. */
  shortcut?: string;
}

/** Keys as people read them: "g l" renders as G then L. */
export function ShortcutKeys({ shortcut, className }: { shortcut: string; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("flex shrink-0 items-center gap-1", className)}>
      {shortcut.split(" ").map((key, index) => (
        <kbd key={index} className="grid h-5 min-w-5 place-items-center rounded border border-border px-1 font-sans text-[11px] font-medium uppercase text-muted-foreground">
          {key}
        </kbd>
      ))}
    </span>
  );
}

export type CommandGroup = RankableGroup<Command>;

const OPEN_EVENT = "command-palette:open";
const PER_GROUP = 6;
const THEMES = [
  { id: "light", label: "Light theme" },
  { id: "dark", label: "Dark theme" },
  { id: "system", label: "System theme" },
];

/** Opens the palette mounted by the current shell; any number of triggers can call it. */
export const openCommandPalette = () => window.dispatchEvent(new Event(OPEN_EVENT));

function readRecent(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch {
    return []; // storage blocked (private mode) or corrupt: start empty
  }
}

/** Label with the matched letters marked, so people see why it matched. */
function Highlight({ text, indices }: { text: string; indices: number[] }) {
  if (!indices.length) return <>{text}</>;
  const hit = new Set(indices);
  return (
    <>
      {Array.from(text, (ch, i) =>
        hit.has(i) ? (
          <mark key={i} className="bg-transparent font-semibold text-foreground underline decoration-[var(--palette-accent,var(--b-chip-selected))] decoration-2 underline-offset-2">
            {ch}
          </mark>
        ) : (
          <Fragment key={i}>{ch}</Fragment>
        )
      )}
    </>
  );
}

const COLLAPSE = {
  // Label and key hint at every width.
  never: { button: "pl-3 pr-1.5", label: "", hint: "contents" },
  // Icon-only on phones, where there is no ⌘K to teach.
  s640: { button: "w-9 justify-center p-0 s640:w-full s640:justify-start s640:pl-3 s640:pr-1.5", label: "sr-only s640:not-sr-only", hint: "hidden s640:contents" },
  // Icon-only until the header has room for the label.
  xl: { button: "size-[42px] justify-center p-0 xl:w-auto xl:justify-start xl:pl-3 xl:pr-1.5", label: "sr-only xl:not-sr-only", hint: "hidden xl:contents" },
  always: { button: "size-11 justify-center p-0", label: "sr-only", hint: "hidden" },
} as const;

/** A button that opens the shell's palette and shows its shortcut where people click. */
export function CommandPaletteTrigger({ className, collapse = "never" }: { className?: string; collapse?: keyof typeof COLLAPSE }) {
  const style = COLLAPSE[collapse];
  return (
    <button
      type="button"
      onClick={openCommandPalette}
      aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K"
      title={collapse === "never" ? undefined : "Search (⌘K / Ctrl K)"}
      className={cn(
        "press inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-border bg-background/60 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        style.button,
        className
      )}
    >
      <Icon lucideIconName="Search" className="size-4 shrink-0" />
      <span className={style.label}>Search</span>
      <span className={style.hint}>
        <ShortcutHint letter="K" />
      </span>
    </button>
  );
}

/**
 * ⌘K / Ctrl K command palette, mounted once per shell outside any responsive
 * wrapper, so it opens at every width; triggers call openCommandPalette().
 * One loud input; results grouped by what they do, filtered on every key, with
 * the typed letters marked; the first result is always selected so Enter has a
 * target. With nothing typed it leads with what this person ran last. A native
 * modal <dialog> gives the focus trap, Escape, the dimmed backdrop and focus
 * return to the trigger.
 */
export default function CommandPalette({
  groups,
  placeholder = "Search pages and actions…",
  recentKey,
  load,
}: {
  groups: CommandGroup[];
  placeholder?: string;
  /** localStorage key for recent command ids; one per shell. */
  recentKey: string;
  /** Extra searchOnly groups fetched on first open (posts, projects). */
  load?: (signal: AbortSignal) => Promise<CommandGroup[]>;
}) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const loadRef = useRef<AbortController | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [recentIds, setRecentIds] = useState<unknown>([]);
  const [extra, setExtra] = useState<CommandGroup[] | "loading" | "failed" | null>(null);
  const id = useId();

  // Groups sharing a heading merge so each heading shows once; theme switching is built in.
  const all = useMemo<CommandGroup[]>(() => {
    const themes = THEMES.map((t) => ({ id: `theme-${t.id}`, label: t.label, keywords: "appearance mode color", perform: () => setTheme(t.id) }));
    const merged = new Map<string, CommandGroup>();
    for (const group of [...groups, { heading: "Theme", items: themes }, ...(Array.isArray(extra) ? extra : [])]) {
      const seen = merged.get(group.heading);
      merged.set(group.heading, seen ? { ...seen, items: [...seen.items, ...group.items] } : group);
    }
    return [...merged.values()];
  }, [groups, setTheme, extra]);

  const results = useMemo(() => {
    const recent = query.trim() ? [] : pickRecent(recentIds, all.flatMap((group) => group.items));
    return rankCommands(recent.length ? [{ heading: "Recent", items: recent }, ...all] : all, query, PER_GROUP);
  }, [all, query, recentIds]);
  const flat = useMemo(() => results.flatMap((group) => group.items), [results]);

  const open = useCallback(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    setQuery("");
    setActive(0);
    setRecentIds(readRecent(recentKey)); // read on open, never during render: no hydration mismatch
    dialog.showModal();
    if (load && !loadRef.current) {
      const controller = new AbortController();
      loadRef.current = controller;
      setExtra("loading");
      load(controller.signal).then(setExtra, () => {
        if (controller.signal.aborted) return;
        loadRef.current = null; // the next open retries
        setExtra("failed");
      });
    }
  }, [recentKey, load]);
  const close = useCallback(() => dialogRef.current?.close(), []);

  useEffect(() => () => loadRef.current?.abort(), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (dialogRef.current?.open) close();
        else open();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, open);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, open);
    };
  }, [open, close]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const run = useCallback(
    (item: Command) => {
      try {
        localStorage.setItem(recentKey, JSON.stringify(pushRecent(readRecent(recentKey), item.id)));
      } catch {
        // storage blocked: the command still runs
      }
      close();
      if (item.perform) item.perform();
      else if (item.href?.startsWith("/") && !item.href.startsWith("//")) {
        if (item.newTab) window.open(item.href, "_blank", "noopener");
        else router.push(item.href);
      }
    },
    [close, router, recentKey]
  );

  // Two-key shortcuts ("g l"): work anywhere outside a field or an open dialog.
  // The first key waits one second for the second, then is forgotten.
  const shortcuts = useMemo(() => {
    const map = new Map<string, Command>();
    for (const group of all) for (const item of group.items) if (item.shortcut) map.set(item.shortcut, item);
    return map;
  }, [all]);
  useEffect(() => {
    if (!shortcuts.size) return;
    let first = "";
    let timer = 0;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey || event.key.length !== 1 || event.repeat) return;
      if (target?.closest("input, textarea, select, [contenteditable='true'], .ProseMirror, dialog[open], [role='dialog']")) return;
      const key = event.key.toLowerCase();
      const item = first ? shortcuts.get(`${first} ${key}`) : undefined;
      window.clearTimeout(timer);
      if (item) {
        event.preventDefault();
        first = "";
        run(item);
        return;
      }
      first = [...shortcuts.keys()].some((keys) => keys.startsWith(`${key} `)) ? key : "";
      if (first) timer = window.setTimeout(() => (first = ""), 1000);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [shortcuts, run]);

  // Warm the highlighted page, so Enter lands on something already fetched.
  const activeHref = flat[active]?.item.href;
  const activeNewTab = flat[active]?.item.newTab;
  useEffect(() => {
    if (dialogRef.current?.open && activeHref?.startsWith("/") && !activeHref.startsWith("//") && !activeNewTab) router.prefetch(activeHref);
  }, [activeHref, activeNewTab, router]);

  const onInputKey = (event: React.KeyboardEvent) => {
    if (!flat.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((event.key === "ArrowDown" ? active + 1 : active - 1 + flat.length) % flat.length);
    } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      run(flat[active].item);
    }
  };

  const onOptionClick = (event: React.MouseEvent<HTMLElement>) => {
    const row = flat[Number(event.currentTarget.dataset.index)];
    if (row) run(row.item);
  };

  const optionId = (index: number) => `${id}-option-${index}`;
  const typed = query.trim();
  const searching = extra === "loading" && typed !== "";
  const status = !typed
    ? ""
    : flat.length
      ? `${flat.length} result${flat.length === 1 ? "" : "s"}`
      : searching
        ? "Searching posts and projects…"
        : `No results for “${typed}”`;

  return (
    <dialog
      ref={dialogRef}
      aria-label="Command palette"
      onClick={(event) => event.target === event.currentTarget && close()}
      className="command-palette m-0 mx-auto mt-[12dvh] w-[min(640px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-border bg-background p-0 text-foreground shadow-[0_24px_64px_-12px_rgba(0,0,0,0.45)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.06),0_24px_64px_-12px_rgba(0,0,0,0.8)]"
    >
      <div className="flex items-center gap-3 border-b border-border px-4 transition-colors focus-within:border-[var(--palette-accent,var(--b-chip-selected))]">
        <Icon lucideIconName="Search" className="size-5 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onInputKey}
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={flat.length ? optionId(active) : undefined}
          aria-autocomplete="list"
          aria-label="Search commands"
          placeholder={placeholder}
          enterKeyHint="go"
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          className="h-16 min-w-0 flex-1 bg-transparent text-lg font-medium outline-none placeholder:text-muted-foreground"
        />
        <kbd className="rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">Esc</kbd>
      </div>

      <div ref={listRef} id={`${id}-list`} role="listbox" aria-label="Results" className="max-h-[min(420px,50dvh)] overflow-y-auto overscroll-contain p-2">
        {results.map((group, g) => (
          <div key={group.heading} role="group" aria-labelledby={`${id}-group-${g}`} className="pb-1">
            <p id={`${id}-group-${g}`} className="px-3 pb-1 pt-2 text-xs font-medium text-muted-foreground">
              {group.heading}
            </p>
            {group.items.map(({ item, indices, index }) => (
              <div
                key={item.id}
                id={optionId(index)}
                data-index={index}
                role="option"
                aria-selected={index === active}
                onPointerMove={() => index !== active && setActive(index)}
                onClick={onOptionClick}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground",
                  index === active && "bg-accent text-accent-foreground"
                )}
              >
                <span className="grid size-5 shrink-0 place-items-center">{item.icon ?? <Icon name="arrow-narrow-right" className="size-4" />}</span>
                <span className="min-w-0 flex-1 truncate">
                  <Highlight text={item.label} indices={indices} />
                </span>
                {item.newTab ? <span className="text-xs">New tab</span> : null}
                {item.shortcut ? <ShortcutKeys shortcut={item.shortcut} /> : null}
                {index === active ? <kbd aria-hidden="true" className="w-3 text-xs">↵</kbd> : null}
              </div>
            ))}
          </div>
        ))}
        {typed && !flat.length ? (
          <p aria-hidden="true" className="px-3 py-8 text-center text-sm text-muted-foreground">
            {status}
          </p>
        ) : null}
      </div>

      <p role="status" className="sr-only">
        {status}
      </p>
      <div aria-hidden="true" className="flex gap-4 border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
        <span>↑↓ move</span>
        <span>↵ open</span>
        <span>Esc close</span>
        {searching && flat.length ? <span className="ml-auto">Searching posts and projects…</span> : null}
      </div>
    </dialog>
  );
}
