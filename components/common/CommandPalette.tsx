"use client";

import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import Icon from "@/components/icons/Icon";
import ShortcutHint from "@/components/admin/shell/ShortcutHint";
import { matchCommand } from "@/lib/command-match";
import { cn } from "@/lib/utils";

export interface Command {
  id: string;
  label: string;
  /** Extra words that should find this command (not shown). */
  keywords?: string;
  icon?: ReactNode;
  href?: string;
  /** Opens in a new tab. */
  external?: boolean;
  perform?: () => void;
}

export interface CommandGroup {
  heading: string;
  items: Command[];
}

const THEMES = [
  { id: "light", label: "Light theme" },
  { id: "dark", label: "Dark theme" },
  { id: "system", label: "System theme" },
];

/** Label with the matched letters marked, so people see why it matched. */
function Highlight({ text, indices }: { text: string; indices: number[] }) {
  if (!indices.length) return <>{text}</>;
  const hit = new Set(indices);
  return (
    <>
      {[...text].map((ch, i) =>
        hit.has(i) ? (
          <mark key={i} className="bg-transparent font-semibold text-foreground underline decoration-[#91FF00] decoration-2 underline-offset-2">
            {ch}
          </mark>
        ) : (
          <Fragment key={i}>{ch}</Fragment>
        )
      )}
    </>
  );
}

/**
 * ⌘K / Ctrl K command palette: one input, results grouped by what they do,
 * filtered on every key, first result always selected so Enter has a target.
 * A native modal <dialog> gives focus trapping, Escape and the backdrop.
 */
export default function CommandPalette({
  groups,
  placeholder = "Search pages and actions…",
  triggerClassName,
}: {
  groups: CommandGroup[];
  placeholder?: string;
  triggerClassName?: string;
}) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const id = useId();

  const all = useMemo<CommandGroup[]>(
    () => [
      ...groups,
      { heading: "Theme", items: THEMES.map((t) => ({ id: `theme-${t.id}`, label: t.label, keywords: "appearance mode color", perform: () => setTheme(t.id) })) },
    ],
    [groups, setTheme]
  );

  // Filter and rank inside each group; groups keep their order, empty ones drop.
  const results = useMemo(() => {
    let index = 0;
    return all
      .map((group) => ({
        heading: group.heading,
        items: group.items
          .map((item) => {
            const onLabel = matchCommand(query, item.label);
            const onKeywords = onLabel ? null : item.keywords ? matchCommand(query, item.keywords) : null;
            const match = onLabel ?? (onKeywords && { score: onKeywords.score - 40, indices: [] });
            return match ? { item, match } : null;
          })
          .filter((row): row is NonNullable<typeof row> => row !== null)
          .sort((a, b) => b.match.score - a.match.score),
      }))
      .filter((group) => group.items.length)
      .map((group) => ({ ...group, items: group.items.map((row) => ({ ...row, index: index++ })) }));
  }, [all, query]);
  const flat = useMemo(() => results.flatMap((group) => group.items), [results]);

  const open = useCallback(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    setQuery("");
    setActive(0);
    dialog.showModal();
  }, []);
  const close = useCallback(() => dialogRef.current?.close(), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (dialogRef.current?.open) close();
        else open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const run = useCallback(
    (item: Command) => {
      close();
      if (item.perform) item.perform();
      else if (item.href && item.external) window.open(item.href, "_blank", "noopener");
      else if (item.href) router.push(item.href);
    },
    [close, router]
  );

  const onInputKey = (event: React.KeyboardEvent) => {
    if (!flat.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((active + step + flat.length) % flat.length);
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

  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-haspopup="dialog"
        aria-keyshortcuts="Meta+K Control+K"
        className={cn(
          "press inline-flex h-9 items-center gap-2 rounded-full border border-border bg-background/60 pl-3 pr-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          triggerClassName
        )}
      >
        <Icon lucideIconName="Search" className="size-4" />
        <span>Search</span>
        <ShortcutHint letter="K" />
      </button>

      <dialog
        ref={dialogRef}
        aria-label="Command palette"
        onClick={(event) => event.target === event.currentTarget && close()}
        className="command-palette m-0 mx-auto mt-[12vh] w-[min(640px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-border bg-background p-0 text-foreground shadow-[0_24px_64px_-12px_rgba(0,0,0,0.45)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.06),0_24px_64px_-12px_rgba(0,0,0,0.8)]"
      >
        <div className="flex items-center gap-3 border-b border-border px-4">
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
            spellCheck={false}
            autoComplete="off"
            className="h-16 min-w-0 flex-1 bg-transparent text-lg font-medium outline-none placeholder:text-muted-foreground"
          />
          <kbd className="rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">Esc</kbd>
        </div>

        <div ref={listRef} id={`${id}-list`} role="listbox" aria-label="Results" className="max-h-[min(420px,55vh)] overflow-y-auto overscroll-contain p-2">
          {results.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">
              No results for “{query.trim()}”
            </p>
          ) : (
            results.map((group) => (
              <div key={group.heading} role="group" aria-labelledby={`${id}-${group.heading}`} className="pb-1">
                <p id={`${id}-${group.heading}`} className="px-3 pb-1 pt-2 text-xs font-medium text-muted-foreground">
                  {group.heading}
                </p>
                {group.items.map(({ item, match, index }) => (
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
                      <Highlight text={item.label} indices={match.indices} />
                    </span>
                    {item.external ? <span className="text-xs">New tab</span> : null}
                    {index === active ? <kbd aria-hidden="true" className="text-xs">↵</kbd> : null}
                  </div>
                ))}
              </div>
            ))
          )}
        </div>

        <div aria-hidden="true" className="flex gap-4 border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          <span>↑↓ move</span>
          <span>↵ open</span>
          <span>Esc close</span>
        </div>
      </dialog>
    </>
  );
}
