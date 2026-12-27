"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { CREDENTIAL_REVEAL_MS } from "@/components/admin/ai/credential-copy";
import type { StepUpRun } from "@/components/admin/ai/run-with-step-up";
import { useStepUp } from "@/components/admin/ai/use-step-up";
import EmptyState from "@/components/admin/ui/EmptyState";
import Notice from "@/components/admin/ui/Notice";
import PageHeader from "@/components/admin/ui/PageHeader";
import { buttonVariants, cardClass } from "@/components/admin/ui/styles";
import { importMediaAccountAction, reencryptMediaAccountsAction, revealMediaAccountFieldAction, type MediaAccountRefusal } from "@/lib/actions/media-accounts";
import type { AccountView } from "@/lib/media/accounts/core";
import type { MediaKeyStatus } from "@/lib/media/key-status";
import type { AccountUsage } from "@/lib/media/usage/view";
import { cn } from "@/lib/utils";

import { keyProblemText, refusalText, SERVICES, serviceOf, stepText, type Refused } from "./account-copy";
import AccountCard from "./AccountCard";
import AccountForm from "./AccountForm";
import MovePanel from "../moves/MovePanel";
import StorageFigures from "./StorageFigures";

// The Accounts page (#200): the accounts saved in the panel, then the ones in
// the environment. One unlock dialog, one live region and one revealed value
// for the whole page; each message also shows beside what it is about.

/** Runs one action at a time, behind the unlock. A refusal is already shown; `inUse` is added when files hold the account. */
export type Act = <T extends StepUpRun>(where: string, action: () => Promise<T>, inUse?: string) => Promise<Extract<T, { ok: true }> | Refused>;

interface Message {
  /** An account's id, "form", or "page". */
  where: string;
  text: string;
  bad: boolean;
}

export interface MediaAccountsProps {
  accounts: AccountView[];
  /** The panel's accounts and the Environment accounts that are not in the panel. */
  usage: AccountUsage[];
  keys: MediaKeyStatus;
  canReveal: boolean;
  siteOrigin: string;
  stepUp: { factors: { totp: boolean; passkey: boolean }; secondsLeft: number };
}

export default function MediaAccounts({ accounts, usage, keys, canReveal, siteOrigin, stepUp }: MediaAccountsProps) {
  const router = useRouter();
  const step = useStepUp(stepUp);
  const [open, setOpen] = useState<"add" | { edit: string } | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  /** The account whose files are about to move away. */
  const [emptying, setEmptying] = useState<string | null>(null);
  const [reload, setReload] = useState(false);
  const [revealed, setRevealed] = useState<{ id: string; field: string; value: string } | null>(null);
  // The element that gets focus as soon as it is on the page: a new card comes with the refresh.
  const focusNext = useRef<string | null>(null);

  useEffect(() => {
    const target = focusNext.current && document.getElementById(focusNext.current);
    if (!target) return;
    focusNext.current = null;
    target.focus();
  });

  // Hidden after a short time, and when the page is left: Next may keep it mounted, state and all.
  useEffect(() => {
    if (!revealed) return;
    const hide = () => setRevealed((current) => (current === revealed ? null : current));
    const timer = window.setTimeout(hide, CREDENTIAL_REVEAL_MS);
    return () => {
      window.clearTimeout(timer);
      hide();
    };
  }, [revealed]);

  const say = (where: string, text: string, bad = false) => setMessage({ where, text, bad });

  const act: Act = async <T extends StepUpRun>(where: string, action: () => Promise<T>, inUse?: string) => {
    // The buttons stay focusable while something runs, so a second press lands here.
    if (busy) return { text: "" };
    setBusy(true);
    setMessage(null);
    try {
      const result = await step.run(action);
      if (result.ok) {
        if ("hostsChanged" in result && result.hostsChanged) setReload(true);
        router.refresh();
        return result as Extract<T, { ok: true }>;
      }
      const refused = refusalText(result as MediaAccountRefusal);
      const text = result.error === "in_use" && inUse ? `${refused.text} ${inUse}` : refused.text;
      say(where, text, true);
      return { ...refused, text };
    } catch {
      const text = "The server did not answer. Reload the page to see whether the change was made.";
      say(where, text, true);
      return { text };
    } finally {
      setBusy(false);
    }
  };

  function show(next: "add" | { edit: string }) {
    if (busy) return;
    setMessage(null);
    setRevealed(null);
    setEmptying(null);
    setOpen(next);
    focusNext.current = "account-form";
  }

  /** One form at a time: opening this over an open one would lose what was typed. */
  function empty(id: string) {
    if (open) return say(id, "Save or close the open form first.", true);
    setMessage(null);
    setEmptying(id);
  }

  function closeForm(id: string | null, text?: string) {
    if (busy && !text) return;
    setOpen(null);
    setMessage(text && id ? { where: id, text, bad: false } : null);
    focusNext.current = id ? `saved-account-${id}` : "add-account";
  }

  async function reveal(id: string, field: string, label: string) {
    const result = await act(id, () => revealMediaAccountFieldAction({ id, field }));
    if (!("ok" in result)) return;
    setRevealed({ id, field, value: result.value });
    say(id, `${label} is shown for ${CREDENTIAL_REVEAL_MS / 1000} seconds.`);
  }

  async function importAccount(id: string) {
    const result = await act(id, () => importMediaAccountAction({ id }));
    if (!("ok" in result)) return;
    const { test } = result;
    say(id, !test ? "Imported, but the connection test did not finish. Test it again." : test.passed ? "Imported. The connection test passed." : `Imported, but the connection test failed: ${stepText(test.step)}. It stays out of the upload chain until a test passes.`, !test?.passed);
    focusNext.current = `saved-account-${id}`;
  }

  async function reencrypt() {
    const result = await act("page", () => reencryptMediaAccountsAction());
    if (!("ok" in result)) return;
    const parts = [`Re-encrypted ${result.resealed.length}.`, `Already on the current key: ${result.current.length}.`];
    if (result.unreadable.length) parts.push(`Cannot be opened with either key: ${result.unreadable.join(", ")}.`);
    if (result.changed.length) parts.push(`Changed while this ran: ${result.changed.join(", ")}. Run it again.`);
    say("page", parts.join(" "), result.unreadable.length > 0);
  }

  const messageAt = (where: string) =>
    message?.where !== where ? null : message.bad ? (
      <Notice tone="danger">
        <p>{message.text}</p>
      </Notice>
    ) : (
      <p className="text-sm font-medium">{message.text}</p>
    );

  const keyMissing = keys.keyProblem !== null;
  const inPanel = new Set(accounts.map((account) => account.id));
  const environment = usage.filter((each) => each.origin === "environment" && !inPanel.has(each.id));
  const targets = [...accounts.map(({ id, name }) => ({ id, name })), ...environment.map(({ id }) => ({ id, name: id }))];
  // Two cards to a row where there is room; one with an open form takes the whole row.
  const cardsClass = "grid grid-cols-1 items-start gap-4 s1280:grid-cols-2";
  const wide = (id: string) => emptying === id || (open !== null && open !== "add" && open.edit === id);
  const emptyPanel = (id: string, name: string, note: string) =>
    emptying === id ? <MovePanel title={`Empty ${name}`} selection={{ accountId: id }} targets={targets.filter((each) => each.id !== id)} note={note} run={step.run} onClose={() => setEmptying(null)} /> : null;
  const form = { canReveal, keyMissing, siteOrigin, busy, act, say: (text: string) => setMessage({ where: "", text, bad: true }), onClose: closeForm };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Accounts"
        description="Where files are stored. Add as many accounts as you need; the upload chain decides which one takes a new file."
        actions={
          open === "add" || emptying || keyMissing ? null : (
            <button type="button" id="add-account" onClick={() => show("add")} aria-disabled={busy || undefined} className={cn(buttonVariants.primary, busy && "opacity-60")}>
              Add account
            </button>
          )
        }
      />
      <p role="status" className="sr-only">
        {message?.text}
      </p>

      {keys.keyProblem ? (
        <Notice tone="warning">
          <p>{keyProblemText(keys.keyProblem)}</p>
        </Notice>
      ) : null}
      {reload ? (
        <Notice tone="warning">
          <p>The addresses this page may use have changed. Reload it before you upload to the account or view its files.</p>
          <button type="button" onClick={() => window.location.reload()} className={cn(buttonVariants.small, "mt-2")}>
            Reload
          </button>
        </Notice>
      ) : null}

      {keys.previousShort || keys.removable || keys.needsPrevious.length > 0 ? (
        <section aria-labelledby="media-key" className={cn(cardClass, "space-y-3 p-4 text-sm s640:p-6")}>
          <h2 id="media-key" className="text-base font-semibold">
            Encryption key
          </h2>
          {keys.previousShort ? <p>MEDIA_CREDENTIALS_KEY_PREVIOUS is shorter than 32 characters, so it is ignored.</p> : null}
          {keys.removable ? <p>No account uses the previous key. Remove MEDIA_CREDENTIALS_KEY_PREVIOUS in hosting, then redeploy.</p> : null}
          {keys.needsPrevious.length > 0 ? (
            <>
              <p>
                {keys.needsPrevious.length === 1 ? "1 account still uses" : `${keys.needsPrevious.length} accounts still use`} the previous key. {canReveal ? "Re-encrypt before you remove" : "A developer must re-encrypt before anyone removes"} MEDIA_CREDENTIALS_KEY_PREVIOUS.
              </p>
              {canReveal ? (
                <button type="button" onClick={() => void reencrypt()} aria-disabled={busy || undefined} className={cn(buttonVariants.small, busy && "opacity-60")}>
                  Re-encrypt
                </button>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
      {messageAt("page")}

      {open === "add" ? (
        <div className="space-y-3">
          <AccountForm account={null} {...form} />
          {messageAt("form")}
        </div>
      ) : null}

      <section aria-labelledby="saved-accounts" className="space-y-4">
        <h2 id="saved-accounts" tabIndex={-1} className="text-lg font-semibold tracking-tight outline-none">
          Saved accounts
        </h2>
        {accounts.length === 0 ? (
          <EmptyState title="No saved accounts yet" description="Until one is added and passes its test, the accounts in the environment take new files." />
        ) : (
          <div className={cardsClass}>
            {accounts.map((account) => (
            <div key={account.id} className={cn("min-w-0 space-y-3", wide(account.id) && "s1280:col-span-full")}>
              {open !== null && open !== "add" && open.edit === account.id ? (
                <>
                  <AccountForm account={account} {...form} />
                  {messageAt("form")}
                </>
              ) : (
                <AccountCard
                  account={account}
                  usage={usage.find((each) => each.id === account.id)}
                  canReveal={canReveal}
                  keyMissing={keyMissing}
                  unreadable={keys.unopenable.includes(account.id)}
                  busy={busy}
                  revealed={revealed?.id === account.id ? revealed : null}
                  onReveal={(field, label) => void reveal(account.id, field, label)}
                  onHide={() => {
                    setRevealed(null);
                    setMessage(null);
                  }}
                  onEdit={() => show({ edit: account.id })}
                  onEmpty={() => empty(account.id)}
                  onRemoved={(text) => {
                    say("page", text);
                    focusNext.current = "saved-accounts";
                  }}
                  act={act}
                  say={(text, bad) => say(account.id, text, bad)}
                />
              )}
              {emptyPanel(account.id, account.name, "The account becomes read-only at the start, so no new file lands on it. Files in the trash and feedback avatars move too. It can be removed once the old copies are deleted, 7 days after the last file moved.")}
              {messageAt(account.id)}
            </div>
            ))}
          </div>
        )}
      </section>

      {environment.length > 0 ? (
        <section aria-labelledby="environment-accounts" className="space-y-4">
          <div className="space-y-1">
            <h2 id="environment-accounts" className="text-lg font-semibold tracking-tight">
              Environment accounts
            </h2>
            <p className="text-sm text-muted-foreground">Set in hosting, not here. They always serve their files, and take new ones only while no saved account can. An import keeps the id, so the files stay linked.</p>
          </div>
          <div className={cardsClass}>
          {environment.map((account) => (
            <div key={account.id} className={cn("min-w-0 space-y-3", wide(account.id) && "s1280:col-span-full")}>
              <article aria-labelledby={`environment-${account.id}`} className={cn(cardClass, "space-y-5 p-4 s640:p-6")}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 id={`environment-${account.id}`} className="font-mono text-base font-semibold [overflow-wrap:anywhere]">
                      {account.id}
                    </h3>
                    <p className="text-sm text-muted-foreground">{account.provider === "s3" ? "AWS S3 or S3-compatible" : SERVICES[serviceOf(account.provider, null)].label}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {keyMissing ? null : (
                      <button type="button" onClick={() => void importAccount(account.id)} aria-disabled={busy || undefined} aria-label={`Import ${account.id}`} className={cn(buttonVariants.small, busy && "opacity-60")}>
                        Import
                      </button>
                    )}
                    <button type="button" onClick={() => empty(account.id)} aria-label={`Empty account: ${account.id}`} className={buttonVariants.small}>
                      Empty account
                    </button>
                  </div>
                </div>
                <StorageFigures usage={account} />
              </article>
              {emptyPanel(account.id, account.id, "Files in the trash and feedback avatars move too. This account is set in hosting, so it can still take new files while no saved account can.")}
              {messageAt(account.id)}
            </div>
          ))}
          </div>
        </section>
      ) : null}
      {step.dialog}
    </div>
  );
}
