import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import ConfirmEmailForm from "@/components/admin/auth/ConfirmEmailForm";
import { hashToken, tokenState, verifyTokenTag } from "@/lib/auth/invite-token";
import { repos } from "@/lib/data";
import { linkClass } from "@/components/admin/ui/styles";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = {
  title: { absolute: "Confirm email - Admin" },
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

const clock = () => Date.now();
const card = "rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-[var(--admin-pop)] s480:p-8";

// Opened from an emailed link, never by a <Link>, so there is no navigation
// to make instant: the page blocks and answers with its final content.
export const instant = false;

export default async function ConfirmEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  // The database driver draws random bytes when it connects, which a prerender may not do.
  await connection();
  const { token } = await searchParams;

  // The proxy only lets a link with a valid tag reach this page (matches
  // SET_PASSWORD_PATH's bypass in proxy.ts); check again here regardless.
  const random = verifyTokenTag(token, getEnv().AUTH_SECRET);
  if (!token || !random) notFound();

  const row = await repos.authTokens.findByHash(hashToken(random));
  if (!row || row.purpose !== "EMAIL_CHANGE" || tokenState(row, clock()) !== "valid") {
    return (
      <div className={card}>
        <h1 className="text-xl font-semibold tracking-tight">This link is no longer valid</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          It was already used, was cancelled or has expired. Ask for a new one from your account page.
        </p>
        {/* An expired link is a dead end without a way forward, and leaves nothing to Tab to. */}
        <Link href="/admin/login" className={`${linkClass} mt-4 inline-block text-sm`}>
          Back to sign in
        </Link>
      </div>
    );
  }

  return <ConfirmEmailForm token={token} newEmail={row.email} />;
}
