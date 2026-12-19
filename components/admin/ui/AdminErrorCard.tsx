"use client";

import type { ReactNode } from "react";

import Icon from "@/components/icons/Icon";
import EmptyState from "@/components/admin/ui/EmptyState";
import { buttonVariants } from "@/components/admin/ui/styles";

// Shared by every admin error boundary. The default text shows no message,
// stack or digest; a caller may pass its own description (the panel adds a digest).
export default function AdminErrorCard({
  retry,
  description = "This page could not be shown.",
  secondary,
}: {
  retry: () => void;
  description?: string;
  secondary?: ReactNode;
}) {
  return (
    <EmptyState
      heading="h1"
      icon={<Icon name="triangle-alert" className="size-6" />}
      title="Something went wrong"
      description={description}
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" onClick={retry} className={buttonVariants.primary}>
            Try again
          </button>
          {secondary}
        </div>
      }
    />
  );
}
