"use server";

import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/admin/audit";
import { authorizeAction } from "@/lib/actions/guard";
import type { ActionState } from "@/lib/actions/state";
import { done, fail, fieldErrorsFrom } from "@/lib/actions/state";
import { repos, withTx } from "@/lib/data";
import { log } from "@/lib/log";
import { dropMonitorFromSnapshot, dropProductFromSnapshot, runMonitorsLocked } from "@/lib/monitoring/deps";
import { canEnableMonitor } from "@/lib/monitoring/run";
import { assertHttpUrl, UnsafeTargetError } from "@/lib/monitoring/ssrf";
import { parseMonitorConfig } from "@/lib/monitoring/config";
import { MAX_ENABLED_MONITORS, MONITOR_KINDS, type MonitorKind } from "@/lib/monitoring/types";
import { ensureUniqueSlug, isValidSlug, slugify, SLUG_MAX_LENGTH } from "@sahan-sac/blog-kit/slug";

// Monitoring admin actions (lib/monitoring). Every action: authorizeAction first
// (notFound on failure, never a 403), then the mutation and its audit row in one
// transaction. Checks run through runMonitorsLocked, which takes the Redis lock.

// "layout" revalidation also refreshes every Product detail page below it.
const MONITORING_PATH = "/admin/monitoring";

const productSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  // Empty means "pick one for me" on create and "keep the current one" on edit.
  slug: z
    .string()
    .trim()
    .max(SLUG_MAX_LENGTH)
    .refine((value) => value === "" || isValidSlug(value), "Slug must be lowercase letters, numbers and hyphens only")
    .default(""),
  workId: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((value) => value || null),
  notes: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .transform((value) => value || null),
});

const monitorSchema = z.object({
  productId: z.string().trim().min(1).max(64),
  kind: z.enum(MONITOR_KINDS),
  name: z.string().trim().min(1, "Name is required").max(100),
  enabled: z.boolean(),
});

const text = (formData: FormData, key: string): string => String(formData.get(key) ?? "").trim();
const optionalNumber = (formData: FormData, key: string): number | undefined => {
  const value = text(formData, key);
  return value === "" ? undefined : Number(value);
};

/** Builds the per-kind config from the form fields that kind shows. Secrets are never in the form. */
function configFromForm(kind: MonitorKind, formData: FormData): unknown {
  switch (kind) {
    case "HTTP":
      return { url: text(formData, "url"), expectedStatus: optionalNumber(formData, "expectedStatus"), keyword: text(formData, "keyword") || undefined };
    case "TCP":
      return { host: text(formData, "host"), port: optionalNumber(formData, "port") };
    case "DNS":
      return { name: text(formData, "dnsName"), type: text(formData, "dnsType"), expected: text(formData, "expected") || undefined };
    case "VERCEL":
      return { projectId: text(formData, "projectId"), teamId: text(formData, "teamId") || undefined };
    case "GITHUB_ACTIONS":
      return { repo: text(formData, "repo"), workflow: text(formData, "workflow"), branch: text(formData, "branch") || undefined };
  }
}

const ENABLED_CAP_MESSAGE = `At most ${MAX_ENABLED_MONITORS} Monitors can be enabled at once. Disable one first.`;

const isUniqueViolation = (error: unknown) => (error as { code?: string } | null)?.code === "P2002";
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function createProductAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("monitoring:write");
  if (!auth.ok) notFound();

  const parsed = productSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return fail("Some fields need attention.", fieldErrorsFrom(parsed.error.issues));

  const generated = parsed.data.slug === "";
  const base = slugify(parsed.data.name) || "product";
  // ensureUniqueSlug shortens a long base to fit its "-2" suffix, so look up by a prefix short enough to find those too.
  const lookup = base.slice(0, SLUG_MAX_LENGTH - 4);
  try {
    // A generated slug can lose a race with another create: pick again, a few times at most.
    for (let attempt = 0; ; attempt++) {
      const slug = generated ? ensureUniqueSlug(base, new Set(await repos.monitors.productSlugsStartingWith(lookup))) : parsed.data.slug;
      try {
        await withTx(async (tx) => {
          const created = await tx.monitors.createProduct({ ...parsed.data, slug });
          await audit({ action: "monitoring.product.created", actor: auth.user, entityType: "Product", entityId: created.id, before: null, after: created, ip: null, userAgent: null }, tx);
        });
        break;
      } catch (error) {
        if (!generated || !isUniqueViolation(error) || attempt >= 2) throw error;
      }
    }
    revalidatePath(MONITORING_PATH, "layout");
    return done("Product created.");
  } catch (error) {
    if (isUniqueViolation(error)) return fail("Some fields need attention.", { slug: "A product with this slug already exists." });
    log.error("create product failed", { error: message(error) });
    return fail("Something went wrong. Please try again.");
  }
}

export async function updateProductAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("monitoring:write");
  if (!auth.ok) notFound();

  const id = text(formData, "id");
  const parsed = productSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!id) return fail("Product ID is required.");
  if (!parsed.success) return fail("Some fields need attention.", fieldErrorsFrom(parsed.error.issues));

  try {
    const before = await repos.monitors.findProduct(id);
    if (!before) return fail("Product not found.");
    await withTx(async (tx) => {
      // A blank slug is left out, so the stored one stays whatever it is now.
      const { slug, ...rest } = parsed.data;
      const after = await tx.monitors.updateProduct(id, slug ? { ...rest, slug } : rest);
      await audit({ action: "monitoring.product.updated", actor: auth.user, entityType: "Product", entityId: id, before, after, ip: null, userAgent: null }, tx);
    });
    revalidatePath(MONITORING_PATH, "layout");
    return done("Product saved.");
  } catch (error) {
    if (isUniqueViolation(error)) return fail("Some fields need attention.", { slug: "A product with this slug already exists." });
    log.error("update product failed", { error: message(error) });
    return fail("Something went wrong. Please try again.");
  }
}

export async function deleteProductAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("monitoring:write");
  if (!auth.ok) notFound();

  const id = text(formData, "id");
  if (!id) return fail("Product ID is required.");

  try {
    const before = await repos.monitors.findProduct(id);
    if (!before) return fail("Product not found.");
    // Deleting a Product cascades to its Monitors, their Checks and Incidents (schema onDelete: Cascade).
    await withTx(async (tx) => {
      await tx.monitors.deleteProduct(id);
      await audit({ action: "monitoring.product.deleted", actor: auth.user, entityType: "Product", entityId: id, before, after: null, ip: null, userAgent: null }, tx);
    });
    await dropProductFromSnapshot(before.slug);
    revalidatePath(MONITORING_PATH, "layout");
    return done("Product deleted.");
  } catch (error) {
    log.error("delete product failed", { error: message(error) });
    return fail("Something went wrong. Please try again.");
  }
}

function monitorFields(formData: FormData) {
  const payload = Object.fromEntries(formData.entries());
  const base = monitorSchema.safeParse({ ...payload, enabled: formData.get("enabled") === "on" });
  return base;
}

/** The config must pass the per-kind schema, and an HTTP URL must be http(s) with no credentials. */
function checkedConfig(kind: MonitorKind, formData: FormData): { ok: true; config: unknown } | { ok: false; error: string } {
  const raw = configFromForm(kind, formData);
  const parsed = parseMonitorConfig(kind, raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  if (kind === "HTTP") {
    try {
      assertHttpUrl((raw as { url: string }).url);
    } catch (error) {
      if (error instanceof UnsafeTargetError) return { ok: false, error: error.message };
      throw error;
    }
  }
  return { ok: true, config: raw };
}

export async function createMonitorAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("monitoring:write");
  if (!auth.ok) notFound();

  const parsed = monitorFields(formData);
  if (!parsed.success) return fail("Some fields need attention.", fieldErrorsFrom(parsed.error.issues));
  const config = checkedConfig(parsed.data.kind, formData);
  if (!config.ok) return fail("Some fields need attention.", { config: config.error });

  try {
    // Count and create in one serializable transaction, so two creates at once cannot pass the cap.
    const saved = await withTx(
      async (tx) => {
        const enabledCount = await tx.monitors.countEnabled();
        if (!canEnableMonitor({ enabledCount, wasEnabled: false, willBeEnabled: parsed.data.enabled })) return null;
        const created = await tx.monitors.createMonitor({
          productId: parsed.data.productId,
          kind: parsed.data.kind,
          name: parsed.data.name,
          enabled: parsed.data.enabled,
          config: config.config,
        });
        await audit({ action: "monitoring.monitor.created", actor: auth.user, entityType: "Monitor", entityId: created.id, before: null, after: { ...created, config: undefined }, ip: null, userAgent: null }, tx);
        return created.id;
      },
      { isolationLevel: "Serializable" }
    );
    if (!saved) return fail(ENABLED_CAP_MESSAGE);
    // First Check now, so a new Monitor shows a status without a manual run.
    // It is saved either way: a failing first Check never fails the create.
    let checked = false;
    if (parsed.data.enabled) {
      try {
        const result = await runMonitorsLocked({ monitorId: saved }, auth.user);
        checked = !("skipped" in result) && result.checked > 0;
      } catch (error) {
        log.warn("first check of a new monitor failed", { error: message(error) });
      }
    }
    revalidatePath(MONITORING_PATH, "layout");
    if (!parsed.data.enabled) return done("Monitor created. It is disabled, so it is not checked.");
    return done(checked ? "Monitor created and checked." : "Monitor created. Its first Check runs within 30 minutes.");
  } catch (error) {
    log.error("create monitor failed", { error: message(error) });
    return fail("Something went wrong. Please try again.");
  }
}

/** The kind stays fixed after creation: a Monitor's history only means something for one kind. */
export async function updateMonitorAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("monitoring:write");
  if (!auth.ok) notFound();

  const id = text(formData, "id");
  if (!id) return fail("Monitor ID is required.");
  const before = await repos.monitors.findMonitor(id);
  if (!before) return fail("Monitor not found.");

  const parsed = monitorFields(formData);
  if (!parsed.success) return fail("Some fields need attention.", fieldErrorsFrom(parsed.error.issues));
  const config = checkedConfig(before.kind, formData);
  if (!config.ok) return fail("Some fields need attention.", { config: config.error });

  try {
    const saved = await withTx(
      async (tx) => {
        // Read inside the transaction: whether it is enabled now decides if it needs a free slot.
        const wasEnabled = (await tx.monitors.findMonitor(id))?.enabled ?? false;
        const enabledCount = await tx.monitors.countEnabled();
        if (!canEnableMonitor({ enabledCount, wasEnabled, willBeEnabled: parsed.data.enabled })) return false;
        const after = await tx.monitors.updateMonitor(id, { name: parsed.data.name, enabled: parsed.data.enabled, config: config.config });
        await audit({ action: "monitoring.monitor.updated", actor: auth.user, entityType: "Monitor", entityId: id, before: { ...before, config: undefined }, after: { ...after, config: undefined }, ip: null, userAgent: null }, tx);
        return true;
      },
      { isolationLevel: "Serializable" }
    );
    if (!saved) return fail(ENABLED_CAP_MESSAGE);
    // The next full pass puts it back as it is now.
    await dropMonitorFromSnapshot(id);
    revalidatePath(MONITORING_PATH, "layout");
    return done("Monitor saved.");
  } catch (error) {
    log.error("update monitor failed", { error: message(error) });
    return fail("Something went wrong. Please try again.");
  }
}

export async function deleteMonitorAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("monitoring:write");
  if (!auth.ok) notFound();

  const id = text(formData, "id");
  if (!id) return fail("Monitor ID is required.");

  try {
    const before = await repos.monitors.findMonitor(id);
    if (!before) return fail("Monitor not found.");
    await withTx(async (tx) => {
      await tx.monitors.deleteMonitor(id);
      await audit({ action: "monitoring.monitor.deleted", actor: auth.user, entityType: "Monitor", entityId: id, before: { ...before, config: undefined }, after: null, ip: null, userAgent: null }, tx);
    });
    await dropMonitorFromSnapshot(id);
    revalidatePath(MONITORING_PATH, "layout");
    return done("Monitor deleted.");
  } catch (error) {
    log.error("delete monitor failed", { error: message(error) });
    return fail("Something went wrong. Please try again.");
  }
}

/** "Check now" for one Monitor, or "Run all" when no id is given. */
export async function runChecksAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("monitoring:write");
  if (!auth.ok) notFound();

  const id = text(formData, "monitorId");
  const productId = text(formData, "productId");
  try {
    const result = await runMonitorsLocked(id ? { monitorId: id } : productId ? { productId } : {}, auth.user);
    revalidatePath(MONITORING_PATH, "layout");
    if ("skipped" in result) return fail("A check run is already in progress. Try again in a minute.");
    if (result.checked === 0) return fail(id ? "This Monitor is disabled, so it was not checked." : productId ? "This Product has no enabled Monitors." : "No enabled Monitors to check.");
    const alerts = result.down + result.recovered > 0 ? ` ${result.down} went down, ${result.recovered} recovered.` : "";
    return done(`Checked ${result.checked} ${result.checked === 1 ? "Monitor" : "Monitors"}.${alerts}`);
  } catch (error) {
    log.error("run checks failed", { error: message(error) });
    return fail("The check run failed. Please try again.");
  }
}
