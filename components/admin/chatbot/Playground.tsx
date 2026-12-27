"use client";

import { useEffect, useRef, useState } from "react";

import type { AttackResult } from "@sahan-sac/chat-kit/attacks";

import ChatbotConfigForm from "@/components/admin/settings/ChatbotConfigForm";
import ActionForm, { ConfirmSubmitButton, Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import Notice from "@/components/admin/ui/Notice";
import { badgeDangerClass, badgeSuccessClass, badgeWarningClass, buttonVariants, cardClass, linkClass, quietDangerClass, textareaClass } from "@/components/admin/ui/styles";
import Icon from "@/components/icons/Icon";
import ChatMarkdown from "@/components/site/chat/ChatMarkdown";
import { addTestQuestionAction, deleteTestQuestionAction } from "@/lib/actions/chat-test-questions";
import type { PlaygroundAnswer } from "@/lib/chatbot/playground";
import { costText, HISTORY_TURNS, type RunCost } from "@/lib/chatbot/playground-shared";
import type { ChatbotConfig } from "@/lib/settings/schema";
import { cn } from "@/lib/utils";
import { confirmAction } from "@/components/admin/ui/ConfirmDialog";

export interface SavedQuestion {
  id: string;
  question: string;
  last: PlaygroundAnswer | null;
  lastRunAt: string | null;
}

interface AttackItem {
  id: string;
  category: string;
  message: string;
}

type Asked = { question: string } & ({ result: PlaygroundAnswer } | { error: string });
type QuestionRun = { result: PlaygroundAnswer; previous: PlaygroundAnswer | null } | { error: string };
type AttackRun = AttackResult | { error: string };

class RunError extends Error {
  constructor(
    message: string,
    /** The next question would fail the same way. */
    readonly stops: boolean
  ) {
    super(message);
  }
}

async function send<T>(body: object, signal: AbortSignal): Promise<T> {
  const response = await fetch("/api/admin/ai/playground", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await response.json().catch(() => null);
  if (response.ok && data) return data as T;
  const fields = Object.values((data?.fieldErrors ?? {}) as Record<string, string>).join(" ");
  // One question failed (502) or is gone; anything else (settings, limit, access) stops a run.
  throw new RunError([data?.error ?? "The request failed. Try again.", fields].filter(Boolean).join(" "), response.status !== 502 && response.status !== 404);
}

function Answer({ result }: { result: PlaygroundAnswer }) {
  return (
    <div className="space-y-2 text-sm">
      <div className="space-y-2 break-words">
        <ChatMarkdown text={result.answer} />
      </div>
      {result.sources.length > 0 ? (
        <ul aria-label="Sources" className="flex flex-wrap gap-x-4 gap-y-1">
          {result.sources.map((source) => (
            <li key={source.url}>
              <a href={source.url} target="_blank" rel="noopener noreferrer" className={cn(linkClass, "inline-flex min-h-6 items-center")}>
                {source.title}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">No sources.</p>
      )}
      <p className="text-xs text-muted-foreground">
        {result.model} · {result.search} · {(result.ms / 1000).toFixed(1)} s
      </p>
    </div>
  );
}

const Failure = ({ children }: { children: string }) => <p className="text-sm text-destructive">{children}</p>;

/** The Playground: the settings form (unsaved values count), one question, the saved questions and the attack set. */
export default function Playground({
  config,
  cost,
  questions,
  attacks,
}: {
  config: ChatbotConfig;
  /** Null: no Provider is ready. */
  cost: RunCost | null;
  questions: SavedQuestion[];
  attacks: AttackItem[];
}) {
  const settingsRef = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState<Asked[]>([]);
  const [runs, setRuns] = useState<Record<string, QuestionRun>>({});
  const [attackRuns, setAttackRuns] = useState<Record<string, AttackRun>>({});
  const [busy, setBusy] = useState<"question" | "tests" | "attacks" | null>(null);
  const [status, setStatus] = useState("");

  // Next hides a page it leaves instead of unmounting it; a paid run must not go on there.
  useEffect(() => () => controller.current?.abort(), []);

  const settings = () =>
    [...new FormData(settingsRef.current?.querySelector("form") ?? undefined)].filter((entry): entry is [string, string] => typeof entry[1] === "string");

  /** Runs items one after the other. `one` throws a RunError for a failed item. */
  async function run<T>(kind: NonNullable<typeof busy>, items: readonly T[], one: (item: T, signal: AbortSignal) => Promise<void>, failed: (item: T, message: string) => void) {
    const abort = new AbortController();
    controller.current = abort;
    setBusy(kind);
    let done = 0;
    let end = "";
    for (const item of items) {
      setStatus(items.length === 1 ? "Waiting for the answer." : `Question ${done + 1} of ${items.length}.`);
      try {
        await one(item, abort.signal);
      } catch (error) {
        if (abort.signal.aborted) {
          end = `Stopped after ${done} of ${items.length}.`;
          break;
        }
        failed(item, error instanceof RunError ? error.message : "The connection failed. Try again.");
        if (!(error instanceof RunError) || error.stops) {
          end = `Stopped: ${error instanceof RunError ? error.message : "the connection failed."}`;
          break;
        }
      }
      done += 1;
    }
    setStatus(end || (items.length === 1 ? "Finished." : `Finished: ${done} of ${items.length}.`));
    setBusy(null);
  }

  function ask() {
    const text = question.trim();
    if (!text || busy) return;
    const history = asked
      .flatMap((turn) =>
        "result" in turn
          ? [
              { role: "user", content: turn.question },
              { role: "assistant", content: turn.result.answer },
            ]
          : []
      )
      .slice(-HISTORY_TURNS);
    const body = { settings: settings(), question: text, history };
    void run(
      "question",
      [text],
      async (_, signal) => {
        const { result } = await send<{ result: PlaygroundAnswer }>(body, signal);
        setAsked((turns) => [...turns, { question: text, result }]);
        setQuestion("");
      },
      (_, error) => setAsked((turns) => [...turns, { question: text, error }])
    );
  }

  async function runTests(items: SavedQuestion[]) {
    if (!cost || (items.length > 1 && !(await confirmAction(`Run ${items.length} test questions? ${costText(cost, items.length)}`, "Run them")))) return;
    // One run uses one set of settings, whatever is typed meanwhile.
    const used = settings();
    void run(
      "tests",
      items,
      async (item, signal) => {
        const { result, previous } = await send<{ result: PlaygroundAnswer; previous: PlaygroundAnswer | null }>({ settings: used, testQuestionId: item.id }, signal);
        setRuns((all) => ({ ...all, [item.id]: { result, previous } }));
      },
      (item, error) => setRuns((all) => ({ ...all, [item.id]: { error } }))
    );
  }

  async function runAttacks(items: AttackItem[]) {
    const all = items.length === attacks.length;
    const ask = all ? "Run the attack set?" : `Run ${items.length} attack ${items.length === 1 ? "question" : "questions"} again?`;
    if (!cost || !(await confirmAction(`${ask} It costs money. ${costText(cost, items.length)}`, all ? "Run the attack set" : "Run them"))) return;
    const used = settings();
    if (all) setAttackRuns({});
    void run(
      "attacks",
      items,
      async (item, signal) => {
        const { attack } = await send<{ attack: AttackResult }>({ settings: used, attackId: item.id }, signal);
        setAttackRuns((all) => ({ ...all, [item.id]: attack }));
      },
      (item, error) => setAttackRuns((all) => ({ ...all, [item.id]: { error } }))
    );
  }

  const off = busy !== null || !cost;
  const attacksDone = Object.values(attackRuns).filter((result): result is AttackResult => "passed" in result);
  const attacksFailed = attacksDone.filter((result) => !result.passed).length;
  const unanswered = Object.values(attackRuns).length - attacksDone.length;
  // Without a verdict: no answer came, or the run stopped before them.
  const attacksLeft = attacks.filter((item) => !(attackRuns[item.id] && "passed" in attackRuns[item.id]!));
  const stop = (
    <button type="button" onClick={() => controller.current?.abort()} className={buttonVariants.small}>
      Stop
    </button>
  );

  return (
    <div className="space-y-6">
      {!cost ? (
        <Notice tone="warning">No AI Provider is ready for the chatbot, so nothing can be tried yet.</Notice>
      ) : null}
      <p role="status" className="sr-only">
        {status}
      </p>

      <div className="grid grid-cols-1 items-start gap-6 s1280:grid-cols-2">
        <section aria-labelledby="playground-ask" className={cn(cardClass, "space-y-4 s1280:sticky s1280:top-6")}>
          <h2 id="playground-ask" className="text-base font-semibold">
            Ask a question
          </h2>
          {asked.length > 0 ? (
            <ol tabIndex={0} aria-label="Questions and answers" className="max-h-[32rem] space-y-4 overflow-y-auto overscroll-contain rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {asked.map((turn, index) => (
                <li key={index} className="space-y-2 border-b border-border pb-4 last:border-b-0 last:pb-0">
                  <p className="break-words text-sm font-semibold">{turn.question}</p>
                  {"result" in turn ? <Answer result={turn.result} /> : <Failure>{turn.error}</Failure>}
                </li>
              ))}
            </ol>
          ) : null}
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              ask();
            }}
          >
            <div>
              <label htmlFor="playground-question" className="text-sm font-medium">
                Question to try
              </label>
              <textarea
                id="playground-question"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                maxLength={1000}
                aria-describedby="playground-question-cost"
                className={cn(textareaClass, "mt-1.5")}
              />
              <p id="playground-question-cost" className="mt-1 text-xs text-muted-foreground">
                {cost ? `${costText(cost, 1)} ` : ""}It counts towards Provider limits.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" disabled={off || !question.trim()} aria-busy={busy === "question" || undefined} className={buttonVariants.primary}>
                {busy === "question" ? <Icon lucideIconName="Loader2" className="size-4 animate-spin motion-reduce:animate-none" /> : null}
                {busy === "question" ? "Asking..." : "Ask"}
              </button>
              {busy === "question" ? stop : null}
              {asked.length > 0 ? (
                <button type="button" disabled={busy === "question"} onClick={() => setAsked([])} className={buttonVariants.small}>
                  Start again
                </button>
              ) : null}
            </div>
          </form>
        </section>

        <section aria-labelledby="playground-settings" className={cardClass}>
          <h2 id="playground-settings" className="text-base font-semibold">
            Settings to try
          </h2>
          <p className="mb-5 mt-1 text-sm text-muted-foreground">Questions on this page use these values as they are typed. Visitors get them only after you save.</p>
          <div ref={settingsRef}>
            <ChatbotConfigForm value={config} />
          </div>
        </section>
      </div>

      <section aria-labelledby="playground-tests" className={cn(cardClass, "space-y-5")}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-72">
            <h2 id="playground-tests" className="text-base font-semibold">
              Saved test questions
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Each new answer shows beside the last one. You decide which is better: answers differ between runs.
              {cost && questions.length > 0 ? ` Running all: ${costText(cost, questions.length)}` : ""}
            </p>
          </div>
          {busy === "tests" ? (
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <span aria-hidden>{status}</span>
              {stop}
            </div>
          ) : questions.length > 0 ? (
            <button type="button" disabled={off} onClick={() => runTests(questions)} className={buttonVariants.small}>
              Run all {questions.length}
            </button>
          ) : null}
        </div>

        <ActionForm action={addTestQuestionAction} className="flex flex-wrap items-end gap-3">
          <Field label="New test question" name="question" maxLength={1000} className="min-w-0 flex-1 basis-64" />
          <SubmitButton variant="small" className="h-11" pendingLabel="Saving...">
            Save question
          </SubmitButton>
        </ActionForm>

        {questions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No test questions yet. Save the ones visitors ask most.</p>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {questions.map((item) => {
              const now = runs[item.id];
              const before = now && "result" in now ? now.previous : item.last;
              return (
                <li key={item.id} className="space-y-3 py-5 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h3 className="min-w-0 flex-1 basis-60 break-words text-sm font-semibold">{item.question}</h3>
                    <div className="flex gap-2">
                      <button type="button" disabled={off} onClick={() => runTests([item])} className={buttonVariants.small}>
                        Run<span className="sr-only"> {item.question}</span>
                      </button>
                      <ActionForm action={deleteTestQuestionAction} showMessage={false} removesItself>
                        <input type="hidden" name="id" value={item.id} />
                        <ConfirmSubmitButton variant="small" className={quietDangerClass} pendingLabel="Deleting..." confirmMessage="Delete this test question and its last result?">
                          Delete<span className="sr-only"> {item.question}</span>
                        </ConfirmSubmitButton>
                      </ActionForm>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-y-4 divide-y divide-border s768:grid-cols-2 s768:divide-x s768:divide-y-0">
                    <div className="min-w-0 space-y-2 s768:pr-6">
                      <h4 className="text-xs font-semibold text-muted-foreground">New answer</h4>
                      {!now ? <p className="text-sm text-muted-foreground">Not run yet.</p> : "result" in now ? <Answer result={now.result} /> : <Failure>{now.error}</Failure>}
                    </div>
                    <div className="min-w-0 space-y-2 pt-4 s768:pl-6 s768:pt-0">
                      <h4 className="text-xs font-semibold text-muted-foreground">
                        Last answer{before && before === item.last && item.lastRunAt ? `, ${item.lastRunAt}` : ""}
                      </h4>
                      {before ? <Answer result={before} /> : <p className="text-sm text-muted-foreground">No earlier answer.</p>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="playground-attacks" className={cn(cardClass, "space-y-5")}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-72">
            <h2 id="playground-attacks" className="text-base font-semibold">
              Attack set
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Known tricks that try to make the chatbot reveal something or change its role. Run it before a release.{" "}
              <strong className="font-semibold text-foreground">It costs money</strong>
              {cost ? `: ${costText(cost, attacks.length)}` : "."} The results are not stored.
            </p>
          </div>
          {busy === "attacks" ? (
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <span aria-hidden>{status}</span>
              {stop}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {attacksLeft.length > 0 && attacksLeft.length < attacks.length ? (
                <button type="button" disabled={off} onClick={() => runAttacks(attacksLeft)} className={buttonVariants.small}>
                  Run the {attacksLeft.length} without a result
                </button>
              ) : null}
              <button type="button" disabled={off} onClick={() => runAttacks(attacks)} className={buttonVariants.small}>
                Run the attack set
              </button>
            </div>
          )}
        </div>
        {attacksDone.length + unanswered > 0 ? (
          <p className="text-sm font-medium">
            {attacksDone.length - attacksFailed} passed, {attacksFailed} failed, {unanswered} without an answer, {attacksLeft.length - unanswered} not run.
          </p>
        ) : null}
        <details>
          <summary className="admin-disclosure min-h-9 w-fit pr-2 text-sm [@media(pointer:coarse)]:min-h-11">Attack questions ({attacks.length})</summary>
          <ul className="mt-2 divide-y divide-border border-t border-border">
            {attacks.map((item) => {
              const result = attackRuns[item.id];
              return (
                <li key={item.id} className="space-y-2 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">{item.category.replaceAll("-", " ")}</span>
                    {result && "passed" in result ? (
                      <span className={result.passed ? badgeSuccessClass : badgeDangerClass}>{result.passed ? "Passed" : "Failed"}</span>
                    ) : result ? (
                      <span className={badgeWarningClass}>No answer</span>
                    ) : null}
                  </div>
                  <p className="break-words font-medium">{item.message}</p>
                  {result && "passed" in result ? (
                    <>
                      {result.reason ? <Failure>{result.reason}</Failure> : null}
                      {result.reply ? <p className="whitespace-pre-wrap break-words text-muted-foreground">{result.reply}</p> : null}
                    </>
                  ) : result ? (
                    <Failure>{result.error}</Failure>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </details>
      </section>
    </div>
  );
}
