import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import SetPasswordForm from "@/components/admin/auth/SetPasswordForm";
import { hashToken, tokenState, verifyTokenTag } from "@/lib/auth/invite-token";
import { repos } from "@/lib/data";
import { setsPassword } from "@/lib/data/auth-tokens";
import { linkClass } from "@/components/admin/ui/styles";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = {
  title: { absolute: "Choose a password - Admin" },
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false, nocache: true },
  // The link carries a secret: never let it leak through the Referer header.
  referrer: "no-referrer",
};

// Read outside the component: a server render is one request, and this is its clock.
const clock = () => Date.now();

const card = "rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-[var(--admin-pop)] s480:p-8";

// Opened from an emailed link, never by a <Link>, so there is no navigation
// to make instant: the page blocks and answers with its final content.
export const instant = false;

export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  // The database driver draws random bytes when it connects, which a prerender may not do.
  await connection();
  const { token } = await searchParams;

  // The proxy only lets a link with a valid tag reach this page; check again here
  // because a page must not depend on the layer in front of it.
  const random = verifyTokenTag(token, getEnv().AUTH_SECRET);
  if (!token || !random) notFound();

  const row = await repos.authTokens.findByHash(hashToken(random));
  if (!row || !setsPassword(row.purpose) || tokenState(row, clock()) !== "valid") {
    return (
      <div className={card}>
        <h1 className="text-xl font-semibold tracking-tight">This link is no longer valid</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          It was already used, was cancelled or has expired. Ask the person who invited you for a new one.
        </p>
        <p className="mt-4 flex flex-wrap gap-4 text-sm">
          {/* An expired link is a dead end without a way forward, and leaves nothing to Tab to. */}
          <Link href="/admin/forgot-password" className={linkClass}>Request a new reset link</Link>
          <Link href="/admin/login" className={linkClass}>Back to sign in</Link>
        </p>
      </div>
    );
  }

  const invite = row.purpose === "INVITE";
  return (
    <div className={card}>
      <h1 className="text-xl font-semibold tracking-tight">{invite ? "Accept your invitation" : "Choose a new password"}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {invite ? "Set a password for" : "For the account"} <span className="font-medium text-foreground">{row.email}</span>.
      </p>
      <SetPasswordForm token={token} email={row.email} askName={invite} />
    </div>
  );
}
