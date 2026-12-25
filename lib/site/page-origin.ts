import type { Kv } from "@/lib/cache/memory";

import type { ActiveUrlStatus } from "./active-url";

// The origin public pages are built with, recorded in Redis so every instance
// builds with the same one. The monitors job is its only writer.

/** Renewed by every monitors job; gone a day after the job stops, and pages then probe for themselves. */
const TTL_SECONDS = 86_400;

const keyFor = (candidates: readonly string[]) => `site-url:pages:v1 ${candidates.join(" ")}`;

/** The recorded origin, or null when there is none, Redis fails or it is not one of ours. */
export async function recordedPageOrigin(kv: Pick<Kv, "get">, candidates: readonly string[]): Promise<string | null> {
  const origin = await kv.get<string>(keyFor(candidates)).catch(() => null);
  return origin && candidates.includes(origin) ? origin : null;
}

/**
 * Records the active origin and returns it when pages must rebuild, else null.
 * Only a healthy answer counts, and a change must be seen by two probes in a
 * row: one slow answer must not rebuild the whole site twice. With nothing
 * recorded (first run, or Redis lost it) it records without a rebuild.
 */
export async function recordPageOrigin(
  kv: Pick<Kv, "get" | "set">,
  candidates: readonly string[],
  probe: () => Promise<ActiveUrlStatus>
): Promise<string | null> {
  const recorded = await recordedPageOrigin(kv, candidates);
  const healthy = async () => {
    const { active, checked } = await probe();
    return checked.some((entry) => entry.origin === active && entry.state === "healthy") ? active : null;
  };
  const active = await healthy();
  if (!active) return null;
  const changed = recorded !== null && recorded !== active;
  if (changed && (await healthy()) !== active) return null;
  await kv.set(keyFor(candidates), active, { ttlSeconds: TTL_SECONDS });
  return changed ? active : null;
}
