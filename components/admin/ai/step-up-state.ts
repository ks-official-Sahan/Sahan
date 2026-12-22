// Plain state rules for the MFA window UI, kept free of React so they are unit
// tested. The hook (use-step-up.tsx) wires them to the dialog and the clock.

export type TicketResult = { ok: true; challengeId: string } | { ok: false; error: string };

/** A promise that settles once: later settle calls are ignored. */
function once<T>() {
  let resolveFn: (value: T) => void = () => {};
  let settled = false;
  const promise = new Promise<T>((resolve) => {
    resolveFn = resolve;
  });
  return {
    promise,
    settle(value: T): void {
      if (settled) return;
      settled = true;
      resolveFn(value);
    },
  };
}

/**
 * `ask()` opens the dialog and resolves true on success, false on close or cancel.
 * Asking again while open returns the same answer; `finish` settles it once.
 */
export function createAsker(openDialog: () => void, closeDialog: () => void) {
  let pending: ReturnType<typeof once<boolean>> | null = null;
  return {
    ask(): Promise<boolean> {
      if (!pending) {
        pending = once<boolean>();
        openDialog();
      }
      return pending.promise;
    },
    finish(ok: boolean): void {
      const current = pending;
      if (!current) return;
      pending = null;
      current.settle(ok);
      closeDialog();
    },
    pending: () => pending !== null,
  };
}

/**
 * Holds the authenticator-app ticket for one dialog session. It is requested
 * when a code is needed (not when the dialog opens), reused until `forget`,
 * and a refused request is never kept.
 */
export function createTicket(begin: () => Promise<TicketResult>) {
  let held: string | null = null;
  let inflight: Promise<TicketResult> | null = null;
  let generation = 0;
  return {
    async get(): Promise<TicketResult> {
      if (held) return { ok: true, challengeId: held };
      if (!inflight) {
        const mine = generation;
        inflight = begin()
          .then((result) => {
            if (result.ok && mine === generation) held = result.challengeId;
            return result;
          })
          .finally(() => {
            if (mine === generation) inflight = null;
          });
      }
      return inflight;
    },
    forget(): void {
      generation++;
      held = null;
      inflight = null;
    },
  };
}

/** Clock deadline (epoch ms) for a window that has `secondsLeft` left now. */
export function deadlineFrom(secondsLeft: number, now: number): number {
  return now + secondsLeft * 1000;
}

/** Whole seconds until the deadline, rounded up; 0 when there is none or it has passed. */
export function secondsRemaining(deadline: number | null, now: number): number {
  if (deadline === null) return 0;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
