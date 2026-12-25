import { deserialize, serialize } from "node:v8";
import { gunzipSync, gzipSync } from "node:zlib";

import { openBytes, sealBytes } from "@/lib/webhooks/secret-box";

// What the queue and the saved copies put in Redis: any value (dates, maps
// and missing fields keep their type), compressed, then encrypted with a key
// derived from INTERNAL_SIGNING_SECRET. Redis holds visitors' messages for up
// to two hours this way and can neither read nor change them.

const INFO = "sahan/neon-store/v1";

export const seal = (value: unknown, master: string): string => sealBytes(gzipSync(serialize(value)), master, INFO);

/** Throws when the value was sealed with another secret or was altered. */
export const unseal = <T>(sealed: string, master: string): T => deserialize(gunzipSync(openBytes(sealed, master, INFO))) as T;
