"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import type { AiConfig, ChainEntry } from "@sahan-sac/ai-core/config";
import { startingPaid, type ChainFacts, type ChainItem, type ChainPurposes, type PurposeChain } from "@sahan-sac/ai-core/chain";
import type { TextPurpose } from "@sahan-sac/ai-core/models";

import { saveChainsAction } from "@/lib/actions/ai-chains";
import { changedScopes, listSkips, PURPOSES, purposeOrder, SKIP_REASON_TEXT, withChains, type ChainsConfig } from "@/lib/ai/admin/chain-preview";
import { toast } from "@/lib/admin/toast";
import { Button } from "@/components/admin/ui/button";
import { cardClass } from "@/components/admin/ui/styles";
import ChainEditor from "./ChainEditor";
import { useStepUp } from "./use-step-up";

// The chains page body (tickets #140, #141). The Main list, and for Blog and Chat a choice:
// follow Main, use Default, or their own custom list. One save covers every change on the page;
// the server asks for the MFA window only when the Main list or chat changed. Previews and
// the review come from the same chain choice and resolver the server uses.

export interface RunningEntry {
  group: string;
  model: string | null;
  paid?: boolean;
}

type Follow = PurposeChain["follow"];
const LABEL: Record<TextPurpose, string> = { blog: "Blog", chat: "Chat" };
const FOLLOW: Follow[] = ["main", "default", "custom"];
const FOLLOW_TEXT: Record<Follow, string> = { main: "Follow Main", default: "Default", custom: "Custom" };

export interface ChainsPanelProps {
  facts: ChainFacts;
  config: AiConfig;
  version: number;
  /** The saved chain parts: the Main list and each purpose's choice. */
  saved: ChainsConfig;
  /** Starting lists for nothing saved: the Default order for Main, the purpose's running order for its custom list. */
  starts: Record<"main" | TextPurpose, ChainItem[]>;
  /** The Default chain of each purpose (no chain parts), as entries. */
  defaults: Record<TextPurpose, ChainEntry[]>;
  /** What each purpose runs now, from the saved configuration. */
  running: Record<TextPurpose, RunningEntry[]>;
  canManage: boolean;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}

/** The follow choice before any edit: a saved one, else Main (chainFor: an unsaved Main means the Default chain). */
const initialFollow = (saved: ChainsConfig, purpose: TextPurpose): Follow => saved.purposes?.[purpose]?.follow ?? "main";

export default function ChainsPanel({ facts, config, version, saved, starts, defaults, running, canManage, stepUp }: ChainsPanelProps) {
  const router = useRouter();
  const step = useStepUp(stepUp);
  const [epoch, setEpoch] = useState(0);
  const [main, setMain] = useState<ChainItem[]>(saved.main ?? starts.main);
  const [mainTouched, setMainTouched] = useState(false);
  const [follow, setFollow] = useState<Record<TextPurpose, Follow>>({ blog: initialFollow(saved, "blog"), chat: initialFollow(saved, "chat") });
  const [custom, setCustom] = useState<Record<TextPurpose, ChainItem[]>>({ blog: saved.purposes?.blog?.custom ?? starts.blog, chat: saved.purposes?.chat?.custom ?? starts.chat });
  const [customTouched, setCustomTouched] = useState<Record<TextPurpose, boolean>>({ blog: false, chat: false });
  const [review, setReview] = useState<{ starting: string[] } | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const disabled = !canManage || pending || step.busy;

  // A purpose's saved choice, unless the editor changed it: a changed choice keeps its custom list.
  function draftPurpose(purpose: TextPurpose): PurposeChain | undefined {
    const stored = saved.purposes?.[purpose];
    const edited = follow[purpose] !== initialFollow(saved, purpose) || customTouched[purpose];
    if (!edited) return stored;
    const keepCustom = follow[purpose] === "custom" || stored?.custom !== undefined || customTouched[purpose];
    return keepCustom ? { follow: follow[purpose], custom: custom[purpose] } : { follow: follow[purpose] };
  }

  const draft: ChainsConfig = {};
  if (mainTouched || saved.main) draft.main = main;
  const purposes: ChainPurposes = {};
  for (const purpose of PURPOSES) {
    const choice = draftPurpose(purpose);
    if (choice) purposes[purpose] = choice;
  }
  if (Object.keys(purposes).length) draft.purposes = purposes;

  const scopes = changedScopes(saved, draft);
  const draftConfig = withChains(config, draft);
  const orders = purposeOrder(facts, draftConfig, defaults);
  const emptyList = draft.main?.length === 0 || PURPOSES.some((purpose) => draft.purposes?.[purpose]?.custom?.length === 0);

  // The skipped entries of a list, from the resolver, for the purposes that use it.
  const reasonFor = (items: ChainItem[], useFor: readonly TextPurpose[]) => (provider: string, model: string) =>
    useFor
      .flatMap((purpose) => {
        const skip = listSkips(facts, draftConfig, items, purpose).find((each) => each.provider === provider && each.model === model);
        return skip ? [`${LABEL[purpose]}: ${SKIP_REASON_TEXT[skip.reason]}`] : [];
      })
      .join(" · ");

  function startingNow(): string[] {
    const names = new Set<string>();
    for (const purpose of PURPOSES) for (const name of startingPaid(running[purpose], orders[purpose])) names.add(name);
    return [...names].sort();
  }

  function choose(purpose: TextPurpose, value: Follow) {
    setFollow({ ...follow, [purpose]: value });
    setReview(null);
  }

  function discard() {
    setMain(saved.main ?? starts.main);
    setMainTouched(false);
    setFollow({ blog: initialFollow(saved, "blog"), chat: initialFollow(saved, "chat") });
    setCustom({ blog: saved.purposes?.blog?.custom ?? starts.blog, chat: saved.purposes?.chat?.custom ?? starts.chat });
    setCustomTouched({ blog: false, chat: false });
    setReview(null);
    setNotice(null);
    setEpoch((value) => value + 1);
  }

  async function save(confirmed: string[]) {
    setPending(true);
    setNotice(null);
    try {
      const result = await step.run(() => saveChainsAction({ scopes, chains: draft, expectedVersion: version, confirmed }));
      if (result.ok) {
        setReview(null);
        toast.success(result.changed ? "Chains saved." : "No change to save.");
        router.refresh();
        return;
      }
      if (result.error === "confirmation_required") {
        setReview({ starting: result.starting });
        setNotice("The paid models that would start running changed. Review them again.");
        return;
      }
      if (result.error === "stale") {
        // A toast, because the refresh starts this editor again when the saved chains changed.
        toast.error("Someone else changed this. Review their change first.");
        router.refresh();
        return;
      }
      setNotice(
        result.error === "unknown_model" || result.error === "unknown_provider"
          ? "A model in the list is not offered now. Remove it and save again."
          : "The chains could not be saved. Check the models and try again.",
      );
    } catch {
      setNotice("The chains could not be saved. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-8">
      <section aria-labelledby="chain-main" className={`${cardClass} space-y-4`}>
        <h2 id="chain-main" className="text-base font-semibold">
          Main chain
        </h2>
        <p className="text-sm font-medium">{saved.main ? "Saved." : "Default chain (not saved yet). Edit it to start your Main chain."}</p>
        <ChainEditor
          key={`main-${epoch}`}
          name="Main chain"
          initial={main}
          facts={facts}
          canManage={canManage}
          disabled={disabled}
          reasonFor={reasonFor(main, PURPOSES)}
          onChange={(items) => {
            setMain(items);
            setMainTouched(true);
            setReview(null);
          }}
        />
      </section>

      {PURPOSES.map((purpose) => (
        <section key={purpose} aria-labelledby={`chain-${purpose}`} className={`${cardClass} space-y-4`}>
          <h2 id={`chain-${purpose}`} className="text-base font-semibold">
            {LABEL[purpose]} chain
          </h2>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{LABEL[purpose]} uses</legend>
            <div className="flex flex-wrap gap-4">
              {FOLLOW.map((option) => (
                <label key={option} className="flex min-h-6 items-center gap-2 text-sm">
                  <input type="radio" name={`${purpose}-follow`} value={option} checked={follow[purpose] === option} disabled={disabled} onChange={() => choose(purpose, option)} />
                  {FOLLOW_TEXT[option]}
                </label>
              ))}
            </div>
          </fieldset>
          {follow[purpose] === "custom" ? (
            <ChainEditor
              key={`${purpose}-${epoch}`}
              name={`${LABEL[purpose]} chain`}
              initial={custom[purpose]}
              facts={facts}
              canManage={canManage}
              disabled={disabled}
              reasonFor={reasonFor(custom[purpose], [purpose])}
              onChange={(items) => {
                setCustom({ ...custom, [purpose]: items });
                setCustomTouched({ ...customTouched, [purpose]: true });
                setReview(null);
              }}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{follow[purpose] === "main" ? "Uses the Main chain above, or the Default chain while no Main chain is saved." : "Uses the Default chain, in the built-in order."}</p>
          )}
        </section>
      ))}

      <section aria-labelledby="chain-order" className="space-y-2">
        <h2 id="chain-order" className="text-base font-semibold">
          Order for each purpose
        </h2>
        {PURPOSES.map((purpose) => (
          <p key={purpose} className="text-sm">
            <span className="font-medium">{LABEL[purpose]}: </span>
            {orders[purpose].length ? orders[purpose].map((entry) => entry.name).join(", ") : "No provider answers this purpose."}
          </p>
        ))}
      </section>

      {canManage ? (
        <div className="flex flex-wrap gap-3">
          {review ? null : (
            <Button type="button" onClick={() => setReview({ starting: startingNow() })} disabled={disabled || scopes.length === 0 || emptyList}>
              Review and save
            </Button>
          )}
          <Button type="button" variant="outline" onClick={discard} disabled={disabled || scopes.length === 0}>
            Discard changes
          </Button>
        </div>
      ) : null}

      {review ? (
        <section aria-labelledby="chain-review" className="space-y-3 rounded-lg border border-border p-4">
          <h2 id="chain-review" className="text-base font-semibold">
            Review
          </h2>
          <p className="text-sm">
            {scopes.includes("main") || scopes.includes("chat") ? "This needs the verification window. " : "This needs no verification window. "}
            {review.starting.length ? `Paid models that would start running: ${review.starting.join(", ")}.` : "No paid model would start running."}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={() => void save(review.starting)} disabled={disabled}>
              Save chain
            </Button>
            <Button type="button" variant="outline" onClick={() => setReview(null)} disabled={disabled}>
              Back
            </Button>
          </div>
        </section>
      ) : null}

      {step.notice}
      {step.dialog}

      {notice ? (
        <p role="alert" className="text-sm text-destructive">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
