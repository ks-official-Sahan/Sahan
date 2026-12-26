import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import LibrarySkeleton from "./library/skeleton";

export const metadata: Metadata = {
  title: "Media",
  robots: "noindex",
};

// Opens the Library until the Overview is built (#205).
async function ToLibrary() {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "viewMedia")) return notFound();
  return redirect("/admin/media/library");
}

export default function MediaPage() {
  return (
    <Suspense fallback={<LibrarySkeleton />}>
      <ToLibrary />
    </Suspense>
  );
}
