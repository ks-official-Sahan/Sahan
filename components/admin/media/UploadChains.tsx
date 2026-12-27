"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { useStepUp } from "@/components/admin/ai/use-step-up";
import Notice from "@/components/admin/ui/Notice";
import { buttonVariants, cardClass, listFrameClass } from "@/components/admin/ui/styles";
import { saveUploadChainAction, type UploadChainSaveState } from "@/lib/actions/media-chains";
import { toast } from "@/lib/admin/toast";
import type { UploadChainType } from "@/lib/data/media-upload-chains";
import { explainChain, type ChainFacts, type UploadChains as Chains, type UploadType } from "@/lib/media/upload-chain";
import { cn } from "@/lib/utils";

import UploadChainList from "./UploadChainList";

// The Upload chain page (#201): the Main upload chain, then each type, which
// follows it or has its own list. Every card saves by itself, so one chain
// changed by somebody else never holds back another.

const TYPES: ReadonlyArray<{ type: UploadType; title: string; files: string }> = [
  { type: "image", title: "Images", files: "images" },
  { type: "document", title: "Documents", files: "documents" },
  { type: "video", title: "Videos", files: "videos" },
  { type: "ai-image", title: "AI images", files: "AI images" },
  { type: "avatar", title: "Feedback avatars", files: "avatars" },
];

const MESSAGES: Partial<Record<string, string>> = {
  empty: "The list is empty. Add an account before you save.",
  too_long: "The list is too long.",
  unknown_account: "An account in the list no longer exists. Remove it and save again.",
  not_allowed: "You cannot change the upload chains.",
  session_ended: "Your session ended. Sign in again.",
  step_up_cancelled: "Not saved: the check was cancelled.",
};

type Ids = string[] | null;
const same = (a: Ids, b: Ids) => a === b || (a !== null && b !== null && a.length === b.length && a.every((id, index) => id === b[index]));

type Save = (input: { type: UploadChainType; accountIds: Ids; expected: Ids }) => Promise<UploadChainSaveState | { ok: false; error: "step_up_cancelled" }>;

interface CardProps {
  type: UploadChainType;
  title: string;
  /** What this chain takes: "images", or "files" for the Main upload chain. */
  files: string;
  saved: Ids;
  /** The Main upload chain in force: where an own list starts, and what a type follows. */
  main: string[];
  facts: ChainFacts;
  /** False while the environment's accounts take every file. */
  applies: boolean;
  save: Save;
}

function ChainCard({ type, title, files, saved, main, facts, applies, save }: CardProps) {
  const router = useRouter();
  const isMain = type === "main";
  const Title = isMain ? "h2" : "h3";
  const name = isMain ? "Main upload chain" : `${title} chain`;
  // The edit, with the chain it started from: the server refuses it when that is no longer the saved one.
  const [draft, setDraft] = useState<{ ids: Ids; base: Ids } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);

  const ids = draft ? draft.ids : (saved ?? (isMain ? main : null));
  const changed = !same(ids, saved);
  const disabled = saving || refreshing;
  const { next } = explainChain(ids ?? main, facts);
  // What the server does now, whatever the unsaved edit says. Not once the edit is saved and only the page is behind.
  const refusedUntilSaved = draft !== null && same(draft.base, saved) && next !== null && explainChain(saved ?? main, facts).next === null;
  const nameOf = (id: string) => facts.accounts.find((account) => account.id === id)?.name ?? id;

  const edit = (value: Ids) => {
    setDraft({ ids: value, base: draft ? draft.base : saved });
    setNotice(null);
  };

  async function submit() {
    setSaving(true);
    setNotice(null);
    try {
      const result = await save({ type, accountIds: ids, expected: draft ? draft.base : saved });
      if (!result.ok && result.error !== "stale") return setNotice(MESSAGES[result.error] ?? "The chain could not be saved. Try again.");
      if (result.ok) {
        // Shown until the refreshed page brings the same list.
        setDraft({ ids, base: ids });
        toast.success(ids ? `${name} saved.` : `${title} follow the Main upload chain.`);
      } else {
        setDraft(null);
        toast.error("Someone else changed this chain. Review their change first.");
      }
      heading.current?.focus({ preventScroll: true });
      startRefresh(() => router.refresh());
    } catch {
      setNotice("The chain could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby={`upload-chain-${type}`} className={isMain ? cn(cardClass, "space-y-5 p-4 s640:p-6") : "space-y-4 p-4 s640:px-6"}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 space-y-1">
          <Title id={`upload-chain-${type}`} ref={heading} tabIndex={-1} className={cn("font-semibold outline-none", isMain ? "text-lg tracking-tight" : "text-base")}>
            {isMain ? name : title}
          </Title>
          {isMain ? (
            <p className="text-sm text-muted-foreground">
              {saved ? "Tried from the top. An account that is in no chain takes no files by itself." : "No order is saved yet: every usable account takes files, oldest first. Once you save an order, an account that is not in it takes no files by itself."}
            </p>
          ) : !ids && applies && next !== null ? (
            <p className="text-sm text-muted-foreground">
              The next file goes to <span className="font-semibold text-foreground">{nameOf(next)}</span>.
            </p>
          ) : null}
        </div>

        {isMain ? null : (
          <fieldset>
            <legend className="sr-only">{title} go to</legend>
            <div className="flex flex-wrap gap-2">
              {[
                { own: false, text: "Follows the Main upload chain" },
                { own: true, text: "Its own list" },
              ].map(({ own, text }) => (
                <label
                  key={text}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-full border border-input px-4 py-1.5 text-sm font-medium transition-colors duration-150 hover:border-foreground/50 has-[:checked]:border-foreground has-[:checked]:bg-muted has-[:disabled]:cursor-not-allowed has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background motion-reduce:transition-none"
                >
                  <input type="radio" name={`upload-chain-${type}`} checked={(ids !== null) === own} disabled={disabled} onChange={() => edit(own ? (saved ?? main) : null)} className="size-4 shrink-0 accent-[hsl(var(--foreground))] outline-none" />
                  {text}
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </div>

      {ids ? <UploadChainList name={name} ids={ids} facts={facts} disabled={disabled} onChange={edit} /> : null}

      {/* A type that follows the Main upload chain has nothing to add to its warning. */}
      {applies && next === null && ids ? (
        <Notice tone="warning">
          <p>
            No account in this chain can take a file now, so new {files} are refused.{!isMain ? " The Main upload chain is not used in its place." : ""}
          </p>
        </Notice>
      ) : null}
      {applies && refusedUntilSaved ? (
        <Notice tone="warning">
          <p>New {files} are refused until you save this change: no account in the saved chain can take one now.</p>
        </Notice>
      ) : null}

      {changed ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void submit()} disabled={disabled || ids?.length === 0} aria-busy={disabled || undefined} aria-label={`Save ${name}`} className={buttonVariants.smallPrimary}>
            {disabled ? "Saving…" : "Save"}
          </button>
          {draft ? (
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setNotice(null);
                heading.current?.focus({ preventScroll: true });
              }}
              disabled={disabled}
              aria-label={`Discard changes to ${name}`}
              className={buttonVariants.small}
            >
              Discard
            </button>
          ) : null}
          <p className="text-sm text-muted-foreground">{ids?.length === 0 ? "Add an account before you save." : "Not saved yet."}</p>
        </div>
      ) : null}
      {notice ? (
        <Notice tone="danger" alert>
          <p>{notice}</p>
        </Notice>
      ) : null}
    </section>
  );
}

export default function UploadChains({
  chains,
  unsavedMain,
  facts,
  applies,
  stepUp,
}: {
  chains: Chains;
  /** The order in force while no Main upload chain is saved. */
  unsavedMain: string[];
  facts: ChainFacts;
  applies: boolean;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}) {
  const step = useStepUp(stepUp);
  const save: Save = (input) => step.run(() => saveUploadChainAction(input));
  const shared = { main: chains.main ?? unsavedMain, facts, applies, save };
  return (
    <div className="max-w-4xl space-y-6">
      <ChainCard type="main" title="Main upload chain" files="files" saved={chains.main ?? null} {...shared} />
      <section aria-labelledby="upload-chain-types" className="space-y-3">
        <div className="space-y-1">
          <h2 id="upload-chain-types" className="text-lg font-semibold tracking-tight">
            By file type
          </h2>
          <p className="text-sm text-muted-foreground">Each type follows the Main upload chain until you give it its own list.</p>
        </div>
        <div className={cn(listFrameClass, "divide-y divide-border")}>
          {TYPES.map((each) => (
            <ChainCard key={each.type} {...each} saved={chains[each.type] ?? null} {...shared} />
          ))}
        </div>
      </section>
      {step.dialog}
    </div>
  );
}
