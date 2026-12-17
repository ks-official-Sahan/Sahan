import type { Metadata } from "next";
import { Suspense } from "react";

import AuthSkeleton from "@/components/admin/auth/AuthSkeleton";

import { notFound, redirect } from "next/navigation";

import LoginForm from "@/components/admin/auth/LoginForm";
import { hasValidUnlock } from "@/lib/admin/unlock-request";
import { getOptionalUser } from "@/lib/auth/dal";
import { passkeySignInEnabled, requestRelyingParty } from "@/lib/auth/passkeys";
import { safeCallbackUrl } from "@/lib/auth/safe-callback-url";
import { turnstileEnabled } from "@/lib/security/turnstile-check";

// The proxy only lets this page render for a visitor who holds the unlock cookie
// (or a session), so a crawler never gets here. The metadata says the same in
// case it does.
export const metadata: Metadata = {
  title: { absolute: "Sign in - Admin" },
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false, nocache: true },
};

const NOTICES: Record<string, string> = {
  revoked: "Your session ended. Sign in again to continue.",
  expired: "Your session expired. Sign in again to continue.",
  "password-set": "Your password is saved. Sign in with it.",
};

// Asserted, not assumed: a navigation here must show UI at once. Everything
// that reads the request sits under the <Suspense> below (AuthSkeleton is the fallback). app/admin/layout.tsx
// opts the admin root out, so this export keeps the sign-in pages checked.
export const instant = true;

export default function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; reason?: string; notice?: string }> }) {
  return (
    <Suspense fallback={<AuthSkeleton />}>
      <Login searchParams={searchParams} />
    </Suspense>
  );
}

async function Login({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; reason?: string; notice?: string }> }) {
  // headers() starts before the first await: a sign-in action's re-render can
  // outlive its response, and a request API first called after that throws.
  const rpId = requestRelyingParty();
  const { callbackUrl, reason, notice } = await searchParams;
  const target = safeCallbackUrl(callbackUrl);

  if (await getOptionalUser()) redirect(target);

  // The proxy lets any signed session through, revoked ones included, so the form
  // itself needs the unlock cookie.
  if (!(await hasValidUnlock())) notFound();

  // Own keys only: a query value such as "constructor" must not reach the prototype.
  const key = notice ?? reason ?? "";
  return (
    <LoginForm
      callbackUrl={target}
      notice={Object.hasOwn(NOTICES, key) ? NOTICES[key] : null}
      passkeySignIn={await passkeySignInEnabled()}
      rpId={await rpId}
      turnstile={turnstileEnabled()}
    />
  );
}
