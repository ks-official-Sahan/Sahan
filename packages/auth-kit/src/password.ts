import bcryptjs from "bcryptjs";

/** bcrypt cost for every stored password (docs/plan/admin-cms-adr.md, D10). */
export const BCRYPT_COST = 12;

export interface Bcrypt {
  readonly backend: "native" | "js";
  hash(plain: string, cost: number): Promise<string>;
  verify(plain: string, hash: string): Promise<boolean>;
}

// bcryptjs runs on the main thread in chunks. Several at once interleave, so
// every caller finishes as late as the last one; one at a time cuts the mean
// wait and leaves the event loop longer gaps for other requests.
let tail: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task);
  tail = run.catch(() => undefined);
  return run;
}

const bcryptjsBackend: Bcrypt = {
  backend: "js",
  hash: (plain, cost) => oneAtATime(() => bcryptjs.hash(plain, cost)),
  verify: (plain, hash) => oneAtATime(() => bcryptjs.compare(plain, hash)),
};

/**
 * Native bcrypt (`@node-rs/bcrypt`, an optional dependency) runs on the libuv
 * threadpool: concurrent sign-ins hash in parallel and never block the event
 * loop. Where its prebuilt binary cannot load (an unsupported platform, an edge
 * runtime, an install that skipped optional dependencies) this falls back to
 * pure-JS bcryptjs. Both read and write the same `$2b$` format, so a hash made
 * by either verifies with the other and switching needs no migration.
 */
export async function loadBcrypt(load: () => Promise<typeof import("@node-rs/bcrypt")> = () => import("@node-rs/bcrypt")): Promise<Bcrypt> {
  try {
    const native = await load();
    return { backend: "native", hash: (plain, cost) => native.hash(plain, { cost }), verify: (plain, hash) => native.verify(plain, hash) };
  } catch (error) {
    console.warn("auth-kit: native bcrypt unavailable, using bcryptjs (slower, runs on the main thread)", String(error));
    return bcryptjsBackend;
  }
}

let backendPromise: Promise<Bcrypt> | undefined;
const backend = () => (backendPromise ??= loadBcrypt());
// Load at import, so the first sign-in does not also wait for the module load.
void backend();

export async function hashPassword(plain: string, cost: number = BCRYPT_COST): Promise<string> {
  // Checked once for both backends: bcryptjs's promise never settles for a cost
  // outside 4-31, which would jam its one-at-a-time queue for every later sign-in.
  if (!Number.isInteger(cost) || cost < 4 || cost > 31) throw new RangeError(`bcrypt cost must be an integer between 4 and 31, got ${cost}`);
  return (await backend()).hash(plain, cost);
}

/** False for a malformed hash as well, never throws. */
export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await (await backend()).verify(plain, hash);
  } catch {
    return false;
  }
}
