"use client";

import type { ReactNode } from "react";

import Sheet from "@/components/admin/ui/Sheet";

import PublishCheck, { type CheckTarget } from "./PublishCheck";

/** What "Publish now" opens: the check, with the real publish button (`children`) always ready below it. */
export default function PublishSheet({
  open,
  onClose,
  target,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  target: CheckTarget;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Publish" description={description} footer={children}>
      {open ? <PublishCheck target={target} onGo={onClose} /> : null}
    </Sheet>
  );
}
