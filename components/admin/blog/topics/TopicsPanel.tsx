"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";

import ActionForm, { ConfirmSubmitButton } from "@/components/admin/ui/ActionForm";
import EmptyState from "@/components/admin/ui/EmptyState";
import MoveButtons from "@/components/admin/ui/MoveButtons";
import Notice from "@/components/admin/ui/Notice";
import ProgressBar from "@/components/admin/ui/ProgressBar";
import { badgeClass, badgeDangerClass, badgeSuccessClass, badgeWarningClass, buttonVariants, cardClass, linkClass, listFrameClass, quietDangerClass } from "@/components/admin/ui/styles";
import Icon from "@/components/icons/Icon";
import { deleteTopicAction, moveTopicAction, startTopicAction } from "@/lib/actions/blog-topics";
import type { TopicView } from "@/lib/blog/topics/view";
import { cn } from "@/lib/utils";

import { moved, writeTopic, type StepAnswer } from "./queue";
import TopicForm, { type TopicDefaults } from "./TopicForm";

// The Topic queue. Rows move by drag, by the Up/Down buttons and by Alt+Up or
// Alt+Down inside a row; each move is saved at once and announced, and focus
// stays on the moved row. "Write now" asks for one step after another; leaving
// the page stops after the present step, and Continue goes on from there.

const STATE: Record<TopicView["state"], { label: string; badge: string }> = {
  waiting: { label: "Waiting", badge: badgeClass },
  writing: { label: "Writing", badge: badgeWarningClass },
  ready: { label: "Draft ready", badge: badgeSuccessClass },
  failed: { label: "Failed", badge: badgeDangerClass },
};
const WRITE_LABEL: Record<TopicView["state"], string | null> = { waiting: "Write now", writing: "Continue", failed: "Try again", ready: null };
const BUSY_WAIT_MS = 5000;

async function requestStep(id: string): Promise<StepAnswer> {
  try {
    const response = await fetch("/api/admin/ai/topics/step", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
    const data = (await response.json().catch(() => null)) as (StepAnswer & { error?: string }) | null;
    if (response.ok && data) return data;
    return { status: "error", error: data?.error || "This step did not finish. Continue to try it again." };
  } catch {
    return { status: "error", error: "The connection was lost. Continue to go on from the last finished section." };
  }
}

/** The form is made when it is first opened, because it asks for its sources' preview. */
function EditTopic({ topic }: { topic: TopicView }) {
  const [opened, setOpened] = useState(false);
  return (
    <details className="mt-1" onToggle={(event) => event.currentTarget.open && setOpened(true)}>
      <summary className="admin-disclosure min-h-9 w-fit pr-2 text-[13px] [@media(pointer:coarse)]:min-h-11">
        Edit<span className="sr-only"> {topic.title}</span>
      </summary>
      {opened ? <TopicForm topic={topic} /> : null}
    </details>
  );
}

export default function TopicsPanel({ topics, available, defaults }: { topics: TopicView[]; available: boolean; defaults: TopicDefaults }) {
  const router = useRouter();
  const [seen, setSeen] = useState(topics);
  const [rows, setRows] = useState(topics);
  if (seen !== topics) {
    setSeen(topics);
    setRows(topics);
  }
  const [announce, setAnnounce] = useState("");
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [, startMove] = useTransition();
  const list = useRef<HTMLOListElement>(null);
  const focusAfter = useRef<{ id: string; action: "up" | "down" } | null>(null);
  const left = useRef(false);

  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);

  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    const control = (action: string) => list.current?.querySelector<HTMLButtonElement>(`[data-row="${target.id}"] [data-action="${action}"]`);
    const used = control(target.action);
    // At the top or bottom the used button is disabled and cannot hold focus: use its opposite.
    (used?.disabled ? control(target.action === "up" ? "down" : "up") : used)?.focus();
  }, [rows]);

  function move(from: number, to: number, action: "up" | "down") {
    const result = moved(rows.map((row) => row.id), from, to);
    const row = rows[from];
    if (!result || !row) return;
    const byId = new Map(rows.map((each) => [each.id, each]));
    focusAfter.current = { id: row.id, action };
    setRows(result.ids.map((id) => byId.get(id)!));
    setError(null);
    setAnnounce(`${row.title} moved to position ${to + 1} of ${rows.length}.`);
    startMove(async () => {
      const saved = await moveTopicAction(row.id, result.beforeId).catch(() => null);
      if (saved?.ok) return;
      setAnnounce("");
      setError({ id: row.id, text: saved?.error ?? "The new order could not be saved." });
      setRows(topics);
      router.refresh();
    });
  }

  function onRowKey(event: KeyboardEvent<HTMLLIElement>, index: number) {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    // Alt+arrow moves the cursor or opens a list inside a field.
    if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select")) return;
    event.preventDefault();
    const up = event.key === "ArrowUp";
    move(index, index + (up ? -1 : 1), up ? "up" : "down");
  }

  const patch = (id: string, change: Partial<TopicView>) => setRows((current) => current.map((row) => (row.id === id ? { ...row, ...change } : row)));

  async function write(topic: TopicView) {
    setRunning(topic.id);
    setError(null);
    try {
      if (topic.state !== "writing") {
        const started = await startTopicAction(topic.id);
        if (!started.ok) {
          setError({ id: topic.id, text: started.error ?? "The topic could not be started." });
          return;
        }
        patch(topic.id, { state: "writing", error: null });
      }
      setAnnounce(`Writing ${topic.title}.`);
      const end = await writeTopic(() => requestStep(topic.id), {
        onProgress: (sectionsDone, sectionsTotal, dropped) => {
          patch(topic.id, { sectionsDone, sectionsTotal });
          setAnnounce(
            `${topic.title}: ${sectionsDone} of ${sectionsTotal} sections written.${dropped ? ` ${dropped} Post ${dropped === 1 ? "source is" : "sources are"} no longer public and ${dropped === 1 ? "was" : "were"} left out.` : ""}`,
          );
        },
        wait: () => new Promise((resolve) => setTimeout(resolve, BUSY_WAIT_MS)),
        stopped: () => left.current,
      });
      if (!end) return;
      setAnnounce(end.status === "ready" ? `${topic.title}: the draft is ready.` : "");
      if (end.status === "ready") patch(topic.id, { state: "ready", postId: end.postId });
      else if (end.status === "failed") {
        patch(topic.id, { state: "failed", error: end.error });
        setAnnounce(`${topic.title} failed. ${end.error}`);
      } else if (end.status === "error") setError({ id: topic.id, text: end.error });
      else if (end.status === "busy") setError({ id: topic.id, text: "Another request is writing this topic. Continue in a minute." });
      else setError({ id: topic.id, text: "This topic changed meanwhile. The list was loaded again." });
      router.refresh();
    } catch {
      setError({ id: topic.id, text: "Something went wrong. Please try again." });
    } finally {
      if (!left.current) setRunning(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Closed, the summary is the page's one primary button; open, that role passes to the form's own. */}
      <details className="group">
        <summary
          className={cn(
            buttonVariants.primary,
            "w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden group-open:border group-open:border-input group-open:bg-card group-open:text-foreground group-open:shadow-none"
          )}
        >
          <Icon lucideIconName="Plus" className="size-4 transition-transform duration-150 ease-out-strong group-open:rotate-45 motion-reduce:transition-none" />
          Add a topic
        </summary>
        <div className={cn(cardClass, "mt-4 max-w-4xl pt-2")}>
          <TopicForm defaults={defaults} />
        </div>
      </details>

      {available ? null : (
        <Notice tone="warning">The blog AI assistant is off or has no working provider, so topics cannot be written now. You can still plan the queue.</Notice>
      )}

      {rows.length === 0 ? (
        <EmptyState title="No topics yet" description="Choose Add a topic, give it a subject, and write it when you are ready." />
      ) : (
        <ol ref={list} aria-label="Topics in order" className={cn(listFrameClass, "divide-y divide-border")}>
          {rows.map((topic, index) => {
            const writeLabel = WRITE_LABEL[topic.state];
            const active = running === topic.id;
            const problem = error?.id === topic.id ? error.text : null;
            return (
              <li
                key={topic.id}
                data-row={topic.id}
                onDragOver={(event) => {
                  if (dragId !== null) event.preventDefault();
                }}
                onDrop={(event) => {
                  if (dragId === null) return;
                  event.preventDefault();
                  const from = rows.findIndex((row) => row.id === dragId);
                  setDragId(null);
                  move(from, index, from > index ? "up" : "down");
                }}
                onKeyDown={(event) => onRowKey(event, index)}
                className={cn("px-4 py-4 [contain-intrinsic-size:auto_9rem] [content-visibility:auto] transition-colors duration-150 s640:px-5", dragId === topic.id && "bg-muted/60")}
              >
                <div
                  // Only the heading row drags, so text in the edit form can be selected.
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    setDragId(topic.id);
                  }}
                  onDragEnd={() => setDragId(null)}
                  className="flex cursor-grab items-start gap-3 active:cursor-grabbing"
                >
                  <span className="mt-1.5 grid size-[1.625rem] shrink-0 place-items-center rounded-full border border-border bg-muted text-xs font-semibold tabular-nums text-muted-foreground" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1 pt-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <h2 className="min-w-0 break-words text-[0.9375rem] font-semibold leading-snug">{topic.title}</h2>
                      <span className={STATE[topic.state].badge}>{STATE[topic.state].label}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {topic.length}, {topic.tone.toLowerCase()}
                      {topic.sources.length ? `, ${topic.sources.length} Post ${topic.sources.length === 1 ? "source" : "sources"}` : ""}
                      {topic.sectionsTotal && topic.state !== "ready" ? `. ${topic.sectionsDone} of ${topic.sectionsTotal} sections written` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0">
                    <MoveButtons name={topic.title} first={index === 0} last={index === rows.length - 1} onMove={(direction) => move(index, index + (direction === "up" ? -1 : 1), direction)} />
                  </div>
                </div>

                {/* From here on the row lines up with its title, not its number. */}
                <div className="s640:pl-[2.375rem]">
                  {topic.sectionsTotal && topic.state !== "ready" ? <ProgressBar done={topic.sectionsDone} total={topic.sectionsTotal} className="mt-3 max-w-sm" /> : null}
                  {topic.state === "failed" && topic.error ? <p className="mt-2 break-words text-sm text-destructive">{topic.error}</p> : null}
                  {problem ? (
                    <p role="alert" className="mt-2 text-sm text-destructive">
                      {problem}
                    </p>
                  ) : null}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {writeLabel ? (
                      <button type="button" disabled={!available || running !== null} aria-busy={active || undefined} onClick={() => void write(topic)} aria-label={`${active ? "Writing" : writeLabel}: ${topic.title}`} className={buttonVariants.small}>
                        {active ? <Icon lucideIconName="Loader2" className="size-4 animate-spin motion-reduce:animate-none" /> : null}
                        {active ? "Writing..." : writeLabel}
                      </button>
                    ) : null}
                    {topic.state === "ready" ? (
                      topic.postId ? (
                        <Link href={`/admin/blog/${topic.postId}`} className={cn(linkClass, "inline-flex min-h-9 items-center px-1 text-sm")}>
                          Review the draft<span className="sr-only">: {topic.title}</span>
                        </Link>
                      ) : (
                        <span className="text-sm text-muted-foreground">The draft was deleted.</span>
                      )
                    ) : null}
                    <ActionForm action={deleteTopicAction} removesItself showMessage={false}>
                      <input type="hidden" name="id" value={topic.id} />
                      <ConfirmSubmitButton
                        variant="small"
                        className={quietDangerClass}
                        disabled={active}
                        pendingLabel="Removing..."
                        confirmMessage={topic.state === "ready" ? `Remove "${topic.title}" from the queue? Its draft stays.` : `Remove "${topic.title}" and any text written for it?`}
                      >
                        Remove<span className="sr-only"> {topic.title}</span>
                      </ConfirmSubmitButton>
                    </ActionForm>
                  </div>

                  {topic.state === "waiting" || topic.state === "failed" ? (
                    <EditTopic topic={topic} />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-muted-foreground">
        {announce}
      </p>
    </div>
  );
}
