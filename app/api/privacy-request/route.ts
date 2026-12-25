import { createHmac } from "crypto";
import { headers } from "next/headers";
import { after, NextRequest, NextResponse } from "next/server";

import { limit } from "@/lib/cache/ratelimit";
import { isDbUnavailable } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { mailLeadOnly, notifyOwner } from "@/lib/inquiries/notify";
import { createInquiry } from "@/lib/inquiries/service";
import { verifyToken } from "@/lib/inquiries/token";
import { log } from "@/lib/log";
import { DatabaseResting, databaseResting } from "@/lib/neon/rest";
import { privacyMessage, privacyRequestSchema, privacyTopic } from "@/lib/privacy/schema";
import { clientIp, UNKNOWN_IP } from "@/lib/security/ip";
import { isAllowedOrigin } from "@/lib/security/origin";
import { readBodyText } from "@/lib/security/read-body";
import { TURNSTILE_PRIVACY_ACTION } from "@/lib/security/turnstile";
import { checkTurnstile } from "@/lib/security/turnstile-check";
import { siteOrigins } from "@/lib/site-url";

// A data-subject request (PDPA): stored as a Lead with source
// "privacy-request" and emailed to the owner. Same gates as the contact form
// (origin, rate limits, timing token, honeypot, Turnstile), but never scored
// as spam and never deduplicated: a silently dropped erasure request is a
// compliance failure, while a duplicate costs one extra row.

const tooMany = (seconds: number) =>
  NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429, headers: { "Retry-After": String(seconds) } });

export async function POST(request: NextRequest) {
  const env = getEnv();
  const h = await headers();

  if (!h.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }
  const bodyText = await readBodyText(request, 16 * 1024);
  if (bodyText === null) return NextResponse.json({ error: "Request body too large" }, { status: 413 });
  if (!isAllowedOrigin(h.get("origin"), { hosts: [h.get("host")], extraOrigins: siteOrigins() })) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const ip = clientIp(h);
  const ipHash =
    ip !== UNKNOWN_IP && env.INTERNAL_SIGNING_SECRET ? createHmac("sha256", env.INTERNAL_SIGNING_SECRET).update(ip).digest("hex") : undefined;
  if (ipHash) {
    const ipLimit = await limit("privacy:ip", ipHash);
    if (!ipLimit.ok) return tooMany(ipLimit.resetSeconds);
  }
  const globalLimit = await limit("privacy:global", "global");
  if (!globalLimit.ok) return tooMany(globalLimit.resetSeconds);

  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = privacyRequestSchema.safeParse(body);
  if (!parsed.success) {
    const fields = Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message]));
    return NextResponse.json({ error: "Check the highlighted fields.", fields }, { status: 400 });
  }
  const data = parsed.data;

  if (!env.INTERNAL_SIGNING_SECRET || !verifyToken(data.token, env.INTERNAL_SIGNING_SECRET)) {
    return NextResponse.json({ error: "Reload the page and try again." }, { status: 403 });
  }
  if (data.website) return NextResponse.json({ ok: true });
  if (!(await checkTurnstile(data.turnstileToken, TURNSTILE_PRIVACY_ACTION)).ok) {
    return NextResponse.json({ error: "Verification failed. Try again." }, { status: 403 });
  }

  const lead = { name: data.name, email: data.email, topic: privacyTopic(data.kind), message: privacyMessage(data) };
  try {
    if (await databaseResting()) throw new DatabaseResting();
    const inquiry = await createInquiry({
      ...lead,
      source: "privacy-request",
      ipHash,
      userAgent: h.get("user-agent") || undefined,
      pagePath: "/privacy/request",
      spamScore: 0,
    });
    after(async () => {
      try {
        await notifyOwner(inquiry);
      } catch (error) {
        log.error("privacy request notify failed", { inquiryId: inquiry.id, error: error instanceof Error ? error.message : String(error) });
      }
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    // As for the contact form: the owner still gets the request by email.
    if (isDbUnavailable(error) && (await mailLeadOnly({ ...lead, phone: null }))) return NextResponse.json({ ok: true });
    log.error("privacy request create failed", { kind: data.kind, error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ error: "Something went wrong. Email the address on the privacy page instead." }, { status: 500 });
  }
}
