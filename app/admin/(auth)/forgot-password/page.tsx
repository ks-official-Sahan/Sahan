import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import AuthSkeleton from "@/components/admin/auth/AuthSkeleton";


import ForgotPasswordForm from "@/components/admin/auth/ForgotPasswordForm";
import { hasValidUnlock } from "@/lib/admin/unlock-request";
import { LOGIN_PATH } from "@/lib/auth/constants";
import { getOptionalUser } from "@/lib/auth/dal";
import { turnstileEnabled } from "@/lib/security/turnstile-check";

// Same anti-crawler gate as the login page: only a visitor holding the unlock
// cookie (or a session) ever reaches this form. Design: docs/plan/admin-cms-adr.md,
// section 6.2, point 5.
export const metadata: Metadata = {
  title: { absolute: "Reset password - Admin" },
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false, nocache: true },
};

// Asserted, not assumed: a navigation here must show UI at once. Everything
// that reads the request sits under the <Suspense> below (AuthSkeleton is the fallback). app/admin/layout.tsx
// opts the admin root out, so this export keeps the sign-in pages checked.
export const instant = true;

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={<AuthSkeleton />}>
      <ForgotPassword />
    </Suspense>
  );
}

async function ForgotPassword() {
  if (await getOptionalUser()) redirect("/admin");
  if (!(await hasValidUnlock())) notFound();

  return <ForgotPasswordForm loginUrl={LOGIN_PATH} turnstile={turnstileEnabled()} />;
}
