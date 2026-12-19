"use client";

import Link from "next/link";

import AdminErrorCard from "@/components/admin/ui/AdminErrorCard";
import { buttonVariants } from "@/components/admin/ui/styles";

// Catches errors thrown below the panel layout, so the shell stays usable. In
// production Next replaces the message with a digest, which is shown so a
// failure can be matched to the server log.
export default function PanelError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <div className="grid min-h-[calc(100dvh-6.5rem)] place-items-center s768:min-h-[calc(100dvh-7.5rem)]">
      <div className="w-full max-w-xl">
        <AdminErrorCard
          retry={retry}
          description={error.digest ? `This page could not be shown. Reference: ${error.digest}` : undefined}
          secondary={
            <Link href="/admin" className={buttonVariants.secondary}>
              Back to dashboard
            </Link>
          }
        />
      </div>
    </div>
  );
}
