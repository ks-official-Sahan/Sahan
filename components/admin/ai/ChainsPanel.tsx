"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import type { AiConfig, ChainEntry, SkipReason } from "@sahan-sac/ai-core/config";
import { startingPaid, type ChainFacts, type ChainItem, type ChainPurposes, type PurposeChain } from "@sahan-sac/ai-core/chain";
import type { TextPurpose } from "@sahan-sac/ai-core/models";

import { saveChainsAction } from "@/lib/actions/ai-chains";
import { changedScopes, listSkips, PURPOSES, purposeOrder, SKIP_REASON_TEXT, withChains, type ChainsConfig } from "@/lib/ai/admin/chain-preview";
import { toast } from "@/lib/admin/toast";
import type { PolicyField } from "@/lib/ai/admin/policy";
import Notice from "@/components/admin/ui/Notice";
import { buttonVariants, cardClass, formAsideClass, formSaveClass } from "@/components/admin/ui/styles";
import { cn } from "@/lib/utils";
import ChainEditor from "./ChainEditor";
import { usePolicyChange } from "./use-policy-change";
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
  /** Developers: may allow paid use and prompt training. */
  canAllow: boolean;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}

/** The follow choice before any edit: a saved one, else Main (chainFor: an unsaved Main means the Default chain). */
const initialFollow = (saved: ChainsConfig, purpose: TextPurpose): Follow => saved.purposes?.[purpose]?.follow ?? "main";

export default function ChainsPanel({ facts, config, version, saved, starts, defaults, running, canManage, canAllow, stepUp }: ChainsPanelProps) {
  const router = useRouter();
  const step = useStepUp(stepUp);
  const policy = usePolicyChange(step, version);
  const [epoch, setEpoch] = useState(0);
  const [main, setMain] = useState<ChainItem[]>(saved.main ?? starts.main);
  const [mainTouched, setMainTouched] = useState(false);
  const [follow, setFollow] = useState<Record<TextPurpose, Follow>>({ blog: initialFollow(saved, "blog"), chat: initialFollow(saved, "chat") });
  const [custom, setCustom] = useState<Record<TextPurpose, ChainItem[]>>({ blog: saved.purposes?.blog?.custom ?? starts.blog, chat: saved.purposes?.chat?.custom ?? starts.chat });
  const [customTouched, setCustomTouched] = useState<Record<TextPurpose, boolean>>({ blog: false, chat: false });
  const [review, setReview] = useState<{ starting: string[] } | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const disabled = !canManage || pending || policy.pending;
  // The review takes the place of the button that opened it, so focus goes to its heading, and back to the button after "Back".
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const reviewing = review !== null;
  useEffect(() => {
    if (reviewing) reviewHeading.current?.focus({ preventScroll: true });
  }, [reviewing]);
  function back() {
    setReview(null);
    requestAnimationFrame(() => reviewButton.current?.focus());
  }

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

  const FIX: Partial<Record<SkipReason, PolicyField>> = { needs_paid_use: "paidUse", trains_on_prompts: "promptTraining" };
  const allowProps = (items: ChainItem[], useFor: readonly TextPurpose[]) =>
    canAllow && canManage
      ? {
          fixesFor: (provider: string, model: string) => [
            ...new Set(
              useFor.flatMap((purpose) => {
                const skip = listSkips(facts, draftConfig, items, purpose).find((each) => each.provider === provider && each.model === model);
                return (skip && FIX[skip.reason]) ?? [];
              }),
            ),
          ],
          onAllow: (provider: string, field: PolicyField) => policy.change({ id: provider, label: facts.providers.find((each) => each.id === provider)?.label ?? provider }, field, "allowed"),
        }
      : {};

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

  /** "Mistral: Medium", from the same facts the editor uses; an entry without a model keeps its own name. */
  function entryLabel(entry: ChainEntry): string {
    const provider = facts.providers.find((each) => each.id === entry.group);
    if (!provider) return entry.name;
    return entry.model ? `${provider.label}: ${provider.models.find((each) => each.id === entry.model)?.label ?? entry.model}` : provider.label;
  }

  const changedNames = [
    ...(scopes.includes("main") ? ["Main"] : []),
    ...PURPOSES.filter((purpose) => scopes.includes(purpose)).map((purpose) => LABEL[purpose]),
  ];

  return (
    <div className={formAsideClass}>
      <div className="min-w-0 space-y-6">
        <section aria-labelledby="chain-main" className={cn(cardClass, "space-y-5 p-4 s640:p-6")}>
          <div className="space-y-1">
            <h2 id="chain-main" className="text-lg font-semibold tracking-tight">
              Main chain
            </h2>
            <p className="text-sm text-muted-foreground">{saved.main ? "Saved. Tried from the top; the next model answers when one fails." : "Default chain (not saved yet). Edit it to start your Main chain."}</p>
          </div>
          <ChainEditor
            key={`main-${epoch}`}
            name="Main chain"
            initial={main}
            facts={facts}
            canManage={canManage}
            disabled={disabled}
            reasonFor={reasonFor(main, PURPOSES)}
            {...allowProps(main, PURPOSES)}
            onChange={(items) => {
              setMain(items);
              setMainTouched(true);
              setReview(null);
            }}
          />
        </section>

        {PURPOSES.map((purpose) => (
          <section key={purpose} aria-labelledby={`chain-${purpose}`} className={cn(cardClass, "space-y-5 p-4 s640:p-6")}>
            <h2 id={`chain-${purpose}`} className="text-lg font-semibold tracking-tight">
              {LABEL[purpose]} chain
            </h2>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">{LABEL[purpose]} uses</legend>
              <div className="flex flex-wrap gap-1.5 s480:gap-2">
                {FOLLOW.map((option) => (
                  <label
                    key={option}
                    className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border border-input px-3 text-sm s480:gap-2.5 s480:px-4 font-medium transition-colors duration-150 hover:border-foreground/50 has-[:checked]:border-foreground has-[:checked]:bg-muted has-[:disabled]:cursor-not-allowed has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background"
                  >
                    <input type="radio" name={`${purpose}-follow`} value={option} checked={follow[purpose] === option} disabled={disabled} onChange={() => choose(purpose, option)} className="size-4 accent-[hsl(var(--foreground))] outline-none" />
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
                {...allowProps(custom[purpose], [purpose])}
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
      </div>

      {/* Below 1024px the two cards are items of the outer column, so the save card can stick to the bottom of the screen. */}
      <div className="contents lg:sticky lg:top-20 lg:block lg:space-y-6 lg:self-start">
        <section aria-labelledby="chain-order" className={cn(cardClass, "space-y-4 p-4 s640:p-6")}>
          <h2 id="chain-order" className="text-base font-semibold">
            Order for each purpose
          </h2>
          {PURPOSES.map((purpose) => (
            <div key={purpose} className="space-y-1.5">
              <h3 className="text-xs font-medium text-muted-foreground">{LABEL[purpose]}</h3>
              {orders[purpose].length ? (
                <ol className="space-y-1 text-sm">
                  {orders[purpose].map((entry, index) => (
                    <li key={`${entry.name}-${index}`} className="flex gap-2">
                      <span aria-hidden="true" className="w-4 shrink-0 tabular-nums text-muted-foreground">
                        {index + 1}
                      </span>
                      <span className="min-w-0 break-words">{entryLabel(entry)}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm">No provider answers this purpose.</p>
              )}
            </div>
          ))}
        </section>

        {canManage ? (
          // Pinned to the bottom of a small screen only while there is something to save.
          <div data-pinned-save={scopes.length > 0 ? "" : undefined} className={cn(cardClass, scopes.length > 0 ? formSaveClass : "p-4 s640:p-6", "space-y-3")}>
            {review ? (
              <section aria-labelledby="chain-review" className="space-y-3">
                <h2 id="chain-review" ref={reviewHeading} tabIndex={-1} className="text-base font-semibold outline-none">
                  Review
                </h2>
                <p className="text-sm">
                  {scopes.includes("main") || scopes.includes("chat") ? "This needs the verification window. " : "This needs no verification window. "}
                  {review.starting.length ? `Paid models that would start running: ${review.starting.join(", ")}.` : "No paid model would start running."}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void save(review.starting)} disabled={disabled} aria-busy={pending || undefined} className={cn(buttonVariants.primary, "flex-1")}>
                    {pending ? "Saving..." : "Save chain"}
                  </button>
                  <button type="button" onClick={back} disabled={disabled} className={buttonVariants.secondary}>
                    Back
                  </button>
                </div>
              </section>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  {emptyList ? "A list is empty. Add a model to it before you save." : changedNames.length ? `Not saved yet: ${changedNames.join(", ")}.` : "No changes to save."}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button ref={reviewButton} type="button" onClick={() => setReview({ starting: startingNow() })} disabled={disabled || scopes.length === 0 || emptyList} className={cn(scopes.length > 0 ? buttonVariants.primary : buttonVariants.secondary, "flex-1")}>
                    Review and save
                  </button>
                  {scopes.length > 0 ? (
                    <button type="button" onClick={discard} disabled={disabled} className={buttonVariants.secondary}>
                      Discard changes
                    </button>
                  ) : null}
                </div>
              </>
            )}
            {notice ? <Notice tone="danger" alert>{notice}</Notice> : null}
            {policy.notice ? <Notice tone="danger" alert>{policy.notice}</Notice> : null}
            {step.notice ? <Notice tone="danger" alert>{step.notice}</Notice> : null}
          </div>
        ) : null}
      </div>
      {step.dialog}
    </div>
  );
}
