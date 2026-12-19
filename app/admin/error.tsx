"use client";

import AdminErrorCard from "@/components/admin/ui/AdminErrorCard";

// Catches errors thrown by the (panel) layout's session check and by the (auth)
// layout and pages. error.js does not catch its own segment's layout, which is
// why this file sits one level above both groups. Those layouts are replaced by
// this card, so it sets up the admin root itself (tokens and fonts come from
// admin.css) and centres like the auth cards.
export default function AdminError({ retry }: { retry: () => void }) {
  return (
    <div className="admin-root admin-dots relative flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10 text-foreground">
      <main id="admin-main" className="relative w-full max-w-[26rem]">
        <AdminErrorCard retry={retry} />
      </main>
    </div>
  );
}
