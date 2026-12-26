"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { Button } from "@/components/admin/ui/button";
import { badgeClass, badgeDangerClass, badgeSuccessClass, fieldClass, textareaClass } from "@/components/admin/ui/styles";
import Icon from "@/components/icons/Icon";
import type { WritingSectionView } from "@/lib/blog/writing/view";
import { cn } from "@/lib/utils";
import { moveSection, OUTLINE_HEADING_MAX, OUTLINE_MAX_SECTIONS, OUTLINE_NOTES_MAX } from "@sahan-sac/blog-kit/outline";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";

/** A section on the page. `key` is never reused, so a moved row keeps its identity; `id` is set once it is saved. */
export interface OutlineRow {
  key: number;
  id?: string;
  heading: string;
  notes: string;
}

// The Outline as an ordered list: rename, notes, add, remove, and reorder by
// dragging the handle, with the buttons, or with Alt and an arrow key. It sits
// inside the post's <form>, so nothing here has a name or submits.
export default function OutlineEditor({
  rows,
  saved,
  disabled,
  onChange,
}: {
  rows: readonly OutlineRow[];
  /** The saved sections, for the state badges. */
  saved: readonly WritingSectionView[];
  disabled: boolean;
  onChange: (rows: OutlineRow[]) => void;
}) {
  const hintId = useId();
  const list = useRef<HTMLOListElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [announce, setAnnounce] = useState("");
  const [dragKey, setDragKey] = useState<number | null>(null);
  // Where focus goes after the next render: a control of one row, or the Add button.
  const focusAfter = useRef<{ key: number; action: string } | "add" | null>(null);

  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    if (target === "add") {
      addButton.current?.focus();
      return;
    }
    const control = (action: string) => list.current?.querySelector<HTMLElement>(`[data-row="${target.key}"] [data-action="${action}"]`);
    const used = control(target.action);
    // At the top or bottom the used button is disabled and cannot hold focus: use its opposite.
    (used?.matches(":disabled") ? control(target.action === "up" ? "down" : "up") : used)?.focus();
  }, [rows]);

  const nameOf = (row: OutlineRow, index: number) => row.heading.trim() || `section ${index + 1}`;

  function move(from: number, to: number, action: string) {
    if (from < 0 || to < 0 || to >= rows.length || from === to) return;
    focusAfter.current = { key: rows[from]!.key, action };
    onChange(moveSection(rows, from, to));
    setAnnounce(`${nameOf(rows[from]!, from)} moved to position ${to + 1} of ${rows.length}.`);
  }

  function onRowKey(event: KeyboardEvent<HTMLLIElement>, index: number) {
    const target = event.target as HTMLElement;
    // Alt and an arrow moves the caret by paragraph in the notes on a Mac.
    if (disabled || !event.altKey || target.tagName === "TEXTAREA") return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    move(index, index + (event.key === "ArrowUp" ? -1 : 1), target.dataset.action ?? "heading");
  }

  function edit(key: number, change: Partial<Pick<OutlineRow, "heading" | "notes">>) {
    onChange(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  }

  function add() {
    const key = Math.max(-1, ...rows.map((row) => row.key)) + 1;
    focusAfter.current = { key, action: "heading" };
    onChange([...rows, { key, heading: "", notes: "" }]);
    setAnnounce(`Section added at position ${rows.length + 1}.`);
  }

  async function remove(index: number) {
    const row = rows[index]!;
    const written = saved.some((section) => section.id === row.id && section.state === "done");
    if (written && !(await confirmAction(`Remove "${nameOf(row, index)}"? Its finished text is deleted when you save the Outline.`, "Remove"))) return;
    const neighbour = rows[index + 1] ?? rows[index - 1];
    focusAfter.current = neighbour ? { key: neighbour.key, action: "remove" } : "add";
    onChange(rows.filter((each) => each !== row));
    setAnnounce(`${nameOf(row, index)} removed. ${rows.length - 1} ${rows.length === 2 ? "section" : "sections"} left.`);
  }

  return (
    <div>
      <p id={hintId} className="text-xs text-muted-foreground">
        Drag a section by its handle, use Up and Down, or press Alt with an arrow key in the heading.
      </p>
      <ol ref={list} aria-label="Outline sections" aria-describedby={hintId} className="mt-2 space-y-3">
        {rows.length === 0 ? <li className="text-sm text-muted-foreground">No sections yet.</li> : null}
        {rows.map((row, index) => {
          const name = nameOf(row, index);
          const state = saved.find((section) => section.id === row.id)?.state;
          return (
            <li
              key={row.key}
              data-row={row.key}
              onDragOver={(event) => {
                if (dragKey !== null) event.preventDefault();
              }}
              onDrop={(event) => {
                if (dragKey === null) return;
                event.preventDefault();
                setDragKey(null);
                move(rows.findIndex((each) => each.key === dragKey), index, "heading");
              }}
              onKeyDown={(event) => onRowKey(event, index)}
              className={cn("rounded-lg border border-border p-3", dragKey === row.key && "opacity-60")}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  aria-hidden="true"
                  draggable={!disabled}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    // Firefox starts a drag only when some data is set.
                    event.dataTransfer.setData("text/plain", "");
                    const item = event.currentTarget.closest("li");
                    if (item) event.dataTransfer.setDragImage(item, 12, 12);
                    setDragKey(row.key);
                  }}
                  onDragEnd={() => setDragKey(null)}
                  title="Drag to reorder"
                  className="inline-flex min-h-6 min-w-6 cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing"
                >
                  <Icon lucideIconName="GripVertical" className="size-4" />
                </span>
                <span className="text-sm font-semibold tabular-nums">{index + 1}</span>
                {state === "done" ? <span className={badgeSuccessClass}>Written</span> : null}
                {state === "failed" ? <span className={badgeDangerClass}>Failed</span> : null}
                {state === "waiting" ? <span className={badgeClass}>Waiting</span> : null}
                <div className="ml-auto flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" data-action="up" disabled={disabled || index === 0} onClick={() => move(index, index - 1, "up")} aria-label={`Move ${name} up`} className="min-h-6 min-w-6">
                    Up
                  </Button>
                  <Button type="button" variant="outline" size="sm" data-action="down" disabled={disabled || index === rows.length - 1} onClick={() => move(index, index + 1, "down")} aria-label={`Move ${name} down`} className="min-h-6 min-w-6">
                    Down
                  </Button>
                  <Button type="button" variant="ghost" size="sm" data-action="remove" disabled={disabled} onClick={() => remove(index)} aria-label={`Remove ${name}`} className="min-h-6 min-w-6">
                    Remove
                  </Button>
                </div>
              </div>
              <input
                type="text"
                data-action="heading"
                aria-label={`Heading of section ${index + 1}`}
                className={cn(fieldClass, "mt-2")}
                value={row.heading}
                maxLength={OUTLINE_HEADING_MAX}
                disabled={disabled}
                onChange={(event) => edit(row.key, { heading: event.target.value })}
                onKeyDown={(event) => {
                  // Enter would submit the post's form.
                  if (event.key === "Enter") event.preventDefault();
                }}
              />
              <textarea
                aria-label={`Notes for section ${index + 1}`}
                placeholder="Notes for this section (optional)"
                className={cn(textareaClass, "mt-2 min-h-16")}
                value={row.notes}
                maxLength={OUTLINE_NOTES_MAX}
                disabled={disabled}
                onChange={(event) => edit(row.key, { notes: event.target.value })}
              />
            </li>
          );
        })}
      </ol>
      <Button ref={addButton} type="button" variant="outline" size="sm" className="mt-3 min-h-6" disabled={disabled || rows.length >= OUTLINE_MAX_SECTIONS} onClick={add}>
        Add section
      </Button>
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>
    </div>
  );
}
