import "server-only";

import { createOpenAI } from "@ai-sdk/openai";
import Anthropic, { APIError } from "@anthropic-ai/sdk";
import { generateText, streamText } from "ai";

import type { ModelPrompt } from "./guard";
import { consoleAiLogger, type AiLogger } from "./log";
import { CLAUDE_HEADROOM, DEFAULT_TEXT_MODELS, acceptsImages, claudeEffortFor, claudeRefusalFallback, thinkingConfigFor, type Effort } from "./models";
import { getVertexAccessToken } from "./vertex";

// Two patterns, kept apart on purpose:
// - Adapter: every provider (Gemini, OpenRouter, NVIDIA, Vertex, any
//   OpenAI-compatible API, Anthropic) is wrapped as an AiProvider with one
//   generate() that answers ok or a classified failure, never a throw.
// - Chain of responsibility: createAiService() hands the prompt to the first
//   provider and passes it down the chain on any retryable failure (quota,
//   timeout, bad key, retired model, invalid output) until one answers, with
//   cooldowns, hedging and a whole-chain deadline on top.
// Which providers form a chain, in what order, comes from ./adapters (the
// registry and its env guards). The chain logic here is pure and unit tested
// with fakes; real network calls only happen through the adapters.

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

export type AiOutcome =
  | { ok: true; text: string; usage?: AiUsage; servedModel?: string }
  | { ok: false; errorClass: string; retryable: boolean; status?: number };

/** `usage` and `servedModel` only when the provider reported them. */
function reported(usage: AiUsage | undefined, servedModel: string | undefined): { usage?: AiUsage; servedModel?: string } {
  return { ...(usage ? { usage } : {}), ...(servedModel ? { servedModel } : {}) };
}

export interface AiGenerateOptions {
  maxTokens?: number;
  /** Thinking depth for this call; sent only to a model that accepts it (see CLAUDE_EFFORTS). */
  effort?: Effort;
  /** Aborted when the attempt times out, so a slow provider stops consuming a socket. */
  signal?: AbortSignal;
  /**
   * JSON output. `true` asks for JSON (Gemini/Vertex responseMimeType); an
   * object also passes a response schema, which Gemini/Vertex enforce while
   * decoding, so the reply is always syntactically valid, correctly escaped
   * JSON of that shape. Providers without the feature ignore it.
   */
  jsonMode?: JsonMode;
}

export type JsonMode = boolean | { schema: Record<string, unknown> };

/** generationConfig fields for Gemini/Vertex JSON output. */
function jsonConfig(jsonMode: JsonMode | undefined): Record<string, unknown> {
  if (!jsonMode) return {};
  return typeof jsonMode === "object" ? { responseMimeType: "application/json", responseSchema: jsonMode.schema } : { responseMimeType: "application/json" };
}

export interface AiProvider {
  readonly name: string;
  /** The adapter id this provider came from (the Provider a group cooldown applies to). */
  readonly group?: string;
  /** The model this provider calls, when it has one. */
  readonly model?: string;
  /** The effort this provider's calls use unless a call says otherwise. */
  readonly effort?: Effort;
  /** Paid or otherwise costly: tried only after every other provider, whatever its speed or health. */
  readonly lastResort?: boolean;
  /**
   * Position in an order the operator chose (AI_PROVIDER_ORDER): lower goes
   * first, and speed no longer reorders it. A cooling provider still drops
   * behind the healthy ones.
   */
  readonly priority?: number;
  /** Comes from a saved configuration (lib/config): hedging never starts a paid entry while a free one runs. */
  readonly savedChain?: boolean;
  /** Costs money. Read with savedChain only: a saved chain's paid entry waits while a free one is still running. */
  readonly paid?: boolean;
  /** A strict limit applies to this provider in the resolved configuration (ticket #152). Without a reserve port it is refused. */
  readonly strictLimit?: true;
  generate(prompt: ModelPrompt, options?: AiGenerateOptions): Promise<AiOutcome>;
  /**
   * The same request, with the reply handed to `onText` piece by piece. Settles with the outcome of the
   * whole reply, classified as generate() does. Absent = the reply arrives as one piece from generate().
   */
  stream?(prompt: ModelPrompt, options: AiGenerateOptions & { onText: (text: string) => void }): Promise<AiOutcome>;
}

export interface AiAttempt {
  provider: string;
  /** The adapter id the provider came from (what a cooldown and a request log are keyed by). */
  group?: string;
  ok: boolean;
  errorClass?: string;
  ms: number;
  /** The model that was asked. */
  model?: string;
  /** The model that answered, as the provider names it; may differ (a dated name, a refusal fallback). */
  servedModel?: string;
  effort?: Effort;
  usage?: AiUsage;
}

export interface AiResult {
  ok: boolean;
  provider: string | null;
  text?: string;
  errorClass?: string;
  attempts: AiAttempt[];
  /** Attempts still running when another one won or the caller left; `errorClass` is "cancelled". Kept apart from `attempts`. */
  cancelled?: AiAttempt[];
  /** The last reply `accept` turned down, kept so a caller can ask a model to repair it. */
  rejected?: { provider: string; text: string; reason: string };
}

export const AI_TIMEOUT_MS = 25_000;
/** A provider that timed out or was rate limited goes to the back of the line for this long. */
export const AI_COOLDOWN_MS = 60_000;

async function attempt(
  provider: AiProvider,
  prompt: ModelPrompt,
  call: { maxTokens?: number; jsonMode?: JsonMode; effort?: Effort },
  ms: number,
  cancel: AbortSignal
): Promise<AiOutcome> {
  const controller = new AbortController();
  const onCancel = () => controller.abort();
  cancel.addEventListener("abort", onCancel, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<AiOutcome>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ ok: false, errorClass: "timeout", retryable: true });
    }, ms);
  });
  try {
    return await Promise.race([provider.generate(prompt, { ...call, signal: controller.signal }), timeout]);
  } catch {
    return { ok: false, errorClass: "transport", retryable: true };
  } finally {
    clearTimeout(timer);
    cancel.removeEventListener("abort", onCancel);
  }
}

/** One streamed attempt. `moreMs` is asked once, when the time runs out after commit(). */
async function streamAttempt(
  provider: AiProvider,
  prompt: ModelPrompt,
  ms: number,
  moreMs: () => number,
  options: AiStreamOptions,
  settle: (usage: AiUsage) => Promise<void>
): Promise<{ outcome: AiOutcome; committed: boolean }> {
  const controller = new AbortController();
  let committed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let end!: (outcome: AiOutcome) => void;
  const ended = new Promise<AiOutcome>((resolve) => (end = resolve));
  const cut = (errorClass: string, retryable: boolean) => {
    end({ ok: false, errorClass, retryable });
    controller.abort();
  };
  const arm = (wait: number, mayExtend: boolean) => {
    timer = setTimeout(() => {
      const more = mayExtend && committed ? moreMs() : 0;
      if (more > 0) arm(more, false);
      else cut("timeout", true);
    }, wait);
  };
  const onAbort = () => cut("aborted", false);

  const receive = options.open({
    provider: provider.name,
    commit: () => {
      committed = true;
    },
    stop: () => cut("stopped", false),
  });
  // Text that arrives after the attempt ended is dropped, also from a provider that ignores its signal.
  const onText = (text: string) => {
    if (text && !controller.signal.aborted) receive(text);
  };
  const send = async (): Promise<AiOutcome> => {
    const request = { maxTokens: options.maxTokens, effort: options.effort, signal: controller.signal };
    const outcome = await (provider.stream ? provider.stream(prompt, { ...request, onText }) : asOnePiece(provider.generate(prompt, request), onText));
    // Here and not after the race: a use reported after the attempt was cut still corrects its reservation.
    if (outcome.ok && outcome.usage) await settle(outcome.usage);
    return outcome;
  };

  options.signal?.addEventListener("abort", onAbort, { once: true });
  arm(ms, true);
  try {
    // `ended` first: a reply the receiver stopped is never a success.
    const outcome = await Promise.race([ended, send()]);
    return { outcome: controller.signal.aborted ? await ended : outcome, committed };
  } catch {
    return { outcome: controller.signal.aborted ? await ended : { ok: false, errorClass: "transport", retryable: true }, committed };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}

async function asOnePiece(reply: Promise<AiOutcome>, onText: (text: string) => void): Promise<AiOutcome> {
  const outcome = await reply;
  if (outcome.ok) onText(outcome.text);
  return outcome;
}

/** What the chain has learned about each provider: when it may lead again, and how fast it answers. */
export interface AiHealth {
  cooldownUntil: Map<string, number>;
  latencyMs: Map<string, number>;
}

export const createAiHealth = (): AiHealth => ({ cooldownUntil: new Map(), latencyMs: new Map() });

/** One per server instance, for request handlers; tests and scripts get a fresh one by default. */
export const sharedAiHealth: AiHealth = ((globalThis as unknown as { sahanAiHealth?: AiHealth }).sahanAiHealth ??= createAiHealth());

/**
 * Quota and slowness pass quickly; a wrong key or a retired model needs an
 * operator, so it cools longer; an empty prepaid wallet (402) needs someone to
 * add funds, so it cools longest and costs one probe per half hour instead of
 * a failed round trip on every request.
 */
export function cooldownFor(outcome: AiOutcome): number {
  if (outcome.ok) return 0;
  if (outcome.errorClass === "timeout" || outcome.status === 429) return AI_COOLDOWN_MS;
  if (outcome.status === 402) return AI_COOLDOWN_MS * 30;
  if (outcome.status === 401 || outcome.status === 403 || outcome.status === 404) return AI_COOLDOWN_MS * 10;
  return 0;
}

/** The strict-limit port (ticket #152): one call per real attempt. Throwing or `{ ok: false }` means the attempt is not sent. */
export interface AiReserveCall {
  provider: string;
  group?: string;
  model?: string;
  prompt: ModelPrompt;
  maxTokens?: number;
  effort?: Effort;
  jsonMode?: JsonMode;
  /** An image, made or sent: one request, and no token count (its size in tokens is not known). */
  image?: boolean;
}
export type AiReservation = { ok: true; settle: (usage: AiUsage) => Promise<void> } | { ok: false };
export type AiReserve = (call: AiReserveCall) => Promise<AiReservation>;

export interface AiServiceDeps {
  providers: readonly AiProvider[];
  /** Strict limits: reserves before each attempt is sent (strict-limits.ts). Absent = no limit work at all. */
  reserve?: AiReserve;
  /** Per-provider attempt budget. */
  timeoutMs?: number;
  /** Whole-chain budget; the remaining time caps each later attempt. */
  deadlineMs?: number;
  /**
   * Hedged requests: when the running attempt has not answered after this
   * long, the next provider starts too and the first success wins (the
   * others are aborted). Off by default, so attempts run one at a time.
   */
  hedgeAfterMs?: number;
  health?: AiHealth;
  now?: () => number;
  /** Where provider failures are reported; defaults to one JSON line on stderr. */
  logger?: AiLogger;
}

export type AiAttemptStatus = {
  provider: string;
  stage: "start" | "failure" | "fallback" | "success";
  errorClass?: string;
  fallbackTo?: string;
};

/** One attempt of a streamed reply, as its receiver sees it. */
export interface AiStreamAttempt {
  readonly provider: string;
  /** Call before showing the first text of this attempt. From then on no other model can take over. */
  commit(): void;
  /** Ends the whole reply now and cancels the request (the text failed a check). */
  stop(): void;
}

export interface AiStreamOptions {
  maxTokens?: number;
  effort?: Effort;
  /** The visitor left: the running request is cancelled and no other model starts. */
  signal?: AbortSignal;
  onAttempt?: (status: AiAttemptStatus) => void;
  /** Called once per attempt; returns what receives that attempt's text. Text of an earlier attempt must be dropped. */
  open: (attempt: AiStreamAttempt) => (text: string) => void;
}

/**
 * generate()'s result. After commit(), `provider` names the model even when it failed later. `stopped` is
 * an `errorClass`: the receiver called stop().
 */
export interface AiStreamResult extends AiResult {
  /** commit() was called, so text may have been shown. */
  committed: boolean;
}

export const HEDGE = Symbol("hedge");

const groupKey = (group: string) => `group:${group}`;

/**
 * Tries providers until one succeeds, a non-retryable failure stops the chain,
 * or the deadline passes. Healthy providers lead, fastest observed first;
 * cooling ones go last instead of being dropped, so a request always gets a
 * real attempt even when every provider is cooling.
 */
export function createAiService(deps: AiServiceDeps) {
  const timeoutMs = deps.timeoutMs ?? AI_TIMEOUT_MS;
  const now = deps.now ?? Date.now;
  const health = deps.health ?? createAiHealth();
  const logger = deps.logger ?? consoleAiLogger;

  // A model's own cooldown, or its provider group's (a bad key or no funds cools the whole group).
  const coolingUntil = (p: AiProvider) =>
    Math.max(health.cooldownUntil.get(p.name) ?? 0, p.group === undefined ? 0 : health.cooldownUntil.get(groupKey(p.group)) ?? 0);

  function rank(at: number, candidates: readonly AiProvider[]): AiProvider[] {
    const cooling = (p: AiProvider) => Number(coolingUntil(p) > at);
    const speed = (p: AiProvider) => health.latencyMs.get(p.name) ?? Number.POSITIVE_INFINITY;
    const costly = (p: AiProvider) => Number(Boolean(p.lastResort));
    const chosen = (a: AiProvider, b: AiProvider) =>
      a.priority !== undefined && b.priority !== undefined ? a.priority - b.priority : speed(a) - speed(b);
    // Array.prototype.sort is stable, so unmeasured providers keep the configured order.
    return [...candidates].sort((a, b) => costly(a) - costly(b) || cooling(a) - cooling(b) || chosen(a, b));
  }

  async function generate(
    prompt: ModelPrompt,
    options?: {
      maxTokens?: number;
      jsonMode?: JsonMode;
      effort?: Effort;
      onAttempt?: (status: AiAttemptStatus) => void;
      /**
       * Output check run on each reply before it counts as a success: return
       * null to accept, or a reason to treat the reply as that provider's
       * failure. With hedging on, this is what stops a fast but broken reply
       * (malformed JSON from a weak model) from beating a slower valid one.
       */
      accept?: (text: string) => string | null;
      /**
       * The caller gave up (an admin cancelled, a client disconnected): every
       * running attempt is aborted, no further provider starts, and the result
       * is `errorClass: "aborted"`. An aborted attempt is not the provider's
       * fault, so it is neither logged nor cooled down.
       */
      signal?: AbortSignal;
    }
  ): Promise<AiResult> {
    // A text-only provider would ignore the picture and describe it blind.
    const candidates = prompt.image ? deps.providers.filter(acceptsImages) : deps.providers;
    if (candidates.length === 0) {
      return { ok: false, provider: null, errorClass: "no_provider", attempts: [] };
    }
    const external = options?.signal;
    if (external?.aborted) return { ok: false, provider: null, errorClass: "aborted", attempts: [] };

    const startedAll = now();
    const ordered = rank(startedAll, candidates);
    const attempts: AiAttempt[] = [];
    const cancelled: AiAttempt[] = [];
    /** Start time of each attempt still running, so a cancelled one can be recorded when another wins. */
    const flying = new Map<AiProvider, number>();
    const cancelLosers = new AbortController();
    const running = new Set<Promise<void>>();
    const runningProviders = new Set<AiProvider>();
    const failedGroups = new Set<string>();
    let next = 0;
    let stopped = false;
    let result: AiResult | null = null;
    let rejected: AiResult["rejected"];
    let onAbort: (() => void) | undefined;
    const stopRunning = () => {
      for (const [provider, started] of flying) {
        cancelled.push(attemptRecord(provider, options?.effort ?? provider.effort, now() - started, { ok: false, errorClass: "cancelled" }));
      }
      flying.clear();
    };
    const aborted = new Promise<void>((resolve) => {
      onAbort = () => {
        stopped = true;
        stopRunning();
        cancelLosers.abort();
        resolve();
      };
      external?.addEventListener("abort", onAbort, { once: true });
    });

    // The next entry not skipped by a group that failed with 401, 402 or 403 in this request.
    const eligible = (): number => {
      let index = next;
      while (index < ordered.length && ordered[index].group !== undefined && failedGroups.has(ordered[index].group!)) index++;
      return index;
    };

    // Settles still running when the answer is returned: the correction is written before the caller continues.
    const settles: Promise<void>[] = [];
    type Admission = { kind: "go"; reservation?: { settle: (usage: AiUsage) => Promise<void> } } | { kind: "refused" } | { kind: "skip" };
    const admit = async (provider: AiProvider): Promise<Admission> => {
      if (!deps.reserve) return { kind: provider.strictLimit ? "refused" : "go" };
      if (cancelLosers.signal.aborted || result) return { kind: "skip" };
      try {
        const reservation = await deps.reserve({ provider: provider.name, group: provider.group, model: provider.model, prompt, maxTokens: options?.maxTokens, effort: options?.effort ?? provider.effort, jsonMode: options?.jsonMode, ...(prompt.image ? { image: true } : {}) });
        return reservation.ok ? { kind: "go", reservation } : { kind: "refused" };
      } catch {
        return { kind: "refused" };
      }
    };

    const launch = (hedge = false): boolean => {
      if (result || stopped) return false;
      const index = eligible();
      if (index >= ordered.length) return false;
      const provider = ordered[index];
      // A saved chain's paid entry waits for the free ones still running, so a hedge never spends money a free answer may cover.
      if (hedge && provider.savedChain && provider.paid && [...runningProviders].some((p) => !p.paid)) return false;
      const remaining = deps.deadlineMs === undefined ? timeoutMs : deps.deadlineMs - (now() - startedAll);
      if (remaining <= 250) return false;
      next = index + 1;
      runningProviders.add(provider);
      options?.onAttempt?.({ provider: provider.name, stage: "start" });
      const started = now();
      flying.set(provider, started);
      const call = { maxTokens: options?.maxTokens, jsonMode: options?.jsonMode, effort: options?.effort };
      const run = admit(provider).then((admission) => {
        if (admission.kind === "skip") {
          flying.delete(provider);
          return;
        }
        if (admission.kind === "refused") {
          // Not sent: no health, cooldown or latency change. The chain moves on at once.
          flying.delete(provider);
          const effort = options?.effort ?? provider.effort;
          attempts.push({ provider: provider.name, ...(provider.group ? { group: provider.group } : {}), ok: false, errorClass: "limit_reached", ms: now() - started, ...(provider.model ? { model: provider.model } : {}), ...(effort ? { effort } : {}) });
          if (!result && !stopped) launch();
          return;
        }
        const reservation = admission.reservation;
        return attempt(provider, prompt, call, Math.min(timeoutMs, remaining), cancelLosers.signal).then((raw) => {
        flying.delete(provider);
        if (result || external?.aborted) return; // Lost the race or the caller left; recorded as cancelled, not the provider's fault. Its reservation stays.
        // A reported use is settled from the raw reply, before any output check (a turned-down reply still used tokens).
        if (raw.ok && raw.usage && reservation) settles.push(reservation.settle(raw.usage).catch(() => logger.warn("ai strict limit correction failed", { provider: provider.name })));
        const ms = now() - started;
        let outcome = raw;
        if (outcome.ok && options?.accept) {
          const reason = options.accept(outcome.text);
          if (reason) {
            rejected = { provider: provider.name, text: outcome.text, reason };
            outcome = { ok: false, errorClass: "invalid_output", retryable: true };
          }
        }
        if (outcome.ok) {
          health.cooldownUntil.delete(provider.name);
          const previous = health.latencyMs.get(provider.name);
          health.latencyMs.set(provider.name, previous === undefined ? ms : Math.round(previous * 0.7 + ms * 0.3));
          const effort = options?.effort ?? provider.effort;
          attempts.push({
            provider: provider.name,
            ...(provider.group ? { group: provider.group } : {}),
            ok: true,
            ms,
            ...(provider.model ? { model: provider.model } : {}),
            ...(outcome.servedModel ? { servedModel: outcome.servedModel } : {}),
            ...(effort ? { effort } : {}),
            ...(outcome.usage ? { usage: outcome.usage } : {}),
          });
          stopRunning();
          result = { ok: true, provider: provider.name, text: outcome.text, attempts, cancelled };
          options?.onAttempt?.({ provider: provider.name, stage: "success" });
          cancelLosers.abort();
          return;
        }
        const effort = options?.effort ?? provider.effort;
        attempts.push({
          provider: provider.name,
          ...(provider.group ? { group: provider.group } : {}),
          ok: false,
          errorClass: outcome.errorClass,
          ms,
          ...(provider.model ? { model: provider.model } : {}),
          ...(effort ? { effort } : {}),
        });
        const groupFailed = outcome.status === 401 || outcome.status === 402 || outcome.status === 403;
        if (provider.group !== undefined && groupFailed) failedGroups.add(provider.group);
        const upcoming = eligible();
        const fallbackTo = upcoming < ordered.length ? ordered[upcoming].name : undefined;
        options?.onAttempt?.({
          provider: provider.name,
          stage: fallbackTo ? "fallback" : "failure",
          errorClass: outcome.errorClass,
          fallbackTo,
        });
        const cooldown = cooldownFor(outcome);
        if (cooldown) {
          const key = provider.group !== undefined && groupFailed ? groupKey(provider.group) : provider.name;
          health.cooldownUntil.set(key, now() + cooldown);
        }
        // Class only: a parser's message can quote the reply it rejected.
        logger.warn("ai provider failed", { provider: provider.name, errorClass: outcome.errorClass, ms });
        if (!outcome.retryable) stopped = true;
        });
      });
      const tracked: Promise<void> = run.finally(() => {
        running.delete(tracked);
        runningProviders.delete(provider);
      });
      running.add(tracked);
      return true;
    };

    try {
      while (!result && !external?.aborted) {
        if (running.size === 0 && !launch()) break;
        let timer: ReturnType<typeof setTimeout> | undefined;
        // `aborted` returns at once, even from a provider that ignores its signal.
        const racers: Promise<unknown>[] = [...running, aborted];
        if (deps.hedgeAfterMs !== undefined && eligible() < ordered.length) {
          racers.push(new Promise((resolve) => (timer = setTimeout(() => resolve(HEDGE), deps.hedgeAfterMs))));
        }
        const first = await Promise.race(racers);
        clearTimeout(timer);
        if (first === HEDGE) launch(true);
      }
    } finally {
      if (onAbort) external?.removeEventListener("abort", onAbort);
    }

    await Promise.allSettled(settles);
    if (result) return result;
    if (external?.aborted) return { ok: false, provider: null, errorClass: "aborted", attempts, cancelled, rejected };
    return { ok: false, provider: null, errorClass: attempts[attempts.length - 1]?.errorClass ?? "deadline", attempts, cancelled, rejected };
  }

  /**
   * generate() for a reply shown while it is written. One model at a time, never hedged: the next one starts
   * only when the attempt failed before commit(). `timeoutMs` is the wait for commit() while another model can
   * still take over; the last one, and an attempt after commit(), may run to `deadlineMs`. Limits, cooldowns and attempts work as in generate().
   */
  async function stream(prompt: ModelPrompt, options: AiStreamOptions): Promise<AiStreamResult> {
    const startedAll = now();
    const attempts: AiAttempt[] = [];
    const cancelled: AiAttempt[] = [];
    const failed = (errorClass: string, provider: string | null = null, committed = false): AiStreamResult => ({
      ok: false,
      provider,
      errorClass,
      attempts,
      cancelled,
      committed,
    });
    // A text-only provider would ignore the picture and describe it blind.
    const candidates = prompt.image ? deps.providers.filter(acceptsImages) : deps.providers;
    if (candidates.length === 0) return failed("no_provider");
    if (options.signal?.aborted) return failed("aborted");

    const left = () => (deps.deadlineMs === undefined ? timeoutMs : deps.deadlineMs - (now() - startedAll));
    const ordered = rank(startedAll, candidates);
    const failedGroups = new Set<string>();
    const skipped = (p: AiProvider) => p.group !== undefined && failedGroups.has(p.group);

    for (const [index, provider] of ordered.entries()) {
      if (skipped(provider)) continue;
      if (left() <= 250) break;
      const started = now();
      const effort = options.effort ?? provider.effort;
      options.onAttempt?.({ provider: provider.name, stage: "start" });

      let reservation: Extract<AiReservation, { ok: true }> | undefined;
      if (deps.reserve) {
        const answer = await deps
          .reserve({ provider: provider.name, group: provider.group, model: provider.model, prompt, maxTokens: options.maxTokens, effort, ...(prompt.image ? { image: true } : {}) })
          .catch(() => ({ ok: false as const }));
        if (answer.ok) reservation = answer;
      }
      const settle = async (usage: AiUsage) => {
        await reservation?.settle(usage).catch(() => logger.warn("ai strict limit correction failed", { provider: provider.name }));
      };
      if (options.signal?.aborted) {
        // Left before anything was sent, so no token was used.
        await settle({ inputTokens: 0, outputTokens: 0 });
        return failed("aborted");
      }
      if (deps.reserve ? !reservation : provider.strictLimit) {
        // Not sent: no health, cooldown or latency change.
        attempts.push(attemptRecord(provider, effort, now() - started, { ok: false, errorClass: "limit_reached" }));
        continue;
      }

      const another = ordered.slice(index + 1).some((p) => !skipped(p));
      const { outcome, committed } = await streamAttempt(provider, prompt, another ? Math.min(timeoutMs, left()) : left(), left, options, settle);
      const ms = now() - started;

      if (outcome.ok) {
        health.cooldownUntil.delete(provider.name);
        const previous = health.latencyMs.get(provider.name);
        health.latencyMs.set(provider.name, previous === undefined ? ms : Math.round(previous * 0.7 + ms * 0.3));
        attempts.push({ ...attemptRecord(provider, effort, ms, { ok: true }), ...reported(outcome.usage, outcome.servedModel) });
        options.onAttempt?.({ provider: provider.name, stage: "success" });
        return { ok: true, provider: provider.name, text: outcome.text, attempts, cancelled, committed };
      }

      // Ended by the visitor or by the receiver, not the provider's fault: neither logged nor cooled down.
      // No provider reports the use of a request that was cancelled, so its reservation stands at the most it can have used.
      if (outcome.errorClass === "aborted" || outcome.errorClass === "stopped") {
        cancelled.push(attemptRecord(provider, effort, ms, { ok: false, errorClass: "cancelled" }));
        return failed(outcome.errorClass, provider.name, committed);
      }

      attempts.push(attemptRecord(provider, effort, ms, { ok: false, errorClass: outcome.errorClass }));
      const groupFailed = outcome.status === 401 || outcome.status === 402 || outcome.status === 403;
      if (provider.group !== undefined && groupFailed) failedGroups.add(provider.group);
      const last = committed || !outcome.retryable;
      const fallbackTo = last ? undefined : ordered.slice(index + 1).find((p) => !skipped(p))?.name;
      options.onAttempt?.({ provider: provider.name, stage: fallbackTo ? "fallback" : "failure", errorClass: outcome.errorClass, fallbackTo });
      const cooldown = cooldownFor(outcome);
      if (cooldown) health.cooldownUntil.set(provider.group !== undefined && groupFailed ? groupKey(provider.group) : provider.name, now() + cooldown);
      logger.warn("ai provider failed", { provider: provider.name, errorClass: outcome.errorClass, ms });
      if (last) return failed(outcome.errorClass, committed ? provider.name : null, committed);
    }
    return failed(attempts[attempts.length - 1]?.errorClass ?? "deadline");
  }

  return { generate, stream };
}

function attemptRecord(provider: AiProvider, effort: Effort | undefined, ms: number, outcome: Pick<AiAttempt, "ok" | "errorClass">): AiAttempt {
  return {
    provider: provider.name,
    ...(provider.group ? { group: provider.group } : {}),
    ...outcome,
    ms,
    ...(provider.model ? { model: provider.model } : {}),
    ...(effort ? { effort } : {}),
  };
}

/** One finished generate() call, as the app's request log takes it: sizes and attempts, never the prompt or a reply. */
export interface AiRunReport {
  purpose: string;
  /** Characters sent (system plus user); a cancelled attempt's tokens are estimated from this. */
  promptChars: number;
  attempts: readonly AiAttempt[];
  cancelled?: readonly AiAttempt[];
}

export type AiRecorder = (report: AiRunReport) => void;

export function runReport(purpose: string, prompt: ModelPrompt, result: Pick<AiResult, "attempts" | "cancelled">): AiRunReport {
  return { purpose, promptChars: prompt.system.length + prompt.user.length, attempts: result.attempts, cancelled: result.cancelled };
}

/**
 * Every HTTP failure falls through to the next provider: a 401 (bad key), 404
 * (retired model) or 429 (quota) is specific to this provider, and even a 400
 * may be a model limit another provider does not share.
 */
function httpOutcome(status: number): AiOutcome {
  return { ok: false, errorClass: `http_${status}`, retryable: true, status };
}

// ─── Real providers (never used in tests) ────────────────────────────────────

const FREE_SUFFIX = ":free";

/** OpenRouter, OpenAI-compatible. Refuses a paid model id unless the owner opted in. */
export function openRouterProvider(config: {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  allowPaidModels: boolean;
  fetch?: typeof fetch;
  name?: string;
}): AiProvider {
  const model = config.model || DEFAULT_TEXT_MODELS.blog.openrouter;
  const client = createOpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseUrl || "https://openrouter.ai/api/v1",
    fetch: config.fetch,
  });

  return {
    name: config.name ?? "openrouter",
    model,
    async generate(prompt, options) {
      if (!config.allowPaidModels && !model.endsWith(FREE_SUFFIX)) {
        return { ok: false, errorClass: "paid_model_blocked", retryable: true };
      }
      return sdkGenerate(client.chat(model), prompt, options);
    },
    async stream(prompt, options) {
      if (!config.allowPaidModels && !model.endsWith(FREE_SUFFIX)) {
        return { ok: false, errorClass: "paid_model_blocked", retryable: true };
      }
      return sdkStream(client.chat(model), prompt, options);
    },
  };
}

const sdkInput = (prompt: ModelPrompt) =>
  prompt.image
    ? { messages: [{ role: "user" as const, content: [{ type: "text" as const, text: prompt.user }, { type: "file" as const, data: prompt.image.base64, mediaType: prompt.image.mimeType }] }] }
    : { prompt: prompt.user };

/** The chain does the retrying: the SDK's own retries (2 by default, with backoff) would multiply every slow provider's latency. */
async function sdkGenerate(model: Parameters<typeof generateText>[0]["model"], prompt: ModelPrompt, options?: AiGenerateOptions): Promise<AiOutcome> {
  try {
    const result = await generateText({
      model,
      system: prompt.system,
      ...sdkInput(prompt),
      maxOutputTokens: options?.maxTokens ?? 1200,
      maxRetries: 0,
      abortSignal: options?.signal,
    });
    if (!result.text) return { ok: false, errorClass: "empty_response", retryable: true };
    if (result.finishReason === "length") return { ok: false, errorClass: "truncated", retryable: true };
    const { inputTokens, outputTokens } = result.usage;
    const usage = inputTokens !== undefined && outputTokens !== undefined ? { inputTokens, outputTokens } : undefined;
    return { ok: true, text: result.text, ...reported(usage, result.response?.modelId) };
  } catch (error) {
    const status = (error as { statusCode?: number; status?: number })?.statusCode ?? (error as { status?: number })?.status;
    if (status) return httpOutcome(status);
    return { ok: false, errorClass: options?.signal?.aborted ? "timeout" : "provider_error", retryable: true };
  }
}

type StreamOptions = AiGenerateOptions & { onText: (text: string) => void };

/** sdkGenerate, piece by piece. */
async function sdkStream(model: Parameters<typeof streamText>[0]["model"], prompt: ModelPrompt, options: StreamOptions): Promise<AiOutcome> {
  let text = "";
  try {
    const result = streamText({
      model,
      system: prompt.system,
      ...sdkInput(prompt),
      maxOutputTokens: options.maxTokens ?? 1200,
      maxRetries: 0,
      abortSignal: options.signal,
      onError: () => {}, // Read as an "error" part below; the default prints the whole error.
    });
    let finish: { reason: string; raw?: string; usage?: AiUsage; model?: string } | undefined;
    for await (const part of result.stream) {
      if (part.type === "text-delta") {
        text += part.text;
        options.onText(part.text);
      } else if (part.type === "finish-step") {
        const { inputTokens, outputTokens } = part.usage;
        const usage = inputTokens !== undefined && outputTokens !== undefined ? { inputTokens, outputTokens } : undefined;
        finish = { reason: part.finishReason, raw: part.rawFinishReason, usage, model: part.response.modelId };
      } else if (part.type === "error") {
        throw part.error;
      }
    }
    if (options.signal?.aborted) return { ok: false, errorClass: "timeout", retryable: true };
    // A connection that closed early ends without the provider's own finish reason.
    if (!finish || (finish.reason === "other" && finish.raw === undefined)) return { ok: false, errorClass: "transport", retryable: true };
    if (!text) return { ok: false, errorClass: "empty_response", retryable: true };
    if (finish.reason === "length") return { ok: false, errorClass: "truncated", retryable: true };
    if (finish.reason === "content-filter") return { ok: false, errorClass: "refused", retryable: true };
    return { ok: true, text, ...reported(finish.usage, finish.model) };
  } catch (error) {
    const status = (error as { statusCode?: number })?.statusCode;
    // Never asked again here, also not without streaming: one reservation covers one request.
    if (status) return httpOutcome(status);
    return { ok: false, errorClass: options.signal?.aborted ? "timeout" : "transport", retryable: true };
  }
}

/**
 * Any OpenAI-compatible chat completions API: OpenAI itself, DeepSeek, xAI
 * (Grok), Perplexity, a self-hosted gateway (vLLM, Ollama, LiteLLM).
 */
export function openAiCompatibleProvider(config: {
  name: string;
  apiKey: string;
  baseUrl: string;
  model: string;
  headers?: Record<string, string>;
  fetch?: typeof fetch;
}): AiProvider {
  const client = createOpenAI({ apiKey: config.apiKey, baseURL: config.baseUrl, headers: config.headers, fetch: config.fetch });
  return {
    name: config.name,
    model: config.model,
    generate: (prompt, options) => sdkGenerate(client.chat(config.model), prompt, options),
    stream: (prompt, options) => sdkStream(client.chat(config.model), prompt, options),
  };
}

/** NVIDIA NIM, OpenAI-compatible. */
export function nvidiaProvider(config: { apiKey: string; model?: string; fetch?: typeof fetch }): AiProvider {
  return openAiCompatibleProvider({
    name: "nvidia",
    apiKey: config.apiKey,
    baseUrl: "https://integrate.api.nvidia.com/v1",
    model: config.model || DEFAULT_TEXT_MODELS.blog.nvidia,
    fetch: config.fetch,
  });
}

type AnthropicResponse = {
  content?: Array<{ type?: string; text?: string }>;
  stop_reason?: string | null;
  model?: string;
  usage?: { input_tokens?: number; output_tokens?: number };
};

/** Text of an Anthropic Messages reply. Stops at the token cap, a refusal or a failed schema are classified failures, never a success. */
export function anthropicOutcome(data: unknown): AiOutcome {
  const reply = data as AnthropicResponse;
  if (reply.stop_reason === "max_tokens") return { ok: false, errorClass: "truncated", retryable: true };
  if (reply.stop_reason === "refusal") return { ok: false, errorClass: "refused", retryable: true };
  if (reply.stop_reason === "schema_enforcement_failed") return { ok: false, errorClass: "schema_enforcement_failed", retryable: true };
  const text = reply.content?.filter((block) => block.type === "text").map((block) => block.text ?? "").join("") ?? "";
  if (!text) return { ok: false, errorClass: "empty_response", retryable: true };
  const { input_tokens: inputTokens, output_tokens: outputTokens } = reply.usage ?? {};
  const usage = inputTokens !== undefined && outputTokens !== undefined ? { inputTokens, outputTokens } : undefined;
  return { ok: true, text, ...reported(usage, reply.model) };
}

/**
 * Gemini's schema dialect (OBJECT, uppercase types, propertyOrdering, nullable)
 * as standard JSON Schema, with every object closed. Claude's structured
 * output rejects keywords outside JSON Schema.
 */
export function toJsonSchema(node: Record<string, unknown>): Record<string, unknown> {
  const { propertyOrdering: _order, nullable, type, properties, items, ...rest } = node;
  const kind = typeof type === "string" ? type.toLowerCase() : undefined;
  const out: Record<string, unknown> = { ...rest };
  if (kind) out.type = nullable ? [kind, "null"] : kind;
  if (kind === "object") {
    out.properties = Object.fromEntries(Object.entries((properties ?? {}) as Record<string, Record<string, unknown>>).map(([key, child]) => [key, toJsonSchema(child)]));
    out.additionalProperties = false;
  }
  if (items && typeof items === "object") out.items = toJsonSchema(items as Record<string, unknown>);
  return out;
}

/** Errors the SDK raises: an HTTP status is classified like the REST adapter did; an abort is a timeout. */
function claudeFailure(error: unknown, signal: AbortSignal | undefined): AiOutcome {
  if (signal?.aborted) return { ok: false, errorClass: "timeout", retryable: true };
  if (error instanceof APIError && typeof error.status === "number") return httpOutcome(error.status);
  return { ok: false, errorClass: "transport", retryable: true };
}

/**
 * Claude through the official SDK. SDK retries are off: the chain retries.
 * Without an effort the request is the one this adapter always sent, pinned to
 * the same API version. With an effort (for models that accept it): thinking
 * headroom on max_tokens, output_config.effort, native JSON output for a
 * schema, and the refusal fallback on Opus and Sonnet.
 */
export function anthropicProvider(config: {
  apiKey: string;
  model: string;
  baseUrl?: string;
  effort?: Effort;
  fetchImpl?: typeof fetch;
  /** The entry's name for health, cooldowns and the request log: "anthropic", or "anthropic-2" for the second key. */
  name?: string;
}): AiProvider {
  const client = new Anthropic({
    apiKey: config.apiKey,
    // The SDK sends an apiKey as Authorization: Bearer; Anthropic's key header is x-api-key.
    defaultHeaders: { "x-api-key": config.apiKey, Authorization: null },
    baseURL: (config.baseUrl || "https://api.anthropic.com").replace(/(?<!\/)\/+$/, ""),
    fetch: config.fetchImpl,
    maxRetries: 0,
    // The chain's abort signal sets the real limit. This one is out of its way,
    // and setting it skips the SDK's guard against long non-streaming requests.
    timeout: 600_000,
  });

  const request = (prompt: ModelPrompt, options?: AiGenerateOptions) => {
    const effort = claudeEffortFor(config.model, options?.effort ?? config.effort);
    const schema = typeof options?.jsonMode === "object" ? options.jsonMode.schema : undefined;
    const native = Boolean(effort && schema);
    const instruction = options?.jsonMode && !native ? `\n\nReply with one JSON value only, no prose and no code fences.` : "";
    return {
      fallback: Boolean(effort && claudeRefusalFallback(config.model)),
      body: {
        model: config.model,
        max_tokens: (options?.maxTokens ?? 1800) + (effort ? CLAUDE_HEADROOM[effort] : 0),
        system: `${prompt.system}${instruction}`,
        messages: [
          {
            role: "user" as const,
            content: prompt.image
              ? [
                  { type: "image" as const, source: { type: "base64" as const, media_type: prompt.image.mimeType, data: prompt.image.base64 } },
                  { type: "text" as const, text: prompt.user },
                ]
              : prompt.user,
          },
        ],
        ...(effort ? { output_config: { effort, ...(native ? { format: { type: "json_schema" as const, schema: toJsonSchema(schema!) } } : {}) } } : {}),
      },
      // The version this adapter always sent; an effort request takes the SDK's current one.
      headers: effort ? undefined : { "anthropic-version": "2023-06-01" },
    };
  };

  return {
    name: config.name ?? "anthropic",
    model: config.model,
    effort: config.effort,
    async generate(prompt, options) {
      const { fallback, body, headers } = request(prompt, options);
      try {
        const reply = fallback
          ? await client.beta.messages.create({ ...body, ...CLAUDE_FALLBACK }, { signal: options?.signal, headers })
          : await client.messages.create(body, { signal: options?.signal, headers });
        return anthropicOutcome(reply);
      } catch (error) {
        return claudeFailure(error, options?.signal);
      }
    },
    async stream(prompt, options) {
      const { fallback, body, headers } = request(prompt, options);
      try {
        // After a refusal in the middle, the fallback model continues the text already sent, so every text block counts.
        const reply = fallback
          ? await client.beta.messages.stream({ ...body, ...CLAUDE_FALLBACK }, { signal: options.signal, headers }).on("text", options.onText).finalMessage()
          : await client.messages.stream(body, { signal: options.signal, headers }).on("text", options.onText).finalMessage();
        return anthropicOutcome(reply);
      } catch (error) {
        return claudeFailure(error, options.signal);
      }
    },
  };
}

const CLAUDE_FALLBACK = { fallbacks: "default" as const, betas: ["server-side-fallback-2026-07-01" as const] };

type GeminiResponse = {
  candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  modelVersion?: string;
};

/** Text of a Gemini/Vertex generateContent reply; a reply stopped at the token cap is "truncated", not a success. */
export function geminiOutcome(data: unknown): AiOutcome {
  const candidate = (data as GeminiResponse).candidates?.[0];
  const text = candidate?.content?.parts?.filter((part) => !part.thought).map((part) => part.text ?? "").join("") ?? "";
  if (candidate?.finishReason === "MAX_TOKENS") return { ok: false, errorClass: "truncated", retryable: true };
  if (!text) return { ok: false, errorClass: "empty_response", retryable: true };
  const meta = (data as GeminiResponse).usageMetadata;
  // Thinking tokens are billed as output.
  const usage = meta?.promptTokenCount !== undefined && meta.candidatesTokenCount !== undefined
    ? { inputTokens: meta.promptTokenCount, outputTokens: meta.candidatesTokenCount + (meta.thoughtsTokenCount ?? 0) }
    : undefined;
  return { ok: true, text, ...reported(usage, (data as GeminiResponse).modelVersion) };
}

const geminiParts = (prompt: ModelPrompt) => [
  ...(prompt.image ? [{ inlineData: { mimeType: prompt.image.mimeType, data: prompt.image.base64 } }] : []),
  { text: prompt.user },
];

/** The payload of each server-sent event. */
async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const events = buffer.split(/\r\n\r\n|\n\n|\r\r/);
      buffer = done ? "" : events.pop()!;
      for (const event of events) {
        const data = event
          .split(/\r\n|\n|\r/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("\n");
        if (data) yield data;
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** streamGenerateContent on Gemini or Vertex: each event is a partial generateContent reply. `modelUrl` ends with the model id. */
async function geminiStream(
  target: { fetchImpl: typeof fetch; modelUrl: string; auth: Record<string, string>; model: string; maxOutputTokens: number },
  prompt: ModelPrompt,
  options: StreamOptions
): Promise<AiOutcome> {
  const { maxOutputTokens } = target;
  try {
    const response = await target.fetchImpl(`${target.modelUrl}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "content-type": "application/json", ...target.auth },
      signal: options.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: prompt.system }] },
        contents: [{ role: "user", parts: geminiParts(prompt) }],
        generationConfig: { maxOutputTokens, thinkingConfig: thinkingConfigFor(target.model, maxOutputTokens), ...jsonConfig(options.jsonMode) },
      }),
    });
    if (!response.ok) return httpOutcome(response.status);

    let text = "";
    let finishReason: string | undefined;
    let usageMetadata: GeminiResponse["usageMetadata"];
    let modelVersion: string | undefined;
    for await (const data of sseData(response.body!)) {
      const chunk = JSON.parse(data) as GeminiResponse & { error?: { code?: number } };
      if (chunk.error) return chunk.error.code ? httpOutcome(chunk.error.code) : { ok: false, errorClass: "transport", retryable: true };
      const candidate = chunk.candidates?.[0];
      const piece = candidate?.content?.parts?.filter((part) => !part.thought).map((part) => part.text ?? "").join("") ?? "";
      text += piece;
      if (piece) options.onText(piece);
      finishReason = candidate?.finishReason?.replace("FINISH_REASON_", "") ?? finishReason;
      usageMetadata = chunk.usageMetadata ?? usageMetadata;
      modelVersion = chunk.modelVersion ?? modelVersion;
    }
    // The last event always carries a finish reason: without one the connection closed early.
    if (text && !finishReason) return { ok: false, errorClass: "transport", retryable: true };
    if (text && finishReason !== "STOP" && finishReason !== "MAX_TOKENS") return { ok: false, errorClass: "refused", retryable: true };
    return geminiOutcome({ candidates: [{ finishReason, content: { parts: [{ text }] } }], usageMetadata, modelVersion });
  } catch {
    return { ok: false, errorClass: options.signal?.aborted ? "timeout" : "transport", retryable: true };
  }
}

/** Gemini's own REST API (not OpenAI-compatible), called directly so no extra SDK is added for one provider. */
export function geminiProvider(config: { apiKey: string; model?: string; fetchImpl?: typeof fetch }): AiProvider {
  const model = config.model || DEFAULT_TEXT_MODELS.blog.gemini;
  const fetchImpl = config.fetchImpl ?? fetch;

  return {
    name: "gemini",
    model,
    async generate(prompt, options) {
      try {
        const maxOutputTokens = options?.maxTokens ?? 2400;
        const generationConfig: Record<string, unknown> = {
          maxOutputTokens,
          thinkingConfig: thinkingConfigFor(model, maxOutputTokens),
          ...jsonConfig(options?.jsonMode),
        };
        let response = await fetchImpl(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            // Header, not ?key=: query strings end up in proxy and access logs.
            headers: { "content-type": "application/json", "x-goog-api-key": config.apiKey },
            signal: options?.signal,
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: prompt.system }] },
              contents: [{ role: "user", parts: geminiParts(prompt) }],
              generationConfig,
            }),
          }
        );
        if (response.status === 503 && !options?.signal?.aborted) {
          // 503 is a temporary capacity spike on Google AI Studio; retry once after 500ms
          await new Promise((r) => setTimeout(r, 500));
          if (!options?.signal?.aborted) {
            response = await fetchImpl(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
              {
                method: "POST",
                headers: { "content-type": "application/json", "x-goog-api-key": config.apiKey },
                signal: options?.signal,
                body: JSON.stringify({
                  systemInstruction: { parts: [{ text: prompt.system }] },
                  contents: [{ role: "user", parts: geminiParts(prompt) }],
                  generationConfig,
                }),
              }
            );
          }
        }
        if (!response.ok) return httpOutcome(response.status);
        return geminiOutcome(await response.json());
      } catch {
        return { ok: false, errorClass: options?.signal?.aborted ? "timeout" : "transport", retryable: true };
      }
    },
    stream(prompt, options) {
      const modelUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}`;
      return geminiStream({ fetchImpl, modelUrl, auth: { "x-goog-api-key": config.apiKey }, model, maxOutputTokens: options.maxTokens ?? 2400 }, prompt, options);
    },
  };
}

/** Google Vertex AI's Gemini endpoint, authenticated with a service-account JWT
 * (lib/ai/vertex.ts) instead of an API key. Last resort in the chain: it is the
 * slowest to authenticate (a token exchange before every cold call) and the
 * most involved to configure correctly, so faster, simpler providers go first. */
export function vertexProvider(config: {
  clientEmail: string;
  privateKey: string;
  tokenUri: string;
  project: string;
  location?: string;
  model?: string;
  fetchImpl?: typeof fetch;
}): AiProvider {
  const model = config.model || DEFAULT_TEXT_MODELS.blog.vertex;
  // Gemini 3.x is served from the global endpoint only.
  const location = config.location ?? (/^gemini-[3-9]/.test(model) ? "global" : "us-central1");
  const host = location === "global" ? "aiplatform.googleapis.com" : `${location}-aiplatform.googleapis.com`;
  const fetchImpl = config.fetchImpl ?? fetch;

  return {
    name: "vertex",
    lastResort: true,
    model,
    async generate(prompt, options) {
      try {
        const accessToken = await getVertexAccessToken(
          { clientEmail: config.clientEmail, privateKey: config.privateKey, tokenUri: config.tokenUri },
          fetchImpl
        );
        const response = await fetchImpl(
          `https://${host}/v1/projects/${config.project}/locations/${location}/publishers/google/models/${model}:generateContent`,
          {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${accessToken}` },
            signal: options?.signal,
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: prompt.system }] },
              contents: [{ role: "user", parts: geminiParts(prompt) }],
              generationConfig: {
                maxOutputTokens: options?.maxTokens ?? 1800,
                thinkingConfig: thinkingConfigFor(model, options?.maxTokens ?? 1800),
                ...jsonConfig(options?.jsonMode),
              },
            }),
          }
        );
        if (!response.ok) return httpOutcome(response.status);
        return geminiOutcome(await response.json());
      } catch {
        return { ok: false, errorClass: "transport", retryable: true };
      }
    },
    async stream(prompt, options) {
      const credentials = { clientEmail: config.clientEmail, privateKey: config.privateKey, tokenUri: config.tokenUri };
      const accessToken = await getVertexAccessToken(credentials, fetchImpl); // A throw is a transport failure to the engine.
      const modelUrl = `https://${host}/v1/projects/${config.project}/locations/${location}/publishers/google/models/${model}`;
      return geminiStream({ fetchImpl, modelUrl, auth: { authorization: `Bearer ${accessToken}` }, model, maxOutputTokens: options.maxTokens ?? 1800 }, prompt, options);
    },
  };
}

// The chain for a purpose, built from the registry in ./adapters (kept
// exported here for apps already importing it from this path).
export { realProviders } from "./adapters";
