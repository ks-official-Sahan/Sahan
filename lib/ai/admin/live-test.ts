// The live test's rules (ticket #139). Its run is recorded by the engine (runReport), not here. The Check button and the server action use
// this one module: a provider that is off or not allowed to cost money is refused
// before any call, and a paid call needs the confirmation the server itself checks.

export type LiveTestRefusal = "off" | "needs_paid_use" | "limit_reached" | "costs_money";

export function liveTestGate(input: { on: boolean; paid: boolean; paidAllowed: boolean; confirmed: boolean; /** A usage limit stops it (limitStop). */ limited?: boolean }): { ok: true } | { ok: false; error: LiveTestRefusal } {
  if (!input.on) return { ok: false, error: "off" };
  if (input.paid && !input.paidAllowed) return { ok: false, error: "needs_paid_use" };
  if (input.limited) return { ok: false, error: "limit_reached" };
  if (input.paid && !input.confirmed) return { ok: false, error: "costs_money" };
  return { ok: true };
}
