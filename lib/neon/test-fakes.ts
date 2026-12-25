import { MemoryKv, type Kv, type KvSetOptions } from "@/lib/cache/memory";
import { resetEnvCache } from "@/lib/env";
import { writeKvSetting } from "@/lib/settings/kv";
import { getSettingDefault, type DatabaseLimits, type FallbackArea } from "@/lib/settings/schema";

import { NEON_FREE, type NeonUsage, type UsageReport } from "./budget";
import { forgetNeonState, USAGE_KEY } from "./rest";

// Test doubles for the fallback modules. Only *.test.ts files import this.
// The Redis handles live on globalThis (lib/cache/redis.ts), so a test plants
// them there and the real modules run unchanged.

export const TEST_SECRET = "s".repeat(40);

interface FakeMulti {
  rpush(key: string, value: string): FakeMulti;
  expire(): FakeMulti;
  lrem(key: string, count: number, value: string): FakeMulti;
  exec(): Promise<unknown[]>;
}

/** The Upstash list commands the queue uses, on arrays, counting every command. */
export class FakeRedis {
  readonly lists = new Map<string, string[]>();
  commands = 0;
  /** When set, the next commands reject with it. */
  failure: Error | null = null;

  private list(key: string): string[] {
    this.commands += 1;
    if (this.failure) throw this.failure;
    let list = this.lists.get(key);
    if (!list) this.lists.set(key, (list = []));
    return list;
  }

  /** The one queue list or its set-aside twin, whatever the key prefix. */
  values(suffix: "outbox" | "outbox:failed"): string[] {
    return [...this.lists.entries()].find(([key]) => key.endsWith(`:${suffix}`))?.[1] ?? [];
  }

  async rpush(key: string, ...values: string[]): Promise<number> {
    return this.list(key).push(...values);
  }
  async lrange<T = string>(key: string, start: number, stop: number): Promise<T[]> {
    return this.list(key).slice(start, stop + 1) as T[];
  }
  async lrem(key: string, _count: number, value: string): Promise<number> {
    const list = this.list(key);
    const index = list.indexOf(value);
    if (index >= 0) list.splice(index, 1);
    return index >= 0 ? 1 : 0;
  }
  async llen(key: string): Promise<number> {
    return this.list(key).length;
  }
  async lmove(source: string, destination: string): Promise<string | null> {
    const value = this.list(source).shift();
    if (value === undefined) return null;
    this.list(destination).push(value);
    return value;
  }
  async expire(): Promise<number> {
    this.commands += 1;
    return 1;
  }
  multi(): FakeMulti {
    const steps: Array<() => Promise<unknown>> = [];
    const chain: FakeMulti = {
      rpush: (key: string, value: string) => (steps.push(() => this.rpush(key, value)), chain),
      expire: () => (steps.push(() => this.expire()), chain),
      lrem: (key: string, count: number, value: string) => (steps.push(() => this.lrem(key, count, value)), chain),
      exec: async () => {
        const results: unknown[] = [];
        for (const step of steps) results.push(await step());
        return results;
      },
    };
    return chain;
  }
}

/** A memory store that counts commands as Upstash bills them: a counter with an expiry is two. */
export class CountingKv implements Kv {
  commands = 0;
  private readonly store = new MemoryKv();

  get<T = unknown>(key: string): Promise<T | null> {
    this.commands += 1;
    return this.store.get<T>(key);
  }
  set(key: string, value: unknown, options?: KvSetOptions): Promise<boolean> {
    this.commands += 1;
    return this.store.set(key, value, options);
  }
  del(...keys: string[]): Promise<number> {
    this.commands += 1;
    return this.store.del(...keys);
  }
  incr(key: string, ttlSeconds?: number): Promise<number> {
    this.commands += ttlSeconds ? 2 : 1;
    return this.store.incr(key, ttlSeconds);
  }
  expire(key: string, ttlSeconds: number): Promise<boolean> {
    this.commands += 1;
    return this.store.expire(key, ttlSeconds);
  }
}

interface KvGlobals {
  sahanRedis?: unknown;
  sahanKv?: Kv;
  sahanFailover?: { degraded: boolean } | null;
}
const globals = globalThis as unknown as KvGlobals;

/** Fresh stores and the sealing secret. `redis: false` is a site with no Redis at all. */
export function plantStores({ redis = true }: { redis?: boolean } = {}): { redis: FakeRedis; kv: CountingKv } {
  const fakes = { redis: new FakeRedis(), kv: new CountingKv() };
  globals.sahanKv = fakes.kv;
  globals.sahanRedis = redis ? fakes.redis : null;
  globals.sahanFailover = null;
  process.env.INTERNAL_SIGNING_SECRET = TEST_SECRET;
  resetEnvCache();
  forgetNeonState();
  return fakes;
}

/** Redis is configured but does not answer: memory serves for now. */
export function setRedisDegraded(degraded: boolean): void {
  globals.sahanFailover = degraded ? { degraded } : null;
}

/** A report for the month around `now` with this share of the compute time used. */
export function usageAt(share: number, now = Date.now()): NeonUsage {
  return {
    computeSeconds: share * NEON_FREE.computeSeconds,
    transferBytes: 0,
    storageBytes: 0,
    periodStart: new Date(now - 10 * 86_400_000).toISOString(),
    periodEnd: new Date(now + 20 * 86_400_000).toISOString(),
  };
}

const SHARE = { normal: 0.1, save: 0.75, stop: 0.85, hold: 0.96 } as const;

/** Puts the site at a level, as a usage report would. The limits are the defaults (save 70, stop 80) without the pace rule. */
export async function setNeonLevel(level: keyof typeof SHARE, fallbacks: Partial<Record<FallbackArea, boolean>> = {}): Promise<void> {
  const defaults: DatabaseLimits = getSettingDefault("database.limits");
  await writeKvSetting("database.limits", { ...defaults, pace: false, fallbacks: { ...defaults.fallbacks, ...fallbacks } });
  const now = Date.now();
  await globals.sahanKv!.set(USAGE_KEY, { usage: usageAt(SHARE[level], now), at: now } satisfies UsageReport);
  forgetNeonState();
}

/** An error the data layer reads as "the database did not answer". */
export const dbDown = () => Object.assign(new Error("Can't reach database server"), { code: "P1001" });

interface ChatSessionFake {
  sessionId: string;
  messagesCount: number;
}
interface ChatMessageFake {
  id?: string;
  sessionId: string;
  role: string;
  content: string;
  createdAt: Date;
}

/**
 * A database in memory behind the real repositories: the chat tables, the daily
 * count and the health_state row of the queue. A transaction that throws is
 * rolled back. `fail` may reject any statement, by its name in `statements`.
 */
export function plantDatabase() {
  const state = {
    sessions: [] as ChatSessionFake[],
    messages: [] as ChatMessageFake[],
    replies: 0,
    /** health_state.alertState of the queue: the id of the item saved last. */
    marker: null as string | null,
    statements: [] as string[],
    fail: null as ((statement: string, detail: unknown) => Error | null) | null,
  };
  const run = (statement: string, detail?: unknown) => {
    state.statements.push(statement);
    const error = state.fail?.(statement, detail);
    if (error) throw error;
  };
  const sqlOf = (strings: readonly string[], values: unknown[]) => strings.join(" ") + values.map((value) => (value as { strings?: string[] } | null)?.strings?.[0] ?? "").join(" ");

  const client = {
    chatSession: {
      async upsert({ create }: { create: { sessionId: string } }) {
        run("chatSession.upsert");
        let row = state.sessions.find(({ sessionId }) => sessionId === create.sessionId);
        if (!row) state.sessions.push((row = { ...create, messagesCount: 0 }));
        return row;
      },
      async update({ where }: { where: { sessionId: string } }) {
        run("chatSession.update");
        const row = state.sessions.find(({ sessionId }) => sessionId === where.sessionId);
        if (!row) throw Object.assign(new Error("Record to update not found."), { code: "P2025" });
        row.messagesCount += 1;
        return row;
      },
      async findMany() {
        run("chatSession.findMany");
        return state.sessions.map(({ sessionId }) => ({ sessionId }));
      },
    },
    chatMessage: {
      async create({ data }: { data: ChatMessageFake }) {
        run("chatMessage.create", data.content);
        if (data.id && state.messages.some(({ id }) => id === data.id)) throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        state.messages.push(data);
        return data;
      },
      async findMany({ where, take }: { where: { sessionId: string }; take: number }) {
        run("chatMessage.findMany");
        // Newest first; rows of the same millisecond keep their insert order, which a test cannot space out.
        return state.messages
          .filter(({ sessionId }) => sessionId === where.sessionId)
          .reverse()
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, take);
      },
    },
    chatDailyCount: {
      async findUnique() {
        run("chatDailyCount.findUnique");
        return { replies: state.replies };
      },
    },
    async $executeRaw(strings: readonly string[], ...values: unknown[]) {
      run("health_state.write");
      // UPDATE health_state SET consecutiveFailures, alertState, lastError, checkedAt (lib/data/prisma/health-state.ts).
      if (sqlOf(strings, values).includes("UPDATE")) state.marker = values[2] as string | null;
      return 1;
    },
    async $queryRaw(strings: readonly string[], ...values: unknown[]) {
      if (sqlOf(strings, values).includes("chat_daily_counts")) {
        run("chatDaily.claim");
        const limit = values.find((value): value is number => typeof value === "number") ?? 0;
        if (state.replies >= limit) return [];
        state.replies += 1;
        return [{ replies: state.replies }];
      }
      run("health_state.read");
      return [{ consecutiveFailures: 0, alertState: state.marker }];
    },
    async $transaction<T>(work: (tx: unknown) => Promise<T>): Promise<T> {
      const before = structuredClone({ sessions: state.sessions, messages: state.messages, replies: state.replies, marker: state.marker });
      try {
        state.statements.push("begin");
        const result = await work(client);
        state.statements.push("commit");
        return result;
      } catch (error) {
        Object.assign(state, before);
        state.statements.push("rollback");
        throw error;
      }
    },
  };
  (globalThis as unknown as { sahanDb?: unknown }).sahanDb = client;
  return state;
}
