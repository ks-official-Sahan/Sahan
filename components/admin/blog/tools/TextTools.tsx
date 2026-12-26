"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";

import { closeHistory } from "@tiptap/pm/history";
import { DOMParser as ContentParser } from "@tiptap/pm/model";
import { getHTMLFromFragment, type Editor } from "@tiptap/react";
import type { Transaction } from "@tiptap/pm/state";

import { buttonVariants, fieldCompactClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import { WRITING_TONES } from "@sahan-sac/blog-kit/outline";

import { around, isCurrent, mapTarget, replaceTarget, selectionTarget, targetParent, type Target } from "./selection";

// AI tools for the selected text (#158). The suggestion is shown beside the
// original and the post changes only on Accept. The bar sits after the editor
// and sticks to the bottom of the screen, so it is the next Tab stop and stays
// in reach on a phone, however long the post is.

const CHOICES = [
  { value: "rewrite", label: "Rewrite" },
  { value: "expand", label: "Expand" },
  { value: "shorten", label: "Shorten" },
  { value: "grammar", label: "Correct grammar" },
] as const;

const CHANGED = "The selected text has changed since this suggestion was made, so it was not applied. Select the text again.";

interface Suggestion {
  original: string;
  html: string;
}

export default function TextTools({ editor, postId }: { editor: Editor; postId?: string }) {
  const id = useId();
  const [choice, setChoice] = useState("rewrite");
  const [loading, setLoading] = useState(false);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [message, setMessage] = useState("");

  const targetRef = useRef<Target | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const suggestRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const focusNext = useRef<RefObject<HTMLElement | null> | null>(null);

  // Keep the target on its text while the writer edits elsewhere in the post.
  useEffect(() => {
    const follow = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged && targetRef.current) targetRef.current = mapTarget(targetRef.current, transaction.mapping);
    };
    editor.on("transaction", follow);
    return () => {
      editor.off("transaction", follow);
    };
  }, [editor]);

  // Leaving the Visual editor or the page stops the request, on the server too.
  useEffect(() => () => requestRef.current?.abort(), []);

  // After React has drawn the control: a frame can come before that, and the focus would be lost.
  // Only when focus is here, or was on a control that is gone: never away from a writer who moved on.
  useEffect(() => {
    const to = focusNext.current?.current;
    if (!to) return;
    focusNext.current = null;
    const active = document.activeElement;
    if (!active || active === document.body || rootRef.current?.contains(active)) to.focus();
  });

  const moveFocus = (to: RefObject<HTMLElement | null>) => {
    focusNext.current = to;
  };

  async function request(target: Target) {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    targetRef.current = target;
    const original = getHTMLFromFragment(target.slice.content, editor.schema);
    const tone = WRITING_TONES.find((option) => option === choice);

    setSuggestion(null);
    setLoading(true);
    setMessage("Writing a suggestion…");
    moveFocus(cancelRef);

    const fail = (error: string) => {
      setMessage(error);
      moveFocus(suggestRef);
    };
    try {
      const response = await fetch("/api/admin/ai/tools/text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tool: tone ? "tone" : choice, ...(tone ? { tone } : {}), html: original, postId, ...around(editor.state.doc, target) }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok || !data?.ok) return fail(data?.error || "Could not make a suggestion.");
      setSuggestion({ original, html: data.html });
      setMessage("Suggestion ready. Nothing changes until you accept it.");
      moveFocus(panelRef);
    } catch {
      if (!controller.signal.aborted) fail("The AI assistant is unreachable right now.");
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setLoading(false);
      }
    }
  }

  function start() {
    const target = selectionTarget(editor.state);
    if ("problem" in target) setMessage(target.problem);
    else void request(target);
  }

  function cancel() {
    requestRef.current?.abort();
    requestRef.current = null;
    setLoading(false);
    setMessage("Cancelled. Nothing changed.");
    moveFocus(suggestRef);
  }

  /** Ends with the caret back in the post, on the original text when it is still there. */
  function close(text: string) {
    const target = targetRef.current;
    targetRef.current = null;
    setSuggestion(null);
    setMessage(text);
    if (target && isCurrent(editor.state.doc, target)) editor.commands.setTextSelection({ from: target.from, to: target.to });
    editor.commands.focus();
  }

  function accept() {
    const target = targetRef.current;
    if (!suggestion || !target) return;
    if (!isCurrent(editor.state.doc, target)) return close(CHANGED);
    const body = new DOMParser().parseFromString(suggestion.html, "text/html").body;
    const content = ContentParser.fromSchema(editor.schema).parse(body, { topNode: targetParent(editor.state.doc, target) }).content;
    const transaction = replaceTarget(editor.state, target, content);
    if (!transaction) return close(CHANGED);
    targetRef.current = null;
    editor.view.dispatch(transaction);
    // What is typed next is its own undo step too.
    editor.view.dispatch(closeHistory(editor.state.tr));
    close("Suggestion applied. Undo brings the original back.");
  }

  function retry() {
    const target = targetRef.current;
    if (!target || !isCurrent(editor.state.doc, target)) return close(CHANGED);
    void request(target);
  }

  return (
    <div ref={rootRef} role="group" aria-label="AI tools for selected text" className="sticky bottom-2 z-10 rounded-md border border-input bg-card p-3 shadow-[var(--admin-lift)]">
      {suggestion ? (
        <div ref={panelRef} tabIndex={-1} role="group" aria-label="Suggestion" className="mb-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <div className="grid max-h-[40dvh] grid-cols-1 gap-3 overflow-y-auto overscroll-contain s640:grid-cols-2">
            <Passage title="Original" html={suggestion.original} />
            <Passage title="Suggestion" html={suggestion.html} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={buttonVariants.primary} onClick={accept}>
              Accept
            </button>
            <button type="button" className={buttonVariants.secondary} onClick={() => close("Suggestion discarded. Nothing changed.")}>
              Discard
            </button>
            <button type="button" className={buttonVariants.secondary} onClick={retry}>
              Try again
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${id}-tool`} className="text-xs font-semibold">
          Improve selected text
        </label>
        <select id={`${id}-tool`} value={choice} onChange={(event) => setChoice(event.target.value)} disabled={loading} className={cn(fieldCompactClass, "min-w-0 flex-1 s640:max-w-56")}>
          {CHOICES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
          <optgroup label="Change tone">
            {WRITING_TONES.map((tone) => (
              <option key={tone} value={tone}>
                {tone} tone
              </option>
            ))}
          </optgroup>
        </select>
        {loading ? (
          <button ref={cancelRef} type="button" className={buttonVariants.small} onClick={cancel}>
            Cancel
          </button>
        ) : (
          <button ref={suggestRef} type="button" className={buttonVariants.small} onClick={start}>
            Suggest
          </button>
        )}
      </div>
      <p role="status" className={cn("text-xs text-muted-foreground", message && "mt-2")}>
        {message}
      </p>
    </div>
  );
}

/** One side of the comparison. Its links are for reading: following one would leave the unsaved post. */
function Passage({ title, html }: { title: string; html: string }) {
  return (
    <section aria-label={title} className="min-w-0 rounded-md border border-border bg-background p-3">
      <h3 className="mb-1 text-xs font-semibold text-muted-foreground">{title}</h3>
      {/* The original is the editor's own output; the suggestion was sanitized on the server (lib/cms/selection-html.ts). */}
      <div
        className="post-content break-words text-sm"
        onClickCapture={(event) => {
          if ((event.target as HTMLElement).closest("a")) event.preventDefault();
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </section>
  );
}
