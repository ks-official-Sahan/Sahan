"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction, type Authorized } from "@/lib/actions/guard";
import { done, fail, type ActionState } from "@/lib/actions/state";
import { AI_TOPICS } from "@/lib/admin/active";
import { audit } from "@/lib/admin/audit";
import { blogAvailable } from "@/lib/ai/availability";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { hasPermission } from "@/lib/auth/dal";
import { startTopic } from "@/lib/blog/topics/core";
import { topicIdSchema, topicInputSchema, TOPICS_MAX } from "@/lib/blog/topics/schema";
import { repos, withTx } from "@/lib/data";
import type { TopicInput } from "@/lib/data/blog-topics";
import { log } from "@/lib/log";

// The Topic queue. Every action needs generateAI and editBlog. Writing itself
// runs step by step through POST /api/admin/ai/topics/step.

const GONE = "This topic is no longer in the queue. Reload the page.";
const FAILED = "Something went wrong. Please try again.";

async function authorizeTopics(): Promise<Authorized> {
  const auth = await authorizeAction("generateAI");
  if (!auth.ok) return auth;
  return hasPermission(auth.user, "editBlog") ? auth : { ok: false, error: "You do not have permission to do that." };
}

const auditOf = ({ title, length, tone, sources }: TopicInput) => ({ title, length, tone, sources: sources.map(({ kind, id }) => `${kind}:${id}`) });

function parseInput(formData: FormData): { ok: true; input: TopicInput } | { ok: false; state: ActionState } {
  const text = (name: string) => String(formData.get(name) ?? "");
  const parsed = topicInputSchema.safeParse({ title: text("title"), notes: text("notes"), length: text("length"), tone: text("tone"), sources: text("sources") });
  if (parsed.success) return { ok: true, input: parsed.data };
  const errors: Record<string, string[] | undefined> = z.flattenError(parsed.error).fieldErrors;
  if (errors.sources) return { ok: false, state: fail("Only public Post sources can be used in the queue, at most 10.") };
  const fieldErrors = Object.fromEntries(Object.entries(errors).flatMap(([name, messages]) => (messages?.[0] ? [[name, messages[0]]] : [])));
  return { ok: false, state: { ...fail("Check the fields below."), fieldErrors } };
}

function unexpected(what: string, error: unknown): ActionState {
  log.error(`topic ${what} failed`, { error: error instanceof Error ? error.message : String(error) });
  return fail(FAILED);
}

export async function createTopicAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeTopics();
  if (!auth.ok) return fail(auth.error);
  const parsed = parseInput(formData);
  if (!parsed.ok) return parsed.state;

  try {
    if ((await repos.blogTopics.count()) >= TOPICS_MAX) return fail(`The queue holds at most ${TOPICS_MAX} topics. Remove one first.`);
    await withTx(async (tx) => {
      const topic = await tx.blogTopics.create({ ...parsed.input, createdById: auth.user.id });
      await audit({ action: "blogTopic.created", actor: auth.user, entityType: "BlogTopic", entityId: topic.id, before: null, after: auditOf(topic) }, tx);
    });
  } catch (error) {
    return unexpected("create", error);
  }
  revalidatePath(AI_TOPICS);
  return done("Topic added.");
}

export async function updateTopicAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeTopics();
  if (!auth.ok) return fail(auth.error);
  const id = topicIdSchema.safeParse(formData.get("id"));
  if (!id.success) return fail(GONE);
  const parsed = parseInput(formData);
  if (!parsed.ok) return parsed.state;

  try {
    const saved = await withTx(async (tx) => {
      const before = await tx.blogTopics.find(id.data);
      if (!before || !(await tx.blogTopics.update(id.data, parsed.input))) return false;
      await audit({ action: "blogTopic.updated", actor: auth.user, entityType: "BlogTopic", entityId: id.data, before: auditOf(before), after: auditOf(parsed.input) }, tx);
      return true;
    });
    if (!saved) return fail("Only a waiting or failed topic can be changed. Reload the page.");
  } catch (error) {
    return unexpected("update", error);
  }
  revalidatePath(AI_TOPICS);
  return done("Topic saved.");
}

export async function deleteTopicAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeTopics();
  if (!auth.ok) return fail(auth.error);
  const id = topicIdSchema.safeParse(formData.get("id"));
  if (!id.success) return fail(GONE);

  try {
    await withTx(async (tx) => {
      const before = await tx.blogTopics.find(id.data);
      if (!before || !(await tx.blogTopics.delete(id.data))) return;
      await audit({ action: "blogTopic.deleted", actor: auth.user, entityType: "BlogTopic", entityId: id.data, before: auditOf(before), after: null }, tx);
    });
  } catch (error) {
    return unexpected("delete", error);
  }
  revalidatePath(AI_TOPICS);
  return done("Topic removed.");
}

/** Puts a topic before another one, or last with null. */
export async function moveTopicAction(id: string, beforeId: string | null): Promise<ActionState> {
  const auth = await authorizeTopics();
  if (!auth.ok) return fail(auth.error);
  const parsed = z.object({ id: topicIdSchema, beforeId: topicIdSchema.nullable() }).safeParse({ id, beforeId });
  if (!parsed.success) return fail(GONE);

  try {
    const moved = await withTx(async (tx) => {
      if (!(await tx.blogTopics.move(parsed.data.id, parsed.data.beforeId))) return false;
      await audit({ action: "blogTopic.moved", actor: auth.user, entityType: "BlogTopic", entityId: parsed.data.id, meta: { before: parsed.data.beforeId } }, tx);
      return true;
    });
    if (!moved) return fail(GONE);
  } catch (error) {
    return unexpected("move", error);
  }
  revalidatePath(AI_TOPICS);
  return done("Order saved.");
}

/** "Write now" and "Try again": takes the topic out of the queue; the page then asks for each step. */
export async function startTopicAction(id: string): Promise<ActionState> {
  const auth = await authorizeTopics();
  if (!auth.ok) return fail(auth.error);
  const parsed = topicIdSchema.safeParse(id);
  if (!parsed.success) return fail(GONE);

  try {
    // Asked first, so a topic is not taken out of the queue when nothing can write it.
    if (!blogAvailable(await loadAiRuntime("blog"))) return fail("No AI provider is configured or reachable right now.");
    const started = await withTx(async (tx) => {
      if (!(await startTopic(parsed.data, tx, { from: ["waiting", "failed"], now: new Date() }))) return false;
      await audit({ action: "blogTopic.started", actor: auth.user, entityType: "BlogTopic", entityId: parsed.data }, tx);
      return true;
    });
    if (!started) return fail("This topic was already started or removed. Reload the page.");
  } catch (error) {
    return unexpected("start", error);
  }
  revalidatePath(AI_TOPICS);
  return done("Writing started.");
}
