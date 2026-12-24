"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";

import ActionForm, { ConfirmSubmitButton } from "@/components/admin/ui/ActionForm";
import { Button } from "@/components/admin/ui/button";
import EmptyState from "@/components/admin/ui/EmptyState";
import { badgeClass, badgeDangerClass, badgeSuccessClass, badgeWarningClass, cardClass, linkClass } from "@/components/admin/ui/styles";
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
    <details className="mt-3" onToggle={(event) => event.currentTarget.open && setOpened(true)}>
      <summary className="min-h-6 cursor-pointer rounded-sm text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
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
      <details className={cn(cardClass, "p-4")}>
        <summary className="min-h-6 cursor-pointer rounded-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Add a topic</summary>
        <TopicForm defaults={defaults} />
      </details>

      {available ? null : (
        <p className="text-sm text-muted-foreground">The blog AI assistant is off or has no working provider, so topics cannot be written now. You can still plan the queue.</p>
      )}

      {rows.length === 0 ? (
        <EmptyState title="No topics yet" description="Add a subject and write it when you are ready." />
      ) : (
        <ol ref={list} aria-label="Topics in order" className="space-y-3">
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
                className={cn(cardClass, "p-4", dragId === topic.id && "opacity-60")}
              >
                <div
                  // Only the heading row drags, so text in the edit form can be selected.
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    setDragId(topic.id);
                  }}
                  onDragEnd={() => setDragId(null)}
                  className="flex cursor-grab flex-wrap items-center gap-3"
                >
                  <span className="w-6 text-sm font-semibold tabular-nums" aria-hidden="true">
                    {index + 1}
                  </span>
                  <h2 className="min-w-0 break-words text-sm font-semibold">{topic.title}</h2>
                  <span className={STATE[topic.state].badge}>{STATE[topic.state].label}</span>
                  <div className="ml-auto flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" data-action="up" disabled={index === 0} onClick={() => move(index, index - 1, "up")} aria-label={`Move ${topic.title} up`} className="min-h-6 min-w-6">
                      Up
                    </Button>
                    <Button type="button" variant="outline" size="sm" data-action="down" disabled={index === rows.length - 1} onClick={() => move(index, index + 1, "down")} aria-label={`Move ${topic.title} down`} className="min-h-6 min-w-6">
                      Down
                    </Button>
                  </div>
                </div>

                <p className="mt-2 text-sm text-muted-foreground">
                  {topic.length}, {topic.tone.toLowerCase()}
                  {topic.sources.length ? `, ${topic.sources.length} Post ${topic.sources.length === 1 ? "source" : "sources"}` : ""}
                  {topic.sectionsTotal && topic.state !== "ready" ? `. ${topic.sectionsDone} of ${topic.sectionsTotal} sections written` : ""}
                </p>
                {topic.state === "failed" && topic.error ? <p className="mt-2 break-words text-sm text-destructive">{topic.error}</p> : null}
                {problem ? (
                  <p role="alert" className="mt-2 text-sm text-destructive">
                    {problem}
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center gap-3">
                  {writeLabel ? (
                    <Button type="button" size="sm" disabled={!available || running !== null} aria-busy={active || undefined} onClick={() => void write(topic)} aria-label={`${active ? "Writing" : writeLabel}: ${topic.title}`} className="min-h-6">
                      {active ? "Writing..." : writeLabel}
                    </Button>
                  ) : null}
                  {topic.state === "ready" ? (
                    topic.postId ? (
                      <Link href={`/admin/blog/${topic.postId}`} className={cn(linkClass, "text-sm")}>
                        Review the draft<span className="sr-only">: {topic.title}</span>
                      </Link>
                    ) : (
                      <span className="text-sm text-muted-foreground">The draft was deleted.</span>
                    )
                  ) : null}
                  <ActionForm action={deleteTopicAction} removesItself showMessage={false}>
                    <input type="hidden" name="id" value={topic.id} />
                    <ConfirmSubmitButton
                      variant="smallDanger"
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
