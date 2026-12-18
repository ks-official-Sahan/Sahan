"use client";

import { useEffect, useLayoutEffect, useState } from "react";

import { cn } from "@/lib/utils";

import { useActionResult } from "./ActionForm";
import CopyField from "./CopyField";
import { buttonVariants } from "./styles";

/** How long a new secret stays on screen. */
export const SECRET_SHOWN_SECONDS = 120;

/**
 * The secret from the surrounding form's last result (with its key id, when
 * the result carries one), shown once: until it is
 * dismissed, for two minutes at most, and never again after leaving the page.
 */
export default function SecretOnce({ label, hint, className }: { label: string; hint: string; className?: string }) {
  const { ok, secret, keyId } = useActionResult();
  const [gone, setGone] = useState<string | null>(null);
  const [tick, setTick] = useState<{ secret: string; left: number } | null>(null);
  const live = ok && secret && gone !== secret ? secret : null;
  const left = tick && tick.secret === live ? tick.left : SECRET_SHOWN_SECONDS;

  useEffect(() => {
    if (!live) return;
    const until = Date.now() + SECRET_SHOWN_SECONDS * 1000;
    const timer = setInterval(() => {
      const seconds = Math.ceil((until - Date.now()) / 1000);
      if (seconds <= 0) setGone(live);
      else setTick({ secret: live, left: seconds });
    }, 1000);
    return () => clearInterval(timer);
  }, [live]);

  // Next keeps a page mounted and hidden when you leave it, state and all, and
  // browser Back brings it back as it was. Its effects are cleaned up on
  // hiding, so that is where the secret is dropped.
  useLayoutEffect(() => {
    if (!live) return;
    const since = Date.now();
    return () => {
      // React's development double-mount cleans up at once; a real leave does not.
      if (Date.now() - since > 250) setGone(live);
    };
  }, [live]);

  if (!live) return null;
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <div className={cn("rounded-xl border border-border bg-muted/40 p-4", className)}>
      {keyId ? (
        <>
          <p className="mb-3 text-sm font-medium">The calling site needs both of these.</p>
          <CopyField className="mb-3" label="Key id" value={keyId} hint="Not secret. It stays listed beside the client's name." />
        </>
      ) : null}
      <CopyField label={label} value={live} hint={hint} autoCopy />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setGone(live)} className={buttonVariants.small}>
          Done, hide it
        </button>
        <span className="text-xs tabular-nums text-muted-foreground">Hides itself in {clock}</span>
      </div>
    </div>
  );
}
