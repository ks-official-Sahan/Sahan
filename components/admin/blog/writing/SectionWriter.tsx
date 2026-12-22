"use client";

import { useEffect, useRef, useState } from "react";

import { badgeDangerClass, badgeSuccessClass, buttonVariants } from "@/components/admin/ui/styles";
import Icon from "@/components/icons/Icon";
import { applyLateSectionAction } from "@/lib/actions/blog-sections";
import type { LateSection, Placement, SavedPost } from "@/lib/blog/writing/sections";
import type { WritingView } from "@/lib/blog/writing/view";
import { cn } from "@/lib/utils";
import { firstUnfinished, sectionPrint } from "@sahan-sac/blog-kit/sections";
import type { SourcesPreview } from "@sahan-sac/blog-kit/sources";

/** What the editor did with a section the server saved in the post. */
export type PostUpdate =
  | "applied"
  /** The section has unsaved edits here: they were kept, so ask. */
  | "edited"
  /** The saved post has other changes this page does not show. */
  | "elsewhere";

export interface SectionWriterProps {
  /** The saved session; `writing.settings.model` is the model chosen for this post, or null. */
  writing: WritingView;
  /** True while the Outline has unsaved changes or is being saved or planned: do not start a section then. */
  disabled: boolean;
  /** Hand back the session after a section was saved, so the Outline above shows its new state. */
  onWriting: (writing: WritingView) => void;
  /** Brings the editor in line with the post the server saved. */
  onPost: (saved: SavedPost) => PostUpdate;
  /** Puts a section's text into the editor, over unsaved edits in that section. */
  onPlace: (placement: Placement) => void;
}

type Question =
  | { kind: "late"; error: string; late: LateSection }
  | { kind: "edited"; placement: Placement }
  | { kind: "rewrite"; sectionId: string }
  | { kind: "sources"; preview: SourcesPreview; target: Target | undefined };

interface Target {
  sectionId: string;
  rewrite: true;
}

interface Reply {
  ok: boolean;
  error?: string;
  writing?: WritingView;
  post?: SavedPost | null;
  mentions?: number;
  latest?: WritingView;
  late?: LateSection | null;
  preview?: SourcesPreview;
}

const UNREACHABLE = "The server did not answer. If the section was finished, it is saved: reload the page to see it.";
const ELSEWHERE = "The post was also changed somewhere else. Reload the page before you save, to see all of it.";

/** The place under the Outline where its sections are written, one request each. Shown once the Outline has a section. */
export default function SectionWriter(props: SectionWriterProps) {
  const { writing, disabled } = props;
  // A section takes many seconds: when it is ready, use what the page shows then.
  const live = useRef(props);
  useEffect(() => {
    live.current = props;
  });
  const stop = useRef(false);
  useEffect(() => {
    stop.current = false;
    return () => {
      stop.current = true;
    };
  }, []);
  const questionRef = useRef<HTMLDivElement>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [digest, setDigest] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [warning, setWarning] = useState<string | null>(null);

  useEffect(() => {
    if (question) questionRef.current?.focus();
  }, [question]);

  const { sections } = writing;
  const next = firstUnfinished(sections);
  const done = sections.filter(({ state }) => state === "done").length;
  const headingOf = (id: string) => sections.find((section) => section.id === id)?.heading ?? "this section";

  /** False when the writer has to answer first. */
  function showSaved(saved: SavedPost | null | undefined): boolean {
    const update = saved ? live.current.onPost(saved) : "elsewhere";
    if (update === "elsewhere") setWarning(ELSEWHERE);
    if (update !== "edited" || !saved) return true;
    setQuestion({ kind: "edited", placement: saved.placement });
    return false;
  }

  /** Writes one section; null when writing has to stop. */
  async function writeOne(current: WritingView, target: Target | undefined, confirmed: string | undefined): Promise<WritingView | null> {
    let reply: Reply;
    try {
      const response = await fetch("/api/admin/ai/writing/section", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: current.id, version: current.version, ...target, sourcesDigest: confirmed }),
      });
      reply = (await response.json().catch(() => null)) ?? { ok: false, error: response.status === 404 ? "This Outline no longer exists." : UNREACHABLE };
    } catch {
      reply = { ok: false, error: UNREACHABLE };
    }

    const latest = reply.writing ?? reply.latest;
    if (latest) live.current.onWriting(latest);
    if (reply.mentions) setWarning("The new text may name a private source. Read it before you publish.");
    if (reply.ok && reply.writing) return showSaved(reply.post) ? reply.writing : null;
    if (reply.preview) setQuestion({ kind: "sources", preview: reply.preview, target });
    else if (reply.late) setQuestion({ kind: "late", error: reply.error ?? "", late: reply.late });
    else setError(reply.error ?? UNREACHABLE);
    return null;
  }

  /** Writes `target`, or every unfinished section in order. */
  async function write(target?: Target, confirmed = digest) {
    stop.current = false;
    setStopping(false);
    setQuestion(null);
    setError(null);
    setWarning(null);
    let current: WritingView | null = writing;
    while (current) {
      const section = target ? current.sections.find(({ id }) => id === target.sectionId) : firstUnfinished(current.sections);
      if (!section) break;
      setBusyId(section.id);
      setNotice(`Writing "${section.heading}"…`);
      current = await writeOne(current, target, confirmed);
      setNotice(current ? `"${section.heading}" is saved.` : "");
      if (target || stop.current) break;
      if (current && firstUnfinished(current.sections) && live.current.disabled) {
        setNotice("Writing stopped because the Outline has unsaved changes. Save it, then continue.");
        break;
      }
      if (current && !firstUnfinished(current.sections)) setNotice("Every section is written. The post is a draft: read it before you publish.");
    }
    setBusyId(null);
    setStopping(false);
  }

  async function useLate(late: LateSection) {
    setQuestion(null);
    setBusyId(late.sectionId);
    try {
      const result = await applyLateSectionAction(late);
      const latest = result.ok ? result.writing : result.latest;
      if (latest) live.current.onWriting(latest);
      if (!result.ok) setError(result.error);
      else {
        setNotice(`"${headingOf(late.sectionId)}" is saved.`);
        showSaved(result.post);
      }
    } catch {
      setError(UNREACHABLE);
    }
    setBusyId(null);
  }

  const locked = disabled || busyId !== null || question !== null;
  const secondary = buttonVariants.secondary;

  return (
    <section aria-label="Sections" aria-busy={busyId !== null} className="space-y-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">
          Sections <span className="font-normal text-muted-foreground">{`${done} of ${sections.length} written`}</span>
        </h3>
        {busyId ? (
          <button
            type="button"
            disabled={stopping}
            onClick={() => {
              stop.current = true;
              setStopping(true);
            }}
            className={secondary}
          >
            {stopping ? "Stopping…" : "Stop after this section"}
          </button>
        ) : next ? (
          <button type="button" disabled={locked} onClick={() => void write()} className={cn(secondary, "gap-2")}>
            <Icon name="sparkles" className="size-[15px]" />
            {next.state === "failed" ? "Try again" : done > 0 ? "Continue writing" : "Write the sections"}
          </button>
        ) : null}
      </div>

      <ol aria-label="Sections and their state" className="divide-y divide-border">
        {sections.map((section) => (
          <li key={section.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <span className="min-w-0 flex-1 break-words">
              {section.heading}
              {section.writtenBy ? <span className="block break-all text-xs text-muted-foreground">{`Written by ${section.writtenBy}`}</span> : null}
              {section.error && busyId !== section.id ? <span className="block text-xs text-destructive">{section.error}</span> : null}
            </span>
            {busyId === section.id ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Icon lucideIconName="Loader2" className="size-[15px] animate-spin motion-reduce:animate-none" />
                Writing
              </span>
            ) : section.state === "done" ? (
              <>
                <span className={badgeSuccessClass}>Written</span>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => setQuestion({ kind: "rewrite", sectionId: section.id })}
                  aria-label={`Rewrite ${section.heading}`}
                  className="min-h-6 rounded-sm px-1 text-xs font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  Rewrite
                </button>
              </>
            ) : section.state === "failed" ? (
              <span className={badgeDangerClass}>Failed</span>
            ) : (
              <span className="text-xs text-muted-foreground">Waiting</span>
            )}
          </li>
        ))}
      </ol>

      {question ? (
        <div
          ref={questionRef}
          tabIndex={-1}
          role="alertdialog"
          aria-label="A question about this section"
          className="space-y-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {question.kind === "late" ? (
            <>
              <p>{`${question.error} Use the new text for "${headingOf(question.late.sectionId)}"? It replaces what the section says now.`}</p>
              <p tabIndex={0} role="region" aria-label="The new text" className="max-h-48 overflow-y-auto whitespace-pre-line rounded-md bg-card p-3 text-xs">
                {sectionPrint(question.late.html)}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void useLate(question.late)} className={secondary}>
                  Use the new text
                </button>
                <button type="button" onClick={() => setQuestion(null)} className={secondary}>
                  Discard it
                </button>
              </div>
            </>
          ) : question.kind === "edited" ? (
            <>
              <p>{`You have unsaved edits in "${headingOf(question.placement.sectionId)}", so its new text is not in the editor. Which one do you want to keep?`}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    live.current.onPlace(question.placement);
                    setQuestion(null);
                  }}
                  className={secondary}
                >
                  Use the new text
                </button>
                <button type="button" onClick={() => setQuestion(null)} className={secondary}>
                  Keep my edits
                </button>
              </div>
            </>
          ) : question.kind === "rewrite" ? (
            <>
              <p>{`Write "${headingOf(question.sectionId)}" again? Its text in the post is replaced, up to the next level-2 heading. The old version stays in the post's history.`}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={disabled} onClick={() => void write({ sectionId: question.sectionId, rewrite: true })} className={secondary}>
                  Rewrite it
                </button>
                <button type="button" onClick={() => setQuestion(null)} className={secondary}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <>
              <p>The AI Provider gets this text from the Post sources with each section. Check it first.</p>
              <pre tabIndex={0} role="region" aria-label="Text from the Post sources" className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-card p-3 text-xs">
                {question.preview.text}
              </pre>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setDigest(question.preview.digest);
                    void write(question.target, question.preview.digest);
                  }}
                  className={secondary}
                >
                  Send this and write
                </button>
                <button type="button" onClick={() => setQuestion(null)} className={secondary}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {warning ? (
        <p role="alert" className="text-sm text-warning">
          {warning}
        </p>
      ) : null}
      <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
        {notice}
      </p>
    </section>
  );
}
