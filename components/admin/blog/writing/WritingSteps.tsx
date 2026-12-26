"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { buttonVariants } from "@/components/admin/ui/styles";
import Icon from "@/components/icons/Icon";
import { saveWritingAction, startWritingAction, type WritingResult } from "@/lib/actions/blog-writing";
import { toast } from "@/lib/admin/toast";
import type { WritingView } from "@/lib/blog/writing/view";
import { cn } from "@/lib/utils";
import type { OutlineEntry } from "@sahan-sac/blog-kit/outline";
import { isPrivateSourceKind, sourceKey, type PostSourceRef, type SourcesPreview } from "@sahan-sac/blog-kit/sources";

import OutlineEditor, { type OutlineRow } from "./OutlineEditor";
import { seenRefs } from "../sources/selection";
import SectionWriter, { type SectionWriterProps, type SourcesGate } from "./SectionWriter";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";

type Settings = WritingView["settings"];

/** Two versions of the Outline exist; the writer picks one and nothing is lost until then. */
interface Conflict {
  message: string;
  mine: OutlineEntry[];
  mineLabel: string;
  latest: WritingView;
  latestLabel: string;
}

const UNREACHABLE = "The server could not be reached. Your text is still here: try again.";

const rowsOf = (entries: readonly OutlineEntry[]): OutlineRow[] => entries.map(({ id, heading, notes }, key) => ({ key, id, heading, notes }));
const entriesOf = (rows: readonly OutlineEntry[]): OutlineEntry[] => rows.map(({ id, heading, notes }) => ({ ...(id ? { id } : {}), heading, notes }));
const keyOf = (rows: readonly OutlineEntry[]) => JSON.stringify(rows.map(({ id, heading, notes }) => [id, heading.trim(), notes.trim()]));
const keysOf = (refs: readonly PostSourceRef[]) => JSON.stringify(refs.map(sourceKey));

/** Without the saved private sources that are not in the picker: the server keeps those, so leaving one out changes nothing. */
function sameSources(refs: readonly PostSourceRef[], { sources }: WritingView): boolean {
  const chosen = new Set(refs.map(sourceKey));
  return keysOf(refs) === keysOf(seenRefs(sources).filter((ref) => !isPrivateSourceKind(ref.kind) || chosen.has(sourceKey(ref))));
}
const settingsKey = ({ brief, instructions, reference, tone, length, model }: Settings) =>
  JSON.stringify([brief.trim(), instructions.trim(), reference.trim(), tone, length, model && [model.provider, model.model, model.effort]]);

// Writing a Medium or Long post in steps, below the assistant's fields: plan
// or type the Outline, save it, then write its sections (SectionWriter).
export default function WritingSteps({
  postId,
  initial,
  settings,
  sources,
  active,
  onSettings,
  onDraftSaved,
  onDirtyChange,
  onPost,
  onPlace,
}: {
  /** Null on the new-post page: the first step saves the draft and opens its edit page. */
  postId: string | null;
  initial: WritingView | null;
  settings: Settings;
  sources: SourcesGate;
  /** False while the post is written in one go: hidden, but unsaved sections stay. */
  active: boolean;
  /** Puts another person's saved fields into the assistant. */
  onSettings: (settings: Settings) => void;
  /** The new-post form is now a saved draft. */
  onDraftSaved: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onPost: SectionWriterProps["onPost"];
  onPlace: SectionWriterProps["onPlace"];
}) {
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  const planning = useRef<AbortController | null>(null);
  const [writing, setWriting] = useState(initial);
  const [rows, setRows] = useState<OutlineRow[]>(() => rowsOf(initial?.sections ?? []));
  const [busy, setBusy] = useState<"start" | "save" | "plan" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState<Conflict | null>(null);

  const outlineDirty = writing !== null && keyOf(rows) !== keyOf(writing.sections);
  const dirty = outlineDirty || (active && writing !== null && (settingsKey(settings) !== settingsKey(writing.settings) || !sameSources(sources.refs, writing)));
  const hiddenSources = writing ? writing.sources.length - seenRefs(writing.sources).length : 0;
  const canStart = Boolean(settings.brief.trim());

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useEffect(() => {
    const running = planning;
    return () => running.current?.abort();
  }, []);

  function adopt(next: WritingView) {
    setWriting(next);
    // Rows line up with what was sent, so keeping the keys keeps the focus.
    setRows((current) => next.sections.map(({ id, heading, notes }, i) => ({ key: current.length === next.sections.length ? current[i]!.key : i, id, heading, notes })));
    setConflict(null);
  }

  /** The session after a section was written. Rows typed here meanwhile stay. */
  function sectionWritten(next: WritingView) {
    if (!writing) return adopt(next);
    if (next.version === writing.version) return outlineDirty ? setWriting(next) : adopt(next);
    // Someone else saved a newer version: never save over it without asking.
    if (dirty) {
      setConflict({ message: "Someone else changed this Outline after you opened it.", mine: entriesOf(rows), mineLabel: "Keep my version", latest: next, latestLabel: "Load their version" });
    } else {
      load(next);
      setNotice("Someone else changed this Outline after you opened it. Their version is shown now.");
    }
  }

  /** Shows another person's version whole: Outline, fields and sources. */
  function load(next: WritingView) {
    adopt(next);
    onSettings(next.settings);
    sources.onSaved(seenRefs(next.sources));
  }

  function refused(result: Extract<WritingResult, { ok: false }>, mine: OutlineEntry[]) {
    if (result.latest && !writing) {
      // Only the fields above were typed here: keeping them must not touch the other Outline.
      setConflict({ message: result.error, mine: entriesOf(result.latest.sections), mineLabel: "Keep my fields", latest: result.latest, latestLabel: "Load their version" });
    } else if (result.latest) {
      setConflict({ message: result.error, mine, mineLabel: "Keep my version", latest: result.latest, latestLabel: "Load their version" });
    } else setError(result.error);
  }

  async function start(): Promise<Extract<WritingResult, { ok: true }> | null> {
    const form = postId ? null : (root.current?.closest("form") ?? null);
    const result = await startWritingAction({ postId, settings: { ...settings, sources: sources.refs } }, form && new FormData(form));
    if (!result.ok) {
      refused(result, []);
      return null;
    }
    if (!postId) onDraftSaved();
    return result;
  }

  /** `mine` is what the writer keeps after a conflict, when that is more than what is saved here. */
  async function save(sections: OutlineEntry[], base: WritingView, mine = sections): Promise<WritingView | null> {
    const result = await saveWritingAction({ sessionId: base.id, version: base.version, settings: { ...settings, sources: sources.refs }, sections });
    if (result.ok) {
      // A private source that was already used stays with the post.
      if (keysOf(sources.refs) !== keysOf(seenRefs(result.writing.sources))) sources.onSaved(seenRefs(result.writing.sources));
      return result.writing;
    }
    refused(result, mine);
    return null;
  }

  /** Runs one step at a time, and always leaves the buttons usable again. */
  async function run(step: NonNullable<typeof busy>, work: () => Promise<void>) {
    if (busy) return;
    setBusy(step);
    setError(null);
    setNotice("");
    try {
      await work();
    } catch {
      setError(UNREACHABLE);
    } finally {
      setBusy(null);
    }
  }

  const saveOutline = (sections: OutlineEntry[], base: WritingView) =>
    run("save", async () => {
      const next = await save(sections, base);
      if (!next) return;
      adopt(next);
      setNotice("Outline saved.");
    });

  const startByHand = () =>
    run("start", async () => {
      const started = await start();
      if (!started) return;
      if (postId) adopt(started.writing);
      else router.push(`/admin/blog/${started.postId}`);
    });

  async function plan() {
    const written = writing?.sections.filter((section) => section.state === "done").length ?? 0;
    const lost = written ? ` ${written} written ${written === 1 ? "section" : "sections"} will be deleted.` : "";
    if (rows.length > 0 && !(await confirmAction(`Replace this Outline with a new one?${lost}`, "Replace it", written > 0))) return;
    void run("plan", async () => {
      let base = writing;
      let openPost: string | null = null;
      if (!base) {
        const started = await start();
        if (!started) return;
        base = started.writing;
        if (postId) adopt(base);
        else openPost = started.postId;
      } else if (settingsKey(settings) !== settingsKey(base.settings) || !sameSources(sources.refs, base)) {
        // The plan is made from the saved fields and sources. Unsaved rows stay on the page until the new Outline is here.
        base = await save(entriesOf(base.sections), base, entriesOf(rows));
        if (!base) return;
        setWriting(base);
      }
      const controller = new AbortController();
      planning.current = controller;
      const problem = await requestPlan(base, controller.signal);
      planning.current = null;
      if (openPost) {
        // The draft exists now, whatever became of the plan: continue on its page.
        if (problem) toast.error(problem);
        router.push(`/admin/blog/${openPost}`);
      } else if (problem) setError(problem);
    });
  }

  /** Null when the plan arrived or a choice is on screen; else what went wrong. */
  async function requestPlan(base: WritingView, signal: AbortSignal): Promise<string | null> {
    try {
      const response = await fetch("/api/admin/ai/writing/outline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: base.id, version: base.version, sources: sources.confirmation }),
        signal,
      });
      const body = (await response.json().catch(() => null)) as
        | { ok: true; writing: WritingView; mentions: unknown[] }
        | { ok: false; error?: string; latest?: WritingView; proposal?: OutlineEntry[]; mentions?: unknown[]; preview?: SourcesPreview }
        | null;
      const named = body?.mentions?.length ? " It names a private Post source: check it before you publish." : "";
      if (body?.ok) {
        adopt(body.writing);
        setNotice(`Outline ready: ${body.writing.sections.length} sections.${named}`);
        return null;
      }
      if (body && !body.ok && body.preview) sources.onPreview(body.preview);
      const message = body?.error ?? "The Outline could not be planned. Try again.";
      if (!body?.latest) return message;
      setConflict(
        body.proposal
          ? { message: message + named, mine: body.proposal, mineLabel: "Use the new Outline", latest: body.latest, latestLabel: "Keep the changed Outline" }
          : { message, mine: entriesOf(rows), mineLabel: "Keep my version", latest: body.latest, latestLabel: "Load their version" }
      );
      return null;
    } catch {
      return signal.aborted ? "Planning was cancelled." : UNREACHABLE;
    }
  }

  const planLabel = busy === "plan" ? "Planning…" : rows.length > 0 ? "Plan it again" : "Plan the Outline";

  return (
    <div ref={root} hidden={!active} className="mt-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {postId ? "First an Outline, then one section at a time." : "First an Outline. This saves the post as a draft and opens it."}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {busy === "plan" ? (
            <button type="button" onClick={() => planning.current?.abort()} className={buttonVariants.secondary}>
              Cancel
            </button>
          ) : null}
          {writing ? null : (
            <button type="button" onClick={() => void startByHand()} disabled={busy !== null || !canStart || conflict !== null} className={buttonVariants.secondary}>
              {busy === "start" ? "Opening…" : "Write the Outline yourself"}
            </button>
          )}
          <button type="button" onClick={plan} disabled={busy !== null || !canStart || sources.pending || conflict !== null} className={cn(buttonVariants.secondary, "gap-2")}>
            {busy === "plan" ? (
              <Icon lucideIconName="Loader2" className="size-[15px] animate-spin motion-reduce:animate-none" />
            ) : (
              <Icon name="sparkles" className="size-[15px]" />
            )}
            {planLabel}
          </button>
        </div>
      </div>

      {conflict ? (
        <div role="alertdialog" aria-label="Two versions of the Outline" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          <p>{conflict.message} Choose which one to use.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== null}
              className={buttonVariants.small}
              onClick={() => {
                const { mine, latest } = conflict;
                setWriting(latest);
                setRows(rowsOf(mine));
                void saveOutline(mine, latest);
              }}
            >
              {conflict.mineLabel}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              className={buttonVariants.small}
              onClick={() => {
                load(conflict.latest);
              }}
            >
              {conflict.latestLabel}
            </button>
          </div>
        </div>
      ) : null}

      {hiddenSources ? (
        <p className="text-xs text-muted-foreground">This post also uses a private source, so only a developer can continue writing it with AI.</p>
      ) : null}
      {writing ? (
        <section aria-label="Outline" className="space-y-3 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Outline</h3>
          <OutlineEditor rows={rows} saved={writing.sections} disabled={busy !== null || conflict !== null} onChange={setRows} />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void saveOutline(entriesOf(rows), writing)}
              disabled={busy !== null || conflict !== null || !dirty}
              className={buttonVariants.secondary}
            >
              {busy === "save" ? "Saving…" : "Save Outline"}
            </button>
            {dirty ? <span className="text-xs text-muted-foreground">Unsaved changes in the Outline or the fields above.</span> : null}
          </div>
          {writing.sections.length > 0 ? (
            <SectionWriter writing={writing} disabled={busy !== null || dirty || conflict !== null} sources={sources} onWriting={sectionWritten} onPost={onPost} onPlace={onPlace} />
          ) : null}
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
        {notice}
      </p>
    </div>
  );
}
