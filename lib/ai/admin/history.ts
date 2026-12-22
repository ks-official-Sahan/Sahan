import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { aiConfigSchema, providerOn, type AiConfig } from "@sahan-sac/ai-core/config";

import { exceedsProvider } from "./limits";

// History, compare and restore (ticket #145). Pure: no database, no Next.js. Restoring a version
// rewrites the configuration only as far as the actor may save it. The split is computed here from
// the stored snapshot and the stored current configuration, never from client-sent config.
// A key nobody listed is developer-only (fail closed), so a config field added later stays with developers.

/** Answers whether the actor holds a permission. The caller passes the real permission check. */
export type Can = (permission: string) => boolean;

type Obj = Record<string, unknown>;
const isObject = (value: unknown): value is Obj => typeof value === "object" && value !== null && !Array.isArray(value);
const keysOf = (...values: unknown[]) => [...new Set(values.flatMap((value) => (isObject(value) ? Object.keys(value) : [])))];

/** Super admins (manageAi) restore a provider's switch; everything else on a provider is developer-only. */
const SUPER_PROVIDER_FIELDS: ReadonlySet<string> = new Set(["enabled"]);

/** Chatbot needs manageChatbotTraining and one of the two permissions its switch action checks (ai-switches.ts). */
const chatbotAllowed = (can: Can) => can("manageChatbotTraining") && (can("manageSettings") || can("manageChatbot"));

function mergeProviders(current: unknown, snapshot: unknown, can: Can): Obj | undefined {
  const out: Obj = {};
  for (const id of keysOf(current, snapshot)) {
    const now = isObject(current) && isObject(current[id]) ? current[id] : {};
    const then = isObject(snapshot) && isObject(snapshot[id]) ? snapshot[id] : {};
    const part: Obj = {};
    for (const field of keysOf(now, then)) {
      const fromSnapshot = SUPER_PROVIDER_FIELDS.has(field) ? can("manageAi") : can("manageAiProviders");
      const value = fromSnapshot ? then[field] : now[field];
      if (value !== undefined) part[field] = value;
    }
    if (Object.keys(part).length > 0) out[id] = part;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Model limits are manageAi; provider limits, strict limits and anything unknown are developer-only (limits.ts). */
function mergeLimits(current: unknown, snapshot: unknown, can: Can): Obj | undefined {
  const out: Obj = {};
  for (const part of keysOf(current, snapshot)) {
    const allowed = part === "models" ? can("manageAi") : can("manageAiProviders");
    const value = allowed ? (isObject(snapshot) ? snapshot[part] : undefined) : isObject(current) ? current[part] : undefined;
    if (value !== undefined) out[part] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The blog switch is manageAi; the chatbot switch needs its own permissions; anything unknown is developer-only. */
function mergeSwitches(current: unknown, snapshot: unknown, can: Can): Obj | undefined {
  const out: Obj = {};
  for (const part of keysOf(current, snapshot)) {
    const allowed = part === "blog" ? can("manageAi") : part === "chatbot" ? chatbotAllowed(can) : can("manageAiProviders");
    const value = allowed ? (isObject(snapshot) ? snapshot[part] : undefined) : isObject(current) ? current[part] : undefined;
    if (value !== undefined) out[part] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * The configuration after restoring `snapshot` over `current`, as far as `can` allows. Chains are manageAi;
 * prices and every unlisted top-level key are developer-only. The result is not validated here: the core does.
 */
export function mergeRestore(current: AiConfig, snapshot: AiConfig, can: Can): AiConfig {
  const out: Obj = {};
  for (const key of keysOf(current, snapshot)) {
    const now = (current as Obj)[key];
    const then = (snapshot as Obj)[key];
    let value: unknown;
    if (key === "providers") value = mergeProviders(now, then, can);
    else if (key === "limits") value = mergeLimits(now, then, can);
    else if (key === "switches") value = mergeSwitches(now, then, can);
    else if (key === "chains") value = can("manageAi") ? then : now;
    else value = can("manageAiProviders") ? then : now;
    if (value !== undefined) out[key] = value;
  }
  return out as AiConfig;
}

/** The configuration with its chain parts removed (Main and each purpose's choice). Other chain keys stay. */
export function restoreDefaults(current: AiConfig): AiConfig {
  const { main: _main, purposes: _purposes, ...rest } = current.chains ?? {};
  const out: Obj = { ...current };
  if (Object.keys(rest).length === 0) delete out.chains;
  else out.chains = rest;
  return out as AiConfig;
}

// ---- Differences (compare and the restore preview) ----

export interface DiffRow {
  area: string;
  label: string;
  before: string;
  after: string;
  /** The stored setting this row is about (dotted), for the audit row and for "kept" checks. Never a value. */
  path: string;
}

/** The chain facts a diff needs to say which entries will be skipped (chain.ts ChainFacts). */
export interface DiffFacts {
  providers: { id: string; label: string; missing: readonly string[]; models: { id: string; label: string; known: boolean }[] }[];
}

type Leaf = { path: string[]; value: unknown };

/** Every setting as a leaf: objects are walked, arrays (chain lists, unknown values) are one leaf. */
function leaves(value: unknown, path: string[] = [], out = new Map<string, Leaf>()): Map<string, Leaf> {
  if (isObject(value)) {
    for (const key of Object.keys(value)) leaves(value[key], [...path, key], out);
  } else if (value !== undefined) {
    out.set(path.join("."), { path, value });
  }
  return out;
}

/** The dotted paths whose stored value differs, sorted. Names only: a value never goes into an audit row this way. */
export function changedPaths(before: AiConfig, after: AiConfig): string[] {
  const a = leaves(before);
  const b = leaves(after);
  const keys = new Set([...a.keys(), ...b.keys()]);
  return [...keys].filter((key) => JSON.stringify(a.get(key)?.value ?? null) !== JSON.stringify(b.get(key)?.value ?? null)).sort();
}

/** A model limit never sits above its provider's for the same period and metric (limits.ts exceedsProvider). */
export function modelAboveProvider(limits: AiConfig["limits"]): boolean {
  const providers = limits?.providers ?? {};
  return Object.entries(limits?.models ?? {}).some(([providerId, models]) => Object.values(models).some((model) => exceedsProvider(model, providers[providerId])));
}

const PERIOD_WORDS: Record<string, string> = { daily: "daily", monthly: "monthly" };
const ON_OFF = (on: boolean) => (on ? "On" : "Off");

function providerName(id: string, facts?: DiffFacts): string {
  return facts?.providers.find((provider) => provider.id === id)?.label ?? BUILTIN_ADAPTERS.find((adapter) => adapter.id === id)?.label ?? id;
}

function modelName(providerId: string, model: string, facts?: DiffFacts): string {
  return facts?.providers.find((provider) => provider.id === providerId)?.models.find((each) => each.id === model)?.label ?? model;
}

function formatMetric(metric: string, value: unknown): string {
  if (value === undefined || value === null) return "No limit";
  if (typeof value !== "number") return String(value);
  return metric === "cost" ? `US$${(value / 1_000_000).toFixed(2)}` : String(value);
}

/** The chain list in words; with facts, each entry that will be skipped says why (a plain sentence, not a path). */
export function chainText(items: readonly { provider: string; model: string; effort?: string }[] | null | undefined, facts?: DiffFacts): string {
  if (!items) return "Default chain";
  return items
    .map((item) => {
      const provider = facts?.providers.find((each) => each.id === item.provider);
      const model = provider?.models.find((each) => each.id === item.model);
      const text = `${providerName(item.provider, facts)} ${modelName(item.provider, item.model, facts)}${item.effort ? ` (effort ${item.effort})` : ""}`;
      if (facts && (!provider || provider.missing.length > 0)) return `${text} (not configured, will be skipped)`;
      if (facts && (!model || !model.known)) return `${text} (model not offered now, will be skipped)`;
      return text;
    })
    .join("; ");
}

/** A chain purpose's choice in words: Follow Main, Default, or Custom with its list. */
function purposeText(choice: { follow: string; custom?: readonly { provider: string; model: string; effort?: string }[] } | undefined, facts?: DiffFacts): string {
  if (!choice || choice.follow === "main") return "Follow Main";
  if (choice.follow === "default") return "Default";
  return `Custom: ${chainText(choice.custom, facts)}`;
}

function describe(leaf: Leaf, other: Leaf | undefined, config: AiConfig, facts?: DiffFacts): Omit<DiffRow, "before" | "after"> | null {
  const [top, id, second, third, fourth, fifth] = leaf.path;
  if (top === "providers" && id) {
    if (second === "enabled") return { area: "Provider switches", label: providerName(id, facts), path: leaf.path.join(".") };
    if (second === "paidUse") return { area: "Paid use", label: providerName(id, facts), path: leaf.path.join(".") };
    if (second === "promptTraining") return { area: "Prompt training", label: providerName(id, facts), path: leaf.path.join(".") };
    return { area: "Provider settings", label: `${providerName(id, facts)}, ${leaf.path.slice(2).join(" ")}`, path: leaf.path.join(".") };
  }
  if (top === "switches" && id) return { area: "Switches", label: id === "blog" ? "Blog AI" : id === "chatbot" ? "Chatbot" : id, path: leaf.path.join(".") };
  if (top === "limits" && id === "providers" && second) {
    return { area: "Usage limits", label: `${providerName(second, facts)}, ${PERIOD_WORDS[third!] ?? third}, ${fourth}`, path: leaf.path.join(".") };
  }
  if (top === "limits" && id === "models" && second) {
    return { area: "Usage limits", label: `${providerName(second, facts)}, ${modelName(second, third!, facts)}, ${PERIOD_WORDS[fourth!] ?? fourth}, ${fifth}`, path: leaf.path.join(".") };
  }
  if (top === "limits" && id === "strict" && second) {
    return { area: "Strict limits", label: `${providerName(second, facts)}, ${third}, ${fourth}`, path: leaf.path.join(".") };
  }
  if (top === "prices" && id && second) {
    return { area: "Prices", label: `${providerName(id, facts)}, ${modelName(id, second, facts)}, ${third} (USD per million)`, path: leaf.path.join(".") };
  }
  void other;
  void config;
  return { area: "Other settings", label: leaf.path.join(" "), path: leaf.path.join(".") };
}

function valueText(leaf: Leaf | undefined, rowPath: string[]): string {
  if (!leaf) return "Not set";
  const [top, , second, , fourth] = leaf.path;
  if (top === "providers" && second === "enabled") return ON_OFF(leaf.value === true);
  if (top === "providers" && second === "paidUse") return leaf.value === true ? "Allowed" : leaf.value === false ? "Not allowed" : "Follow the environment";
  if (top === "providers" && second === "promptTraining") return leaf.value === true ? "Allowed" : leaf.value === false ? "Not allowed" : "Not decided";
  if (top === "switches") return ON_OFF(leaf.value === true);
  if (top === "limits") return formatMetric(String(rowPath[rowPath.length - 1] ?? fourth), leaf.value);
  if (Array.isArray(leaf.value)) return JSON.stringify(leaf.value);
  return typeof leaf.value === "object" ? JSON.stringify(leaf.value) : String(leaf.value);
}

/**
 * The plain differences between two configurations, by area. The main chain, the blog and chat choices
 * are written in words (with the skipped entries when `facts` is given); other settings are one row each.
 */
export function diffRows(before: AiConfig, after: AiConfig, facts?: DiffFacts): DiffRow[] {
  const rows: DiffRow[] = [];
  if (chainText(before.chains?.main, facts) !== chainText(after.chains?.main, facts)) {
    rows.push({ area: "Main chain", label: "Main chain", before: chainText(before.chains?.main, facts), after: chainText(after.chains?.main, facts), path: "chains.main" });
  }
  for (const purpose of ["blog", "chat"] as const) {
    const was = purposeText(before.chains?.purposes?.[purpose], facts);
    const now = purposeText(after.chains?.purposes?.[purpose], facts);
    if (was !== now) {
      const area = purpose === "blog" ? "Blog chain" : "Chat chain";
      rows.push({ area, label: "Which chain", before: was, after: now, path: `chains.purposes.${purpose}` });
    }
  }
  // Provider switches compare the effective value: an absent switch is on, Voyage's is off.
  const providerIds = new Set([...Object.keys(before.providers ?? {}), ...Object.keys(after.providers ?? {})]);
  for (const id of [...providerIds].sort()) {
    const was = providerOn(before, id);
    const now = providerOn(after, id);
    if (was !== now) rows.push({ area: "Provider switches", label: providerName(id, facts), before: ON_OFF(was), after: ON_OFF(now), path: `providers.${id}.enabled` });
  }
  const a = leaves(before);
  const b = leaves(after);
  for (const key of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const left = a.get(key);
    const right = b.get(key);
    if (key.startsWith("chains.") || (left && right && JSON.stringify(left.value) === JSON.stringify(right.value))) continue;
    const top = (left ?? right)!.path[0];
    if (top === "providers" && (left ?? right)!.path[2] === "enabled") continue;
    const described = describe((right ?? left)!, left, after, facts);
    if (!described) continue;
    const pathInfo = (left ?? right)!.path;
    rows.push({ ...described, before: valueText(left, pathInfo), after: valueText(right, pathInfo) });
  }
  return rows;
}

// ---- Restore (save core; the action passes the real deps, tests pass fakes) ----

export type RestoreTarget = { kind: "version"; version: number } | { kind: "defaults" };
/** What the person must type, the same text on the page and on the server. */
export const restoreTypedText = (target: RestoreTarget): string => (target.kind === "defaults" ? "restore defaults" : `restore version ${target.version}`);

export interface RestoreActor {
  id: string;
  email: string;
  /** Goes on the audit row, so audit() does not look it up on a second connection inside the transaction. */
  role: string;
  sid: string;
}

export interface RestoreInput {
  actor: RestoreActor;
  target: RestoreTarget;
  /** The version the page was showing (0 when nothing is saved). */
  expectedVersion: number;
  typed: string;
  /** The paid models that would start running, as the page reviewed them (`provider model` names). */
  confirmed?: readonly string[];
  /** The actor's permissions, from the real check. */
  can: Can;
}

export interface RestoreRow {
  version: number;
  config: AiConfig;
  reason: "restore" | "defaults";
  summary: string;
  actor: RestoreActor;
  event: { action: string; actor: { id: string; email: string; role: string }; entityType: string; entityId: string; meta: { version: number; paths: string[]; from?: number } };
}

export interface RestoreStored {
  version: number;
  config: unknown;
}

export interface RestoreDeps {
  requireStepUp: (actor: { id: string; sid: string }) => Promise<{ ok: true } | { ok: false; error: "step_up_needed" | "session_ended" }>;
  read: () => Promise<RestoreStored | null>;
  readVersion: (version: number) => Promise<RestoreStored | null>;
  /** Inserts the version and its audit row in one transaction. `taken` when another save took the version first. */
  save: (row: RestoreRow) => Promise<{ ok: true } | { ok: false; error: "taken" }>;
  /** The resolver's entries for a purpose under a configuration (adapters.ts resolvedProviders). */
  resolve: (config: AiConfig, purpose: "blog" | "chat") => Promise<{ name: string; group: string; model: string | null; paid?: boolean }[]>;
}

export type RestoreError =
  | "step_up_needed"
  | "session_ended"
  | "typed_mismatch"
  | "stale"
  | "not_found"
  | "unreadable"
  | "unreadable_version"
  | "above_provider"
  | "confirmation_required";

export type RestoreResult = { ok: true; changed: boolean; version: number } | { ok: false; error: Exclude<RestoreError, "confirmation_required">; starting?: undefined } | { ok: false; error: "confirmation_required"; starting: string[] };

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, index) => value === b[index]);

/**
 * Restores a version (or the defaults) as a new version. Order: the MFA window, the typed text, the version
 * the page showed, the readable current and snapshot configurations, the model-limit rule, the paid
 * confirmation, then one transaction. Nothing is written before every check passes.
 */
export async function restoreAiConfig(input: RestoreInput, deps: RestoreDeps): Promise<RestoreResult> {
  const check = await deps.requireStepUp(input.actor);
  if (!check.ok) return { ok: false, error: check.error };
  if (input.typed.trim() !== restoreTypedText(input.target)) return { ok: false, error: "typed_mismatch" };

  const stored = await deps.read();
  const currentVersion = stored?.version ?? 0;
  if (currentVersion !== input.expectedVersion) return { ok: false, error: "stale" };
  const current = aiConfigSchema.safeParse(stored?.config ?? {});
  if (!current.success) return { ok: false, error: "unreadable" };

  let next: unknown;
  if (input.target.kind === "defaults") {
    next = restoreDefaults(current.data);
  } else {
    const found = await deps.readVersion(input.target.version);
    if (!found) return { ok: false, error: "not_found" };
    const snapshot = aiConfigSchema.safeParse(found.config);
    if (!snapshot.success) return { ok: false, error: "unreadable_version" };
    next = mergeRestore(current.data, snapshot.data, input.can);
  }
  const parsed = aiConfigSchema.safeParse(next);
  if (!parsed.success) return { ok: false, error: "unreadable_version" };
  if (modelAboveProvider(parsed.data.limits)) return { ok: false, error: "above_provider" };
  const config = parsed.data;

  const paths = changedPaths(current.data, config);
  if (paths.length === 0) return { ok: true, changed: false, version: currentVersion };

  const starting = await paidStartingFor(current.data, config, deps.resolve);
  if (!sameList([...(input.confirmed ?? [])].sort(), starting)) return { ok: false, error: "confirmation_required", starting };

  const version = currentVersion + 1;
  const from = input.target.kind === "version" ? input.target.version : null;
  const defaults = from === null;
  const outcome = await deps.save({
    version,
    config,
    reason: defaults ? "defaults" : "restore",
    summary: defaults ? `Restored defaults: ${paths.join(", ")}` : `Restored version ${from}: ${paths.join(", ")}`,
    actor: input.actor,
    event: {
      action: defaults ? "ai.config.defaults" : "ai.config.restored",
      actor: { id: input.actor.id, email: input.actor.email, role: input.actor.role },
      entityType: "AiConfigVersion",
      entityId: String(version),
      meta: defaults ? { version, paths } : { version, paths, from },
    },
  });
  if (!outcome.ok) return { ok: false, error: "stale" };
  return { ok: true, changed: true, version };
}

/** The paid entries that would start running under `next` (chain save rule: a restore is held to the same rule). */
async function paidStartingFor(current: AiConfig, next: AiConfig, resolve: RestoreDeps["resolve"]): Promise<string[]> {
  const names = new Set<string>();
  for (const purpose of ["blog", "chat"] as const) {
    const running = await resolve(current, purpose);
    const after = await resolve(next, purpose);
    const now = new Set(running.map((entry) => `${entry.group}/${entry.model ?? ""}`));
    for (const entry of after) if (entry.paid && !now.has(`${entry.group}/${entry.model ?? ""}`)) names.add(entry.name);
  }
  return [...names].sort();
}

// ---- Preview (the page): the difference from the current configuration to the result ----

export interface RestorePreview {
  /** Current to result, for the settings this actor may restore. */
  rows: DiffRow[];
  /** Areas that differ in the snapshot but stay at their current value for this actor (names only). */
  kept: string[];
  /** The refusal the core would give for the result, if any. */
  blocked: "above_provider" | null;
}

export function restorePreview(current: AiConfig, snapshot: AiConfig | null, can: Can, facts?: DiffFacts): RestorePreview {
  const next = snapshot === null ? restoreDefaults(current) : mergeRestore(current, snapshot, can);
  const rows = diffRows(current, next, facts);
  const full = snapshot === null ? next : mergeRestore(current, snapshot, () => true);
  const shown = new Set(rows.map((row) => row.path));
  const kept = [...new Set(diffRows(current, full, facts).filter((row) => !shown.has(row.path)).map((row) => row.area))].sort();
  return { rows, kept, blocked: modelAboveProvider(next.limits) ? "above_provider" : null };
}

// ---- The list (the page) ----

export interface HistoryRowInput {
  version: number;
  createdAt: Date;
  reason: string;
  summary: string | null;
  authorId: string | null;
  authorEmail: string | null;
  authorRole: string | null;
}

export interface HistoryItem {
  version: number;
  at: Date;
  reason: string;
  summary: string;
  who: { name: string | null; email: string | null; role: string | null };
}

const ROLE_LABEL: Record<string, string> = { DEVELOPER: "Developer", SUPER_ADMIN: "Super admin" };
/** The role a masked developer is shown as (lib/auth/mask.ts MASK_ROLE). */
const MASKED_AS = "SUPER_ADMIN";

/**
 * The rows the page shows. `present` is the masking helper for this viewer (lib/auth/mask.ts present): a masked
 * developer comes back under the super admin role, and then no name, email or id of that person is included.
 */
export function historyItems(rows: readonly HistoryRowInput[], names: ReadonlyMap<string, { name: string | null; email: string | null }>, present: (person: { id: string; role: string }) => { id: string; role: string }): HistoryItem[] {
  return rows.map((row) => {
    const role = row.authorRole ?? "";
    const shown = present({ id: row.authorId ?? "", role });
    const summary = row.summary ?? (row.reason === "restore" ? "Restored an earlier version" : row.reason === "defaults" ? "Restored defaults" : "Saved");
    if (shown.role !== role) {
      return { version: row.version, at: row.createdAt, reason: row.reason, summary, who: { name: ROLE_LABEL[MASKED_AS] ?? MASKED_AS, email: null, role: ROLE_LABEL[MASKED_AS] ?? MASKED_AS } };
    }
    const ref = row.authorId ? names.get(row.authorId) : undefined;
    return {
      version: row.version,
      at: row.createdAt,
      reason: row.reason,
      summary,
      who: { name: ref?.name ?? null, email: ref?.email ?? row.authorEmail, role: role ? (ROLE_LABEL[role] ?? role) : null },
    };
  });
}

/** A version number from the URL: a whole number from 1 to 999,999,999, read strictly (no "03", no "1e3"). */
export function parseVersionParam(value: string | string[] | undefined): number | null {
  if (typeof value !== "string" || !/^[1-9]\d{0,8}$/.test(value)) return null;
  return Number(value);
}
