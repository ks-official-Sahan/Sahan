import "server-only";

import { createHmac } from "crypto";
import { after, type NextRequest, NextResponse } from "next/server";

import { limit } from "@/lib/cache/ratelimit";
import { isDbUnavailable } from "@/lib/data";
import type { InquiryRow } from "@/lib/data/inquiries";
import { getEnv } from "@/lib/env";
import { siteOrigins } from "@/lib/site-url";
import { inquiryFormSchema, stripNewlines } from "@/lib/inquiries/schema";
import { findRecentDuplicate, createInquiry } from "@/lib/inquiries/service";
import { scoreSpam, SPAM_THRESHOLD } from "@/lib/inquiries/spam";
import { mailLeadOnly, notifyOwner, sendAutoReply } from "@/lib/inquiries/notify";
import { verifyToken } from "@/lib/inquiries/token";
import { clientIp, UNKNOWN_IP } from "@/lib/security/ip";
import { TURNSTILE_CONTACT_ACTION } from "@/lib/security/turnstile";
import { checkTurnstile } from "@/lib/security/turnstile-check";
import { isAllowedOrigin } from "@/lib/security/origin";
import { readBodyText } from "@/lib/security/read-body";
import { log } from "@/lib/log";
import { DatabaseResting, databaseResting } from "@/lib/neon/rest";

const liveDeps = { getEnv, limit, checkTurnstile, findRecentDuplicate, createInquiry, notifyOwner, sendAutoReply, mailLeadOnly, databaseResting, after };
export type SubmitInquiryDeps = typeof liveDeps;

export interface SubmitInquiryOptions {
  source: "contact-form" | "chatbot";
  /** Runs once the lead is stored, before the response. It must not throw: the lead already exists. */
  onCreated?: (inquiry: InquiryRow) => Promise<void>;
}

function hashIp(ip: string, secret: string): string {
  return createHmac("sha256", secret).update(ip).digest("hex");
}

/** Every check, limit and email of a contact form post, shared by /api/contact and /api/chat/contact. */
export async function submitInquiry(request: NextRequest, options: SubmitInquiryOptions, deps: SubmitInquiryDeps = liveDeps): Promise<NextResponse> {
  const env = deps.getEnv();
  const h = request.headers;

  // Content-Type check
  const contentType = h.get("content-type");
  if (!contentType?.includes("application/json")) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }

  // Body size limit (16 KB), enforced while reading
  const bodyText = await readBodyText(request, 16 * 1024);
  if (bodyText === null) {
    return NextResponse.json({ error: "Request body too large" }, { status: 413 });
  }

  // Origin check
  const origin = h.get("origin");
  if (!isAllowedOrigin(origin, { hosts: [h.get("host")], extraOrigins: siteOrigins() })) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Hash a known IP only (and only when a secret keys the hash).
  const ip = clientIp(h);
  const knownIp = ip === UNKNOWN_IP ? null : ip;
  const ipHash = knownIp && env.INTERNAL_SIGNING_SECRET ? hashIp(knownIp, env.INTERNAL_SIGNING_SECRET) : undefined;

  // Per-IP limit (open fail mode). Skipped when the IP is unknown (R22: no
  // TRUSTED_PROXY_HOPS, or off Vercel): every caller would then share one
  // bucket and a single spammer could block the form for everyone. The
  // global limit below still caps the total.
  if (ipHash) {
    const ipLimit = await deps.limit("contact:ip", ipHash);
    if (!ipLimit.ok) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(ipLimit.resetSeconds) } });
    }
  }

  // Global rate limit (open fail mode)
  const globalLimit = await deps.limit("contact:global", "global");
  if (!globalLimit.ok) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(globalLimit.resetSeconds) } });
  }

  // Parse form data
  let formData: unknown;
  try {
    formData = JSON.parse(bodyText);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Validate schema
  const parsed = inquiryFormSchema.safeParse(formData);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed" }, { status: 400 });
  }

  const data = parsed.data;

  // Verify timing token (fail closed if secret missing)
  if (!env.INTERNAL_SIGNING_SECRET || !verifyToken(data.token, env.INTERNAL_SIGNING_SECRET)) {
    return NextResponse.json({ error: "Invalid or expired token" }, { status: 403 });
  }

  // Honeypot check (silent success)
  if (data.website) {
    return NextResponse.json({ ok: true }, { status: 200 });
  }

  // Cloudflare Turnstile (fail closed: no secret, no allow-list or no verdict rejects)
  if (!(await deps.checkTurnstile(data.turnstileToken, TURNSTILE_CONTACT_ACTION)).ok) {
    return NextResponse.json({ error: "Verification failed" }, { status: 403 });
  }

  // Score for spam
  const spamScore = scoreSpam({
    email: data.email,
    message: data.message,
    topic: data.topic,
  });

  // Create inquiry (status SPAM or NEW based on score)
  try {
    if (await deps.databaseResting()) throw new DatabaseResting();

    // Check for recent duplicates (silent success)
    if (await deps.findRecentDuplicate(data.email, data.message, ipHash)) {
      return NextResponse.json({ ok: true }, { status: 200 });
    }

    const inquiry = await deps.createInquiry({
      name: stripNewlines(data.name),
      email: stripNewlines(data.email),
      phone: data.phone,
      topic: stripNewlines(data.topic),
      message: data.message,
      source: options.source,
      ipHash,
      userAgent: h.get("user-agent") || undefined,
      pagePath: new URL(request.url).pathname || undefined,
      spamScore,
    });

    await options.onCreated?.(inquiry);

    // Schedule emails after response (use `after()` for serverless)
    if (inquiry.status !== "SPAM") {
      // Owner notification
      deps.after(async () => {
        try {
          await deps.notifyOwner(inquiry);
        } catch (error) {
          log.error("notifyOwner failed", { inquiryId: inquiry.id, error: (error as Error).message });
        }
      });

      // Auto-reply (not for spam)
      deps.after(async () => {
        try {
          await deps.sendAutoReply(inquiry);
        } catch (error) {
          log.error("sendAutoReply failed", { inquiryId: inquiry.id, error: (error as Error).message });
        }
      });
    }

    // Same success response for spam (never reveal)
    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    // The database is down or rests: the owner still gets the message by email, so no lead is lost.
    // A message scored as spam is not mailed: its sender sees the error and can write another way.
    if (isDbUnavailable(error) && spamScore <= SPAM_THRESHOLD) {
      const { name, email, topic, message, phone } = data;
      if (await deps.mailLeadOnly({ name, email, topic, message, phone: phone || null })) return NextResponse.json({ ok: true }, { status: 200 });
    }
    log.error("createInquiry failed", { error: (error as Error).message });
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
