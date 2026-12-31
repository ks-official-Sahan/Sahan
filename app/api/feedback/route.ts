import { createHmac } from "crypto";
import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

import { limit } from "@/lib/cache/ratelimit";
import { TAGS } from "@/lib/cache/tags";
import { repos } from "@/lib/data";
import type { NewFeedbackAvatar } from "@/lib/data/feedback";
import { getEnv } from "@/lib/env";
import { AVATAR_MAX_BYTES, normalizeAvatar, removeAvatar, storeAvatar } from "@/lib/feedback/avatar";
import { findInvite } from "@/lib/feedback/invites";
import { feedbackFormSchema, fieldErrors } from "@/lib/feedback/schema";
import { submitFeedback } from "@/lib/feedback/service";
import { verifyToken } from "@/lib/inquiries/token";
import { log } from "@/lib/log";
import { kept } from "@/lib/neon/kept";
import { clientIp, UNKNOWN_IP } from "@/lib/security/ip";
import { isAllowedOrigin } from "@/lib/security/origin";
import { readBodyBytes } from "@/lib/security/read-body";
import { TURNSTILE_FEEDBACK_ACTION } from "@/lib/security/turnstile";
import { checkTurnstile } from "@/lib/security/turnstile-check";
import { siteOrigins } from "@/lib/site-url";

// Public Feedback submission (multipart: text fields plus an optional avatar).
// Order matters: every cheap check (size, origin, rate limit, token, honeypot,
// Turnstile) runs before the image is decoded or stored.

/** Avatar plus text fields, with room for multipart framing. */
const BODY_LIMIT = AVATAR_MAX_BYTES + 32 * 1024;

const tooMany = (seconds: number) => NextResponse.json({ error: "Too many submissions. Try again later." }, { status: 429, headers: { "Retry-After": String(seconds) } });

const inviteClosed = () =>
  NextResponse.json({ error: "This link was already used or no longer works. You can still send your feedback from the Feedback page.", inviteClosed: true }, { status: 410 });

export async function POST(request: NextRequest) {
  const env = getEnv();
  const h = await headers();

  if (!(h.get("content-type") || "").toLowerCase().startsWith("multipart/form-data")) {
    return NextResponse.json({ error: "Content-Type must be multipart/form-data" }, { status: 415 });
  }
  if (!isAllowedOrigin(h.get("origin"), { hosts: [h.get("host")], extraOrigins: siteOrigins() })) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Per-IP only for a known IP: an unknown one would put every caller in one bucket.
  const ip = clientIp(h);
  const ipHash = ip !== UNKNOWN_IP && env.INTERNAL_SIGNING_SECRET ? createHmac("sha256", env.INTERNAL_SIGNING_SECRET).update(ip).digest("hex") : null;
  if (ipHash) {
    const ipLimit = await limit("feedback:ip", ipHash);
    if (!ipLimit.ok) return tooMany(ipLimit.resetSeconds);
  }

  const body = await readBodyBytes(request, BODY_LIMIT);
  if (body === null) return NextResponse.json({ error: "The photo must be 2 MB or smaller." }, { status: 413 });
  let form: FormData;
  try {
    form = await new Response(body as Uint8Array<ArrayBuffer>, { headers: { "content-type": h.get("content-type")! } }).formData();
  } catch {
    return NextResponse.json({ error: "Invalid form" }, { status: 400 });
  }

  const fields = Object.fromEntries([...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  const parsed = feedbackFormSchema.safeParse(fields);
  if (!parsed.success) return NextResponse.json({ error: "Check the highlighted fields.", fields: fieldErrors(parsed.error) }, { status: 400 });
  const data = parsed.data;

  if (!env.INTERNAL_SIGNING_SECRET || !verifyToken(data.token, env.INTERNAL_SIGNING_SECRET)) {
    return NextResponse.json({ error: "This form expired. Reload the page and try again." }, { status: 403 });
  }
  // Honeypot: a bot gets the same answer as a person, and nothing is stored.
  if (data.website) return NextResponse.json({ ok: true });
  if (!(await checkTurnstile(data.turnstileToken, TURNSTILE_FEEDBACK_ACTION)).ok) {
    return NextResponse.json({ error: "Verification failed. Try again." }, { status: 403 });
  }
  // Before the photo is stored: a dead link costs nothing more.
  const invite = fields.invite ? await findInvite(fields.invite) : null;
  if (fields.invite && invite?.status !== "OPEN") return inviteClosed();
  // After every check: only a post that would be stored counts toward the limit shared by every visitor.
  const globalLimit = await limit("feedback:global", "global");
  if (!globalLimit.ok) return tooMany(globalLimit.resetSeconds);
  // While the database rests, a group is looked up once and its copy answers after that.
  const groupId = data.serviceGroupId;
  if (groupId && !(await kept("forms", ["service-group", groupId], [TAGS.collection("services")], () => repos.serviceGroups.find(groupId)))) data.serviceGroupId = null;

  let avatar: NewFeedbackAvatar | null = null;
  const file = form.get("avatar");
  if (file instanceof File && file.size > 0) {
    const webp = await normalizeAvatar(new Uint8Array(await file.arrayBuffer()));
    if (!webp) return NextResponse.json({ error: "Use a JPEG, PNG or WebP photo up to 2 MB.", fields: { avatar: "Use a JPEG, PNG or WebP photo up to 2 MB." } }, { status: 400 });
    try {
      avatar = await storeAvatar(webp);
    } catch (error) {
      log.error("feedback avatar store failed", { error: error instanceof Error ? error.message : String(error) });
      return NextResponse.json({ error: "The photo could not be saved. Try again, or send without one." }, { status: 503 });
    }
  }

  try {
    const outcome = await submitFeedback(data, { ipHash, userAgent: h.get("user-agent")?.slice(0, 500) || null, avatar, invite: invite?.status === "OPEN" ? invite.use : null });
    // These store nothing, so the upload is not kept either.
    if (avatar && (outcome.kind === "duplicate" || outcome.kind === "closed" || outcome.kind === "sending")) await removeAvatar(avatar);
    if (outcome.kind === "closed") return inviteClosed();
    if (outcome.kind === "sending") return NextResponse.json({ error: "Your feedback is already being sent. Wait a moment, then reload the page." }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (avatar) await removeAvatar(avatar);
    log.error("feedback submit failed", { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ error: "Something went wrong. Try again in a moment." }, { status: 500 });
  }
}
