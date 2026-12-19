import type { Metadata } from "next";

import DotField from "@/components/admin/auth/DotField";
import BrandMark from "@/components/admin/shell/BrandMark";

// Frame of the pre-login pages: no navigation and no site chrome. `admin-root`
// gives the page the admin scrollbars and background (app/admin/admin.css).
//
// Every page under this group (login, forgot-password, set-password,
// confirm-email) already sets its own `robots: { index: false, follow: false,
// nocache: true }` — this is a layout-level backstop so a future page added
// here is never indexable by default even if it forgets to.
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
};

export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="admin-root admin-dots relative flex min-h-dvh flex-col items-center justify-center gap-8 bg-background px-4 py-10 text-foreground">
      <DotField />
      <p className="relative flex items-center gap-2.5 text-lg font-bold tracking-tight">
        <BrandMark />
        Sahan
        <span className="font-medium text-muted-foreground">Admin</span>
      </p>
      <main id="admin-main" className="relative w-full max-w-[26rem]">
        {children}
      </main>
    </div>
  );
}
