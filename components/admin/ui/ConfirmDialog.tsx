"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { flushSync } from "react-dom";

import { cn } from "@/lib/utils";
import { buttonVariants, fieldClass } from "./styles";

// The admin's one confirmation dialog. ConfirmHost is mounted once, in the panel
// layout; code asks with confirmAction() (yes or no), confirmSubmit() (a submit
// button) or askText() (one line of text). A native modal <dialog>, so it opens
// above an open sheet, traps focus, closes on Escape and gives focus back.

interface Ask {
  /** New for every question, so typed text never carries over to the next one. */
  id: number;
  message: string;
  confirmLabel: string;
  danger: boolean;
  field?: { label: string; hint?: string; value: string };
  /** The typed text ("" without a field), or null for no. */
  answer: (value: string | null) => void;
}

let asked = 0;
let show: ((ask: Ask) => void) | null = null;

const DESTRUCTIVE = /^(Delete|Remove|Clear|Disable|Discard|Revoke)\b/;

function ask(request: Omit<Ask, "id" | "answer">): Promise<string | null> {
  return new Promise((resolve) => {
    if (!show) return resolve(null);
    show({ ...request, id: ++asked, answer: resolve });
  });
}

/** Asks before an action. The text up to the first question mark is the title; the rest is what follows from it. */
export async function confirmAction(message: string, confirmLabel: string, danger = DESTRUCTIVE.test(message)): Promise<boolean> {
  return (await ask({ message, confirmLabel, danger })) !== null;
}

/** Asks for one line of text. Null when cancelled. */
export function askText(title: string, field: { label: string; hint?: string; value?: string }, confirmLabel: string): Promise<string | null> {
  return ask({ message: title, confirmLabel, danger: false, field: { ...field, value: field.value ?? "" } });
}

/** onClick for a submit button: checks the form, asks, then submits with this same button, so its name and value are sent. */
export async function confirmSubmit(event: MouseEvent<HTMLButtonElement>, message: string, confirmLabel: string, danger?: boolean): Promise<void> {
  event.preventDefault();
  const button = event.currentTarget;
  if (!button.form?.reportValidity()) return;
  if ((await confirmAction(message, confirmLabel, danger)) && button.isConnected && !button.disabled) button.form?.requestSubmit(button);
}

/**
 * While `dirty`, following a link inside the admin asks first. Closing or reloading the
 * tab still shows the browser's own warning: a page cannot replace that one.
 */
export function useLeaveGuard(dirty: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const leave = (event: globalThis.MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      // A new tab or a download keeps this page open.
      if (!link || link.target === "_blank" || link.download || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const url = new URL(link.href, window.location.href);
      const here = window.location;
      // Another site unloads the page (warn above); the same page is only a jump within it.
      if (url.origin !== here.origin || (url.pathname === here.pathname && url.search === here.search)) return;
      event.preventDefault();
      event.stopPropagation();
      void confirmAction("Leave this page? Your unsaved changes are lost.", "Leave", true).then((yes) => {
        if (yes) router.push(`${url.pathname}${url.search}${url.hash}`);
      });
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", leave, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", leave, true);
    };
  }, [dirty, router]);
}

export function ConfirmHost() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pending = useRef<Ask | null>(null);
  const [current, setCurrent] = useState<Ask | null>(null);
  const pathname = usePathname();
  const id = useId();

  const finish = (value: string | null) => {
    pending.current?.answer(value);
    pending.current = null;
    dialogRef.current?.close();
  };

  useEffect(() => {
    show = (next) => {
      pending.current?.answer(null);
      pending.current = next;
      // Drawn at once, even when asked from inside a transition, which would otherwise hold it back.
      flushSync(() => setCurrent(next));
      const dialog = dialogRef.current;
      if (dialog && !dialog.open) dialog.showModal();
    };
    return () => {
      show = null;
    };
  }, []);

  // Leaving the page means no.
  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      pending.current?.answer(null);
      pending.current = null;
      dialog?.close();
    };
  }, [pathname]);

  // A quoted name may hold its own question mark, so the split looks after it.
  const cut = current ? current.message.indexOf("? ", Math.max(0, current.message.lastIndexOf('"'))) : -1;
  const title = current && cut >= 0 ? current.message.slice(0, cut + 1) : current?.message;
  const detail = current && cut >= 0 ? current.message.slice(cut + 2) : null;

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={detail ? `${id}-detail` : undefined}
      // React passes on events of a nested dialog; only this one's own close counts.
      onClose={(event) => {
        if (event.target === event.currentTarget && !event.currentTarget.open) finish(null);
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) finish(null);
      }}
      className="admin-sheet admin-confirm m-0 mx-auto mt-auto max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-3xl border border-border bg-card p-0 text-foreground shadow-[var(--admin-pop)] s480:my-auto s480:w-[calc(100%-2rem)] s480:max-w-md s480:rounded-2xl"
    >
      {current ? (
        <form
          key={current.id}
          className="px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            finish(current.field ? String(new FormData(event.currentTarget).get("text") ?? "").trim() : "");
          }}
        >
          <h2 id={`${id}-title`} className="text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">
            {title}
          </h2>
          {detail ? (
            <p id={`${id}-detail`} className="mt-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">
              {detail}
            </p>
          ) : null}
          {current.field ? (
            <div className="mt-4">
              <label htmlFor={`${id}-text`} className="text-sm font-medium">
                {current.field.label}
              </label>
              <input
                id={`${id}-text`}
                name="text"
                autoFocus
                defaultValue={current.field.value}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                inputMode="url"
                enterKeyHint="done"
                aria-describedby={current.field.hint ? `${id}-hint` : undefined}
                className={cn(fieldClass, "mt-1.5")}
              />
              {current.field.hint ? (
                <p id={`${id}-hint`} className="mt-1.5 text-xs text-muted-foreground">
                  {current.field.hint}
                </p>
              ) : null}
            </div>
          ) : null}
          {/* Cancel is first in the page, so it has focus first: a stray Enter changes nothing. */}
          <div className="mt-6 flex flex-col gap-2 s480:flex-row s480:justify-end">
            <button type="button" className={buttonVariants.secondary} onClick={() => finish(null)}>
              {current.confirmLabel.startsWith("Cancel") ? "Go back" : "Cancel"}
            </button>
            <button type="submit" data-confirm className={current.danger ? buttonVariants.danger : buttonVariants.primary}>
              {current.confirmLabel}
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
